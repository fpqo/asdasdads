import { useSyncExternalStore } from "react";
import { LANG, validateLocale } from "vmrm-sdk/shared";
import { createStore } from "./store";
import { settings } from "./settings";

export type TranslateVars = Record<string, string | number>;
type Dict = Record<string, string>;

export const locales = createStore<Record<string, Record<string, Dict>>>({});

export function parseLocale(text: string): { dict?: Dict, error?: string } {
    let raw: unknown;
    try {
        raw = JSON.parse(text);
    } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
    }
    const bad = validateLocale(raw);
    return bad ? { error: bad } : { dict: raw as Dict };
}

export function setLocales(plugin: string, dicts: Record<string, Dict>) {
    const own: Record<string, Dict> = {};
    for (const [lang, d] of Object.entries(dicts)) if (LANG.test(lang)) own[lang.toLowerCase()] = d;
    locales.set(all => ({ ...all, [plugin]: own }));
}

export function currentLang() {
    const s = settings.get().language;
    return (s && s !== "auto" ? s : navigator.language || "en").toLowerCase();
}

function chain(lang: string) {
    const parts = lang.split("-");
    const out: string[] = [];
    for (let i = parts.length; i > 0; i--) out.push(parts.slice(0, i).join("-"));
    return out;
}

export function translate(plugin: string | undefined, text: string, vars?: TranslateVars) {
    let out = text;
    const own = plugin ? locales.get()[plugin] : undefined;
    if (own && typeof text === "string") {
        for (const l of chain(currentLang())) {
            const hit = own[l]?.[text];
            if (typeof hit === "string") {
                out = hit;
                break;
            }
        }
    }
    if (vars && typeof out === "string") out = out.replace(/\{(\w+)\}/g, (m, k: string) => k in vars ? String(vars[k]) : m);
    return out;
}

export function subscribeLang(listener: () => void) {
    const a = settings.subscribe(listener);
    const b = locales.subscribe(listener);
    return () => { a(); b(); };
}

function langKey() {
    return currentLang() + "|" + Object.keys(locales.get()).length;
}

export function useTr() {
    useSyncExternalStore(subscribeLang, langKey);
    useSyncExternalStore(locales.subscribe, locales.get);
    return translate;
}

export function availableLangs() {
    const set = new Set<string>(["en"]);
    for (const own of Object.values(locales.get())) for (const l of Object.keys(own)) set.add(l);
    return [...set].sort();
}

export function langName(code: string) {
    try {
        return new Intl.DisplayNames([code], { type: "language" }).of(code) ?? code;
    } catch {
        return code;
    }
}
