import { grayValue, over, valueToMask } from "./layers";

export type GradientKind = "linear" | "radial" | "diamond" | "square" | "conic";
export const GRADIENT_KINDS: GradientKind[] = ["linear", "radial", "diamond", "square", "conic"];
export type GradientPattern = "bayer" | "noise";

export type GradientSettings = {
    stops: string[],
    angle: number,
    smooth: boolean,
    steps: number | null,
    kind: GradientKind,
    rough: number,
    pattern: GradientPattern,
    grain: number,
    center: [number, number] | null
};

export type GradientShape = Omit<GradientSettings, "stops">;

export const DEFAULT_GRADIENT: GradientSettings = { stops: ["#000000ff", "#ffffffff"], angle: 0, smooth: true, steps: null, kind: "linear", rough: 0, pattern: "bayer", grain: 1, center: null };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function cleanGradient(g: Partial<GradientSettings> | null | undefined): GradientSettings {
    const stops = Array.isArray(g?.stops) ? g!.stops.filter(s => typeof s === "string" && /^#[0-9a-f]{8}$/i.test(s)).slice(0, 16) : [];
    const angle = typeof g?.angle === "number" && isFinite(g.angle) ? normAngle(g.angle) : 0;
    const num = (v: unknown, lo: number, hi: number, d: number) => typeof v === "number" && isFinite(v) ? clamp(Math.round(v), lo, hi) : d;
    const c = g?.center;
    const center: [number, number] | null = Array.isArray(c) && c.length === 2 && c.every(v => typeof v === "number" && isFinite(v)) ? [clamp(c[0], 0, 1), clamp(c[1], 0, 1)] : null;
    return {
        stops: stops.length >= 2 ? stops : DEFAULT_GRADIENT.stops,
        angle,
        smooth: g?.smooth !== false,
        steps: g?.steps == null ? null : num(g.steps, 2, 64, 2),
        kind: GRADIENT_KINDS.includes(g?.kind as GradientKind) ? g!.kind as GradientKind : "linear",
        rough: num(g?.rough, 0, 100, 0),
        pattern: g?.pattern === "noise" ? "noise" : "bayer",
        grain: num(g?.grain, 1, 16, 1),
        center
    };
}

export function normAngle(a: number) {
    const r = Math.round(a) % 360;
    return r < 0 ? r + 360 : r;
}

export type AreaBox = { x0: number, y0: number, x1: number, y1: number };

export function areaBox(w: number, h: number, area: Uint8Array | null): AreaBox | null {
    if (!area) return w && h ? { x0: 0, y0: 0, x1: w, y1: h } : null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (!area[y * w + x]) continue;
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x + 1 > x1) x1 = x + 1;
        if (y + 1 > y1) y1 = y + 1;
    }
    return x0 === Infinity ? null : { x0, y0, x1, y1 };
}

export function centerOf(box: AreaBox, center: [number, number] | null): [number, number] {
    const [fx, fy] = center ?? [.5, .5];
    return [box.x0 + fx * (box.x1 - box.x0), box.y0 + fy * (box.y1 - box.y0)];
}

export function relativeCenter(box: AreaBox, p: [number, number]): [number, number] {
    const w = Math.max(1e-9, box.x1 - box.x0), h = Math.max(1e-9, box.y1 - box.y0);
    return [clamp((p[0] - box.x0) / w, 0, 1), clamp((p[1] - box.y0) / h, 0, 1)];
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function noise(x: number, y: number) {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function ch(v: number, s: number) {
    return (v >>> s) & 255;
}

function mix(a: number, b: number, k: number) {
    if (k <= 0) return a >>> 0;
    if (k >= 1) return b >>> 0;
    const aa = (a & 255) / 255, ba = (b & 255) / 255;
    const oa = aa + (ba - aa) * k;
    if (oa <= 0) return 0;
    const c = (s: number) => Math.round((ch(a, s) * aa * (1 - k) + ch(b, s) * ba * k) / oa) & 255;
    return ((c(24) << 24) | (c(16) << 16) | (c(8) << 8) | Math.round(oa * 255)) >>> 0;
}

export function gradientLevels(values: number[], smooth: boolean, steps: number | null) {
    const n = values.length;
    if (smooth || n < 2) return values.map(v => v >>> 0);
    const s = Math.max(2, steps ?? n);
    return Array.from({ length: s }, (_, j) => {
        const f = j * (n - 1) / (s - 1);
        const i = Math.min(n - 2, Math.floor(f + 1e-9));
        return mix(values[i], values[i + 1], f - i);
    });
}

function levelColor(levels: number[], smooth: boolean, t: number, thr: number, rough: number) {
    const m = levels.length;
    if (m === 1) return levels[0];
    t = clamp(t, 0, 1);
    const p = smooth ? t * (m - 1) : clamp(t * m - .5, 0, m - 1);
    const j = Math.min(m - 2, Math.floor(p));
    const k = p - j;
    if (smooth) {
        if (rough <= 0) return mix(levels[j], levels[j + 1], k);
        const sub = Math.max(1, Math.round(2 ** ((1 - rough) * 5)));
        const q = k * sub, qi = Math.floor(q);
        return mix(levels[j], levels[j + 1], (qi + (q - qi > thr ? 1 : 0)) / sub);
    }
    return levels[k > .5 + (thr - .5) * rough ? j + 1 : j];
}

export function gradientPixels(base: number[], w: number, h: number, area: Uint8Array | null, values: number[], g: GradientShape, mask: boolean) {
    const out = base.slice();
    if (!values.length) return out;
    const box = areaBox(w, h, area);
    if (!box) return out;
    const b = Math.max(1, Math.round(g.grain) || 1);
    const rad = g.angle * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad);
    const [cx, cy] = centerOf(box, g.center);
    const measure = (x: number, y: number) => {
        const dx = x - cx, dy = y - cy;
        const u = dx * cos + dy * sin, v = dy * cos - dx * sin;
        switch (g.kind) {
            case "radial": return Math.hypot(dx, dy);
            case "diamond": return Math.abs(u) + Math.abs(v);
            case "square": return Math.max(Math.abs(u), Math.abs(v));
            case "conic": {
                const a = Math.atan2(v, u);
                return a < 0 ? a + 2 * Math.PI : a;
            }
            default: return x * cos + y * sin;
        }
    };
    const d = new Float64Array(w * h);
    let lo = Infinity, hi = -Infinity;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (area && !area[i]) continue;
        const m = measure((Math.floor(x / b) + .5) * b, (Math.floor(y / b) + .5) * b);
        d[i] = m;
        if (m < lo) lo = m;
        if (m > hi) hi = m;
    }
    if (g.kind === "conic") {
        lo = 0;
        hi = 2 * Math.PI;
    } else if (g.kind !== "linear") lo = 0;
    const span = hi - lo;
    const levels = gradientLevels(values, g.smooth, g.steps);
    const rough = clamp(g.rough, 0, 100) / 100;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (area && !area[i]) continue;
        const t = span > 1e-9 ? (d[i] - lo) / span : 0;
        let thr = .5;
        if (rough > 0) {
            const bx = Math.floor(x / b), by = Math.floor(y / b);
            thr = g.pattern === "noise" ? noise(bx, by) : (BAYER[(by & 3) * 4 + (bx & 3)] + .5) / 16;
        }
        const col = levelColor(levels, g.smooth, t, thr, rough);
        out[i] = mask ? valueToMask(over(grayValue(base[i]), col, 1)) : over(base[i], col, 1);
    }
    return out;
}

export function intersect(a: Uint8Array | null, b: Uint8Array | null) {
    if (!a) return b;
    if (!b) return a;
    const out = new Uint8Array(a.length);
    for (let i = 0; i < a.length; i++) out[i] = a[i] && b[i] ? 1 : 0;
    return out;
}
