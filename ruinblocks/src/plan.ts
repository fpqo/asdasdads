import type { NewModelSpec, NewTextureSpec } from "vmrm-sdk";
import { continuousObj, outlinePixels, doorPixels } from "./continuous";
import { boxModel, connectedComposite, flatComposite, stackableComposite } from "./javamodel";
import { boundsOf, flatSpec, flatSpecOf, type FlatOpts, connectedCode, doorCode, doorItem, doorSource, DOOR_SLOTS, stackableCode, stackCollision, STACK_BOXES, trapdoorCode, trapdoorSource, TRAPDOOR_SLOTS, type Spec } from "./spec";
import { BLEND, continuousCode, FENCE_SLOTS, fenceCode, fenceSize, fenceSource, FOLDER, ID, javaSource, modelCode, PARTS, partPath, partSize, PATH, simpleCode, SLOTS, START_BOX, startModel, SUFFIX, TREE, type Common, type Faces, type Layer, type Layout, type Rotate, type RuinSpec, type Start } from "./spec";

export type Plan = { files: NewTextureSpec[], code: string, ok: boolean, model: NewModelSpec, models?: NewModelSpec[], preview?: boolean };

export function planFlat(o: FlatOpts): Plan {
    const s = flatSpec(o);
    const spec = flatSpecOf(o);
    const comp = flatComposite(spec);
    return { ...s, ok: s.ok && !!comp, model: { name: o.id, format: "obj", source: comp?.source ?? "", bind: (comp?.bind ?? {}) as Record<string, string>, slot: "sheet_0", tree: TREE, blend: comp?.blend, ext: { ruin: spec } } };
}

export const refOf = (namespace: string, path: string) => namespace ? `${namespace}:${path}` : path;

export function pathIn(namespace: string, ref: string) {
    const i = ref.indexOf(":");
    if (i < 0) return namespace ? null : ref;
    return ref.slice(0, i) === namespace ? ref.slice(i + 1) : null;
}

const javaModel = (path: string, source: string, ref: string, texture: string): NewModelSpec => ({ name: path + ".json", format: "java", source, bind: { [ref]: texture }, slot: ref });

export type SimpleOpts = Common & { folder: string, faces: Faces, paths: Partial<Record<string, string>>, size: number, shapes: string[], random: boolean, axis: boolean, prop: string, tag: string | null };

export function slotPaths(o: { id: string, folder: string, faces: Faces, paths: Partial<Record<string, string>> }) {
    const out: Record<string, string> = {};
    for (const k of SLOTS[o.faces]) out[k] = o.paths[k]?.trim() || `${o.folder}/${o.id}${SUFFIX[k]}`;
    return out;
}

export function planSimple(o: SimpleOpts): Plan {
    const paths = slotPaths(o);
    const files: NewTextureSpec[] = o.id ? SLOTS[o.faces].map(k => ({ path: paths[k], w: o.size, h: o.size })).filter((f, i, all) => all.findIndex(x => x.path === f.path) === i) : [];
    const code = simpleCode(o, { faces: o.faces, paths, shapes: o.shapes, random: o.random, axis: o.axis, prop: o.prop, tag: o.tag });
    const spec: RuinSpec = { kind: "simple", en: o.en, ja: o.ja, group: o.group, groupEn: o.groupEn, groupJa: o.groupJa, prop: o.prop, tag: o.tag, faces: o.faces, shapes: o.shapes, random: o.random && !o.axis, axis: o.axis };
    return {
        files, code,
        ok: ID.test(o.id) && FOLDER.test(o.folder) && Object.values(paths).every(p => PATH.test(p)),
        model: { name: o.id, format: "java", source: javaSource(o.faces), bind: paths, slot: SLOTS[o.faces][0], tree: TREE, ext: { ruin: spec } }
    };
}

export type ContinuousOpts = Common & { folder: string, size: number, variants: number, prop: string, tag: string | null, outline: boolean, layout: Layout };

export function planContinuous(o: ContinuousOpts): Plan {
    const base = o.folder + "/" + o.id, t = o.size;
    const variants = Array.from({ length: o.variants }, (_, i) => `${base}_${i + 1}`);
    const files: NewTextureSpec[] = !o.id ? [] : [
        ...PARTS.map(p => {
            const [w, h] = partSize(p, t);
            return { path: partPath(base, p), w, h, ...(o.outline ? { px: outlinePixels(p, w, h) } : {}) };
        }),
        ...variants.map(path => ({ path, w: 16, h: 16, ...(o.outline ? { px: outlinePixels("base", 16, 16) } : {}) }))
    ];
    const bind: Record<string, string> = {};
    for (const p of PARTS) bind[p] = partPath(base, p);
    variants.forEach((v, i) => bind["variant_" + (i + 1)] = v);
    const spec: RuinSpec = { kind: "continuous", en: o.en, ja: o.ja, group: o.group, groupEn: o.groupEn, groupJa: o.groupJa, prop: o.prop, tag: o.tag, size: t, variants: o.variants, layout: o.layout };
    return {
        files,
        code: continuousCode(o, { base, size: t, variants, prop: o.prop, tag: o.tag }),
        ok: ID.test(o.id) && FOLDER.test(o.folder),
        model: { name: o.id, format: "obj", source: continuousObj(o.layout, t, o.variants), bind, slot: "base", tree: TREE, blend: BLEND, ext: { ruin: spec } }
    };
}

export type ModelOpts = Common & { existing?: boolean, namespace: string, folder: string, model: string, texture: string, size: number, start: Start, rotate: Rotate, layer: Layer, prop: string, tag: string | null };

export function modelPaths(o: { id: string, folder: string, model: string, texture: string }) {
    const auto = `${o.folder}/${o.id}`;
    return { model: o.model.trim() || auto, texture: o.texture.trim() || auto };
}

export function planModel(o: ModelOpts): Plan {
    const { model, texture } = modelPaths(o);
    const ref = o.namespace ? `${o.namespace}:${texture}` : texture;
    const box = o.start === "cube" ? null : START_BOX[o.start];
    return {
        files: o.id && !o.existing ? [{ path: texture, w: o.size, h: o.size }] : [],
        code: modelCode(o, { rotate: o.rotate, model, prop: o.prop, tag: o.tag, layer: o.layer, box }),
        ok: ID.test(o.id) && FOLDER.test(o.folder) && PATH.test(model) && (o.existing || PATH.test(texture)),
        model: { name: model + ".json", format: "java", source: startModel(o.start, ref), bind: { [ref]: texture }, slot: ref },
        preview: false
    };
}

export type FenceOpts = Common & { folder: string, thin: boolean, pole: string, face: string, prop: string, tag: string | null };

export function fencePaths(o: { id: string, folder: string, pole: string, face: string }) {
    return { "#pole": o.pole.trim() || `${o.folder}/${o.id}_pole`, "#face": o.face.trim() || `${o.folder}/${o.id}_face` };
}

export function planFence(o: FenceOpts): Plan {
    const paths = fencePaths(o);
    const files: NewTextureSpec[] = !o.id ? [] : FENCE_SLOTS.map(k => {
        const [w, h] = fenceSize(o.thin, k);
        return { path: paths[k as keyof typeof paths], w, h };
    }).filter((f, i, all) => all.findIndex(x => x.path === f.path) === i);
    const spec: RuinSpec = { kind: o.thin ? "thinfence" : "fence", en: o.en, ja: o.ja, group: o.group, groupEn: o.groupEn, groupJa: o.groupJa, prop: o.prop, tag: o.tag };
    return {
        files,
        code: fenceCode(o, { thin: o.thin, pole: paths["#pole"], face: paths["#face"], prop: o.prop, tag: o.tag }),
        ok: ID.test(o.id) && FOLDER.test(o.folder) && Object.values(paths).every(p => PATH.test(p)),
        model: { name: o.id, format: "java", source: fenceSource(o.thin), bind: paths, slot: "#face", tree: TREE, ext: { ruin: spec } }
    };
}

export type ConnectedOpts = Common & { namespace: string, folder: string, texture: string, size: number, core: string, north: string, existing: boolean, width: number, height: number, link: string, solid: boolean, prop: string, tag: string | null };

export function connectedPaths(o: { id: string, folder: string, texture: string, core: string, north: string }) {
    const auto = `${o.folder}/${o.id}`;
    return { texture: o.texture.trim() || auto, core: o.core.trim() || auto + "_core", north: o.north.trim() || auto + "_north" };
}

export function connectedBoxes(width: number, height: number) {
    const a = 8 - width / 2, b = 8 + width / 2;
    return { core: [[a, 0, a, b, height, b]], north: [[a, 0, 0, b, height, a]] };
}

export function planConnected(o: ConnectedOpts): Plan {
    const { texture, core, north } = connectedPaths(o);
    const ref = refOf(o.namespace, texture);
    const boxes = connectedBoxes(o.width, o.height);
    const coreSrc = boxModel(ref, boxes.core), northSrc = boxModel(ref, boxes.north);
    const comp = connectedComposite(coreSrc, northSrc, ref, () => null, r => pathIn(o.namespace, r));
    const link = o.link.trim();
    const spec: RuinSpec = { kind: "connected", en: o.en, ja: o.ja, group: o.group, groupEn: o.groupEn, groupJa: o.groupJa, prop: o.prop, tag: o.tag, texture, core, north, width: o.width, height: o.height, ...(link ? { link } : {}), solid: o.solid };
    return {
        files: o.id ? [{ path: texture, w: o.size, h: o.size }] : [],
        code: connectedCode(o, { texture, core, north, width: o.width, height: o.height, link, solid: o.solid, prop: o.prop, tag: o.tag }),
        ok: ID.test(o.id) && FOLDER.test(o.folder) && [texture, core, north].every(p => PATH.test(p)) && o.width > 0 && o.width <= 16 && o.height > 0 && o.height <= 32 && !!comp,
        models: o.existing ? [] : [javaModel(core, coreSrc, ref, texture), javaModel(north, northSrc, ref, texture)],
        model: { name: o.id, format: "obj", source: comp?.source ?? "", bind: { texture }, slot: "texture", tree: TREE, ext: { ruin: spec } }
    };
}

export type StackableOpts = Common & { namespace: string, folder: string, texture: string, model: string, size: number, count: number, existing: boolean, prop: string, tag: string | null };

export function stackablePaths(o: { id: string, folder: string, texture: string, model: string, count: number }) {
    const auto = `${o.folder}/${o.id}`;
    const base = o.model.trim() || auto;
    return { texture: o.texture.trim() || auto, model: base, models: Array.from({ length: o.count }, (_, i) => i ? `${base}_${i + 1}` : base) };
}

export function planStackable(o: StackableOpts): Plan {
    const { texture, models } = stackablePaths(o);
    const ref = refOf(o.namespace, texture);
    const sources = models.map((_, i) => boxModel(ref, STACK_BOXES[i]));
    const comp = stackableComposite(sources, () => null, r => pathIn(o.namespace, r));
    const extra = o.existing ? [] : models.map((_, i) => stackCollision(i + 1, boundsOf(STACK_BOXES[i])));
    const spec: RuinSpec = { kind: "stackable", en: o.en, ja: o.ja, group: o.group, groupEn: o.groupEn, groupJa: o.groupJa, prop: o.prop, tag: o.tag, texture, models, ...(extra.length ? { extra } : {}) };
    const bind: Record<string, string> = {};
    for (const [k, v] of Object.entries(comp?.bind ?? {})) if (v) bind[k] = v;
    return {
        files: o.id ? [{ path: texture, w: o.size, h: o.size }] : [],
        code: stackableCode(o, { models, prop: o.prop, tag: o.tag, extra }),
        ok: ID.test(o.id) && FOLDER.test(o.folder) && [texture, ...models].every(p => PATH.test(p)) && !!comp,
        models: o.existing ? [] : models.map((m, i) => javaModel(m, sources[i], ref, texture)),
        model: { name: o.id, format: "obj", source: comp?.source ?? "", bind, slot: Object.keys(bind)[0], tree: TREE, ext: { ruin: spec } }
    };
}

export type DoorOpts = Common & { folder: string, mode: "texture" | "model", bottom: string, top: string, model: string, texture: string, size: number, obj: boolean, sound: string, hand: boolean, prop: string, tag: string | null, handle?: boolean };

export function doorPaths(o: { id: string, folder: string, bottom: string, top: string, model: string, texture: string }) {
    const auto = `${o.folder}/${o.id}`;
    return { bottom: o.bottom.trim() || auto + "_bottom", top: o.top.trim() || auto + "_top", item: doorItem(o.id), model: o.model.trim() || auto, texture: o.texture.trim() || auto };
}

export function planDoor(o: DoorOpts): Plan | Spec {
    const p = doorPaths(o);
    const own = o.mode === "model";
    const code = doorCode(o, { model: own ? p.model : null, texture: p.texture, bottom: p.bottom, top: p.top, obj: o.obj, sound: o.sound, hand: o.hand, prop: o.prop, tag: o.tag });
    const valid = ID.test(o.id) && FOLDER.test(o.folder);
    if (own) return { files: o.id ? [{ path: p.texture, w: o.size, h: o.size }] : [], code, ok: valid && PATH.test(p.model) && PATH.test(p.texture) };
    const bind = { bottom: p.bottom, top: p.top, item: p.item };
    const spec: RuinSpec = { kind: "door", en: o.en, ja: o.ja, group: o.group, groupEn: o.groupEn, groupJa: o.groupJa, prop: o.prop, tag: o.tag, sound: o.sound, hand: o.hand };
    return {
        files: o.id ? [{ path: p.bottom, w: o.size, h: o.size, ...(o.handle ? { px: doorPixels("bottom", o.size) } : {}) }, { path: p.top, w: o.size, h: o.size, ...(o.handle ? { px: doorPixels("top", o.size) } : {}) }, { path: p.item, w: 16, h: 16 }].filter((f, i, all) => all.findIndex(x => x.path === f.path) === i) : [],
        code,
        ok: valid && Object.values(bind).every(x => PATH.test(x)) && new Set(Object.values(bind)).size === 3,
        model: { name: o.id, format: "obj", source: doorSource(), bind, slot: DOOR_SLOTS[0], tree: TREE, ext: { ruin: spec } }
    };
}

export type TrapdoorOpts = Common & { folder: string, mode: "texture" | "model", model: string, texture: string, size: number, obj: boolean, sound: string, hand: boolean, prop: string, tag: string | null };

export function trapdoorPaths(o: { id: string, folder: string, model: string, texture: string }) {
    const auto = `${o.folder}/${o.id}`;
    return { model: o.model.trim() || auto, texture: o.texture.trim() || auto };
}

export function planTrapdoor(o: TrapdoorOpts): Plan | Spec {
    const p = trapdoorPaths(o);
    const own = o.mode === "model";
    const code = trapdoorCode(o, { model: own ? p.model : null, texture: p.texture, obj: o.obj, sound: o.sound, hand: o.hand, prop: o.prop, tag: o.tag });
    const files = o.id ? [{ path: p.texture, w: o.size, h: o.size }] : [];
    const ok = ID.test(o.id) && FOLDER.test(o.folder) && PATH.test(p.texture);
    if (own) return { files, code, ok: ok && PATH.test(p.model) };
    const spec: RuinSpec = { kind: "trapdoor", en: o.en, ja: o.ja, group: o.group, groupEn: o.groupEn, groupJa: o.groupJa, prop: o.prop, tag: o.tag, sound: o.sound, hand: o.hand };
    return { files, code, ok, model: { name: o.id, format: "obj", source: trapdoorSource(), bind: { texture: p.texture }, slot: TRAPDOOR_SLOTS[0], tree: TREE, ext: { ruin: spec } } };
}
