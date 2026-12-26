import { settings, type CustomTheme } from "../system/settings";
import { createStore } from "../system/store";
import { fullTheme, THEME_KEYS, themeDraft } from "../system/theme";
import { emptyStyle, sanitizeStyle, type ThemeStyle } from "../system/themeStyle";

export type ThemeEdit = { id: string, name: string, props: Record<string, string>, text: Record<string, string>, style: ThemeStyle };

const KEY = "vmrm.themeEdit";
const ID = /^[0-9a-z]{1,32}$/;

function colors(raw: unknown, check: boolean) {
    const src = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    return Object.fromEntries(THEME_KEYS.flatMap(k => {
        const v = src[k];
        return typeof v === "string" && v.length < 64 && (!check || CSS.supports("color", v)) ? [[k, v]] : [];
    }));
}

function load(): ThemeEdit | null {
    try {
        const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
        if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !ID.test(raw.id)) return null;
        const props = colors(raw.props, true);
        if (!Object.keys(props).length) return null;
        return {
            id: raw.id,
            name: typeof raw.name === "string" ? raw.name.slice(0, 40) : "Theme",
            props,
            text: { ...props, ...colors(raw.text, false) },
            style: sanitizeStyle(raw.style) ?? emptyStyle()
        };
    } catch {
        return null;
    }
}

export const themeEdit = createStore<ThemeEdit | null>(load());

let previewing = false;
let fromStorage = false;

function showDraft(e: ThemeEdit | null) {
    themeDraft.set(e ? { properties: e.props, style: e.style } : null);
}

themeEdit.subscribe(() => {
    const e = themeEdit.get();
    if (!fromStorage) {
        try {
            if (e) localStorage.setItem(KEY, JSON.stringify(e));
            else localStorage.removeItem(KEY);
        } catch { }
    }
    if (previewing) showDraft(e);
    if (!e) previewing = false;
});

window.addEventListener("storage", ev => {
    if (ev.key !== KEY && ev.key !== null) return;
    fromStorage = true;
    try {
        themeEdit.set(load());
    } finally {
        fromStorage = false;
    }
});

export function previewEdit() {
    previewing = true;
    showDraft(themeEdit.get());
}

export function beginEdit(t: CustomTheme) {
    const props = fullTheme(t.properties);
    themeEdit.set({ id: t.id, name: t.name, props, text: props, style: t.style ?? emptyStyle() });
}

function snapshot(name: string, props: Record<string, string>, style: ThemeStyle | undefined) {
    return JSON.stringify([name.trim() || "Theme", fullTheme(props), sanitizeStyle(style ?? emptyStyle()) ?? null]);
}

export function isDirty(e: ThemeEdit) {
    const saved = settings.get().customThemes.find(t => t.id === e.id);
    return !saved || snapshot(e.name, e.props, e.style) !== snapshot(saved.name, saved.properties, saved.style);
}
