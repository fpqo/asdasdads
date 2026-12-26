import { useEffect, useState, type ReactNode } from "react";
import type { DocumentProps } from "vmrm-sdk";
import copySvg from "./icons/copy.svg";
import slidersSvg from "./icons/sliders.svg";
import cubesSvg from "./icons/cubes.svg";
import exportSvg from "./icons/file-export.svg";
import checkSvg from "./icons/check.svg";
import lockSvg from "./icons/lock.svg";
import doorOpenSvg from "./icons/door-open.svg";
import doorClosedSvg from "./icons/door-closed.svg";
import plusSvg from "./icons/plus.svg";
import minusSvg from "./icons/minus.svg";
import xmarkSvg from "./icons/xmark.svg";
import seedlingSvg from "./icons/seedling.svg";
import importSvg from "./icons/file-import.svg";
import { importBlocks } from "./importer";
import { Choice, copyText, Svg, Toggle } from "./ui";
import { cleanGroup, cleanId, doorLikeOptions, trapdoorLikeOptions } from "./forms";
import { notifyError, runtime } from "./runtime";
import { baseName, GroupInput, importNotice, pickTarget, TargetRow, useModGroups, useTarget, writeBlock } from "./target";
import { continuousObj } from "./continuous";
import { connectedComposite, flatComposite, iconComposite, stackableComposite, type Composite } from "./javamodel";
import { pathIn, refOf } from "./plan";
import {
    specCode, variantKeys, DOOR_LABEL, DOOR_SLOTS, DOOR_SOUNDS, doorItem, doorSource, TRAPDOOR_SLOTS, trapdoorSource, FACE_PRESETS, FACE_SLOT, FENCE_LABEL, FENCE_SLOTS, fenceSource, ID, javaSource, LAYOUTS, PART_LABEL, PARTS, partPath, PROPERTIES, SHAPES, SLOT_LABEL, SLOTS, SUFFIX, TAGS, titleOf,
    groupOf, withGroup, flatItem, PATH, SPROUT_DEFAULT, sproutPath, SURFACES, type Faces, type Layout, type RuinSpec, type Sheet, type Sprout, type Surface
} from "./spec";

export type Tex = { id: string, path: string, w: number, h: number, synced?: unknown, group?: string };
export type Model = { id: string, name: string, format: string, source: string, bind: Record<string, string | null>, slot: string, tree?: string, blend?: string[], group?: string, ext?: Record<string, unknown> };
export type Pack = { namespace: string, textures: Tex[], models?: Model[], mod?: { folder?: string } };
export type ExtraProps = DocumentProps<Pack> & { entry: Model };

const SIDE = "ruinblocks.side";

const KINDS: RuinSpec["kind"][] = ["simple", "continuous", "fence", "thinfence", "connected", "stackable", "flat", "door", "trapdoor"];
const isFence = (spec: RuinSpec) => spec.kind === "fence" || spec.kind === "thinfence";
const isDoor = (spec: RuinSpec) => spec.kind === "door" || spec.kind === "trapdoor";
const isModelDoor = (spec: RuinSpec) => isDoor(spec) && !!spec.doorModel;
const isTextureDoor = (spec: RuinSpec) => spec.kind === "door" && !spec.doorModel;
const isTextureTrapdoor = (spec: RuinSpec) => spec.kind === "trapdoor" && !spec.doorModel;
const isComposite = (spec: RuinSpec) => spec.kind === "connected" || spec.kind === "stackable" || spec.kind === "flat" || isModelDoor(spec);

export function ruinOf(m: Model | null | undefined): RuinSpec | null {
    const r = m?.ext?.ruin;
    return r && typeof r === "object" && KINDS.includes((r as RuinSpec).kind) ? r as RuinSpec : null;
}

const dirOf = (p: string) => { const i = p.lastIndexOf("/"); return i < 0 ? "" : p.slice(0, i); };
const join = (dir: string, name: string) => dir ? dir + "/" + name : name;

function modelSource(data: Pack, ref: string) {
    const path = pathIn(data.namespace, ref);
    return path ? (data.models ?? []).find(x => !x.tree && x.name === path + ".json")?.source ?? null : null;
}

function iconModel(data: Pack, base: string) {
    return (data.models ?? []).find(x => !x.tree && (x.name === base + "_icon.json" || x.name === base + "_icon.obj")) ?? null;
}

export function compositeOf(data: Pack, m: Model, spec: RuinSpec): Composite | null {
    const lookup = (ref: string) => modelSource(data, ref);
    const toPath = (ref: string) => pathIn(data.namespace, ref);
    const ref = (path: string) => refOf(data.namespace, path);
    if (spec.kind === "connected") {
        const tex = pathOf(data, m, "texture") ?? spec.texture ?? "";
        return connectedComposite(lookup(ref(spec.core ?? "")), lookup(ref(spec.north ?? "")), ref(tex), lookup, toPath);
    }
    if (spec.kind === "stackable") return stackableComposite((spec.models ?? []).map(x => lookup(ref(x))), lookup, toPath);
    if (spec.kind === "flat") return flatComposite(spec, m.slot);
    if (isModelDoor(spec)) return iconComposite(iconModel(data, spec.doorModel!), ref(pathOf(data, m, "texture") ?? spec.texture ?? ""), lookup, toPath);
    return null;
}

export function expectedSource(spec: RuinSpec, data?: Pack, m?: Model): string | null {
    if (isComposite(spec)) return data && m ? compositeOf(data, m, spec)?.source ?? null : null;
    if (isFence(spec)) return fenceSource(spec.kind === "thinfence");
    if (isTextureDoor(spec)) return doorSource(!!spec.open);
    if (isTextureTrapdoor(spec)) return trapdoorSource();
    return spec.kind === "continuous" ? continuousObj(spec.layout ?? "wall", spec.size ?? 4, spec.variants ?? 0) : javaSource(spec.faces ?? "all");
}

export function slotKeys(spec: RuinSpec, m?: Model) {
    if (spec.kind === "flat") {
        const rank = (k: string) => k.startsWith("sheet_") ? Number(k.slice(6)) : k === "item" ? 1000 : 2000 + Number(k.slice(7));
        return Object.keys(m?.bind ?? {}).sort((a, b) => rank(a) - rank(b));
    }
    if (isComposite(spec)) return Object.keys(m?.bind ?? {});
    if (isFence(spec)) return FENCE_SLOTS;
    if (isTextureDoor(spec)) return DOOR_SLOTS;
    if (isTextureTrapdoor(spec)) return TRAPDOOR_SLOTS;
    return spec.kind === "continuous" ? [...PARTS, ...variantKeys(spec.variants ?? 0)] : SLOTS[spec.faces ?? "all"];
}

function flatLabel(spec: RuinSpec, k: string) {
    if (k === "item") return "Item Icon";
    if (k.startsWith("sheet_")) return (spec.flatMode === "lines" ? "Phase " : "Sheet ") + (Number(k.slice(6)) + 1);
    const tex = [...new Set((spec.sprouts ?? []).map(s => s.texture))][Number(k.slice(7))];
    return tex ? baseName(tex) : k;
}

const slotLabel = (spec: RuinSpec, k: string) => spec.kind === "flat" ? flatLabel(spec, k) : isComposite(spec) ? k : isFence(spec) ? FENCE_LABEL[k] ?? k : isTextureDoor(spec) ? DOOR_LABEL[k] ?? k : isTextureTrapdoor(spec) ? "Texture" : spec.kind === "continuous" ? PART_LABEL[k] ?? k.replace("variant_", "V") : SLOT_LABEL[k] ?? k;

function pathOf(data: Pack, m: Model, key: string) {
    const id = m.bind[key];
    return id ? data.textures.find(t => t.id === id)?.path ?? null : null;
}

function wantedBind(data: Pack, m: Model, comp: Composite) {
    const byPath = (path: string | null) => path ? data.textures.find(t => t.path === path)?.id ?? null : null;
    const out: Record<string, string | null> = {};
    const flat = ruinOf(m)?.kind === "flat";
    for (const [k, path] of Object.entries(comp.bind)) out[k] = k === "texture" ? m.bind[k] ?? byPath(path) : flat ? byPath(path) : byPath(path) ?? m.bind[k] ?? null;
    return out;
}

const sameBind = (a: Record<string, string | null>, b: Record<string, string | null>) => {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every(k => k in b && a[k] === b[k]);
};

export function blockCode(data: Pack, m: Model, spec: RuinSpec) {
    return specCode(m.name, spec, k => pathOf(data, m, k));
}

export function blockProblems(data: Pack, m: Model, spec: RuinSpec) {
    const out: string[] = [];
    if (spec.fixed) return out;
    if (!ID.test(m.name)) out.push("Use a-z, 0-9 and _ in the id.");
    if (spec.kind === "flat") {
        if (!(spec.sheets ?? []).length) out.push("Add a sheet.");
        const paths = [...(spec.sheets ?? []).map(s => s.path), ...(spec.item ? [spec.item] : []), ...(spec.sprouts ?? []).map(s => s.texture), ...(spec.mask ? [spec.mask] : [])];
        for (const x of paths) if (!PATH.test(x)) out.push(`"${x}": use a-z, 0-9, _ and / in paths.`);
        return out;
    }
    const need = spec.kind === "connected" || isModelDoor(spec) ? ["texture"] : isComposite(spec) ? [] : slotKeys(spec);
    for (const k of need) if (!pathOf(data, m, k)) out.push(`${slotLabel(spec, k)}: no texture.`);
    if (isTextureDoor(spec)) {
        const item = pathOf(data, m, "item");
        if (item && item !== doorItem(m.name)) out.push(`${DOOR_LABEL.item}: rename to ${doorItem(m.name)}`);
        const paths = DOOR_SLOTS.map(k => pathOf(data, m, k)).filter(Boolean);
        if (new Set(paths).size < paths.length) out.push("Use a different texture for each part.");
    }
    if (spec.kind === "continuous") {
        const base = pathOf(data, m, "base");
        if (base) for (const p of PARTS) {
            const have = pathOf(data, m, p);
            if (p !== "base" && have && have !== partPath(base, p)) out.push(`${PART_LABEL[p]}: rename to ${partPath(base, p)}`);
        }
    }
    return out;
}

function updateEntry(p: ExtraProps, fn: (m: Model, d: Pack) => Model) {
    p.setData(d => ({ ...d, models: (d.models ?? []).map(m => m.id === p.entry.id ? fn(m, d) : m) }));
}

function renameBlock(p: ExtraProps, name: string) {
    p.setData(d => {
        const m = (d.models ?? []).find(x => x.id === p.entry.id);
        if (!m || m.name === name) return d;
        const bound = new Set(Object.values(m.bind).filter(Boolean));
        const owns = (t: Tex) => m.group ? t.group === m.group : !t.group && bound.has(t.id) && baseName(t.path).startsWith(m.name);
        const taken = d.textures.some(t => t.group === name && !owns(t)) || (d.models ?? []).some(x => x.id !== m.id && (x.group === name || (!x.group && x.name === name)));
        const key = taken ? m.group ?? m.id : name;
        return {
            ...d,
            textures: d.textures.map(t => owns(t) && t.group !== key ? { ...t, group: key } : t),
            models: (d.models ?? []).map(x => x.id === m.id ? { ...x, name, group: key } : m.group && x.group === m.group ? { ...x, group: key } : x)
        };
    });
}

function setSpec(p: ExtraProps, patch: Partial<RuinSpec>) {
    updateEntry(p, m => {
        const spec = ruinOf(m);
        return spec ? { ...m, ext: { ...m.ext, ruin: { ...spec, ...patch } } } : m;
    });
}

type Need = { key: string, path: string, from: string | null };

function rebind(p: ExtraProps, keys: string[], need: Need[], patch: Partial<RuinSpec>) {
    const blanks = need.filter(n => !n.from).map(n => ({ path: n.path, w: 16, h: 16, ...(p.entry.group ? { group: p.entry.group } : {}) }));
    if (blanks.length) p.services?.createTextures?.(blanks);
    p.setData(d => {
        const added: Tex[] = [];
        const byPath = (path: string) => d.textures.find(t => t.path === path) ?? added.find(t => t.path === path);
        const models = (d.models ?? []).map(m => {
            if (m.id !== p.entry.id) return m;
            const spec = ruinOf(m);
            if (!spec) return m;
            const bind: Record<string, string | null> = {};
            for (const k of keys) {
                const n = need.find(x => x.key === k);
                if (!n) { bind[k] = m.bind[k] ?? null; continue; }
                const hit = byPath(n.path);
                if (hit) { bind[k] = hit.id; continue; }
                const from = n.from ? d.textures.find(t => t.id === n.from) : undefined;
                if (!from) { bind[k] = null; continue; }
                const copy: Tex = { ...from, id: crypto.randomUUID(), path: n.path, synced: undefined, group: m.group };
                added.push(copy);
                bind[k] = copy.id;
            }
            const next = { ...spec, ...patch };
            return { ...m, bind, slot: keys.includes(m.slot) ? m.slot : keys[0], source: expectedSource(next) ?? m.source, ext: { ...m.ext, ruin: next } };
        });
        return { ...d, textures: added.length ? [...d.textures, ...added] : d.textures, models };
    });
}

function changeFaces(p: ExtraProps, spec: RuinSpec, next: Faces) {
    const prev = spec.faces ?? "all";
    if (prev === next) return;
    const data = p.data, m = p.entry;
    const any = SLOTS[prev].map(k => pathOf(data, m, k)).find(Boolean);
    const dir = any ? dirOf(any) : "block";
    const need: Need[] = [];
    for (const k of SLOTS[next]) {
        if (SLOTS[prev].includes(k) && m.bind[k]) continue;
        const face = Object.keys(FACE_SLOT[next]).find(f => FACE_SLOT[next][f] === k)!;
        need.push({ key: k, path: join(dir, m.name + SUFFIX[k]), from: m.bind[FACE_SLOT[prev][face]] ?? null });
    }
    rebind(p, SLOTS[next], need, { faces: next });
}

function changeVariants(p: ExtraProps, spec: RuinSpec, n: number) {
    const base = pathOf(p.data, p.entry, "base");
    if (!base) return;
    const keys = [...PARTS, ...variantKeys(n)];
    const need = variantKeys(n).filter(k => !p.entry.bind[k]).map(k => ({ key: k, path: base + "_" + k.slice(8), from: p.entry.bind.base ?? null }));
    rebind(p, keys, need, { variants: n });
}

function WriteButton({ p, spec, code }: { p: ExtraProps, spec: RuinSpec, code: string }) {
    const folder = p.data.mod?.folder;
    const target = useTarget(folder);
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState(false);
    const problems = blockProblems(p.data, p.entry, spec);
    const dirty = spec.synced !== code && !problems.length;
    const auto = !!folder && !spec.fixed && !!spec.wrote && dirty && (!!spec.file || target?.state === "ready");
    useEffect(() => {
        if (!auto) return;
        const t = setTimeout(() => { run(); }, 700);
        return () => clearTimeout(t);
    }, [auto, code]);
    if (!folder || spec.fixed) return null;
    const file = spec.file ?? (target && "file" in target ? target.file : undefined);
    const color = done || dirty ? "var(--accent)" : "var(--darkText)";

    async function run() {
        if (busy || !folder) return;
        if (problems.length) return runtime.api?.notify(problems[0], "error");
        setBusy(true);
        try {
            if (!spec.file && target?.state === "noconfig" && !await pickTarget(folder)) return;
            const name = p.entry.name;
            const r = await writeBlock(folder, [spec.wrote ?? "", name], code, groupOf(spec), spec.file);
            setSpec(p, { synced: code, wrote: name });
            importNotice(r);
            setDone(true);
            setTimeout(() => setDone(false), 1200);
        } catch (e) {
            notifyError(e);
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="barButton" title={problems[0] ?? (file ? "Write to " + file : "Choose File")} data-action="rb-write" data-dirty={dirty ? "" : undefined}
            onClick={run} style={{ height: 30, width: "auto", flexShrink: 0, padding: "0 10px", gap: 6, opacity: busy ? .5 : 1 }}>
            <Svg svg={done ? checkSvg : exportSvg} color={color} />
            <span style={{ color, maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file ? baseName(file) : "Mod"}</span>
        </div>
    );
}

export function RuinBar(p: ExtraProps) {
    const spec = ruinOf(p.entry)!;
    const [open, setOpen] = p.shared.use<boolean>(SIDE, true);
    const [copied, setCopied] = useState(false);
    const comp = isComposite(spec) ? compositeOf(p.data, p.entry, spec) : null;
    const expected = comp ? comp.source : expectedSource(spec);
    const bind = comp ? wantedBind(p.data, p.entry, comp) : null;
    const bindKey = bind ? JSON.stringify(bind) : "";
    const blend = comp?.blend;
    const blendKey = blend ? blend.join("\n") : null;
    useEffect(() => {
        if (expected === null) return;
        const stale = p.entry.source !== expected || (bind && !sameBind(bind, p.entry.bind)) || (blendKey !== null && (p.entry.blend ?? []).join("\n") !== blendKey);
        if (!stale) return;
        updateEntry(p, m => {
            const next = bind ?? m.bind;
            const keys = Object.keys(next);
            return { ...m, source: expected, bind: next, slot: keys.includes(m.slot) || !keys.length ? m.slot : keys[0], ...(blend ? { blend } : {}) };
        });
    }, [p.entry.source, expected, bindKey, blendKey]);
    const keys = slotKeys(spec, p.entry);
    const code = blockCode(p.data, p.entry, spec);
    const button = { height: 30, width: 30 };
    return (
        <div className="pageBar" style={{ height: 30, fontSize: 12, gap: 8, paddingRight: 0 }} data-rb-bar>
            <Svg svg={cubesSvg} color="var(--darkText)" />
            <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8, overflowX: "auto", scrollbarWidth: "none" }}
                onWheel={e => { e.currentTarget.scrollLeft += e.deltaY; }}>
                {spec.kind === "flat" && (spec.sprouts ?? []).length > 0 && (
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }} title="Sprouts in the preview" data-rb-sprout-view>
                        <Svg svg={seedlingSvg} size={12} color="var(--darkText)" />
                        <Choice value={spec.sproutView ?? "all"} options={[["All", "all"], ["Selected", "one"], ["Hidden", "off"]]} small data="sprout-view"
                            onChange={(v: string) => setSpec(p, { sproutView: v === "all" ? undefined : v as "one" | "off" })} />
                    </div>
                )}
                {keys.length > 0 && <Choice value={keys.includes(p.entry.slot) ? p.entry.slot : keys[0]} options={keys.map(k => [slotLabel(spec, k), k] as [string, string])}
                    onChange={k => updateEntry(p, m => ({ ...m, slot: k }))} data="part" small />}
                {spec.kind === "continuous" && (
                    <Choice value={spec.layout ?? "wall"} options={LAYOUTS} onChange={(v: Layout) => setSpec(p, { layout: v })} data="layout" small />
                )}
                {isTextureDoor(spec) && (
                    <div className={"barButton" + (spec.open ? " chosen" : "")} title={spec.open ? "Close Door" : "Open Door"} data-action="rb-door-open"
                        onClick={() => setSpec(p, { open: !spec.open || undefined })}
                        style={{ ...button, width: "auto", padding: "0 10px", gap: 6, flexShrink: 0, ...(spec.open ? { backgroundColor: "var(--chosenWindowButtonBackground)" } : {}) }}>
                        <Svg svg={spec.open ? doorOpenSvg : doorClosedSvg} color={spec.open ? "var(--stressText)" : "var(--darkText)"} />
                        <span style={{ color: spec.open ? "var(--stressText)" : "var(--darkText)" }}>Open</span>
                    </div>
                )}
            </div>
            <div className="barRight">
                <WriteButton p={p} spec={spec} code={code} />
                <div className="barButton" style={button} title="Copy Code" data-action="rb-copy-code"
                    onClick={() => copyText(code, () => { setCopied(true); setTimeout(() => setCopied(false), 1200); }, e => runtime.api?.notify(String(e), "error"))}>
                    <Svg svg={copySvg} color={copied ? "var(--accent)" : "var(--darkText)"} />
                </div>
                <div className={"barButton" + (open ? " chosen" : "")} title="Block" data-action="rb-side" onClick={() => setOpen(!open)}
                    style={{ ...button, width: "auto", padding: "0 10px", gap: 6, ...(open ? { backgroundColor: "var(--chosenWindowButtonBackground)" } : {}) }}>
                    <Svg svg={slidersSvg} color={open ? "var(--stressText)" : "var(--darkText)"} />
                    <span style={{ color: open ? "var(--stressText)" : "var(--darkText)" }}>Block</span>
                </div>
            </div>
        </div>
    );
}

export function callsOk(text: string) {
    const t = text.trim();
    if (!t) return true;
    if (!/^\.[A-Za-z_]\w*\s*\(/.test(t) || !t.endsWith(")")) return false;
    let depth = 0, q: string | null = null;
    for (let i = 0; i < t.length; i++) {
        const c = t[i];
        if (q) {
            if (c === "\\") i++;
            else if (c === q) q = null;
            continue;
        }
        if (c === '"' || c === "'") q = c;
        else if (c === "(" || c === "[" || c === "{") depth++;
        else if (c === ")" || c === "]" || c === "}") {
            if (--depth < 0) return false;
        } else if (c === ";" && depth === 0) return false;
        else if (c === "\n" && depth === 0 && !/^\s*\./.test(t.slice(i + 1))) return false;
    }
    return depth === 0 && !q;
}

function ExtraField({ value, onCommit }: { value: string[] | undefined, onCommit: (v: string[] | undefined) => void }) {
    const text = (value ?? []).join("\n");
    const [draft, setDraft] = useState<string | null>(null);
    const shown = draft ?? text;
    const ok = callsOk(shown);
    const commit = () => {
        if (draft === null || !ok) return;
        setDraft(null);
        const lines = draft.split("\n").filter(l => l.trim());
        if (lines.join("\n") !== text) onCommit(lines.length ? lines : undefined);
    };
    return (
        <textarea className="textInput" value={shown} placeholder={".waterloggable()\n.translate(\"de_de\", \"…\")"} spellCheck={false} data-field="rb-side-extra"
            title={ok ? "Other builder calls, one per line (saved when you leave the box, or Ctrl+Enter)" : "Not a valid call yet: each line starts with . and brackets and quotes must close"}
            rows={Math.max(2, shown.split("\n").length + 1)}
            style={{ flex: 1, minWidth: 0, resize: "vertical", fontFamily: "Consolas, monospace", fontSize: 11, padding: "4px 6px", lineHeight: "16px", whiteSpace: "pre", overflowX: "auto", ...(ok ? {} : { borderColor: "var(--danger)", outline: "1px solid var(--danger)" }) }}
            onChange={e => setDraft(e.target.value)} onBlur={commit}
            onKeyDown={e => {
                if (e.key === "Enter" && e.ctrlKey) { e.preventDefault(); commit(); }
                else if (e.key === "Escape") setDraft(null);
            }} />
    );
}

function Field({ label, children }: { label: string, children: ReactNode }) {
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "4px 10px", flexWrap: "wrap" }}>
            <span className="dim small" style={{ width: 52, flexShrink: 0 }}>{label}</span>
            {children}
        </div>
    );
}

const likeOptions = PROPERTIES.map(x => [titleOf(x.toLowerCase()), x] as [string, string]);
const flatLikeOptions: [string, string][] = [["Default", "-"], ...likeOptions];

function decimal(value: number, set: (v: number) => void, field: string, title: string, min: number, max: number, step: number) {
    return (
        <input className="textInput" type="number" value={value} min={min} max={max} step={step} title={title} data-field={field} style={{ width: 54, height: 24, fontSize: 12 }}
            onChange={e => { const v = Number(e.target.value); if (e.target.value !== "" && Number.isFinite(v) && v >= min && v <= max) set(Math.round(v * 1e4) / 1e4); }} />
    );
}

function pathInput(value: string, set: (v: string) => void, field: string, title: string, placeholder = "") {
    return (
        <input className={"textInput" + (!value || PATH.test(value) ? "" : " invalid")} value={value} placeholder={placeholder} list="rb-side-textures" spellCheck={false} title={title || value} data-field={field}
            style={{ width: 0, flex: 1, minWidth: 0, height: 24, fontSize: 12 }} onChange={e => set(e.target.value.toLowerCase().replace(/\\/g, "/").trim())} />
    );
}

function iconButton(svg: string, title: string, action: string, onClick: () => void, color?: string) {
    return (
        <div className="squareButton" title={title} data-action={action} onClick={onClick} style={{ width: 24, height: 24, flexShrink: 0 }}>
            <Svg svg={svg} size={11} color={color} />
        </div>
    );
}

const free = (make: (n: number) => string, taken: (x: string) => boolean) => {
    let n = 0;
    while (taken(make(n))) n++;
    return make(n);
};

function FlatFields({ p, spec }: { p: ExtraProps, spec: RuinSpec }) {
    const sheets = spec.sheets ?? [];
    const lines = spec.flatMode === "lines";
    const w = sheets[0]?.w ?? 4, h = sheets[0]?.h ?? 4;
    const dir = sheets[0] ? dirOf(sheets[0].path) : "block/flat";
    const sprouts = spec.sprouts ?? [];
    const connect = spec.connect ?? ["GROUND"];
    const have = (path: string) => p.data.textures.some(t => t.path === path);
    const make = (list: { path: string, w: number, h: number }[]) => {
        const miss = list.filter(x => PATH.test(x.path) && !have(x.path));
        if (miss.length) p.services?.createTextures?.(miss.map(x => ({ ...x, ...(p.entry.group ? { group: p.entry.group } : {}) })));
    };
    const create = (path: string, size: [number, number]) => PATH.test(path) && !have(path)
        ? iconButton(plusSvg, "Create Texture", "rb-flat-create", () => make([{ path, w: size[0], h: size[1] }]), "var(--accent)") : null;
    const setSheets = (next: Sheet[]) => setSpec(p, { sheets: next });
    const setSprout = (i: number, patch: Partial<Sprout>) => setSpec(p, { sprouts: sprouts.map((x, j) => j === i ? { ...x, ...patch } : x) });
    const addSheet = () => {
        const path = free(n => `${dir}/${p.entry.name}_${n}`, x => sheets.some(s => s.path === x));
        make([{ path, w: w * 16, h: h * 16 }]);
        setSheets([...sheets, { path, w, h }]);
    };
    const addSprout = () => {
        const texture = free(n => sproutPath(dir, p.entry.name, n), x => sprouts.some(s => s.texture === x) || have(x));
        make([{ path: texture, w: 16, h: 16 }]);
        setSpec(p, { sprouts: [...sprouts, { texture, perFace: 0.5, ...SPROUT_DEFAULT }] });
    };
    const setConnect = (s: Surface, on: boolean) => {
        const next = SURFACES.map(([, x]) => x).filter(x => x === s ? on : connect.includes(x));
        setSpec(p, { connect: next.length === 1 && next[0] === "GROUND" ? undefined : next });
    };
    const edge = spec.mask === undefined ? "default" : spec.mask === null ? "none" : "custom";
    return (
        <>
            <datalist id="rb-side-textures">{p.data.textures.map(t => <option key={t.id} value={t.path} />)}</datalist>
            <Field label="Mode">
                <Choice value={lines ? "lines" : "sheet"} options={[["Sheet", "sheet"], ["Lines", "lines"]]} data="side-flat-mode" small
                    onChange={(v: string) => setSpec(p, v === "lines" ? { flatMode: "lines", sheets: sheets.map(s => ({ ...s, w: 4, h: 4 })) } : { flatMode: "sheet" })} />
            </Field>
            {!lines && (
                <Field label="Size">
                    {decimal(w, v => setSheets(sheets.map(s => ({ ...s, w: v }))), "rb-side-flat-w", "Width (blocks)", 1, 16, 1)}
                    <span className="dim">×</span>
                    {decimal(h, v => setSheets(sheets.map(s => ({ ...s, h: v }))), "rb-side-flat-h", "Height (blocks)", 1, 16, 1)}
                </Field>
            )}
            <Field label={lines ? "Phases" : "Sheets"}>
                <span data-rb-sheet-count style={{ flex: 1 }}>{sheets.length}</span>
                {iconButton(minusSvg, lines ? "Remove Phase" : "Remove Sheet", "rb-flat-sheet-remove", () => { if (sheets.length > 1) setSheets(sheets.slice(0, -1)); })}
                {iconButton(plusSvg, lines ? "Add Phase" : "Add Sheet", "rb-flat-sheet-add", addSheet)}
            </Field>
            {sheets.map((s, i) => (
                <Field key={i} label="">
                    {pathInput(s.path, v => setSheets(sheets.map((x, j) => j === i ? { ...x, path: v } : x)), "rb-side-sheet-" + i, (lines ? "Phase " : "Sheet ") + (i + 1))}
                    {create(s.path, [s.w * 16, s.h * 16])}
                </Field>
            ))}
            <Field label="Family">
                <input className="textInput" value={spec.family ?? ""} placeholder={p.entry.name} spellCheck={false} data-field="rb-side-family" title="Family"
                    style={{ width: 0, flex: 1, minWidth: 0, height: 24, fontSize: 12 }}
                    onChange={e => { const v = e.target.value.toLowerCase().replace(/[^a-z0-9_:]/g, ""); setSpec(p, v ? { family: v, level: spec.level ?? 1 } : { family: undefined, level: undefined }); }} />
                {spec.family && decimal(spec.level ?? 1, v => setSpec(p, { level: v }), "rb-side-level", "Level", 1, 9, 1)}
            </Field>
            <Field label="">
                <Toggle on={!!spec.oriented} label="Oriented" onChange={v => setSpec(p, { oriented: v || undefined })} data="side-oriented" />
                <Toggle on={!!spec.emissive} label="Emissive" onChange={v => setSpec(p, { emissive: v || undefined })} data="side-emissive" />
            </Field>
            {!lines && (
                <Field label="Edge">
                    <Choice value={edge} options={[["Soft", "default"], ["Sharp", "none"], ["Mask", "custom"]]} data="side-edge" small
                        onChange={(v: string) => setSpec(p, { mask: v === "default" ? undefined : v === "none" ? null : `${dir}/${p.entry.name}_mask` })} />
                </Field>
            )}
            {!lines && edge === "custom" && (
                <Field label="">
                    {pathInput(spec.mask ?? "", v => setSpec(p, { mask: v }), "rb-side-mask", "Edge Mask")}
                    {create(spec.mask ?? "", [16, 16])}
                </Field>
            )}
            <Field label="Join">
                {SURFACES.map(([label, s]) => <Toggle key={s} on={connect.includes(s)} label={label} onChange={v => setConnect(s, v)} data={"side-join-" + s.toLowerCase()} />)}
            </Field>
            <Field label="Item">
                <Toggle on={!!spec.item} label="Icon" onChange={v => {
                    const path = flatItem(dir, p.entry.name);
                    if (v) make([{ path, w: 16, h: 16 }]);
                    setSpec(p, { item: v ? path : undefined });
                }} data="side-item" />
                {spec.item !== undefined && pathInput(spec.item, v => setSpec(p, { item: v }), "rb-side-item", "Item Icon")}
                {spec.item !== undefined && create(spec.item, [16, 16])}
            </Field>
            <Field label="Sprouts">
                <span style={{ flex: 1, display: "flex", alignItems: "center", gap: 6 }} data-rb-sprout-count><Svg svg={seedlingSvg} size={11} color="var(--darkText)" />{sprouts.length}</span>
                {iconButton(plusSvg, "Add Sprout", "rb-sprout-add", addSprout)}
            </Field>
            {sprouts.map((s, i) => (
                <div key={i} data-rb-sprout={i} style={{ margin: "2px 10px", border: "1px solid var(--subBorder)", paddingBottom: 2 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 6px" }}>
                        {pathInput(s.texture, v => setSprout(i, { texture: v }), "rb-sprout-texture-" + i, "Sprout Texture")}
                        {create(s.texture, [16, 16])}
                        {iconButton(xmarkSvg, "Remove Sprout", "rb-sprout-remove", () => setSpec(p, { sprouts: sprouts.filter((_, j) => j !== i) }))}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 6px", flexWrap: "wrap" }}>
                        <span className="dim small">Per Face</span>
                        {decimal(s.perFace, v => setSprout(i, { perFace: v }), "rb-sprout-per-" + i, "Average count per face", 0, 16, 0.05)}
                        <span className="dim small">Tilt</span>
                        {decimal(s.tilt, v => setSprout(i, { tilt: v }), "rb-sprout-tilt-" + i, "Max tilt (degrees)", 0, 90, 5)}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 6px" }}>
                        <span className="dim small">Size</span>
                        {decimal(s.min, v => setSprout(i, { min: v }), "rb-sprout-min-" + i, "Min scale", 0.05, 4, 0.05)}
                        <span className="dim">–</span>
                        {decimal(s.max, v => setSprout(i, { max: v }), "rb-sprout-max-" + i, "Max scale", 0.05, 4, 0.05)}
                    </div>
                </div>
            ))}
        </>
    );
}

function CodeBox({ code, dim }: { code: string, dim?: boolean }) {
    const [copied, setCopied] = useState(false);
    return (
        <div style={{ position: "relative", margin: "8px 10px 0" }}>
            <pre data-rb-side-code style={{
                margin: 0, padding: "8px 10px", fontSize: 11, fontFamily: "Consolas, monospace", userSelect: "text", whiteSpace: "pre", overflowX: "auto",
                border: "1px solid var(--subBorder)", backgroundColor: "var(--subSubBackground)", opacity: dim ? .5 : 1
            }}>{code}</pre>
            <div className="squareButton" title="Copy" data-action="rb-side-copy" onClick={() => copyText(code, () => { setCopied(true); setTimeout(() => setCopied(false), 1200); }, e => runtime.api?.notify(String(e), "error"))}
                style={{ position: "absolute", top: 4, right: 4, width: 24, height: 24, backgroundColor: "var(--subSubBackground)" }}>
                <Svg svg={copySvg} color={copied ? "var(--accent)" : undefined} />
            </div>
        </div>
    );
}

const ellipsis = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

function Paths({ list }: { list: string[] }) {
    return (
        <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }} data-rb-paths>
            {list.map((x, i) => <span key={i} className="dim" title={x} style={ellipsis}>{x}</span>)}
        </div>
    );
}

function numberInput(value: number, set: (v: number) => void, field: string, max: number) {
    return (
        <input className="textInput" type="number" value={value} min={0.5} max={max} step={0.5} data-field={field} style={{ width: 56, height: 26, fontSize: 12 }}
            onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v > 0 && v <= max) set(v); }} />
    );
}

function FixedSide({ p, spec }: { p: ExtraProps, spec: RuinSpec }) {
    return (
        <>
            <Field label="id"><span data-rb-side-id style={ellipsis}>{p.entry.name}</span></Field>
            {spec.en && <Field label="English"><span style={ellipsis}>{spec.en}</span></Field>}
            {spec.ja && <Field label="日本語"><span style={ellipsis}>{spec.ja}</span></Field>}
            {spec.group && <Field label="Group"><span style={ellipsis}>{spec.group}</span></Field>}
            {spec.file && <Field label="Mod"><span title={spec.file} style={ellipsis}>{baseName(spec.file)}</span></Field>}
            <Field label="">
                <span className="dim" data-rb-fixed style={{ display: "flex", alignItems: "center", gap: 6, flex: 1 }}><Svg svg={lockSvg} size={11} />Read only</span>
                {p.data.mod?.folder && (
                    <div className="barButton" title="Import Ruin Blocks" data-action="rb-reimport" onClick={() => importBlocks(p as unknown as Parameters<typeof importBlocks>[0])} style={{ height: 24, width: "auto", padding: "0 8px", gap: 6 }}>
                        <Svg svg={importSvg} size={11} color="var(--darkText)" />
                        <span>Import</span>
                    </div>
                )}
            </Field>
            <CodeBox code={spec.code ?? ""} />
        </>
    );
}

export function RuinSide(p: ExtraProps) {
    const spec = ruinOf(p.entry)!;
    const [open] = p.shared.use<boolean>(SIDE, true);
    const folder = p.data.mod?.folder;
    const target = useTarget(folder);
    const modGroups = useModGroups(folder);
    if (!open) return null;
    const shell = (children: ReactNode) => (
        <div data-rb-side style={{ width: 300, flexShrink: 0, overflowY: "auto", borderLeft: "1px solid var(--primaryBorder)", backgroundColor: "var(--subBackground)", fontSize: 12, paddingBottom: 10 }}>
            {children}
        </div>
    );
    if (spec.fixed) return shell(<FixedSide p={p} spec={spec} />);
    const code = withGroup(blockCode(p.data, p.entry, spec), groupOf(spec), modGroups);
    const fresh = !!spec.group && modGroups !== null && !modGroups.includes(spec.group);
    const problems = blockProblems(p.data, p.entry, spec);
    const input = { width: 0, flex: 1, minWidth: 0, height: 26, fontSize: 12 };
    const likeBase = spec.kind === "door" ? doorLikeOptions : spec.kind === "trapdoor" ? trapdoorLikeOptions : spec.kind === "flat" ? flatLikeOptions : likeOptions;
    const like = spec.propCode !== undefined ? [["Custom", ""] as [string, string], ...likeBase] : likeBase;
    const sounds = DOOR_SOUNDS.some(([, v]) => v === spec.sound) ? DOOR_SOUNDS : [...DOOR_SOUNDS, [titleOf((spec.sound ?? "").toLowerCase()), spec.sound ?? ""] as [string, string]];
    return shell(
        <>
            <Field label="id">
                {spec.file
                    ? <span data-rb-side-id title={p.entry.name} style={ellipsis}>{p.entry.name}</span>
                    : <input className={"textInput" + (ID.test(p.entry.name) ? "" : " invalid")} value={p.entry.name} spellCheck={false} data-field="rb-side-id" style={input}
                        onChange={e => { const v = cleanId(e.target.value); if (v) renameBlock(p, v); }} />}
            </Field>
            <Field label="English">
                <input className="textInput" value={spec.en} placeholder={titleOf(p.entry.name)} spellCheck={false} data-field="rb-side-en" style={input} onChange={e => setSpec(p, { en: e.target.value })} />
            </Field>
            <Field label="日本語">
                <input className="textInput" value={spec.ja} spellCheck={false} data-field="rb-side-ja" style={input} onChange={e => setSpec(p, { ja: e.target.value })} />
            </Field>
            <Field label="Group">
                <GroupInput value={spec.group} groups={[...(modGroups ?? []), ...(p.data.models ?? []).map(m => ruinOf(m)?.group)]} field="rb-side-group" style={input} onChange={v => setSpec(p, { group: cleanGroup(v) })} />
            </Field>
            {fresh && (
                <Field label="New">
                    <input className="textInput" value={spec.groupEn ?? ""} placeholder={titleOf(spec.group)} spellCheck={false} data-field="rb-side-group-en" title="Group English" style={input}
                        onChange={e => setSpec(p, { groupEn: e.target.value })} />
                    <input className="textInput" value={spec.groupJa ?? ""} placeholder="日本語" spellCheck={false} data-field="rb-side-group-ja" title="Group 日本語" style={input}
                        onChange={e => setSpec(p, { groupJa: e.target.value })} />
                </Field>
            )}
            {spec.kind === "connected" ? (
                <>
                    <Field label="Models"><Paths list={[spec.core ?? "", spec.north ?? ""]} /></Field>
                    <Field label="Size">
                        {numberInput(spec.width ?? 4, v => setSpec(p, { width: v }), "rb-side-width", 16)}
                        <span className="dim">×</span>
                        {numberInput(spec.height ?? 16, v => setSpec(p, { height: v }), "rb-side-height", 32)}
                    </Field>
                    <Field label="Link">
                        <input className="textInput" value={spec.link ?? ""} placeholder={p.entry.name} spellCheck={false} data-field="rb-side-link" title="Connect Group" style={input}
                            onChange={e => setSpec(p, { link: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "") || undefined })} />
                    </Field>
                    <Field label="">
                        <Toggle on={spec.solid !== false} label="Connect to Solid" onChange={v => setSpec(p, { solid: v })} data="side-solid" />
                    </Field>
                </>
            ) : spec.kind === "stackable" ? (
                <Field label="Models"><Paths list={spec.models ?? []} /></Field>
            ) : isDoor(spec) ? (
                <>
                    {spec.doorModel && <>
                        <Field label="Model"><Paths list={[spec.doorModel]} /></Field>
                        <Field label=""><Toggle on={!!spec.obj} label="OBJ" onChange={v => setSpec(p, { obj: v })} data="side-obj" /></Field>
                    </>}
                    <Field label="Sound"><Choice value={spec.sound ?? "IRON"} options={sounds} onChange={(v: string) => setSpec(p, { sound: v })} data="side-sound" small /></Field>
                    <Field label="">
                        <Toggle on={spec.hand !== false} label="Open by Hand" onChange={v => setSpec(p, { hand: v })} data="side-hand" />
                    </Field>
                </>
            ) : spec.kind === "flat" ? (
                <FlatFields p={p} spec={spec} />
            ) : isFence(spec) ? (
                <Field label="Kind">
                    <Choice value={spec.kind} options={[["Fence", "fence"], ["Thin", "thinfence"]]} onChange={(v: RuinSpec["kind"]) => setSpec(p, { kind: v })} data="side-fence" small />
                </Field>
            ) : spec.kind === "simple" ? (
                <>
                    <Field label="Faces"><Choice value={spec.faces ?? "all"} options={FACE_PRESETS} onChange={(v: Faces) => changeFaces(p, spec, v)} data="side-faces" small /></Field>
                    <Field label="Shapes">
                        <div className="choice" data-rb-choice="side-shapes" style={{ flexWrap: "wrap" }}>
                            {SHAPES.map(([label, s]) => {
                                const on = (spec.shapes ?? []).includes(s);
                                return <div key={s} className={"choiceItem" + (on ? " chosen" : "")} data-value={s} style={{ height: 22, lineHeight: "22px", padding: "0 6px" }}
                                    onClick={() => setSpec(p, { shapes: on ? (spec.shapes ?? []).filter(x => x !== s) : [...(spec.shapes ?? []), s] })}>{label}</div>;
                            })}
                        </div>
                    </Field>
                    <Field label="">
                        <Toggle on={!!spec.random && !spec.axis} label="Random Rotate" onChange={v => setSpec(p, v ? { random: true, axis: false } : { random: false })} data="side-random" />
                        <Toggle on={!!spec.axis} label="Horizontal Axis" onChange={v => setSpec(p, v ? { axis: true, random: false } : { axis: false })} data="side-axis" />
                    </Field>
                </>
            ) : (
                <>
                    <Field label="Border"><span data-rb-border>{spec.size ?? 4}px</span></Field>
                    <Field label="Variants"><Choice value={spec.variants ?? 0} options={[0, 1, 2, 3, 4].map(n => [String(n), n] as [string, number])} onChange={(n: number) => changeVariants(p, spec, n)} data="side-variants" small /></Field>
                </>
            )}
            <Field label="Like">
                <select value={spec.propCode !== undefined ? "" : spec.prop || "-"} data-field="rb-side-like" title={spec.propCode}
                    onChange={e => { if (e.target.value) setSpec(p, { prop: e.target.value === "-" ? "" : e.target.value, propCode: undefined }); }}
                    style={{ flex: 1, height: 24, backgroundColor: "var(--subSubBackground)", border: "1px solid var(--primaryBorder)", font: "inherit", fontSize: 12, outline: "none" }}>
                    {like.map(([label, v]) => <option key={v} value={v}>{label}</option>)}
                </select>
            </Field>
            <Field label="Tool"><Choice value={spec.tag} options={TAGS} onChange={v => setSpec(p, { tag: v })} data="side-tag" small /></Field>
            <Field label="More">
                <ExtraField value={spec.extra} onCommit={extra => setSpec(p, { extra })} />
            </Field>
            {folder && <Field label="Mod">{spec.file ? <span title={spec.file} data-rb-target-file style={ellipsis}>{baseName(spec.file)}</span> : <TargetRow folder={folder} target={target} />}</Field>}
            {problems.length > 0 && (
                <div className="dangerText small" data-rb-problems style={{ padding: "4px 10px" }}>
                    {problems.map(x => <div key={x}>{x}</div>)}
                </div>
            )}
            <CodeBox code={code} dim={problems.length > 0} />
        </>
    );
}
