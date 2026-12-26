type V3 = [number, number, number];
type UV = [number, number];
export type Quad = { slot: string, p: V3[], t: UV[] };

type Face = { uv?: number[], texture?: string, rotation?: number };
type Element = { from: number[], to: number[], rotation?: { origin?: number[], axis?: string, angle?: number }, faces?: Record<string, Face> };
type JavaModel = { parent?: string, textures?: Record<string, string>, elements?: Element[] };

const DIRS = ["north", "south", "east", "west", "up", "down"] as const;
type Dir = typeof DIRS[number];

export function defaultUv(dir: Dir, f: number[], t: number[]): number[] {
    if (dir === "down") return [f[0], 16 - t[2], t[0], 16 - f[2]];
    if (dir === "up") return [f[0], f[2], t[0], t[2]];
    if (dir === "north") return [16 - t[0], 16 - t[1], 16 - f[0], 16 - f[1]];
    if (dir === "south") return [f[0], 16 - t[1], t[0], 16 - f[1]];
    if (dir === "west") return [f[2], 16 - t[1], t[2], 16 - f[1]];
    return [16 - t[2], 16 - t[1], 16 - f[2], 16 - f[1]];
}

function corners(dir: Dir, f: number[], t: number[]): V3[] {
    const [fx, fy, fz] = f, [tx, ty, tz] = t;
    if (dir === "north") return [[tx, ty, fz], [fx, ty, fz], [fx, fy, fz], [tx, fy, fz]];
    if (dir === "south") return [[fx, ty, tz], [tx, ty, tz], [tx, fy, tz], [fx, fy, tz]];
    if (dir === "east") return [[tx, ty, tz], [tx, ty, fz], [tx, fy, fz], [tx, fy, tz]];
    if (dir === "west") return [[fx, ty, fz], [fx, ty, tz], [fx, fy, tz], [fx, fy, fz]];
    if (dir === "up") return [[fx, ty, fz], [tx, ty, fz], [tx, ty, tz], [fx, ty, tz]];
    return [[fx, fy, tz], [tx, fy, tz], [tx, fy, fz], [fx, fy, fz]];
}

function rotateAbout(p: V3, origin: number[], axis: string, deg: number): V3 {
    const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    const x = p[0] - origin[0], y = p[1] - origin[1], z = p[2] - origin[2];
    if (axis === "x") return [p[0], origin[1] + c * y - s * z, origin[2] + s * y + c * z];
    if (axis === "z") return [origin[0] + c * x - s * y, origin[1] + s * x + c * y, p[2]];
    return [origin[0] + c * x + s * z, p[1], origin[2] - s * x + c * z];
}

function resolve(textures: Record<string, string>, ref: string | undefined): string | null {
    let r = ref ?? "";
    for (let i = 0; i < 8 && r.startsWith("#"); i++) r = textures[r.slice(1)] ?? "";
    return r && !r.startsWith("#") ? r : null;
}

export function parseJava(source: string): JavaModel | null {
    try {
        const j = JSON.parse(source);
        return j && typeof j === "object" ? j as JavaModel : null;
    } catch {
        return null;
    }
}

export function javaQuads(model: JavaModel, slotOf: (ref: string) => string | null): Quad[] {
    const out: Quad[] = [];
    const textures = model.textures ?? {};
    for (const el of model.elements ?? []) {
        if (!Array.isArray(el.from) || !Array.isArray(el.to)) continue;
        for (const dir of DIRS) {
            const face = el.faces?.[dir];
            if (!face) continue;
            const ref = resolve(textures, face.texture);
            const slot = ref ? slotOf(ref) : null;
            if (!slot) continue;
            const [u1, v1, u2, v2] = Array.isArray(face.uv) && face.uv.length === 4 ? face.uv : defaultUv(dir, el.from, el.to);
            const [tl, tr, br, bl] = corners(dir, el.from, el.to);
            const pos: V3[] = [tl, bl, br, tr];
            const uv: UV[] = [[u1, v1], [u1, v2], [u2, v2], [u2, v1]];
            const k = (((Math.round((face.rotation ?? 0) / 90)) % 4) + 4) % 4;
            const r = el.rotation;
            const p = pos.map(v => r && r.angle ? rotateAbout(v, r.origin ?? [8, 8, 8], r.axis ?? "y", r.angle) : v);
            out.push({ slot, p, t: p.map((_, j) => uv[(j + k) % 4]) });
        }
    }
    return out;
}

export function turnY(quads: Quad[], deg: number): Quad[] {
    const a = deg * Math.PI / 180, c = Math.round(Math.cos(a) * 1e6) / 1e6, s = Math.round(Math.sin(a) * 1e6) / 1e6;
    return quads.map(q => ({ ...q, p: q.p.map(([x, y, z]) => [8 + c * (x - 8) - s * (z - 8), y, 8 + s * (x - 8) + c * (z - 8)] as V3) }));
}

export function shift(quads: Quad[], dx: number, dy = 0, dz = 0): Quad[] {
    return quads.map(q => ({ ...q, p: q.p.map(([x, y, z]) => [x + dx, y + dy, z + dz] as V3) }));
}

const num = (n: number) => String(Math.round(n * 1e5) / 1e5);

export function quadsObj(name: string, quads: Quad[], order?: string[]) {
    const slots = [...new Set([...(order ?? []), ...quads.map(q => q.slot)])];
    const lines = ["o " + name];
    let n = 0;
    for (const slot of slots) {
        const list = quads.filter(q => q.slot === slot);
        if (!list.length) continue;
        lines.push("usemtl " + slot);
        for (const q of list) {
            for (const p of q.p) lines.push(`v ${num(p[0] / 16)} ${num(p[1] / 16)} ${num(p[2] / 16)}`);
            for (const [u, v] of q.t) lines.push(`vt ${num(u / 16)} ${num(1 - v / 16)}`);
            lines.push(`f ${n + 1}/${n + 1} ${n + 2}/${n + 2} ${n + 3}/${n + 3} ${n + 4}/${n + 4}`);
            n += 4;
        }
    }
    return lines.join("\n") + "\n";
}

export type Composite = { source: string, bind: Record<string, string | null>, blend?: string[] };
type Lookup = (ref: string) => string | null;

class Slots {
    bind: Record<string, string | null> = {};
    private by = new Map<string, string>();
    constructor(private toPath: (ref: string) => string | null, fixed: Record<string, string> = {}) {
        for (const [k, ref] of Object.entries(fixed)) {
            this.bind[k] = toPath(ref);
            this.by.set(ref, k);
        }
    }
    of = (ref: string) => {
        const hit = this.by.get(ref);
        if (hit) return hit;
        const base = ref.slice(ref.lastIndexOf("/") + 1).toLowerCase().replace(/[^a-z0-9_]/g, "_") || "texture";
        let name = base, i = 2;
        while (name in this.bind) name = base + "_" + i++;
        this.bind[name] = this.toPath(ref);
        this.by.set(ref, name);
        return name;
    };
}

export function loadJava(source: string | null, lookup: Lookup): JavaModel | null {
    let cur = source ? parseJava(source) : null;
    if (!cur) return null;
    let textures: Record<string, string> = {};
    let elements: Element[] | undefined;
    for (let i = 0; cur && i < 8; i++) {
        textures = { ...(cur.textures ?? {}), ...textures };
        if (!elements && Array.isArray(cur.elements)) elements = cur.elements;
        const parent: unknown = (cur as { parent?: unknown }).parent;
        const next: string | null = typeof parent === "string" ? lookup(parent) : null;
        cur = next ? parseJava(next) : null;
    }
    return elements ? { textures, elements } : null;
}

export function connectedComposite(core: string | null, north: string | null, texRef: string, lookup: Lookup, toPath: (ref: string) => string | null): Composite | null {
    const c = loadJava(core, lookup), n = loadJava(north, lookup);
    if (!c || !n) return null;
    const slots = new Slots(toPath, { texture: texRef });
    const over = (m: JavaModel): JavaModel => ({ ...m, textures: { ...m.textures, "0": texRef } });
    const arm = javaQuads(over(n), slots.of);
    const quads = [...javaQuads(over(c), slots.of), ...[0, 90, 180, 270].flatMap(d => turnY(arm, d))];
    return quads.length ? { source: quadsObj("connected", quads, ["texture"]), bind: slots.bind } : null;
}

export function stackableComposite(sources: (string | null)[], lookup: Lookup, toPath: (ref: string) => string | null): Composite | null {
    const slots = new Slots(toPath);
    const quads: Quad[] = [];
    sources.forEach((src, i) => {
        const m = loadJava(src, lookup);
        if (m) quads.push(...shift(javaQuads(m, slots.of), i * 20));
    });
    return quads.length ? { source: quadsObj("stackable", quads), bind: slots.bind } : null;
}

type FlatPreview = { sheets?: { path: string, w: number, h: number }[], item?: string, sprouts?: { texture: string, perFace: number, min: number, max: number, tilt: number }[], sproutView?: "one" | "off" };

function seeded(seed: number) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function sproutCross(slot: string, base: V3, scale: number, angle: number, tilt: number, lean: number): Quad[] {
    const half = 8 * scale, height = 16 * scale;
    const side = Math.sin(tilt) * height;
    const up: V3 = [Math.cos(lean) * side, Math.cos(tilt) * height, Math.sin(lean) * side];
    const out: Quad[] = [];
    for (let plane = 0; plane < 2; plane++) {
        const th = angle + plane * Math.PI / 2;
        const ax: V3 = [Math.cos(th) * half, 0, Math.sin(th) * half];
        const bl: V3 = [base[0] - ax[0], base[1], base[2] - ax[2]];
        const br: V3 = [base[0] + ax[0], base[1], base[2] + ax[2]];
        const tr: V3 = [br[0] + up[0], br[1] + up[1], br[2] + up[2]];
        const tl: V3 = [bl[0] + up[0], bl[1] + up[1], bl[2] + up[2]];
        out.push({ slot, p: [tl, bl, br, tr], t: [[0, 0], [0, 16], [16, 16], [16, 0]] });
        out.push({ slot, p: [tr, br, bl, tl], t: [[16, 0], [16, 16], [0, 16], [0, 0]] });
    }
    return out;
}

export const FLAT_SPROUT_LIMIT = 800;

export function flatComposite(s: FlatPreview, selected?: string): Composite | null {
    const sheets = s.sheets ?? [];
    if (!sheets.length) return null;
    const bind: Record<string, string | null> = {};
    const quads: Quad[] = [];
    const sproutSlot = new Map<string, string>();
    for (const x of s.sprouts ?? []) if (x.texture && !sproutSlot.has(x.texture)) sproutSlot.set(x.texture, "sprout_" + sproutSlot.size);
    let ox = 0;
    sheets.forEach((sh, i) => {
        const key = "sheet_" + i, w = sh.w * 16, h = sh.h * 16;
        bind[key] = sh.path;
        quads.push(...javaQuads({ elements: [{ from: [ox, 0, 0], to: [ox + w, 0, h], faces: { up: { uv: [0, 0, 16, 16], texture: key } } }] }, ref => ref));
        for (let bx = 0; bx < sh.w; bx++) for (let bz = 0; bz < sh.h; bz++) {
            const rand = seeded(((i * 131 + bx) * 977 + bz) * 7919 + 17);
            for (const sp of s.sprouts ?? []) {
                const slot = sproutSlot.get(sp.texture);
                if (!slot) continue;
                if (s.sproutView === "off" || (s.sproutView === "one" && slot !== selected)) continue;
                const whole = Math.floor(sp.perFace);
                const count = whole + (rand() < sp.perFace - whole ? 1 : 0);
                for (let n = 0; n < count && quads.length < FLAT_SPROUT_LIMIT * 4; n++) {
                    const u = 1.5 + rand() * 13, v = 1.5 + rand() * 13;
                    const scale = sp.min + rand() * (sp.max - sp.min);
                    const angle = rand() * Math.PI / 2, tilt = rand() * sp.tilt * Math.PI / 180, lean = rand() * Math.PI * 2;
                    quads.push(...sproutCross(slot, [ox + bx * 16 + u, 0, bz * 16 + v], scale, angle, tilt, lean));
                }
            }
        }
        ox += w + 8;
    });
    if (s.item) {
        bind.item = s.item;
        quads.push(...javaQuads({ elements: [{ from: [ox, 0, 0], to: [ox + 16, 16, 0], faces: { south: { uv: [0, 0, 16, 16], texture: "item" } } }] }, ref => ref));
        ox += 24;
    }
    for (const key of sproutSlot.values()) {
        quads.push(...javaQuads({ elements: [{ from: [ox, 0, 0], to: [ox + 16, 16, 0], faces: { south: { uv: [0, 0, 16, 16], texture: key } } }] }, ref => ref));
        ox += 24;
    }
    for (const [path, key] of sproutSlot) bind[key] = path;
    return { source: quadsObj("flat", quads, Object.keys(bind)), bind, blend: [...sproutSlot.values()] };
}

export function boxModel(texture: string, boxes: number[][]) {
    const elements = boxes.map(b => {
        const f = b.slice(0, 3), t = b.slice(3);
        return { from: f, to: t, faces: Object.fromEntries(DIRS.map(d => [d, { uv: defaultUv(d, f, t), texture: "#0" }])) };
    });
    return JSON.stringify({ parent: "block/block", textures: { "0": texture, particle: texture }, elements }, null, 2) + "\n";
}

export function retexturedObj(source: string, slot: string) {
    return source.split(/\r?\n/).filter(l => !/^\s*mtllib\s/.test(l)).map(l => /^\s*usemtl\s/.test(l) ? "usemtl " + slot : l).join("\n");
}

export function iconComposite(model: { format: string, source: string } | null, texRef: string, lookup: Lookup, toPath: (ref: string) => string | null): Composite | null {
    if (!model) return null;
    if (model.format === "obj") return /^\s*f\s/m.test(model.source) ? { source: retexturedObj(model.source, "texture"), bind: { texture: toPath(texRef) } } : null;
    const m = loadJava(model.source, lookup);
    if (!m) return null;
    const slots = new Slots(toPath, { texture: texRef });
    const quads = javaQuads({ ...m, textures: { ...m.textures, "0": texRef } }, slots.of);
    return quads.length ? { source: quadsObj("door", quads, ["texture"]), bind: slots.bind } : null;
}
