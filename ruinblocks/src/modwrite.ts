export const CONFIG = "vmrm.json";
export const BEGIN = "// VMRM ruinblocks begin";
export const END = "// VMRM ruinblocks end";

const mark = (word: string) => new RegExp(`^[ \\t]*//[ \\t]*VMRM[ \\t]+ruinblocks[ \\t]+${word}[ \\t]*$`, "i");
const BEGIN_RE = mark("begin"), END_RE = mark("end");
const BLOCK_METHODS = "simpleBlock|continuousCube|flatBlock|customModel|fence|thinFence|connectedModel|stackableModel|door|textureDoor|trapdoor|textureTrapdoor";
const START = new RegExp(`^\\s*registry\\s*\\.\\s*(${BLOCK_METHODS}|creativeGroup)\\s*\\(\\s*"((?:[^"\\\\]|\\\\.)*)"`);
export const GROUP_KEY = "group:";
const itemId = (m: RegExpMatchArray | null) => m ? (m[1] === "creativeGroup" ? GROUP_KEY : "") + m[2] : undefined;

export type Config = { file: string | null, raw: Record<string, unknown> | null, error?: string };

export function cleanRel(p: string): string | null {
    const s = p.trim().replace(/\\/g, "/").replace(/^(\.\/)+/, "");
    if (!s || s.startsWith("/") || /^[a-z]:/i.test(s)) return null;
    if (s.split("/").some(x => !x || x === "." || x === "..")) return null;
    return s;
}

export function relativeTo(folder: string, abs: string): string | null {
    const norm = (x: string) => x.replace(/\\/g, "/").replace(/\/+$/, "");
    const base = norm(folder), full = norm(abs);
    if (full.toLowerCase().startsWith(base.toLowerCase() + "/")) return cleanRel(full.slice(base.length + 1));
    return null;
}

export function parseConfig(text: string | null): Config {
    if (text === null) return { file: null, raw: null };
    let raw: unknown;
    try {
        raw = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
        return { file: null, raw: null, error: CONFIG + ": invalid JSON" };
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { file: null, raw: null, error: CONFIG + ": invalid JSON" };
    const section = (raw as Record<string, unknown>).ruinblocks;
    const file = section && typeof section === "object" ? (section as Record<string, unknown>).file : undefined;
    if (file === undefined) return { file: null, raw: raw as Record<string, unknown> };
    const rel = typeof file === "string" ? cleanRel(file) : null;
    if (!rel) return { file: null, raw: raw as Record<string, unknown>, error: CONFIG + ": bad ruinblocks.file" };
    return { file: rel, raw: raw as Record<string, unknown> };
}

export function withFile(raw: Record<string, unknown> | null, file: string) {
    const base = raw ?? {};
    const section = base.ruinblocks && typeof base.ruinblocks === "object" && !Array.isArray(base.ruinblocks) ? base.ruinblocks as Record<string, unknown> : {};
    return JSON.stringify({ ...base, ruinblocks: { ...section, file } }, null, 2) + "\n";
}

type Line = { start: number, end: number, next: number };

function linesOf(text: string): Line[] {
    const out: Line[] = [];
    let i = 0;
    for (;;) {
        const n = text.indexOf("\n", i);
        if (n < 0) {
            out.push({ start: i, end: text.length, next: text.length });
            return out;
        }
        out.push({ start: i, end: n > i && text[n - 1] === "\r" ? n - 1 : n, next: n + 1 });
        i = n + 1;
    }
}

export type Region = { from: number, to: number, indent: string, eol: string };

export function findRegion(text: string): Region | "markers" | "order" {
    const lines = linesOf(text);
    const at = (re: RegExp) => lines.filter(l => re.test(text.slice(l.start, l.end)));
    const begins = at(BEGIN_RE), ends = at(END_RE);
    if (begins.length !== 1 || ends.length !== 1) return "markers";
    const b = begins[0], e = ends[0];
    if (e.start < b.next) return "order";
    const line = text.slice(b.start, b.end);
    const eol = text.slice(b.end, b.next) || "\n";
    return { from: b.next, to: e.start, indent: line.match(/^[ \t]*/)![0], eol };
}

function skipQuoted(s: string, i: number) {
    const q = s[i];
    for (let j = i + 1; j < s.length; j++) {
        if (s[j] === "\\") { j++; continue; }
        if (s[j] === q || s[j] === "\n") return j;
    }
    return s.length;
}

function statementEnd(s: string, from: number) {
    let depth = 0;
    for (let i = from; i < s.length; i++) {
        const c = s[i];
        if (c === '"' || c === "'") { i = skipQuoted(s, i); continue; }
        if (c === "/" && s[i + 1] === "/") {
            const n = s.indexOf("\n", i);
            if (n < 0) return -1;
            i = n;
            continue;
        }
        if (c === "/" && s[i + 1] === "*") {
            const n = s.indexOf("*/", i + 2);
            if (n < 0) return -1;
            i = n + 1;
            continue;
        }
        if (c === "(" || c === "{" || c === "[") depth++;
        else if (c === ")" || c === "}" || c === "]") depth--;
        else if (c === ";" && depth <= 0) return i;
    }
    return -1;
}

type Item = { id: string | null, text: string };

function splitBody(body: string): Item[] | string {
    const items: Item[] = [];
    const lines = linesOf(body);
    let gap = 0, i = 0;
    while (i < lines.length) {
        const l = lines[i];
        const m = body.slice(l.start, l.end).match(START);
        if (!m) { i++; continue; }
        const semi = statementEnd(body, l.start);
        if (semi < 0) return itemId(m)!;
        let k = i;
        while (k < lines.length - 1 && lines[k].next <= semi) k++;
        if (l.start > gap) items.push({ id: null, text: body.slice(gap, l.start) });
        items.push({ id: itemId(m)!, text: body.slice(l.start, lines[k].next) });
        gap = lines[k].next;
        i = k + 1;
    }
    if (gap < body.length) items.push({ id: null, text: body.slice(gap) });
    return items;
}

function tidy(body: string, eol: string) {
    const out: string[] = [];
    for (const line of body.split(/\r?\n/)) {
        const blank = !line.trim();
        if (blank && (!out.length || !out[out.length - 1].trim())) continue;
        out.push(blank ? "" : line);
    }
    while (out.length && !out[out.length - 1].trim()) out.pop();
    return out.length ? out.join(eol) + eol : "";
}

export function indentCode(code: string, indent: string, eol: string) {
    return code.split(/\r?\n/).map(l => l.trim() ? indent + l : "").join(eol) + eol;
}

export type Upsert = { text: string, replaced: boolean } | { error: "markers" | "order" | "parse" | "dup", id?: string };

export function registeredIn(text: string, id: string) {
    const safe = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\bregistry\\s*\\.\\s*(?:${BLOCK_METHODS})\\s*\\(\\s*"${safe}"`).test(text);
}

export function registeredOutside(text: string, region: Region, id: string) {
    return registeredIn(text.slice(0, region.from) + "\n" + text.slice(region.to), id);
}

export function codeId(code: string) {
    const id = itemId(code.match(START));
    return id && !id.startsWith(GROUP_KEY) ? id : null;
}

export function upsert(text: string, ids: string[], code: string): Upsert {
    const region = findRegion(text);
    if (typeof region === "string") return { error: region };
    const own = itemId(code.match(START));
    if (own && !own.startsWith(GROUP_KEY) && registeredOutside(text, region, own)) return { error: "dup", id: own };
    const body = text.slice(region.from, region.to);
    const items = splitBody(body);
    if (typeof items === "string") return { error: "parse", id: items };
    const block = indentCode(code, region.indent, region.eol);
    const hit = items.findIndex(x => x.id !== null && ids.includes(x.id));
    let next: string;
    if (hit >= 0) {
        next = items.filter((x, i) => i === hit || x.id === null || !ids.includes(x.id)).map(x => x === items[hit] ? block : x.text).join("");
    } else {
        const kept = tidy(body, region.eol);
        next = kept ? kept + region.eol + block : block;
    }
    next = tidy(next, region.eol);
    const out = text.slice(0, region.from) + next + text.slice(region.to);
    if (out.slice(0, region.from) !== text.slice(0, region.from) || out.slice(out.length - (text.length - region.to)) !== text.slice(region.to)) return { error: "parse" };
    return { text: out, replaced: hit >= 0 };
}

export function blockIds(text: string): string[] {
    const region = findRegion(text);
    if (typeof region === "string") return [];
    const items = splitBody(text.slice(region.from, region.to));
    return typeof items === "string" ? [] : items.filter(x => x.id !== null && !x.id.startsWith(GROUP_KEY)).map(x => x.id!);
}

const IMPORTS: [string, string][] = [
    ["BlockBehaviour", "net.minecraft.world.level.block.state"],
    ["Blocks", "net.minecraft.world.level.block"],
    ["BlockTags", "net.minecraft.tags"],
    ["SimpleBlockBuilder", "com.eita1002.ruinblocksapi.registry.block"],
    ["FlatBlockBuilder", "com.eita1002.ruinblocksapi.registry.block.flat"],
    ["CustomModelBlockBuilder", "com.eita1002.ruinblocksapi.registry.block.custommodel"],
    ["RenderLayer", "com.eita1002.ruinblocksapi.registry.block.custommodel"],
    ["StackableCustomModelBlock", "com.eita1002.ruinblocksapi.registry.block.custommodel"],
    ["RuinDoorBlock", "com.eita1002.ruinblocksapi.registry.block.custommodel"],
    ["RuinTrapdoorBlock", "com.eita1002.ruinblocksapi.registry.block.custommodel"],
    ["BlockSetType", "net.minecraft.world.level.block.state.properties"]
];

export function addImports(text: string, names: string[]) {
    const lines = IMPORTS.filter(([name]) => names.includes(name)).map(([name, pkg]) => `import ${pkg}.${name};`);
    if (!lines.length) return text;
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const all = [...text.matchAll(/^[ \t]*import\s+[\w.*]+\s*;[ \t]*\r?$/gm)];
    const anchor = all.length ? all[all.length - 1] : /^[ \t]*package\s+[\w.]+\s*;[ \t]*\r?$/m.exec(text);
    if (!anchor) return lines.join(eol) + eol + eol + text;
    const end = anchor.index! + anchor[0].length;
    const at = text.startsWith("\n", end) ? end + 1 : end;
    const block = (all.length ? "" : eol) + lines.join(eol) + eol;
    return text.slice(0, at) + block + text.slice(at);
}

export function missingImports(text: string, code: string) {
    return IMPORTS.filter(([name, pkg]) => {
        if (!new RegExp(`\\b${name}\\.`).test(code)) return false;
        const p = pkg.replace(/\./g, "\\.");
        return !new RegExp(`^\\s*import\\s+(${p}\\.${name}|${p}\\.\\*)\\s*;`, "m").test(text);
    }).map(([name]) => name);
}
