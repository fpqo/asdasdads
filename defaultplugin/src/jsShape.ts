import type { QuickJSContext, QuickJSHandle, QuickJSRuntime } from "quickjs-emscripten-core";
import { errorText, PRELUDE, quickjs, toScript } from "./jsBrush";
import { L } from "./i18n";

export type ShapeLang = "js" | "ts";
export type ShapeDef = { id: string, name: string, script: string, lang?: ShapeLang, builtin?: boolean };
type Cell = [number, number];
type Compiled = { run: (a: Cell, b: Cell, filled: boolean) => Cell[] } | { error: string };

const TIME_MS = 150;
const MEMORY = 32 * 1024 * 1024;
const MAX_CELLS = 65536;
const MAX_CACHE = 16;

const RUNNER = `
(() => {
    const shape = typeof globalThis.__brush === "function" ? globalThis.__brush : null;
    if (!shape) throw new Error("export default function (a, b, g) { ... } is missing.");
    globalThis.__run = (ax, ay, bx, by, filled) => {
        const MAX = ${MAX_CELLS};
        const cells = new Map();
        const pt = p => Array.isArray(p) ? p : [p.x, p.y];
        const plot = (x, y) => {
            x = Math.round(x); y = Math.round(y);
            if (!isFinite(x) || !isFinite(y) || cells.size >= MAX) return;
            cells.set(x + "," + y, [x, y]);
        };
        const line = (x0, y0, x1, y1) => {
            x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
            if (![x0, y0, x1, y1].every(isFinite)) return;
            const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
            let err = dx + dy, n = 0;
            for (;;) {
                plot(x0, y0);
                if ((x0 === x1 && y0 === y1) || ++n > MAX) break;
                const e2 = 2 * err;
                if (e2 >= dy) { err += dy; x0 += sx; }
                if (e2 <= dx) { err += dx; y0 += sy; }
            }
        };
        const poly = (pts, close = true) => {
            const p = pts.map(pt);
            for (let i = 0; i + 1 < p.length; i++) line(p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]);
            if (close && p.length > 2) line(p[p.length - 1][0], p[p.length - 1][1], p[0][0], p[0][1]);
        };
        const enclosed = (x0, y0, x1, y1) => {
            const out = new Set(), stack = [[x0 - 1, y0 - 1]];
            while (stack.length) {
                const [px, py] = stack.pop(), k = px + "," + py;
                if (px < x0 - 1 || px > x1 + 1 || py < y0 - 1 || py > y1 + 1 || out.has(k) || cells.has(k)) continue;
                out.add(k);
                stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
            }
            const inner = [];
            for (let py = y0; py <= y1; py++) for (let px = x0; px <= x1; px++) {
                const k = px + "," + py;
                if (!out.has(k) && !cells.has(k)) inner.push([px, py]);
            }
            for (const [px, py] of inner) plot(px, py);
        };
        const fill = (x, y) => {
            if (!cells.size) return;
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const [cx, cy] of cells.values()) { x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy); }
            if (x === undefined || y === undefined) return enclosed(x0, y0, x1, y1);
            x = Math.round(x); y = Math.round(y);
            const seeds = cells.has(x + "," + y) ? [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]] : [[x, y]];
            for (const s of seeds) {
                const seen = new Set(), stack = [s], found = [];
                let open = false;
                while (stack.length && !open) {
                    const [px, py] = stack.pop(), k = px + "," + py;
                    if (seen.has(k) || cells.has(k)) continue;
                    if (px < x0 || px > x1 || py < y0 || py > y1 || found.length > MAX) { open = true; break; }
                    seen.add(k);
                    found.push([px, py]);
                    stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
                }
                if (!open && found.length) { for (const [px, py] of found) plot(px, py); return; }
            }
        };
        const rect = (x0, y0, x1, y1) => poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
        const a = { x: ax, y: ay }, b = { x: bx, y: by };
        shape(a, b, { line, plot, poly, fill, rect, filled: !!filled, cx: (ax + bx) / 2, cy: (ay + by) / 2, w: Math.abs(bx - ax) + 1, h: Math.abs(by - ay) + 1 });
        const out = new Float64Array(cells.size * 2);
        let n = 0;
        for (const [x, y] of cells.values()) { out[n++] = x; out[n++] = y; }
        return out.buffer;
    };
})();
`;

const cache = new Map<string, Compiled>();
const owned = new Map<string, { rt: QuickJSRuntime, ctx: QuickJSContext, fn: QuickJSHandle }>();

function compile(src: string, lang: ShapeLang): Compiled {
    const engine = quickjs()!;
    let code: string;
    try {
        code = toScript(src, lang);
    } catch (e) {
        return { error: e instanceof Error ? e.message.split("\n")[0] : String(e) };
    }
    const rt = engine.newRuntime();
    rt.setMemoryLimit(MEMORY);
    rt.setMaxStackSize(512 * 1024);
    let deadline = Date.now() + TIME_MS;
    rt.setInterruptHandler(() => Date.now() > deadline);
    const ctx = rt.newContext();
    for (const part of [PRELUDE, code, RUNNER]) {
        deadline = Date.now() + TIME_MS;
        const r = ctx.evalCode(part, "shape.js");
        if (r.error) {
            const message = errorText(ctx, r.error);
            ctx.dispose();
            rt.dispose();
            return { error: message };
        }
        r.value.dispose();
    }
    const fn = ctx.getProp(ctx.global, "__run");
    owned.set(lang + "\u0000" + src, { rt, ctx, fn });
    const run = (a: Cell, b: Cell, filled: boolean): Cell[] => {
        deadline = Date.now() + TIME_MS;
        const args = [ctx.newNumber(a[0]), ctx.newNumber(a[1]), ctx.newNumber(b[0]), ctx.newNumber(b[1]), filled ? ctx.true : ctx.false];
        const r = ctx.callFunction(fn, ctx.undefined, ...args);
        args.slice(0, 4).forEach(x => x.dispose());
        if (r.error) {
            r.error.dispose();
            return [];
        }
        const buf = ctx.getArrayBuffer(r.value);
        const n = new Float64Array(buf.value.slice().buffer);
        buf.dispose();
        r.value.dispose();
        const out: Cell[] = new Array(n.length >> 1);
        for (let i = 0; i + 1 < n.length; i += 2) out[i >> 1] = [n[i], n[i + 1]];
        return out;
    };
    return { run };
}

function compiled(src: string, lang: ShapeLang): Compiled | null {
    if (!quickjs()) return null;
    const key = lang + "\u0000" + src;
    const hit = cache.get(key);
    if (hit) return hit;
    if (cache.size >= MAX_CACHE) {
        const old = cache.keys().next().value!;
        cache.delete(old);
        const o = owned.get(old);
        if (o) { owned.delete(old); try { o.fn.dispose(); o.ctx.dispose(); o.rt.dispose(); } catch { } }
    }
    const c = compile(src, lang);
    cache.set(key, c);
    return c;
}

export function shapeError(src: string, lang: ShapeLang = "js"): string | null {
    if (!src.trim()) return L("Script is empty.");
    const c = compiled(src, lang);
    if (!c) return null;
    return "error" in c ? c.error : null;
}

export function scriptShapeCells(def: ShapeDef, a: Cell, b: Cell, filled: boolean): Cell[] {
    const c = compiled(def.script, def.lang ?? "js");
    if (!c || "error" in c) return [];
    return c.run(a, b, filled);
}

export const BUILTIN_SHAPES: ShapeDef[] = [
    {
        id: "triangle", name: "Triangle", builtin: true, script: `export default (a, b, { poly, fill, filled }) => {
    const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
    const mid = (a.x + b.x) / 2;
    poly([[mid, top], [b.x, bottom], [a.x, bottom]]);
    if (filled) fill();
};
`
    },
    {
        id: "star", name: "Star", builtin: true, script: `export default (a, b, { poly, fill, filled, cx, cy }) => {
    const rx = Math.abs(b.x - a.x) / 2, ry = Math.abs(b.y - a.y) / 2;
    const points = [];
    for (let i = 0; i < 10; i++) {
        const t = -Math.PI / 2 + i * Math.PI / 5;
        const k = i % 2 ? 0.45 : 1;
        points.push([cx + Math.cos(t) * rx * k, cy + Math.sin(t) * ry * k]);
    }
    poly(points);
    if (filled) fill();
};
`
    },
    {
        id: "arrow", name: "Arrow", builtin: true, script: `export default (a, b, { line, poly, fill, filled }) => {
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const len = Math.max(2, Math.hypot(b.x - a.x, b.y - a.y) / 3);
    const wing = s => [b.x + Math.cos(ang + Math.PI + s * Math.PI / 6) * len, b.y + Math.sin(ang + Math.PI + s * Math.PI / 6) * len];
    line(a.x, a.y, b.x, b.y);
    if (filled) {
        poly([[b.x, b.y], wing(-1), wing(1)]);
        fill();
    } else {
        for (const s of [-1, 1]) line(b.x, b.y, ...wing(s));
    }
};
`
    }
];

export const SHAPE_TEMPLATE = `export default (a, b, { line, poly, fill, filled, cx, cy }) => {
    poly([[cx, a.y], [b.x, cy], [cx, b.y], [a.x, cy]]);
    if (filled) fill();
};
`;
