import type { WorkspaceContext } from "vmrm-sdk";
import { compositeOf, ruinOf, type Model, type Pack, type Tex } from "./block";
import { constantsOf, parseFile, type Found } from "./parse";
import { errText, runtime } from "./runtime";
import { javaTexts, readConfig } from "./target";
import { TREE } from "./spec";

const ROOT = "src/main/java";

async function walkJava(folder: string, dir: string, out: { name: string, path: string, text: string }[], depth = 0) {
    if (depth > 12 || out.length > 4000) return;
    const api = runtime.api!;
    const list = (await api.files.list(folder, dir)) ?? [];
    for (const e of list) {
        const path = dir + "/" + e.name;
        if (e.dir) await walkJava(folder, path, out, depth + 1);
        else if (e.name.endsWith(".java")) out.push({ name: e.name, path, text: (await api.files.readText(folder, path)) ?? "" });
    }
}

export async function scanMod(folder: string): Promise<Found[]> {
    const c = await readConfig(folder);
    let texts: { name: string, path: string, text: string }[] = [];
    if (c.file) texts = await javaTexts(folder, c.file.includes("/") ? c.file.slice(0, c.file.lastIndexOf("/")) : "");
    else await walkJava(folder, ROOT, texts);
    const consts = constantsOf(texts);
    return texts.filter(f => /\bregistry\s*\./.test(f.text)).flatMap(f => parseFile(f.path, f.name, f.text, consts));
}

export const IMPORT_GROUP = "mod:";

function entryOf(data: Pack, f: Found, old?: Model): Model | null {
    const idOf = (path: string | null) => path ? data.textures.find(t => t.path === path)?.id ?? null : null;
    const bind: Record<string, string | null> = {};
    for (const [k, p] of Object.entries(f.bind)) bind[k] = idOf(p);
    const draft: Model = { id: old?.id ?? crypto.randomUUID(), name: f.id, format: f.format, source: f.source ?? "", bind, slot: f.slot, tree: TREE, group: IMPORT_GROUP + f.id, ext: { ...old?.ext, ruin: f.spec } };
    if (f.blend) draft.blend = f.blend;
    if (f.source !== null) return { ...draft, slot: old && old.slot in bind ? old.slot : f.slot };
    const comp = compositeOf(data, draft, f.spec);
    if (!comp) return null;
    const full: Record<string, string | null> = {};
    for (const [k, p] of Object.entries(comp.bind)) full[k] = k === "texture" ? bind.texture ?? idOf(p) : idOf(p);
    const keys = Object.keys(full);
    return { ...draft, source: comp.source, bind: full, slot: old && keys.includes(old.slot) ? old.slot : keys[0] ?? "", ...(comp.blend ? { blend: comp.blend } : {}) };
}

function textureOwners(models: Model[], textures: Tex[]) {
    const users = new Map<string, Set<string>>();
    for (const m of models) {
        if (!ruinOf(m)?.file || !m.group) continue;
        for (const id of Object.values(m.bind)) {
            if (!id) continue;
            if (!users.has(id)) users.set(id, new Set());
            users.get(id)!.add(m.group);
        }
    }
    const out = new Map<string, string | undefined>();
    for (const t of textures) {
        if (t.group && !t.group.startsWith(IMPORT_GROUP)) continue;
        const u = users.get(t.id);
        const want = u?.size === 1 ? [...u][0] : undefined;
        if (want !== t.group) out.set(t.id, want);
    }
    return out;
}

export async function importBlocks(ctx: WorkspaceContext<unknown>) {
    const data = ctx.data as Pack;
    const folder = data.mod?.folder;
    if (!folder) return;
    try {
        const found = await scanMod(folder);
        const current = ctx.data as Pack;
        const byName = new Map<string, Model>();
        for (const m of current.models ?? []) {
            const spec = ruinOf(m);
            if (spec && (!byName.has(m.name) || (spec.file && !ruinOf(byName.get(m.name))!.file))) byName.set(m.name, m);
        }
        const add: Model[] = [], swap = new Map<string, Model>();
        let skipped = 0;
        for (const f of found) {
            const old = byName.get(f.id);
            if (old && !ruinOf(old)!.file) { skipped++; continue; }
            const entry = entryOf(current, f, old);
            if (!entry) { skipped++; continue; }
            if (!old) add.push(entry);
            else if (JSON.stringify(old) !== JSON.stringify(entry)) swap.set(old.id, entry);
        }
        const models = [...(current.models ?? []).map(m => swap.get(m.id) ?? m), ...add];
        const owners = textureOwners(models, current.textures);
        if (add.length || swap.size || owners.size) ctx.setData((d: unknown) => {
            const p = d as Pack;
            const textures = p.textures.map(t => {
                if (!owners.has(t.id)) return t;
                const g = owners.get(t.id);
                if (g) return { ...t, group: g };
                const { group: _, ...rest } = t;
                return rest;
            });
            return { ...p, textures, models: [...(p.models ?? []).map(m => swap.get(m.id) ?? m), ...add] };
        });
        runtime.api?.notify(`Ruin Blocks: +${add.length}, ${swap.size} updated` + (skipped ? `, ${skipped} skipped` : ""), "info");
    } catch (e) {
        runtime.api?.notify(errText(e), "error");
    }
}
