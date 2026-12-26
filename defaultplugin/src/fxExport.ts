import FxMolang from "./fxjava/FxMolang.java";
import FxDef from "./fxjava/FxDef.java";
import FxCore from "./fxjava/FxCore.java";
import FxEffect from "./fxjava/FxEffect.java";
import FxRenderTypes from "./fxjava/FxRenderTypes.java";
import FxRuntime from "./fxjava/FxRuntime.java";
import LegacyEffect from "./fxjava/legacy/FxEffect.java";
import LegacyRuntime from "./fxjava/legacy/FxRuntime.java";
import FxSprites from "./fxjava/legacy/FxSprites.java";
import { exportFile, fileText, NAME, type FxEntry } from "./fxModel";
import type { CodeTarget } from "./codeTarget";
import { preprocess } from "./javaTemplate";

export type FxGen = { name: string, json: string, texture: string | null };

const RUNTIME: Record<string, string> = { FxMolang, FxDef, FxCore, FxEffect, FxRenderTypes, FxRuntime };
const LEGACY: Record<string, string> = { FxMolang, FxDef, FxCore, FxEffect: LegacyEffect, FxRuntime: LegacyRuntime, FxSprites };

function javaFile(dir: string, name: string, src: string, pkg: string, modid: string, target: CodeTarget) {
    return { path: dir + name + ".java", text: preprocess(src, target).replace(/^package [\w.]+;/m, `package ${pkg};`).replaceAll("__MODID__", modid) };
}

export function runtimeFiles(pkg: string, modid: string, target: CodeTarget, root = "src/main/java/") {
    const dir = `${root}${pkg.replaceAll(".", "/")}/`;
    return Object.entries(target.legacyFolders ? LEGACY : RUNTIME).map(([name, src]) => javaFile(dir, name, src, pkg, modid, target));
}

export function legacySpriteFile(pkg: string, target: CodeTarget) {
    return javaFile(`src/main/java/${pkg.replaceAll(".", "/")}/`, "FxSprites", FxSprites, pkg, "", target);
}

export function javaAsset(entry: FxEntry, modid: string, texturePath: string | null) {
    const json: Record<string, unknown> = { ...exportFile(entry, modid, texturePath ? "textures/" + texturePath : null) };
    const sounds = Object.fromEntries(Object.entries(entry.javaSounds ?? {}).filter(([, v]) => v.trim()));
    if (Object.keys(sounds).length) json.vmrm = { sounds };
    return JSON.stringify(json, null, 2) + "\n";
}

export function fxClashes(entries: { kind: string, name: string }[]) {
    const taken = new Set<string>();
    for (const e of entries) if (e.kind === "spec") { taken.add(e.name); taken.add(e.name + "_emitter"); }
    const seen = new Set<string>();
    const out = new Set<string>();
    for (const e of entries) {
        if (e.kind !== "fx") continue;
        if (taken.has(e.name) || seen.has(e.name)) out.add(e.name);
        seen.add(e.name);
    }
    return out;
}

export function fxGens(entries: { kind: string }[], modid: string, texturePath: (id: string) => string | null): FxGen[] {
    const fx = entries.filter((e): e is FxEntry => e.kind === "fx" && NAME.test((e as FxEntry).name));
    const clash = fxClashes(entries as { kind: string, name: string }[]);
    return fx.filter(e => !clash.has(e.name)).map(e => {
        const texture = e.texture ? texturePath(e.texture) : null;
        return { name: e.name, json: javaAsset(e, modid, texture), texture };
    });
}

export function bedrockParticleFiles(entries: { kind: string }[], ns: string, texturePath: (id: string) => string | null) {
    const fx = entries.filter((e): e is FxEntry => e.kind === "fx" && NAME.test((e as FxEntry).name));
    const seen = new Set<string>();
    const out: { path: string, text: string }[] = [];
    for (const e of fx) {
        if (seen.has(e.name)) continue;
        seen.add(e.name);
        const tex = e.texture ? texturePath(e.texture) : null;
        out.push({ path: `particles/${e.name}.json`, text: fileText(exportFile(e, ns, tex ? "textures/" + tex : null)) });
    }
    return out;
}
