import { YARN, type YarnTable } from "./yarnTables";

const UNIT = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|(?<![\w$])[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/g;
const IMPORT = /^(\s*import\s+)(static\s+)?([\w.$]+)(\s*;?\s*)$/;
const RUNTIME = new Set(["FxCore", "FxDef", "FxEffect", "FxMolang", "FxRenderTypes", "FxRuntime", "FxSprites", "ModParticles", "ModParticleProviders"]);

type Rules = { table: YarnTable, file: Record<string, string> };

const own = (o: Record<string, string>, k: string) => Object.hasOwn(o, k) ? o[k] : undefined;

export function yarnTable(mc: string): YarnTable | null {
    return YARN[mc] ?? null;
}

export function yarnFileClass(path: string) {
    const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.(java|kt)$/, "");
    if (RUNTIME.has(name)) return name;
    if (name.endsWith("Particle")) return "Particle";
    if (name.endsWith("Emitter")) return "Emitter";
    return name;
}

function classIndex(segs: string[]) {
    for (let i = 0; i < segs.length; i++) {
        if (/^[A-Z]/.test(segs[i])) return i >= 2 && segs.slice(0, i).every(s => /^[a-z]/.test(s)) ? i : -1;
    }
    return -1;
}

function chain(segs: string[], ctx: string, start: number, r: Rules, out: string[]) {
    for (let i = start; i < segs.length; i++) {
        const p = segs[i];
        const k = ctx + "|" + p;
        out.push(own(r.file, k) ?? own(r.table.q, k) ?? own(r.table.t, p) ?? p);
        ctx = p;
    }
    return out.join(".");
}

function mapUnit(unit: string, lead: string, r: Rules) {
    const segs = unit.split(".");
    const ci = classIndex(segs);
    if (ci < 0) return chain(segs, lead, 0, r, []);
    const fq = segs.slice(0, ci + 1).join(".");
    return chain(segs, segs[ci], ci + 1, r, [own(r.table.c, fq) ?? fq]);
}

function lead(line: string, offset: number) {
    if (offset > 0 && line[offset - 1] === ".") return ".";
    const ref = /([A-Za-z_$][\w$]*)::$/.exec(line.slice(0, offset));
    return ref ? ref[1] : "";
}

export function toYarn(text: string, table: YarnTable, fileClass: string) {
    const r: Rules = { table, file: Object.hasOwn(table.f, fileClass) ? table.f[fileClass].q : {} };
    return text.split("\n").map(line => {
        const imp = IMPORT.exec(line);
        if (imp) {
            if (!imp[2]) return imp[1] + (own(table.c, imp[3]) ?? imp[3]) + imp[4];
            return imp[1] + imp[2] + mapUnit(imp[3], "", r) + imp[4];
        }
        if (/^\s*package\s/.test(line)) return line;
        return line.replace(UNIT, (m: string, offset: number) => /^["'/]/.test(m) ? m : mapUnit(m, lead(line, offset), r));
    }).join("\n");
}
