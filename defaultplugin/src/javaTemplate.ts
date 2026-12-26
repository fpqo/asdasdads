import type { CodeTarget } from "./codeTarget";
import { versionKey } from "./versions";
import { FORGE_1165 } from "./forgeNames";
import { L } from "./i18n";

function test(cond: string, t: CodeTarget): boolean {
    const or = cond.split("||");
    if (or.length > 1) return or.some(c => test(c, t));
    const and = cond.split("&&");
    if (and.length > 1) return and.every(c => test(c, t));
    const m = cond.trim().match(/^(!?)(mc|api|loader|names)\s*(>=|<=|==|!=|>|<)\s*([\w.]+)$/);
    if (!m) throw new Error("Bad condition: " + cond);
    const [, neg, key, op, value] = m;
    let ok: boolean;
    if (key === "mc") {
        const a = versionKey(t.mc), b = versionKey(value);
        ok = op === ">=" ? a >= b : op === "<=" ? a <= b : op === ">" ? a > b : op === "<" ? a < b : op === "==" ? a === b : a !== b;
    } else {
        const have = key === "api" ? t.api : key === "loader" ? t.loader : t.mappings;
        ok = op === "==" ? have === value : have !== value;
    }
    return neg ? !ok : ok;
}

export function preprocess(src: string, t: CodeTarget) {
    const out: string[] = [];
    const stack: { on: boolean, taken: boolean, parent: boolean }[] = [];
    const active = () => stack.every(s => s.on);
    for (const line of src.replace(/\r\n/g, "\n").split("\n")) {
        const d = line.trim().match(/^\/\/#(if|elif|else|endif)\b\s*(.*)$/);
        if (!d) {
            if (active()) out.push(line);
            continue;
        }
        const [, kind, cond] = d;
        if (kind === "if") {
            const parent = active();
            const on = parent && test(cond, t);
            stack.push({ on, taken: on, parent });
        } else if (kind === "elif") {
            const top = stack[stack.length - 1];
            if (!top) throw new Error(L("#elif without #if"));
            top.on = top.parent && !top.taken && test(cond, t);
            if (top.on) top.taken = true;
        } else if (kind === "else") {
            const top = stack[stack.length - 1];
            if (!top) throw new Error(L("#else without #if"));
            top.on = top.parent && !top.taken;
            top.taken = true;
        } else {
            if (!stack.pop()) throw new Error(L("#endif without #if"));
        }
    }
    if (stack.length) throw new Error(L("Unclosed #if"));
    return out.join("\n");
}

const IDENTIFIER: Record<string, string> = { "net.minecraft.resources.ResourceLocation": "net.minecraft.resources.Identifier" };

export function classMap(t: CodeTarget): Record<string, string> | null {
    if (t.api === "forge" && t.mc === "1.16.5" && t.mappings === "official") return FORGE_1165;
    if (versionKey(t.mc) >= versionKey("1.21.11")) return IDENTIFIER;
    return null;
}

const tail = (fq: string) => fq.slice(Math.max(fq.lastIndexOf("."), fq.lastIndexOf("$")) + 1);

export function renameClasses(text: string, map: Record<string, string>) {
    const simple = new Map<string, string>();
    const out = text.replace(/^(import\s+)([\w.]+)(;?)[ \t]*$/gm, (all, pre: string, fq: string, semi: string) => {
        const to = map[fq];
        if (!to) return all;
        if (tail(fq) !== tail(to)) simple.set(tail(fq), tail(to));
        for (const [k, v] of Object.entries(map)) if (k.startsWith(fq + "$") && tail(k) !== tail(v)) simple.set(tail(k), tail(v));
        return pre + to.replace(/\$/g, ".") + semi;
    });
    if (!simple.size) return out;
    const re = new RegExp(`\\b(${[...simple.keys()].join("|")})\\b`, "g");
    return out.split("\n").map(l => /^\s*import\s/.test(l) ? l : l.replace(re, n => simple.get(n)!)).join("\n");
}
