import { invoke } from "@tauri-apps/api/core";
import type { ThemeKey } from "vmrm-sdk";
import { createStore } from "./store";

export type Stop = { c: string, p: number };
export type GradientKind = "linear" | "radial" | "conic";
export type Fit = "cover" | "contain" | "stretch" | "tile" | "center";
export type GradientLayer = { type: "gradient", on: boolean, kind: GradientKind, repeat: boolean, angle: number, x: number, y: number, shape: "circle" | "ellipse", stops: Stop[], fixed: boolean };
export type ImageLayer = { type: "image", on: boolean, file: string, w: number, h: number, fit: Fit, x: number, y: number, scale: number, opacity: number, fixed: boolean };
export type Layer = GradientLayer | ImageLayer;
export type RegionId = "window" | "side" | "frame" | "tabs" | "panels";
export type RegionStyle = { layers: Layer[], opacity: number };
export type LookNumber = "opacity" | "lines" | "blur" | "brightness" | "saturate";
export type PanelLook = Record<LookNumber, number> & { effect: string, motion: boolean };
export type ThemeStyle = { regions: Partial<Record<RegionId, RegionStyle>>, panels: Record<string, PanelLook>, glass: number, font: string, css: string };

export const REGIONS: { id: RegionId, base: ThemeKey, label: string }[] = [
    { id: "window", base: "primaryBackground", label: "Window" },
    { id: "side", base: "subBackground", label: "Sidebar" },
    { id: "frame", base: "decorationBackground", label: "Frame" },
    { id: "tabs", base: "subBackground", label: "Tabs" },
    { id: "panels", base: "subBackground", label: "Panels" }
];
export const FITS: Fit[] = ["cover", "contain", "stretch", "tile", "center"];
export const KINDS: GradientKind[] = ["linear", "radial", "conic"];
export const MAX_LAYERS = 8;
export const MAX_STOPS = 16;
const MAX_CSS = 64 * 1024;
export const DEFAULT_GLASS = 60;
export const LOOK_DEFAULT: PanelLook = { opacity: 100, lines: 100, blur: 0, brightness: 100, saturate: 100, effect: "", motion: false };
export const LOOK_RANGE: Record<LookNumber, [number, number]> = { opacity: [0, 100], lines: [0, 100], blur: [0, 40], brightness: [20, 200], saturate: [0, 300] };
const LOOK_KEYS = Object.keys(LOOK_RANGE) as LookNumber[];
const EFFECT_KEY = /^[\w.:-]{1,130}$/;
const PANEL_ID = /^(\*|[\w.:-]{1,80})$/;
export const ALL_PANELS = "*";
const MAX_PANELS = 64;
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/;
const FILE = /^[0-9a-f]{16}$/;

export function emptyStyle(): ThemeStyle {
    return { regions: {}, panels: {}, glass: DEFAULT_GLASS, font: "", css: "" };
}

export function isEmptyStyle(s: ThemeStyle | undefined) {
    return !s || (!s.font.trim() && !s.css.trim() && !Object.keys(s.panels ?? {}).length && Object.values(s.regions).every(r => !r || (!r.layers.length && r.opacity >= 100)));
}

export function isPlainLook(l: PanelLook) {
    return !l.effect && !l.motion && LOOK_KEYS.every(k => l[k] === LOOK_DEFAULT[k]);
}

export const OWN_LOOK = new Set(["bar"]);

export function resolveLook(panels: Record<string, PanelLook> | undefined, id: string) {
    const l = panels?.[id] ?? (OWN_LOOK.has(id) ? undefined : panels?.[ALL_PANELS]);
    return l && !isPlainLook(l) ? l : undefined;
}

export function floatLook(panels: Record<string, PanelLook> | undefined, id: string) {
    const look = resolveLook(panels, id);
    return look && !panels?.[id] ? { ...look, blur: Math.max(look.blur, 12), opacity: Math.max(look.opacity, 40) } : look;
}

export function lineOpacity(l: PanelLook) {
    return Math.round(l.opacity * l.lines) / 100;
}

export function lookFilter(l: PanelLook) {
    return [l.blur ? `blur(${l.blur}px)` : "", l.brightness !== 100 ? `brightness(${l.brightness}%)` : "", l.saturate !== 100 ? `saturate(${l.saturate}%)` : ""].filter(Boolean).join(" ");
}

function sanitizePanels(raw: unknown) {
    const out: Record<string, PanelLook> = {};
    if (!raw || typeof raw !== "object") return out;
    for (const [id, v] of Object.entries(raw as Record<string, unknown>).slice(0, MAX_PANELS)) {
        if (!PANEL_ID.test(id) || !v || typeof v !== "object") continue;
        const r = v as Record<string, unknown>;
        const look = { ...Object.fromEntries(LOOK_KEYS.map(k => [k, num(r[k], LOOK_RANGE[k][0], LOOK_RANGE[k][1], LOOK_DEFAULT[k])])), effect: typeof r.effect === "string" && EFFECT_KEY.test(r.effect) ? r.effect : "", motion: r.motion === true } as PanelLook;
        out[id] = look;
    }
    const all = out[ALL_PANELS] && !isPlainLook(out[ALL_PANELS]);
    for (const id of Object.keys(out)) if (isPlainLook(out[id]) && (id === ALL_PANELS || !all)) delete out[id];
    return out;
}

export function newGradient(base: string): GradientLayer {
    return { type: "gradient", on: true, kind: "linear", repeat: false, angle: 180, x: 50, y: 50, shape: "ellipse", stops: [{ c: base, p: 0 }, { c: "#000000", p: 100 }], fixed: false };
}

export function newImage(file: string, w: number, h: number): ImageLayer {
    return { type: "image", on: true, file, w, h, fit: "cover", x: 50, y: 50, scale: 100, opacity: 100, fixed: true };
}

function num(v: unknown, lo: number, hi: number, d: number) {
    return typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 10) / 10)) : d;
}

function pick<T extends string>(v: unknown, list: readonly T[], d: T): T {
    return list.includes(v as T) ? v as T : d;
}

function sanitizeLayer(raw: unknown): Layer | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const on = r.on !== false;
    const fixed = r.fixed === true;
    if (r.type === "gradient") {
        const stops = Array.isArray(r.stops) ? r.stops.slice(0, MAX_STOPS).flatMap(s => {
            const o = s as Record<string, unknown>;
            return o && typeof o.c === "string" && HEX.test(o.c.toLowerCase()) ? [{ c: o.c.toLowerCase(), p: num(o.p, 0, 100, 0) }] : [];
        }) : [];
        if (stops.length < 2) return null;
        return {
            type: "gradient", on, kind: pick(r.kind, KINDS, "linear"), repeat: r.repeat === true, angle: num(r.angle, 0, 360, 180),
            x: num(r.x, 0, 100, 50), y: num(r.y, 0, 100, 50), shape: r.shape === "circle" ? "circle" : "ellipse", stops, fixed
        };
    }
    if (r.type === "image") {
        if (typeof r.file !== "string" || !FILE.test(r.file)) return null;
        return {
            type: "image", on, file: r.file, w: num(r.w, 1, 65536, 1), h: num(r.h, 1, 65536, 1), fit: pick(r.fit, FITS, "cover"),
            x: num(r.x, 0, 100, 50), y: num(r.y, 0, 100, 50), scale: num(r.scale, 1, 1000, 100), opacity: num(r.opacity, 0, 100, 100), fixed
        };
    }
    return null;
}

export function sanitizeStyle(raw: unknown): ThemeStyle | undefined {
    if (!raw || typeof raw !== "object") return undefined;
    const r = raw as Record<string, unknown>;
    const regions: ThemeStyle["regions"] = {};
    const src = r.regions && typeof r.regions === "object" ? r.regions as Record<string, unknown> : {};
    for (const { id } of REGIONS) {
        const v = src[id] as Record<string, unknown> | undefined;
        if (!v || typeof v !== "object") continue;
        const layers = Array.isArray(v.layers) ? v.layers.slice(0, MAX_LAYERS).map(sanitizeLayer).filter((l): l is Layer => !!l) : [];
        regions[id] = { layers, opacity: id === "window" ? 100 : num(v.opacity, 0, 100, 100) };
    }
    const font = typeof r.font === "string" ? r.font.replace(/[;{}<>\\]/g, "").slice(0, 200) : "";
    const css = typeof r.css === "string" ? r.css.slice(0, MAX_CSS) : "";
    const out = { regions, panels: sanitizePanels(r.panels), glass: num(r.glass, 0, 100, DEFAULT_GLASS), font, css };
    return isEmptyStyle(out) ? undefined : out;
}

export function styleFiles(s: ThemeStyle | undefined) {
    const out = new Set<string>();
    for (const r of Object.values(s?.regions ?? {})) for (const l of r?.layers ?? []) if (l.type === "image") out.add(l.file);
    return [...out];
}

export function safeCss(css: string) {
    return css
        .replace(/@import[^;]*;?/gi, "")
        .replace(/url\(\s*(['"]?)\s*(?!data:|blob:)[^)]*\)/gi, "none")
        .replace(/(?:-webkit-)?image-set\(|\bsrc\(/gi, "none(")
        .replace(/<\/style/gi, "");
}

export function fontValue(font: string) {
    const f = font.trim();
    if (!f) return "";
    if (CSS.supports("font-family", f)) return f;
    const quoted = `"${f.replace(/"/g, "")}"`;
    return CSS.supports("font-family", quoted) ? quoted : "";
}

export function gradientCss(g: GradientLayer) {
    const stops = [...g.stops].sort((a, b) => a.p - b.p).map(s => `${s.c} ${s.p}%`).join(", ");
    const pre = g.repeat ? "repeating-" : "";
    if (g.kind === "linear") return `${pre}linear-gradient(${g.angle}deg, ${stops})`;
    if (g.kind === "radial") return `${pre}radial-gradient(${g.shape} at ${g.x}% ${g.y}%, ${stops})`;
    return `${pre}conic-gradient(from ${g.angle}deg at ${g.x}% ${g.y}%, ${stops})`;
}

export function imageBox(l: ImageLayer) {
    const size = l.fit === "cover" ? "cover" : l.fit === "contain" ? "contain" : l.fit === "stretch" ? "100% 100%"
        : `${Math.max(1, Math.round(l.w * l.scale / 100))}px ${Math.max(1, Math.round(l.h * l.scale / 100))}px`;
    return `${l.x}% ${l.y}% / ${size} ${l.fit === "tile" ? "repeat" : "no-repeat"}`;
}

export function layerCss(l: Layer, base: string, fixed: boolean, url?: string): string[] {
    const att = fixed ? " fixed" : "";
    if (l.type === "gradient") return [gradientCss(l) + att];
    if (!url) return [];
    const box = imageBox(l);
    const img = `url("${url}") ${box}${att}`;
    if (l.opacity >= 100) return [img];
    const mix = `color-mix(in srgb, var(--${base}) ${Math.round(100 - l.opacity)}%, transparent)`;
    return [`linear-gradient(${mix}, ${mix}) ${box}${att}`, img];
}

export function regionCss(id: RegionId, r: RegionStyle | undefined, urls: Record<string, string>, flat = false) {
    const meta = REGIONS.find(x => x.id === id)!;
    if (!r) return "";
    const layers = r.layers.filter(l => l.on).flatMap(l => layerCss(l, meta.base, !flat && (id === "window" || l.fixed), l.type === "image" ? urls[l.file] : undefined));
    const op = id === "window" ? 100 : r.opacity;
    if (!layers.length && op >= 100) return "";
    const color = layers.length ? (op >= 100 ? `var(--${meta.base})` : `color-mix(in srgb, var(--${meta.base}) ${op}%, transparent)`)
        : `color-mix(in srgb, var(--${meta.base}) calc(var(--glass) * ${op / 100}), transparent)`;
    return [...layers, color].join(", ");
}

export const imageUrls = createStore<Record<string, string>>({});
const loading = new Set<string>();

function mimeOf(b: Uint8Array) {
    if (b[0] === 0x89) return "image/png";
    if (b[0] === 0xff) return "image/jpeg";
    if (b[0] === 0x47) return "image/gif";
    return "image/webp";
}

export function adoptImage(id: string, bytes: Uint8Array) {
    if (imageUrls.get()[id]) return imageUrls.get()[id];
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeOf(bytes) }));
    imageUrls.set(m => ({ ...m, [id]: url }));
    return url;
}

export async function imageBytes(id: string) {
    return new Uint8Array(await invoke<ArrayBuffer>("theme_image", { id }));
}

export function requestImages(ids: string[]) {
    for (const id of ids) {
        if (imageUrls.get()[id] || loading.has(id)) continue;
        loading.add(id);
        imageBytes(id).then(b => adoptImage(id, b)).catch(() => { }).finally(() => loading.delete(id));
    }
}

export async function putImage(bytes: Uint8Array) {
    const id = await invoke<string>("theme_image_put", bytes);
    adoptImage(id, bytes);
    return id;
}

export function imageSize(url: string) {
    return new Promise<{ w: number, h: number }>((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve({ w: img.naturalWidth || 1, h: img.naturalHeight || 1 });
        img.onerror = () => reject(new Error("This image cannot be read."));
        img.src = url;
    });
}

export function compileStyle(s: ThemeStyle | undefined, urls: Record<string, string>) {
    const vars: Record<string, string> = {};
    if (!s) return vars;
    for (const { id } of REGIONS) {
        const css = regionCss(id, s.regions[id], urls);
        if (css) vars["paint-" + id] = css;
    }
    if (Object.keys(vars).length) vars.glass = s.glass + "%";
    const font = fontValue(s.font);
    if (font) vars["ui-font"] = font;
    return vars;
}

export function toBase64(bytes: Uint8Array) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(out);
}

export function fromBase64(text: string) {
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
}
