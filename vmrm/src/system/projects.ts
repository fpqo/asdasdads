import { appDataDir, join } from "@tauri-apps/api/path";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { exists, mkdir, readTextFile, remove, writeTextFile } from "@tauri-apps/plugin-fs";
import type { OptionValue, ProjectInfo } from "vmrm-sdk";
import { createStore } from "./store";
import { projectTypes } from "./plugin/loader";
import { closeProjectWindow, notifyProjectsChanged } from "./windows";
import { packBody } from "./binary";

export type ProjectFile = ProjectInfo & { data: unknown, thumb?: string };

export type PanelDock = "left" | "right" | "bottom";

export type PanelState = {
    dock: PanelDock | "window",
    order: number,
    prev?: PanelDock,
    collapsed?: boolean,
    hidden?: boolean,
    grow?: number
};

export type TabGroup = { tabs: string[], active: string | null };

export type SplitGroup = TabGroup & { dir: "row" | "column", ratio: number };

export type Workspace = {
    tabs: string[],
    active: string | null,
    collapsed: string[],
    panels: Record<string, PanelState>,
    sizes: { explorer: number, left: number, right: number, bottom: number, pane: number },
    pane?: string | null,
    split?: SplitGroup | null,
    focus?: number
};

function sanitizeSplit(raw: unknown): SplitGroup | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const tabs = Array.isArray(r.tabs) ? [...new Set(r.tabs.filter((x: unknown): x is string => typeof x === "string"))] : [];
    if (!tabs.length) return null;
    const ratio = typeof r.ratio === "number" && r.ratio >= .1 && r.ratio <= .9 ? r.ratio : .5;
    return { tabs, active: typeof r.active === "string" && tabs.includes(r.active) ? r.active : tabs[0], dir: r.dir === "column" ? "column" : "row", ratio };
}

export const DEFAULT_SIZES = { explorer: 240, left: 220, right: 200, bottom: 150, pane: 280 };

function sanitizePanels(raw: unknown): Record<string, PanelState> {
    const out: Record<string, PanelState> = {};
    if (!raw || typeof raw !== "object") return out;
    for (const [id, v] of Object.entries(raw as Record<string, Record<string, unknown>>)) {
        if (!v || typeof v !== "object") continue;
        const docks = ["left", "right", "bottom"];
        const prev = docks.includes(v.prev as string) ? v.prev as PanelDock : undefined;
        let dock = v.dock as PanelState["dock"];
        if (dock === "window") dock = prev ?? "right";
        if (!docks.includes(dock)) continue;
        const grow = typeof v.grow === "number" && v.grow > 0.05 && v.grow < 20 ? v.grow : undefined;
        out[id] = { dock, order: typeof v.order === "number" ? v.order : 0, collapsed: v.collapsed === true, hidden: v.hidden === true, ...(grow ? { grow } : {}) };
    }
    return out;
}

function sanitizeSizes(raw: unknown) {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const n = (k: keyof typeof DEFAULT_SIZES) => typeof r[k] === "number" ? r[k] as number : DEFAULT_SIZES[k];
    return { explorer: n("explorer"), left: n("left"), right: n("right"), bottom: n("bottom"), pane: n("pane") };
}

export type ProjectEntry = ProjectInfo & { thumb?: string, blobs?: number };

export const projects = createStore<ProjectEntry[]>([]);

async function root() {
    const dir = await join(await appDataDir(), "projects");
    await mkdir(dir, { recursive: true });
    return dir;
}

export function projectInfo(p: ProjectInfo): ProjectInfo {
    return { id: p.id, name: p.name, type: p.type, created: p.created, modified: p.modified };
}

function sorted(list: ProjectEntry[]) {
    return [...list].sort((a, b) => b.modified - a.modified);
}

export async function loadProjects() {
    projects.set(sorted(await invoke<ProjectEntry[]>("project_list")));
}

export async function reloadProject(id: string) {
    const h = await invoke<ProjectEntry | null>("project_header", { id });
    projects.set(list => sorted(h ? [h, ...list.filter(p => p.id !== id)] : list.filter(p => p.id !== id)));
}

type BlobRef = { $blob: string, t: "u8" | "u32", n: number, o?: number, l?: number };
type ChunkRef = { $chunks: string, t: BlobRef["t"], n: number, k: string };
type Known = { id: string, t: BlobRef["t"], n: number, o?: number, l?: number, k?: string };
type Pending = { known: Known, src: number[], refs: ChunkRef[] };

const CHUNK_BYTES = 4096;
const PUT_BYTES = 4 << 20;
const HASH_SLICE = 1 << 18;

const MIN_BLOB = 64;
const known = new WeakMap<object, Known>();
const packs = new Map<string, string>();

function blobKind(a: unknown[]): BlobRef["t"] | null {
    if (a.length < MIN_BLOB) return null;
    let max = 0;
    for (let i = 0; i < a.length; i++) {
        const v = a[i];
        if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 0xffffffff) return null;
        if (v > max) max = v;
    }
    return max < 256 ? "u8" : "u32";
}

const SLICE = 1 << 19;

function nextTask() {
    return new Promise<void>(r => {
        const c = new MessageChannel();
        c.port1.onmessage = () => r();
        c.port2.postMessage(0);
    });
}

async function blobBytes(a: number[], t: BlobRef["t"]) {
    const size = t === "u8" ? a.length : a.length * 4;
    const buffer = new ArrayBuffer(Math.ceil(size / 4) * 4);
    const dst = t === "u8" ? new Uint8Array(buffer) : new Uint32Array(buffer);
    for (let i = 0; i < a.length; i += SLICE) {
        const end = Math.min(a.length, i + SLICE);
        for (let j = i; j < end; j++) dst[j] = a[j];
        if (end < a.length) await nextTask();
    }
    return new Uint8Array(buffer, 0, size);
}

function fmix(h: number) {
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return (h >>> 0).toString(16).padStart(8, "0");
}

function chunkHash(w: Uint32Array, from: number, to: number, len: number) {
    let a = 0x9747b28c | 0, b = 0x5bd1e995 | 0;
    for (let i = from; i < to; i++) {
        const k0 = w[i];
        let k = Math.imul(k0, 0xcc9e2d51);
        k = Math.imul((k << 15) | (k >>> 17), 0x1b873593);
        a ^= k;
        a = (Math.imul((a << 13) | (a >>> 19), 5) + 0xe6546b64) | 0;
        k = Math.imul(k0 ^ (k0 >>> 16), 0x85ebca6b);
        k = Math.imul((k << 17) | (k >>> 15), 0xc2b2ae35);
        b ^= k;
        b = (Math.imul((b << 19) | (b >>> 13), 9) + 0x7fb5d329) | 0;
    }
    return fmix(a ^ len) + fmix(b ^ len);
}

async function chunkKeys(bytes: Uint8Array, unique: Map<string, Uint8Array>) {
    const words = new Uint32Array(bytes.buffer, 0, bytes.buffer.byteLength / 4);
    const keys: string[] = [];
    let done = 0;
    for (let at = 0; at < bytes.length; at += CHUNK_BYTES) {
        const end = Math.min(bytes.length, at + CHUNK_BYTES);
        const key = chunkHash(words, at / 4, Math.ceil(end / 4), end - at);
        keys.push(key);
        if (!unique.has(key)) unique.set(key, bytes.subarray(at, end));
        done += CHUNK_BYTES / 4;
        if (done >= HASH_SLICE) {
            done = 0;
            await nextTask();
        }
    }
    return keys.join("");
}

async function storeChunks(id: string, out: Map<string, Pending>) {
    const unique = new Map<string, Uint8Array>();
    const keys: string[] = [];
    for (const p of out.values()) {
        await nextTask();
        keys.push(await chunkKeys(await blobBytes(p.src, p.known.t), unique));
    }
    const missing = await invoke<string[]>("chunks_missing", { id, hashes: [...unique.keys()] });
    let batch: string[] = [];
    let size = 0;
    const send = async () => {
        const body = packBody({ id, chunks: batch.map(h => [h, unique.get(h)!.length]) }, batch.map(h => unique.get(h)!));
        await nextTask();
        await invoke("chunks_put", body);
        batch = [];
        size = 0;
    };
    for (const h of missing) {
        const part = unique.get(h);
        if (!part) continue;
        if (batch.length && size + part.length > PUT_BYTES) await send();
        batch.push(h);
        size += part.length;
    }
    if (batch.length) await send();
    [...out.values()].forEach((p, i) => {
        p.known.k = keys[i];
        for (const r of p.refs) r.k = keys[i];
    });
}

function encode(value: unknown, out: Map<string, Pending>): unknown {
    if (Array.isArray(value)) {
        let k = known.get(value);
        if (!k) {
            const t = blobKind(value);
            if (t) {
                k = { id: crypto.randomUUID().replace(/-/g, ""), t, n: value.length };
                known.set(value, k);
            }
        }
        if (k) {
            if (k.k !== undefined) return { $chunks: k.id, t: k.t, n: k.n, k: k.k } satisfies ChunkRef;
            if (k.o !== undefined) return { $blob: k.id, t: k.t, n: k.n, o: k.o, l: k.l } satisfies BlobRef;
            let p = out.get(k.id);
            if (!p) out.set(k.id, p = { known: k, src: value as number[], refs: [] });
            const ref: ChunkRef = { $chunks: k.id, t: k.t, n: k.n, k: "" };
            p.refs.push(ref);
            return ref;
        }
        return value.map(v => encode(v, out));
    }
    if (value && typeof value === "object") {
        const o: Record<string, unknown> = {};
        for (const [key, v] of Object.entries(value)) o[key] = encode(v, out);
        return o;
    }
    return value;
}

function decode(value: unknown, blobs: Map<string, Uint8Array>, cache: Map<string, number[]>, track: boolean): unknown {
    if (Array.isArray(value)) return value.map(v => decode(v, blobs, cache, track));
    if (value && typeof value === "object") {
        const ref = value as Partial<BlobRef & ChunkRef>;
        const chunked = typeof ref.$chunks === "string" && typeof ref.k === "string";
        const id = typeof ref.$blob === "string" ? ref.$blob : chunked ? ref.$chunks! : null;
        if (id !== null) {
            const hit = cache.get(id);
            if (hit) return hit;
            const t: BlobRef["t"] = ref.t === "u8" ? "u8" : "u32";
            const n = typeof ref.n === "number" ? ref.n : 0;
            const found = blobs.get(id);
            const bytes = found && (!chunked || found.length === (t === "u8" ? n : n * 4)) ? found : undefined;
            let arr: number[];
            if (!bytes) arr = new Array(n).fill(0);
            else if (t === "u8") arr = Array.from(bytes);
            else arr = Array.from(new Uint32Array(bytes.slice().buffer));
            if (bytes && track) {
                const k: Known = { id, t, n: arr.length };
                if (chunked) k.k = ref.k;
                else if (typeof ref.o === "number" && typeof ref.l === "number") {
                    k.o = ref.o;
                    k.l = ref.l;
                }
                known.set(arr, k);
            }
            cache.set(id, arr);
            return arr;
        }
        const o: Record<string, unknown> = {};
        for (const [key, v] of Object.entries(value)) o[key] = decode(v, blobs, cache, track);
        return o;
    }
    return value;
}

const decoder = new TextDecoder();

export type LoadProgress = (stage: "read" | "compact" | "send" | "decode", done?: number, total?: number) => void;

export async function readProject(id: string, gc = false, progress?: LoadProgress): Promise<ProjectFile | null> {
    let raw: ArrayBuffer;
    const token = progress ? crypto.randomUUID() : null;
    const off = token ? await listen<{ token: string, stage: "read" | "compact" | "send", done: number, total: number }>("vmrm:project-load", e => {
        if (e.payload.token === token) progress!(e.payload.stage, e.payload.done, e.payload.total);
    }) : null;
    try {
        raw = await invoke<ArrayBuffer>("project_load", { id, gc, token });
    } catch {
        return null;
    } finally {
        off?.();
    }
    if (progress) {
        progress("decode");
        await new Promise(r => setTimeout(r, 30));
    }
    const bytes = new Uint8Array(raw);
    const view = new DataView(raw);
    let at = 0;
    const u32 = () => {
        const v = view.getUint32(at, true);
        at += 4;
        return v;
    };
    const jsonLen = u32();
    const json = JSON.parse(decoder.decode(bytes.subarray(at, at + jsonLen)));
    at += jsonLen;
    const blobs = new Map<string, Uint8Array>();
    const count = u32();
    for (let i = 0; i < count; i++) {
        const idLen = u32();
        const blobId = decoder.decode(bytes.subarray(at, at + idLen));
        at += idLen;
        const len = u32();
        blobs.set(blobId, bytes.subarray(at, at + len));
        at += len;
    }
    if (typeof json?.type !== "string") return null;
    const data = decode(json.data, blobs, new Map(), gc);
    if (gc && typeof json.pack === "string") packs.set(id, json.pack);
    return { id, name: json.name, type: json.type, created: json.created, modified: json.modified, thumb: json.thumb, data };
}

let current: ProjectFile | null = null;
let queue: Promise<void> = Promise.resolve();

export async function openProject(id: string, gc = true, progress?: LoadProgress) {
    current = await readProject(id, gc, progress);
    return current;
}

function thumbFor(p: ProjectFile) {
    try {
        return projectTypes.get().find(t => t.key === p.type)?.thumbnail?.(p.data);
    } catch {
        return undefined;
    }
}

async function write(p: ProjectFile) {
    const out = new Map<string, Pending>();
    const data = encode(p.data, out);
    if (out.size) await storeChunks(p.id, out);
    const project = { id: p.id, name: p.name, type: p.type, created: p.created, modified: p.modified, thumb: p.thumb, blobs: 4, data };
    const body = packBody({ id: p.id, project, pack: packs.get(p.id) ?? null });
    await nextTask();
    const r = await invoke<{ pack: string }>("project_save", body);
    packs.set(p.id, r.pack);
}

export function saving() {
    return queue;
}

function enqueue(p: ProjectFile) {
    const run = queue.then(() => write(p));
    queue = run.catch(() => { });
    return run;
}

export async function createProject(name: string, typeKey: string, options: Record<string, OptionValue>) {
    const type = projectTypes.get().find(t => t.key === typeKey);
    if (!type) throw new Error("project type not found");
    const now = Date.now();
    const p: ProjectFile = {
        id: crypto.randomUUID(),
        name,
        type: typeKey,
        created: now,
        modified: now,
        data: await type.create(options)
    };
    p.thumb = thumbFor(p);
    await mkdir(await join(await root(), p.id), { recursive: true });
    await enqueue(p);
    projects.set(list => sorted([{ ...projectInfo(p), thumb: p.thumb }, ...list]));
    return p;
}

export async function saveProject(id: string, patch: Partial<Pick<ProjectFile, "name" | "data">>) {
    if (!current || current.id !== id) return;
    const next: ProjectFile = { ...current, ...patch, modified: Date.now() };
    if ("data" in patch) next.thumb = thumbFor(next);
    current = next;
    await enqueue(next);
    notifyProjectsChanged(id);
}

export async function deleteProject(id: string) {
    await closeProjectWindow(id);
    await remove(await join(await root(), id), { recursive: true });
    projects.set(list => list.filter(p => p.id !== id));
}

export async function loadWorkspace(id: string): Promise<Workspace> {
    const empty: Workspace = { tabs: [], active: null, collapsed: [], panels: {}, sizes: { ...DEFAULT_SIZES } };
    try {
        const file = await join(await root(), id, "workspace.json");
        if (!(await exists(file))) return empty;
        const w = JSON.parse(await readTextFile(file));
        return {
            tabs: Array.isArray(w.tabs) ? w.tabs.filter((x: unknown) => typeof x === "string") : [],
            active: typeof w.active === "string" ? w.active : null,
            collapsed: Array.isArray(w.collapsed) ? w.collapsed.filter((x: unknown) => typeof x === "string") : [],
            panels: sanitizePanels(w.panels),
            sizes: sanitizeSizes(w.sizes),
            pane: typeof w.pane === "string" ? w.pane : null,
            split: sanitizeSplit(w.split),
            focus: w.focus === 1 && sanitizeSplit(w.split) ? 1 : 0
        };
    } catch {
        return empty;
    }
}

export async function saveWorkspace(id: string, w: Workspace) {
    const dir = await join(await root(), id);
    if (!(await exists(dir))) return;
    await writeTextFile(await join(dir, "workspace.json"), JSON.stringify(w));
}
