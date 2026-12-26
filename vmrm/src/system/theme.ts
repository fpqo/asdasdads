import type { Theme, ThemeKey } from "vmrm-sdk";
import { emit, themes, type Owned } from "./plugin/loader";
import { settings } from "./settings";
import { createStore } from "./store";
import { compileStyle, DEFAULT_GLASS, imageUrls, requestImages, safeCss, styleFiles, type ThemeStyle } from "./themeStyle";

export const THEME_KEYS: ThemeKey[] = [
    "primaryBackground", "subBackground", "subSubBackground", "decorationBackground",
    "chosenWindowButtonBackground", "accent", "danger", "primaryBorder", "subBorder",
    "primaryText", "subText", "darkText", "stressText", "windowButtonIcon"
];

const KEYS = THEME_KEYS;
export const CUSTOM = "custom:";
export type ThemeDraft = { properties: Record<string, string>, style?: ThemeStyle };
export const themeDraft = createStore<ThemeDraft | null>(null);
export const activeStyle = createStore<ThemeStyle | undefined>(undefined);

export function allThemes(): (Owned<Theme> & { style?: ThemeStyle })[] {
    const custom = settings.get().customThemes.map(t => ({ id: t.id, key: CUSTOM + t.id, plugin: "custom", name: t.name, properties: t.properties, style: t.style }));
    return [...themes.get(), ...custom];
}

export function fullTheme(properties: Record<string, string>) {
    return Object.fromEntries(KEYS.map(k => [k, properties[k] || base[k] || ""]));
}

let base: Record<string, string> = {};
let applied: string[] = [];
let current: string | null = null;

export function themePreview(properties: Record<string, string>) {
    return { ...base, ...properties };
}

function isLight(color: string | undefined) {
    if (!color) return false;
    const probe = document.createElement("div");
    probe.style.color = color;
    document.body.appendChild(probe);
    const m = getComputedStyle(probe).color.match(/[\d.]+/g);
    probe.remove();
    if (!m || m.length < 3) return false;
    const [r, g, b] = m.map(Number);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.5;
}

export function applyTheme() {
    const list = allThemes();
    const found = list.find(t => t.key === settings.get().theme) ?? list[0];
    const root = document.documentElement.style;
    applied.forEach(k => root.removeProperty(k));
    applied = [];
    if (!found) return;
    const draft = themeDraft.get();
    const theme = draft ? { ...found, properties: { ...found.properties, ...draft.properties }, style: draft.style } : found;
    const style = "style" in theme ? theme.style : undefined;
    if (activeStyle.get() !== style) activeStyle.set(style);
    requestImages(styleFiles(style));
    const vars: Record<string, string> = { ...theme.properties, ...compileStyle(style, imageUrls.get()) };
    if (vars["paint-window"]) vars["window-fill"] = "transparent";
    if (Object.keys(vars).some(k => k.startsWith("paint-"))) {
        vars.glass ??= DEFAULT_GLASS + "%";
        const g = Math.min(100, Math.max(0, parseFloat(vars.glass) || 0));
        vars.veil ??= Math.round(g * g / 100) + "%";
    } else {
        delete vars.glass;
        delete vars.veil;
    }
    for (const [k, v] of Object.entries(vars)) {
        if (typeof v !== "string" || !/^[a-zA-Z][\w-]*$/.test(k)) continue;
        root.setProperty("--" + k, v);
        applied.push("--" + k);
    }
    themeCss(vars["ui-font"], style?.css ?? "");
    document.documentElement.toggleAttribute("data-light", isLight(theme.properties.primaryBackground));
    try {
        localStorage.setItem("vmrm.themeBoot", JSON.stringify(Object.fromEntries(KEYS.flatMap(k => typeof found.properties[k] === "string" ? [[k, found.properties[k]]] : []))));
    } catch { }
    if (current !== theme.key) {
        current = theme.key;
        emit("themeChanged", { theme: theme.key });
    }
}

function themeCss(font: string | undefined, css: string) {
    let el = document.getElementById("vmrm-theme-css") as HTMLStyleElement | null;
    const text = (font ? "body, input, textarea, select, button { font-family: var(--ui-font); }\n" : "") + safeCss(css);
    if (!text.trim()) { el?.remove(); return; }
    if (!el) {
        el = document.createElement("style");
        el.id = "vmrm-theme-css";
    }
    if (el !== document.head.lastElementChild) document.head.appendChild(el);
    if (el.textContent !== text) el.textContent = text;
}

export function watchTheme() {
    for (const k of KEYS) document.documentElement.style.removeProperty("--" + k);
    const style = getComputedStyle(document.documentElement);
    base = Object.fromEntries(KEYS.map(k => [k, style.getPropertyValue("--" + k).trim()]));
    applyTheme();
    settings.subscribe(applyTheme);
    themes.subscribe(applyTheme);
    themeDraft.subscribe(applyTheme);
    imageUrls.subscribe(applyTheme);
}
