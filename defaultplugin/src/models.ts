import { Euler, Matrix4, Vector3 } from "three";
import { DEFAULT_ANIM, newLayer, uid, type Texture } from "./layers";
import { L } from "./i18n";

export class EmptyModel extends Error { }

export type ModelFormat = "java" | "bedrock" | "obj";
export type ModelEntry = { id: string, name: string, format: ModelFormat, source: string, bind: Record<string, string | null>, slot: string, hidden?: string[], file?: string, synced?: string, loose?: boolean, tree?: string, blend?: string[], group?: string, ext?: Record<string, unknown> };
export type Slot = { key: string, label: string, ref: string | null, w: number, h: number };
export type Face = "north" | "south" | "east" | "west" | "up" | "down";
export type Rect = [number, number, number, number];
export type UvRef =
    | { kind: "java", el: number, face: Face }
    | { kind: "box", bone: number, cube: number }
    | { kind: "bface", bone: number, cube: number, face: Face }
    | { kind: "obj", vt: number[] };
export type FaceInfo = { slot: number, part: number, dir: Face | null, poly: [number, number][], rect: Rect | null, ref: UvRef | null, clear?: boolean };
export type PartKind = "group" | "cube" | "mesh";
export type Part = { id: string, name: string, parent: number, kind: PartKind };
export type Geometry = { slots: Slot[], pos: number[], uv: number[], triSlot: number[], triFace: number[], faces: FaceInfo[], parts: Part[] };

type V3 = [number, number, number];
const FACES: Face[] = ["north", "south", "east", "west", "up", "down"];
const D = Math.PI / 180;

class Builder {
    slots: Slot[] = [];
    pos: number[] = [];
    uv: number[] = [];
    triSlot: number[] = [];
    triFace: number[] = [];
    faces: FaceInfo[] = [];
    parts: Part[] = [];
    part = -1;
    partIds = new Map<string, number>();

    findPart(id: string) {
        return this.partIds.get(id) ?? -1;
    }

    usePart(id: string, name: string, parent = -1, kind: PartKind = "cube") {
        let i = this.findPart(id);
        if (i < 0) {
            this.parts.push({ id, name, parent, kind });
            i = this.parts.length - 1;
            this.partIds.set(id, i);
        }
        this.part = i;
        return i;
    }

    slot(key: string, make: () => Omit<Slot, "key">) {
        let i = this.slots.findIndex(s => s.key === key);
        if (i < 0) {
            this.slots.push({ key, ...make() });
            i = this.slots.length - 1;
        }
        return i;
    }

    tri(slot: number, p: V3[], t: [number, number][], face: number) {
        for (let k = 0; k < 3; k++) {
            this.pos.push(...p[k]);
            this.uv.push(...t[k]);
        }
        this.triSlot.push(slot);
        this.triFace.push(face);
    }

    addFace(info: Omit<FaceInfo, "part">) {
        if (this.part < 0) this.usePart("all", "Model", -1, "mesh");
        this.faces.push({ ...info, part: this.part });
        return this.faces.length - 1;
    }

    quad(slot: number, corners: V3[], uvs: [number, number][], info: Omit<FaceInfo, "slot" | "poly" | "part"> = { dir: null, rect: null, ref: null }) {
        const f = this.addFace({ slot, poly: uvs, ...info });
        this.tri(slot, [corners[0], corners[3], corners[2]], [uvs[0], uvs[3], uvs[2]], f);
        this.tri(slot, [corners[0], corners[2], corners[1]], [uvs[0], uvs[2], uvs[1]], f);
    }

    done(): Geometry {
        if (!this.pos.length) throw new EmptyModel(L("The model has no faces."));
        return { slots: this.slots, pos: this.pos, uv: this.uv, triSlot: this.triSlot, triFace: this.triFace, faces: this.faces, parts: this.parts };
    }
}

function corners(face: Face, a: V3, b: V3): V3[] {
    const [x0, y0, z0] = a, [x1, y1, z1] = b;
    switch (face) {
        case "north": return [[x1, y1, z0], [x0, y1, z0], [x0, y0, z0], [x1, y0, z0]];
        case "south": return [[x0, y1, z1], [x1, y1, z1], [x1, y0, z1], [x0, y0, z1]];
        case "east": return [[x1, y1, z1], [x1, y1, z0], [x1, y0, z0], [x1, y0, z1]];
        case "west": return [[x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [x0, y0, z0]];
        case "up": return [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
        case "down": return [[x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0]];
    }
}

function uvCorners(r: [number, number, number, number], rotation = 0): [number, number][] {
    const [u0, v0, u1, v1] = r;
    const base: [number, number][] = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    const steps = ((Math.round(rotation / 90) % 4) + 4) % 4;
    return base.map((_, k) => base[(k - steps + 4) % 4]);
}

function apply(m: Matrix4, p: V3): V3 {
    const v = new Vector3(...p).applyMatrix4(m);
    return [v.x, v.y, v.z];
}

const num = (v: unknown, d = 0) => typeof v === "number" && isFinite(v) ? v : d;
const vec = (v: unknown, d: V3 = [0, 0, 0]): V3 => Array.isArray(v) && v.length >= 3 ? [num(v[0]), num(v[1]), num(v[2])] : d;

const CUBE_PARENTS: Record<string, Record<Face, string>> = {
    "cube": { north: "#north", south: "#south", east: "#east", west: "#west", up: "#up", down: "#down" },
    "cube_all": { north: "#all", south: "#all", east: "#all", west: "#all", up: "#all", down: "#all" },
    "cube_mirrored_all": { north: "#all", south: "#all", east: "#all", west: "#all", up: "#all", down: "#all" },
    "leaves": { north: "#all", south: "#all", east: "#all", west: "#all", up: "#all", down: "#all" },
    "cube_column": { north: "#side", south: "#side", east: "#side", west: "#side", up: "#end", down: "#end" },
    "cube_column_horizontal": { north: "#side", south: "#side", east: "#side", west: "#side", up: "#end", down: "#end" },
    "cube_bottom_top": { north: "#side", south: "#side", east: "#side", west: "#side", up: "#top", down: "#bottom" },
    "cube_top": { north: "#side", south: "#side", east: "#side", west: "#side", up: "#top", down: "#side" },
    "orientable": { north: "#front", south: "#side", east: "#side", west: "#side", up: "#top", down: "#top" },
    "orientable_with_bottom": { north: "#front", south: "#side", east: "#side", west: "#side", up: "#top", down: "#bottom" }
};

function shortName(v: string) {
    return v.replace(/^minecraft:/, "").replace(/^block\//, "").replace(/^item\//, "");
}

function defaultUv(face: Face, a: V3, b: V3): [number, number, number, number] {
    const [x0, y0, z0] = a, [x1, y1, z1] = b;
    switch (face) {
        case "north": return [16 - x1, 16 - y1, 16 - x0, 16 - y0];
        case "south": return [x0, 16 - y1, x1, 16 - y0];
        case "east": return [16 - z1, 16 - y1, 16 - z0, 16 - y0];
        case "west": return [z0, 16 - y1, z1, 16 - y0];
        case "up": return [x0, z0, x1, z1];
        case "down": return [x0, 16 - z1, x1, 16 - z0];
    }
}

function cubeElements(id: string) {
    const name = id.replace(/^minecraft:block\//, "");
    if (!id.startsWith("minecraft:block/") || !CUBE_PARENTS[name]) return null;
    const faces: Record<string, unknown> = {};
    for (const f of FACES) faces[f] = { texture: CUBE_PARENTS[name][f] };
    return [{ from: [0, 0, 0], to: [16, 16, 16], faces }];
}

const parentModels = new Map<string, any>();
const parentListeners = new Set<() => void>();
let parentSeq = 0;
export const SPRITE_PARENTS = new Set(["minecraft:item/generated", "minecraft:builtin/generated", "minecraft:item/handheld"]);

export class MissingParent extends Error {
    constructor(readonly id: string) {
        super(L("Parent model \"{id}\" was not found.", { id }));
    }
}

export function parentId(ref: unknown) {
    if (typeof ref !== "string") return null;
    const m = /^(?:([a-z0-9_.-]+):)?([a-z0-9_./-]+)$/.exec(ref.trim());
    return m ? (m[1] ?? "minecraft") + ":" + m[2] : null;
}

export function hasParentModel(id: string) {
    return parentModels.has(id);
}

export function getParentModel(id: string) {
    return parentModels.get(id);
}

export function addParentModels(list: [string, unknown][]) {
    let added = 0;
    for (const [id, j] of list) {
        if (!j || typeof j !== "object" || parentModels.has(id)) continue;
        parentModels.set(id, j);
        added++;
    }
    if (!added) return;
    parentSeq++;
    for (const f of parentListeners) f();
}

export function parentModelVersion() {
    return parentSeq;
}

export function onParentModels(f: () => void) {
    parentListeners.add(f);
    return () => { parentListeners.delete(f); };
}

export function inheritModel(j: any) {
    const chain: any[] = [j];
    let sprite = false, missing: string | null = null, cur = j;
    const seen = new Set<string>();
    for (;;) {
        const id = parentId(cur?.parent);
        if (!id || seen.has(id) || seen.size >= 32) break;
        seen.add(id);
        if (SPRITE_PARENTS.has(id)) {
            sprite = true;
            break;
        }
        if (id.startsWith("minecraft:builtin/")) break;
        const p = parentModels.get(id);
        if (!p) {
            missing = id;
            break;
        }
        chain.push(p);
        cur = p;
    }
    const textures: Record<string, string> = {};
    for (let i = chain.length - 1; i >= 0; i--) {
        const t = chain[i]?.textures;
        if (t && typeof t === "object") for (const [k, v] of Object.entries(t)) if (typeof v === "string") textures[k] = v;
    }
    let elements: any[] | undefined = chain.find(c => Array.isArray(c?.elements))?.elements;
    if (!elements && missing) {
        const cube = cubeElements(missing);
        if (cube) {
            elements = cube;
            missing = null;
        }
    }
    return { elements, textures, sprite: !elements && sprite, missing: elements ? null : missing };
}

function javaModel(j: any): Geometry {
    const inherited = inheritModel(j);
    const textures = inherited.textures;
    const elements = inherited.elements;
    const b = new Builder();
    const resolve = (ref: string) => {
        let v = ref, guard = 0;
        while (v.startsWith("#") && guard++ < 16) {
            const next = textures[v.slice(1)];
            if (typeof next !== "string") break;
            v = next;
        }
        return v;
    };
    const slotOf = (ref: string) => {
        const v = resolve(ref);
        const key = v.replace(/^minecraft:/, "");
        return b.slot(key, () => ({
            label: v.startsWith("#") ? v : shortName(v),
            ref: v.startsWith("#") ? null : key.replace(/^[a-z0-9_.-]+:/, ""),
            w: 16, h: 16
        }));
    };
    if (!elements) {
        if (inherited.sprite) {
            b.usePart("sprite", "Sprite");
            const s = slotOf("#layer0");
            b.quad(s, corners("south", [0, 0, 7.5], [16, 16, 8.5]), uvCorners([0, 0, 1, 1]), { dir: "south", rect: null, ref: null });
            b.quad(s, corners("north", [0, 0, 7.5], [16, 16, 8.5]), uvCorners([1, 0, 0, 1]), { dir: "north", rect: null, ref: null });
            return b.done();
        }
        if (inherited.missing) throw new MissingParent(inherited.missing);
        throw new Error(typeof j.parent === "string" ? L("Parent \"{id}\" is not supported.", { id: j.parent }) : L("The model has no elements."));
    }
    const owner = new Map<number, number>();
    const walk = (list: unknown, parent: number, path: string, depth: number) => {
        if (!Array.isArray(list) || depth > 32) return;
        list.forEach((g, gi) => {
            if (typeof g === "number") {
                if (parent >= 0) owner.set(g, parent);
                return;
            }
            if (!g || typeof g !== "object") return;
            const id = "g:" + path + gi;
            const pi = b.usePart(id, typeof g.name === "string" && g.name ? g.name : "group", parent, "group");
            walk(g.children, pi, id + "/", depth + 1);
        });
    };
    if (Array.isArray(j.elements)) walk(j.groups, -1, "", 0);
    elements.forEach((el, ei) => {
        b.usePart("e" + ei, typeof el.name === "string" && el.name ? el.name : Array.isArray(j.elements) ? "cube" : "Cube", owner.get(ei) ?? -1);
        const a = vec(el.from), c = vec(el.to, [16, 16, 16]);
        let m = new Matrix4();
        const rot = el.rotation;
        if (rot && typeof rot === "object" && num(rot.angle)) {
            const o = vec(rot.origin, [8, 8, 8]);
            const ang = num(rot.angle) * D;
            const axis = rot.axis === "x" ? new Vector3(1, 0, 0) : rot.axis === "z" ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0);
            m = new Matrix4().makeTranslation(o[0], o[1], o[2]).multiply(new Matrix4().makeRotationAxis(axis, ang));
            if (rot.rescale) {
                const k = 1 / Math.cos(ang);
                const sc = rot.axis === "x" ? [1, k, k] : rot.axis === "z" ? [k, k, 1] : [k, 1, k];
                m.multiply(new Matrix4().makeScale(sc[0], sc[1], sc[2]));
            }
            m.multiply(new Matrix4().makeTranslation(-o[0], -o[1], -o[2]));
        }
        for (const f of FACES) {
            const face = el.faces?.[f];
            if (!face || typeof face.texture !== "string") continue;
            const r: [number, number, number, number] = Array.isArray(face.uv) && face.uv.length >= 4 ? [num(face.uv[0]), num(face.uv[1]), num(face.uv[2]), num(face.uv[3])] : defaultUv(f, a, c);
            const s = slotOf(face.texture);
            const rect: Rect = [r[0] / 16, r[1] / 16, r[2] / 16, r[3] / 16];
            b.quad(s, corners(f, a, c).map(p => apply(m, p)), uvCorners(rect, num(face.rotation)), { dir: f, rect, ref: { kind: "java", el: ei, face: f } });
        }
    });
    return b.done();
}

function boxUv(u: number, v: number, w: number, h: number, d: number): Record<Face, [number, number, number, number]> {
    return {
        east: [u, v + d, u + d, v + d + h],
        north: [u + d, v + d, u + d + w, v + d + h],
        west: [u + d + w, v + d, u + 2 * d + w, v + d + h],
        south: [u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h],
        up: [u + d, v, u + d + w, v + d],
        down: [u + d + w, v + d, u + d + 2 * w, v]
    };
}

function pivotMatrix(pivot: V3, rotation: V3) {
    const p = new Vector3(-pivot[0], pivot[1], pivot[2]);
    const r = new Matrix4().makeRotationFromEuler(new Euler(-rotation[0] * D, -rotation[1] * D, rotation[2] * D, "ZYX"));
    return new Matrix4().makeTranslation(p.x, p.y, p.z).multiply(r).multiply(new Matrix4().makeTranslation(-p.x, -p.y, -p.z));
}

function bedrockGeo(j: any) {
    let geo: any, tw = 64, th = 64;
    if (Array.isArray(j["minecraft:geometry"])) {
        geo = j["minecraft:geometry"][0];
        tw = num(geo?.description?.texture_width, 64);
        th = num(geo?.description?.texture_height, 64);
    } else {
        const key = Object.keys(j).find(k => k.startsWith("geometry."));
        geo = key ? j[key] : null;
        tw = num(geo?.texturewidth, 64);
        th = num(geo?.textureheight, 64);
    }
    if (!geo) throw new Error(L("No geometry found."));
    return { geo, tw, th };
}

export const BONE_SLOT = "vmrm:slot";
export const SLOT_SIZES = "vmrm:slots";

function boneTexture(geo: any, bn: any, tw: number, th: number) {
    const key = typeof bn?.[BONE_SLOT] === "string" ? bn[BONE_SLOT] : "";
    const size = key ? geo?.description?.[SLOT_SIZES]?.[key] : null;
    return Array.isArray(size) && size.length >= 2 ? { key, tw: num(size[0], tw) || tw, th: num(size[1], th) || th } : { key: "texture", tw, th };
}

function bedrockModel(j: any): Geometry {
    const { geo, tw, th } = bedrockGeo(j);
    const bones: any[] = Array.isArray(geo.bones) ? geo.bones : [];
    const byName = new Map(bones.map(bn => [bn.name, bn]));
    const cache = new Map<string, Matrix4>();
    const world = (bn: any, depth = 0): Matrix4 => {
        if (cache.has(bn.name)) return cache.get(bn.name)!;
        const parent = bn.parent && byName.get(bn.parent);
        const base = parent && depth < 64 ? world(parent, depth + 1).clone() : new Matrix4();
        const m = base.multiply(pivotMatrix(vec(bn.pivot), vec(bn.rotation)));
        cache.set(bn.name, m);
        return m;
    };
    const b = new Builder();
    const fit = Math.min(1, 1024 / Math.max(tw, th));
    const s = b.slot("texture", () => ({ label: "Texture", ref: null, w: Math.max(1, Math.round(tw * fit)), h: Math.max(1, Math.round(th * fit)) }));
    const partOf = (bn: any, depth = 0): number => {
        const parent = bn.parent && byName.get(bn.parent);
        const pi = parent && depth < 64 ? partOf(parent, depth + 1) : -1;
        const id = "b:" + String(bn.name);
        const existing = b.findPart(id);
        return existing >= 0 ? existing : (b.usePart(id, String(bn.name ?? "bone"), pi, "group"), b.parts.length - 1);
    };
    bones.forEach((bn, bi) => {
        const bm = world(bn);
        const bonePart = partOf(bn);
        const bt = boneTexture(geo, bn, tw, th);
        const slot = bt.key === "texture" ? s : b.slot(bt.key, () => ({ label: bt.key[0].toUpperCase() + bt.key.slice(1), ref: null, w: Math.max(1, Math.round(bt.tw)), h: Math.max(1, Math.round(bt.th)) }));
        (Array.isArray(bn.cubes) ? bn.cubes : []).forEach((cube: any, ci: number) => {
            b.usePart("b:" + String(bn.name) + "#" + ci, String(bn.name ?? "cube"), bonePart);
            const o = vec(cube.origin), size = vec(cube.size), inf = num(cube.inflate);
            const from: V3 = [-(o[0] + size[0]) - inf, o[1] - inf, o[2] - inf];
            const to: V3 = [from[0] + size[0] + 2 * inf, from[1] + size[1] + 2 * inf, from[2] + size[2] + 2 * inf];
            const m = bm.clone();
            if (cube.rotation) m.multiply(pivotMatrix(vec(cube.pivot), vec(cube.rotation)));
            const mirror = cube.mirror ?? bn.mirror ?? false;
            let rects: Partial<Record<Face, [number, number, number, number]>>;
            if (Array.isArray(cube.uv)) {
                const box = boxUv(num(cube.uv[0]), num(cube.uv[1]), size[0], size[1], size[2]);
                rects = mirror ? { ...box, east: box.west, west: box.east } : box;
                if (mirror) for (const f of FACES) { const r = rects[f]!; rects[f] = [r[2], r[1], r[0], r[3]]; }
            } else if (cube.uv && typeof cube.uv === "object") {
                rects = {};
                for (const f of FACES) {
                    const fu = cube.uv[f];
                    if (!fu || !Array.isArray(fu.uv)) continue;
                    const u = num(fu.uv[0]), v = num(fu.uv[1]);
                    const sz = Array.isArray(fu.uv_size) ? [num(fu.uv_size[0]), num(fu.uv_size[1])] : [0, 0];
                    rects[f] = f === "up" || f === "down" ? [u + sz[0], v + sz[1], u, v] : [u, v, u + sz[0], v + sz[1]];
                }
            } else return;
            const box = Array.isArray(cube.uv);
            for (const f of FACES) {
                const r = rects[f];
                if (!r) continue;
                const rect: Rect = [r[0] / bt.tw, r[1] / bt.th, r[2] / bt.tw, r[3] / bt.th];
                b.quad(slot, corners(f, from, to).map(p => apply(m, p)), uvCorners(rect), {
                    dir: f, rect, ref: box ? { kind: "box", bone: bi, cube: ci } : { kind: "bface", bone: bi, cube: ci, face: f },
                    ...(inf > 0 ? { clear: true } : {})
                });
            }
        });
    });
    return b.done();
}

function dirOf(a: V3, b: V3, c: V3): Face {
    const n = new Vector3(...b).sub(new Vector3(...a)).cross(new Vector3(...c).sub(new Vector3(...a)));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    if (ay >= ax && ay >= az) return n.y > 0 ? "up" : "down";
    if (ax >= az) return n.x > 0 ? "east" : "west";
    return n.z > 0 ? "south" : "north";
}

function objModel(text: string): Geometry {
    const v: V3[] = [], vt: [number, number][] = [];
    const b = new Builder();
    let slot = -1;
    const useSlot = (name: string) => b.slot(name, () => ({ label: name, ref: null, w: 64, h: 64 }));
    const idx = (s: string, len: number) => {
        const n = parseInt(s, 10);
        return n < 0 ? len + n : n - 1;
    };
    for (const raw of text.split(/\r?\n/)) {
        const parts = raw.trim().split(/\s+/);
        if (parts[0] === "v") v.push([+parts[1], +parts[2], +parts[3]]);
        else if (parts[0] === "vt") vt.push([+parts[1], 1 - +(parts[2] ?? 0)]);
        else if (parts[0] === "usemtl") slot = useSlot(parts.slice(1).join(" ") || "Material");
        else if (parts[0] === "o" || parts[0] === "g") {
            const name = parts.slice(1).join(" ") || "Mesh";
            b.usePart("o:" + name, name, -1, "mesh");
        }
        else if (parts[0] === "f") {
            if (slot < 0) slot = useSlot("Material");
            const pts = parts.slice(1).map(p => {
                const [a, t] = p.split("/");
                const pi = idx(a, v.length), ti = t ? idx(t, vt.length) : -1;
                return { p: v[pi], t: vt[ti] ?? [0, 0] as [number, number], ti: vt[ti] ? ti : -1 };
            }).filter(x => x.p);
            if (pts.length < 3) continue;
            const f = b.addFace({ slot, dir: dirOf(pts[0].p, pts[1].p, pts[2].p), poly: pts.map(x => x.t), rect: null, ref: pts.every(x => x.ti >= 0) ? { kind: "obj", vt: pts.map(x => x.ti) } : null });
            for (let k = 1; k + 1 < pts.length; k++) b.tri(slot, [pts[0].p, pts[k].p, pts[k + 1].p], [pts[0].t, pts[k].t, pts[k + 1].t], f);
        }
    }
    return b.done();
}

export function detectFormat(name: string, text: string): ModelFormat {
    if (/\.obj$/i.test(name)) return "obj";
    const j = JSON.parse(text);
    if (j["minecraft:geometry"] || Object.keys(j).some(k => k.startsWith("geometry."))) return "bedrock";
    return "java";
}

export function parseModel(format: ModelFormat, text: string): Geometry {
    if (format === "obj") return objModel(text);
    const j = JSON.parse(text);
    return format === "bedrock" ? bedrockModel(j) : javaModel(j);
}

export function blankTexture(path: string, w: number, h: number): Texture {
    const layer = newLayer(w, h, "Layer 1");
    return { id: crypto.randomUUID(), path, w, h, layers: [layer], active: layer.id, frames: [{ id: uid(), layers: [layer], active: layer.id }], frame: 0, anim: { ...DEFAULT_ANIM }, animated: false };
}

export function baseName(file: string) {
    return file.replace(/\.(geo\.json|json|obj)$/i, "").toLowerCase().replace(/[^a-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "") || "model";
}

const round = (v: number) => Math.round(v * 10000) / 10000;

function compact(j: unknown) {
    return JSON.stringify(j, null, 2).replace(/\[\s*([-\d.,\seE+]+?)\s*\]/g, (_, nums: string) => "[" + nums.split(/[\s,]+/).filter(Boolean).join(", ") + "]") + "\n";
}

function javaElements(j: any) {
    if (!Array.isArray(j.elements)) {
        const from = inheritModel(j).elements;
        if (!from) return null;
        j.elements = structuredClone(from);
    }
    return j.elements as any[];
}

function writeJavaRect(j: any, ref: Extract<UvRef, { kind: "java" }>, rect: Rect) {
    const face = javaElements(j)?.[ref.el]?.faces?.[ref.face];
    if (face) face.uv = rect.map(v => round(v * 16));
}

function bedrockCube(j: any, bone: number, cube: number) {
    return bedrockGeo(j).geo.bones?.[bone]?.cubes?.[cube];
}

function boneSize(j: any, bone: number) {
    const { geo, tw, th } = bedrockGeo(j);
    return boneTexture(geo, geo.bones?.[bone], tw, th);
}

function writeBedrockRect(j: any, ref: Extract<UvRef, { kind: "bface" }>, rect: Rect) {
    const { tw, th } = boneSize(j, ref.bone);
    const cube = bedrockCube(j, ref.bone, ref.cube);
    if (!cube?.uv?.[ref.face]) return;
    const r = [rect[0] * tw, rect[1] * th, rect[2] * tw, rect[3] * th];
    const flip = ref.face === "up" || ref.face === "down";
    const u = flip ? r[2] : r[0], v = flip ? r[3] : r[1];
    cube.uv[ref.face].uv = [round(u), round(v)];
    cube.uv[ref.face].uv_size = [round(flip ? r[0] - r[2] : r[2] - r[0]), round(flip ? r[1] - r[3] : r[3] - r[1])];
}

export type UvEdit = { face: FaceInfo, rect?: Rect, du?: number, dv?: number };

export function editUv(format: ModelFormat, source: string, edits: UvEdit[]): string {
    if (format === "obj") {
        const lines = source.split(/\r?\n/);
        const vtLines: number[] = [];
        lines.forEach((l, i) => { if (/^\s*vt\s/.test(l)) vtLines.push(i); });
        const moved = new Set<number>();
        for (const e of edits) {
            if (e.face.ref?.kind !== "obj") continue;
            for (const t of e.face.ref.vt) {
                if (moved.has(t) || vtLines[t] == null) continue;
                moved.add(t);
                const parts = lines[vtLines[t]].trim().split(/\s+/);
                const u = +parts[1] + (e.du ?? 0), v = +(parts[2] ?? 0) - (e.dv ?? 0);
                lines[vtLines[t]] = "vt " + round(u) + " " + round(v);
            }
        }
        return lines.join("\n");
    }
    const j = JSON.parse(source);
    const boxes = new Set<string>();
    for (const e of edits) {
        const ref = e.face.ref, cur = e.face.rect;
        if (!ref || !cur) continue;
        const rect: Rect = e.rect ?? [cur[0] + (e.du ?? 0), cur[1] + (e.dv ?? 0), cur[2] + (e.du ?? 0), cur[3] + (e.dv ?? 0)];
        if (ref.kind === "java") writeJavaRect(j, ref, rect);
        else if (ref.kind === "bface") writeBedrockRect(j, ref, rect);
        else if (ref.kind === "box") {
            const key = ref.bone + ":" + ref.cube;
            if (boxes.has(key)) continue;
            boxes.add(key);
            const { tw, th } = boneSize(j, ref.bone);
            const cube = bedrockCube(j, ref.bone, ref.cube);
            if (cube && Array.isArray(cube.uv)) cube.uv = [round(cube.uv[0] + (e.du ?? 0) * tw), round(cube.uv[1] + (e.dv ?? 0) * th)];
        }
    }
    return compact(j);
}

export function rotateUv(source: string, face: FaceInfo) {
    const ref = face.ref;
    if (ref?.kind !== "java") return source;
    const j = JSON.parse(source);
    const f = javaElements(j)?.[ref.el]?.faces?.[ref.face];
    if (!f) return source;
    if (!Array.isArray(f.uv) && face.rect) f.uv = face.rect.map(v => round(v * 16));
    f.rotation = ((Number(f.rotation) || 0) + 90) % 360;
    if (!f.rotation) delete f.rotation;
    return compact(j);
}

export function canResize(face: FaceInfo) {
    return face.ref?.kind === "java" || face.ref?.kind === "bface";
}
