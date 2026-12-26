import type { Loader, Mappings } from "./modProject";
import { yarnTable } from "./yarnNames";

export type Api = "forge" | "neoforge" | "fabric";

export type CodeTarget = {
    loader: Exclude<Loader, "unknown">,
    api: Api,
    mc: string,
    mappings: Mappings,
    legacyFolders: boolean
};

const VERSIONS: Record<Api, string[]> = {
    forge: ["1.7.10", "1.12.2", "1.16.5", "1.18.2", "1.19.2", "1.20.1", "1.21.1", "1.21.11", "26.1.2", "26.2", "26.3"],
    neoforge: ["1.20.1", "1.21.1", "1.21.11", "26.1.2", "26.2", "26.3"],
    fabric: ["1.16.5", "1.18.2", "1.19.2", "1.20.1", "1.21.1", "1.21.11", "26.1.2", "26.2", "26.3"]
};

export const CODE_VERSIONS = VERSIONS;

function mappingsOk(api: Api, mc: string, mappings: Mappings) {
    if (mc === "1.7.10" || mc === "1.12.2") return mappings === "mcp";
    if (mappings === "mcp") return false;
    if (mappings === "yarn") return api === "fabric" && !mc.startsWith("26.");
    return true;
}

export function codeTarget(info: { loader: Loader, minecraft: string, mappings?: Mappings }): CodeTarget | null {
    if (info.loader === "unknown") return null;
    const mc = info.minecraft;
    const api: Api = info.loader === "neoforge" && mc === "1.20.1" ? "forge" : info.loader;
    const mappings = info.mappings ?? "official";
    if (!VERSIONS[info.loader].includes(mc)) return null;
    if (!mappingsOk(api, mc, mappings)) return null;
    return { loader: info.loader, api, mc, mappings, legacyFolders: mc === "1.7.10" || mc === "1.12.2" };
}

export function codeReady(t: CodeTarget | null): t is CodeTarget {
    return !!t && (t.mappings !== "yarn" || !!yarnTable(t.mc));
}

export function sameTarget(a: CodeTarget | null, b: CodeTarget | null) {
    return !!a && !!b && a.api === b.api && a.mc === b.mc && a.mappings === b.mappings;
}
