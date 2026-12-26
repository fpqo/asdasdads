const CONST = /\b([A-Z_][A-Z0-9_]*)\s*=\s*"([a-z0-9_]+)"/g;
const USE = /creativeGroup\s*\(\s*(?:"([a-z0-9_]+)"|([A-Za-z_][\w.]*))\s*,/g;

const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"])\/\/.*$/gm, "$1");

export function groupsIn(files: { name: string, text: string }[]) {
    const consts = new Map<string, string>();
    const local = new Map<string, Map<string, string>>();
    for (const f of files) {
        const cls = f.name.replace(/\.java$/, "");
        const own = new Map<string, string>();
        for (const m of strip(f.text).matchAll(CONST)) {
            own.set(m[1], m[2]);
            consts.set(cls + "." + m[1], m[2]);
        }
        local.set(f.name, own);
    }
    const out = new Set<string>();
    for (const f of files) {
        for (const m of strip(f.text).matchAll(USE)) {
            const v = m[1] ?? (m[2].includes(".") ? consts.get(m[2].split(".").slice(-2).join(".")) : local.get(f.name)!.get(m[2]));
            if (v) out.add(v);
        }
    }
    return [...out].sort();
}

export function mergeGroups(...lists: (string | undefined | null)[][]) {
    return [...new Set(lists.flat().filter((x): x is string => !!x))].sort();
}
