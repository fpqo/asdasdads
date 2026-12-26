import type { Texture } from "./layers";
import { getParentModel, parentId, type ModelEntry } from "./models";
import { api } from "./runtime";

export const GENERATED_ROOTS = ["src/generated/resources", "src/main/generated"];
const MAX_FILES = 3000;

export type DiskModel = { file: string, name: string, refs: string[] };
type Index = { state: "loading" | "ready", list: DiskModel[], at: number, byId: Map<string, any> };

type GuessData = {
    kind?: string,
    namespace: string,
    textures: Texture[],
    models?: ModelEntry[],
    mod?: { folder: string, resources: string } | null
};

const indexes = new Map<string, Index>();
const refCache = new WeakMap<ModelEntry, { at: number, refs: string[] }>();


function location(ref: string, ns: string) {
    const m = /^(?:([a-z0-9_.-]+):)?([^:]+)$/.exec(ref.trim());
    return m ? (m[1] ?? ns) + ":" + m[2].replace(/^textures\//, "").replace(/\.png$/i, "") : null;
}

function parseObject(text: string) {
    try {
        const j = JSON.parse(text);
        return j && typeof j === "object" ? j : null;
    } catch {
        return null;
    }
}

export function jsonRefs(text: string, byId?: Map<string, any>) {
    const j = parseObject(text);
    return j && ownLook(j) ? chainRefs(j, byId) : [];
}

function ownLook(j: any) {
    const t = j?.textures;
    return Array.isArray(j?.elements) || (!!t && typeof t === "object" && Object.keys(t).length > 0);
}

function chainRefs(j: any, byId?: Map<string, any>) {
    const chain = [j];
    const seen = new Set<string>();
    let cur = j;
    while (seen.size < 32) {
        const id = parentId(cur?.parent);
        if (!id || seen.has(id)) break;
        seen.add(id);
        const p = byId?.get(id) ?? getParentModel(id);
        if (!p) break;
        chain.push(p);
        cur = p;
    }
    const map: Record<string, unknown> = {};
    for (let i = chain.length - 1; i >= 0; i--) {
        const t = chain[i]?.textures;
        if (t && typeof t === "object") Object.assign(map, t);
    }
    const out = new Set<string>();
    for (const v of Object.values(map)) {
        let ref = typeof v === "string" ? v : "";
        let guard = 0;
        while (ref.startsWith("#") && guard++ < 16) {
            const next = map[ref.slice(1)];
            ref = typeof next === "string" ? next : "";
        }
        const loc = ref ? location(ref, "minecraft") : null;
        if (loc) out.add(loc);
    }
    return [...out];
}

function modelRefs(m: ModelEntry, idx?: Index) {
    const at = idx?.at ?? 0;
    const hit = refCache.get(m);
    if (hit && hit.at === at) return hit.refs;
    const refs = m.format === "java" ? jsonRefs(m.source, idx?.byId) : [];
    refCache.set(m, { at, refs });
    return refs;
}

async function walk(folder: string, dir: string, out: string[]) {
    if (out.length >= MAX_FILES) return;
    const list = await api().files.list(folder, dir).catch(() => null);
    for (const e of list ?? []) {
        if (out.length >= MAX_FILES) return;
        const p = dir + "/" + e.name;
        if (e.dir) await walk(folder, p, out);
        else if (/\.json$/i.test(e.name)) out.push(p);
    }
}

function indexKey(data: GuessData) {
    return data.mod ? data.mod.folder + "|" + data.namespace + "|" + data.mod.resources : "";
}

export function refreshGuessIndex(data: GuessData, force = false) {
    const mod = data.kind === "forge-mod" ? data.mod : null;
    if (!mod) return;
    const key = indexKey(data);
    const cur = indexes.get(key);
    if (cur?.state === "loading" || (!force && cur && Date.now() - cur.at < 10000)) return;
    indexes.set(key, { state: "loading", list: cur?.list ?? [], at: cur?.at ?? 0, byId: cur?.byId ?? new Map() });
    (async () => {
        const roots = [`${mod.resources}assets/${data.namespace}/models`, ...GENERATED_ROOTS.map(r => `${r}/assets/${data.namespace}/models`)];
        const found: { file: string, name: string, j: any }[] = [];
        const byId = new Map<string, any>();
        for (const [ri, root] of roots.entries()) {
            const files: string[] = [];
            await walk(mod.folder, root, files);
            for (const file of files) {
                const j = parseObject(await api().files.readText(mod.folder, file).catch(() => null) ?? "");
                if (!j) continue;
                const id = data.namespace + ":" + file.slice(root.length + 1).replace(/\.json$/i, "");
                if (!byId.has(id)) byId.set(id, j);
                found.push({ file, name: file.slice(root.length + 1) + (ri > 0 ? " · generated" : ""), j });
            }
        }
        const list: DiskModel[] = [];
        for (const f of found) {
            if (!ownLook(f.j)) continue;
            const refs = chainRefs(f.j, byId);
            if (refs.length) list.push({ file: f.file, name: f.name, refs });
        }
        indexes.set(key, { state: "ready", list, at: Date.now(), byId });
    })().catch(() => indexes.set(key, { state: "ready", list: [], at: Date.now(), byId: new Map() }));
}

export function guessIndex(data: GuessData) {
    if (data.kind !== "forge-mod" || !data.mod) return { ready: true, list: [] as DiskModel[] };
    const cur = indexes.get(indexKey(data));
    if (!cur) refreshGuessIndex(data);
    return { ready: cur?.state === "ready", list: cur?.list ?? [] };
}

export function textureKey(data: GuessData, t: Texture) {
    return data.namespace + ":" + t.path;
}

export type ModelCandidate = { key: string, name: string, modelId?: string, file?: string, exact: boolean };

export function linkedModels(t: Texture) {
    return [...new Set([t.model, ...(t.models ?? [])].filter((x): x is string => !!x))];
}

export function modelsForTexture(data: GuessData, t: Texture): { ready: boolean, list: ModelCandidate[] } {
    const key = textureKey(data, t);
    const out: ModelCandidate[] = [];
    const files = new Set<string>();
    const idx = guessIndex(data);
    const cur = indexes.get(indexKey(data));
    for (const m of data.models ?? []) {
        if (m.file) files.add(m.file);
        const bound = Object.values(m.bind).includes(t.id);
        if (bound || modelRefs(m, cur).includes(key)) out.push({ key: m.id, name: m.name, modelId: m.id, file: m.file, exact: bound });
    }
    for (const d of idx.list) if (!files.has(d.file) && d.refs.includes(key)) out.push({ key: "file:" + d.file, name: d.name, file: d.file, exact: false });
    const base = t.path.split("/").pop()!;
    const own = (c: ModelCandidate) => (c.file ?? c.name).split("/").pop()!.replace(/\.json$/i, "").replace(/ · generated$/, "") === base;
    out.sort((a, b) => Number(own(b)) - Number(own(a)) || a.name.localeCompare(b.name));
    return { ready: idx.ready, list: out };
}

export function texturesForRefs(data: GuessData, refs: string[], bound: (string | null)[] = []) {
    const set = new Set(refs);
    const ids = new Set(bound.filter((x): x is string => !!x));
    return data.textures.filter(t => !t.iconOnly && (ids.has(t.id) || set.has(textureKey(data, t))));
}

export function texturesForModel(data: GuessData, m: ModelEntry) {
    return texturesForRefs(data, modelRefs(m, indexes.get(indexKey(data))), Object.values(m.bind));
}

export function diskModelFor(data: GuessData, file: string) {
    return guessIndex(data).list.find(d => d.file === file) ?? null;
}
