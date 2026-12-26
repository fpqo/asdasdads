import { exists, readTextFile } from "@tauri-apps/plugin-fs";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { invoke } from "@tauri-apps/api/core";
import { LANG } from "vmrm-sdk/shared";
import { createStore, errorText, showNotice } from "./store";
import { notifySettingsChanged } from "./windows";
import { sanitizeStyle, type ThemeStyle } from "./themeStyle";

export type CustomTheme = { id: string, name: string, properties: Record<string, string>, style?: ThemeStyle };

export type Settings = {
    theme: string,
    customThemes: CustomTheme[],
    disabledPlugins: string[],
    keys: Record<string, string[]>,
    keyLayout: "auto" | "us" | "jis",
    language: string
};

const defaults: Settings = {
    theme: "vmrm.default:dark",
    customThemes: [],
    disabledPlugins: [],
    keys: {},
    keyLayout: "auto",
    language: "auto"
};

export const settings = createStore<Settings>(defaults);

let path = "";

function sanitizeKeys(raw: unknown) {
    const out: Record<string, string[]> = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
        if (Array.isArray(v)) out[k] = v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 64).slice(0, 16);
    }
    return out;
}

let legacy: Record<string, Record<string, "toggle" | "hold">> | null = null;

export function legacyKeyModes() {
    const l = legacy;
    legacy = null;
    return l;
}

function sanitizeModes(raw: unknown) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const out: Record<string, Record<string, "toggle" | "hold">> = {};
    for (const [id, v] of Object.entries(raw)) {
        if (!v || typeof v !== "object" || Array.isArray(v)) continue;
        const m: Record<string, "toggle" | "hold"> = {};
        for (const [b, mode] of Object.entries(v)) if ((mode === "toggle" || mode === "hold") && b.length < 64) m[b] = mode;
        out[id] = m;
    }
    return out;
}

function sanitizeThemes(raw: unknown): CustomTheme[] {
    if (!Array.isArray(raw)) return [];
    const out: CustomTheme[] = [];
    for (const t of raw.slice(0, 64)) {
        if (!t || typeof t !== "object" || typeof t.id !== "string" || !/^[\w-]{1,40}$/.test(t.id)) continue;
        const props: Record<string, string> = {};
        if (t.properties && typeof t.properties === "object") {
            for (const [k, v] of Object.entries(t.properties)) if (/^[a-zA-Z][\w-]{0,40}$/.test(k) && typeof v === "string" && v.length < 64) props[k] = v;
        }
        const style = sanitizeStyle(t.style);
        out.push({ id: t.id, name: typeof t.name === "string" ? t.name.slice(0, 40) : t.id, properties: props, ...(style ? { style } : {}) });
    }
    return out;
}

function sanitize(raw: unknown): Settings {
    const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    legacy = sanitizeModes(r.keyModes);
    return {
        theme: typeof r.theme === "string" ? r.theme : defaults.theme,
        customThemes: sanitizeThemes(r.customThemes),
        disabledPlugins: Array.isArray(r.disabledPlugins) ? r.disabledPlugins.filter((x): x is string => typeof x === "string") : [],
        keys: sanitizeKeys(r.keys),
        keyLayout: r.keyLayout === "us" || r.keyLayout === "jis" ? r.keyLayout : "auto",
        language: typeof r.language === "string" && (r.language === "auto" || LANG.test(r.language)) ? r.language : "auto"
    };
}

async function save() {
    try {
        await invoke("write_settings", { text: JSON.stringify(settings.get(), null, 2) });
    } catch (e) {
        showNotice("Settings could not be saved: " + errorText(e));
    }
}

export async function loadSettings() {
    const dir = await appConfigDir();
    path = await join(dir, "settings.json");
    if (await exists(path)) {
        try {
            settings.set(sanitize(JSON.parse(await readTextFile(path))));
            return;
        } catch (e) {
            showNotice("settings.json is broken and was reset: " + errorText(e));
        }
    }
    await save();
}

export async function updateSettings(patch: Partial<Settings>) {
    settings.set(s => ({ ...s, ...patch }));
    await save();
    notifySettingsChanged();
}

export async function reloadSettings() {
    try {
        settings.set(sanitize(JSON.parse(await readTextFile(path))));
    } catch { }
}
