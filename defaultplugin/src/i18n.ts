import type { TranslateVars } from "vmrm-sdk";
import { runtime } from "./runtime";

export function L(text: string, vars?: TranslateVars) {
    const api = runtime.api;
    if (api) return api.i18n.t(text, vars);
    return vars ? text.replace(/\{(\w+)\}/g, (m, k) => k in vars ? String(vars[k]) : m) : text;
}

export function useLang() {
    return runtime.api?.i18n.useT();
}
