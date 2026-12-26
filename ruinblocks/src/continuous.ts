import type { Layout } from "./spec";

export type Dir = "down" | "up" | "north" | "south" | "west" | "east";
type V = [number, number, number];

export const DIRS: Dir[] = ["down", "up", "north", "south", "west", "east"];
const STEP: Record<Dir, V> = { down: [0, -1, 0], up: [0, 1, 0], north: [0, 0, -1], south: [0, 0, 1], west: [-1, 0, 0], east: [1, 0, 0] };
const OPPOSITE: Record<Dir, Dir> = { down: "up", up: "down", north: "south", south: "north", west: "east", east: "west" };
const FACE_CORNERS: Record<Dir, V[]> = {
    up: [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
    down: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
    north: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]],
    south: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
    west: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
    east: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]
};

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

function directionOf(v: V): Dir {
    if (v[0] > .5) return "east";
    if (v[0] < -.5) return "west";
    if (v[1] > .5) return "up";
    if (v[1] < -.5) return "down";
    if (v[2] > .5) return "south";
    return "north";
}

export type Frame = { origin: V, u: V, v: V, n: V, uMin: Dir, uMax: Dir, vMin: Dir, vMax: Dir };

export function faceFrame(side: Dir): Frame {
    const c = FACE_CORNERS[side];
    const u = sub(c[3], c[0]), v = sub(c[1], c[0]);
    const uMax = directionOf(u), vMax = directionOf(v);
    return { origin: c[0], u, v, n: STEP[side], uMin: OPPOSITE[uMax], uMax, vMin: OPPOSITE[vMax], vMax };
}

export function overlayUvAt(fu: number, fv: number, rotation: number, mirrorU: boolean, mirrorV: boolean): [number, number] {
    let tu: number, tv: number;
    switch (rotation & 3) {
        case 1: tu = fv; tv = 1 - fu; break;
        case 2: tu = 1 - fu; tv = 1 - fv; break;
        case 3: tu = 1 - fv; tv = fu; break;
        default: tu = fu; tv = fv;
    }
    if (mirrorU) tu = 1 - tu;
    if (mirrorV) tv = 1 - tv;
    return [tu, tv];
}

export type Part = "border" | "corner" | "outer_corner" | "flat_corner";
export type Piece = { part: Part, u0: number, v0: number, u1: number, v1: number, rotation: number, mirrorU: boolean, mirrorV: boolean };

function cornerCell(out: Piece[], u0: number, v0: number, t: number, uConn: boolean, vConn: boolean, diagConn: boolean, diagonalPair: boolean) {
    const isUMin = u0 < 8, isVMin = v0 < 8;
    const cell = { u0, v0, u1: u0 + t, v1: v0 + t };
    if (uConn && vConn) {
        if (diagConn) return;
        out.push({ part: "outer_corner", ...cell, rotation: diagonalPair ? 1 : 3, mirrorU: !isUMin, mirrorV: isVMin });
        return;
    }
    if (!uConn && !vConn) {
        out.push({ part: "corner", ...cell, rotation: diagonalPair ? 3 : 1, mirrorU: isUMin, mirrorV: !isVMin });
        return;
    }
    const disconnectedIsU = !uConn;
    out.push({ part: "flat_corner", ...cell, rotation: disconnectedIsU ? 1 : 0, mirrorU: false, mirrorV: disconnectedIsU ? isUMin : !isVMin });
}

export function facePieces(t: number, f: Frame, conn: (d: Dir) => boolean, diag: (a: Dir, b: Dir) => boolean): Piece[] {
    const out: Piece[] = [];
    const uMin = conn(f.uMin), uMax = conn(f.uMax), vMin = conn(f.vMin), vMax = conn(f.vMax);
    cornerCell(out, 0, 0, t, uMin, vMin, diag(f.uMin, f.vMin), true);
    cornerCell(out, 16 - t, 0, t, uMax, vMin, diag(f.uMax, f.vMin), false);
    cornerCell(out, 16 - t, 16 - t, t, uMax, vMax, diag(f.uMax, f.vMax), true);
    cornerCell(out, 0, 16 - t, t, uMin, vMax, diag(f.uMin, f.vMax), false);
    if (!uMin) out.push({ part: "border", u0: 0, v0: t, u1: t, v1: 16 - t, rotation: 1, mirrorU: false, mirrorV: true });
    if (!uMax) out.push({ part: "border", u0: 16 - t, v0: t, u1: 16, v1: 16 - t, rotation: 1, mirrorU: false, mirrorV: false });
    if (!vMin) out.push({ part: "border", u0: t, v0: 0, u1: 16 - t, v1: t, rotation: 0, mirrorU: false, mirrorV: false });
    if (!vMax) out.push({ part: "border", u0: t, v0: 16 - t, u1: 16 - t, v1: 16, rotation: 0, mirrorU: false, mirrorV: true });
    return out;
}

export function layoutBlocks(layout: Layout): V[] {
    const out: V[] = [];
    if (layout === "single") return [[0, 0, 0]];
    for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) {
        if (layout === "wall") {
            if (!(x === 2 && y === 2)) out.push([x, y, 0]);
            continue;
        }
        for (let z = 0; z < 3; z++) if (!(x === 2 && y === 2 && z === 2)) out.push([x, y, z]);
    }
    return out;
}

function variantOf(b: V, count: number) {
    if (count <= 1) return 0;
    let h = Math.imul(b[0] + 7, 73856093) ^ Math.imul(b[1] + 11, 19349663) ^ Math.imul(b[2] + 13, 83492791);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h ^= h >>> 12;
    return (h >>> 0) % count;
}

export const EPSILON = .02;

type Quad = { slot: string, p: V[], t: [number, number][] };

export function continuousQuads(layout: Layout, t: number, variants: number): Quad[] {
    const blocks = layoutBlocks(layout);
    const key = (x: number, y: number, z: number) => x + "," + y + "," + z;
    const filled = new Set(blocks.map(b => key(...b)));
    const has = (b: V, ...dirs: Dir[]) => {
        const p = [...b] as V;
        for (const d of dirs) for (let i = 0; i < 3; i++) p[i] += STEP[d][i];
        return filled.has(key(...p));
    };
    const pool = ["base", ...Array.from({ length: variants }, (_, i) => "variant_" + (i + 1))];
    const quads: Quad[] = [];
    for (const b of blocks) {
        const center = pool[variantOf(b, pool.length)];
        for (const side of DIRS) {
            if (has(b, side)) continue;
            const f = faceFrame(side);
            const at = (u: number, v: number, lift: number): V => [0, 1, 2].map(i => 16 * (b[i] + f.origin[i]) + u * f.u[i] + v * f.v[i] + lift * f.n[i]) as V;
            quads.push({
                slot: center,
                p: [at(0, 0, 0), at(0, 16, 0), at(16, 16, 0), at(16, 0, 0)],
                t: [[0, 0], [0, 1], [1, 1], [1, 0]]
            });
            for (const piece of facePieces(t, f, d => has(b, d), (a, c) => has(b, a, c))) {
                const { u0, v0, u1, v1 } = piece;
                const uv = (fu: number, fv: number) => overlayUvAt(fu, fv, piece.rotation, piece.mirrorU, piece.mirrorV);
                quads.push({
                    slot: piece.part,
                    p: [at(u0, v0, EPSILON), at(u0, v1, EPSILON), at(u1, v1, EPSILON), at(u1, v0, EPSILON)],
                    t: [uv(0, 0), uv(0, 1), uv(1, 1), uv(1, 0)]
                });
            }
        }
    }
    return quads;
}

const num = (v: number) => String(Math.round(v * 10000) / 10000);

export function continuousObj(layout: Layout, t: number, variants: number) {
    const quads = continuousQuads(layout, t, variants);
    const order = ["base", ...Array.from({ length: variants }, (_, i) => "variant_" + (i + 1)), "border", "corner", "outer_corner", "flat_corner"];
    const lines = ["o " + layout];
    let n = 0;
    for (const slot of order) {
        const list = quads.filter(q => q.slot === slot);
        if (!list.length) continue;
        lines.push("usemtl " + slot);
        for (const q of list) {
            for (const p of q.p) lines.push(`v ${num(p[0])} ${num(p[1])} ${num(p[2])}`);
            for (const [u, v] of q.t) lines.push(`vt ${num(u)} ${num(1 - v)}`);
            lines.push(`f ${n + 1}/${n + 1} ${n + 2}/${n + 2} ${n + 3}/${n + 3} ${n + 4}/${n + 4}`);
            n += 4;
        }
    }
    return lines.join("\n") + "\n";
}

const DARK = 0x4f5459ff, BASE = 0x9a9fa4ff;

export function doorPixels(half: "bottom" | "top", size: number): number[] {
    const s = size / 16;
    const px = new Array(size * size).fill(BASE);
    const [y0, y1] = half === "top" ? [14 * s, 16 * s] : [0, s];
    for (let y = y0; y < y1; y++) for (let x = 11 * s; x < 13 * s; x++) px[y * size + x] = DARK;
    return px;
}

export function outlinePixels(part: string, w: number, h: number): number[] {
    const px = new Array(w * h).fill(0);
    if (part === "base" || part.startsWith("variant_")) return px.fill(BASE);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const edge = part === "border" || part === "flat_corner" ? y === 0
            : part === "corner" ? y === 0 || x === 0
            : part === "outer_corner" ? x === 0 && y === 0 : false;
        if (edge) px[y * w + x] = DARK;
    }
    return px;
}
