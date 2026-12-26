import { useEffect, useState } from "react";
import { newQuickJSWASMModuleFromVariant, type QuickJSContext, type QuickJSHandle, type QuickJSWASMModule } from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-singlefile-browser-release-sync";
import { transform } from "sucrase";
import { L } from "./i18n";
import { runtime } from "./runtime";

export type ScriptLang = "molang" | "js" | "ts";
export type Tri = { n: number, d: Float64Array };
type Cells = [number, number, number][];
type Combine = "multiply" | "threshold";
type Split = { combine: Combine, variants: number, texture: boolean };
type Entry = {
    run: (size: number, x: number, y: number, seed: number) => Tri,
    split: Split | null,
    tip: (size: number, seed: number) => Float64Array | null,
    tex: (x0: number, y0: number, w: number, h: number) => Float64Array | null,
    tips: Map<number, Float64Array>,
    tiles: Map<number, Float64Array>,
    bytes: number,
    slow: boolean,
    warm: Set<number>,
    checking: boolean,
    dispose: () => void
};
type Compiled = Entry | { error: string };

const TIME_MS = 200;
const MEMORY = 32 * 1024 * 1024;
const MAX_CACHE = 48;
const CACHE_BYTES = 64 * 1024 * 1024;
const TILE = 16;
const MAX_VARIANTS = 4096;
const EMPTY: Tri = { n: 0, d: new Float64Array(0) };
let engine: QuickJSWASMModule | null = null;
const waiting = new Set<() => void>();

export const jsEngine = newQuickJSWASMModuleFromVariant(variant).then(m => {
    engine = m;
    for (const f of waiting) f();
    waiting.clear();
    return m;
}).catch(() => null);

export function quickjs() {
    return engine;
}

export function jsReady() {
    return !!engine;
}

export function onJsReady(f: () => void) {
    if (engine) f();
    else waiting.add(f);
    return () => { waiting.delete(f); };
}

export const PRELUDE = `(() => {
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (x, y, s = 0) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const noise = (x, y, s = 0) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi; const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy); return lerp(lerp(hash(xi, yi, s), hash(xi + 1, yi, s), u), lerp(hash(xi, yi + 1, s), hash(xi + 1, yi + 1, s), u), v); };
const fbm = (x, y, octaves = 4, s = 0) => { let a = 0, w = .5, t = 0; for (let i = 0; i < octaves; i++) { a += noise(x, y, s + i) * w; t += w; x *= 2; y *= 2; w *= .5; } return a / t; };
globalThis.clamp = clamp; globalThis.lerp = lerp; globalThis.smoothstep = smoothstep; globalThis.hash = hash; globalThis.noise = noise; globalThis.fbm = fbm;
})();
`;

const RUNNER = `
(() => {
    const brush = typeof globalThis.__brush === "function" ? globalThis.__brush : typeof globalThis.brush === "function" ? globalThis.brush : null;
    if (!brush) throw new Error("export default function (v) { ... } is missing.");
    let buf = new Float64Array(0);
    globalThis.__run = (size, x, y, seed) => {
        let s = seed;
        const r = (size - 1) / 2, off = Math.floor(r);
        if (buf.length < size * size * 3) buf = new Float64Array(size * size * 3);
        const out = buf, v = { x: 0, y: 0, px: 0, py: 0, size, r, d: 0, rand: 0, seed };
        let n = 0;
        for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
            const dx = i - off, dy = j - off;
            v.x = dx; v.y = dy; v.px = x + dx; v.py = y + dy; v.size = size; v.r = r; v.d = Math.hypot(i - r, j - r);
            v.rand = (s = (s * 16807) % 2147483647) / 2147483647; v.seed = seed;
            const k = +brush(v);
            if (k > 0 && isFinite(k)) { out[n++] = dx; out[n++] = dy; out[n++] = Math.round(Math.min(1, k) * 1000) / 1000; }
        }
        return out.buffer.slice(0, n * 8);
    };
})();
`;

const SPLIT_RUNNER = `
(() => {
    const T = typeof tip === "function" ? tip : null;
    const X = typeof texture === "function" ? texture : null;
    const at = () => { globalThis.__at = true; return NaN; };
    globalThis.__at = false;
    globalThis.__tip = (size, seed) => {
        const r = (size - 1) / 2, off = Math.floor(r), out = new Float64Array(size * size);
        const v = { x: 0, y: 0, get px() { return at(); }, get py() { return at(); }, size, r, d: 0, get rand() { return at(); }, seed };
        for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
            v.x = i - off; v.y = j - off; v.size = size; v.r = r; v.d = Math.hypot(i - r, j - r); v.seed = seed;
            out[j * size + i] = +T(v);
        }
        return out.buffer;
    };
    globalThis.__tex = (x0, y0, w, h) => {
        const out = new Float64Array(w * h);
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out[j * w + i] = +X(x0 + i, y0 + j);
        return out.buffer;
    };
    globalThis.__meta = JSON.stringify([typeof T, typeof X, typeof combine === "undefined" ? null : combine, typeof variants === "undefined" ? null : variants]);
})();
`;

const SPLIT_NAMES = ["tip", "texture", "combine", "variants"];

function exportsOf(code: string) {
    const out = new Set<string>();
    for (const m of code.matchAll(/(?:^|\n)\s*export\s+(?:async\s+)?(?:function\s*\*?|const|let|var)\s*([A-Za-z_$][\w$]*)/g)) out.add(m[1]);
    return out;
}


export function errorText(ctx: QuickJSContext, h: QuickJSHandle) {
    const e = ctx.dump(h);
    h.dispose();
    if (e && typeof e === "object") return String(e.message ?? e.name ?? "Error");
    return String(e);
}

const cache = new Map<string, Compiled>();
const warned = new Set<string>();
let used = 0;

function keep(e: Entry, b: number) {
    e.bytes += b;
    used += b;
}

function clear(e: Entry) {
    used -= e.bytes;
    e.tips.clear(); e.tiles.clear(); e.bytes = 0; e.warm.clear();
}

function trim(current: Entry) {
    for (const c of cache.values()) {
        if (used <= CACHE_BYTES * 0.75) return;
        if (!("error" in c) && c !== current) clear(c);
    }
    if (used > CACHE_BYTES) clear(current);
}

function compile(src: string, lang: ScriptLang, key: string): Compiled {
    let code: string;
    let names: Set<string>;
    try {
        const plain = lang === "ts" ? transform(src, { transforms: ["typescript"], disableESTransforms: true }).code : src;
        names = exportsOf(plain);
        code = strip(plain);
    } catch (e) {
        return { error: e instanceof Error ? e.message.split("\n")[0] : String(e) };
    }
    const declared = SPLIT_NAMES.filter(n => names.has(n));
    if (declared.length && !names.has("tip")) return { error: L("Export tip as well.") };
    const rt = engine!.newRuntime();
    rt.setMemoryLimit(MEMORY);
    rt.setMaxStackSize(512 * 1024);
    let deadline = Date.now() + TIME_MS;
    rt.setInterruptHandler(() => Date.now() > deadline);
    const ctx = rt.newContext();
    const handles: QuickJSHandle[] = [];
    const dispose = () => { for (const h of handles) h.dispose(); handles.length = 0; ctx.dispose(); rt.dispose(); };
    for (const part of [PRELUDE, code, RUNNER, ...(declared.length ? [SPLIT_RUNNER] : [])]) {
        deadline = Date.now() + TIME_MS;
        const r = ctx.evalCode(part, "brush.js");
        if (r.error) {
            const message = errorText(ctx, r.error);
            dispose();
            return { error: message };
        }
        r.value.dispose();
    }
    const grab = (name: string) => { const h = ctx.getProp(ctx.global, name); handles.push(h); return h; };
    const fn = grab("__run");
    const tipFn = declared.length ? grab("__tip") : null, texFn = declared.length ? grab("__tex") : null;
    const e: Entry = {
        run: () => EMPTY, split: null, tip: () => null, tex: () => null,
        tips: new Map(), tiles: new Map(), bytes: 0, slow: false, warm: new Set(), checking: false, dispose: () => { try { dispose(); } catch { } }
    };
    const stopped = () => {
        e.slow = true;
        if (warned.has(key)) return;
        warned.add(key);
        runtime.api?.notify(L("A brush script took too long and was stopped."), "error");
    };
    const buffer = (fnh: QuickJSHandle, nums: number[]): Float64Array | null => {
        if (e.slow) return null;
        deadline = Date.now() + TIME_MS;
        const args = nums.map(n => ctx.newNumber(n));
        const r = ctx.callFunction(fnh, ctx.undefined, ...args);
        args.forEach(a => a.dispose());
        if (r.error) {
            if (/interrupted/i.test(errorText(ctx, r.error))) stopped();
            return null;
        }
        const b = ctx.getArrayBuffer(r.value);
        const out = new Float64Array(b.value.slice().buffer);
        b.dispose();
        r.value.dispose();
        return out;
    };
    e.run = (size, x, y, seed) => {
        const d = buffer(fn, [size, x, y, seed]);
        return d ? { n: d.length / 3, d } : EMPTY;
    };
    if (declared.length) {
        const meta = ctx.getProp(ctx.global, "__meta");
        const [tipType, texType, combine, variants] = JSON.parse(ctx.getString(meta)) as [string, string, unknown, unknown];
        meta.dispose();
        let error: string | null = null;
        if (tipType !== "function") error = L("tip must be a function.");
        else if (names.has("texture") && texType !== "function") error = L("texture must be a function.");
        else if (names.has("combine") && combine !== "multiply" && combine !== "threshold") error = L("combine must be \"multiply\" or \"threshold\".");
        else if (names.has("variants") && !(Number.isInteger(variants) && (variants as number) >= 1 && (variants as number) <= MAX_VARIANTS)) error = L("variants must be a whole number from 1 to {n}.", { n: MAX_VARIANTS });
        if (error) { dispose(); return { error }; }
        e.split = { combine: (combine as Combine | null) ?? "multiply", variants: (variants as number | null) ?? 1, texture: names.has("texture") };
        e.tip = (size, seed) => buffer(tipFn!, [size, seed]);
        e.tex = (x0, y0, w, h) => buffer(texFn!, [x0, y0, w, h]);
        if (!splitMatches(e)) {
            const at = ctx.getProp(ctx.global, "__at");
            const usedPosition = ctx.dump(at) === true;
            at.dispose();
            dispose();
            return { error: usedPosition ? L("tip cannot use v.px, v.py or v.rand.") : L("tip and texture do not give the same result as export default.") };
        }
    }
    return e;
}

function strip(code: string) {
    return code.replace(/\bexport\s+default\s+/, "globalThis.__brush = ").replace(/^\s*export\s+(?=(async\s+)?(function|const|let|var)\b)/gm, "");
}

export function toScript(src: string, lang: ScriptLang) {
    return strip(lang === "ts" ? transform(src, { transforms: ["typescript"], disableESTransforms: true }).code : src);
}

function tipOf(e: Entry, size: number, rep: number) {
    const k = size * (MAX_VARIANTS + 1) + rep;
    let t = e.tips.get(k);
    if (!t) {
        t = e.tip(size, rep) ?? new Float64Array(size * size).fill(NaN);
        e.tips.set(k, t);
        keep(e, t.byteLength);
        if (e.split!.variants > 1 && !e.checking) warmLater(e, size);
    }
    return t;
}

let windowBuf = new Float64Array(0);

function textureWindow(e: Entry, x0: number, y0: number, w: number, h: number) {
    if (e.checking) return e.tex(x0, y0, w, h) ?? new Float64Array(w * h).fill(NaN);
    if (windowBuf.length < w * h) windowBuf = new Float64Array(w * h);
    const out = windowBuf;
    const tx0 = Math.floor(x0 / TILE), ty0 = Math.floor(y0 / TILE), tx1 = Math.floor((x0 + w - 1) / TILE), ty1 = Math.floor((y0 + h - 1) / TILE);
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
        const k = (tx + 0x100000) * 0x200000 + (ty + 0x100000);
        let tile = e.tiles.get(k);
        if (!tile) {
            tile = e.tex(tx * TILE, ty * TILE, TILE, TILE) ?? new Float64Array(TILE * TILE).fill(NaN);
            e.tiles.set(k, tile);
            keep(e, tile.byteLength);
        }
        const ax = Math.max(x0, tx * TILE), bx = Math.min(x0 + w, tx * TILE + TILE), ay = Math.max(y0, ty * TILE), by = Math.min(y0 + h, ty * TILE + TILE);
        for (let y = ay; y < by; y++) {
            const src = (y - ty * TILE) * TILE - tx * TILE, dst = (y - y0) * w - x0;
            for (let x = ax; x < bx; x++) out[dst + x] = tile[src + x];
        }
    }
    return out;
}

let splitBuf = new Float64Array(0);

function splitStamp(e: Entry, size: number, x: number, y: number, seed: number): Tri {
    const sp = e.split!;
    const t = tipOf(e, size, (seed - 1) % sp.variants + 1);
    const off = Math.floor((size - 1) / 2);
    const tex = sp.texture ? textureWindow(e, x - off, y - off, size, size) : null;
    const threshold = sp.combine === "threshold";
    if (splitBuf.length < size * size * 3) splitBuf = new Float64Array(size * size * 3);
    const d = splitBuf;
    let n = 0;
    for (let j = 0, p = 0; j < size; j++) for (let i = 0; i < size; i++, p++) {
        const k = tex === null ? t[p] : threshold ? (t[p] > tex[p] ? 1 : 0) : t[p] * tex[p];
        if (k > 0 && isFinite(k)) { d[n++] = i - off; d[n++] = j - off; d[n++] = Math.round(Math.min(1, k) * 1000) / 1000; }
    }
    if (used > CACHE_BYTES) trim(e);
    return { n: n / 3, d };
}

function splitMatches(e: Entry) {
    e.checking = true;
    try {
        return sameAsDefault(e);
    } finally {
        e.checking = false;
    }
}

function sameAsDefault(e: Entry) {
    for (const size of [1, 2, 5, 9, 16]) for (const [x, y, seed] of [[0, 0, 1], [37, -5, 98], [1000, 333, 1234567]]) {
        const a = e.run(size, x, y, seed);
        if (e.slow) return true;
        const b = splitStamp(e, size, x, y, seed);
        if (a.n !== b.n) return false;
        for (let i = 0; i < a.n * 3; i++) if (!Object.is(a.d[i], b.d[i])) return false;
    }
    return true;
}

const idle: (f: () => void) => void = typeof requestIdleCallback === "function" ? f => { requestIdleCallback(f, { timeout: 500 }); } : f => { const t = setTimeout(f, 16) as unknown as { unref?: () => void }; t.unref?.(); };

function warmLater(e: Entry, size: number) {
    if (e.warm.has(size)) return;
    e.warm.add(size);
    let rep = 1;
    const step = () => {
        if (![...cache.values()].includes(e) || e.slow) return;
        const until = performance.now() + 6;
        for (; rep <= e.split!.variants && performance.now() < until; rep++) {
            if (used > CACHE_BYTES * 0.75) return;
            tipOf(e, size, rep);
        }
        if (rep <= e.split!.variants) idle(step);
    };
    idle(step);
}

function compiled(src: string, lang: ScriptLang): Compiled | null {
    if (!engine) return null;
    const key = lang + "\u0000" + src;
    const hit = cache.get(key);
    if (hit) {
        cache.delete(key);
        cache.set(key, hit);
        return hit;
    }
    if (cache.size >= MAX_CACHE) {
        const old = cache.keys().next().value!;
        const o = cache.get(old)!;
        cache.delete(old);
        if (!("error" in o)) { clear(o); o.dispose(); }
    }
    const c = compile(src, lang, key);
    cache.set(key, c);
    return c;
}

export function jsError(src: string, lang: ScriptLang): string | null {
    if (!src.trim()) return L("Script is empty.");
    const c = compiled(src, lang);
    if (!c) return null;
    if ("error" in c) return c.error;
    return c.slow ? L("A brush script took too long and was stopped.") : null;
}

export function jsTri(src: string, lang: ScriptLang, size: number, x: number, y: number, random: () => number): Tri {
    const c = compiled(src, lang);
    if (!c || "error" in c) return EMPTY;
    const s = Math.max(1, Math.min(64, Math.round(size)));
    const seed = 1 + Math.floor(random() * 2147483645);
    if (c.slow) return EMPTY;
    return c.split ? splitStamp(c, s, x, y, seed) : c.run(s, x, y, seed);
}

export function jsStamp(src: string, lang: ScriptLang) {
    return ({ size, x, y, random }: { size: number, x: number, y: number, random: () => number }): Cells => {
        const t = jsTri(src, lang, size, x, y, random);
        const out: Cells = new Array(t.n);
        for (let i = 0; i < t.n; i++) out[i] = [t.d[i * 3], t.d[i * 3 + 1], t.d[i * 3 + 2]];
        return out;
    };
}

export function useJsReady() {
    const [ready, setReady] = useState(jsReady());
    useEffect(() => onJsReady(() => setReady(true)), []);
    return ready;
}

export const JS_TEMPLATES: Record<"js" | "ts", string> = {
    js: `export default (v) => {
    if (v.d > v.r + 0.5) return 0;
    return 1 - v.d / (v.r + 1);
};
`,
    ts: `type Cell = { x: number, y: number, px: number, py: number, size: number, r: number, d: number, rand: number, seed: number };

export default function (v: Cell): number {
    if (v.d > v.r + 0.5) return 0;
    return 1 - v.d / (v.r + 1);
}
`
};
