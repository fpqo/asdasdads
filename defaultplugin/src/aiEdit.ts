import type { AiTool, WorkspaceContext } from "vmrm-sdk";
import { BLENDS, FILTERS, newFilter, newFilterLayer, newGroup, newLayer, normalizeHex, selectFrame, syncFrame, uid, type BlendMode, type Filter, type FilterType, type Layer, type Texture } from "./layers";
import { MODEL_PREFIX, remember, updateTexture } from "./texture";
import { parseModel, type ModelEntry, type ModelFormat } from "./models";
import { PARTICLE_PREFIX, type ParticleEntry } from "./particles";
import { cleanPath, textureOf } from "./aiTools";
import type { PackData } from "./pack";

type Ctx = WorkspaceContext<PackData>;

const str = (description: string) => ({ type: "string", description });
const num = (description: string) => ({ type: "integer", description });
const bool = (description: string) => ({ type: "boolean", description });

const FILTER_SPEC = {
    type: "array",
    description: `Filters, applied in order. type is one of ${Object.keys(FILTERS).join(", ")}. params by filter: ${Object.entries(FILTERS).map(([k, f]) => `${k}(${f.params.map(p => p.kind === "range" ? `${p.id} ${p.min}..${p.max}` : `${p.id} #rrggbb`).join(", ") || "none"})`).join("; ")}.`,
    items: { type: "object", properties: { type: { type: "string" }, enabled: { type: "boolean" }, params: { type: "object" } }, required: ["type"] }
};

function findLayer(t: Texture, name: unknown): Layer {
    const n = String(name ?? "").trim();
    if (!n) return t.layers.find(l => l.id === t.active) ?? t.layers[t.layers.length - 1];
    const l = t.layers.find(l => l.name === n) ?? t.layers.find(l => l.name.toLowerCase() === n.toLowerCase()) ?? t.layers.find(l => l.id === n);
    if (!l) throw new Error(`No layer ${n} in ${t.path}. Layers: ${t.layers.map(l => l.name).join(", ")}`);
    return l;
}

function toFilters(list: unknown): Filter[] {
    if (!Array.isArray(list)) throw new Error("filters must be an array.");
    return list.map(raw => {
        const r = (raw ?? {}) as { type?: string, enabled?: boolean, params?: Record<string, unknown> };
        const type = String(r.type ?? "") as FilterType;
        if (!FILTERS[type]) throw new Error(`Unknown filter ${r.type}. Use ${Object.keys(FILTERS).join(", ")}.`);
        const f = newFilter(type);
        for (const p of FILTERS[type].params) {
            const v = r.params?.[p.id];
            if (v === undefined || v === null || v === "") continue;
            if (p.kind === "range") {
                const n = Number(v);
                if (!Number.isFinite(n)) throw new Error(`${type}.${p.id} must be a number.`);
                f.params[p.id] = Math.max(p.min, Math.min(p.max, n));
            } else {
                const hex = normalizeHex(String(v));
                if (!hex) throw new Error(`${type}.${p.id} must be #rrggbb.`);
                f.params[p.id] = hex.slice(0, 7);
            }
        }
        f.enabled = r.enabled !== false;
        return f;
    });
}

function describeLayer(t: Texture, l: Layer) {
    return {
        name: l.name,
        kind: l.kind,
        active: l.id === t.active || undefined,
        visible: l.visible,
        opacity: l.opacity,
        blend: l.blend,
        clip: l.clip || undefined,
        mask: l.mask ? true : undefined,
        group: l.parent ? t.layers.find(x => x.id === l.parent)?.name : undefined,
        filters: l.filters.length ? l.filters.map(f => ({ type: f.type, enabled: f.enabled, params: f.params })) : undefined
    };
}

function editTexture(ctx: Ctx, path: unknown, fn: (t: Texture) => Texture) {
    const t = textureOf(ctx, String(path ?? ""));
    const after = fn(t);
    remember(ctx.project.id, t);
    updateTexture(ctx.setData, t.id, cur => {
        try {
            return fn(cur);
        } catch {
            return cur;
        }
    });
    return { t, after };
}

function blankFrameLayers(t: Texture) {
    return t.layers.map(l => ({ ...l, id: l.id, px: l.px ? new Array(t.w * t.h).fill(0) : null, mask: l.mask ? new Array(t.w * t.h).fill(255) : null }));
}

function copyLayers(layers: Layer[]) {
    return layers.map(l => ({ ...l, px: l.px ? l.px.slice() : null, mask: l.mask ? l.mask.slice() : null, filters: l.filters.map(f => ({ ...f, params: { ...f.params } })) }));
}

function modelOf(ctx: Ctx, name: unknown) {
    const n = String(name ?? "").trim();
    const list = ctx.data.models ?? [];
    const m = list.find(m => m.name === n) ?? list.find(m => m.id === n || MODEL_PREFIX + m.id === n) ?? list.find(m => m.name.toLowerCase() === n.toLowerCase());
    if (!m) throw new Error(`No model ${n}. Models: ${list.map(m => m.name).join(", ") || "none"}`);
    return m;
}

function particleOf(ctx: Ctx, name: unknown) {
    const n = String(name ?? "").trim();
    const list = ctx.data.particles ?? [];
    const p = list.find(p => p.name === n) ?? list.find(p => p.id === n || PARTICLE_PREFIX + p.id === n) ?? list.find(p => p.name.toLowerCase() === n.toLowerCase());
    if (!p) throw new Error(`No particle ${n}. Particles: ${list.map(p => p.name).join(", ") || "none"}`);
    return p;
}

export const editTools: AiTool<PackData>[] = [
    {
        name: "get_layers",
        description: "A texture's layers (bottom first) with visibility, opacity, blend mode, clipping, mask, group and filters, plus its animation frames.",
        properties: { path: str("Texture path.") },
        required: ["path"],
        run: (ctx, a) => {
            const t = textureOf(ctx, a.path);
            return JSON.stringify({
                path: t.path, width: t.w, height: t.h,
                layers: t.layers.map(l => describeLayer(t, l)),
                frames: t.frames.length, frame: t.frame, animated: !!t.animated,
                frametime: t.anim.frametime, interpolate: t.anim.interpolate,
                frameTimes: t.frames.some(f => f.time) ? t.frames.map(f => f.time ?? null) : undefined
            }, null, 2);
        }
    },
    {
        name: "add_layer",
        description: "Add a layer to a texture: a normal pixel layer, a group, or a filter layer that changes the layers below it.",
        properties: {
            path: str("Texture path."),
            name: str("Layer name."),
            kind: { type: "string", enum: ["normal", "group", "filter"], description: "Default normal." },
            filter: str(`For kind filter: ${Object.keys(FILTERS).join(", ")}.`),
            above: str("Put it above this layer. Default: above the active layer."),
            group: str("Put it inside this group layer.")
        },
        required: ["path"],
        run: (ctx, a) => {
            const kind = String(a.kind ?? "normal");
            let made = "";
            const { t } = editTexture(ctx, a.path, cur => {
                let l: Layer;
                if (kind === "group") l = newGroup(String(a.name || "Group"));
                else if (kind === "filter") {
                    const type = String(a.filter ?? "hsl") as FilterType;
                    if (!FILTERS[type]) throw new Error(`Unknown filter ${a.filter}.`);
                    l = newFilterLayer(type);
                    if (a.name) l.name = String(a.name);
                } else l = newLayer(cur.w, cur.h, String(a.name || "Layer " + (cur.layers.length + 1)));
                const ref = findLayer(cur, a.above);
                if (a.group) {
                    const g = findLayer(cur, a.group);
                    if (g.kind !== "group") throw new Error(`${g.name} is not a group.`);
                    l.parent = g.id;
                } else if (ref.parent) l.parent = ref.parent;
                const i = cur.layers.indexOf(ref);
                const layers = [...cur.layers];
                layers.splice(i + 1, 0, l);
                made = l.name;
                return { ...cur, layers, active: l.id };
            });
            return `Added ${made} to ${t.path}.`;
        }
    },
    {
        name: "set_layer",
        description: "Change a layer: name, visibility, opacity, blend mode, clipping mask, filters, or make it the active layer.",
        properties: {
            path: str("Texture path."),
            layer: str("Layer name. Default: the active layer."),
            name: str("New name."),
            visible: bool("Show or hide."),
            opacity: num("0-100."),
            blend: { type: "string", enum: BLENDS },
            clip: bool("Clip to the layer below."),
            filters: FILTER_SPEC,
            active: bool("Make it the active layer, which drawing and run_action use.")
        },
        required: ["path"],
        run: (ctx, a) => {
            const filters = a.filters !== undefined ? toFilters(a.filters) : null;
            if (a.blend !== undefined && !BLENDS.includes(a.blend as BlendMode)) throw new Error(`blend must be one of ${BLENDS.join(", ")}.`);
            let name = "";
            const { t } = editTexture(ctx, a.path, cur => {
                const l = findLayer(cur, a.layer);
                name = l.name;
                const next: Layer = {
                    ...l,
                    ...(a.name ? { name: String(a.name) } : {}),
                    ...(a.visible !== undefined ? { visible: !!a.visible } : {}),
                    ...(a.opacity !== undefined ? { opacity: Math.max(0, Math.min(100, Math.round(Number(a.opacity) || 0))) } : {}),
                    ...(a.blend !== undefined ? { blend: a.blend as BlendMode } : {}),
                    ...(a.clip !== undefined ? { clip: !!a.clip } : {}),
                    ...(filters ? { filters } : {})
                };
                return { ...cur, layers: cur.layers.map(x => x.id === l.id ? next : x), active: a.active ? l.id : cur.active };
            });
            return `Changed ${name} in ${t.path}.`;
        }
    },
    {
        name: "delete_layer",
        description: "Delete a layer (a group takes its children with it). The last layer cannot be deleted.",
        properties: { path: str("Texture path."), layer: str("Layer name.") },
        required: ["path", "layer"],
        run: (ctx, a) => {
            let name = "";
            const { t } = editTexture(ctx, a.path, cur => {
                const l = findLayer(cur, a.layer);
                name = l.name;
                const gone = new Set([l.id]);
                for (let changed = true; changed;) {
                    changed = false;
                    for (const x of cur.layers) if (x.parent && gone.has(x.parent) && !gone.has(x.id)) { gone.add(x.id); changed = true; }
                }
                const layers = cur.layers.filter(x => !gone.has(x.id));
                if (!layers.length) throw new Error("The last layer cannot be deleted.");
                return { ...cur, layers, active: gone.has(cur.active) ? layers[layers.length - 1].id : cur.active };
            });
            return `Deleted ${name} from ${t.path}.`;
        }
    },
    {
        name: "move_layer",
        description: "Move a layer in the stack. Index 0 is the bottom.",
        properties: { path: str("Texture path."), layer: str("Layer name."), index: num("New index, 0 = bottom. -1 = top.") },
        required: ["path", "layer", "index"],
        run: (ctx, a) => {
            let name = "";
            const { t } = editTexture(ctx, a.path, cur => {
                const l = findLayer(cur, a.layer);
                name = l.name;
                const rest = cur.layers.filter(x => x.id !== l.id);
                const n = Math.round(Number(a.index));
                const i = n < 0 ? rest.length + 1 + n : Math.min(rest.length, n);
                rest.splice(Math.max(0, i), 0, l);
                return { ...cur, layers: rest };
            });
            return `Moved ${name} in ${t.path}.`;
        }
    },
    {
        name: "edit_frames",
        description: "Change a texture's animation frames: add a blank frame, duplicate, delete or move one, pick the shown frame, and set the frame time (ticks) and interpolation.",
        properties: {
            path: str("Texture path."),
            add: bool("Add a blank frame at the end."),
            duplicate: num("Duplicate this frame (index) and put the copy after it."),
            delete: num("Delete this frame (index)."),
            move: { type: "object", description: "Move frame from index to index.", properties: { from: { type: "integer" }, to: { type: "integer" } } },
            show: num("Make this frame the current one."),
            frametime: num("Ticks per frame, 1-1000."),
            interpolate: bool("Blend between frames in game."),
            time: { type: "object", description: "Ticks for one frame: { frame, ticks }; ticks 0 uses frametime.", properties: { frame: { type: "integer" }, ticks: { type: "integer" } } }
        },
        required: ["path"],
        run: (ctx, a) => {
            const { t, after } = editTexture(ctx, a.path, raw => {
                let cur = syncFrame(raw);
                let frames = [...cur.frames];
                let show = cur.frame;
                const index = (v: unknown, what: string) => {
                    const i = Math.round(Number(v));
                    if (!Number.isInteger(i) || i < 0 || i >= frames.length) throw new Error(`${what} must be 0-${frames.length - 1}.`);
                    return i;
                };
                if (a.duplicate !== undefined) {
                    const i = index(a.duplicate, "duplicate");
                    const f = frames[i];
                    frames.splice(i + 1, 0, { ...f, id: uid(), layers: copyLayers(f.layers) });
                    show = i + 1;
                }
                if (a.add) {
                    frames.push({ id: uid(), layers: blankFrameLayers(cur), active: cur.active });
                    show = frames.length - 1;
                }
                if (a.delete !== undefined) {
                    const i = index(a.delete, "delete");
                    if (frames.length < 2) throw new Error("The last frame cannot be deleted.");
                    frames.splice(i, 1);
                    show = Math.min(show, frames.length - 1);
                }
                if (a.move) {
                    const from = index(a.move.from, "move.from"), to = index(a.move.to, "move.to");
                    const [f] = frames.splice(from, 1);
                    frames.splice(to, 0, f);
                    show = to;
                }
                if (a.time) {
                    const i = index(a.time.frame, "time.frame");
                    const ticks = Math.max(0, Math.min(1000, Math.round(Number(a.time.ticks) || 0)));
                    frames[i] = { ...frames[i], time: ticks || undefined };
                }
                if (a.show !== undefined) show = index(a.show, "show");
                const anim = {
                    ...cur.anim,
                    ...(a.frametime !== undefined ? { frametime: Math.max(1, Math.min(1000, Math.round(Number(a.frametime) || 1))) } : {}),
                    ...(a.interpolate !== undefined ? { interpolate: !!a.interpolate } : {})
                };
                cur = { ...cur, frames, anim, animated: frames.length > 1 || !!cur.animated };
                return selectFrame({ ...cur, frame: Math.min(cur.frame, frames.length - 1), layers: frames[Math.min(cur.frame, frames.length - 1)].layers, active: frames[Math.min(cur.frame, frames.length - 1)].active }, show);
            });
            return `${t.path}: ${after.frames.length} frames, showing ${after.frame}.`;
        }
    },
    {
        name: "list_models",
        description: "The project's models with their format, texture slots and which texture each slot uses.",
        run: ctx => {
            const byId = new Map(ctx.data.textures.map(t => [t.id, t.path]));
            const list = (ctx.data.models ?? []).map(m => ({ name: m.name, doc: MODEL_PREFIX + m.id, format: m.format, slots: Object.fromEntries(Object.entries(m.bind).map(([k, v]) => [k, v ? byId.get(v) ?? null : null])), file: m.file }));
            return list.length ? JSON.stringify(list, null, 2) : "No models.";
        }
    },
    {
        name: "read_model",
        description: "Read a model's source: Java block/item model JSON, Bedrock geometry JSON or OBJ text.",
        properties: { model: str("Model name or doc id.") },
        required: ["model"],
        run: (ctx, a) => {
            const m = modelOf(ctx, a.model);
            return `${m.name} (${m.format})\n${m.source}`;
        }
    },
    {
        name: "write_model",
        description: "Replace a model's source, or make a new model when no model has that name. The source must parse as the model's format.",
        properties: {
            model: str("Model name."),
            source: str("Java model JSON, Bedrock geometry JSON or OBJ text."),
            format: { type: "string", enum: ["java", "bedrock", "obj"], description: "Needed for a new model. Default java." },
            textures: { type: "object", description: "For a new model: slot name -> texture path.", additionalProperties: { type: "string" } }
        },
        required: ["model", "source"],
        run: (ctx, a) => {
            const name = String(a.model ?? "").trim();
            const source = String(a.source ?? "");
            const existing = (ctx.data.models ?? []).find(m => m.name === name || MODEL_PREFIX + m.id === name);
            const format = (existing?.format ?? String(a.format ?? "java")) as ModelFormat;
            try {
                parseModel(format, source);
            } catch (e) {
                throw new Error(`The ${format} model does not parse: ${e instanceof Error ? e.message : e}`);
            }
            if (existing) {
                ctx.setData(d => ({ ...d, models: (d.models ?? []).map((m: ModelEntry) => m.id === existing.id ? { ...m, source } : m) }));
                return `Updated ${existing.name}.`;
            }
            if (format === "bedrock") throw new Error("New Bedrock models are made from the New page.");
            const bind: Record<string, string> = {};
            for (const [k, p] of Object.entries((a.textures ?? {}) as Record<string, unknown>)) bind[k] = cleanPath(ctx.data, String(p));
            const doc = ctx.services?.createModel?.({ name, format: format as "java" | "obj", source, bind });
            if (!doc) throw new Error("The model could not be made.");
            ctx.open(doc);
            return `Created ${name} and opened it.`;
        }
    },
    {
        name: "list_particles",
        description: "The project's particles (command particles, looks, spec particles and Bedrock-style fx).",
        run: ctx => {
            const list = (ctx.data.particles ?? []).map(p => ({ name: p.name, doc: PARTICLE_PREFIX + p.id, kind: p.kind }));
            return list.length ? JSON.stringify(list, null, 2) : "No particles.";
        }
    },
    {
        name: "read_particle",
        description: "Read a particle's settings as JSON. For fx particles, json is the Bedrock particle file.",
        properties: { particle: str("Particle name or doc id.") },
        required: ["particle"],
        run: (ctx, a) => {
            const { id, ...rest } = particleOf(ctx, a.particle);
            return JSON.stringify(rest, null, 1);
        }
    },
    {
        name: "write_particle",
        description: "Change a particle by merging fields into its settings (same shape as read_particle; kind cannot change). For fx particles send { json: <whole Bedrock particle file> }.",
        properties: { particle: str("Particle name or doc id."), patch: { type: "object", description: "Fields to replace." } },
        required: ["particle", "patch"],
        run: (ctx, a) => {
            const p = particleOf(ctx, a.particle);
            const patch = (a.patch && typeof a.patch === "object" && !Array.isArray(a.patch) ? a.patch : null) as Record<string, unknown> | null;
            if (!patch) throw new Error("patch must be an object.");
            const { id: _i, kind: _k, ...fields } = patch;
            for (const [k, v] of Object.entries(fields)) {
                const old = (p as Record<string, unknown>)[k];
                if (old !== undefined && old !== null && v !== null && typeof old !== typeof v) throw new Error(`${k} must be ${Array.isArray(old) ? "an array" : typeof old}.`);
            }
            ctx.setData(d => ({ ...d, particles: (d.particles ?? []).map(x => x.id === p.id ? { ...x, ...fields, id: p.id, kind: p.kind } as ParticleEntry : x) }));
            return `Updated ${p.name}: ${Object.keys(fields).join(", ") || "nothing"}.`;
        }
    }
];
