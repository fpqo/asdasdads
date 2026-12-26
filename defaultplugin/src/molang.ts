import { L } from "./i18n";
export type Node =
    | { t: "n", v: number }
    | { t: "v", name: string }
    | { t: "f", name: string, args: Node[] }
    | { t: "u", op: "-" | "!", a: Node }
    | { t: "b", op: string, a: Node, b: Node }
    | { t: "?", c: Node, a: Node, b: Node };

export type Lang = "java" | "kotlin";
export type Ctx = Record<string, number>;
export type Fn = (ctx: Ctx) => number;

const ARITY: Record<string, number> = {
    sin: 1, cos: 1, asin: 1, acos: 1, atan: 1, atan2: 2, abs: 1, sqrt: 1, pow: 2, exp: 1, ln: 1,
    floor: 1, ceil: 1, round: 1, trunc: 1, clamp: 3, lerp: 3, min: 2, max: 2, mod: 2, random: 2, random_integer: 2
};
const CONSTS: Record<string, number> = { pi: Math.PI };
const COMPARE = new Set(["<", "<=", ">", ">=", "==", "!="]);
const LOGIC = new Set(["&&", "||"]);

type Tok = { k: "num", v: number } | { k: "id", v: string } | { k: "op", v: string };

function lex(src: string): Tok[] {
    const out: Tok[] = [];
    let i = 0;
    while (i < src.length) {
        const c = src[i];
        if (/\s/.test(c)) { i++; continue; }
        const num = src.slice(i).match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?f?/i);
        if (num) {
            out.push({ k: "num", v: parseFloat(num[0].replace(/f$/i, "")) });
            i += num[0].length;
            continue;
        }
        const id = src.slice(i).match(/^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)*/i);
        if (id) {
            out.push({ k: "id", v: id[0].toLowerCase() });
            i += id[0].length;
            continue;
        }
        const two = src.slice(i, i + 2);
        if (["<=", ">=", "==", "!=", "&&", "||"].includes(two)) {
            out.push({ k: "op", v: two });
            i += 2;
            continue;
        }
        if ("+-*/()<>!?:,".includes(c)) {
            out.push({ k: "op", v: c });
            i++;
            continue;
        }
        throw new Error(L("Unexpected \"{v}\"", { v: c }));
    }
    return out;
}

export function parse(src: string): Node {
    const toks = lex(src.trim().replace(/;\s*$/, ""));
    let p = 0;
    const peek = () => toks[p];
    const isOp = (v: string) => peek()?.k === "op" && peek().v === v;
    const expect = (v: string) => {
        if (!isOp(v)) throw new Error(L("Expected \"{v}\"", { v: v }));
        p++;
    };
    function ternary(): Node {
        const c = or();
        if (isOp("?")) {
            p++;
            const a = ternary();
            expect(":");
            const b = ternary();
            return { t: "?", c, a, b };
        }
        return c;
    }
    function level(next: () => Node, ops: string[]): () => Node {
        return () => {
            let a = next();
            for (let t = peek(); t?.k === "op" && ops.includes(t.v); t = peek()) {
                p++;
                const op = t.v;
                a = { t: "b", op, a, b: next() };
            }
            return a;
        };
    }
    function unary(): Node {
        if (isOp("-")) { p++; return { t: "u", op: "-", a: unary() }; }
        if (isOp("!")) { p++; return { t: "u", op: "!", a: unary() }; }
        if (isOp("+")) { p++; return unary(); }
        return primary();
    }
    const mul = level(unary, ["*", "/"]);
    const add = level(mul, ["+", "-"]);
    const cmp = level(add, ["<", "<=", ">", ">="]);
    const eq = level(cmp, ["==", "!="]);
    const and = level(eq, ["&&"]);
    const or = level(and, ["||"]);
    function primary(): Node {
        const t = toks[p++];
        if (!t) throw new Error(L("Unexpected end"));
        if (t.k === "num") return { t: "n", v: t.v };
        if (t.k === "op" && t.v === "(") {
            const e = ternary();
            expect(")");
            return e;
        }
        if (t.k === "id") {
            const m = t.v.match(/^(?:math)\.(.+)$/);
            if (m) {
                const name = m[1];
                if (name in CONSTS) return { t: "n", v: CONSTS[name] };
                if (!(name in ARITY)) throw new Error(L("Unknown function math.{name}", { name }));
                expect("(");
                const args: Node[] = [];
                if (!isOp(")")) {
                    args.push(ternary());
                    while (isOp(",")) { p++; args.push(ternary()); }
                }
                expect(")");
                if (args.length !== ARITY[name]) throw new Error(L("math.{name} takes {n}", { name, n: ARITY[name] }));
                return { t: "f", name, args };
            }
            const v = t.v.match(/^(?:v|variable)\.([a-z0-9_]+)$/);
            if (v) return { t: "v", name: v[1] };
            throw new Error(L("Unknown \"{v}\"", { v: t.v }));
        }
        throw new Error(L("Unexpected \"{v}\"", { v: t.v }));
    }
    if (!toks.length) throw new Error(L("Empty"));
    const root = ternary();
    if (p < toks.length) throw new Error(L("Unexpected \"{v}\"", { v: toks[p].v }));
    return root;
}

function vars(n: Node, out = new Set<string>()) {
    if (n.t === "v") out.add(n.name);
    else if (n.t === "f") n.args.forEach(a => vars(a, out));
    else if (n.t === "u") vars(n.a, out);
    else if (n.t === "b") { vars(n.a, out); vars(n.b, out); }
    else if (n.t === "?") { vars(n.c, out); vars(n.a, out); vars(n.b, out); }
    return out;
}

export function check(src: string, allowed: string[]): string | null {
    try {
        const n = parse(src);
        for (const v of vars(n)) if (!allowed.includes(v)) return `Unknown variable v.${v}`;
        return null;
    } catch (e) {
        return (e as Error).message;
    }
}

const RAD = Math.PI / 180;

export function compile(n: Node): Fn {
    switch (n.t) {
        case "n": { const v = n.v; return () => v; }
        case "v": { const k = n.name; return c => c[k] ?? 0; }
        case "u": {
            const a = compile(n.a);
            return n.op === "-" ? c => -a(c) : c => a(c) === 0 ? 1 : 0;
        }
        case "?": {
            const k = compile(n.c), a = compile(n.a), b = compile(n.b);
            return c => k(c) !== 0 ? a(c) : b(c);
        }
        case "b": {
            const a = compile(n.a), b = compile(n.b);
            switch (n.op) {
                case "+": return c => a(c) + b(c);
                case "-": return c => a(c) - b(c);
                case "*": return c => a(c) * b(c);
                case "/": return c => a(c) / b(c);
                case "<": return c => a(c) < b(c) ? 1 : 0;
                case "<=": return c => a(c) <= b(c) ? 1 : 0;
                case ">": return c => a(c) > b(c) ? 1 : 0;
                case ">=": return c => a(c) >= b(c) ? 1 : 0;
                case "==": return c => a(c) === b(c) ? 1 : 0;
                case "!=": return c => a(c) !== b(c) ? 1 : 0;
                case "&&": return c => a(c) !== 0 && b(c) !== 0 ? 1 : 0;
                default: return c => a(c) !== 0 || b(c) !== 0 ? 1 : 0;
            }
        }
        case "f": {
            const f = n.args.map(compile);
            const [a, b, d] = f;
            switch (n.name) {
                case "sin": return c => Math.sin(a(c) * RAD);
                case "cos": return c => Math.cos(a(c) * RAD);
                case "asin": return c => Math.asin(a(c)) / RAD;
                case "acos": return c => Math.acos(a(c)) / RAD;
                case "atan": return c => Math.atan(a(c)) / RAD;
                case "atan2": return c => Math.atan2(a(c), b(c)) / RAD;
                case "abs": return c => Math.abs(a(c));
                case "sqrt": return c => Math.sqrt(a(c));
                case "pow": return c => Math.pow(a(c), b(c));
                case "exp": return c => Math.exp(a(c));
                case "ln": return c => Math.log(a(c));
                case "floor": return c => Math.floor(a(c));
                case "ceil": return c => Math.ceil(a(c));
                case "round": return c => Math.floor(a(c) + .5);
                case "trunc": return c => Math.trunc(a(c));
                case "clamp": return c => Math.min(Math.max(a(c), b(c)), d(c));
                case "lerp": return c => { const x = a(c), y = b(c); return x + (y - x) * d(c); };
                case "min": return c => Math.min(a(c), b(c));
                case "max": return c => Math.max(a(c), b(c));
                case "mod": return c => a(c) % b(c);
                case "random": return c => { const x = a(c), y = b(c); return x + Math.random() * (y - x); };
                default: return c => { const x = a(c), y = b(c); return Math.floor(x + Math.random() * (y + 1 - x)); };
            }
        }
    }
}

export function evaluate(src: string, ctx: Ctx = {}) {
    return compile(parse(src))(ctx);
}

export function literal(v: number) {
    if (!Number.isFinite(v)) return "0.0";
    const s = String(v);
    return /[.e]/i.test(s) ? s : s + ".0";
}

export function constant(n: Node): number | null {
    if (n.t === "n") return n.v;
    if (n.t === "u" && n.op === "-") {
        const a = constant(n.a);
        return a === null ? null : -a;
    }
    return null;
}

export function emit(n: Node, lang: Lang, ref: (name: string) => string, rnd = "random.nextDouble()"): string {
    const go = (x: Node) => emit(x, lang, ref, rnd);
    const k = lang === "kotlin";
    const num = (b: string) => k ? `(if (${b}) 1.0 else 0.0)` : `(${b} ? 1.0 : 0.0)`;
    function cond(x: Node): string {
        if (x.t === "b" && COMPARE.has(x.op)) return `${go(x.a)} ${x.op} ${go(x.b)}`;
        if (x.t === "b" && LOGIC.has(x.op)) return `(${cond(x.a)}) ${x.op} (${cond(x.b)})`;
        if (x.t === "u" && x.op === "!") return `!(${cond(x.a)})`;
        return `${go(x)} != 0.0`;
    }
    switch (n.t) {
        case "n": return n.v < 0 ? `(${literal(n.v)})` : literal(n.v);
        case "v": return ref(n.name);
        case "u": return n.op === "-" ? `(-${go(n.a)})` : num(cond(n));
        case "?": return k ? `(if (${cond(n.c)}) ${go(n.a)} else ${go(n.b)})` : `(${cond(n.c)} ? ${go(n.a)} : ${go(n.b)})`;
        case "b":
            if (COMPARE.has(n.op) || LOGIC.has(n.op)) return num(cond(n));
            return `(${go(n.a)} ${n.op} ${go(n.b)})`;
        case "f": {
            const a = n.args.map(go);
            switch (n.name) {
                case "sin": case "cos": return `Math.${n.name}(Math.toRadians(${a[0]}))`;
                case "asin": case "acos": case "atan": return `Math.toDegrees(Math.${n.name}(${a[0]}))`;
                case "atan2": return `Math.toDegrees(Math.atan2(${a[0]}, ${a[1]}))`;
                case "abs": case "sqrt": case "exp": case "floor": case "ceil": return `Math.${n.name}(${a[0]})`;
                case "pow": case "min": case "max": return `Math.${n.name}(${a[0]}, ${a[1]})`;
                case "ln": return `Math.log(${a[0]})`;
                case "round": return `Math.floor(${a[0]} + 0.5)`;
                case "trunc": return `(Math.signum(${a[0]}) * Math.floor(Math.abs(${a[0]})))`;
                case "clamp": return `Math.min(Math.max(${a[0]}, ${a[1]}), ${a[2]})`;
                case "lerp": return `lerp(${a[2]}, ${a[0]}, ${a[1]})`;
                case "mod": return `(${a[0]} % ${a[1]})`;
                case "random": return `lerp(${rnd}, ${a[0]}, ${a[1]})`;
                default: return `Math.floor(lerp(${rnd}, ${a[0]}, ${a[1]} + 1.0))`;
            }
        }
    }
}

export function usesMth(n: Node): boolean {
    if (n.t === "f") return ["lerp", "random", "random_integer"].includes(n.name) || n.args.some(usesMth);
    if (n.t === "u") return usesMth(n.a);
    if (n.t === "b") return usesMth(n.a) || usesMth(n.b);
    if (n.t === "?") return usesMth(n.c) || usesMth(n.a) || usesMth(n.b);
    return false;
}

export type StampFn = (size: number, X: number, Y: number, random: () => number, out: Float64Array) => number;

export function uses(n: Node, names: string[], fns: string[]): boolean {
    if (n.t === "v") return names.includes(n.name);
    if (n.t === "f") return fns.includes(n.name) || n.args.some(a => uses(a, names, fns));
    if (n.t === "u") return uses(n.a, names, fns);
    if (n.t === "b") return uses(n.a, names, fns) || uses(n.b, names, fns);
    if (n.t === "?") return uses(n.c, names, fns) || uses(n.a, names, fns) || uses(n.b, names, fns);
    return false;
}

export function compileStamp(n: Node, allowed: string[]): StampFn | null {
    const nums: number[] = [];
    const go = (x: Node): string => {
        switch (x.t) {
            case "n": nums.push(x.v); return `N[${nums.length - 1}]`;
            case "v": return allowed.includes(x.name) && /^[a-z0-9_]+$/.test(x.name) ? `v_${x.name}` : "0";
            case "u": return x.op === "-" ? `(-${go(x.a)})` : `(${go(x.a)} === 0 ? 1 : 0)`;
            case "?": return `(${go(x.c)} !== 0 ? ${go(x.a)} : ${go(x.b)})`;
            case "b": {
                const a = go(x.a), b = go(x.b);
                switch (x.op) {
                    case "+": case "-": case "*": case "/": return `(${a} ${x.op} ${b})`;
                    case "<": case "<=": case ">": case ">=": return `(${a} ${x.op} ${b} ? 1 : 0)`;
                    case "==": return `(${a} === ${b} ? 1 : 0)`;
                    case "!=": return `(${a} !== ${b} ? 1 : 0)`;
                    case "&&": return `(${a} !== 0 && ${b} !== 0 ? 1 : 0)`;
                    default: return `(${a} !== 0 || ${b} !== 0 ? 1 : 0)`;
                }
            }
            case "f": {
                const [a, b, d] = x.args.map(go);
                switch (x.name) {
                    case "sin": case "cos": return `M.${x.name}(${a} * RAD)`;
                    case "asin": case "acos": case "atan": return `(M.${x.name}(${a}) / RAD)`;
                    case "atan2": return `(M.atan2(${a}, ${b}) / RAD)`;
                    case "abs": case "sqrt": case "exp": case "floor": case "ceil": case "trunc": return `M.${x.name}(${a})`;
                    case "pow": case "min": case "max": return `M.${x.name}(${a}, ${b})`;
                    case "ln": return `M.log(${a})`;
                    case "round": return `M.floor(${a} + .5)`;
                    case "clamp": return `M.min(M.max(${a}, ${b}), ${d})`;
                    case "lerp": return `LERP(${a}, ${b}, ${d})`;
                    case "mod": return `(${a} % ${b})`;
                    case "random": return `RND(${a}, ${b})`;
                    default: return `RNDI(${a}, ${b})`;
                }
            }
        }
    };
    const body = `"use strict";
return function (size, X, Y, random, out) {
    const v_size = size, v_r = (size - 1) / 2, off = M.floor(v_r);
    let n = 0;
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        const v_x = i - off, v_y = j - off, v_px = X + v_x, v_py = Y + v_y, v_d = M.hypot(i - v_r, j - v_r), v_rand = random();
        const k = ${go(n)};
        if (k > 0 && FIN(k)) { out[n++] = v_x; out[n++] = v_y; out[n++] = M.min(1, k); }
    }
    return n / 3;
};`;
    const lerp = (x: number, y: number, t: number) => x + (y - x) * t;
    const rnd = (x: number, y: number) => x + Math.random() * (y - x);
    const rndi = (x: number, y: number) => Math.floor(x + Math.random() * (y + 1 - x));
    try {
        return new Function("M", "N", "RAD", "LERP", "RND", "RNDI", "FIN", body)(Math, nums, RAD, lerp, rnd, rndi, isFinite) as StampFn;
    } catch {
        return null;
    }
}
