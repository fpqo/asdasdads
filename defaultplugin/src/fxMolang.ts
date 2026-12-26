import { L } from "./i18n";
export type Curve = { type: string, input: Prog, range: Prog, nodes: number[] | ChainKey[] };
export type ChainKey = { t: number, left: number, right: number, ls: number, rs: number };

export type Scope = {
    vars: Map<string, number>,
    parent: Scope | null,
    temps: Map<string, number>,
    ctx: Map<string, number>,
    curves: Map<string, Curve> | null,
    rand: () => number,
    query: (name: string, args: number[]) => number
};

export type Frame = { flow: number, ret: number };
type X = (s: Scope, f: Frame) => number;
export type Prog = (s: Scope) => number;

type Tok = { k: "num" | "id" | "op" | "str", v: string, n?: number };

const OPS = ["??", "<=", ">=", "==", "!=", "&&", "||", "->"];

function lex(src: string): Tok[] {
    const out: Tok[] = [];
    let i = 0;
    while (i < src.length) {
        const c = src[i];
        if (/\s/.test(c)) { i++; continue; }
        const rest = src.slice(i);
        const num = rest.match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?f?/i);
        if (num) {
            out.push({ k: "num", v: num[0], n: parseFloat(num[0].replace(/f$/i, "")) });
            i += num[0].length;
            continue;
        }
        const id = rest.match(/^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)*/i);
        if (id) {
            out.push({ k: "id", v: id[0].toLowerCase() });
            i += id[0].length;
            continue;
        }
        if (c === "'") {
            const end = src.indexOf("'", i + 1);
            if (end < 0) throw new Error(L("Unclosed string"));
            out.push({ k: "str", v: src.slice(i + 1, end) });
            i = end + 1;
            continue;
        }
        const two = src.slice(i, i + 2);
        if (OPS.includes(two)) { out.push({ k: "op", v: two }); i += 2; continue; }
        if ("+-*/()<>!?:,;={}[]".includes(c)) { out.push({ k: "op", v: c }); i++; continue; }
        throw new Error(L("Unexpected \"{v}\"", { v: c }));
    }
    return out;
}

const RAD = Math.PI / 180;

function easeOutBounce(t: number) {
    const n = 7.5625, d = 2.75;
    if (t < 1 / d) return n * t * t;
    if (t < 2 / d) { t -= 1.5 / d; return n * t * t + .75; }
    if (t < 2.5 / d) { t -= 2.25 / d; return n * t * t + .9375; }
    t -= 2.625 / d;
    return n * t * t + .984375;
}

const EASE_IN: Record<string, (t: number) => number> = {
    quad: t => t * t,
    cubic: t => t * t * t,
    quart: t => t * t * t * t,
    quint: t => t * t * t * t * t,
    sine: t => 1 - Math.cos(t * Math.PI / 2),
    expo: t => t === 0 ? 0 : Math.pow(2, 10 * t - 10),
    circ: t => 1 - Math.sqrt(1 - t * t),
    back: t => 2.70158 * t * t * t - 1.70158 * t * t,
    elastic: t => t === 0 ? 0 : t === 1 ? 1 : -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 10.75) * (2 * Math.PI / 3)),
    bounce: t => 1 - easeOutBounce(1 - t)
};

export function ease(name: string, t: number) {
    const m = name.match(/^ease_(in|out|in_out)_([a-z]+)$/);
    const f = m && EASE_IN[m[2]];
    if (!f) return t;
    if (m[1] === "in") return f(t);
    if (m[1] === "out") return 1 - f(1 - t);
    return t < .5 ? f(2 * t) / 2 : 1 - f(2 - 2 * t) / 2;
}

export const EASES = Object.keys(EASE_IN).flatMap(k => ["in", "out", "in_out"].map(m => `ease_${m}_${k}`));

const ARITY: Record<string, number> = {
    abs: 1, acos: 1, asin: 1, atan: 1, atan2: 2, ceil: 1, clamp: 3, cos: 1, die_roll: 3, die_roll_integer: 3, exp: 1, floor: 1,
    hermite_blend: 1, lerp: 3, lerprotate: 3, ln: 1, max: 2, min: 2, min_angle: 1, mod: 2, pow: 2, random: 2, random_integer: 2,
    round: 1, sin: 1, sqrt: 1, trunc: 1, sign: 1, copy_sign: 2, inverse_lerp: 3,
    ...Object.fromEntries(EASES.map(e => [e, 3]))
};

export const MATH_FUNCTIONS = Object.keys(ARITY);

function minAngle(a: number) {
    a = ((a + 180) % 360 + 360) % 360 - 180;
    return a;
}

function mathCall(name: string, a: X[], s: Scope, f: Frame): number {
    const v = (i: number) => a[i](s, f);
    switch (name) {
        case "abs": return Math.abs(v(0));
        case "acos": return Math.acos(v(0)) / RAD;
        case "asin": return Math.asin(v(0)) / RAD;
        case "atan": return Math.atan(v(0)) / RAD;
        case "atan2": return Math.atan2(v(0), v(1)) / RAD;
        case "ceil": return Math.ceil(v(0));
        case "clamp": return Math.min(Math.max(v(0), v(1)), v(2));
        case "cos": return Math.cos(v(0) * RAD);
        case "die_roll": { const n = v(0), lo = v(1), hi = v(2); let t = 0; for (let i = 0; i < n; i++) t += lo + s.rand() * (hi - lo); return t; }
        case "die_roll_integer": { const n = v(0), lo = Math.round(v(1)), hi = Math.round(v(2)); let t = 0; for (let i = 0; i < n; i++) t += lo + Math.floor(s.rand() * (hi - lo + 1)); return t; }
        case "exp": return Math.exp(v(0));
        case "floor": return Math.floor(v(0));
        case "hermite_blend": { const t = v(0); return 3 * t * t - 2 * t * t * t; }
        case "lerp": { const x = v(0), y = v(1); return x + (y - x) * v(2); }
        case "lerprotate": { const x = v(0), y = v(1), t = v(2); return x + minAngle(y - x) * t; }
        case "ln": return Math.log(v(0));
        case "max": return Math.max(v(0), v(1));
        case "min": return Math.min(v(0), v(1));
        case "min_angle": return minAngle(v(0));
        case "mod": return v(0) % v(1);
        case "pow": return Math.pow(v(0), v(1));
        case "random": { const x = v(0), y = v(1); return x + s.rand() * (y - x); }
        case "random_integer": { const x = Math.round(v(0)), y = Math.round(v(1)); return x + Math.floor(s.rand() * (y - x + 1)); }
        case "round": return Math.round(v(0));
        case "sin": return Math.sin(v(0) * RAD);
        case "sqrt": return Math.sqrt(v(0));
        case "trunc": return Math.trunc(v(0));
        case "sign": { const x = v(0); return x > 0 ? 1 : x < 0 ? -1 : 0; }
        case "copy_sign": { const x = Math.abs(v(0)), y = v(1); return y < 0 || Object.is(y, -0) ? -x : x; }
        case "inverse_lerp": { const x = v(0), y = v(1), t = v(2); return y === x ? 0 : (t - x) / (y - x); }
        default: { const x = v(0), y = v(1); return x + (y - x) * ease(name, v(2)); }
    }
}

type Ref = { space: "v" | "t" | "c", key: string };

function refOf(id: string): Ref | null {
    const m = id.match(/^(v|variable|t|temp|c|context)\.(.+)$/);
    if (!m) return null;
    const space = m[1][0] as Ref["space"];
    return { space, key: m[2] };
}

function has(map: Map<string, number>, key: string) {
    if (map.has(key)) return true;
    const p = key + ".";
    for (const k of map.keys()) if (k.startsWith(p)) return true;
    return false;
}

export function readVar(s: Scope, key: string): number {
    const c = s.curves?.get(key);
    if (c) return evalCurve(c, s);
    for (let x: Scope | null = s; x; x = x.parent) {
        const v = x.vars.get(key);
        if (v !== undefined) return v;
    }
    return 0;
}

function defined(s: Scope, r: Ref) {
    if (r.space === "t") return has(s.temps, r.key);
    if (r.space === "c") return has(s.ctx, r.key);
    if (s.curves?.has(r.key)) return true;
    for (let x: Scope | null = s; x; x = x.parent) if (has(x.vars, r.key)) return true;
    return false;
}

function read(r: Ref): X {
    const k = r.key;
    if (r.space === "t") return s => s.temps.get(k) ?? 0;
    if (r.space === "c") return s => s.ctx.get(k) ?? 0;
    return s => readVar(s, k);
}

function write(r: Ref, val: X): X {
    const k = r.key;
    if (r.space === "t") return (s, f) => { const v = val(s, f); s.temps.set(k, v); return v; };
    if (r.space === "c") return (s, f) => { const v = val(s, f); s.ctx.set(k, v); return v; };
    return (s, f) => { const v = val(s, f); s.vars.set(k, v); return v; };
}

function truthy(v: number) {
    return v !== 0 && !Number.isNaN(v);
}

class Parser {
    p = 0;
    constructor(public toks: Tok[]) { }
    peek() { return this.toks[this.p]; }
    is(v: string) { const t = this.peek(); return !!t && t.k === "op" && t.v === v; }
    eat(v: string) { if (!this.is(v)) throw new Error(L("Expected \"{v}\"", { v: v })); this.p++; }

    statements(end: string | null): { list: X[], simple: boolean } {
        const list: X[] = [];
        let semis = 0;
        while (this.peek() && !(end && this.is(end))) {
            if (this.is(";")) { this.p++; semis++; continue; }
            list.push(this.statement());
            if (this.peek() && !(end && this.is(end))) { this.eat(";"); semis++; }
        }
        return { list, simple: semis === 0 && list.length === 1 };
    }

    statement(): X {
        const t = this.peek();
        if (t.k === "id") {
            if (t.v === "return") { this.p++; const e = this.expr(); return (s, f) => { const v = e(s, f); if (!f.flow) { f.flow = 3; f.ret = v; } return v; }; }
            if (t.v === "break") { this.p++; return (_s, f) => { f.flow = 1; return 0; }; }
            if (t.v === "continue") { this.p++; return (_s, f) => { f.flow = 2; return 0; }; }
            if (t.v === "loop" && this.toks[this.p + 1]?.v === "(") {
                this.p += 2;
                const n = this.expr();
                this.eat(",");
                const body = this.expr();
                this.eat(")");
                return (s, f) => {
                    const count = Math.min(1024, Math.max(0, Math.round(n(s, f))));
                    for (let i = 0; i < count; i++) {
                        body(s, f);
                        if (f.flow === 1) { f.flow = 0; break; }
                        if (f.flow === 2) { f.flow = 0; continue; }
                        if (f.flow === 3) break;
                    }
                    return 0;
                };
            }
            const r = refOf(t.v);
            if (r && this.toks[this.p + 1]?.k === "op" && this.toks[this.p + 1].v === "=") {
                this.p += 2;
                return write(r, this.expr());
            }
        }
        return this.expr();
    }

    block(): X {
        this.eat("{");
        const { list } = this.statements("}");
        this.eat("}");
        return (s, f) => {
            for (const x of list) {
                x(s, f);
                if (f.flow) break;
            }
            return 0;
        };
    }

    expr(): X { return this.coalesce(); }

    coalesce(): X {
        const at = this.p, start = this.peek();
        const a = this.ternary();
        if (!this.is("??")) return a;
        const r = start?.k === "id" && this.p === at + 1 ? refOf(start.v) : null;
        this.p++;
        const b = this.coalesce();
        if (!r) return a;
        return (s, f) => defined(s, r) ? a(s, f) : b(s, f);
    }

    ternary(): X {
        const c = this.or();
        if (!this.is("?")) return c;
        this.p++;
        const a = this.ternary();
        if (!this.is(":")) return (s, f) => truthy(c(s, f)) ? a(s, f) : 0;
        this.p++;
        const b = this.ternary();
        return (s, f) => truthy(c(s, f)) ? a(s, f) : b(s, f);
    }

    level(next: () => X, ops: string[], make: (op: string, a: X, b: X) => X): () => X {
        return () => {
            let a = next();
            for (let t = this.peek(); t?.k === "op" && ops.includes(t.v); t = this.peek()) {
                this.p++;
                a = make(t.v, a, next());
            }
            return a;
        };
    }

    or = this.level(() => this.and(), ["||"], (_o, a, b) => (s, f) => truthy(a(s, f)) || truthy(b(s, f)) ? 1 : 0);
    and = this.level(() => this.eq(), ["&&"], (_o, a, b) => (s, f) => truthy(a(s, f)) && truthy(b(s, f)) ? 1 : 0);
    eq = this.level(() => this.cmp(), ["==", "!="], (o, a, b) => o === "==" ? (s, f) => a(s, f) === b(s, f) ? 1 : 0 : (s, f) => a(s, f) !== b(s, f) ? 1 : 0);
    cmp = this.level(() => this.add(), ["<", "<=", ">", ">="], (o, a, b) => {
        if (o === "<") return (s, f) => a(s, f) < b(s, f) ? 1 : 0;
        if (o === "<=") return (s, f) => a(s, f) <= b(s, f) ? 1 : 0;
        if (o === ">") return (s, f) => a(s, f) > b(s, f) ? 1 : 0;
        return (s, f) => a(s, f) >= b(s, f) ? 1 : 0;
    });
    add = this.level(() => this.mul(), ["+", "-"], (o, a, b) => o === "+" ? (s, f) => a(s, f) + b(s, f) : (s, f) => a(s, f) - b(s, f));
    mul = this.level(() => this.unary(), ["*", "/"], (o, a, b) => o === "*" ? (s, f) => a(s, f) * b(s, f) : (s, f) => a(s, f) / b(s, f));

    unary(): X {
        if (this.is("-")) { this.p++; const a = this.unary(); return (s, f) => -a(s, f); }
        if (this.is("!")) { this.p++; const a = this.unary(); return (s, f) => truthy(a(s, f)) ? 0 : 1; }
        if (this.is("+")) { this.p++; return this.unary(); }
        return this.primary();
    }

    args(): X[] {
        const out: X[] = [];
        if (!this.is("(")) return out;
        this.p++;
        if (!this.is(")")) {
            out.push(this.expr());
            while (this.is(",")) { this.p++; out.push(this.expr()); }
        }
        this.eat(")");
        return out;
    }

    primary(): X {
        const t = this.peek();
        if (!t) throw new Error(L("Unexpected end"));
        if (t.k === "num") { this.p++; const v = t.n!; return () => v; }
        if (t.k === "str") { this.p++; return () => 0; }
        if (t.k === "op" && t.v === "(") { this.p++; const e = this.expr(); this.eat(")"); return e; }
        if (t.k === "op" && t.v === "{") return this.block();
        if (t.k !== "id") throw new Error(L("Unexpected \"{v}\"", { v: t.v }));
        this.p++;
        const id = t.v;
        if (id === "break") return (_s, f) => { f.flow = 1; return 0; };
        if (id === "continue") return (_s, f) => { f.flow = 2; return 0; };
        if (id === "true") return () => 1;
        if (id === "false") return () => 0;
        const m = id.match(/^math\.(.+)$/);
        if (m) {
            if (m[1] === "pi") return () => Math.PI;
            const name = m[1];
            if (!(name in ARITY)) throw new Error(L("Unknown function math.{name}", { name }));
            const a = this.args();
            if (a.length !== ARITY[name]) throw new Error(L("math.{name} takes {n}", { name, n: ARITY[name] }));
            return (s, f) => mathCall(name, a, s, f);
        }
        const q = id.match(/^(q|query)\.(.+)$/);
        if (q) {
            const name = q[2];
            const a = this.args();
            return (s, f) => s.query(name, a.map(x => x(s, f)));
        }
        const r = refOf(id);
        if (r) return read(r);
        throw new Error(L("Unknown \"{v}\"", { v: id }));
    }
}

const cache = new Map<string, Prog>();

function build(src: string): Prog {
    const text = src.trim();
    if (!text) return () => 0;
    const p = new Parser(lex(text));
    const { list, simple } = p.statements(null);
    if (p.peek()) throw new Error(L("Unexpected \"{v}\"", { v: p.peek().v }));
    if (simple) {
        const x = list[0];
        return s => { s.temps.clear(); const f = { flow: 0, ret: 0 }; const v = x(s, f); return f.flow === 3 ? f.ret : v; };
    }
    return s => {
        s.temps.clear();
        const f = { flow: 0, ret: 0 };
        for (const x of list) {
            x(s, f);
            if (f.flow === 3) return f.ret;
            if (f.flow) break;
        }
        return 0;
    };
}

export function prog(src: unknown): Prog {
    if (typeof src === "number") return () => src;
    if (typeof src === "boolean") return src ? () => 1 : () => 0;
    if (typeof src !== "string") return () => 0;
    let p = cache.get(src);
    if (!p) {
        try {
            p = build(src);
        } catch {
            p = () => 0;
        }
        if (cache.size > 4000) cache.clear();
        cache.set(src, p);
    }
    return p;
}

export function molangError(src: unknown): string | null {
    if (typeof src === "number" || typeof src === "boolean" || src == null) return null;
    if (typeof src !== "string") return L("Not an expression");
    try {
        build(src);
        return null;
    } catch (e) {
        return (e as Error).message;
    }
}

export function newScope(parent: Scope | null, rand: () => number = Math.random, curves: Map<string, Curve> | null = parent?.curves ?? null): Scope {
    return { vars: new Map(), parent, temps: new Map(), ctx: new Map(), curves, rand, query: parent?.query ?? (() => 0) };
}

function clamp01(t: number) {
    return t < 0 ? 0 : t > 1 ? 1 : Number.isNaN(t) ? 0 : t;
}

export function evalCurve(c: Curve, s: Scope): number {
    const range = c.range(s);
    const t = clamp01(range === 0 ? 0 : c.input(s) / range);
    if (c.type === "bezier_chain") {
        const keys = c.nodes as ChainKey[];
        if (!keys.length) return 0;
        if (t <= keys[0].t) return keys[0].left;
        for (let i = 1; i < keys.length; i++) {
            const a = keys[i - 1], b = keys[i];
            if (t <= b.t) {
                const span = b.t - a.t;
                if (span <= 0) return b.left;
                const u = (t - a.t) / span;
                const p0 = a.right, p3 = b.left;
                const p1 = p0 + a.rs * span / 3, p2 = p3 - b.ls * span / 3;
                const w = 1 - u;
                return w * w * w * p0 + 3 * w * w * u * p1 + 3 * w * u * u * p2 + u * u * u * p3;
            }
        }
        return keys[keys.length - 1].right;
    }
    const n = c.nodes as number[];
    if (!n.length) return 0;
    if (c.type === "bezier") {
        const [p0 = 0, p1 = p0, p2 = p1, p3 = p2] = n;
        const w = 1 - t;
        return w * w * w * p0 + 3 * w * w * t * p1 + 3 * w * t * t * p2 + t * t * t * p3;
    }
    if (c.type === "catmull_rom") {
        if (n.length < 4) return n[Math.min(n.length - 1, 1)] ?? 0;
        const segs = n.length - 3;
        const x = t * segs;
        const i = Math.min(segs - 1, Math.floor(x));
        const u = x - i;
        const p0 = n[i], p1 = n[i + 1], p2 = n[i + 2], p3 = n[i + 3];
        return .5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);
    }
    if (n.length === 1) return n[0];
    const x = t * (n.length - 1);
    const i = Math.min(n.length - 2, Math.floor(x));
    return n[i] + (n[i + 1] - n[i]) * (x - i);
}
