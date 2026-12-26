import { continuousObj } from "./continuous";
import { findRegion } from "./modwrite";
import { BLEND, SPROUT_DEFAULT, type Surface, DOOR_PROPERTIES, doorItem, doorSource, fenceSource, INDENT, javaSource, PARTS, partPath, PROPERTIES, SHAPES, specCode, TRAPDOOR_PROPERTIES, trapdoorSource, variantKeys, type Faces, type RuinSpec, type Sheet } from "./spec";

export type Call = { name: string, args: string[], line: number };
export type Statement = { method: string, args: string[], calls: Call[], text: string, start: number, line: number };
export type Found = { id: string, file: string, spec: RuinSpec, bind: Record<string, string>, slot: string, format: "java" | "obj", source: string | null, blend?: string[] };
export type Consts = { all: Map<string, string>, local: Map<string, Map<string, string>> };

const METHODS = ["simpleBlock", "continuousCube", "flatBlock", "customModel", "fence", "thinFence", "connectedModel", "stackableModel", "door", "textureDoor", "trapdoor", "textureTrapdoor"];
const KIND: Record<string, RuinSpec["kind"]> = {
    simpleBlock: "simple", continuousCube: "continuous", flatBlock: "flat", fence: "fence", thinFence: "thinfence", connectedModel: "connected", stackableModel: "stackable",
    door: "door", textureDoor: "door", trapdoor: "trapdoor", textureTrapdoor: "trapdoor"
};

function skipString(s: string, i: number) {
    const q = s[i];
    let j = i + 1;
    for (; j < s.length; j++) {
        if (s[j] === "\\") { j++; continue; }
        if (s[j] === q || s[j] === "\n") break;
    }
    return j;
}

export function blankComments(text: string) {
    const out: string[] = [];
    let from = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c === '"' || c === "'") { i = skipString(text, i); continue; }
        if (c !== "/" || (text[i + 1] !== "/" && text[i + 1] !== "*")) continue;
        let j = text[i + 1] === "/" ? text.indexOf("\n", i) : text.indexOf("*/", i + 2);
        j = j < 0 ? text.length : text[i + 1] === "/" ? j : j + 2;
        out.push(text.slice(from, i), text.slice(i, j).replace(/[^\n]/g, " "));
        from = j;
        i = j - 1;
    }
    out.push(text.slice(from));
    return out.join("");
}

class Reader {
    constructor(public s: string, public i: number) {}
    ws() {
        while (this.i < this.s.length && /\s/.test(this.s[this.i])) this.i++;
    }
    ident() {
        this.ws();
        const m = /^[A-Za-z_$][\w$]*/.exec(this.s.slice(this.i, this.i + 80));
        if (!m) return null;
        this.i += m[0].length;
        return m[0];
    }
    args(): string[] | null {
        const out: string[] = [];
        let depth = 0, from = this.i;
        for (; this.i < this.s.length; this.i++) {
            const c = this.s[this.i];
            if (c === '"' || c === "'") { this.i = skipString(this.s, this.i); continue; }
            if (c === "(" || c === "[" || c === "{") depth++;
            else if (c === ")" || c === "]" || c === "}") {
                if (depth === 0) {
                    const last = this.s.slice(from, this.i).trim();
                    if (last || out.length) out.push(last);
                    this.i++;
                    return out;
                }
                depth--;
            } else if (c === "," && depth === 0) {
                out.push(this.s.slice(from, this.i).trim());
                from = this.i + 1;
            }
        }
        return null;
    }
}

function lineStarts(text: string) {
    const out = [0];
    for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) out.push(i + 1);
    return out;
}

function lineAt(starts: number[], at: number) {
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= at) lo = mid;
        else hi = mid - 1;
    }
    return lo;
}

export function statements(text: string): Statement[] {
    const b = blankComments(text);
    const starts = lineStarts(text);
    const out: Statement[] = [];
    const re = new RegExp(`\\bregistry\\s*\\.\\s*(${METHODS.join("|")})\\s*\\(`, "g");
    for (const m of b.matchAll(re)) {
        const r = new Reader(b, m.index! + m[0].length);
        const args = r.args();
        if (!args) continue;
        const calls: Call[] = [];
        let ok = true;
        for (;;) {
            r.ws();
            if (b[r.i] === ";") break;
            if (b[r.i] !== ".") { ok = false; break; }
            const at = r.i;
            r.i++;
            const name = r.ident();
            r.ws();
            if (!name || b[r.i] !== "(") { ok = false; break; }
            r.i++;
            const a = r.args();
            if (!a) { ok = false; break; }
            calls.push({ name, args: a, line: lineAt(starts, at) });
        }
        if (ok) out.push({ method: m[1], args, calls, text: text.slice(m.index!, r.i + 1), start: m.index!, line: lineAt(starts, m.index!) });
    }
    return out;
}

const ESC: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", "0": "\0" };
export const unescapeJava = (s: string) => s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (_, e: string) => e.length === 5 ? String.fromCharCode(parseInt(e.slice(1), 16)) : ESC[e] ?? e);
const LIT = /^"((?:[^"\\\n]|\\.)*)"$/;
export const lit = (arg: string | undefined) => {
    const m = arg === undefined ? null : LIT.exec(arg.trim());
    return m ? unescapeJava(m[1]) : null;
};
const numArg = (arg: string | undefined) => {
    const m = arg === undefined ? null : /^(-?\d+(?:\.\d+)?)[dDfF]?$/.exec(arg.trim());
    return m ? Number(m[1]) : null;
};

export function constantsOf(files: { name: string, text: string }[]): Consts {
    const all = new Map<string, string>(), local = new Map<string, Map<string, string>>();
    const re = /\bstatic\s+final\s+String\s+(\w+)\s*=\s*"((?:[^"\\\n]|\\.)*)"\s*;/g;
    for (const f of files) {
        const cls = f.name.replace(/\.java$/, "");
        const own = new Map<string, string>();
        for (const m of f.text.matchAll(re)) {
            const v = unescapeJava(m[2]);
            own.set(m[1], v);
            all.set(cls + "." + m[1], v);
        }
        local.set(f.name, own);
    }
    return { all, local };
}

const norm = (t: string) => t.split(/\r?\n/).map(l => l.trim()).filter(Boolean).join("\n");
const sorted = (t: string) => t.split(/\r?\n/).map(l => l.trim()).filter(Boolean).sort().join("\n");

function dedent(text: string) {
    const lines = text.split(/\r?\n/);
    const rest = lines.slice(1).filter(l => l.trim());
    const min = rest.length ? Math.min(...rest.map(l => l.match(/^[ \t]*/)![0].length)) : 0;
    return [lines[0], ...lines.slice(1).map(l => l.trim() ? INDENT + l.slice(min) : "")].join("\n");
}

const COPY = /^BlockBehaviour\.Properties\.copy\(Blocks\.([A-Z0-9_]+)\)(\.noOcclusion\(\))?$/;
const TAG = /^BlockTags\.(MINEABLE_WITH_(?:PICKAXE|AXE|SHOVEL))$/;
const SHAPE = /^SimpleBlockBuilder\.BlockModels\.([A-Z_]+)$/;
const SUPPLIER = /^(RuinDoorBlock|RuinTrapdoorBlock)\.supplier\(BlockSetType\.([A-Z_]+), (true|false)\)$/;
const SURFACE = /^(?:FlatBlockBuilder\.)?Surface\.(GROUND|CEILING|WALL)$/;
const SUPPLIER_CLASS: Partial<Record<RuinSpec["kind"], string>> = { door: "RuinDoorBlock", trapdoor: "RuinTrapdoorBlock" };

function propsOf(expr: string, open: boolean, list = PROPERTIES, fallback = "STONE"): { prop: string, propCode?: string } {
    const m = COPY.exec(expr.trim());
    return m && list.includes(m[1]) && !!m[2] === open ? { prop: m[1] } : { prop: fallback, propCode: expr.trim() };
}

export function parseFile(path: string, name: string, text: string, consts: Consts): Found[] {
    const region = findRegion(text);
    const lines = text.split("\n");
    const own = consts.local.get(name) ?? new Map<string, string>();
    const str = (arg: string | undefined) => {
        const v = lit(arg);
        if (v !== null || arg === undefined) return v;
        const key = arg.trim();
        return own.get(key) ?? consts.all.get(key) ?? null;
    };
    const out: Found[] = [];
    for (const st of statements(text)) {
        const kind = KIND[st.method];
        const id = lit(st.args[0]);
        if (!kind || !id) continue;
        const taken = new Set<Call>();
        const take = (c: Call) => { taken.add(c); return true; };
        let ja = "", group = "", tag: string | null = null;
        const spec: RuinSpec = { kind, en: str(st.args[1]) ?? "", ja: "", group: "", prop: kind === "door" ? "IRON_DOOR" : kind === "trapdoor" ? "IRON_TRAPDOOR" : kind === "flat" ? "" : "STONE", tag: null };
        const bind: Record<string, string> = {};
        let propExpr: string | null = null;
        for (const c of st.calls) {
            const a = c.args;
            if (c.name === "nameJa" && a.length === 1 && lit(a[0]) !== null) { ja = lit(a[0])!; take(c); }
            else if ((c.name === "names" || c.name === "finish") && !a.length) take(c);
            else if (c.name === "ja" && a.length === 1 && lit(a[0]) !== null) { ja = lit(a[0])!; take(c); }
            else if (c.name === "creativeGroup" && a.length === 1 && str(a[0]) !== null && !group) { group = str(a[0])!; take(c); }
            else if (c.name === "blockTag" && a.length === 1 && tag === null && TAG.test(a[0])) { tag = TAG.exec(a[0])![1]; take(c); }
            else if (c.name === "register" && !a.length) take(c);
        }
        const rest = st.calls.filter(c => !taken.has(c));
        const shapes: string[] = [];
        const variants: string[] = [];
        const sheets: Sheet[] = [];
        let size: [number, number] = [1, 1];
        let preview = true;
        for (const c of rest) {
            const a = c.args;
            if (kind === "simple") {
                if (c.name === "texture" && a.length === 1 && lit(a[0]) !== null && !spec.faces) {
                    spec.faces = "all";
                    bind["#all"] = lit(a[0])!;
                    take(c);
                } else if (c.name === "textures" && a.length === 3 && a.every(x => lit(x) !== null) && !spec.faces) {
                    const [side, top, bottom] = a.map(x => lit(x)!);
                    spec.faces = top === bottom ? "column" : "sides";
                    Object.assign(bind, top === bottom ? { "#side": side, "#end": top } : { "#side": side, "#top": top, "#bottom": bottom });
                    take(c);
                } else if (c.name === "cubeProperties" && a.length === 1 && propExpr === null) { propExpr = a[0]; take(c); }
                else if (c.name === "blockShape" && a.length === 2 && SHAPE.test(a[0]) && a[1] === propExpr && SHAPES.some(([, x]) => x === SHAPE.exec(a[0])![1])) { shapes.push(SHAPE.exec(a[0])![1]); take(c); }
                else if (c.name === "randomRotate" && !a.length) { spec.random = true; take(c); }
                else if (c.name === "horizontalAxis" && !a.length) { spec.axis = true; take(c); }
            } else if (kind === "continuous") {
                if (c.name === "properties" && a.length === 1 && propExpr === null) { propExpr = a[0]; take(c); }
                else if (c.name === "baseTextureVariant" && a.length === 1 && lit(a[0]) !== null) { variants.push(lit(a[0])!); take(c); }
            } else if (kind === "flat") {
                const nums = a.slice(1).map(numArg);
                if (c.name === "sheet" && (a.length === 3 ? !sheets.length && nums.every(n => n !== null && Number.isInteger(n) && n > 0) : a.length === 1 && sheets.length > 0) && lit(a[0]) !== null && spec.flatMode !== "lines") {
                    if (a.length === 3) size = [nums[0]!, nums[1]!];
                    sheets.push({ path: lit(a[0])!, w: size[0], h: size[1] });
                    spec.flatMode = "sheet";
                    take(c);
                } else if (c.name === "lines" && a.length > 0 && !sheets.length && a.every(x => lit(x) !== null)) {
                    for (const x of a) sheets.push({ path: lit(x)!, w: 4, h: 4 });
                    spec.flatMode = "lines";
                    take(c);
                } else if (c.name === "family" && a.length === 2 && lit(a[0]) !== null && Number.isInteger(numArg(a[1])) && !spec.family) {
                    spec.family = lit(a[0])!;
                    spec.level = numArg(a[1])!;
                    take(c);
                } else if (c.name === "oriented" && !a.length && !spec.oriented) { spec.oriented = true; take(c); }
                else if (c.name === "emissive" && !a.length && !spec.emissive) { spec.emissive = true; take(c); }
                else if (c.name === "noEdgeMask" && !a.length && spec.mask === undefined) { spec.mask = null; take(c); }
                else if (c.name === "edgeMask" && a.length === 1 && lit(a[0]) !== null && spec.mask === undefined) { spec.mask = lit(a[0])!; take(c); }
                else if (c.name === "itemTexture" && a.length === 1 && lit(a[0]) !== null && !spec.item) { spec.item = lit(a[0])!; take(c); }
                else if (c.name === "connectTo" && a.length > 0 && !spec.connect && a.every(x => SURFACE.test(x.trim()))) { spec.connect = a.map(x => SURFACE.exec(x.trim())![1] as Surface); take(c); }
                else if (c.name === "sprout" && (a.length === 2 || a.length === 5) && lit(a[0]) !== null && nums.every(n => n !== null)) {
                    const [perFace, min, max, tilt] = a.length === 5 ? nums as number[] : [nums[0]!, SPROUT_DEFAULT.min, SPROUT_DEFAULT.max, SPROUT_DEFAULT.tilt];
                    (spec.sprouts ??= []).push({ texture: lit(a[0])!, perFace, min, max, tilt });
                    take(c);
                } else if (c.name === "properties" && a.length === 1 && propExpr === null) { propExpr = a[0]; take(c); }
            } else if (kind === "door" || kind === "trapdoor") {
                const m = c.name === "customSupplier" && a.length === 1 ? SUPPLIER.exec(a[0].trim()) : null;
                if (c.name === "useObj" && !a.length && st.method === kind && !spec.obj) { spec.obj = true; take(c); }
                else if (c.name === "properties" && a.length === 1 && propExpr === null) { propExpr = a[0]; take(c); }
                else if (m && m[1] === SUPPLIER_CLASS[kind] && spec.sound === undefined) {
                    spec.sound = m[2];
                    spec.hand = m[3] === "true";
                    take(c);
                }
            } else if (c.name === "properties" && a.length === 1 && propExpr === null) { propExpr = a[0]; take(c); }
            else if ((kind === "fence" || kind === "thinfence") && c.name === "renderLayer" && a.length === 1 && a[0] === "RenderLayer.CUTOUT") take(c);
        }
        if (kind === "simple") {
            if (!spec.faces) preview = false;
            spec.shapes = shapes;
            spec.random = !!spec.random && !spec.axis;
            spec.axis = !!spec.axis;
        } else if (kind === "continuous") {
            const base = lit(st.args[2]), border = numArg(st.args[3]);
            if (!base || border === null) preview = false;
            else {
                spec.size = border;
                spec.variants = Math.min(variants.length, 4);
                spec.layout = "wall";
                for (const p of PARTS) bind[p] = partPath(base, p);
                variantKeys(spec.variants).forEach((k, i) => bind[k] = variants[i]);
            }
        } else if (kind === "fence" || kind === "thinfence") {
            const pole = lit(st.args[2]), face = lit(st.args[3]);
            if (!pole || !face || st.args.length !== 4) preview = false;
            else Object.assign(bind, { "#pole": pole, "#face": face });
        } else if (kind === "connected") {
            const [tex, core, north] = st.args.slice(2, 5).map(lit);
            const w = numArg(st.args[5]), h = numArg(st.args[6]);
            if (!tex || !core || !north || w === null || h === null || (st.args.length !== 7 && st.args.length !== 9)) preview = false;
            else {
                Object.assign(spec, { texture: tex, core, north, width: w, height: h });
                if (st.args.length === 9) {
                    const link = str(st.args[7]);
                    spec.link = link ?? undefined;
                    spec.solid = st.args[8].trim() !== "false";
                    if (link === null || !/^(true|false)$/.test(st.args[8].trim())) preview = false;
                }
                bind.texture = tex;
            }
        } else if (kind === "stackable") {
            const models = st.args.slice(2).map(lit);
            if (!models.length || models.some(x => !x)) preview = false;
            else spec.models = models as string[];
        } else if (kind === "flat") {
            spec.sheets = sheets;
            if (!sheets.length) preview = false;
        } else if (kind === "door") {
            const [first, second] = [lit(st.args[2]), lit(st.args[3])];
            if (!first || !second || st.args.length !== 4) preview = false;
            else if (st.method === "door") {
                Object.assign(spec, { doorModel: first, texture: second, obj: !!spec.obj });
                bind.texture = second;
            } else Object.assign(bind, { bottom: first, top: second, item: doorItem(id) });
            spec.sound ??= "IRON";
            spec.hand ??= true;
        } else if (kind === "trapdoor") {
            const model = st.method === "trapdoor";
            const [first, second] = [lit(st.args[2]), lit(st.args[3])];
            if (!first || (model ? !second || st.args.length !== 4 : st.args.length !== 3)) preview = false;
            else if (model) {
                Object.assign(spec, { doorModel: first, texture: second, obj: !!spec.obj });
                bind.texture = second!;
            } else bind.texture = first;
            spec.sound ??= "IRON";
            spec.hand ??= true;
        }
        if (!preview) continue;
        spec.ja = ja;
        spec.group = group;
        spec.tag = tag;
        if (propExpr !== null) Object.assign(spec, kind === "door" ? propsOf(propExpr, false, DOOR_PROPERTIES, "IRON_DOOR") : kind === "trapdoor" ? propsOf(propExpr, false, TRAPDOOR_PROPERTIES, "IRON_TRAPDOOR") : propsOf(propExpr, kind === "fence" || kind === "thinfence" || kind === "connected" || kind === "stackable"));
        const extra: string[] = [];
        for (const c of st.calls) if (!taken.has(c)) {
            const l = (lines[c.line] ?? "").trim();
            if (l && !extra.includes(l)) extra.push(l);
        }
        if (extra.length) spec.extra = extra;
        const lineHead = text.slice(text.lastIndexOf("\n", st.start - 1) + 1, st.start);
        const inside = typeof region !== "string" && st.start >= region.from && st.start + st.text.length <= region.to && !lineHead.trim();
        const regen = specCode(id, spec, k => bind[k] ?? null);
        const fixed = !inside || (norm(regen) !== norm(st.text) && (kind !== "flat" || sorted(regen) !== sorted(st.text)));
        spec.file = path;
        if (fixed) {
            spec.fixed = true;
            spec.code = dedent(st.text);
        } else {
            spec.synced = regen;
            spec.wrote = id;
        }
        const slot = Object.keys(bind)[0] ?? "";
        if (kind === "simple") out.push({ id, file: path, spec, bind, slot, format: "java", source: javaSource(spec.faces as Faces) });
        else if (kind === "continuous") out.push({ id, file: path, spec, bind, slot: "base", format: "obj", source: continuousObj("wall", spec.size!, spec.variants!), blend: BLEND });
        else if (kind === "fence" || kind === "thinfence") out.push({ id, file: path, spec, bind, slot: "#face", format: "java", source: fenceSource(kind === "thinfence") });
        else if (kind === "door" && !spec.doorModel) out.push({ id, file: path, spec, bind, slot: "bottom", format: "obj", source: doorSource() });
        else if (kind === "trapdoor" && !spec.doorModel) out.push({ id, file: path, spec, bind, slot: "texture", format: "obj", source: trapdoorSource() });
        else out.push({ id, file: path, spec, bind, slot, format: "obj", source: null });
    }
    return out;
}
