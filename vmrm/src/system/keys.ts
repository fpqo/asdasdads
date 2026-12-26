import type { KeyAction, KeyMode } from "vmrm-sdk";
import { createStore } from "./store";
import { legacyKeyModes, settings, updateSettings } from "./settings";
import { projectTypes } from "./plugin/loader";

export type KeyEntry = KeyAction & { id: string, plugin: string, owner?: string, keys: string[], mouse: boolean };

export const MODS = ["Ctrl", "Shift", "Alt"] as const;
export const MOUSE = ["Left", "Middle", "Right", "Wheel"];

const pluginActions = createStore<Record<string, KeyEntry[]>>({});

export const detectedLayout = createStore<"us" | "jis">("us");

type LayoutMap = { get(code: string): string | undefined };
(navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<LayoutMap> } }).keyboard?.getLayoutMap?.()
    .then(m => { if (m.get("BracketLeft") === "@" || m.get("Quote") === ":") detectedLayout.set("jis"); })
    .catch(() => { });

export function keyLayout(): "us" | "jis" {
    const s = settings.get().keyLayout;
    return s === "us" || s === "jis" ? s : detectedLayout.get();
}

const JIS_LABELS: Record<string, string> = { "=": "^", "[": "@", "]": "[", "'": ":", "\\": "]", "_": "\\" };

export function keyLabel(name: string) {
    return keyLayout() === "jis" ? JIS_LABELS[name] ?? name : name;
}

export function displayBinding(binding: string) {
    const { mods, key } = split(binding);
    return [...mods, keyLabel(key)].join("+");
}

const CODE_NAMES: Record<string, string> = {
    Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'",
    Comma: ",", Period: ".", Slash: "/", Backquote: "`", IntlYen: "¥", IntlRo: "_", Space: "Space", NumpadEnter: "Enter",
    NonConvert: "NonConvert", Convert: "Convert", KanaMode: "KanaMode",
    NumpadAdd: "Num+", NumpadSubtract: "Num-", NumpadMultiply: "Num*", NumpadDivide: "Num/", NumpadDecimal: "Num."
};

export function keyName(code: string, key: string) {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^Numpad\d$/.test(code)) return code.slice(6);
    if (CODE_NAMES[code]) return CODE_NAMES[code];
    if (["ControlLeft", "ControlRight", "ShiftLeft", "ShiftRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight"].includes(code)) return "";
    if (code) return code;
    return key.length === 1 ? key.toUpperCase() : key;
}

export function split(binding: string): { mods: string[], key: string } {
    const m = /^((?:(?:Ctrl|Shift|Alt)\+)*)(.+)$/i.exec(binding.trim());
    if (!m) return { mods: [], key: binding.trim() };
    const mods = m[1].split("+").filter(Boolean).map(x => MODS.find(y => y.toLowerCase() === x.toLowerCase())!);
    return { mods: MODS.filter(x => mods.includes(x)), key: m[2] };
}

export function normalize(binding: string) {
    const { mods, key } = split(binding);
    const k = key.length === 1 ? key.toUpperCase() : key;
    return [...mods, k].join("+");
}

export function combo(mods: string[], key: string) {
    return [...MODS.filter(m => mods.includes(m)), key].join("+");
}

const LONE: Record<string, string> = {
    ControlLeft: "Ctrl", ControlRight: "Ctrl", MetaLeft: "Ctrl", MetaRight: "Ctrl",
    ShiftLeft: "Shift", ShiftRight: "Shift", AltLeft: "Alt", AltRight: "Alt"
};

export function loneModifier(code: string) {
    return LONE[code] ?? "";
}

export function eventBinding(e: KeyboardEvent) {
    const k = keyName(e.code, e.key);
    const mods: string[] = [];
    if (e.ctrlKey || e.metaKey) mods.push("Ctrl");
    if (e.shiftKey) mods.push("Shift");
    if (e.altKey) mods.push("Alt");
    if (!k) {
        const m = loneModifier(e.code);
        return m ? combo(mods.filter(x => x !== m), m) : "";
    }
    return combo(mods, k);
}

export function parseShortcut(s?: string) {
    return (s ?? "").split(" / ").map(x => x.trim()).filter(Boolean).map(normalize);
}

export function registerKeyActions(plugin: string, list: KeyAction[]) {
    const entries = list.filter(a => a && typeof a.id === "string" && typeof a.title === "string").map((a): KeyEntry => ({
        ...a,
        id: plugin + "." + a.id,
        plugin,
        context: typeof a.context === "string" && a.context ? a.context : "Project",
        keys: (a.keys ?? []).map(normalize),
        mouse: (a.keys ?? []).some(k => MOUSE.includes(split(k).key))
    }));
    pluginActions.set(all => {
        const mine = (all[plugin] ?? []).filter(e => !entries.some(n => n.id === e.id));
        return { ...all, [plugin]: [...mine, ...entries] };
    });
}

export function commandKeyId(plugin: string, id: string) {
    return plugin + ".command." + id;
}

function commandEntries(): KeyEntry[] {
    const seen = new Set<string>();
    const out: KeyEntry[] = [];
    for (const t of projectTypes.get()) for (const c of t.commands ?? []) {
        const id = commandKeyId(t.plugin, c.id);
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ id, plugin: t.plugin, title: c.title, context: c.context ?? "Project", keys: parseShortcut(c.shortcut), mouse: false, modes: !!c.checked });
    }
    return out;
}

export const HOST_ACTIONS: { id: string, title: string, section: string, keys?: string[] }[] = [
    { id: "vmrm.tab.next", title: "Next Tab", section: "Tabs" },
    { id: "vmrm.tab.prev", title: "Previous Tab", section: "Tabs" },
    { id: "vmrm.tab.close", title: "Close Tab", section: "Tabs" },
    { id: "vmrm.tab.closeOthers", title: "Close Other Tabs", section: "Tabs" },
    { id: "vmrm.tab.closeRight", title: "Close Tabs To The Right", section: "Tabs" },
    { id: "vmrm.tab.closeAll", title: "Close All Tabs", section: "Tabs" },
    { id: "vmrm.tab.list", title: "Tab List", section: "Tabs" },
    { id: "vmrm.tab.splitRight", title: "Split Right", section: "Tabs" },
    { id: "vmrm.tab.splitDown", title: "Split Down", section: "Tabs" },
    { id: "vmrm.tab.moveOther", title: "Move To Other Side", section: "Tabs" },
    { id: "vmrm.tab.unsplit", title: "Unsplit", section: "Tabs" },
    { id: "vmrm.tab.focusOther", title: "Focus Other Side", section: "Tabs" },
    { id: "vmrm.tree.open", title: "Open", section: "Explorer" },
    { id: "vmrm.tree.new", title: "New", section: "Explorer" },
    { id: "vmrm.tree.newFolder", title: "New Folder", section: "Explorer" },
    { id: "vmrm.tree.rename", title: "Rename", section: "Explorer" },
    { id: "vmrm.tree.duplicate", title: "Duplicate", section: "Explorer" },
    { id: "vmrm.tree.delete", title: "Delete", section: "Explorer" },
    { id: "vmrm.tree.import", title: "Import Here", section: "Explorer" },
    { id: "vmrm.tree.reveal", title: "Open in Explorer", section: "Explorer", keys: ["Shift+Alt+R"] },
    { id: "vmrm.tree.search", title: "Search", section: "Explorer", keys: ["Ctrl+F"] },
    { id: "vmrm.layout.reset", title: "Reset Layout", section: "Window" },
    { id: "vmrm.settings.open", title: "Preferences", section: "Window" },
    { id: "vmrm.window.close", title: "Close Window", section: "Window" }
];

export function panelKeyId(plugin: string, id: string) {
    return "vmrm.panel." + plugin + "." + id;
}

export function paneKeyId(plugin: string, id: string) {
    return "vmrm.pane." + plugin + "." + id;
}

function hostEntries(): KeyEntry[] {
    const out: KeyEntry[] = HOST_ACTIONS.map(a => ({ ...a, plugin: "vmrm", context: "Project", keys: a.keys ?? [], mouse: false }));
    const seen = new Set<string>();
    for (const t of projectTypes.get()) for (const p of t.panels ?? []) {
        const id = panelKeyId(t.plugin, p.id);
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ id, plugin: "vmrm", owner: t.plugin, title: p.title, section: "Panels", context: "Project", keys: [], mouse: false, modes: true });
    }
    for (const t of projectTypes.get()) for (const p of t.panes ?? []) {
        const id = paneKeyId(t.plugin, p.id);
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ id, plugin: "vmrm", owner: t.plugin, title: p.title, section: "Panels", context: "Project", keys: [], mouse: false });
    }
    return out;
}

export function allKeyActions(): KeyEntry[] {
    return [...hostEntries(), ...commandEntries(), ...Object.values(pluginActions.get()).flat()];
}

type Handler = { id: string, run: () => void, enabled?: () => boolean };
let handlers: Handler[] = [];

export function handleKey(id: string, run: () => void, enabled?: () => boolean) {
    const h: Handler = { id, run, enabled };
    handlers = [...handlers, h];
    return () => { handlers = handlers.filter(x => x !== h); };
}

export function handlerOf(id: string): { ready: boolean, run: () => void } | null {
    let found = false;
    for (let i = handlers.length - 1; i >= 0; i--) {
        const h = handlers[i];
        if (h.id !== id) continue;
        found = true;
        if (h.enabled && !h.enabled()) continue;
        return { ready: true, run: h.run };
    }
    return found ? { ready: false, run: () => { } } : null;
}

export function matchesBinding(list: string[], binding: string) {
    const b = binding.toLowerCase();
    return !!b && list.some(k => k.toLowerCase() === b);
}

export function runHandlers(binding: string, hold?: KeyHold, code?: string) {
    for (let i = handlers.length - 1; i >= 0; i--) {
        const h = handlers[i];
        if (!matchesBinding(actionKeys(h.id), binding)) continue;
        if (h.enabled && !h.enabled()) continue;
        h.run();
        if (hold && code && keyMode(h.id, binding) === "hold") hold.start(code, () => h.run());
        return true;
    }
    return false;
}

export type KeyHold = {
    start(code: string, again: () => void): void,
    repeating(e: KeyboardEvent): boolean,
    release(code?: string): boolean
};

export function createHold(): KeyHold {
    const held = new Map<string, () => void>();
    return {
        start(code, again) { held.set(code, again); },
        repeating(e) { return e.repeat && held.has(e.code); },
        release(code) {
            const codes = code ? (held.has(code) ? [code] : []) : [...held.keys()];
            for (const c of codes) {
                const again = held.get(c)!;
                held.delete(c);
                again();
            }
            return codes.length > 0;
        }
    };
}

const TEXT_INPUTS = ["", "text", "number", "search", "email", "password", "url", "tel", "date", "time", "datetime-local", "month", "week"];
const CONTROL_KEYS = /^(Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown|Space|Enter|Tab|Escape)$/;

export function typing(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    if (!t) return false;
    if (t.tagName === "TEXTAREA" || t.isContentEditable) return true;
    const control = t.tagName === "SELECT" || t.tagName === "INPUT";
    if (!control) return false;
    if (t.tagName === "INPUT" && TEXT_INPUTS.includes(((t as HTMLInputElement).getAttribute("type") ?? "").toLowerCase())) return true;
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
    if (!plain) return false;
    if (CONTROL_KEYS.test(e.code) || CONTROL_KEYS.test(e.key)) return true;
    return t.tagName === "SELECT" && e.key.length === 1;
}

type Entry = { binding: string, mode?: KeyMode };

const MODE_MARK = /^(.*?)\s*\((hold|toggle)\)\s*$/i;

export function parseEntry(entry: string): Entry {
    const m = MODE_MARK.exec(entry);
    return m ? { binding: normalize(m[1]), mode: m[2].toLowerCase() as KeyMode } : { binding: normalize(entry) };
}

function entries(id: string): Entry[] | null {
    const o = settings.get().keys[id];
    return o ? o.map(parseEntry).filter(e => e.binding) : null;
}

export function bindingsOf(id: string, defaults: string[]) {
    const o = entries(id);
    return o ? o.map(e => e.binding) : defaults;
}

export function actionKeys(id: string) {
    const a = allKeyActions().find(x => x.id === id);
    return bindingsOf(id, a ? a.keys : []);
}

export function commandKeys(plugin: string, id: string, shortcut?: string) {
    return bindingsOf(commandKeyId(plugin, id), parseShortcut(shortcut));
}

export function matches(list: string[], e: KeyboardEvent) {
    return matchesBinding(list, eventBinding(e));
}

function defaultMode(id: string, binding: string): KeyMode {
    const b = normalize(binding).toLowerCase();
    const a = allKeyActions().find(x => x.id === id);
    return a?.hold?.some(h => normalize(h).toLowerCase() === b) ? "hold" : "toggle";
}

function current(id: string): Entry[] {
    return entries(id) ?? (allKeyActions().find(x => x.id === id)?.keys ?? []).map(binding => ({ binding }));
}

function written(id: string, list: Entry[]) {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const e of list) {
        const b = normalize(e.binding);
        if (!b || seen.has(b.toLowerCase())) continue;
        seen.add(b.toLowerCase());
        out.push(e.mode && e.mode !== defaultMode(id, b) ? `${b} (${e.mode})` : b);
    }
    const a = allKeyActions().find(x => x.id === id);
    return a && out.length === a.keys.length && out.every((x, i) => x === a.keys[i]) ? null : out;
}

async function writeKeys(id: string, list: Entry[] | null) {
    const next = { ...settings.get().keys };
    const out = list && written(id, list);
    if (out) next[id] = out;
    else delete next[id];
    await updateSettings({ keys: next });
}

export async function setBindings(id: string, keys: string[] | null) {
    if (!keys) return writeKeys(id, null);
    const old = current(id);
    await writeKeys(id, keys.map(normalize).map(binding => ({ binding, mode: old.find(e => e.binding.toLowerCase() === binding.toLowerCase())?.mode })));
}

export function keyMode(id: string, binding: string): KeyMode {
    const b = normalize(binding).toLowerCase();
    return entries(id)?.find(e => e.binding.toLowerCase() === b)?.mode ?? defaultMode(id, b);
}

export async function setKeyMode(id: string, binding: string, mode: KeyMode) {
    const b = normalize(binding).toLowerCase();
    await writeKeys(id, current(id).map(e => e.binding.toLowerCase() === b ? { ...e, mode } : e));
}

export async function foldLegacyModes() {
    const legacy = legacyKeyModes();
    if (!legacy) return;
    const next = { ...settings.get().keys };
    for (const [id, modes] of Object.entries(legacy)) {
        const list = current(id);
        if (!list.length) continue;
        const out = written(id, list.map(e => ({ ...e, mode: modes[e.binding.toLowerCase()] ?? e.mode })));
        if (out) next[id] = out;
        else delete next[id];
    }
    await updateSettings({ keys: next });
}

export function eventMode(id: string, e: KeyboardEvent): KeyMode | null {
    const b = eventBinding(e).toLowerCase();
    if (!b) return null;
    const hit = actionKeys(id).find(k => k.toLowerCase() === b);
    return hit ? keyMode(id, hit) : null;
}

export function subscribeKeys(listener: () => void) {
    const a = settings.subscribe(listener), b = pluginActions.subscribe(listener), c = projectTypes.subscribe(listener), d = detectedLayout.subscribe(listener);
    return () => { a(); b(); c(); d(); };
}

export { pluginActions };
