import type { MinecraftJar } from "vmrm-sdk";
import { addParentModels, getParentModel, parentId, SPRITE_PARENTS } from "./models";
import { GENERATED_ROOTS } from "./modelGuess";
import { api } from "./runtime";

export type ParentSource = { folder?: string | null, resources?: string, minecraft?: string };

type SourceData = { version?: string, mod?: { folder: string, resources: string } | null };

let current: () => ParentSource = () => ({});
let jarList: Promise<MinecraftJar[]> | null = null;
const jobs = new Map<string, Promise<unknown | null>>();
const misses = new Map<string, number>();
const MISS_MS = 60000;

export function parentSource() {
    return current();
}

export function setParentSource(get: () => SourceData) {
    current = () => {
        const d = get();
        return { folder: d.mod?.folder ?? null, resources: d.mod?.resources ?? "", minecraft: d.version ?? "" };
    };
}

function jars() {
    return jarList ??= api().minecraft.jars().catch(() => {
        jarList = null;
        return [] as MinecraftJar[];
    });
}

function parseJson(text: string | null) {
    if (text === null) return null;
    try {
        const j = JSON.parse(text);
        return j && typeof j === "object" ? j : null;
    } catch {
        return null;
    }
}

async function fetchParent(id: string, src: ParentSource) {
    const [ns, path] = [id.slice(0, id.indexOf(":")), id.slice(id.indexOf(":") + 1)];
    const rel = `assets/${ns}/models/${path}.json`;
    if (src.folder && ns !== "minecraft") {
        for (const root of [src.resources ?? "", ...GENERATED_ROOTS.map(r => r + "/")]) {
            const j = parseJson(await api().files.readText(src.folder, root + rel).catch(() => null));
            if (j) return j;
        }
    }
    const list = await jars();
    const order = ns === "minecraft"
        ? [...list.filter(j => !j.mod && j.version === src.minecraft), ...list.filter(j => !j.mod && j.version !== src.minecraft).slice(0, 1)]
        : list.filter(j => j.mod);
    for (const jar of order) {
        const j = parseJson(await api().minecraft.model(jar.path, id).catch(() => null));
        if (j) return j;
    }
    return null;
}

function fetchOnce(id: string, src: ParentSource) {
    const key = (src.folder ?? "") + "|" + (src.minecraft ?? "") + "|" + id;
    if (Date.now() - (misses.get(key) ?? -Infinity) < MISS_MS) return Promise.resolve(null);
    let job = jobs.get(key);
    if (!job) {
        job = fetchParent(id, src).then(j => {
            if (j) misses.delete(key);
            else misses.set(key, Date.now());
            return j;
        }).finally(() => jobs.delete(key));
        jobs.set(key, job);
    }
    return job;
}

function stops(id: string) {
    return id.startsWith("minecraft:builtin/") || SPRITE_PARENTS.has(id);
}

export function missingParentOf(text: string) {
    let j: any;
    try {
        j = JSON.parse(text);
    } catch {
        return null;
    }
    const seen = new Set<string>();
    let cur = j;
    for (;;) {
        const id = parentId(cur?.parent);
        if (!id || seen.has(id) || seen.size >= 32 || stops(id)) return null;
        seen.add(id);
        const p = getParentModel(id);
        if (!p) return id;
        cur = p;
    }
}

export async function loadParents(text: string, src: ParentSource = current()) {
    let j: any;
    try {
        j = JSON.parse(text);
    } catch {
        return;
    }
    const found: [string, unknown][] = [];
    const seen = new Set<string>();
    let cur = j;
    while (cur && typeof cur === "object" && seen.size < 32) {
        const id = parentId(cur.parent);
        if (!id || seen.has(id) || stops(id)) break;
        seen.add(id);
        const have = getParentModel(id);
        if (have) {
            cur = have;
            continue;
        }
        const p = await fetchOnce(id, src);
        if (!p) break;
        found.push([id, p]);
        cur = p;
    }
    addParentModels(found);
}

export function loadAllParents(texts: string[], src: ParentSource = current()) {
    return Promise.all(texts.map(t => loadParents(t, src)));
}
