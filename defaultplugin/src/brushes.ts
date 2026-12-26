import { useCallback, useEffect } from "react";
import type { BrushBundle, BrushDef, BrushFile, BrushMask, BrushStampInput, PixelTool, Shared } from "vmrm-sdk";
import { check, compile, compileStamp, parse, uses } from "./molang";
import { jsError, jsStamp, jsTri, type ScriptLang, type Tri } from "./jsBrush";
import { BUILTIN_SHAPES, type ShapeDef } from "./jsShape";
import { erase, over, shade } from "./layers";
import { svgs } from "./icons";
import { emit } from "./light";
import { api, loadStored, saveStored } from "./runtime";
import { K } from "./texture";
import ditherFile from "./brushes/dither.vmbrush";
import grassFile from "./brushes/grass.vmbrush";
import defaultPack from "./brushes/default.vmbrushpack";
import { L } from "./i18n";

export type BrushInfo = BrushDef & { key: string, user?: boolean, script?: string, lang?: ScriptLang, template?: BrushFile["template"] };
export type BrushAttrs = { spacing?: number, angle?: number, angleJitter?: number, angleStep?: number, sizeJitter?: number, scatter?: number };
export type BrushSetting = { size: number, opacity: number, overlap: boolean } & BrushAttrs;
export const ATTR_KEYS = ["spacing", "angle", "angleJitter", "angleStep", "sizeJitter", "scatter"] as const;
export const SCRIPT_VARS = ["x", "y", "px", "py", "size", "r", "d", "rand"];
const scripts = new Map<string, ((input: BrushStampInput) => [number, number, number][]) | null>();
type FastStamp = (size: number, x: number, y: number, random: () => number, advance: boolean) => Tri;
const fastStamps = new WeakMap<Function, FastStamp>();
const EMPTY: Tri = { n: 0, d: new Float64Array(0) };
let molangBuf = new Float64Array(0);

export function attrsOf(s: BrushAttrs): BrushAttrs {
    const out: BrushAttrs = {};
    for (const k of ATTR_KEYS) if (s[k]) out[k] = s[k];
    return out;
}
export type RadialPageDef = { id: string, name: string, items: string[] };
export type PaletteGroup = { id: string, name: string, colors: string[] };
export type UserBrush = BrushFile & { id: string, pack?: string };

export const FILL = "fill";
export const PICKER = "picker";
export const SEL_RECT = "select-rect";
export const SEL_ELLIPSE = "select-ellipse";
export const SEL_LASSO = "select-lasso";
export const SEL_WAND = "select-wand";
export const MOVE = "move";
export const SELECT_TOOLS = [SEL_RECT, SEL_ELLIPSE, SEL_LASSO, SEL_WAND, MOVE];
export const LINE = "shape-line";
export const RECT = "shape-rect";
export const ELLIPSE = "shape-ellipse";
export const CUSTOM_SHAPE = "shape-custom";
export const GRADIENT = "gradient";
export const SHAPE_TOOLS = [LINE, RECT, ELLIPSE, CUSTOM_SHAPE];
export const SHAPE_KIND: Record<string, "line" | "rect" | "ellipse" | "custom"> = { [LINE]: "line", [RECT]: "rect", [ELLIPSE]: "ellipse", [CUSTOM_SHAPE]: "custom" };
const BUILTIN_TOOLS: Record<string, { name: string, icon: string }> = {
    [FILL]: { name: "Fill", icon: svgs.fill },
    [GRADIENT]: { name: "Gradient", icon: svgs.rainbow },
    [PICKER]: { name: "Picker", icon: svgs.picker },
    [LINE]: { name: "Line", icon: svgs.line },
    [RECT]: { name: "Rectangle", icon: svgs.rect },
    [ELLIPSE]: { name: "Ellipse", icon: svgs.ellipse },
    [CUSTOM_SHAPE]: { name: "Script Shape", icon: svgs.burst },
    [SEL_RECT]: { name: "Rectangle Select", icon: svgs.selRect },
    [SEL_ELLIPSE]: { name: "Ellipse Select", icon: svgs.selEllipse },
    [SEL_LASSO]: { name: "Lasso Select", icon: svgs.lasso },
    [SEL_WAND]: { name: "Magic Wand", icon: svgs.wand },
    [MOVE]: { name: "Move", icon: svgs.move }
};
export const PEN = "vmrm.default:pen";
export const ERASER = "vmrm.default:eraser";
export const LIGHTEN = "vmrm.default:lighten";
export const DARKEN = "vmrm.default:darken";
export const SQUARE = "vmrm.default:square";
export const EMISSION = "vmrm.default:emission";
export const SMUDGE = "vmrm.default:smudge";

export const pixelTools: PixelTool[] = [
    { id: "pen", name: "Pen", icon: svgs.pen, pixel: (v, i) => over(v, i.color, i.strength) },
    { id: "eraser", name: "Eraser", icon: svgs.eraser, pixel: (v, i) => erase(v, i.strength) },
    { id: "lighten", name: "Lighten", icon: svgs.sun, pixel: (v, i) => shade(v, i.strength * .5) },
    { id: "darken", name: "Darken", icon: svgs.moon, pixel: (v, i) => shade(v, -i.strength * .5) },
    { id: "smudge", name: "Smudge", icon: svgs.smudge, pixel: v => v },
    { id: "emission", name: "Emission", icon: svgs.lightbulb, pixel: (v, i) => emit(v, i.color, i.strength) }
];

function airbrush({ size, random }: { size: number, random: () => number }): [number, number, number][] {
    return footprint(Math.max(2, size), "circle").filter(() => random() < .3).map(([x, y]) => [x, y, 1]);
}

export const DEFAULT_GROUP = "Default";

export const builtinBrushes: BrushDef[] = [
    { id: "square", name: "Square", shape: "square", size: 1, opacity: 100, overlap: false },
    { id: "circle", name: "Circle", shape: "circle", size: 3, opacity: 100, overlap: false },
    { id: "airbrush", name: "Airbrush", stamp: airbrush, size: 5, opacity: 30, overlap: true },
    { id: "dither", ...fromFile(ditherFile) },
    { id: "grass", ...fromFile(grassFile) },
    ...defaultPack.brushes.map(f => ({ id: f.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"), ...fromFile(f), group: DEFAULT_GROUP }))
];

export const DEFAULT_RADIAL: RadialPageDef[] = [
    { id: "tools", name: "Tools", items: ["tool:" + PEN, "tool:" + ERASER, "tool:" + FILL, "tool:" + PICKER, "tool:" + LIGHTEN, "tool:" + DARKEN, "tool:" + SMUDGE, "tool:" + EMISSION] },
    { id: "shapes", name: "Shapes", items: ["tool:" + LINE, "tool:" + RECT, "tool:" + ELLIPSE, "tool:" + CUSTOM_SHAPE] },
    { id: "select", name: "Select", items: ["tool:" + SEL_RECT, "tool:" + SEL_ELLIPSE, "tool:" + SEL_LASSO, "tool:" + SEL_WAND, "tool:" + MOVE] },
    { id: "brushes", name: "Brushes", items: ["brush:" + SQUARE, "brush:vmrm.default:circle", "brush:vmrm.default:airbrush", "brush:vmrm.default:dither", "brush:vmrm.default:grass"] }
];

export const DEFAULT_PALETTE = [
    "#000000", "#3f3f3f", "#7f7f7f", "#bfbfbf", "#ffffff", "#6b4421", "#8b5a2b", "#b98654",
    "#5d9c3a", "#79c05a", "#2e6b2e", "#3b8fd9", "#1f4f8f", "#6fd3e8", "#d93b3b", "#8f1f1f",
    "#e0a030", "#f4d03f", "#c86ad9", "#7a3fa0", "#e88aa8", "#4a3020", "#9c9c9c", "#d9c39a"
].map(c => c + "ff");

export const DEFAULT_PALETTES: PaletteGroup[] = [
    { id: "basic", name: "Basic", colors: DEFAULT_PALETTE },
    { id: "grass", name: "Grass", colors: ["#2e6b2eff", "#3f7f30ff", "#5d9c3aff", "#79c05aff", "#9bd66fff", "#6b4421ff", "#8b5a2bff", "#b98654ff"] }
];

function validMask(m: unknown): m is BrushMask {
    const x = m as BrushMask;
    return !!x && Number.isInteger(x.w) && Number.isInteger(x.h) && x.w >= 1 && x.h >= 1 && x.w <= 64 && x.h <= 64
        && Array.isArray(x.data) && x.data.length === x.w * x.h && x.data.every(v => typeof v === "number" && v >= 0 && v <= 255);
}


export const SCRIPT_LANGS: ScriptLang[] = ["molang", "js", "ts"];

export function scriptError(src: string, lang: ScriptLang = "molang") {
    if (!src.trim()) return L("Empty");
    if (lang !== "molang") return src.length > 20000 ? L("Too long") : jsError(src, lang);
    if (src.length > 2000) return L("Too long");
    return check(src, SCRIPT_VARS);
}


function molangFast(src: string): FastStamp | null {
    const node = parse(src);
    const gen = compileStamp(node, SCRIPT_VARS);
    if (!gen) return null;
    const run = (size: number, x: number, y: number, random: () => number, out: Float64Array) => gen(size, x, y, random, out);
    if (uses(node, ["px", "py", "rand"], ["random", "random_integer"])) {
        return (size, x, y, random) => {
            if (molangBuf.length < size * size * 3) molangBuf = new Float64Array(size * size * 3);
            return { n: run(size, x, y, random, molangBuf), d: molangBuf };
        };
    }
    const tips = new Map<number, Tri>();
    const still = () => 0;
    return (size, _x, _y, random, advance) => {
        let t = tips.get(size);
        if (!t) {
            const d = new Float64Array(size * size * 3);
            const n = run(size, 0, 0, still, d);
            t = { n, d: d.slice(0, n * 3) };
            if (tips.size >= 64) tips.delete(tips.keys().next().value!);
            tips.set(size, t);
        }
        if (advance) for (let i = size * size; i > 0; i--) random();
        return t;
    };
}

export function scriptStamp(src: string, lang: ScriptLang = "molang") {
    if (lang !== "molang") {
        const hit = scripts.get(lang + "\u0000" + src);
        if (hit !== undefined) return hit;
        const out = jsStamp(src, lang);
        fastStamps.set(out, (size, x, y, random) => jsTri(src, lang, size, x, y, random));
        remember(lang + "\u0000" + src, out);
        return out;
    }
    const hit = scripts.get(src);
    if (hit !== undefined) return hit;
    let out: ((input: BrushStampInput) => [number, number, number][]) | null = null;
    if (!scriptError(src)) {
        const f = compile(parse(src));
        out = ({ size, x, y, random }) => {
            const r = (size - 1) / 2, off = Math.floor(r);
            const cells: [number, number, number][] = [];
            for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
                const dx = i - off, dy = j - off;
                const v = f({ x: dx, y: dy, px: x + dx, py: y + dy, size, r, d: Math.hypot(i - r, j - r), rand: random() });
                if (v > 0 && isFinite(v)) cells.push([dx, dy, Math.min(1, v)]);
            }
            return cells;
        };
        const fast = molangFast(src);
        if (fast) {
            const fn = fast;
            out = ({ size, x, y, random }) => {
                const t = fn(size, x, y, random, true);
                const cells: [number, number, number][] = new Array(t.n);
                for (let i = 0; i < t.n; i++) cells[i] = [t.d[i * 3], t.d[i * 3 + 1], t.d[i * 3 + 2]];
                return cells;
            };
            fastStamps.set(out, fast);
        }
    }
    remember(src, out);
    return out;
}

function remember(key: string, f: ((input: BrushStampInput) => [number, number, number][]) | null) {
    if (scripts.size >= 512) scripts.delete(scripts.keys().next().value!);
    scripts.set(key, f);
}

export function fromFile(f: BrushFile): Omit<BrushDef, "id"> & { script?: string } {
    const stamp = f.script ? scriptStamp(f.script, f.lang ?? "molang") ?? (() => []) : undefined;
    return { name: f.name, shape: f.shape, pattern: f.pattern, size: f.size, opacity: f.opacity, spacing: f.spacing, overlap: f.overlap, ...attrsOf(f), ...(f.script ? { script: f.script, stamp, ...(f.lang && f.lang !== "molang" ? { lang: f.lang } : {}), ...(f.template ? { template: f.template } : {}) } : {}) };
}

export function parseBrushObject(j: any): BrushFile {
    if (j?.format !== "vmrm-brush" || j.version !== 1) throw new Error(L("Not a VMRM brush file."));
    if (typeof j.name !== "string" || !j.name.trim()) throw new Error(L("Brush name is missing."));
    if (j.shape !== "square" && j.shape !== "circle" && !validMask(j.shape)) throw new Error(L("Brush shape is invalid."));
    if (j.pattern !== undefined && !validMask(j.pattern)) throw new Error(L("Brush pattern is invalid."));
    if (j.lang !== undefined && !SCRIPT_LANGS.includes(j.lang)) throw new Error(L("Brush script language is invalid."));
    if (j.script !== undefined && (typeof j.script !== "string" || scriptError(j.script, j.lang ?? "molang"))) throw new Error(L("Brush script is invalid."));
    const num = (v: unknown, min: number, max: number) => typeof v === "number" ? Math.max(min, Math.min(max, Math.round(v))) : undefined;
    const f: BrushFile = {
        format: "vmrm-brush", version: 1, name: j.name.trim().slice(0, 64), shape: j.shape, pattern: j.pattern,
        size: num(j.size, 1, 64), opacity: num(j.opacity, 1, 100), spacing: num(j.spacing, 1, 300), overlap: typeof j.overlap === "boolean" ? j.overlap : undefined,
        ...attrsOf({ angle: num(j.angle, 0, 359), angleJitter: num(j.angleJitter, 0, 180), angleStep: num(j.angleStep, 0, 180), sizeJitter: num(j.sizeJitter, 0, 100), scatter: num(j.scatter, 0, 300) })
    };
    if (j.script) f.script = j.script;
    if (j.script && j.lang && j.lang !== "molang") f.lang = j.lang;
    if (typeof j.group === "string" && j.group.trim()) f.group = j.group.trim().slice(0, 64);
    const tp = j.template;
    if (f.script && tp && typeof tp.id === "string" && tp.params && typeof tp.params === "object") {
        const params = Object.fromEntries(Object.entries(tp.params).filter(([k, v]) => /^[a-z]{1,8}$/.test(k) && typeof v === "number" && Number.isFinite(v)).slice(0, 16)) as Record<string, number>;
        f.template = { id: tp.id.slice(0, 32), params };
    }
    return f;
}

export function parseBrushFile(text: string): BrushFile {
    return parseBrushObject(JSON.parse(text));
}

export function parseBrushes(text: string): { name: string, brushes: BrushFile[] } {
    const j = JSON.parse(text);
    if (j?.format === "vmrm-brushpack") {
        if (j.version !== 1 || !Array.isArray(j.brushes)) throw new Error(L("Not a VMRM brush bundle."));
        return { name: typeof j.name === "string" ? j.name : "", brushes: j.brushes.slice(0, 1000).map(parseBrushObject) };
    }
    const b = parseBrushObject(j);
    return { name: b.name, brushes: [b] };
}

export function bundleJson(name: string, author: string, brushes: BrushFile[]) {
    const b: BrushBundle = { format: "vmrm-brushpack", version: 1, name, ...(author ? { author } : {}), brushes };
    return JSON.stringify(b, null, 2).replace(/\[\s*([\d,\s]+?)\s*\]/g, (_, nums: string) => "[" + nums.split(/[\s,]+/).filter(Boolean).join(", ") + "]") + "\n";
}

export async function readUserBrushes() {
    return (await api().storage.get<UserBrush[]>("userBrushes")) ?? [];
}

export type BrushGroup = { id: string, name: string, collapsed?: boolean };
export type BrushGroups = { groups: BrushGroup[], of: Record<string, string>, order?: string[] };
export const GROUPS_KEY = "img.brushGroups";
export const NO_GROUPS: BrushGroups = { groups: [], of: {} };

async function groupInto(list: [string, string][], shared?: Shared) {
    if (!list.length) return;
    const cur = shared?.get<BrushGroups | null>(GROUPS_KEY) ?? await loadStored<BrushGroups>("brushGroups", NO_GROUPS);
    const groups = [...cur.groups], of = { ...cur.of };
    for (const [key, name] of list) {
        let g = groups.find(x => x.name === name);
        if (!g) {
            g = { id: crypto.randomUUID(), name: name.slice(0, 40) };
            groups.push(g);
        }
        if (!of[key] || !groups.some(x => x.id === of[key])) of[key] = g.id;
    }
    const next = { groups, of };
    shared?.set(GROUPS_KEY, next);
    saveStored("brushGroups", next);
    await api().storage.set("brushGroups", next);
}

export async function addUserBrushes(files: BrushFile[], shared?: Shared, pack?: string) {
    let user = shared?.get<UserBrush[] | null>(K.userBrushes) ?? await readUserBrushes();
    const key = (f: object) => JSON.stringify(Object.entries(f).filter(([k, v]) => k !== "id" && k !== "group" && k !== "pack" && v !== undefined).sort(([a], [b]) => a.localeCompare(b)));
    pack = pack?.trim().slice(0, 60) || undefined;
    const have = new Map(user.map(u => [key(u), u.id]));
    const fresh: UserBrush[] = [];
    const keys: string[] = [];
    const grouped: [string, string][] = [];
    for (const f of files) {
        const { group, ...plain } = f;
        const k = key(plain);
        let id = have.get(k);
        if (!id) {
            id = crypto.randomUUID();
            have.set(k, id);
            fresh.push({ ...plain, id, ...(pack ? { pack } : {}) });
        }
        keys.push("user:" + id);
        if (group) grouped.push(["user:" + id, group]);
    }
    const named = pack ? new Set(keys.map(k => k.slice(5))) : null;
    const relabel = !!named && user.some(u => !u.pack && named.has(u.id));
    if (relabel) user = user.map(u => !u.pack && named!.has(u.id) ? { ...u, pack } : u);
    if (fresh.length || relabel) {
        const next = [...user, ...fresh];
        shared?.set(K.userBrushes, next);
        saveStored("userBrushes", next);
        await api().storage.set("userBrushes", next);
    }
    await groupInto(grouped, shared);
    return { added: fresh.length, keys };
}

export function toBrushFile(b: BrushInfo): BrushFile | null {
    if ((b.stamp && !b.script) || !b.shape) return null;
    const f: BrushFile = { format: "vmrm-brush", version: 1, name: b.name, shape: b.shape };
    if (b.script) f.script = b.script;
    if (b.script && b.lang) f.lang = b.lang;
    if (b.pattern) f.pattern = b.pattern;
    if (b.size !== undefined) f.size = b.size;
    if (b.opacity !== undefined) f.opacity = b.opacity;
    if (b.spacing !== undefined) f.spacing = b.spacing;
    if (b.overlap !== undefined) f.overlap = b.overlap;
    if (b.template) f.template = b.template;
    return f;
}

export function brushJson(f: BrushFile) {
    return JSON.stringify(f, null, 2).replace(/\[\s*([\d,\s]+?)\s*\]/g, (_, nums: string) => "[" + nums.split(/[\s,]+/).filter(Boolean).join(", ") + "]") + "\n";
}

export function toolIcon(tool: string) {
    if (BUILTIN_TOOLS[tool]) return BUILTIN_TOOLS[tool].icon;
    return api().pixelTools().find(t => t.key === tool)?.icon ?? svgs.brush;
}

export function toolName(tool: string) {
    if (BUILTIN_TOOLS[tool]) return BUILTIN_TOOLS[tool].name;
    return api().pixelTools().find(t => t.key === tool)?.name ?? tool;
}

export function toolKeys() {
    return [...api().pixelTools().map(t => t.key), FILL, GRADIENT, PICKER, ...SHAPE_TOOLS, ...SELECT_TOOLS];
}

export function pixelTool(tool: string) {
    return api().pixelTools().find(t => t.key === tool) ?? api().pixelTools().find(t => t.key === PEN)!;
}

export function footprint(size: number, shape: "square" | "circle") {
    const out: [number, number][] = [];
    const off = Math.floor((size - 1) / 2);
    const c = (size - 1) / 2, r2 = (size / 2) ** 2 - .5;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        if (shape === "circle" && size > 2 && (x - c) ** 2 + (y - c) ** 2 > r2) continue;
        out.push([x - off, y - off]);
    }
    return out;
}

function scaled(mask: BrushMask, size: number): [number, number, number][] {
    const k = size / Math.max(mask.w, mask.h);
    const w = Math.max(1, Math.round(mask.w * k)), h = Math.max(1, Math.round(mask.h * k));
    const ox = Math.floor((w - 1) / 2), oy = Math.floor((h - 1) / 2);
    const out: [number, number, number][] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const v = mask.data[Math.min(mask.h - 1, Math.floor(y / k)) * mask.w + Math.min(mask.w - 1, Math.floor(x / k))];
        if (v > 0) out.push([x - ox, y - oy, v / 255]);
    }
    return out;
}

export function maskSize(b: BrushDef) {
    return b.shape && typeof b.shape === "object" ? Math.max(b.shape.w, b.shape.h) : 1;
}

let rotGrid = new Float64Array(0), rotHas = new Uint8Array(0), rotBuf = new Float64Array(0);

function rotateTri(t: Tri, deg: number): Tri {
    if (!t.n) return t;
    const d = t.d;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < t.n; i++) {
        const x = d[i * 3], y = d[i * 3 + 1];
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    const gw = x1 - x0 + 1, gh = y1 - y0 + 1;
    if (!(gw * gh <= 1 << 22)) return rotateTriSparse(t, deg);
    if (rotGrid.length < gw * gh) { rotGrid = new Float64Array(gw * gh); rotHas = new Uint8Array(gw * gh); }
    rotHas.fill(0, 0, gw * gh);
    for (let i = 0; i < t.n; i++) {
        const p = (d[i * 3 + 1] - y0) * gw + d[i * 3] - x0;
        rotGrid[p] = d[i * 3 + 2];
        rotHas[p] = 1;
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const r = deg * Math.PI / 180;
    const cos = Math.round(Math.cos(r) * 1e9) / 1e9, sin = Math.round(Math.sin(r) * 1e9) / 1e9;
    const half = Math.ceil(Math.hypot(gw, gh) / 2) + 1;
    const ty0 = Math.floor(cy - half), ty1 = Math.ceil(cy + half), tx0 = Math.floor(cx - half), tx1 = Math.ceil(cx + half);
    const max = (ty1 - ty0 + 1) * (tx1 - tx0 + 1) * 3;
    if (rotBuf.length < max) rotBuf = new Float64Array(max);
    const out = rotBuf;
    let n = 0;
    for (let ty = ty0; ty <= ty1; ty++) {
        for (let tx = tx0; tx <= tx1; tx++) {
            const ux = tx - cx, uy = ty - cy;
            const sx = Math.round(cx + ux * cos + uy * sin + 1e-6) - x0, sy = Math.round(cy - ux * sin + uy * cos + 1e-6) - y0;
            if (sx < 0 || sy < 0 || sx >= gw || sy >= gh) continue;
            const p = sy * gw + sx;
            if (!rotHas[p]) continue;
            out[n++] = tx; out[n++] = ty; out[n++] = rotGrid[p];
        }
    }
    return { n: n / 3, d: out };
}

function rotateTriSparse(t: Tri, deg: number): Tri {
    const cells = rotateCellsSparse(triCells(t, 0, 0), deg);
    return cellsTri(cells);
}

function rotateCellsSparse(cells: [number, number, number][], deg: number): [number, number, number][] {
    if (!cells.length) return cells;
    const map = new Map<string, number>();
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y, s] of cells) {
        map.set(x + "," + y, s);
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const r = deg * Math.PI / 180;
    const cos = Math.round(Math.cos(r) * 1e9) / 1e9, sin = Math.round(Math.sin(r) * 1e9) / 1e9;
    const half = Math.ceil(Math.hypot(x1 - x0 + 1, y1 - y0 + 1) / 2) + 1;
    const out: [number, number, number][] = [];
    for (let ty = Math.floor(cy - half); ty <= Math.ceil(cy + half); ty++) {
        for (let tx = Math.floor(cx - half); tx <= Math.ceil(cx + half); tx++) {
            const ux = tx - cx, uy = ty - cy;
            const sx = Math.round(cx + ux * cos + uy * sin + 1e-6), sy = Math.round(cy - ux * sin + uy * cos + 1e-6);
            const v = map.get(sx + "," + sy);
            if (v !== undefined) out.push([tx, ty, v]);
        }
    }
    return out;
}

function triCells(t: Tri, ox: number, oy: number): [number, number, number][] {
    const out: [number, number, number][] = new Array(t.n);
    for (let i = 0; i < t.n; i++) out[i] = [t.d[i * 3] + ox, t.d[i * 3 + 1] + oy, t.d[i * 3 + 2]];
    return out;
}

function cellsTri(cells: [number, number, number][]): Tri {
    const d = new Float64Array(cells.length * 3);
    for (let i = 0; i < cells.length; i++) { d[i * 3] = cells[i][0]; d[i * 3 + 1] = cells[i][1]; d[i * 3 + 2] = cells[i][2]; }
    return { n: cells.length, d };
}

export function rotateCells(cells: [number, number, number][], deg: number): [number, number, number][] {
    if (!cells.length) return cells;
    if (cells.some(c => !Number.isInteger(c[0]) || !Number.isInteger(c[1]))) return rotateCellsSparse(cells, deg);
    return triCells(rotateTri(cellsTri(cells), deg), 0, 0);
}

export type PlacedStamp = Tri & { ox: number, oy: number };

export function stampTri(b: BrushDef, size: number, x: number, y: number, random: () => number, attrs?: BrushAttrs, advance = true): PlacedStamp {
    if (attrs?.sizeJitter) size = Math.max(1, Math.min(64, Math.round(size * (1 + (random() * 2 - 1) * attrs.sizeJitter / 100))));
    let t = baseTri(b, size, x, y, random, advance);
    let turn = (attrs?.angle ?? 0) + (attrs?.angleJitter ? (random() * 2 - 1) * attrs.angleJitter : 0);
    if (attrs?.angleStep) turn = Math.round(turn / attrs.angleStep) * attrs.angleStep;
    if (((turn % 360) + 360) % 360 > 1e-6) t = rotateTri(t, turn);
    let ox = 0, oy = 0;
    if (attrs?.scatter) {
        const reach = attrs.scatter / 100 * size;
        const sx = Math.round((random() * 2 - 1) * reach), sy = Math.round((random() * 2 - 1) * reach);
        if (sx || sy) { ox = sx; oy = sy; }
    }
    return { n: t.n, d: t.d, ox, oy };
}

export function stampCells(b: BrushDef, size: number, x: number, y: number, random: () => number, attrs?: BrushAttrs): [number, number, number][] {
    const t = stampTri(b, size, x, y, random, attrs);
    const out: [number, number, number][] = new Array(t.n);
    for (let i = 0; i < t.n; i++) {
        const dx = t.d[i * 3] + t.ox, dy = t.d[i * 3 + 1] + t.oy;
        out[i] = [dx, dy, Math.max(0, Math.min(1, t.d[i * 3 + 2] * patternAt(b, x + dx, y + dy)))];
    }
    return out;
}

const plainTips = new Map<string, Tri>();
const maskTips = new WeakMap<BrushMask, Map<number, Tri>>();

function baseTri(b: BrushDef, size: number, x: number, y: number, random: () => number, advance: boolean): Tri {
    if (b.stamp) {
        const fast = fastStamps.get(b.stamp);
        if (fast) return fast(size, x, y, random, advance);
        try {
            const cells = b.stamp({ size, x, y, random });
            const keep = cells.filter(c => Array.isArray(c) && c.length >= 2);
            const d = new Float64Array(keep.length * 3);
            for (let i = 0; i < keep.length; i++) {
                const [dx, dy, s] = keep[i];
                d[i * 3] = Math.round(dx); d[i * 3 + 1] = Math.round(dy); d[i * 3 + 2] = s ?? 1;
            }
            return { n: keep.length, d };
        } catch {
            return EMPTY;
        }
    }
    if (b.shape && typeof b.shape === "object") {
        let m = maskTips.get(b.shape);
        if (!m) { m = new Map(); maskTips.set(b.shape, m); }
        let t = m.get(size);
        if (!t) { t = cellsTri(scaled(b.shape, size)); m.set(size, t); }
        return t;
    }
    const shape = b.shape === "circle" ? "circle" : "square";
    const key = shape + size;
    let t = plainTips.get(key);
    if (!t) {
        t = cellsTri(footprint(size, shape).map(([dx, dy]) => [dx, dy, 1]));
        if (plainTips.size >= 256) plainTips.delete(plainTips.keys().next().value!);
        plainTips.set(key, t);
    }
    return t;
}

export function spacingStep(spacing: number | undefined, size: number) {
    return spacing ? Math.max(1, Math.round(size * spacing / 100)) : 1;
}

export function patternAt(b: BrushDef, x: number, y: number) {
    const p = b.pattern;
    if (!p) return 1;
    const px = ((x % p.w) + p.w) % p.w, py = ((y % p.h) + p.h) % p.h;
    return p.data[py * p.w + px] / 255;
}

export function outlineCells(b: BrushDef, size: number): [number, number][] {
    if (b.stamp) return footprint(Math.max(2, size), "circle");
    if (b.shape && typeof b.shape === "object") return scaled(b.shape, size).map(([x, y]) => [x, y]);
    return footprint(size, b.shape === "circle" ? "circle" : "square");
}

export function useStored<T>(shared: Shared, sharedKey: string, storageKey: string, fallback: T, migrate?: () => Promise<T | undefined>): [T, (next: T) => void, boolean] {
    const [value, setValue] = shared.use<T | null>(sharedKey, null);
    useEffect(() => {
        if (value !== null) return;
        loadStored(storageKey, fallback, migrate).then(v => {
            if (shared.get(sharedKey) == null) setValue(v);
        });
    }, []);
    const set = useCallback((next: T) => {
        setValue(next);
        saveStored(storageKey, next);
    }, []);
    return [value ?? fallback, set, value !== null];
}

export function allBrushes(user: UserBrush[]): BrushInfo[] {
    return [
        ...api().brushes(),
        ...user.map(u => ({ id: u.id, key: "user:" + u.id, user: true, ...fromFile(u) }))
    ];
}

export function settingFor(b: BrushDef, settings: Record<string, BrushSetting>, key: string): BrushSetting {
    const s = settings[key];
    return {
        size: s?.size ?? b.size ?? maskSize(b),
        opacity: s?.opacity ?? b.opacity ?? 100,
        overlap: s?.overlap ?? b.overlap ?? false,
        angle: s?.angle ?? b.angle ?? 0,
        angleJitter: s?.angleJitter ?? b.angleJitter ?? 0,
        angleStep: s?.angleStep ?? b.angleStep ?? 0,
        spacing: s?.spacing ?? b.spacing ?? 0,
        sizeJitter: s?.sizeJitter ?? b.sizeJitter ?? 0,
        scatter: s?.scatter ?? b.scatter ?? 0
    };
}

export function useBrushes(shared: Shared) {
    const [user, setUser, ready] = useStored<UserBrush[]>(shared, K.userBrushes, "userBrushes", []);
    const [settings, setSettings] = useStored<Record<string, BrushSetting>>(shared, K.brushSettings, "brushSettings", {});
    const [brushKey, setBrushKey] = shared.use<string>(K.brush, SQUARE);
    const [tool, setTool] = shared.use<string>(K.tool, PEN);
    const brushes = allBrushes(user);
    const brush = brushes.find(b => b.key === brushKey) ?? brushes[0];
    const setting = settingFor(brush, settings, brush.key);
    const updateSetting = (patch: Partial<BrushSetting>) => setSettings({ ...settings, [brush.key]: { ...setting, ...patch } });
    return { brushes, brush, setting, setBrushKey, updateSetting, tool, setTool, user, setUser, settings, setSettings, ready };
}

export function singleCell(b: BrushDef, size: number) {
    return !b.stamp && outlineCells(b, size).length === 1;
}

export function useShapes(shared: Shared) {
    const [user, setUser] = useStored<ShapeDef[]>(shared, K.shapes, "shapes", []);
    const [shapeId, setShapeId] = shared.use<string>(K.shapeId, BUILTIN_SHAPES[0].id);
    const shapes = [...BUILTIN_SHAPES, ...user];
    const shape = shapes.find(s => s.id === shapeId) ?? shapes[0];
    return { shapes, user, setUser, shape, setShapeId };
}

export function usePaintOptions(shared: Shared) {
    const [perfect, setPerfect] = useStored<boolean>(shared, K.perfect, "pixelPerfect", false);
    const [filled, setFilled] = useStored<boolean>(shared, K.shapeFill, "shapeFill", false);
    return { perfect, setPerfect, filled, setFilled };
}

export function useRadialPages(shared: Shared) {
    return useStored<RadialPageDef[]>(shared, K.radialPages, "radialPages", DEFAULT_RADIAL);
}

export function usePalettes(shared: Shared) {
    return useStored<PaletteGroup[]>(shared, K.palettes, "palettes", DEFAULT_PALETTES, async () => {
        const old = await api().storage.get<string[]>("palette");
        if (!old?.length) return undefined;
        return [{ id: "basic", name: "Basic", colors: old.map(c => c.length === 7 ? c + "ff" : c) }, ...DEFAULT_PALETTES.slice(1)];
    });
}

export function maskPreview(cells: [number, number][] | [number, number, number][], box?: { x: number, y: number, w: number, h: number }) {
    const shown = (cells as [number, number, number?][]).filter(c => (c[2] ?? 1) > 0);
    if (!shown.length) return "";
    const xs = shown.map(c => c[0]), ys = shown.map(c => c[1]);
    const x0 = box ? Math.min(box.x, ...xs) : Math.min(...xs), y0 = box ? Math.min(box.y, ...ys) : Math.min(...ys);
    const w = Math.max(box ? box.x + box.w : 0, ...xs.map(x => x + 1)) - x0, h = Math.max(box ? box.y + box.h : 0, ...ys.map(y => y + 1)) - y0;
    const n = Math.max(w, h);
    const ox = (n - w) / 2, oy = (n - h) / 2;
    const levels = new Map<number, string[]>();
    for (const c of shown) {
        const q = Math.max(1, Math.round((c[2] ?? 1) * 20));
        const list = levels.get(q) ?? [];
        list.push(`M${c[0] - x0 + ox} ${c[1] - y0 + oy}h1v1h-1z`);
        levels.set(q, list);
    }
    const paths = [...levels].map(([q, d]) => `<path d="${d.join("")}"${q < 20 ? ` fill-opacity="${(q / 20).toFixed(2)}"` : ""}/>`).join("");
    return `<svg viewBox="0 0 ${n} ${n}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges">${paths}</svg>`;
}

function previewSize(b: BrushInfo) {
    if (b.shape && typeof b.shape === "object") return maskSize(b);
    const p = b.pattern ? Math.max(b.pattern.w, b.pattern.h) * 2 : 0;
    const base = b.stamp ? Math.max(b.size ?? 0, 12) : b.shape === "circle" ? 7 : 5;
    return Math.max(3, Math.min(16, Math.max(base, p)));
}

const NO_PART = {};
const previews = new WeakMap<object, WeakMap<object, Map<string, string>>>();

export function brushPreview(b: BrushInfo) {
    const size = previewSize(b);
    const owner = (b.stamp ?? (b.shape && typeof b.shape === "object" ? b.shape : null) ?? NO_PART) as object;
    let byPattern = previews.get(owner);
    if (!byPattern) previews.set(owner, byPattern = new WeakMap());
    let bySize = byPattern.get(b.pattern ?? NO_PART);
    if (!bySize) byPattern.set(b.pattern ?? NO_PART, bySize = new Map());
    const k = size + "|" + (typeof b.shape === "string" ? b.shape : "");
    const hit = bySize.get(k);
    if (hit) return hit;
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const off = Math.floor((size - 1) / 2);
    const svg = maskPreview(stampCells(b, size, 0, 0, random), b.stamp ? { x: -off, y: -off, w: size, h: size } : undefined);
    if (svg) bySize.set(k, svg);
    return svg;
}

export function brushTitle(b: BrushInfo, s: BrushSetting) {
    return `${b.name} (${s.size}px · ${s.opacity}%)`;
}
