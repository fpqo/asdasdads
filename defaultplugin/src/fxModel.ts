import { L } from "./i18n";
export type Json = any;
export type FxFile = { format_version: string, particle_effect: { description: { identifier: string, basic_render_parameters: { material: string, texture: string } }, curves?: Record<string, Json>, events?: Record<string, Json>, components: Record<string, Json> } };
export type FxEntry = { kind: "fx", id: string, name: string, texture: string | null, json: FxFile, javaSounds?: Record<string, string>, previewVars?: string };

export const C = "minecraft:";
export const MATERIALS = ["particles_alpha", "particles_blend", "particles_add", "particles_opaque"];
export const MATERIAL_NAMES: Record<string, string> = { particles_alpha: "Alpha Test", particles_blend: "Blend", particles_add: "Additive", particles_opaque: "Opaque" };
export const RATES = ["emitter_rate_instant", "emitter_rate_steady", "emitter_rate_manual"];
export const LIFETIMES = ["emitter_lifetime_looping", "emitter_lifetime_once", "emitter_lifetime_expression"];
export const SHAPES = ["emitter_shape_point", "emitter_shape_sphere", "emitter_shape_box", "emitter_shape_disc", "emitter_shape_entity_aabb", "emitter_shape_custom"];
export const FACING = ["rotate_xyz", "rotate_y", "lookat_xyz", "lookat_y", "lookat_direction", "direction_x", "direction_y", "direction_z", "emitter_transform_xy", "emitter_transform_xz", "emitter_transform_yz"];
export const EFFECT_TYPES = ["emitter", "emitter_bound", "particle", "particle_with_velocity"];
export const CURVE_TYPES = ["linear", "bezier", "catmull_rom", "bezier_chain"];
export const NAME = /^[a-z0-9_]+$/;

export function stripComments(src: string) {
    let out = "", i = 0, str = false;
    while (i < src.length) {
        const c = src[i];
        if (str) {
            out += c;
            if (c === "\\") { out += src[i + 1] ?? ""; i += 2; continue; }
            if (c === "\"") str = false;
            i++;
            continue;
        }
        if (c === "\"") { str = true; out += c; i++; continue; }
        if (c === "/" && src[i + 1] === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
        if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; continue; }
        out += c;
        i++;
    }
    return out.replace(/,(\s*[}\]])/g, "$1");
}

export function parseFxFile(text: string): FxFile {
    const j = JSON.parse(stripComments(text.replace(/^﻿/, "")));
    const pe = j?.particle_effect;
    if (!pe || typeof pe !== "object") throw new Error(L("particle_effect was not found."));
    pe.description ??= {};
    pe.description.identifier = String(pe.description.identifier ?? "");
    pe.description.basic_render_parameters ??= {};
    pe.description.basic_render_parameters.material = String(pe.description.basic_render_parameters.material ?? "particles_alpha");
    pe.description.basic_render_parameters.texture = String(pe.description.basic_render_parameters.texture ?? "");
    pe.components = pe.components && typeof pe.components === "object" ? pe.components : {};
    return { ...j, format_version: String(j.format_version ?? "1.10.0"), particle_effect: pe };
}

export function comp(j: FxFile, key: string): Json | undefined {
    return j.particle_effect.components[C + key];
}

export function firstOf(j: FxFile, keys: string[]): string | null {
    return keys.find(k => comp(j, k) !== undefined) ?? null;
}

export function edit(entry: FxEntry, fn: (j: FxFile) => void): FxEntry {
    const json = structuredClone(entry.json);
    fn(json);
    return { ...entry, json };
}

export function setComp(j: FxFile, key: string, value: Json | undefined) {
    if (value === undefined) delete j.particle_effect.components[C + key];
    else j.particle_effect.components[C + key] = value;
}

export function switchComp(j: FxFile, group: string[], key: string | null, init: Json = {}) {
    const old = firstOf(j, group);
    const prev = old ? comp(j, old) : undefined;
    for (const k of group) setComp(j, k, undefined);
    if (key) setComp(j, key, prev && typeof prev === "object" && !Array.isArray(prev) ? { ...init, ...pick(prev, Object.keys(init)) } : init);
}

function pick(o: Json, keys: string[]) {
    const out: Json = {};
    for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
    return out;
}

export function getPath(o: Json, path: (string | number)[]): Json {
    let x = o;
    for (const k of path) {
        if (x == null || typeof x !== "object") return undefined;
        x = x[k];
    }
    return x;
}

export function setPath(o: Json, path: (string | number)[], value: Json) {
    let x = o;
    for (let i = 0; i < path.length - 1; i++) {
        const k = path[i];
        if (x[k] == null || typeof x[k] !== "object") x[k] = typeof path[i + 1] === "number" ? [] : {};
        x = x[k];
    }
    const last = path[path.length - 1];
    if (value === undefined) {
        if (Array.isArray(x) && typeof last === "number") x[last] = 0;
        else delete x[last];
    } else x[last] = value;
}

export function exprValue(text: string): Json {
    const t = text.trim();
    if (t === "") return 0;
    if (/^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return parseFloat(t);
    if (t === "true") return true;
    if (t === "false") return false;
    return t;
}

export function exprText(v: Json): string {
    if (v === undefined || v === null) return "";
    if (typeof v === "string") return v;
    return String(v);
}

export function vec3(v: Json, def: Json[] = [0, 0, 0]): Json[] {
    if (Array.isArray(v)) return [v[0] ?? def[0], v[1] ?? def[1], v[2] ?? def[2]];
    if (v === undefined || v === null) return def;
    return [v, v, v];
}

export function vec2(v: Json, def: Json[] = [0, 0]): Json[] {
    if (Array.isArray(v)) return [v[0] ?? def[0], v[1] ?? def[1]];
    if (v === undefined || v === null) return def;
    return [v, v];
}

export function argbHex(r: number, g: number, b: number, a: number) {
    const h = (x: number) => Math.max(0, Math.min(255, Math.round(x * 255))).toString(16).padStart(2, "0");
    return "#" + h(a) + h(r) + h(g) + h(b);
}

export function parseHex(s: string): [number, number, number, number] | null {
    const h = s.replace(/^#/, "");
    if (!/^[0-9a-f]+$/i.test(h)) return null;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
    if (h.length === 6) return [n(0), n(2), n(4), 1];
    if (h.length === 8) return [n(2), n(4), n(6), n(0)];
    return null;
}

export function rgbHex(r: number, g: number, b: number) {
    const h = (x: number) => Math.max(0, Math.min(255, Math.round(x * 255))).toString(16).padStart(2, "0");
    return "#" + h(r) + h(g) + h(b);
}

export type Stop = { t: number, color: Json };

export function gradientStops(g: Json): Stop[] {
    if (Array.isArray(g)) return g.map((c, i) => ({ t: g.length > 1 ? i / (g.length - 1) : 0, color: c }));
    if (g && typeof g === "object") return Object.entries(g).map(([k, c]) => ({ t: parseFloat(k), color: c })).filter(s => Number.isFinite(s.t)).sort((a, b) => a.t - b.t);
    return [];
}

export function stopsObject(stops: Stop[]) {
    const out: Record<string, Json> = {};
    for (const s of [...stops].sort((a, b) => a.t - b.t)) out[s.t.toFixed(2)] = s.color;
    return out;
}

export function eventNames(j: FxFile) {
    return Object.keys(j.particle_effect.events ?? {});
}

export function identifier(ns: string, name: string) {
    return `${ns || "vmrm"}:${name}`;
}

export function exportFile(entry: FxEntry, ns: string, texturePath: string | null): FxFile {
    const json = structuredClone(entry.json);
    json.particle_effect.description.identifier = identifier(ns, entry.name);
    if (texturePath) json.particle_effect.description.basic_render_parameters.texture = texturePath;
    return json;
}

export function fileText(json: FxFile) {
    return JSON.stringify(json, null, 2) + "\n";
}

export function usedEffects(j: FxFile): string[] {
    const out = new Set<string>();
    const walk = (n: Json) => {
        if (!n || typeof n !== "object") return;
        if (Array.isArray(n)) { n.forEach(walk); return; }
        if (n.particle_effect && typeof n.particle_effect.effect === "string") out.add(n.particle_effect.effect);
        for (const k of ["sequence", "randomize"]) if (Array.isArray(n[k])) n[k].forEach(walk);
    };
    Object.values(j.particle_effect.events ?? {}).forEach(walk);
    return [...out];
}

export function renameEffect(j: FxFile, from: string, to: string): FxFile | null {
    const out = structuredClone(j);
    let hit = false;
    const walk = (n: Json) => {
        if (!n || typeof n !== "object") return;
        if (Array.isArray(n)) { n.forEach(walk); return; }
        if (n.particle_effect && n.particle_effect.effect === from) { n.particle_effect.effect = to; hit = true; }
        for (const k of ["sequence", "randomize"]) if (Array.isArray(n[k])) n[k].forEach(walk);
    };
    Object.values(out.particle_effect.events ?? {}).forEach(walk);
    return hit ? out : null;
}

export function renameEffectRefs<T extends { kind: string }>(list: T[], from: string, to: string): T[] {
    if (from === to) return list;
    return list.map(p => {
        if (p.kind !== "fx") return p;
        const e = p as unknown as FxEntry;
        const json = renameEffect(e.json, from, to);
        return json ? { ...p, json } : p;
    });
}

export function soundNames(j: FxFile): string[] {
    const out = new Set<string>();
    const walk = (n: Json) => {
        if (!n || typeof n !== "object") return;
        if (Array.isArray(n)) { n.forEach(walk); return; }
        if (n.sound_effect && typeof n.sound_effect.event_name === "string") out.add(n.sound_effect.event_name);
        for (const k of ["sequence", "randomize"]) if (Array.isArray(n[k])) n[k].forEach(walk);
    };
    Object.values(j.particle_effect.events ?? {}).forEach(walk);
    return [...out];
}
