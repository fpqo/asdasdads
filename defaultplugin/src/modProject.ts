import { api } from "./runtime";
import { animationFormat } from "./anim";
import { atLeast, textureFolder } from "./versions";
import { codeReady, codeTarget, sameTarget } from "./codeTarget";
import { L } from "./i18n";

export type Loader = "forge" | "neoforge" | "fabric" | "unknown";

export type ModInfo = {
    folder: string,
    resources: string,
    loader: Loader,
    loaderVersion: string,
    minecraft: string,
    modId: string,
    name: string,
    version: string,
    authors: string,
    description: string,
    license: string,
    group: string,
    pkg: string,
    mainClass: string,
    lang: "java" | "kotlin",
    namespaces: string[],
    manifest: string,
    mappings?: Mappings,
    split?: boolean,
    targets?: ModTarget[],
    active?: string
};

export type Mappings = "official" | "yarn" | "mcp";

export type ModTarget = { name: string, minecraft: string, loader: Loader };

export const LOADER_NAMES: Record<Loader, string> = { forge: "Forge", neoforge: "NeoForge", fabric: "Fabric", unknown: "Mod" };

export function modLimits(version: string, loader?: Loader, targets?: ModTarget[], mappings?: Mappings) {
    const out: string[] = [];
    if (!animationFormat(version, textureFolder(version, "block") + "/x")) out.push("Animation");
    const target = (v: string, l?: Loader) => codeTarget({ loader: l ?? "unknown", minecraft: v, mappings });
    const main = target(version, loader);
    const all = targets?.length ? targets.map(t => target(t.minecraft, t.loader)) : [main];
    if (!codeReady(main) || all.some(t => !codeReady(t) || !sameTarget(t, main))) out.push("Particle Code");
    return out;
}

export function limitNotice(version: string, loader?: Loader, targets?: ModTarget[], mappings?: Mappings) {
    const miss = modLimits(version, loader, targets, mappings);
    if (!miss.length) return null;
    const what = targets && targets.length > 1 ? L("{n} targets", { n: targets.length }) : `${LOADER_NAMES[loader ?? "unknown"]} ${version || "?"}${mappings === "yarn" ? " Yarn" : ""}`;
    return L("{what}: {list} unavailable.", { what, list: miss.map(x => L(x)).join(", ") });
}

const MANIFESTS = ["META-INF/mods.toml", "META-INF/neoforge.mods.toml", "fabric.mod.json", "mcmod.info"];
const MANIFEST_LOADER: Record<string, Loader> = { "META-INF/mods.toml": "forge", "META-INF/neoforge.mods.toml": "neoforge", "fabric.mod.json": "fabric", "mcmod.info": "forge" };

function code(text: string) {
    return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*$/gm, "$1");
}

function prop(props: Record<string, string>, ...keys: string[]) {
    for (const k of keys) {
        const v = clean(props[k]);
        if (v) return v;
    }
    return "";
}

function legacyForge(build: string) {
    const dep = build.match(/net\.minecraftforge:forge:(\d+\.\d+(?:\.\d+)?)-([\w.]+?)(?:-\d+\.\d+(?:\.\d+)?)?['"]/);
    if (dep) return { minecraft: dep[1], forge: dep[2] };
    const block = build.match(/minecraft\s*\{[^}]*?\bversion\s*=\s*['"](\d+\.\d+(?:\.\d+)?)-([\w.]+?)(?:-\d+\.\d+(?:\.\d+)?)?['"]/);
    if (block) return { minecraft: block[1], forge: block[2] };
    return null;
}

function isNeoForge(build: string, manifest: string, deps: string[]) {
    if (manifest === "META-INF/neoforge.mods.toml" || deps.includes("neoforge")) return true;
    return /net\.neoforged:(?:neoforge|forge):|neoForgeVersion|\bneoForge\s*\{|net\.neoforged\.gradle\.userdev|['"]net\.neoforged\.moddev['"]/.test(build);
}

export function mappingsOf(loader: Loader, minecraft: string, build: string, props: Record<string, string>): Mappings {
    const fill = (v: string) => v.replace(/^\$\{?(?:project\.)?([\w.]+)\}?$/, (all, k) => props[k] ?? all).replace(/^(?:project\.)?(\w+)$/, (all, k) => props[k] ?? all);
    if (/net\.fabricmc:yarn|\byarn_mappings\b/.test(build)) return "yarn";
    if (loader === "fabric" || loader === "neoforge") return "official";
    if (!minecraft || atLeast(minecraft, "1.17")) return "official";
    const channel = build.match(/mappings\s+channel\s*:\s*([^,\s]+)/)?.[1];
    if (channel) return /official|parchment/.test(fill(channel.replace(/['"]/g, ""))) ? "official" : "mcp";
    if (/\bmappings\s*=\s*['"](?:snapshot|stable)_/.test(build)) return "mcp";
    if (/officialMojangMappings|channel\s*=\s*['"]official/.test(build)) return "official";
    return "mcp";
}

function mcmodEntry(text: string, props: Record<string, string>) {
    try {
        const j = JSON.parse(bare(expand(text, props)));
        const list = Array.isArray(j) ? j : Array.isArray(j?.modList) ? j.modList : [];
        return (list.find((m: { modid?: unknown }) => clean(m?.modid)) ?? list[0] ?? null) as Record<string, unknown> | null;
    } catch {
        return null;
    }
}

function loaderName(name: string): Loader {
    const n = name.toLowerCase();
    return n.includes("neoforge") ? "neoforge" : n.includes("fabric") ? "fabric" : n.includes("forge") ? "forge" : "unknown";
}

function quoted(list: string) {
    return [...list.matchAll(/"([^"]+)"/g)].map(m => m[1]);
}

async function stonecutter(read: (p: string) => Promise<string | null>) {
    const settings = (await read("settings.gradle.kts")) ?? (await read("settings.gradle")) ?? "";
    if (!/stonecutter/.test(settings)) return null;
    const targets: ModTarget[] = [];
    const add = (name: string, minecraft?: string) => {
        if (targets.some(t => t.name === name)) return;
        targets.push({ name, minecraft: minecraft ?? name.match(/\d+(?:\.\d+)+/)?.[0] ?? "", loader: loaderName(name) });
    };
    for (const m of settings.matchAll(/\b(?:version|vers)\s*\(\s*"([^"]+)"\s*(?:,\s*"([^"]+)")?\s*\)/g)) add(m[1], m[2]);
    for (const m of settings.matchAll(/\bversions\s*\(([^)]*)\)/g)) quoted(m[1]).forEach(v => add(v));
    if (!targets.length) return null;
    const script = (await read("stonecutter.gradle.kts")) ?? (await read("stonecutter.gradle")) ?? "";
    const named = script.match(/stonecutter\s+active\s+"([^"]+)"/)?.[1];
    const file = (await read(".sc_active_version"))?.trim();
    const vcs = settings.match(/vcsVersion\s*=\s*"([^"]+)"/)?.[1];
    const active = [named, file, vcs].find(v => v && targets.some(t => t.name === v)) ?? targets[0].name;
    return { targets, active: targets.find(t => t.name === active)! };
}

function bare(text: string) {
    let out = "", inString = false;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (inString) {
            out += c;
            if (c === "\\") out += text[++i] ?? "";
            else if (c === '"') inString = false;
            continue;
        }
        if (c === '"') { inString = true; out += c; continue; }
        if (c === "$" && text[i + 1] === "{") {
            const end = text.indexOf("}", i);
            if (end > 0) { out += "\u0000"; i = end; continue; }
        }
        out += c;
    }
    return out.replace(/\[\s*\u0000\s*\]/g, "[]").replace(/\u0000/g, "null");
}

function clean(v: unknown) {
    return typeof v === "string" && !v.includes("${") ? v : "";
}

type Table = { name: string, values: Record<string, string> };

export function properties(text: string | null) {
    const out: Record<string, string> = {};
    for (const raw of (text ?? "").split(/\r?\n/)) {
        const line = raw.trim();
        if (!line || line.startsWith("#") || line.startsWith("!")) continue;
        const m = line.match(/^([^=:\s]+)\s*[=:]\s*(.*)$/);
        if (m) out[m[1]] = m[2].trim();
    }
    return out;
}

function expand(v: string, props: Record<string, string>) {
    return v.replace(/\$\{([\w.]+)\}/g, (all, k) => props[k] ?? all);
}

export function toml(text: string | null, props: Record<string, string> = {}): Table[] {
    const tables: Table[] = [{ name: "", values: {} }];
    const lines = (text ?? "").split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.startsWith("#")) continue;
        const head = line.match(/^\[\[?\s*([^\]]+?)\s*\]\]?/);
        if (head) {
            tables.push({ name: head[1], values: {} });
            continue;
        }
        const kv = line.match(/^([\w.-]+|"[^"]+")\s*=\s*(.*)$/);
        if (!kv) continue;
        const key = kv[1].replace(/^"|"$/g, "");
        let value = kv[2];
        if (value.startsWith('"""') || value.startsWith("'''")) {
            const q = value.slice(0, 3);
            let body = value.slice(3);
            while (!body.includes(q) && i + 1 < lines.length) body += "\n" + lines[++i];
            value = body.slice(0, body.indexOf(q)).trim();
        } else if (value.startsWith('"')) {
            const m = value.match(/^"((?:[^"\\]|\\.)*)"/);
            value = m ? m[1].replace(/\\"/g, '"').replace(/\\n/g, "\n") : value;
        } else if (value.startsWith("'")) {
            const m = value.match(/^'([^']*)'/);
            value = m ? m[1] : value;
        } else {
            value = value.replace(/\s+#.*$/, "").trim();
        }
        tables[tables.length - 1].values[key] = expand(value, props);
    }
    return tables;
}

function lowerBound(range: string) {
    if (range.includes("${")) return "";
    const m = range.match(/[[(]?\s*([0-9][\w.-]*)/);
    return m ? m[1] : "";
}

async function walk(folder: string, root: string, limit: number) {
    const files: string[] = [];
    const queue = [root];
    while (queue.length && files.length < limit) {
        const dir = queue.shift()!;
        const list = await api().files.list(folder, dir).catch(() => null);
        if (!list) continue;
        for (const e of list) {
            const path = dir + "/" + e.name;
            if (e.dir) queue.push(path);
            else if (/\.(java|kt)$/.test(e.name)) files.push(path);
        }
    }
    return files;
}

async function findMain(folder: string, roots: string[], hint: string | null) {
    for (const root of roots) {
        const files = await walk(folder, root, 600);
        const ordered = hint ? [...files.filter(f => f.endsWith("/" + hint.split(".").pop() + ".java") || f.endsWith("/" + hint.split(".").pop() + ".kt")), ...files] : files;
        for (const f of ordered.slice(0, 300)) {
            const text = await api().files.readText(folder, f).catch(() => null);
            if (!text) continue;
            const isMain = hint ? new RegExp(`\\b(class|object)\\s+${hint.split(".").pop()}\\b`).test(text) : /@Mod\s*\(/.test(text);
            if (!isMain) continue;
            const pkg = text.match(/^\s*package\s+([\w.]+)/m)?.[1] ?? "";
            const cls = f.split("/").pop()!.replace(/\.(java|kt)$/, "");
            return { pkg, cls: pkg ? pkg + "." + cls : cls, kotlin: f.endsWith(".kt") };
        }
    }
    return null;
}

export async function scanMod(picked: string): Promise<ModInfo | string> {
    const folder = await api().files.modRoot(picked).catch(() => picked);
    const read = (p: string) => api().files.readText(folder, p).catch(() => null);
    const parent = await api().files.gradleRootProperties(folder).catch(() => null);
    const props = { ...properties(parent), ...properties(await read("gradle.properties")) };
    const build = code((await read("build.gradle")) ?? (await read("build.gradle.kts")) ?? "");
    const legacy = legacyForge(build);
    let resources = "src/main/resources/";
    const found: { base: string, name: string, text: string }[] = [];
    for (const base of [resources, "", "src/main/templates/"]) {
        for (const name of MANIFESTS) {
            if (found.some(f => f.name === name)) continue;
            const text = await read(base + name);
            if (text != null) found.push({ base, name, text });
        }
    }
    if (!found.length) return L("mods.toml, neoforge.mods.toml, fabric.mod.json or mcmod.info was not found.");
    if (found[0].base === "") resources = "";
    const sc = await stonecutter(read);
    const pick = (sc && found.find(f => MANIFEST_LOADER[f.name] === sc.active.loader)) || found[0];

    const info: ModInfo = {
        folder, resources, loader: "unknown", loaderVersion: "", minecraft: prop(props, "minecraft_version", "minecraftVersion", "mc_version") || sc?.active.minecraft || legacy?.minecraft || "", modId: prop(props, "mod_id", "modId", "modid"),
        name: prop(props, "mod_name", "modName"), version: prop(props, "mod_version", "modVersion", "version"), authors: prop(props, "mod_authors", "modAuthors"),
        description: prop(props, "mod_description"), license: prop(props, "mod_license"), group: prop(props, "mod_group_id", "maven_group", "modGroup", "group"),
        pkg: "", mainClass: "", lang: "java", namespaces: [], manifest: pick.base + pick.name,
        ...(sc ? { targets: sc.targets, active: sc.active.name } : {})
    };
    if (!info.group) info.group = build.match(/^\s*group\s*=\s*['"]([^'"$]+)['"]/m)?.[1] ?? "";
    let entry: string | null = null;

    if (pick.name === "mcmod.info") {
        const buildVersion = build.match(/^\s*version\s*=\s*['"]([^'"$]+)['"]/m)?.[1] ?? "";
        const m = mcmodEntry(pick.text, { version: buildVersion, mcversion: info.minecraft, ...props });
        if (!m) return L("mcmod.info could not be read.");
        info.loader = "forge";
        info.modId = clean(m.modid) || info.modId;
        info.name = clean(m.name) || info.name;
        info.version = clean(m.version) || info.version || buildVersion;
        info.description = clean(m.description) || info.description;
        info.authors = (Array.isArray(m.authorList) ? m.authorList : Array.isArray(m.authors) ? m.authors : []).filter(clean).join(", ") || info.authors;
        info.minecraft ||= clean(m.mcversion);
        info.loaderVersion = prop(props, "forge_version", "forgeVersion") || legacy?.forge || "";
    } else if (pick.name !== "fabric.mod.json") {
        const tables = toml(pick.text, props);
        const top = tables[0].values;
        const mod = tables.find(t => t.name === "mods")?.values ?? {};
        info.modId = clean(mod.modId) || info.modId;
        info.name = clean(mod.displayName) || info.name;
        info.version = clean(mod.version) || info.version;
        info.authors = clean(mod.authors) || info.authors;
        info.description = (clean(mod.description) || info.description).trim();
        info.license = clean(top.license) || info.license;
        const deps = tables.filter(t => t.name.startsWith("dependencies"));
        const dep = (id: string) => deps.find(t => t.values.modId === id)?.values.versionRange ?? "";
        info.loader = isNeoForge(build, pick.name, deps.map(t => t.values.modId)) ? "neoforge" : "forge";
        info.loaderVersion = (info.loader === "neoforge" ? prop(props, "neo_version", "neoforge_version", "forge_version") : prop(props, "forge_version")) || legacy?.forge || lowerBound(dep(info.loader === "neoforge" && !dep("neoforge") ? "forge" : info.loader));
        if (!info.minecraft) info.minecraft = lowerBound(dep("minecraft"));
        if (top.modLoader === "kotlinforforge") info.lang = "kotlin";
    } else {
        info.loader = "fabric";
        try {
            const j = JSON.parse(bare(expand(pick.text, props)));
            info.modId = clean(j.id) || info.modId;
            info.name = clean(j.name) || info.name;
            info.version = clean(j.version) || info.version;
            info.authors = (j.authors ?? []).map((a: string | { name: string }) => typeof a === "string" ? a : a?.name).filter(clean).join(", ") || info.authors;
            info.description = clean(j.description) || info.description;
            info.license = Array.isArray(j.license) ? j.license.filter(clean).join(", ") : clean(j.license) || info.license;
            info.minecraft ||= lowerBound(String(j.depends?.minecraft ?? "").replace(/^[~^>=<\s]+/, ""));
            const main = j.entrypoints?.main?.[0];
            entry = typeof main === "string" ? main : main?.value ?? null;
            if (j.depends?.["fabric-language-kotlin"]) info.lang = "kotlin";
        } catch {
            return L("fabric.mod.json could not be read.");
        }
        info.loaderVersion = clean(props.loader_version);
    }
    if (sc && sc.active.loader !== "unknown") info.loader = sc.active.loader;

    if (/org\.jetbrains\.kotlin|kotlin\s*\(/.test(build)) info.lang = "kotlin";
    if (/\bsplitEnvironmentSourceSets\s*\(/.test(build)) info.split = true;
    const roots = ["src/main/java", "src/main/kotlin"];
    const main = await findMain(folder, roots, entry && entry.includes(".") ? entry.split("::")[0] : null);
    if (main) {
        info.pkg = main.pkg;
        info.mainClass = main.cls;
        if (main.kotlin) info.lang = "kotlin";
    }
    if (!info.pkg) info.pkg = info.group;
    const assets = await api().files.list(folder, resources + "assets").catch(() => null);
    info.namespaces = (assets ?? []).filter(e => e.dir).map(e => e.name);
    if (info.minecraft.includes("${")) info.minecraft = "";
    if (info.loaderVersion.includes("${")) info.loaderVersion = "";
    if (!info.modId && info.namespaces.length === 1) info.modId = info.namespaces[0];
    info.mappings = mappingsOf(info.loader, info.minecraft, build, props);
    if (!info.modId) return L("mod_id was not found.");
    return info;
}
