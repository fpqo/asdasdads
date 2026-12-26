import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync } from "node:zlib";
import { MOLANG, MOLANG_TABLE, TEMPLATE_WALK, JS, SHAPES, PLUGIN_WALK, PACK } from "./examples.mjs";
import { CLI, MANIFEST, PERMISSIONS_DOC, EVENTS_DOC, TYPES, UNIONS, THEME_KEYS_DOC, PAINT_KEYS_DOC, GLASS_DOC, API_MANIFEST, API_LOCALE, API_WALK } from "./api.mjs";
import { PERMISSIONS, EVENT_PERMISSIONS, validateManifest, validateLocale } from "../../../sdk/shared.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../..");
const SRC = join(ROOT, "defaultplugin/src");
const OUT = join(ROOT, "docs/script-drawing.html");
const esbuild = await import(pathToFileURL(join(ROOT, "defaultplugin/node_modules/esbuild/lib/main.js")).href);
const ja = JSON.parse(readFileSync(join(ROOT, "defaultplugin/locales/ja.json"), "utf8"));
const FA = join(ROOT, "defaultplugin/node_modules/@fortawesome/fontawesome-free/svgs/solid");
const FA_VERSION = JSON.parse(readFileSync(join(ROOT, "defaultplugin/node_modules/@fortawesome/fontawesome-free/package.json"), "utf8")).version;

const tmp = mkdtempSync(join(tmpdir(), "vmrm-doc-"));
const stub = join(tmp, "react.mjs");
writeFileSync(stub, `const noop = () => {};
export const useState = v => [typeof v === "function" ? v() : v, noop];
export const useEffect = noop, useLayoutEffect = noop, createElement = noop, jsx = noop, jsxs = noop;
export const useCallback = f => f, useMemo = f => f(), memo = f => f, forwardRef = f => f;
export const useRef = v => ({ current: v }), useContext = () => null, useSyncExternalStore = (s, g) => g();
export const createContext = v => ({ Provider: noop, Consumer: noop, v });
export const Fragment = "f";
export default { useState, useEffect, useLayoutEffect, createElement, useCallback, useMemo, memo, forwardRef, useRef, useContext, useSyncExternalStore, createContext, Fragment };
`);
const sdkStub = join(tmp, "sdk.mjs");
writeFileSync(sdkStub, "export const definePlugin = p => p;\n");
const entry = join(tmp, "entry.ts");
const src = f => JSON.stringify(join(SRC, f).replace(/\\/g, "/"));
writeFileSync(entry, [
    `export { check, evaluate, parse } from ${src("molang")};`,
    `export { scriptError, scriptStamp, fromFile, parseBrushes, parseBrushObject, stampCells, attrsOf, pixelTools, bundleJson, brushJson, SCRIPT_VARS } from ${src("brushes")};`,
    `export { jsEngine, jsError, PRELUDE, JS_TEMPLATES } from ${src("jsBrush")};`,
    `export { shapeError, scriptShapeCells, BUILTIN_SHAPES, SHAPE_TEMPLATE } from ${src("jsShape")};`,
    `export { startStroke, strokeCells, line } from ${src("paint")};`,
    `export { constrain } from ${src("shapes")};`,
    `export { TEMPLATES, paramsOf } from ${src("brushTemplates")};`,
    `export { runtime } from ${src("runtime")};`,
    `export { MARK } from ${JSON.stringify(join(ROOT, "vmrm/src/ui/mark").replace(/\\/g, "/"))};`,
    `export { cross, hatch } from ${JSON.stringify(join(HERE, "plugin-example").replace(/\\/g, "/"))};`,
    `export { default as apiPlugin } from ${JSON.stringify(join(HERE, "plugin-api-example").replace(/\\/g, "/"))};`
].join("\n"));
const bundle = join(tmp, "vm.mjs");
await esbuild.build({
    entryPoints: [entry], bundle: true, platform: "node", format: "esm", outfile: bundle, logLevel: "error",
    alias: { "react": stub, "react/jsx-runtime": stub, "react-dom": stub, "vmrm-sdk": sdkStub },
    loader: { ".vmbrush": "json", ".vmbrushpack": "json", ".svg": "text", ".png": "dataurl" }
});
const vm = await import(pathToFileURL(bundle).href);
rmSync(tmp, { recursive: true, force: true });

const fillVars = (s, vars) => vars ? s.replace(/\{(\w+)\}/g, (m, k) => k in vars ? String(vars[k]) : m) : s;
const PLUGIN_TOOL = "my.plugin:hatch";
const notices = [];
vm.runtime.api = {
    pixelTools: () => [...vm.pixelTools.map(t => ({ ...t, key: "vmrm.default:" + t.id })), { id: "hatch", name: "Hatch", icon: "", pixel: vm.hatch, key: PLUGIN_TOOL }],
    brushes: () => [],
    i18n: { t: (s, vars) => fillVars(ja[s] ?? s, vars) },
    notify: (message, kind) => notices.push([message, kind])
};
const quick = await vm.jsEngine;
if (!quick) throw new Error("QuickJS did not load");

const failures = [];
const must = (ok, what) => { if (!ok) failures.push(what); };

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = buf => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, c]);
}
function png(w, h, rgba) {
    const raw = Buffer.alloc((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
    const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
    return "data:image/png;base64," + file.toString("base64");
}
const hexValue = hex => (parseInt(hex.slice(1), 16) * 256 + 255) >>> 0;
function pixelsToPng(w, h, values) {
    const rgba = new Uint8Array(w * h * 4);
    values.forEach((v, i) => { rgba[i * 4] = v >>> 24; rgba[i * 4 + 1] = (v >>> 16) & 255; rgba[i * 4 + 2] = (v >>> 8) & 255; rgba[i * 4 + 3] = v & 255; });
    return png(w, h, rgba);
}
function cellsPng(cells, color, pad = 1) {
    if (!cells.length) return { url: pixelsToPng(1, 1, [0]), w: 1, h: 1 };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of cells) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    const w = x1 - x0 + 1 + pad * 2, h = y1 - y0 + 1 + pad * 2;
    const values = new Array(w * h).fill(0);
    const c = hexValue(color) & 0xffffff00;
    for (const [x, y, s = 1] of cells) {
        const i = (y - y0 + pad) * w + (x - x0 + pad);
        const a = Math.round(Math.max(0, Math.min(1, s)) * 255);
        if (a > (values[i] & 255)) values[i] = (c | a) >>> 0;
    }
    return { url: pixelsToPng(w, h, values), w, h };
}

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const reseed = s => { seed = s; };

function defOf(file, extra = {}) {
    return { id: file.name, key: "doc:" + file.name, ...vm.fromFile(file), ...extra };
}
function settingOf(file) {
    return { size: file.size ?? 1, opacity: file.opacity ?? 100, overlap: file.overlap ?? false, ...vm.attrsOf(file) };
}
function pathOf(kind, w, h) {
    const pts = [];
    const n = 28;
    for (let i = 0; i <= n; i++) {
        const t = i / n, x = Math.round(7 + t * (w - 14));
        if (kind === "fill") continue;
        if (kind === "wave") pts.push([x, Math.round(h / 2 + Math.sin(t * Math.PI * 2) * (h / 2 - 8))]);
        else pts.push([x, Math.round(h / 2)]);
    }
    if (kind === "fill") for (let y = 5, k = 0; y <= h - 5; y += 4, k++) pts.push(...(k % 2 ? [[w - 7, y], [7, y]] : [[7, y], [w - 7, y]]));
    return pts;
}
function stroke(def, setting, color, { w = 96, h = 30, base = null, path = "wave", tool = "vmrm.default:pen", cells = null } = {}) {
    const fill = base ? hexValue(base) : 0;
    const layer = { id: "l", name: "l", kind: "normal", visible: true, opacity: 100, blend: "normal", clip: false, px: new Array(w * h).fill(fill), mask: null };
    const tex = { id: "t", path: "t", w, h, layers: [layer], active: "l", frames: [], frame: 0 };
    const st = vm.startStroke({ brush: def, setting, tool, color: hexValue(color), mask: false, layerId: "l", sel: null }, tex, layer);
    if (cells) vm.strokeCells(st, cells, false);
    else {
        let prev = null;
        for (const p of pathOf(path, w, h)) {
            if (!prev) vm.strokeCells(st, [p], false);
            else vm.strokeCells(st, vm.line(prev[0], prev[1], p[0], p[1]), true);
            prev = p;
        }
    }
    return { url: pixelsToPng(w, h, st.px), w, h };
}
function stamps(def, file, color, sizes, count = 1) {
    const out = [];
    for (const size of sizes) for (let k = 0; k < count; k++) {
        const cells = vm.stampCells(def, size, 20 + k * 13, 20, rnd, vm.attrsOf(file));
        out.push({ size, ...cellsPng(cells, color) });
    }
    return out;
}

const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const num = v => Number.isInteger(v) ? String(v) : String(+v.toFixed(4));

const ATTR_LABEL = [["size", "Size", ""], ["opacity", "Opacity", "%"], ["spacing", "Spacing", "%"], ["overlap", "Overlap", ""], ["angle", "Angle", "°"], ["angleJitter", "Angle ±", "°"], ["angleStep", "Angle Step", "°"], ["sizeJitter", "Size ±", "%"], ["scatter", "Scatter", "%"]].map(([k, en, unit]) => [k, ja[en] ?? en, unit]);
const LABEL = Object.fromEntries(ATTR_LABEL.map(([k, label]) => [k, label]));
function settingsLine(file) {
    return ATTR_LABEL.filter(([k]) => file[k] !== undefined && file[k] !== false).map(([k, label, unit]) => `${label} ${file[k] === true ? "オン" : file[k] + unit}`).join(" · ");
}

const brushFiles = [];
const molangRuns = MOLANG.map(ex => {
    const err = vm.scriptError(ex.script, "molang");
    must(err === null, `molang ${ex.id}: ${err}`);
    const file = { format: "vmrm-brush", version: 1, name: ex.name, ...ex.file, script: ex.script, group: PACK.group };
    brushFiles.push(file);
    const def = defOf(file);
    reseed(11);
    const art = stamps(def, file, ex.color, ex.sizes);
    reseed(23);
    const line = stroke(def, settingOf(file), ex.color, { path: ex.path, base: ex.base });
    must(art.every(a => a.w > 1), `molang ${ex.id}: empty stamp`);
    return { ex, file, art, line, lang: "molang" };
});

const jsRuns = JS.map(ex => {
    const err = vm.scriptError(ex.script, ex.lang);
    must(err === null, `${ex.lang} ${ex.id}: ${err}`);
    const file = { format: "vmrm-brush", version: 1, name: ex.name, ...ex.file, script: ex.script, lang: ex.lang, group: PACK.group };
    brushFiles.push(file);
    const def = defOf(file);
    reseed(11);
    const art = stamps(def, file, ex.color, ex.sizes, ex.stamps ?? 1);
    reseed(23);
    const line = stroke(def, settingOf(file), ex.color, { path: ex.path, base: ex.base });
    must(art.every(a => a.w > 1), `${ex.lang} ${ex.id}: empty stamp`);
    return { ex, file, art, line, lang: ex.lang };
});

const templateRuns = vm.TEMPLATES.map(t => {
    const params = vm.paramsOf(t);
    const script = t.make(params);
    must(vm.scriptError(script, "molang") === null, `template ${t.id}`);
    const file = { format: "vmrm-brush", version: 1, name: t.name, shape: "circle", size: 9, script, template: { id: t.id, params } };
    reseed(11);
    const art = cellsPng(vm.stampCells(defOf(file), 11, 20, 20, rnd), "#bfbfca");
    return { t, params, script, art };
});

const SQUARE1 = { id: "square", key: "doc:square", name: "Square", shape: "square", size: 1 };
const shapeRuns = SHAPES.map(ex => {
    const err = vm.shapeError(ex.script, "js");
    must(err === null, `shape ${ex.id}: ${err}`);
    const def = { id: ex.id, name: ex.name, script: ex.script, lang: "js" };
    const a = [2, 2], b = [27, 25];
    const outline = vm.scriptShapeCells(def, a, b, false);
    const filled = vm.scriptShapeCells(def, a, b, true);
    must(outline.length > 0 && filled.length > 0, `shape ${ex.id}: empty`);
    const draw = cells => stroke(SQUARE1, { size: 1, opacity: 100, overlap: false }, "#80cbc4", { w: 30, h: 28, cells });
    return { ex, outline: draw(outline), filled: draw(filled), counts: [outline.length, filled.length] };
});
must(SHAPES[0].script === vm.SHAPE_TEMPLATE, "diamond is not SHAPE_TEMPLATE");
const shiftEnd = vm.constrain("custom", [2, 2], [27, 15]);
const spiralShift = vm.scriptShapeCells({ id: "s", name: "s", script: SHAPES.find(s => s.id === "spiral").script }, [2, 2], shiftEnd, false);
const spiralWide = vm.scriptShapeCells({ id: "s", name: "s", script: SHAPES.find(s => s.id === "spiral").script }, [2, 2], [27, 15], false);
const shapeShift = {
    wide: stroke(SQUARE1, { size: 1, opacity: 100, overlap: false }, "#80cbc4", { w: 30, h: 30, cells: spiralWide }),
    shift: stroke(SQUARE1, { size: 1, opacity: 100, overlap: false }, "#80cbc4", { w: 30, h: 30, cells: spiralShift }),
    end: shiftEnd
};
const softFile = brushFiles.find(f => f.name === MOLANG[0].name);
const rockCells = vm.scriptShapeCells({ id: "r", name: "r", script: SHAPES.find(s => s.id === "rock").script }, [4, 4], [43, 27], false);
reseed(5);
const shapeWithBrush = stroke(defOf(softFile), { size: 3, opacity: 100, overlap: false }, "#79c05a", { w: 48, h: 32, cells: rockCells });
const shapeWithSquare = stroke(SQUARE1, { size: 1, opacity: 100, overlap: false }, "#79c05a", { w: 48, h: 32, cells: rockCells });

reseed(31);
const crossDef = { id: "cross", key: "my.plugin:cross", name: "Cross", stamp: vm.cross, size: 7, opacity: 100, spacing: 200, overlap: false };
const plusDef = { id: "plus", key: "my.plugin:plus", name: "Plus", shape: { w: 3, h: 3, data: [0, 255, 0, 255, 255, 255, 0, 255, 0] }, size: 6 };
const pluginArt = {
    cross: stroke(crossDef, { size: 7, opacity: 100, overlap: false, spacing: 200 }, "#f4d03f"),
    plus: stroke(plusDef, { size: 6, opacity: 100, overlap: false, spacing: 150 }, "#e88aa8"),
    hatch: stroke(SQUARE1, { size: 9, opacity: 100, overlap: false }, "#80cbc4", { tool: PLUGIN_TOOL, base: "#2e6b2e" })
};

const molangVals = [...MOLANG_TABLE.functions, ...MOLANG_TABLE.operators].map(([expr, memo, ctx]) => {
    const err = vm.check(expr, vm.SCRIPT_VARS);
    must(err === null, `table ${expr}: ${err}`);
    let shown;
    if (/random/.test(expr)) {
        const seen = new Set();
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < 4000; i++) { const v = vm.evaluate(expr, ctx); seen.add(v); lo = Math.min(lo, v); hi = Math.max(hi, v); }
        shown = expr.includes("integer") ? [...seen].sort((a, b) => a - b).join(" / ") + "（4000 回）" : `${num(lo)} 〜 ${num(hi)}（4000 回）`;
    } else shown = num(vm.evaluate(expr, ctx));
    return { expr, memo, shown };
});
const molangErrors = MOLANG_TABLE.errors.map(expr => {
    const err = vm.scriptError(expr, "molang");
    must(err !== null, `error example passes: ${expr}`);
    return { expr, err };
});

function grid(size) {
    const xs = vm.scriptStamp("(v.x + 50) / 1000", "molang")({ size, x: 0, y: 0, random: rnd });
    const ys = vm.scriptStamp("(v.y + 50) / 1000", "molang")({ size, x: 0, y: 0, random: rnd });
    const ds = vm.scriptStamp("(v.d + 0.0001) / 100", "molang")({ size, x: 0, y: 0, random: rnd });
    const rv = vm.scriptStamp("(v.r + 0.0001) / 100", "molang")({ size, x: 0, y: 0, random: rnd })[0][2] * 100 - 0.0001;
    const rows = [];
    for (let j = 0; j < size; j++) {
        const row = [];
        for (let i = 0; i < size; i++) {
            const k = j * size + i;
            row.push({ x: Math.round(xs[k][2] * 1000 - 50), y: Math.round(ys[k][2] * 1000 - 50), d: ds[k][2] * 100 - 0.0001 });
        }
        rows.push(row);
    }
    return { size, rows, r: rv };
}
const grids = [grid(4), grid(5)];

function inQuick(expr) {
    const ctx = quick.newContext();
    try {
        const r = ctx.evalCode(vm.PRELUDE + "\n" + expr);
        if (r.error) { const e = ctx.dump(r.error); r.error.dispose(); return "エラー: " + (e?.message ?? e); }
        const v = ctx.dump(r.value);
        r.value.dispose();
        return typeof v === "number" ? num(v) : String(v);
    } finally { ctx.dispose(); }
}
const HELPERS = [
    ["clamp(v: number, lo = 0, hi = 1): number", "clamp(1.4)", "lo〜hi に収める。範囲を省くと 0〜1"],
    ["lerp(a: number, b: number, t: number): number", "lerp(10, 20, 0.25)", "a から b へ t の割合"],
    ["smoothstep(a: number, b: number, v: number): number", "smoothstep(0, 1, 0.25)", "a〜b をなめらかに 0〜1 へ"],
    ["hash(x: number, y: number, s = 0): number", "hash(3, 4) === hash(3, 4)", "整数の組から決まる 0 以上 1 未満。小数は 0 の方へ切る（-1.5 は -1）"],
    ["noise(x: number, y: number, s = 0): number", "noise(1.5, 2.5)", "なめらかなノイズ 0〜1。s を変えると別のノイズ"],
    ["fbm(x: number, y: number, octaves = 4, s = 0): number", "fbm(1.5, 2.5, 3)", "noise を細かさを変えて octaves 回（整数）重ねたもの 0〜1"]
].map(([sig, expr, memo]) => ({ sig, expr, memo, shown: inQuick(expr) }));
must(HELPERS.every(h => !h.shown.startsWith("エラー")), "helper failed");
must(inQuick("hash(-1.5, 0) === hash(-1, 0) && hash(-1.5, 0) !== hash(-2, 0) && hash(2.9, 0) === hash(2, 0)") === "true", "hash truncation");

const fmt = v => typeof v === "boolean" ? String(v) : Number.isInteger(v) ? String(v) : String(+v.toFixed(2));
function cellCtx(size, x, y) {
    const r = (size - 1) / 2, off = Math.floor(r);
    return { x, y, px: x, py: y, size, r, d: Math.hypot(x + off - r, y + off - r), rand: 0.5, seed: 1 };
}
function quickValue(code) {
    const ctx = quick.newContext();
    try {
        const r = ctx.evalCode(vm.PRELUDE + "\n" + code);
        if (r.error) { const e = ctx.dump(r.error); r.error.dispose(); throw new Error(String(e?.message ?? e)); }
        const v = ctx.dump(r.value);
        r.value.dispose();
        return v;
    } finally { ctx.dispose(); }
}
const SHAPE_A = [2, 2], SHAPE_B = [27, 25];
function placeholder(expr, lang) {
    if (lang === "shape") {
        const [ax, ay] = SHAPE_A, [bx, by] = SHAPE_B;
        return quickValue(`const a = { x: ${ax}, y: ${ay} }, b = { x: ${bx}, y: ${by} }, cx = ${(ax + bx) / 2}, cy = ${(ay + by) / 2}, w = ${Math.abs(bx - ax) + 1}, h = ${Math.abs(by - ay) + 1};\n${expr}`);
    }
    const m = expr.match(/^([\s\S]*?)\s*@\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)$/);
    if (!m) throw new Error("placeholder needs @ size, x, y: " + expr);
    const c = cellCtx(+m[2], +m[3], +m[4]);
    return lang === "molang" ? vm.evaluate(m[1], c) : quickValue(`const v = ${JSON.stringify(c)};\n${m[1]}`);
}
function prose(text, lang) {
    return text
        .replace(/\{\{([\s\S]+?)\}\}/g, (_, e) => {
            let v;
            try { v = placeholder(e.trim(), lang); } catch (err) { must(false, `placeholder ${e}: ${err.message}`); return "?"; }
            must((typeof v === "number" && isFinite(v)) || typeof v === "boolean", "placeholder value " + e);
            return fmt(v);
        })
        .replace(/\[\[ja:([^\]]+)\]\]/g, (_, k) => { must(k in ja, "ja " + k); return `<strong>${esc(ja[k] ?? k)}</strong>`; })
        .replace(/\[\[(\w+)\]\]/g, (_, k) => { must(k in LABEL, "label " + k); return `<strong>${esc(LABEL[k] ?? k)}</strong>`; });
}

const LITERALS = new Set(["true", "false", "null", "undefined", "NaN", "boolean", "number", "string"]);
const unescHtml = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&amp;/g, "&");
function checkWalk(id, script, walk, texts, mode, known = new Set()) {
    const covered = new Array(script.length).fill(false);
    for (const [frag] of walk) {
        let i = script.indexOf(frag);
        must(i >= 0, `${id}: walk fragment is not in the code: ${frag}`);
        while (i >= 0) { for (let k = i; k < i + frag.length; k++) covered[k] = true; i = script.indexOf(frag, i + 1); }
    }
    if (mode === "chars") {
        const miss = [...script].filter((c, k) => !covered[k] && !/[()\s]/.test(c));
        must(miss.length === 0, `${id}: walk misses "${miss.join("")}"`);
    } else {
        let pos = 0;
        for (const line of script.split("\n")) {
            const ks = [...line].map((c, k) => /[^\s{}()[\];,]/.test(c) ? pos + k : -1).filter(k => k >= 0);
            must(!ks.length || ks.some(k => covered[k]), `${id}: walk misses line: ${line.trim()}`);
            pos += line.length + 1;
        }
    }
    for (const t of [...walk.map(w => w[1]), ...texts]) for (const m of t.matchAll(/<code>([\s\S]*?)<\/code>/g)) {
        const raw = unescHtml(m[1]);
        const name = raw.replace(/\(\)$/, "");
        if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(name) || LITERALS.has(name) || known.has(name)) continue;
        const re = new RegExp(`(?<![\\w$.])${name.replace(/[.$]/g, "\\$&")}(?![\\w$])`);
        must(re.test(script), `${id}: <code>${raw}</code> is not in the code`);
    }
}
for (const ex of MOLANG) checkWalk(ex.id, ex.script, ex.walk, ex.notes, "chars");
for (const ex of JS) checkWalk(ex.id, ex.script, ex.walk, ex.notes, "lines");
for (const ex of SHAPES) checkWalk(ex.id, ex.script, ex.walk, ex.notes, "lines");
for (const t of vm.TEMPLATES) {
    must(TEMPLATE_WALK[t.id], "template walk missing: " + t.id);
    if (TEMPLATE_WALK[t.id]) checkWalk("template " + t.id, t.make(vm.paramsOf(t)), TEMPLATE_WALK[t.id], [], "chars");
}
const pluginSource = readFileSync(join(HERE, "plugin-example.ts"), "utf8");
checkWalk("plugin", pluginSource, PLUGIN_WALK, [], "lines");
const apiSource = readFileSync(join(HERE, "plugin-api-example.tsx"), "utf8");
checkWalk("api", apiSource, API_WALK, [], "lines", new Set([...PERMISSIONS, "main.js", "WorkspaceContext", "background"]));

const typeProbe = vm.scriptStamp("export default (v) => [v.x, v.y, v.px, v.py, v.size, v.seed].every(Number.isInteger) && v.seed >= 1 && v.seed <= 2147483645 && v.r === (v.size - 1) / 2 && v.rand > 0 && v.rand < 1 && typeof v.d === \"number\" && v.d >= 0 ? 1 : 0.5;", "js");
for (const size of [4, 5]) {
    const cells = typeProbe({ size, x: 3, y: 7, random: rnd });
    must(cells.length === size * size && cells.every(c => c[2] === 1), "js v types at " + size);
}
const ret = code => vm.scriptStamp(`export default () => ${code};`, "js")({ size: 1, x: 0, y: 0, random: rnd });
must(ret("true")[0]?.[2] === 1 && ret("false").length === 0 && ret("undefined").length === 0 && ret("NaN").length === 0 && ret("-1").length === 0 && ret("2")[0]?.[2] === 1 && ret("0.12345")[0]?.[2] === 0.123, "js return coercion");
const sizeDef = defOf({ format: "vmrm-brush", version: 1, name: "p", shape: "circle", script: "v.size == math.floor(v.size) && v.r == (v.size - 1) / 2 && v.x == math.floor(v.x) && v.rand > 0 && v.rand < 1" });
for (let k = 0; k < 30; k++) {
    const cells = vm.stampCells(sizeDef, 9, 3, 7, rnd, { sizeJitter: 100 });
    must(cells.every(c => c[2] === 1) && Number.isInteger(Math.sqrt(cells.length)), "molang types after size jitter");
}
const shapeProbe = vm.scriptShapeCells({ id: "p", name: "p", script: "export default (a, b, g) => { if ([a.x, a.y, b.x, b.y, g.w, g.h].every(Number.isInteger) && g.cx === 1.5 && g.cy === 0 && g.w === 4 && g.h === 1 && g.filled === false && typeof g.fill === \"function\") g.plot(0, 0); return 5; };" }, [0, 0], [3, 0], false);
must(shapeProbe.length === 1, "shape argument types");
const stampProbe = vm.stampCells({ id: "p", name: "p", stamp: () => [[0.6, -0.4], [2, 0, 0.5]] }, 3, 0, 0, rnd);
must(JSON.stringify(stampProbe) === JSON.stringify([[1, 0, 1], [2, 0, 0.5]]), "plugin stamp rounding");
const TS_CELL = vm.JS_TEMPLATES.ts.split("\n")[0];
must(TS_CELL.startsWith("type Cell = {") && JS[1].script.startsWith(TS_CELL), "TS Cell type drift");

const SDK = readFileSync(join(ROOT, "sdk/vmrm.d.ts"), "utf8");
function sdkBody(name) {
    const m = SDK.match(new RegExp(`export type ${name}(?:<[^>]*>)? = [^{;]*\\{`));
    must(m, "sdk type " + name);
    if (!m) return "";
    const at = m.index + m[0].length;
    let depth = 1, j = at;
    for (; j < SDK.length && depth; j++) { if (SDK[j] === "{") depth++; else if (SDK[j] === "}") depth--; }
    return SDK.slice(at, j - 1);
}
function splitTop(body) {
    const out = [];
    let depth = 0, cur = "";
    for (let k = 0; k < body.length; k++) {
        const c = body[k];
        if (c === "=" && body[k + 1] === ">") { cur += "=>"; k++; continue; }
        if ("({[<".includes(c)) depth++;
        else if (")}]>".includes(c)) depth--;
        if ((c === "," || c === "\n") && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ""; continue; }
        cur += c;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
}
function sdkType(name) {
    const out = {};
    for (const f of splitTop(sdkBody(name))) {
        let m = f.match(/^(\w+)(\?)?:\s*([\s\S]+)$/);
        if (m) { out[m[1]] = { type: m[3].replace(/\s+/g, " "), optional: !!m[2] }; continue; }
        m = f.match(/^(\w+)(<[^(]*>)?(\?)?(\([\s\S]*\)):\s*([\s\S]+)$/);
        if (m) { out[m[1]] = { type: `${m[2] ?? ""}${m[4]} => ${m[5]}`.replace(/\s+/g, " "), optional: !!m[3] }; continue; }
        must(false, `sdk field in ${name}: ${f}`);
    }
    return out;
}
function sdkAlias(name) {
    const i = SDK.indexOf(`export type ${name} =`);
    must(i >= 0, "sdk alias " + name);
    return i < 0 ? "" : SDK.slice(i + `export type ${name} =`.length).split(/;|\n\s*\n/)[0].replace(/\s+/g, " ").replace(/^ \| /, "").trim();
}
const sdkUnion = name => [...sdkAlias(name).matchAll(/"([^"]+)"/g)].map(m => m[1]);
function typeRows(name, desc) {
    const fields = sdkType(name);
    must(Object.keys(fields).every(k => k in desc) && Object.keys(desc).every(k => k in fields), `${name} fields: sdk ${Object.keys(fields).join(",")}`);
    return Object.entries(desc).map(([k, d]) => `<tr><td><code>${k}</code>${fields[k]?.optional ? "<span class=\"opt\">省ける</span>" : ""}</td><td><code>${esc(fields[k]?.type ?? "?")}</code></td><td>${d}</td></tr>`).join("");
}

const sameKeys = (a, b) => [...a].sort().join() === [...b].sort().join();
const EVENTS_SRC = readFileSync(join(ROOT, "sdk/events.d.ts"), "utf8");
const EVENTS = Object.fromEntries([...EVENTS_SRC.matchAll(/"(\w+)": \{\s*(\w+): ([^\n]+?)\s*\}/g)].map(m => [m[1], { field: m[2], type: m[3] }]));
must(sameKeys(Object.keys(EVENTS), Object.keys(EVENT_PERMISSIONS)) && sameKeys(Object.keys(EVENTS), Object.keys(EVENTS_DOC)), "events: " + Object.keys(EVENTS).join(","));
const PERM_SRC = readFileSync(join(ROOT, "vmrm/src/system/plugin/permissions.ts"), "utf8");
const PERM_INFO = Object.fromEntries([...PERM_SRC.matchAll(/^\s*(\w+): \{ title: "([^"]+)", text: "[^"]*"(, risky: true)? \}/gm)].map(m => [m[1], { title: m[2], risky: !!m[3] }]));
must(sameKeys(Object.keys(PERM_INFO), PERMISSIONS) && sameKeys(Object.keys(PERMISSIONS_DOC), PERMISSIONS) && sameKeys(sdkUnion("Permission"), PERMISSIONS), "permissions");
const apiFields = sdkType("PluginApi");
for (const [p, [, uses]] of Object.entries(PERMISSIONS_DOC)) for (const m of uses.matchAll(/<code>([\w.]+)<\/code>/g)) {
    const [head, sub, method] = m[1].split(".");
    if (head !== "api") { must(EVENT_PERMISSIONS[head] === p, `permission ${p}: event ${head}`); continue; }
    must(sub in apiFields && (!method || method in sdkType(apiFields[sub].type)), `permission ${p}: ${m[1]}`);
}
for (const [e, p] of Object.entries(EVENT_PERMISSIONS)) if (p) must(PERMISSIONS_DOC[p][1].includes(`<code>${e}</code>`), `event ${e} not listed under ${p}`);
const LOADER_SRC = readFileSync(join(ROOT, "vmrm/src/system/plugin/loader.ts"), "utf8");
const API_NEEDS = Object.fromEntries(Object.entries(PERMISSIONS_DOC).flatMap(([p, [, uses]]) => [...uses.matchAll(/<code>api\.(\w+)<\/code>/g)].map(m => [m[1], p])));
for (const [sub, p] of Object.entries(API_NEEDS)) must(LOADER_SRC.includes(`${sub} needs permission "${p}"`), `loader check for ${sub}`);
must(sameKeys(sdkUnion("ThemeKey"), Object.keys(THEME_KEYS_DOC)) && sameKeys(sdkUnion("ThemePaintKey"), Object.keys(PAINT_KEYS_DOC)), "theme keys");
const STYLE_SRC = readFileSync(join(ROOT, "vmrm/src/system/themeStyle.ts"), "utf8");
const THEME_SRC = readFileSync(join(ROOT, "vmrm/src/system/theme.ts"), "utf8");
const REGIONS = [...STYLE_SRC.matchAll(/\{ id: "(\w+)", base: "(\w+)", label: "[^"]+" \}/g)].map(m => ({ id: m[1], base: m[2] }));
must(REGIONS.length > 0 && sameKeys(REGIONS.map(r => "paint-" + r.id), Object.keys(PAINT_KEYS_DOC).filter(k => k.startsWith("paint-"))) && REGIONS.every(r => PAINT_KEYS_DOC["paint-" + r.id][1] === r.base), "theme regions");
const HOST_CSS = ["Default.css", "main.tsx", "startwindow/StartWindow.css", "workspace/Workspace.css", "system/theme.ts"].map(f => readFileSync(join(ROOT, "vmrm/src", f), "utf8")).join("\n");
for (const k of Object.keys(PAINT_KEYS_DOC)) must(HOST_CSS.includes(`var(--${k}`), "host css uses " + k);
const DEFAULT_GLASS = Number(STYLE_SRC.match(/export const DEFAULT_GLASS = (\d+);/)?.[1]);
must(DEFAULT_GLASS > 0 && PAINT_KEYS_DOC.glass[1].includes(`${DEFAULT_GLASS}%`), "default glass");
for (const [k, base] of Object.entries(GLASS_DOC)) must(HOST_CSS.includes(`--${k}: color-mix(in srgb, var(--${base}) var(--${k.split("-")[0]}), transparent);`), "glass var " + k);
must(sameKeys(new Set([...HOST_CSS.matchAll(/^\s*--((?:glass|veil)-\w+):/gm)].map(m => m[1])), Object.keys(GLASS_DOC)), "glass vars");
must(/vars\.veil \?\?= Math\.round\(g \* g \/ 100\)/.test(THEME_SRC), "veil formula");

const apiManifestErrors = validateManifest(API_MANIFEST);
must(apiManifestErrors.length === 0, "api manifest: " + apiManifestErrors.join(", "));
must(validateLocale(API_LOCALE) === null, "api locale");
for (const k of Object.keys(API_LOCALE)) must(apiSource.includes(JSON.stringify(k)), "api locale key not in code: " + k);
const MANIFEST_MISTAKES = [
    ['"id": "My Plugin"', { id: "My Plugin" }],
    ['"sdk": 2', { sdk: 2 }],
    ['"main": "../main.js"', { main: "../main.js" }],
    ['"homepage": "example.com"', { homepage: "example.com" }],
    ['"permissions": ["files"]', { permissions: ["files"] }]
].map(([label, patch]) => ({ label, errors: validateManifest({ ...API_MANIFEST, ...patch }) }));
must(MANIFEST_MISTAKES.every(m => m.errors.length === 1), "manifest mistakes");

const apiHandlers = {};
const apiStore = new Map();
const apiNotices = [];
const fakeApi = {
    manifest: API_MANIFEST,
    storage: { get: async (k, f) => apiStore.has(k) ? apiStore.get(k) : f, set: async (k, v) => { apiStore.set(k, JSON.parse(JSON.stringify(v))); } },
    i18n: { t: (s, vars) => fillVars(API_LOCALE[s] ?? s, vars) },
    notify: (message, kind) => apiNotices.push([message, kind ?? "info"])
};
await vm.apiPlugin.registerEvents({ on: (name, cb) => { (apiHandlers[name] ??= []).push(cb); } }, fakeApi);
const apiEvents = Object.keys(apiHandlers);
must(apiEvents.every(e => e in EVENT_PERMISSIONS), "api example events");
const apiNeeds = new Set([...apiEvents.map(e => EVENT_PERMISSIONS[e]).filter(Boolean), ...Object.entries(API_NEEDS).filter(([sub]) => new RegExp(`\\bapi\\.${sub}\\.`).test(apiSource)).map(([, p]) => p)]);
must(sameKeys([...apiNeeds], API_MANIFEST.permissions), "api example permissions: needs " + [...apiNeeds].join(","));
const apiRegister = name => { const out = []; for (const cb of apiHandlers[name] ?? []) cb({ context: { register: x => out.push(x) } }); return out; };
const [notesType] = apiRegister("addProjectTypes");
const [duskTheme] = apiRegister("addThemes");
must(notesType?.id === "notes" && duskTheme?.id === "dusk", "api example registers");
must(Object.keys(duskTheme?.properties ?? {}).every(k => k in THEME_KEYS_DOC || k in PAINT_KEYS_DOC), "api theme keys");
const notesKey = API_MANIFEST.id + ":" + notesType.id;
must(apiSource.includes('api.manifest.id + ":notes"') && notesType.id === "notes", "api type key");
let notesData = await notesType.create({});
const apiTree = notesType.explorer(notesData);
const apiFirst = notesType.describe(notesData, apiTree[0]?.doc);
must(apiFirst?.title === "First" && notesType.describe(notesData, "missing") === null && notesType.Document({ data: notesData, setData: () => { }, docId: "missing" }) === null, "api describe");
const apiInitial = notesType.initialDocs(notesData);
const apiOpened = [];
notesType.commands[0].run({ data: notesData, setData: f => { notesData = typeof f === "function" ? f(notesData) : f; }, open: id => apiOpened.push(id) });
const apiAdded = notesType.describe(notesData, apiOpened[0] ?? "");
must(notesData.notes.length === 2 && apiAdded?.title === "Note 2", "api add command");
const apiProject = { id: "p1", name: "Memo", type: notesKey, created: 0, modified: 0 };
const apiRuns = [apiProject, { ...apiProject, name: "Art", type: "vmrm.default:image" }, apiProject];
const apiRunNotes = [];
for (const project of apiRuns) {
    const before = apiNotices.length;
    for (const cb of apiHandlers.projectOpened ?? []) await cb({ project });
    apiRunNotes.push(apiNotices.slice(before).map(n => n[0]));
}
must(apiRunNotes[0][0] === "Memo を開きました（1 回目）" && apiRunNotes[1].length === 0 && apiRunNotes[2][0] === "Memo を開きました（2 回目）" && apiStore.get("opened") === 2, "api projectOpened: " + JSON.stringify(apiRunNotes));

const FORMS = [
    ["export default (v) => …", "export default (v) => v.d <= v.r ? 1 : 0;"],
    ["export default function (v) { … }", "export default function (v) { return v.d <= v.r ? 1 : 0; }"],
    ["function brush(v) { … }", "function brush(v) { return v.d <= v.r ? 1 : 0; }"],
    ["どれも無い", "const k = 1;"]
].map(([label, code]) => {
    const err = vm.jsError(code, "js");
    const cells = err ? 0 : vm.scriptStamp(code, "js")({ size: 5, x: 0, y: 0, random: rnd }).length;
    return { label, code, result: err ? "エラー: " + err : `動く（5px で ${cells} マス）` };
});
must(FORMS.slice(0, 3).every(f => f.result.startsWith("動く")) && FORMS[3].result.startsWith("エラー"), "forms");

const slowSrc = "export default () => { const t = Date.now(); while (Date.now() - t < 300) {} return 1; };";
const slow = vm.scriptStamp(slowSrc, "js");
const noticesBefore = notices.length;
const slowRuns = [slow({ size: 3, x: 0, y: 0, random: rnd }).length, slow({ size: 3, x: 0, y: 0, random: rnd }).length];
const slowNotices = notices.slice(noticesBefore);
const fastAfter = vm.scriptStamp("export default () => 1;", "js")({ size: 3, x: 0, y: 0, random: rnd }).length;
must(slowRuns[0] === 0 && slowRuns[1] === 0 && fastAfter === 9, "timeout behavior");
must(slowNotices.length === 1 && slowNotices[0][1] === "error", "timeout notice");
const slowNotice = slowNotices[0]?.[0] ?? "";
const reuseCells = vm.scriptStamp("export default (v) => { const same = globalThis.__last === v; globalThis.__last = v; return same ? 1 : 0.5; };", "js")({ size: 3, x: 0, y: 0, random: rnd });
const vReused = reuseCells.length === 9 && reuseCells.filter(c => c[2] === 1).length === 8;
must(vReused, "v reuse");

const SPLIT_FORMS = [
    ["tip だけ", "export const tip = (v) => v.d <= v.r ? 1 : 0;\nexport default tip;"],
    ["tip と texture", "export const tip = (v) => v.d <= v.r ? 1 : 0;\nexport const texture = (px, py) => (px + py) & 1 ? 1 : 0.5;\nexport default (v) => tip(v) * texture(v.px, v.py);"],
    ["tip で v.px を使う", "export const tip = (v) => v.px & 1 ? 1 : 0;\nexport default tip;"],
    ["export default と違う", "export const tip = () => 1;\nexport default (v) => v.d <= v.r ? 1 : 0;"],
    ["tip が無い", "export const texture = () => 1;\nexport default () => 1;"],
    ["combine の値の間違い", "export const combine = \"add\";\nexport const tip = () => 1;\nexport default tip;"],
    ["variants が大きすぎる", `export const variants = 5000;\nexport const tip = () => 1;\nexport default tip;`]
].map(([label, code]) => {
    const err = vm.jsError(code, "js");
    const cells = err ? 0 : vm.scriptStamp(code, "js")({ size: 5, x: 0, y: 0, random: rnd }).length;
    return { label, code, result: err ? "エラー: " + err : `動く（5px で ${cells} マス）` };
});
must(SPLIT_FORMS.slice(0, 2).every(f => f.result.startsWith("動く")) && SPLIT_FORMS.slice(2).every(f => f.result.startsWith("エラー")), "split forms: " + SPLIT_FORMS.map(f => f.result).join(" / "));
must(new Set(SPLIT_FORMS.slice(2).map(f => f.result)).size === SPLIT_FORMS.length - 2, "split errors are distinct");
const seedSame = new Set(vm.scriptStamp("export default (v) => (v.seed % 1000) / 1000 + 0.001;", "js")({ size: 3, x: 0, y: 0, random: rnd }).map(c => c[2])).size === 1;
const randDiff = new Set(vm.scriptStamp("export default (v) => v.rand + 0.001;", "js")({ size: 3, x: 0, y: 0, random: rnd }).map(c => c[2])).size > 1;
must(seedSame && randDiff, "seed/rand behavior");
const throwShape = vm.scriptShapeCells({ id: "x", name: "x", script: "export default (a, b, { plot }) => { plot(a.x, a.y); throw new Error(\"x\"); };" }, [0, 0], [3, 3], false).length;
const throwShapeErr = vm.shapeError("export default (a, b, { plot }) => { plot(a.x, a.y); throw new Error(\"x\"); };");
must(throwShape === 0 && throwShapeErr === null, "shape throw");

const probe = (field, value, extra = {}) => {
    try {
        const f = vm.parseBrushObject({ format: "vmrm-brush", version: 1, name: "x", shape: "circle", ...extra, [field]: value });
        return f[field];
    } catch (e) { return "エラー: " + e.message; }
};
const RANGES = ["size", "opacity", "spacing", "angle", "angleJitter", "angleStep", "sizeJitter", "scatter"].map(k => ({ k, lo: probe(k, -1e9), hi: probe(k, 1e9), round: probe(k, 2.6) }));
const longName = vm.parseBrushObject({ format: "vmrm-brush", version: 1, name: "  " + "あ".repeat(80) + "  ", shape: "circle" }).name.length;
const badScript = probe("script", "v.seed");
const bigMask = probe("shape", { w: 65, h: 1, data: new Array(65).fill(255) });

const packJson = vm.bundleJson(PACK.name, PACK.author, brushFiles);
const parsedPack = vm.parseBrushes(packJson);
must(parsedPack.brushes.length === brushFiles.length, "pack roundtrip");
const fullFile = {
    format: "vmrm-brush", version: 1, name: "Everything", group: "Examples",
    shape: { w: 3, h: 3, data: [0, 255, 0, 255, 255, 255, 0, 255, 0] },
    pattern: { w: 2, h: 2, data: [255, 96, 96, 255] },
    script: vm.TEMPLATES[0].make(vm.paramsOf(vm.TEMPLATES[0])), template: { id: vm.TEMPLATES[0].id, params: vm.paramsOf(vm.TEMPLATES[0]) },
    size: 9, opacity: 80, spacing: 40, overlap: false, angle: 15, angleJitter: 20, angleStep: 15, sizeJitter: 25, scatter: 50
};
const fullParsed = vm.parseBrushObject(fullFile);
must(Object.keys(fullFile).every(k => k === "lang" || JSON.stringify(fullParsed[k]) === JSON.stringify(fullFile[k])), "full file roundtrip");
const fullJson = vm.brushJson(fullFile);
const BRUSH_FILE = sdkType("BrushFile");
const FILE_FIELDS = ["format", "version", "name", "shape", "pattern", "script", "lang", "template", "group", "overlap", ...RANGES.map(r => r.k)];
must(Object.keys(BRUSH_FILE).every(k => FILE_FIELDS.includes(k)) && FILE_FIELDS.every(k => k in BRUSH_FILE), "BrushFile fields: " + Object.keys(BRUSH_FILE).join(","));
const bf = (...ks) => ks.map(k => `<code>${esc(BRUSH_FILE[k]?.type ?? "?")}</code>`).join(" ");
const MASK = sdkType("BrushMask");
const MASK_DESC = { w: ["幅", "整数 1〜64"], h: ["高さ", "整数 1〜64"], data: ["左上から右へ、行ごとに並べた濃さ 0〜255", "w × h 個ちょうど"] };
must(Object.keys(MASK).join() === Object.keys(MASK_DESC).join(), "BrushMask fields");
const maskRows = Object.entries(MASK_DESC).map(([k, [d, load]]) => `<tr><td><code>${k}</code></td><td><code>${esc(MASK[k]?.type ?? "?")}</code></td><td>${d}</td><td>${load}</td></tr>`).join("");
reseed(3);
const fullArt = stroke(defOf(fullFile), settingOf(fullFile), "#3b8fd9");

function molangFeatures(src) {
    const out = new Set();
    const walk = n => {
        if (n.t === "v") out.add("v." + n.name);
        else if (n.t === "f") { out.add("math." + n.name); n.args.forEach(walk); }
        else if (n.t === "u") { out.add("u" + n.op); walk(n.a); }
        else if (n.t === "b") { out.add(n.op); walk(n.a); walk(n.b); }
        else if (n.t === "?") { out.add("?:"); walk(n.c); walk(n.a); walk(n.b); }
    };
    walk(vm.parse(src));
    if (/math\.pi/i.test(src)) out.add("math.pi");
    if (/\bvariable\./i.test(src)) out.add("variable.");
    if (/\d+(\.\d*)?f\b/i.test(src)) out.add("f");
    if (/(^|[^\d.])\.\d/.test(src)) out.add(".5");
    if (/\de[+-]?\d/i.test(src)) out.add("1e-3");
    if (/;\s*$/.test(src)) out.add(";");
    if (/\bMath\./.test(src)) out.add("Aa");
    if (/\(/.test(src)) out.add("()");
    if (/(^|[(,?:]\s*)\+/.test(src.trim())) out.add("u+");
    return out;
}
const MOLANG_FEATURES = [
    ...vm.SCRIPT_VARS.map(v => ["v." + v, `<code>v.${v}</code>`]),
    ["variable.", "<code>variable.</code>"],
    ...["sin", "cos", "asin", "acos", "atan", "atan2", "abs", "sqrt", "pow", "exp", "ln", "floor", "ceil", "round", "trunc", "clamp", "lerp", "min", "max", "mod", "random", "random_integer"].map(f => ["math." + f, `<code>math.${f}</code>`]),
    ["math.pi", "<code>math.pi</code>"],
    ...["+", "-", "*", "/", "<", "<=", ">", ">=", "==", "!=", "&&", "||"].map(o => [o, `<code>${esc(o)}</code>`]),
    ["u-", "<code>-x</code>"], ["u+", "<code>+x</code>"], ["u!", "<code>!x</code>"], ["?:", "<code>?:</code>"], ["()", "<code>( )</code>"],
    ["f", "<code>1.5f</code>"], [".5", "<code>.5</code>"], ["1e-3", "<code>1e-3</code>"], [";", "末尾の <code>;</code>"], ["Aa", "大文字"]
];
for (const name of ["sin", "cos", "asin", "acos", "atan", "atan2", "abs", "sqrt", "pow", "exp", "ln", "floor", "ceil", "round", "trunc", "clamp", "lerp", "min", "max", "mod", "random", "random_integer"]) {
    must(vm.check(`math.${name}(${["atan2", "pow", "min", "max", "mod", "random", "random_integer"].includes(name) ? "1, 2" : ["clamp", "lerp"].includes(name) ? "1, 2, 3" : "1"})`, vm.SCRIPT_VARS) === null, "arity list out of date: " + name);
}
const molangCols = [...molangRuns.map(r => ({ id: r.ex.id, name: r.ex.name, f: molangFeatures(r.ex.script) })), { id: "table", name: "式の表", f: new Set(molangVals.flatMap(v => [...molangFeatures(v.expr)])) }];
const molangMissing = MOLANG_FEATURES.filter(([k]) => !molangCols.some(c => c.f.has(k)));
must(molangMissing.length === 0, "molang coverage: " + molangMissing.map(m => m[0]).join(" "));

const jsCode = r => r.ex.script;
const JS_FEATURES = [
    ...["x", "y", "px", "py", "size", "r", "d", "rand", "seed"].map(k => [`v.${k}`, `<code>v.${k}</code>`, s => new RegExp(`\\bv\\.${k}\\b`).test(s)]),
    ...["clamp", "lerp", "smoothstep", "hash", "noise", "fbm"].map(k => [k, `<code>${k}()</code>`, s => new RegExp(`(^|[^.\\w])${k}\\(`).test(s)]),
    ["arrow", "<code>export default (v) =&gt;</code>", s => /export default \(/.test(s)],
    ["function", "<code>export default function</code>", s => /export default function/.test(s)],
    ["brush", "<code>function brush</code>", s => /^function brush\(/m.test(s)],
    ["export", "補助に付けた <code>export</code>", s => /^export (function|const|let) (?!(tip|texture|combine|variants)\b)/m.test(s)],
    ...["tip", "texture", "combine", "variants"].map(k => [k, `<code>${k}</code>`, s => new RegExp(`^export (function|const) ${k}\\b`, "m").test(s)]),
    ["state", "トップレベルの変数", s => /^let /m.test(s)],
    ["ts", "TS の型", s => /: number/.test(s)],
    ["radians", "<code>Math.sin</code> など", s => /Math\.(sin|cos|atan2)\(/.test(s)]
];
const jsCols = jsRuns.map(r => ({ id: r.ex.id, name: r.ex.name, f: new Set(JS_FEATURES.filter(([, , t]) => t(jsCode(r))).map(([k]) => k)) }));
const jsMissing = JS_FEATURES.filter(([k]) => !jsCols.some(c => c.f.has(k)));
must(jsMissing.length === 0, "js coverage: " + jsMissing.map(m => m[0]).join(" "));

const SHAPE_FEATURES = [
    ["a", "<code>a</code>", s => /\ba\.(x|y)\b/.test(s)],
    ["b", "<code>b</code>", s => /\bb\.(x|y)\b/.test(s)],
    ["line", "<code>line()</code>", s => /\bline\(/.test(s)],
    ["plot", "<code>plot()</code>", s => /\bplot\(/.test(s)],
    ["poly", "<code>poly(点)</code>", s => /\bpoly\((?!.*false)/.test(s)],
    ["polyOpen", "<code>poly(点, false)</code>", s => /\bpoly\([^)]*, false\)/.test(s)],
    ["arr", "点を <code>[x, y]</code>", s => /\bpoly\(\[\[|push\(\[/.test(s)],
    ["obj", "点を <code>{ x, y }</code>", s => /push\(\{ x:/.test(s)],
    ["rect", "<code>rect()</code>", s => /\brect\(/.test(s)],
    ["fillAll", "<code>fill()</code>", s => /\bfill\(\)/.test(s)],
    ["fillAt", "<code>fill(x, y)</code>", s => /\bfill\([^)]/.test(s)],
    ["filled", "<code>filled</code>", s => /\bif \(filled\)/.test(s)],
    ["cx", "<code>cx</code> <code>cy</code>", s => /\bcx\b/.test(s) && /\bcy\b/.test(s)],
    ["wh", "<code>w</code> <code>h</code>", s => /\(w - 1\)/.test(s) && /\(h - 1\)/.test(s)],
    ["helper", "補助関数", s => /\bnoise\(/.test(s)]
];
const shapeCols = SHAPES.map(s => ({ id: s.id, name: s.name, f: new Set(SHAPE_FEATURES.filter(([, , t]) => t(s.script)).map(([k]) => k)) }));
const shapeMissing = SHAPE_FEATURES.filter(([k]) => !shapeCols.some(c => c.f.has(k)));
must(shapeMissing.length === 0, "shape coverage: " + shapeMissing.map(m => m[0]).join(" "));

const icon = name => readFileSync(join(FA, name + ".svg"), "utf8").replace(/<!--[\s\S]*?-->/g, "").replace("<svg ", '<svg class="fa" aria-hidden="true" ');
const ICONS = { top: icon("paintbrush"), flow: icon("route"), molang: icon("square-root-variable"), js: icon("code"), tpl: icon("wand-magic-sparkles"), shape: icon("shapes"), file: icon("file-code"), plug: icon("plug"), table: icon("table-cells"), warn: icon("triangle-exclamation"), down: icon("download"), api: icon("puzzle-piece"), perm: icon("shield-halved"), events: icon("bolt"), obj: icon("cube"), type: icon("folder-tree"), other: icon("layer-group"), note: icon("note-sticky") };

const MARK = vm.MARK;
const markSvg = `<svg class="mark" width="${MARK.w * 2 + 2}" height="${MARK.h * 2 + 2}" viewBox="-1 -1 ${MARK.w * 2 + 2} ${MARK.h * 2 + 2}" aria-label="VMRM">` +
    MARK.cells.map(c => `<rect x="${c.x * 2 + 1}" y="${c.y * 2 + 1}" width="2" height="2" fill="#000" fill-opacity=".35"/>`).join("") +
    MARK.cells.map(c => `<rect x="${c.x * 2}" y="${c.y * 2}" width="2" height="2" fill="${c.y < 2 ? "var(--stressText)" : "var(--primaryText)"}"${c.y < 2 ? "" : ' fill-opacity=".8"'}/>`).join("") + "</svg>";

const img = (a, scale, cls = "") => `<img class="px ${cls}" src="${a.url}" width="${a.w * scale}" height="${a.h * scale}" alt="">`;
const code = (lang, kind, text) => `<pre class="code" data-lang="${lang}" data-kind="${kind}">${esc(text.replace(/\n$/, ""))}</pre>`;
const LANG_NAME = { molang: "Molang", js: "JS", ts: "TS" };
const walkTable = (walk, lang) => `<div class="scroll"><table class="walk"><thead><tr><th>コード</th><th>中身</th></tr></thead><tbody>${walk.map(([frag, text]) => `<tr><td><code>${esc(frag.trim())}</code></td><td>${prose(text, lang)}</td></tr>`).join("")}</tbody></table></div>`;
const notesList = (notes, lang) => notes.length ? `<ul class="notes">${notes.map(n => `<li>${prose(n, lang)}</li>`).join("")}</ul>` : "";

function brushExample(r) {
    const { ex, file, art, line, lang } = r;
    return `<article class="ex" id="ex-${ex.id}">
<h3>${esc(ex.name)}<span class="tag">${LANG_NAME[lang]}</span></h3>
<div class="exBody">
<div class="exCode">${code(lang, "brush", ex.script)}<div class="meta">${esc(settingsLine(file))}</div></div>
<div class="exArt">
<div class="stamps">${art.map(a => `<figure>${img(a, 6)}<figcaption>${a.size}px</figcaption></figure>`).join("")}</div>
<figure class="strokeFig">${img(line, 4, "stroke")}<figcaption>なぞった跡</figcaption></figure>
</div>
</div>
${walkTable(ex.walk, lang)}${notesList(ex.notes, lang)}
</article>`;
}
function shapeExample(r) {
    const { ex, outline, filled } = r;
    return `<article class="ex" id="ex-${ex.id}">
<h3>${esc(ex.name)}<span class="tag">JS</span></h3>
<div class="exBody">
<div class="exCode">${code("js", "shape", ex.script)}</div>
<div class="exArt">
<div class="stamps">
<figure>${img(outline, 6)}<figcaption>塗りつぶし オフ</figcaption></figure>
<figure>${img(filled, 6)}<figcaption>塗りつぶし オン</figcaption></figure>
</div>
</div>
</div>
${walkTable(ex.walk, "shape")}${notesList(ex.notes, "shape")}
</article>`;
}
function matrix(features, cols) {
    return `<div class="scroll"><table class="matrix"><thead><tr><th></th>${cols.map(c => `<th><a href="#ex-${c.id}">${esc(c.name)}</a></th>`).join("")}</tr></thead><tbody>` +
        features.map(([k, label]) => `<tr><td>${label}</td>${cols.map(c => `<td class="${c.f.has(k) ? "on" : ""}">${c.f.has(k) ? "●" : ""}</td>`).join("")}</tr>`).join("") + "</tbody></table></div>";
}
function gridTable(g) {
    return `<figure class="gridFig"><table class="grid">${g.rows.map(row => `<tr>${row.map(c => `<td><span>${c.x}, ${c.y}</span><b>${num(c.d)}</b></td>`).join("")}</tr>`).join("")}</table><figcaption>${g.size}px（v.r = ${num(g.r)}）</figcaption></figure>`;
}

const pluginSrc = readFileSync(join(HERE, "plugin-example.ts"), "utf8");
const packUrl = "data:application/json;base64," + Buffer.from(packJson).toString("base64");

const SECTIONS = [
    ["intro", "はじめに", ICONS.top],
    ["flow", "ブラシの流れ", ICONS.flow],
    ["molang", "Molang ブラシ", ICONS.molang],
    ["templates", "ウィザード", ICONS.tpl],
    ["js", "JS・TS ブラシ", ICONS.js],
    ["shapes", "スクリプト図形", ICONS.shape],
    ["files", "ブラシのファイル", ICONS.file],
    ["plugin", "プラグインから", ICONS.plug],
    ["coverage", "網羅表", ICONS.table],
    ["limits", "制限とエラー", ICONS.warn],
    ["api", "プラグインの作り", ICONS.api],
    ["api-perm", "権限", ICONS.perm],
    ["api-events", "イベント", ICONS.events],
    ["api-obj", "api の中身", ICONS.obj],
    ["api-type", "プロジェクトの種類", ICONS.type],
    ["api-other", "テーマ・New・Assets", ICONS.other],
    ["api-example", "例: メモ", ICONS.note]
];
const apiUsed = new Set();
const apiGroup = (name, caption) => { apiUsed.add(name); return `<tr class="group"><td colspan="3"><code>${name}</code>${caption ? `（${caption}）` : ""}</td></tr>${typeRows(name, TYPES[name])}`; };
const unionRow = name => { must(name in UNIONS, "union doc " + name); apiUsed.add(name); return `<tr><td><code>${name}</code></td><td><code>${esc(sdkAlias(name))}</code></td><td>${UNIONS[name] ?? ""}</td></tr>`; };
const apiTable = (...rows) => `<div class="scroll"><table><thead><tr><th>名前</th><th>型</th><th>中身</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
const shortJson = v => JSON.stringify(v);

const html = `<!DOCTYPE html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>VMRM スクリプトとプラグイン</title>
<style>
:root {
    --primaryBackground: #263238; --subBackground: #2b383f; --subSubBackground: #27333a; --decorationBackground: #131a1d;
    --chosenWindowButtonBackground: #607D8B; --accent: #80cbc4; --danger: #ef5350; --primaryBorder: #35454e; --subBorder: #2f3c44;
    --primaryText: #d6d6e4; --subText: #bfbfca; --darkText: #9191a8; --stressText: #f7f7ff;
    --check: repeating-conic-gradient(#3a4950 0 25%, #2f3c44 0 50%) 0 0 / 12px 12px;
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; scroll-padding-top: 40px; }
body { margin: 0; background: var(--primaryBackground); color: var(--primaryText); font: 100 14px/1.75 "Segoe UI", "Yu Gothic UI", "Meiryo", sans-serif; }
a { color: var(--accent); text-decoration: none; }
a:hover { color: var(--stressText); }
code, pre { font-family: Consolas, "BIZ UDGothic", monospace; }
code { font-size: 12.5px; color: var(--stressText); background: var(--decorationBackground); padding: 0 4px; }
strong { font-weight: 400; color: var(--stressText); }
.top { position: sticky; top: 0; z-index: 5; height: 30px; display: flex; align-items: center; gap: 10px; padding: 0 12px; background: var(--decorationBackground); border-bottom: 1px solid var(--primaryBorder); font-size: 12px; }
.top .mark { display: block; }
.top .name { color: var(--subText); }
.top .sep { color: var(--darkText); }
.layout { display: flex; align-items: flex-start; }
nav { position: sticky; top: 30px; width: 210px; flex-shrink: 0; height: calc(100vh - 30px); overflow: auto; background: var(--subBackground); border-right: 1px solid var(--primaryBorder); padding: 6px 0; }
nav a { display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 14px; color: var(--subText); font-size: 13px; border-bottom: 1px solid var(--subBorder); transition: all .2s, background-color .1s; }
nav a:hover { color: var(--stressText); }
nav a.chosen { padding-left: 24px; color: var(--stressText); background: var(--subSubBackground); box-shadow: inset 2px 0 0 var(--chosenWindowButtonBackground); }
.fa { width: 13px; height: 13px; fill: currentColor; flex-shrink: 0; }
nav .fa { color: var(--darkText); }
nav a.chosen .fa, nav a:hover .fa { color: var(--stressText); }
main { flex: 1; min-width: 0; padding: 8px 40px 80px; max-width: 1180px; }
section { padding-top: 24px; border-bottom: 1px solid var(--primaryBorder); padding-bottom: 28px; }
h1 { font-weight: 100; font-size: 22px; color: var(--stressText); margin: 10px 0 4px; }
h2 { display: flex; align-items: center; gap: 10px; font-weight: 100; font-size: 18px; color: var(--stressText); margin: 6px 0 12px; }
h2 .fa { width: 16px; height: 16px; color: var(--accent); }
h3 { font-weight: 100; font-size: 15px; color: var(--stressText); margin: 0 0 10px; display: flex; align-items: center; gap: 10px; }
h4 { font-weight: 400; font-size: 13px; color: var(--subText); margin: 22px 0 8px; }
p { margin: 6px 0 10px; color: var(--subText); }
.lead { color: var(--primaryText); }
.tag { font-size: 11px; color: var(--darkText); border: 1px solid var(--primaryBorder); padding: 0 6px; line-height: 18px; }
table { border-collapse: collapse; width: 100%; font-size: 13px; margin: 6px 0 12px; }
th, td { text-align: left; padding: 5px 10px; border-bottom: 1px solid var(--subBorder); vertical-align: top; }
th { font-weight: 400; color: var(--darkText); font-size: 12px; background: var(--subSubBackground); box-shadow: inset 0 -1px var(--primaryBorder); }
td { color: var(--subText); }
td.val { color: var(--stressText); font-family: Consolas, monospace; font-size: 12.5px; white-space: nowrap; }
td.err { color: var(--danger); }
.scroll { overflow-x: auto; }
pre.code { margin: 0; padding: 10px 12px; background: var(--decorationBackground); border: 1px solid var(--primaryBorder); color: var(--primaryText); font-size: 12.5px; line-height: 1.6; overflow-x: auto; white-space: pre; tab-size: 4; }
pre.code[data-lang="molang"] { white-space: pre-wrap; overflow-wrap: anywhere; }
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--primaryBorder); }
::-webkit-scrollbar-thumb:hover { background: var(--chosenWindowButtonBackground); }
::-webkit-scrollbar-corner { background: transparent; }
.ex { border: 1px solid var(--primaryBorder); background: var(--subBackground); padding: 14px 16px 6px; margin: 16px 0; }
.exBody { display: flex; gap: 18px; align-items: flex-start; flex-wrap: wrap; }
.exCode { flex: 1 1 420px; min-width: 0; }
.exArt { flex: 0 1 auto; display: flex; flex-direction: column; gap: 10px; }
.meta { font-size: 11px; color: var(--darkText); padding: 4px 2px 0; }
.stamps { display: flex; gap: 12px; align-items: flex-end; flex-wrap: wrap; }
figure { margin: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; }
figcaption { font-size: 11px; color: var(--darkText); }
img.px { image-rendering: pixelated; background: var(--check); border: 1px solid var(--primaryBorder); display: block; max-width: 100%; height: auto; }
.notes { margin: 8px 0 6px; padding-left: 18px; color: var(--subText); }
table.walk { margin: 12px 0 4px; }
table.walk td:first-child { width: 42%; }
table.walk td:first-child code { white-space: pre-wrap; overflow-wrap: anywhere; background: none; padding: 0; }
table.walk td { font-size: 12.5px; }
.ex table th { background: var(--primaryBackground); }
.opt { display: inline-block; white-space: nowrap; margin-left: 6px; font-size: 11px; color: var(--darkText); }
.risky { display: inline-block; white-space: nowrap; margin-left: 6px; font-size: 11px; color: var(--danger); border: 1px solid var(--danger); padding: 0 5px; line-height: 16px; }
pre.code + pre.code, .codeLabel + pre.code { margin-top: 0; }
.codeLabel { font-size: 11px; color: var(--darkText); margin: 12px 0 2px; }
tr.group td { color: var(--stressText); background: var(--subSubBackground); }
.notes li { margin: 3px 0; }
ol.flow { counter-reset: s; list-style: none; padding: 0; margin: 8px 0; border-top: 1px solid var(--subBorder); }
ol.flow li { counter-increment: s; display: flex; gap: 12px; padding: 8px 4px; border-bottom: 1px solid var(--subBorder); color: var(--subText); }
ol.flow li::before { content: counter(s); flex: 0 0 22px; height: 22px; display: flex; align-items: center; justify-content: center; font-size: 12px; color: var(--decorationBackground); background: var(--chosenWindowButtonBackground); }
.cols { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: 16px; }
.tpl { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 330px), 1fr)); gap: 12px; }
.tpl .ex { margin: 0; }
.gridRow { display: flex; gap: 24px; flex-wrap: wrap; }
table.grid { width: auto; border: 1px solid var(--primaryBorder); }
table.grid td { width: 64px; height: 50px; text-align: center; vertical-align: middle; border: 1px solid var(--subBorder); padding: 2px; }
table.grid span { display: block; font-size: 11px; color: var(--darkText); }
table.grid b { font-weight: 100; color: var(--stressText); font-size: 12px; }
table.matrix { width: auto; }
table.matrix th { white-space: nowrap; font-size: 11px; }
table.matrix td { text-align: center; color: var(--accent); padding: 3px 10px; }
table.matrix td:first-child { text-align: left; white-space: nowrap; color: var(--subText); }
.download { display: inline-flex; align-items: center; gap: 8px; height: 30px; padding: 0 12px; border: 1px solid var(--primaryBorder); background: var(--subSubBackground); color: var(--primaryText); font-size: 13px; }
.download:hover { background: var(--chosenWindowButtonBackground); color: var(--stressText); }
.pair { display: flex; gap: 16px; flex-wrap: wrap; align-items: flex-end; }
footer { padding: 20px 40px 30px; font-size: 11px; color: var(--darkText); }
@media (max-width: 860px) {
    nav { display: none; }
    main { padding: 8px 14px 60px; }
}
</style>
</head>
<body>
<header class="top">${markSvg}<span class="sep">·</span><span class="name">スクリプトとプラグイン</span></header>
<div class="layout">
<nav>${SECTIONS.map(([id, label, ic]) => `<a href="#${id}" data-nav="${id}">${ic}<span>${label}</span></a>`).join("")}</nav>
<main>

<section id="intro">
<h1>スクリプトとプラグイン</h1>
<p class="lead">VMRM では、ブラシの形と図形をスクリプトで作れて、プラグインで機能そのものを足せます。このページは、書けるもの全部を例つきでまとめたものです。例の絵と結果は、VMRM の本物の処理で例のコードを動かして作っています。</p>
<table>
<thead><tr><th>何を作る</th><th>言語</th><th>書く場所</th><th>スクリプトが返すもの</th></tr></thead>
<tbody>
<tr><td><a href="#molang">ブラシ</a></td><td>Molang・JS・TS</td><td>「ブラシ」プロジェクトの新しいブラシで「スクリプト」に切り替える（右に言語の切り替え）。自分のブラシは、ブラシパネルの右クリック →「編集」でも直せます</td><td>1 マスごとの濃さ 0〜1</td></tr>
<tr><td><a href="#shapes">スクリプト図形</a></td><td>JS</td><td>ツールパネル（スクリプト図形を選んだとき）の「新しいスクリプト図形」</td><td>線や点を置く（返り値は使わない）</td></tr>
<tr><td><a href="#plugin">プラグインのブラシと道具</a></td><td>JS・TS</td><td>プラグインの <code>registerEvents</code></td><td>スタンプのマス、または 1 ピクセルの色</td></tr>
<tr><td><a href="#api">プラグイン</a></td><td>JS・TS（React）</td><td>自分のフォルダで作って、VMRM の Plugins ページに入れる</td><td>プロジェクトの種類・テーマ・パネル・コマンドなど</td></tr>
</tbody>
</table>
<p>ブラシと図形のスクリプトは、本体とは切り離された小さな JS エンジン（QuickJS）の中で動きます。ファイルやネットには触れないので、配られたブラシを入れても大丈夫です。Molang は計算式だけの言語で、こちらも外へは何もできません。プラグインは普通の JS として本体の中で動くので、制限はありません。</p>
<p>パーティクルのエディタにも Molang の式がありますが、キャンバスに描くものではないので、このページには入れていません。</p>
</section>

<section id="flow">
<h2>${ICONS.flow}ブラシの流れ</h2>
<p>ブラシのスクリプトは、スタンプ 1 回ぶんの形を作るだけです。なぞったときは、次の順で処理されます。</p>
<ol class="flow">
<li><div><strong>${LABEL.spacing}</strong>（spacing）で、スタンプを押す位置を決めます。間隔はサイズに対する %（0 なら 1 マスごと）です。</div></li>
<li><div><strong>${LABEL.sizeJitter}</strong>（sizeJitter）があれば、このスタンプのサイズをばらつかせます（1〜64px）。スクリプトの <code>v.size</code> はこの後のサイズです。</div></li>
<li><div><strong>スクリプト</strong>を、サイズ×サイズの四角の全マスで 1 回ずつ呼びます。0 以下や NaN を返したマスは描かれず、1 を超えた分は 1 になります。スクリプトが無いブラシは、四角・丸・マスクの形をそのまま使います。</div></li>
<li><div><strong>${LABEL.angle}</strong>・<strong>${LABEL.angleJitter}</strong>・<strong>${LABEL.angleStep}</strong>で、できたマスを回します。スクリプトの <code>v.x</code> <code>v.y</code> <code>v.px</code> <code>v.py</code> は回す前の位置です。</div></li>
<li><div><strong>${LABEL.scatter}</strong>（scatter）で、スタンプ全体を上下左右にずらします。</div></li>
<li><div><strong>パターン</strong>（pattern）があれば、置いた位置の柄の値をかけます。柄はテクスチャの位置に固定です。</div></li>
<li><div><strong>不透明度</strong>をかけて、その強さで道具（ペン、消しゴム、明るく、暗く、指先、発光）が色を変えます。<strong>重ねる</strong>がオフなら、1 回のなぞりの中で一番強い値だけが残り、オンなら押すたびに重なって濃くなります。</div></li>
</ol>
<p>スクリプト図形でも同じです。図形が置いたマスの 1 つ 1 つに、今の色と今のブラシ（サイズ・間隔も含む）で、ペンのスタンプを押します。</p>
</section>

<section id="molang">
<h2>${ICONS.molang}Molang ブラシ</h2>
<p class="lead">1 つの式で、1 マスの濃さを返します。式はマスの数だけ呼ばれます。</p>
<p>Molang は Minecraft の Bedrock 版の式の言語で、VMRM ではその計算の部分だけを使えます。変数の代入、<code>;</code> で区切った複数の文、<code>%</code>、文字列はありません。長さは 2000 文字までです。</p>
<h4>変数</h4>
<p>Molang の値は全部数です。文字列や配列はありません。比べた結果や <code>&amp;&amp;</code> <code>||</code> <code>!</code> も 1 か 0 の数になるので、そのまま濃さとして返せます。</p>
<div class="scroll"><table>
<thead><tr><th>変数</th><th>型</th><th>中身</th></tr></thead>
<tbody>
<tr><td><code>v.x</code> <code>v.y</code></td><td>整数</td><td>スタンプの中での位置。中心が 0 で、下向きが +y。左上は <code>-floor(v.r)</code></td></tr>
<tr><td><code>v.px</code> <code>v.py</code></td><td>整数</td><td>テクスチャ上の位置（スタンプを押した位置 + <code>v.x</code> / <code>v.y</code>）。柄をテクスチャに固定したいときに使う。テクスチャの左や上の外では負になる</td></tr>
<tr><td><code>v.size</code></td><td>整数（1〜64）</td><td>スタンプのサイズ。${LABEL.sizeJitter}でばらつかせた後の値</td></tr>
<tr><td><code>v.r</code></td><td>小数（サイズが偶数なら ○.5）</td><td>半径 <code>(v.size - 1) / 2</code>。4px なら ${num(grids[0].r)}</td></tr>
<tr><td><code>v.d</code></td><td>小数（0 以上）</td><td>スタンプの本当の中心からの距離</td></tr>
<tr><td><code>v.rand</code></td><td>小数（0 より大きく 1 未満）</td><td>マスごとの乱数。描くたびに変わる</td></tr>
<tr><td>式の値</td><td>小数</td><td>そのマスの濃さ。0 以下と NaN のマスは描かれず、1 を超えた分は 1 になる</td></tr>
</tbody>
</table></div>
<p><code>v.</code> は <code>variable.</code> と書いても同じです。これ以外の変数（<code>v.seed</code> など）は使えません。</p>
<p><code>v.px</code> <code>v.py</code> <code>v.rand</code> と <code>math.random</code> <code>math.random_integer</code> のどれも使わない式は、サイズごとに 1 回だけ計算して覚えておくので、大きいサイズでも速く描けます。</p>
<p>サイズが偶数のときは、真ん中のマスがありません。<code>v.x</code> <code>v.y</code> は左上寄りのマスを 0 にしますが、<code>v.d</code> は本当の中心から測るので、0 になるマスがありません。下は VMRM で出した値です（上が <code>v.x, v.y</code>、下が <code>v.d</code>）。</p>
<div class="gridRow">${grids.map(gridTable).join("")}</div>
<h4>関数</h4>
<p>三角関数は<strong>度</strong>です。結果は、このページを作るときに VMRM の Molang で計算した値です。</p>
<div class="scroll"><table>
<thead><tr><th>式</th><th>結果</th><th>メモ</th></tr></thead>
<tbody>${molangVals.slice(0, MOLANG_TABLE.functions.length).map(v => `<tr><td><code>${esc(v.expr)}</code></td><td class="val">${esc(v.shown)}</td><td>${esc(v.memo)}</td></tr>`).join("")}</tbody>
</table></div>
<h4>演算子と数</h4>
<div class="scroll"><table>
<thead><tr><th>式</th><th>結果</th><th>メモ</th></tr></thead>
<tbody>${molangVals.slice(MOLANG_TABLE.functions.length).map(v => `<tr><td><code>${esc(v.expr)}</code></td><td class="val">${esc(v.shown)}</td><td>${esc(v.memo)}${v.expr.includes("variable") ? "（v.x = 3 のとき）" : ""}</td></tr>`).join("")}</tbody>
</table></div>
<p>強い順に <code>! -</code>（前に付くもの）、<code>* /</code>、<code>+ -</code>、<code>&lt; &lt;= &gt; &gt;=</code>、<code>== !=</code>、<code>&amp;&amp;</code>、<code>||</code>、<code>?:</code> です。比べた結果は 1 か 0 で、そのまま濃さとしても使えます。</p>
<h4>例</h4>
${molangRuns.map(brushExample).join("\n")}
</section>

<section id="templates">
<h2>${ICONS.tpl}ウィザード</h2>
<p>Molang のとき、ブラシの編集画面の「ウィザード」から、つまみで Molang の式を作れます。作った式はそのままスクリプト欄に入り、ブラシのファイルには <code>template</code>（どのひな形と、つまみの値）も残ります。<code>template</code> があるブラシは、ブラシパネルの「編集」でつまみのまま直せます。下は既定のつまみで作った式です。</p>
<div class="tpl">${templateRuns.map(r => `<article class="ex"><h3>${esc(ja[r.t.name] ?? r.t.name)}<span class="tag">${r.t.id}</span></h3>
<div class="exBody"><div class="exCode">${code("molang", "brush", r.script)}<div class="meta">${r.t.params.map(p => `${esc(ja[p.label] ?? p.label)} ${p.value}`).join(" · ")}</div></div><div class="exArt">${img(r.art, 5)}</div></div>
${walkTable(TEMPLATE_WALK[r.t.id] ?? [], "molang")}
<p class="meta">"template": ${esc(JSON.stringify({ id: r.t.id, params: r.params }))}</p></article>`).join("")}</div>
</section>

<section id="js">
<h2>${ICONS.js}JS・TS ブラシ</h2>
<p class="lead">関数を 1 つ書いて、1 マスの濃さを返します。Molang より長く書けて、変数やループ、配列が使えます。</p>
<h4>書き方</h4>
<p>VMRM は、次のどれかの関数を探して、マスごとに呼びます。下は実際に試した結果です。</p>
<div class="scroll"><table>
<thead><tr><th>形</th><th>コード</th><th>結果</th></tr></thead>
<tbody>${FORMS.map(f => `<tr><td>${esc(f.label)}</td><td><code>${esc(f.code)}</code></td><td class="${f.result.startsWith("エラー") ? "err" : ""}">${esc(f.result)}</td></tr>`).join("")}</tbody>
</table></div>
<p>関数は 1 マスごとに <code>v</code> を受け取って、濃さを返します。<code>v</code> の中身は Molang の変数と同じものに <code>seed</code> が足されたもので、JS の値なので型は全部 <code>number</code> です。</p>
<div class="scroll"><table>
<thead><tr><th>名前</th><th>型</th><th>中身</th></tr></thead>
<tbody>
<tr><td><code>v.x</code> <code>v.y</code></td><td><code>number</code>（整数）</td><td>スタンプの中での位置。中心が 0 で、下向きが +y</td></tr>
<tr><td><code>v.px</code> <code>v.py</code></td><td><code>number</code>（整数）</td><td>テクスチャ上の位置。テクスチャの左や上の外では負になる</td></tr>
<tr><td><code>v.size</code></td><td><code>number</code>（整数 1〜64）</td><td>スタンプのサイズ</td></tr>
<tr><td><code>v.r</code></td><td><code>number</code>（サイズが偶数なら ○.5）</td><td>半径 <code>(v.size - 1) / 2</code></td></tr>
<tr><td><code>v.d</code></td><td><code>number</code>（0 以上）</td><td>スタンプの本当の中心からの距離</td></tr>
<tr><td><code>v.rand</code></td><td><code>number</code>（0 より大きく 1 未満）</td><td>マスごとに変わる乱数。スタンプごとの <code>v.seed</code> から作るので、同じ seed なら同じ並びになる</td></tr>
<tr><td><code>v.seed</code></td><td><code>number</code>（整数 1〜2147483645）</td><td>1 回のスタンプの間ずっと同じ数で、スタンプごとに変わる（確かめた結果: 1 スタンプの全マスで同じ値 → ${seedSame ? "はい" : "いいえ"}、<code>v.rand</code> はマスごとに違う → ${randDiff ? "はい" : "いいえ"}）</td></tr>
<tr><td>返り値</td><td><code>number</code></td><td>そのマスの濃さ。<code>+</code> で数に直すので、<code>true</code> は 1、<code>false</code> は 0 として扱われる。0 以下・NaN・<code>undefined</code> のマスは描かれず、1 を超えた分は 1、小数は第 3 位までに丸める</td></tr>
</tbody>
</table></div>
<p><code>v</code> は 1 回のスタンプの全マスで同じオブジェクトを使い回して、マスごとに中身を書き換えます。<code>v</code> をとっておいて後で読んだり、<code>v</code> に自分の値を足したりはしないでください（確かめた結果: 2 マス目からは前のマスと同じオブジェクト → ${vReused ? "はい" : "いいえ"}）。</p>
<p>TS で書くときは、VMRM のひな形にある次の型が使えます: <code>${esc(TS_CELL)}</code></p>
<h4>最初から使える関数</h4>
<div class="scroll"><table>
<thead><tr><th>関数</th><th>試した式</th><th>結果</th><th>メモ</th></tr></thead>
<tbody>${HELPERS.map(h => `<tr><td><code>${esc(h.sig)}</code></td><td><code>${esc(h.expr)}</code></td><td class="val">${esc(h.shown)}</td><td>${esc(h.memo)}</td></tr>`).join("")}</tbody>
</table></div>
<p><code>Math</code> もそのまま使えます（角度はラジアン）。<code>Math.random()</code> も動きますが、毎回違うので、決まった柄にしたいときは <code>hash</code> か <code>v.rand</code> を使ってください。<code>import</code>（読み込めずにエラー）、<code>fetch</code>、DOM、<code>setTimeout</code> はありません。</p>
<h4>速く描く書き方</h4>
<p>普通のペイントソフトのブラシと同じように、スタンプを「先端」と「テクスチャ」に分けて書けます。分けておくと、VMRM は先端をサイズごとに、テクスチャを 16×16 マスごとに 1 回だけ計算して覚えておき、描くときはそれを合わせるだけになります。大きいサイズでもマスごとにスクリプトを呼ばないので、ずっと速くなります。<code>export default</code> は残したまま、次の名前を <code>export</code> します。</p>
<div class="scroll"><table>
<thead><tr><th>名前</th><th>型</th><th>中身</th></tr></thead>
<tbody>
<tr><td><code>tip</code></td><td><code>(v: Cell) =&gt; number</code></td><td>先端。スタンプの中の位置だけで決まる値を返す。<code>v.px</code> <code>v.py</code> <code>v.rand</code> は使えない（中身は NaN で、結果が合わないと読み込みでエラー）。<code>v.seed</code> の代わりに 1〜<code>variants</code> の整数が渡る</td></tr>
<tr><td><code>texture</code><span class="opt">省ける</span></td><td><code>(px: number, py: number) =&gt; number</code></td><td>テクスチャ。テクスチャ上の位置（整数）だけで決まる値を返す。省くと先端だけで描く</td></tr>
<tr><td><code>combine</code><span class="opt">省ける</span></td><td><code>"multiply" | "threshold"</code></td><td>合わせ方。<code>"multiply"</code>（省いたとき）は先端 × テクスチャ、<code>"threshold"</code> は先端がテクスチャより大きいマスを 1、それ以外を 0</td></tr>
<tr><td><code>variants</code><span class="opt">省ける</span></td><td><code>number</code>（整数 1〜4096）</td><td>先端の種類の数。<code>tip</code> の <code>v.seed</code> は <code>(v.seed - 1) % variants + 1</code> になる。省くと 1（先端は 1 種類）</td></tr>
</tbody>
</table></div>
<p>VMRM は読み込むときに、5 つのサイズ × 3 か所 × 3 つの seed で、<code>export default</code> の結果と先端・テクスチャから作った結果を比べて、1 マスでも違えばエラーにします。分ける前と同じ見た目のまま速くするための書き方です。古い VMRM は <code>export default</code> だけを使います。下は実際に試した結果です。</p>
<div class="scroll"><table>
<thead><tr><th></th><th>コード</th><th>結果</th></tr></thead>
<tbody>${SPLIT_FORMS.map(f => `<tr><td>${esc(f.label)}</td><td><code>${esc(f.code).replace(/\n/g, "<br>")}</code></td><td class="${f.result.startsWith("エラー") ? "err" : ""}">${esc(f.result)}</td></tr>`).join("")}</tbody>
</table></div>
<p>上の例の「雲」と「ベイヤーのぼかし」はこの書き方です。<code>v.px</code> <code>v.py</code> <code>v.rand</code> がマスごとの形に効くブラシや、トップレベルの変数で数えるブラシ（「交互スタンプ」）は分けられないので、<code>export default</code> だけで書きます。</p>
<h4>例</h4>
${jsRuns.map(brushExample).join("\n")}
</section>

<section id="shapes">
<h2>${ICONS.shape}スクリプト図形</h2>
<p class="lead">ドラッグの始点 <code>a</code> と今の点 <code>b</code> を受け取って、線や点を置きます。ドラッグ中は、動くたびに最初から描き直します。</p>
<p>ツールパネルで「スクリプト図形」を選ぶと、一覧と入力欄が出ます。組み込みの Triangle・Star・Arrow は読み取り専用なので、「複製」してから直してください。書いた内容は、入力欄から離れたときに保存されます。図形は JS だけで、ファイルへの書き出しはありません。</p>
<h4>使えるもの</h4>
<p>関数は <code>export default (a, b, g) =&gt; { … }</code> の形で書きます。返り値は使われません。</p>
<div class="scroll"><table>
<thead><tr><th>名前</th><th>型</th><th>使い方</th></tr></thead>
<tbody>
<tr><td><code>a</code> <code>b</code></td><td><code>{ x: number, y: number }</code>（整数）</td><td><code>a</code> はドラッグを始めたマス、<code>b</code> は今のマス</td></tr>
<tr class="group"><td colspan="3"><code>g</code> の中身</td></tr>
<tr><td><code>line</code></td><td><code>(x0: number, y0: number, x1: number, y1: number) =&gt; void</code></td><td>2 点を結ぶ 1 マス幅の線</td></tr>
<tr><td><code>plot</code></td><td><code>(x: number, y: number) =&gt; void</code></td><td>1 マス置く</td></tr>
<tr><td><code>poly</code></td><td><code>(points: ([number, number] | { x: number, y: number })[], close = true) =&gt; void</code></td><td>点を順につなぐ。<code>close</code> が true なら最後と最初もつなぐ</td></tr>
<tr><td><code>rect</code></td><td><code>(x0: number, y0: number, x1: number, y1: number) =&gt; void</code></td><td>四角の枠</td></tr>
<tr><td><code>fill</code></td><td><code>(x?: number, y?: number) =&gt; void</code></td><td><code>fill()</code> は線で囲まれた所を全部塗る。<code>fill(x, y)</code> はその点から塗り、それまでに描いたマスを囲む四角の外へ漏れたら、その塗りは取りやめる</td></tr>
<tr><td><code>filled</code></td><td><code>boolean</code></td><td>ツールパネルの「塗りつぶし」がオンなら true</td></tr>
<tr><td><code>cx</code> <code>cy</code></td><td><code>number</code>（○.5 のことがある）</td><td><code>a</code> と <code>b</code> の真ん中</td></tr>
<tr><td><code>w</code> <code>h</code></td><td><code>number</code>（整数、1 以上）</td><td>ドラッグした範囲の幅と高さ（両端を含むマス数）</td></tr>
</tbody>
</table></div>
<p>座標はどれも四捨五入され、同じマスは 1 回だけ数えます。星の足のように細くくびれた形は <code>fill(x, y)</code> だと奥まで届かないことがあるので、<code>fill()</code> を使ってください。ブラシと同じ補助関数（<code>noise</code> など）も使えます。</p>
<p>Shift を押しながらドラッグすると、<code>b</code> が縦横同じ長さになる位置に直されます。下は同じ「うずまき」を、<code>b</code> = (27, 15) までドラッグしたときと、Shift で (${shapeShift.end.join(", ")}) に直されたときです。</p>
<div class="pair"><figure>${img(shapeShift.wide, 5)}<figcaption>そのまま</figcaption></figure><figure>${img(shapeShift.shift, 5)}<figcaption>Shift</figcaption></figure></div>
<p>図形のマスには、今のブラシでスタンプを押します。下は同じ岩を、四角 1px と「やわらかい丸」3px で描いたものです。</p>
<div class="pair"><figure>${img(shapeWithSquare, 4)}<figcaption>四角 1px</figcaption></figure><figure>${img(shapeWithBrush, 4)}<figcaption>やわらかい丸 3px</figcaption></figure></div>
<h4>例</h4>
<p>例の絵は <code>a</code> = (2, 2)、<code>b</code> = (27, 25) で描いています。</p>
${shapeRuns.map(shapeExample).join("\n")}
</section>

<section id="files">
<h2>${ICONS.file}ブラシのファイル</h2>
<p>ブラシ 1 つは <code>.vmbrush</code>、まとめは <code>.vmbrushpack</code> という JSON です。スクリプトもこの中に入ります。下は全部の項目を入れた例と、そのブラシでなぞった跡です。</p>
<div class="exBody"><div class="exCode">${code("json", "file", fullJson)}</div><div class="exArt">${img(fullArt, 4)}</div></div>
<h4>項目</h4>
<p>型は SDK（<code>vmrm-sdk</code>）の <code>BrushFile</code> と同じです。</p>
<div class="scroll"><table>
<thead><tr><th>項目</th><th>型</th><th>中身</th><th>読み込むとき</th></tr></thead>
<tbody>
<tr><td><code>format</code> <code>version</code></td><td>${bf("format", "version")}</td><td>決まった値</td><td>違うと読み込めない</td></tr>
<tr><td><code>name</code></td><td>${bf("name")}</td><td>名前</td><td>前後の空白を消して ${longName} 文字まで</td></tr>
<tr><td><code>shape</code></td><td>${bf("shape")}</td><td>四角・丸、またはマスク</td><td>必須。マスクは w・h が 1〜64、data は w×h 個の 0〜255（65 だと → ${esc(String(bigMask))}）。スクリプトがあれば形には使わないけど、省けない</td></tr>
<tr><td><code>pattern</code></td><td>${bf("pattern")}</td><td>マスクと同じ形の柄。テクスチャの位置にくり返して濃さにかける</td><td>省ける</td></tr>
<tr><td><code>script</code></td><td>${bf("script")}</td><td>スクリプト</td><td>検査に通らないと読み込めない（<code>v.seed</code> を Molang で使うと → ${esc(String(badScript))}）</td></tr>
<tr><td><code>lang</code></td><td>${bf("lang")}</td><td>スクリプトの言語。省くと <code>"molang"</code></td><td>ほかの値は読み込めない</td></tr>
<tr><td><code>template</code></td><td>${bf("template")}</td><td>ウィザードのひな形の id と、つまみの値</td><td>id は 32 文字、つまみは小文字 1〜8 文字の名前で 16 個まで</td></tr>
<tr><td><code>group</code></td><td>${bf("group")}</td><td>ブラシパネルのグループ名</td><td>64 文字まで。無いグループは作られる</td></tr>
<tr><td><code>overlap</code></td><td>${bf("overlap")}</td><td>${esc(LABEL.overlap)}</td><td>省くと false</td></tr>
${RANGES.map(r => `<tr><td><code>${r.k}</code></td><td>${bf(r.k)}（整数）</td><td>${esc(LABEL[r.k] ?? r.k)}</td><td>${r.lo}〜${r.hi} に収める。小数は四捨五入（2.6 → ${r.round}）</td></tr>`).join("")}
<tr class="group"><td colspan="4"><code>BrushMask</code>（<code>shape</code> と <code>pattern</code> のマスク）</td></tr>
${maskRows}
</tbody>
</table></div>
<p><code>.vmbrushpack</code> は、上のブラシを <code>brushes</code> に 1000 個まで入れたものです。読み込むと、同じ中身のブラシは増やさず、<code>group</code> ごとにグループに分けます。</p>
<div class="scroll"><table>
<thead><tr><th>項目</th><th>型</th><th>中身</th></tr></thead>
<tbody>${typeRows("BrushBundle", { format: "決まった値", version: "決まった値", name: "まとめの名前", author: "作った人", brushes: "ブラシの配列" })}</tbody>
</table></div>
<p>このページのブラシの例 ${brushFiles.length} 個をまとめたものです。ブラシパネルの「ブラシを読み込み」から入れられます。</p>
<p><a class="download" href="${packUrl}" download="script-examples.vmbrushpack">${ICONS.down}script-examples.vmbrushpack</a></p>
</section>

<section id="plugin">
<h2>${ICONS.plug}プラグインから</h2>
<p>プラグインでは、スクリプトではなく普通の関数でブラシと道具を足せます。サンドボックスは無く、速さの制限もありません。ブラシは <code>addBrushes</code>、道具は <code>addPixelTools</code> のイベントで登録します。型は SDK（<code>vmrm-sdk</code>）にあるものです。</p>
<div class="scroll"><table>
<thead><tr><th>名前</th><th>型</th><th>中身</th></tr></thead>
<tbody>
<tr class="group"><td colspan="3"><code>BrushDef</code>（<code>addBrushes</code> で登録するブラシ）</td></tr>
${typeRows("BrushDef", { id: "プラグインの中での名前。登録すると <code>&lt;プラグインの id&gt;:&lt;id&gt;</code> になる", name: "表示する名前", shape: "形。<code>stamp</code> が無いときに使う", pattern: "柄のマスク", size: LABEL.size, opacity: LABEL.opacity, spacing: LABEL.spacing, overlap: LABEL.overlap, angle: LABEL.angle, angleJitter: LABEL.angleJitter, angleStep: LABEL.angleStep, sizeJitter: LABEL.sizeJitter, scatter: LABEL.scatter, group: "ブラシパネルのグループ名", stamp: "スタンプ 1 回ぶんのマスを返す関数" })}
<tr class="group"><td colspan="3"><code>BrushStampInput</code>（<code>stamp</code> が受け取るもの）</td></tr>
${typeRows("BrushStampInput", { size: `スタンプのサイズ。${LABEL.sizeJitter}でばらつかせた後の値`, x: "スタンプを押すテクスチャ上の位置（整数）", y: "〃", random: "なぞりの乱数。呼ぶたびに 0 より大きく 1 未満の数を返す" })}
<tr><td><code>stamp</code> の返り値</td><td><code>[number, number, number][]</code></td><td><code>[dx, dy, 濃さ]</code> の配列。dx・dy は押す位置からのずれで、VMRM が四捨五入する。濃さ（0〜1）を省くと 1</td></tr>
<tr class="group"><td colspan="3"><code>PixelTool</code>（<code>addPixelTools</code> で登録する道具）</td></tr>
${typeRows("PixelTool", { id: "プラグインの中での名前。登録すると <code>&lt;プラグインの id&gt;:&lt;id&gt;</code> になり、ツールバーや円形メニューに置ける", name: "表示する名前", icon: "アイコンの SVG。VMRM が塗り（fill）の色を付け替えるので、線（stroke）ではなく塗りの形で描く", pixel: "1 ピクセルの新しい色を返す関数" })}
<tr class="group"><td colspan="3"><code>pixel</code> が受け取るもの</td></tr>
<tr><td><code>value</code></td><td><code>number</code></td><td>今の色。0xRRGGBBAA の符号なし 32bit 整数</td></tr>
${typeRows("PixelToolInput", { x: "ピクセルの位置（整数）", y: "〃", color: "ブラシの色。0xRRGGBBAA の符号なし 32bit 整数", strength: "ブラシの濃さ × 不透明度（0〜1）" })}
<tr><td><code>pixel</code> の返り値</td><td><code>number</code></td><td>新しい色（0xRRGGBBAA）。VMRM が <code>&gt;&gt;&gt; 0</code> で符号なし 32bit に直す</td></tr>
</tbody>
</table></div>
${code("ts", "plugin", pluginSrc)}
${walkTable(PLUGIN_WALK, "ts")}
<div class="pair" style="margin-top:12px">
<figure>${img(pluginArt.cross, 4)}<figcaption>Cross（stamp）</figcaption></figure>
<figure>${img(pluginArt.plus, 4)}<figcaption>Plus（shape のマスク）</figcaption></figure>
<figure>${img(pluginArt.hatch, 4)}<figcaption>Hatch（pixel、四角 9px で緑の上をなぞる）</figcaption></figure>
</div>
</section>

<section id="coverage">
<h2>${ICONS.table}網羅表</h2>
<p>どの書き方を、どの例で使っているかの表です。このページを作るときに例のコードを読んで数えていて、どこにも使われていないものがあると作れないようにしてあります。</p>
<h4>Molang（式の木から数えたもの）</h4>
${matrix(MOLANG_FEATURES, molangCols)}
<h4>JS・TS</h4>
${matrix(JS_FEATURES, jsCols)}
<h4>スクリプト図形</h4>
${matrix(SHAPE_FEATURES, shapeCols)}
</section>

<section id="limits">
<h2>${ICONS.warn}制限とエラー</h2>
<div class="scroll"><table>
<thead><tr><th></th><th>Molang ブラシ</th><th>JS・TS ブラシ</th><th>スクリプト図形</th></tr></thead>
<tbody>
<tr><td>長さ</td><td>2000 文字</td><td>20000 文字</td><td>-</td></tr>
<tr><td>時間</td><td>-</td><td>スタンプ 1 回で 200ms。分けたときは <code>tip</code> が先端 1 つ、<code>texture</code> が 16×16 マスで 200ms</td><td>1 回の描き直しで 150ms</td></tr>
<tr><td>メモリ</td><td>-</td><td>32MB</td><td>32MB</td></tr>
<tr><td>大きさ</td><td>1〜64px</td><td>1〜64px</td><td>65536 マス</td></tr>
<tr><td>書き間違い</td><td>入力欄の下に出て、保存されない</td><td>入力欄の下に出て、保存されない</td><td>入力欄の下に赤で出る。保存はされ、直すまで何も描かない</td></tr>
<tr><td>動かしている間の失敗</td><td>-</td><td>そのスタンプは空。時間切れになったスクリプトはそれ以降ずっと空で、画面に「${esc(slowNotice)}」と 1 回だけ出る（試した結果: 1 回目 ${slowRuns[0]} マス、2 回目 ${slowRuns[1]} マス、知らせ ${slowNotices.length} 回、別のスクリプトは ${fastAfter} マス）</td><td>その回は何も描かない。エラーは出ない（試した結果: ${throwShape} マス、エラー表示 ${throwShapeErr === null ? "なし" : "あり"}）</td></tr>
</tbody>
</table></div>
<p>JS エンジンは、起動してすぐは読み込みに少し時間がかかります。その間は JS・TS のブラシと図形が何も描かず、プレビューだけは読み込みが済むと描き直されます。</p>
<h4>Molang のエラーの例</h4>
<p>日本語の画面で出る文言です。</p>
<div class="scroll"><table>
<thead><tr><th>式</th><th>エラー</th></tr></thead>
<tbody>${molangErrors.map(e => `<tr><td><code>${esc(e.expr)}</code></td><td class="err">${esc(e.err)}</td></tr>`).join("")}</tbody>
</table></div>
</section>

<section id="api">
<h2>${ICONS.api}プラグインの作り</h2>
<p class="lead">ここからは、プラグインで VMRM に機能を足すときの API です。ブラシと道具を足すだけなら、<a href="#plugin">プラグインから</a>の節で足ります。</p>
<p>プラグインは、VMRM の窓が開くときに読み込まれる JS（ES モジュール）です。最初の窓とプロジェクトの窓で別々に読み込まれ、<code>registerEvents</code> も窓ごとに呼ばれます。本体と同じ画面の中で動くのでサンドボックスはなく、権限は <code>api</code> の機能とイベントを絞るためのものです。悪いコードを止めるものではないので、信用できるプラグインだけ入れてください。</p>
<p>型は SDK（<code>vmrm-sdk</code>）にあります。React と <code>vmrm-sdk</code> はバンドルに入らず、VMRM の中のもの（React 19）が使われます。</p>
<h4>ファイル</h4>
<div class="scroll"><table>
<thead><tr><th>ファイル</th><th>中身</th></tr></thead>
<tbody>
<tr><td><code>manifest.json</code></td><td>名前・版・権限など（下の表）</td></tr>
<tr><td><code>src/index.tsx</code></td><td>本体。<code>export default definePlugin({ registerEvents(bus, api) { … } })</code> を書く</td></tr>
<tr><td><code>locales/ja.json</code></td><td>訳（manifest の <code>locales</code> に書いたとき）</td></tr>
<tr><td><code>README.md</code></td><td>Plugins ページに出す説明（manifest の <code>page</code> に書いたとき）</td></tr>
<tr><td><code>dist/</code></td><td>build でできるもの。VMRM が読むのはこっち</td></tr>
</tbody>
</table></div>
<h4>コマンド</h4>
<p>SDK の <code>vmrm-plugin</code> で作ります。フォルダを省くと今のフォルダです。</p>
<div class="scroll"><table>
<thead><tr><th>コマンド</th><th>すること</th></tr></thead>
<tbody>${CLI.map(([c, d]) => `<tr><td><code>${esc(c)}</code></td><td>${d}</td></tr>`).join("")}</tbody>
</table></div>
<h4>manifest.json</h4>
<div class="scroll"><table>
<thead><tr><th>項目</th><th>型</th><th>中身</th></tr></thead>
<tbody>${typeRows("Manifest", MANIFEST)}</tbody>
</table></div>
<p>下は<a href="#api-example">例: メモ</a>の manifest.json と locales/ja.json です。このページを作るときに、VMRM と同じ検査（<code>validateManifest</code> と <code>validateLocale</code>）に通しています。</p>
<div class="codeLabel">manifest.json</div>
${code("json", "manifest", JSON.stringify(API_MANIFEST, null, 2))}
<div class="codeLabel">locales/ja.json</div>
${code("json", "locale", JSON.stringify(API_LOCALE, null, 2))}
<p>manifest.json に間違いがあると、Plugins ページにエラーが出て、そのプラグインは読み込まれません。上の manifest.json を 1 か所だけ変えたときに出るエラーです。</p>
<div class="scroll"><table>
<thead><tr><th>変えたところ</th><th>エラー</th></tr></thead>
<tbody>${MANIFEST_MISTAKES.map(m => `<tr><td><code>${esc(m.label)}</code></td><td class="err">${esc(m.errors.join(" / "))}</td></tr>`).join("")}</tbody>
</table></div>
<h4>読み込みの流れ</h4>
<ol class="flow">
<li><div>VMRM が manifest.json を読んで確かめ、<code>main</code> の JS を読み込みます。</div></li>
<li><div>default の <code>registerEvents(bus, api)</code> を 1 回呼びます。ここで <code>bus.on</code> を使って、受けたいイベントを全部登録します。権限が足りないイベントや無いイベントは登録されず、Plugins ページにエラーが出ます。</div></li>
<li><div>全部のプラグインの <code>registerEvents</code> が終わると、<code>addThemes</code> などの登録のイベントが 1 回ずつ来ます。<code>context.register</code> で 1 個ずつ登録してください。<code>id</code> が無いもの、同じ <code>id</code> が 2 回目のもの、形が違うものは飛ばされ、Plugins ページにエラーが出ます。</div></li>
<li><div>登録したものは <code>"&lt;プラグインの id&gt;:&lt;id&gt;"</code> の名前になります（キー操作だけは <code>"&lt;プラグインの id&gt;.&lt;id&gt;"</code>）。ほかのプラグインと id がかぶっても困らないです。</div></li>
<li><div>イベントの関数が投げたエラーは、Plugins ページに出ます。VMRM は止まりません。</div></li>
</ol>
${apiTable(apiGroup("VMRMPlugin", "default で出すもの"), apiGroup("EventBus", "<code>registerEvents</code> の <code>bus</code>"), apiGroup("RegisterContext", "登録のイベントの <code>context</code>"))}
</section>

<section id="api-perm">
<h2>${ICONS.perm}権限</h2>
<p>manifest.json の <code>permissions</code> に書きます。入れるときに、この一覧（英語の名前）をユーザーに見せて確かめます。<span class="risky">注意</span> の付いたものは、PC のファイルやネットに触れたり、ほかのコードを動かしたりするので、入れるときの画面で赤く出ます。</p>
<p>権限が無いのに <code>api</code> の機能を呼ぶと、<code>files needs permission "exportFiles"</code> のようなエラーが投げられます。</p>
<div class="scroll"><table>
<thead><tr><th>権限</th><th>入れるときの名前</th><th>できること</th><th>使うもの</th></tr></thead>
<tbody>${PERMISSIONS.map(p => `<tr><td><code>${p}</code>${PERM_INFO[p]?.risky ? '<span class="risky">注意</span>' : ""}</td><td>${esc(PERM_INFO[p]?.title ?? "")}</td><td>${PERMISSIONS_DOC[p][0]}</td><td>${PERMISSIONS_DOC[p][1]}</td></tr>`).join("")}</tbody>
</table></div>
</section>

<section id="api-events">
<h2>${ICONS.events}イベント</h2>
<p><code>bus.on("イベント", 関数)</code> で受けます。関数は <code>async</code> でもよく、VMRM はプラグインの順に 1 個ずつ待ちながら呼びます。</p>
<div class="scroll"><table>
<thead><tr><th>イベント</th><th>受け取るもの</th><th>権限</th><th>いつ</th></tr></thead>
<tbody>${Object.entries(EVENTS).map(([e, { field, type }]) => `<tr><td><code>${e}</code></td><td><code>${esc(`{ ${field}: ${type} }`)}</code></td><td>${EVENT_PERMISSIONS[e] ? `<code>${EVENT_PERMISSIONS[e]}</code>` : "要らない"}</td><td>${EVENTS_DOC[e]}</td></tr>`).join("")}</tbody>
</table></div>
${apiTable(apiGroup("ProjectInfo", "<code>projectOpened</code> <code>projectClosed</code> の <code>project</code>"))}
<h4>画面のイベント</h4>
<p>タブの中身（<code>Document</code>）で使う、DOM の <code>CustomEvent</code> です。落とした所の要素に来て、親へ伝わるので、<code>addEventListener</code> で受けます。</p>
<div class="scroll"><table>
<thead><tr><th>イベント</th><th><code>detail</code> の型</th><th>いつ</th></tr></thead>
<tbody>
<tr><td><code>vmrm-file-drop</code></td><td><code>FileDropDetail</code></td><td>PC のファイルを窓に落としたとき。<code>data-file-drop</code> を付けた要素は、ドラッグ中に印が付く</td></tr>
<tr><td><code>vmrm-tree-drop</code></td><td><code>TreeDropDetail</code></td><td>左の木の行（doc のあるもの）をタブの中身に落としたとき</td></tr>
</tbody>
</table></div>
${apiTable(apiGroup("FileDropDetail"), apiGroup("TreeDropDetail"))}
</section>

<section id="api-obj">
<h2>${ICONS.obj}api の中身</h2>
<p><code>registerEvents</code> の 2 つ目の引数です。取っておけば、あとからいつでも使えます。<code>Promise</code> を返すものは <code>await</code> してください。</p>
${apiTable(apiGroup("PluginApi"))}
<h4>訳と保存</h4>
${apiTable(apiGroup("PluginI18n", "<code>api.i18n</code>"), unionRow("TranslateVars"), apiGroup("PluginStorage", "<code>api.storage</code>"), apiGroup("PluginExports", "<code>api.exports</code>"))}
<h4>アイコンとキー</h4>
${apiTable(apiGroup("PluginIcons", "<code>api.icons</code>"), apiGroup("IconOverride"), apiGroup("PluginKeys", "<code>api.keys</code>"), apiGroup("KeyAction"), unionRow("KeyMode"))}
<h4>ファイル</h4>
<p><code>folder</code> を受け取るものは、ユーザーが選んだフォルダ（<code>pickFolder</code>）か、その中、または VMRM が渡したフォルダ（<code>workFolder</code> やリンクした Mod のフォルダなど）だけに使えます。<code>path</code> はそのフォルダからの相対パスです。</p>
${apiTable(apiGroup("PluginFiles", "<code>api.files</code>"), apiGroup("FileFilter"), apiGroup("TreeFile"))}
<h4>Minecraft と Modrinth</h4>
${apiTable(apiGroup("PluginMinecraft", "<code>api.minecraft</code>"), apiGroup("MinecraftJar"), apiGroup("PluginModrinth", "<code>api.modrinth</code>"), apiGroup("ModrinthFile"), apiGroup("ModJar"))}
<h4>Gradle とビルド</h4>
${apiTable(apiGroup("PluginGradle", "<code>api.gradle</code>"), apiGroup("GradleRun"), unionRow("GradleEvent"), apiGroup("JavaHome"), apiGroup("PluginBuild", "<code>api.build</code>"))}
</section>

<section id="api-type">
<h2>${ICONS.type}プロジェクトの種類</h2>
<p><code>addProjectTypes</code> で登録します。VMRM がプロジェクトのデータ（<code>D</code>）を JSON にして保存し、窓・左の木・タブ・メニューを用意するので、プラグインはデータの形と、タブの中身の React の部品を書けば動きます。型の <code>D</code> は自分のデータの型で、<code>ProjectType&lt;D&gt;</code> にしておくと全部の関数の <code>data</code> に型が付きます。</p>
${apiTable(apiGroup("ProjectType", "<code>addProjectTypes</code> で登録するもの"))}
<h4>New Project で聞く項目</h4>
${apiTable(apiGroup("ProjectOption"), unionRow("OptionValue"), apiGroup("ProjectFill", "<code>fill</code> の返り値"))}
<h4>タブの中身とパネル</h4>
<p><code>Document</code>・パネル・ペイン・コマンドは、どれも <code>WorkspaceContext</code> を受け取ります。<code>data</code> を直接書き換えず、<code>setData</code> に新しいデータを渡してください。</p>
${apiTable(apiGroup("WorkspaceContext"), apiGroup("DocumentProps", "<code>Document</code> が受け取るもの。<code>WorkspaceContext</code> に足したもの"), apiGroup("Shared"), apiGroup("ProjectServices"))}
${apiTable(apiGroup("Panel"), apiGroup("PanelProps", "<code>WorkspaceContext</code> に足したもの"), unionRow("Dock"), apiGroup("SidePane"), apiGroup("SettingsSection"), apiGroup("Command"))}
<h4>左の木</h4>
${apiTable(apiGroup("TreeNode"), apiGroup("DocumentInfo", "<code>describe</code> の返り値"), unionRow("TreeMenuItem"), unionRow("TreeKey"), apiGroup("TreeActions"))}
<h4>AI の道具</h4>
<p>VMRM の MCP を使っている AI に、プロジェクトを触る道具を渡します。<code>ProjectType.aiTools</code> はその種類のプロジェクトだけ、<code>addAiTools</code> はどのプロジェクトでも（<code>projectTypes</code> で絞れる）使えます。</p>
${apiTable(apiGroup("AiTool"), apiGroup("PluginAiTool", "<code>addAiTools</code> で登録するもの。<code>AiTool</code> に足したもの"), unionRow("AiContent"))}
</section>

<section id="api-other">
<h2>${ICONS.other}テーマ・New・Assets</h2>
<h4>テーマ</h4>
<p><code>addThemes</code> で登録します。<code>properties</code> に書かなかったキーは、VMRM の初めの色になります。色は CSS の色の書き方なら何でもよく、そのまま CSS 変数（<code>--primaryBackground</code> など）に入ります。</p>
${apiTable(apiGroup("Theme"))}
<div class="scroll"><table>
<thead><tr><th>色のキー</th><th>使う所</th></tr></thead>
<tbody>${Object.entries(THEME_KEYS_DOC).map(([k, d]) => `<tr><td><code>${k}</code></td><td>${d}</td></tr>`).join("")}</tbody>
</table></div>
<p>塗りのキーには、CSS の <code>background</code> の書き方で、グラデーションや画像を重ねて書けます。書かなければ、表の「書かないとき」の色で塗られます。ユーザーが Theme の画面で作る塗りも、これと同じ CSS 変数になります。</p>
<div class="scroll"><table>
<thead><tr><th>塗りのキー</th><th>塗る所</th><th>書かないとき</th></tr></thead>
<tbody>${Object.entries(PAINT_KEYS_DOC).map(([k, [d, base]]) => `<tr><td><code>${k}</code></td><td>${d}</td><td>${!(base in THEME_KEYS_DOC) ? base : k === "paint-window" ? `<code>${base}</code> の色` : `<code>${base}</code> の色。ほかの所が塗られていると <code>glass</code> の不透明度で透ける`}</td></tr>`).join("")}</tbody>
</table></div>
<p>窓全体（<code>paint-window</code>）は窓の大きさに合わせて描かれるので、<code>fixed</code> を付けると、サイドメニューやパネルの塗りと継ぎ目がずれません。</p>
<p>塗りがあると、パネルの見出しや選んだ行の色は <code>glass</code> の不透明度で透けて、後ろの塗りが見えます。縦に長い列のような大きい面は、もっと透ける <code>veil</code>（<code>glass</code> を 2 乗した値。60% なら 36%）を使います。プラグインの画面で帯や選んだ行に色を付けるときは、下の CSS 変数を使うと同じように透けます。メニューや入力欄のように、上に浮くものや文字を読ませるものは、元の色のキーのままにしてください。</p>
<div class="scroll"><table>
<thead><tr><th>CSS 変数</th><th>元の色</th></tr></thead>
<tbody>${Object.entries(GLASS_DOC).map(([k, base]) => `<tr><td><code>var(--${k})</code></td><td><code>${base}</code> を <code>${k.split("-")[0]}</code> の不透明度にしたもの。塗りが無いテーマでは <code>${base}</code> と同じ</td></tr>`).join("")}</tbody>
</table></div>
<h4>パネルの効果</h4>
<p><code>addPanelEffects</code> で登録します。テーマの編集画面の Each Panel で、パネルごとに選べるようになります。SVG のフィルタを使うときは、<code>document.body</code> に <code>&lt;svg&gt;&lt;filter id="…"&gt;</code> を 1 回だけ足して、<code>backdrop</code> で <code>url(#…)</code> を指してください。窓ごとにプラグインが読み込まれるので、別窓のパネルでも同じように足されます。テーマに残った効果のプラグインが無いときは、効果なしで描きます。</p>
<p>CSS だけでは足りないとき（ライブラリを使う、部品の大きさに合わせて地図を作るなど）は <code>mount</code> を使います。部品ごとに空の層が 1 枚渡されるので、そこに要素を足して <code>backdrop-filter</code> を付けます。テーマで Motion が入っていて、部品が浮いている（<code>float</code>）ときは、<code>surface</code> の <code>scale</code> と <code>translate</code> で動きを付けられます。戻す関数では、足したものとスタイルを全部元に戻してください。</p>
${apiTable(apiGroup("PanelEffect"), apiGroup("PanelEffectInfo", "<code>mount</code> の 2 つめの引数"))}
<p>パネルのほかの部品（ツールバーや、右クリックで出るメニューなど）も、<code>ProjectType</code> の <code>surfaces</code> に書くと Each Panel に行が増えます。部品の側では <code>api.theme.useLook(id)</code> を呼び、返ってきた <code>className</code> と <code>style</code> を付けて、<code>layers</code> を最初の子に置きます。そのときは部品の背景色を外し、<code>position</code> が static なら relative にしてください。All Panels はこれらの部品にもかかります（その部品の見た目を変えていないとき）。メニュー（<code>"menu"</code>）とタブの下の帯（<code>"bar"</code>）は VMRM 側の部品で、プラグインのメニューも <code>useLook("menu", { float: true })</code> で同じ見た目にできます。帯だけは All Panels がかかりません。</p>
${apiTable(apiGroup("LookSurface"), apiGroup("PluginTheme", "<code>api.theme</code>"), apiGroup("SurfaceLookOptions"), apiGroup("SurfaceLook", "<code>useLook</code> の返り値"))}
<h4>New のページの項目</h4>
<p><code>addNewItems</code> で登録します。プロジェクトの New（テクスチャやモデルを足すページ）に項目が増え、選ぶと <code>Form</code> が出ます。</p>
${apiTable(apiGroup("NewItem"), apiGroup("NewItemProps", "<code>Form</code> が受け取るもの"), apiGroup("NewTextureSpec"), apiGroup("NewModelSpec"))}
<h4>Assets のページ</h4>
<p><code>addAssets</code> で登録します。最初の窓の Assets のページに、見出しと一覧が増えます。</p>
${apiTable(apiGroup("AssetSource"), apiGroup("AssetItem"), apiGroup("AssetView", "<code>view</code> の返り値"))}
</section>

<section id="api-example">
<h2>${ICONS.note}例: メモ</h2>
<p class="lead">メモを書くプロジェクトの種類と、テーマを 1 つ足すプラグインです。プロジェクトを開くたびに、開いた回数を知らせます。</p>
<p>このコードを src/index.tsx に置き、上の manifest.json と locales/ja.json、それに Plugins ページの説明の README.md（manifest の <code>page</code>。中身は自由）を並べて <code>vmrm-plugin pack</code> すれば入ります。README.md が無いと build が <code>page not found: README.md</code> で止まります。このページを作るときに、偽の <code>bus</code> と <code>api</code> でこのコードを動かして、下の結果を作っています。</p>
<div class="codeLabel">src/index.tsx</div>
${code("ts", "api", apiSource)}
${walkTable(API_WALK, "ts")}
<h4>動かした結果</h4>
<div class="scroll"><table>
<thead><tr><th>したこと</th><th>結果</th></tr></thead>
<tbody>
<tr><td><code>registerEvents</code></td><td>受けたイベント: ${apiEvents.map(e => `<code>${e}</code>`).join(" ")}。要る権限: ${[...apiNeeds].map(p => `<code>${p}</code>`).join(" ")}（manifest.json と同じ）</td></tr>
<tr><td><code>addProjectTypes</code> <code>addThemes</code></td><td>プロジェクトの種類 <code>${esc(notesKey)}</code> と、テーマ <code>${esc(API_MANIFEST.id + ":" + duskTheme.id)}</code>（${esc(duskTheme.name)}）が登録される</td></tr>
<tr><td><code>create</code> → <code>explorer</code></td><td>左の木: ${apiTree.map(n => `「${esc(n.name)}」`).join("")}（doc <code>${esc(shortJson(apiTree[0].doc))}</code>）</td></tr>
<tr><td><code>describe</code></td><td><code>${esc(shortJson(apiTree[0].doc))}</code> → <code>${esc(shortJson({ title: apiFirst.title }))}</code>（と icon）、無い doc → <code>null</code></td></tr>
<tr><td><code>initialDocs</code></td><td><code>${esc(shortJson(apiInitial))}</code></td></tr>
<tr><td>Add Note を押す</td><td>メモが ${notesData.notes.length} 枚になり、タブ「${esc(apiAdded.title)}」が開く</td></tr>
${apiRuns.map((p, k) => `<tr><td><code>projectOpened</code>（${esc(p.name)}、<code>${esc(p.type)}</code>）</td><td>${apiRunNotes[k].length ? apiRunNotes[k].map(n => `知らせ「${esc(n)}」`).join("") : "何もしない"}</td></tr>`).join("")}
</tbody>
</table></div>
</section>

</main>
</div>
<footer>Icons: Font Awesome Free ${FA_VERSION} by Fonticons, Inc. — CC BY 4.0（https://fontawesome.com/license/free）</footer>
<script>
const links = [...document.querySelectorAll("nav a")];
const pick = () => {
    let cur = links[0];
    for (const a of links) { const s = document.getElementById(a.dataset.nav); if (s && s.getBoundingClientRect().top < 120) cur = a; }
    links.forEach(a => a.classList.toggle("chosen", a === cur));
};
addEventListener("scroll", pick, { passive: true });
pick();
</script>
</body>
</html>
`;

writeFileSync(OUT, html);

const back = readFileSync(OUT, "utf8");
const unesc = s => s.replace(/&quot;/g, "\"").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const blocks = [...back.matchAll(/<pre class="code" data-lang="(\w+)" data-kind="(\w+)">([\s\S]*?)<\/pre>/g)].map(m => ({ lang: m[1], kind: m[2], text: unesc(m[3]) }));
let rechecked = 0;
for (const b of blocks) {
    if (b.kind === "brush") { must(vm.scriptError(b.text, b.lang) === null, "recheck brush: " + b.text.slice(0, 40)); rechecked++; }
    else if (b.kind === "shape") { must(vm.shapeError(b.text, "js") === null && vm.scriptShapeCells({ id: "c", name: "c", script: b.text }, [2, 2], [20, 20], true).length > 0, "recheck shape: " + b.text.slice(0, 40)); rechecked++; }
    else if (b.kind === "file") { vm.parseBrushes(b.text); rechecked++; }
    else if (b.kind === "plugin") { must(b.text === pluginSrc.replace(/\n$/, ""), "plugin source drift"); rechecked++; }
    else if (b.kind === "api") { must(b.text === apiSource.replace(/\n$/, ""), "api source drift"); rechecked++; }
    else if (b.kind === "manifest") { must(validateManifest(JSON.parse(b.text)).length === 0, "recheck manifest"); rechecked++; }
    else if (b.kind === "locale") { must(validateLocale(JSON.parse(b.text)) === null, "recheck locale"); rechecked++; }
}
for (const name of [...Object.keys(TYPES), ...Object.keys(UNIONS)]) must(apiUsed.has(name), "api type not shown: " + name);
const dl = back.match(/href="data:application\/json;base64,([^"]+)"/);
must(dl && vm.parseBrushes(Buffer.from(dl[1], "base64").toString("utf8")).brushes.length === brushFiles.length, "download pack");

if (failures.length) {
    console.error("FAILED\n" + failures.join("\n"));
    process.exit(1);
}
console.log(`ok: ${OUT}`);
console.log(`code blocks rechecked: ${rechecked}/${blocks.length}, brushes in pack: ${brushFiles.length}, size: ${(back.length / 1024).toFixed(0)} KB`);
