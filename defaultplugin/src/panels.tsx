import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { LookSurface, Panel, PanelProps, SettingsSection, WorkspaceContext } from "vmrm-sdk";
import { Icon, IconButton, SvgIcon, svgs, type IconName } from "./icons";
import { Section, small } from "./section";
import { ModelPanel } from "./modelPanel";
import {
    alphaOf, blockRange, BLENDS, depthOf, FILTERS, groupThumb, hexToValue, hiddenByCollapse, imageToUrl, isInside, layersUrl, layerThumb, maskThumb, moveBlock, newFilter, newFilterLayer, newGroup, newLayer, normalizeHex, rgbHex, selectFrame, uid, withAlpha,
    type BlendMode, type FilterType, type Layer, type Texture
} from "./layers";
import { activeLayer, DEFAULT_COLOR, docTextureId, findModel, findTexture, K, remember, updateLayer, updateTexture } from "./texture";
import { api } from "./runtime";
import { ToolPanel } from "./toolPanel";
import {
    attrsOf, DEFAULT_GROUP, brushJson, bundleJson, brushPreview, brushTitle, parseBrushes, settingFor, SQUARE, toBrushFile, toolIcon, toolKeys, toolName,
    addUserBrushes, GROUPS_KEY, scriptError, NO_GROUPS, useBrushes, usePaintOptions, type BrushGroup, type BrushGroups, usePalettes, useRadialPages, useStored, type BrushSetting, type PaletteGroup, type RadialPageDef, type UserBrush
} from "./brushes";
import { checkerBg } from "./Radial";
import { useJsReady } from "./jsBrush";
import { formatPalette, imageColors, MIN_PANEL, PALETTE_FORMATS, PALETTE_IMPORT_EXTS, readPaletteBytes } from "./palettes";
import type { PackData } from "./pack";
import { Vanilla } from "./vanilla";
import { useContextMenu, type MenuEntry } from "./contextMenu";
import { cycle, KeyActions, KeyHint, menuActions, type ActionMap } from "./actions";
import { alphaSelection, applyMask, canMergeDown, fillLayer, flatten, flipLayer, mergeDown, mergeVisible } from "./layerOps";
import { selectionStore, useSelection } from "./selection";
import { templateOf } from "./brushTemplates";
import { L, useLang } from "./i18n";
import { toolbarEntries, useToolbarEdge, useToolbarItems, type ToolbarEdge } from "./editorUi";

type P = PanelProps<PackData>;

const GAP = 3;
const DEF = "def:";
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const BLEND_NAMES: Record<BlendMode, string> = { normal: "Normal", multiply: "Multiply", screen: "Screen", overlay: "Overlay", add: "Add", darken: "Darken", lighten: "Lighten" };

function Range({ label, value, min, max, onChange, field, unit = "" }: { label: string, value: number, min: number, max: number, onChange: (v: number) => void, field?: string, unit?: string }) {
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 8px" }} title={label}>
            <span className="dim" style={{ fontSize: 11, width: 66, flexShrink: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
            <input type="range" min={min} max={max} value={value} data-field={field}
                onChange={e => onChange(Number(e.target.value))}
                style={{ flex: 1, minWidth: 30, accentColor: "var(--chosenWindowButtonBackground)" }} />
            <span style={{ fontSize: 11, width: 34, textAlign: "right" }}>{value}{unit}</span>
        </div>
    );
}

export function Popover({ anchor, onClose, children, width = 240 }: { anchor: DOMRect, onClose: () => void, children: React.ReactNode, width?: number }) {
    const ref = useRef<HTMLDivElement>(null);
    useEffect(() => {
        function down(e: PointerEvent) {
            if (!ref.current?.contains(e.target as Node)) onClose();
        }
        function key(e: KeyboardEvent) {
            if (e.key === "Escape") onClose();
        }
        const t = setTimeout(() => window.addEventListener("pointerdown", down), 0);
        window.addEventListener("keydown", key);
        return () => {
            clearTimeout(t);
            window.removeEventListener("pointerdown", down);
            window.removeEventListener("keydown", key);
        };
    }, []);
    const left = Math.max(4, Math.min(window.innerWidth - width - 4, anchor.left));
    const below = anchor.bottom + 4;
    const up = below + 200 > window.innerHeight;
    const place = up ? { bottom: window.innerHeight - anchor.top + 4 } : { top: below };
    return createPortal(
        <div ref={ref} data-popover style={{
            position: "fixed", left, ...place, width, maxHeight: Math.min(360, up ? anchor.top - 8 : window.innerHeight - below - 4), overflowY: "auto", zIndex: 900,
            backgroundColor: "var(--subSubBackground)", border: "1px solid var(--primaryBorder)", boxShadow: "0 4px 16px rgba(0,0,0,.3)"
        }}>{children}</div>,
        document.body
    );
}

function ColorEditor({ color, setColor }: { color: string, setColor: (c: string) => void }) {
    const [text, setText] = useState(color);
    useEffect(() => setText(color), [color]);
    function commit() {
        const c = normalizeHex(text);
        if (c) setColor(c);
        else setText(color);
    }
    return (
        <div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 8px 2px" }}>
                <div title={L("Color")} style={{ position: "relative", width: 28, height: 28, flexShrink: 0, border: "1px solid var(--primaryBorder)", ...checkerBg(color) }}>
                    <input type="color" value={rgbHex(color)} data-color onChange={e => setColor(withAlpha(e.target.value, alphaOf(color)))}
                        style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer" }} />
                </div>
                <input className="textInput" value={text} spellCheck={false} data-field="hex" title={L("Hex")}
                    onChange={e => setText(e.target.value)} onBlur={commit} onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                    style={{ height: 24, width: 0, flex: 1, fontFamily: "monospace", fontSize: 11 }} />
            </div>
            <Range label={L("Alpha")} min={0} max={255} value={alphaOf(color)} field="alpha" onChange={v => setColor(withAlpha(color, v))} />
        </div>
    );
}

export function BrushAttrSliders({ setting, update }: { setting: BrushSetting, update: (patch: Partial<BrushSetting>) => void }) {
    return (
        <>
            <Slider label={L("Spacing")} min={0} max={300} step={5} value={setting.spacing ?? 0} text={setting.spacing ? setting.spacing + "%" : L("Off")} field="brush-spacing" onChange={v => update({ spacing: v })} />
            <Slider label={L("Angle")} min={0} max={355} step={5} value={setting.angle ?? 0} text={(setting.angle ?? 0) + "°"} field="brush-angle" onChange={v => update({ angle: v })} />
            <Slider label={L("Angle ±")} min={0} max={180} step={5} value={setting.angleJitter ?? 0} text={setting.angleJitter ? "±" + setting.angleJitter + "°" : L("Off")} field="brush-angle-jitter" onChange={v => update({ angleJitter: v })} />
            <Slider label={L("Angle Step")} min={0} max={180} step={5} value={setting.angleStep ?? 0} text={setting.angleStep ? setting.angleStep + "°" : L("Off")} field="brush-angle-step" onChange={v => update({ angleStep: v })} />
            <Slider label={L("Size ±")} min={0} max={100} step={5} value={setting.sizeJitter ?? 0} text={setting.sizeJitter ? "±" + setting.sizeJitter + "%" : L("Off")} field="brush-size-jitter" onChange={v => update({ sizeJitter: v })} />
            <Slider label={L("Scatter")} min={0} max={300} step={5} value={setting.scatter ?? 0} text={setting.scatter ? setting.scatter + "%" : L("Off")} field="brush-scatter" onChange={v => update({ scatter: v })} />
        </>
    );
}

function BrushSettingEditor({ setting, update, children, attrs }: { setting: BrushSetting, update: (patch: Partial<BrushSetting>) => void, children?: React.ReactNode, attrs?: boolean }) {
    return (
        <div>
            <Range label={L("Size")} min={1} max={64} value={setting.size} field="brush-size" unit="px" onChange={v => update({ size: v })} />
            <Range label={L("Opacity")} min={1} max={100} value={setting.opacity} field="brush-opacity" unit="%" onChange={v => update({ opacity: v })} />
            {attrs && <BrushAttrSliders setting={setting} update={update} />}
            <div style={{ display: "flex", padding: "0 4px" }}>
                <IconButton name="overlap" title={setting.overlap ? L("Overlap In Stroke: On") : L("Overlap In Stroke: Off")} on={setting.overlap} data="brush-overlap" onClick={() => update({ overlap: !setting.overlap })} />
                {children}
            </div>
        </div>
    );
}

function PaintOptions({ shared }: { shared: P["shared"] }) {
    const { perfect, setPerfect, filled, setFilled } = usePaintOptions(shared);
    return (
        <>
            <IconButton name="stairs" title={perfect ? L("Pixel Perfect: On") : L("Pixel Perfect: Off")} on={perfect} data="pixel-perfect" onClick={() => setPerfect(!perfect)} />
            <IconButton name="roller" title={filled ? L("Filled Shapes: On") : L("Filled Shapes: Off")} on={filled} data="shape-fill" onClick={() => setFilled(!filled)} />
        </>
    );
}

const Tools = memo(function Tools({ shared }: P) {
    useLang();
    const { brush, setting, updateSetting } = useBrushes(shared);
    const [color, setColor] = shared.use<string>(K.color, DEFAULT_COLOR);
    const [recent] = shared.use<string[]>(K.recent, []);

    return (
        <div style={{ display: "flex", height: "100%" }}>
            <div style={{ flex: 1, minWidth: 0, overflowY: "auto" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 8px 2px" }} title={brush.name} data-current-brush={brush.key}>
                    <div style={{ width: 24, height: 24, display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid var(--subBorder)" }}>
                        <SvgIcon svg={brushPreview(brush)} size={18} color="var(--stressText)" />
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 100, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{brush.name}</span>
                </div>
                <BrushSettingEditor setting={setting} update={updateSetting}><PaintOptions shared={shared} /></BrushSettingEditor>
                <div style={{ borderTop: "1px solid var(--subBorder)", marginTop: 4 }}>
                    <ColorEditor color={color} setColor={setColor} />
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 2, padding: "4px 8px" }} data-recent>
                    {recent.filter(c => c !== color).slice(0, 15).map(c => (
                        <div key={c} title={c} onClick={() => setColor(c)} style={{ width: 16, height: 16, border: "1px solid var(--primaryBorder)", ...checkerBg(c) }} />
                    ))}
                </div>
            </div>
        </div>
    );
}, (a, b) => a.shared === b.shared);

function brushFromLayer(t: Texture, name: string): UserBrush | null {
    const l = activeLayer(t);
    if (!l.px) return null;
    let x0 = t.w, y0 = t.h, x1 = -1, y1 = -1;
    l.px.forEach((v, i) => {
        if (!(v & 255)) return;
        const x = i % t.w, y = (i / t.w) | 0;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    });
    if (x1 < 0) return null;
    const w = Math.min(64, x1 - x0 + 1), h = Math.min(64, y1 - y0 + 1);
    const data: number[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.push(l.px[(y0 + y) * t.w + x0 + x] & 255);
    return { id: uid(), format: "vmrm-brush", version: 1, name, shape: { w, h, data }, size: Math.max(w, h), opacity: 100, overlap: false };
}

export function Slider({ label, value, min, max, step = 1, text, field, onChange }: { label: string, value: number, min: number, max: number, step?: number, text?: string, field: string, onChange: (v: number) => void }) {
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 8px" }} title={label}>
            <span className="dim" style={{ fontSize: 11, width: 66, flexShrink: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
            <input type="range" min={min} max={max} step={step} value={value} data-field={field}
                onChange={e => onChange(Number(e.target.value))}
                style={{ flex: 1, minWidth: 30, accentColor: "var(--chosenWindowButtonBackground)" }} />
            <span style={{ fontSize: 11, width: 34, textAlign: "right" }}>{text ?? value}</span>
        </div>
    );
}

function BrushEditor({ brush, save, setting, updateSetting, onClose }: { brush: UserBrush, save: (b: UserBrush) => void, setting: BrushSetting, updateSetting: (patch: Partial<BrushSetting>) => void, onClose: () => void }) {
    const tpl = templateOf(brush);
    const [script, setScript] = useState(brush.script ?? "");
    useEffect(() => setScript(brush.script ?? ""), [brush.id, brush.script]);
    const err = brush.script !== undefined && !tpl ? scriptError(script, brush.lang ?? "molang") : null;
    function setParam(key: string, v: number) {
        if (!tpl) return;
        const params = { ...tpl.params, [key]: v };
        save({ ...brush, script: tpl.t.make(params), template: { id: tpl.t.id, params } });
    }
    function commitScript() {
        if (!err && script !== brush.script) save({ ...brush, script });
    }
    function setBase(patch: Partial<BrushSetting>) {
        save({ ...brush, ...patch });
        updateSetting(patch);
    }
    function setSpacing(v: number) {
        const { spacing, ...rest } = brush;
        save(v > 0 ? { ...rest, spacing: v } : rest);
        updateSetting({ spacing: v });
    }
    return (
        <div data-brush-editor={brush.id} style={{ borderTop: "1px solid var(--subBorder)", flexShrink: 0, maxHeight: "50%", overflowY: "auto", paddingBottom: 4 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "4px 4px 2px 8px" }}>
                <input className="textInput" value={brush.name} spellCheck={false} data-field="brush-name" title={L("Name")}
                    onChange={e => save({ ...brush, name: e.target.value.slice(0, 64) })} onBlur={e => { if (!e.target.value.trim()) save({ ...brush, name: "Brush" }); }}
                    style={{ height: 22, flex: 1, width: 0, fontSize: 12 }} />
                <IconButton name="xmark" title={L("Close")} data="brush-editor-close" size={12} onClick={onClose} />
            </div>
            <Slider label={L("Size")} min={1} max={64} value={setting.size} text={setting.size + "px"} field="brush-edit-size" onChange={v => setBase({ size: v })} />
            <Slider label={L("Opacity")} min={1} max={100} value={setting.opacity} text={setting.opacity + "%"} field="brush-edit-opacity" onChange={v => setBase({ opacity: v })} />
            <Slider label={L("Spacing")} min={0} max={300} step={5} value={setting.spacing ?? brush.spacing ?? 0} text={(setting.spacing ?? brush.spacing) ? (setting.spacing ?? brush.spacing) + "%" : L("Off")} field="brush-edit-spacing" onChange={setSpacing} />
            <div style={{ display: "flex", padding: "0 4px" }}>
                <IconButton name="overlap" title={setting.overlap ? L("Overlap In Stroke: On") : L("Overlap In Stroke: Off")} on={setting.overlap} data="brush-edit-overlap" onClick={() => setBase({ overlap: !setting.overlap })} />
            </div>
            {tpl && tpl.t.params.map(p => (
                <Slider key={p.key} label={L(p.label)} min={p.min} max={p.max} step={p.step} value={tpl.params[p.key]} field={"brush-param-" + p.key} onChange={v => setParam(p.key, v)} />
            ))}
            {brush.script !== undefined && !tpl && (
                <div style={{ padding: "2px 8px" }}>
                    <textarea className="textInput" value={script} spellCheck={false} data-field="brush-script" title={L("Script")}
                        onChange={e => setScript(e.target.value)} onBlur={commitScript}
                        style={{ width: "100%", boxSizing: "border-box", height: 80, resize: "vertical", fontFamily: "monospace", fontSize: 11, borderColor: err ? "var(--dangerText, #d55)" : undefined }} />
                    {err && <div className="small" style={{ color: "var(--dangerText, #d55)" }}>{err}</div>}
                </div>
            )}
        </div>
    );
}

function Brushes({ shared, data, activeDoc, headless }: P & { headless?: boolean }) {
    const { brushes, brush, setBrushKey, user, setUser, settings, setSettings } = useBrushes(shared);
    const [armed, setArmed] = useState(false);
    const tex = findTexture(data, activeDoc);
    const exportable = toBrushFile(brush);
    useJsReady();
    const [grouping, storeGrouping] = useStored<BrushGroups>(shared, GROUPS_KEY, "brushGroups", NO_GROUPS);
    const [renaming, setRenaming] = useState<string | null>(null);
    const [editing, setEditing] = useState<string | null>(null);
    const menu = useContextMenu();
    const [dragging, setDragging] = useState<string | null>(null);
    const [drop, setDrop] = useState<{ key?: string, group?: string | null, after?: boolean } | null>(null);
    const dragRef = useRef<{ key: string, x: number, y: number, on: boolean } | null>(null);
    const dragged = useRef(false);
    const defGroup = (b: typeof brush) => b.group ? DEF + b.group : null;
    const virtual = [...new Map(brushes.filter(b => b.group && grouping.of[b.key] === undefined && !grouping.groups.some(g => g.id === DEF + b.group))
        .map(b => [DEF + b.group, { id: DEF + b.group, name: b.group! } as BrushGroup])).values()];
    const groups = [...virtual, ...grouping.groups];
    const edited = editing ? user.find(u => "user:" + u.id === editing) ?? null : null;
    const editedInfo = edited ? brushes.find(b => b.key === editing) ?? null : null;
    const editSetting = editedInfo ? settingFor(editedInfo, settings, editedInfo.key) : null;
    const byKey = new Map(brushes.map(b => [b.key, b]));
    const groupOf = (key: string) => {
        const g = grouping.of[key];
        if (g === "") return null;
        if (g && groups.some(x => x.id === g)) return g;
        const b = byKey.get(key);
        const d = b ? defGroup(b) : null;
        return d && groups.some(x => x.id === d) ? d : null;
    };
    const rank = new Map((grouping.order ?? []).map((k, i) => [k, i]));
    const sorted = brushes.map((b, i) => ({ b, i, r: rank.get(b.key) ?? Infinity })).sort((a, b) => a.r - b.r || a.i - b.i).map(x => x.b);

    function setGrouping(next: BrushGroups) {
        const used = new Set(Object.values(next.of));
        const missing = virtual.filter(v => used.has(v.id) && !next.groups.some(g => g.id === v.id));
        storeGrouping(missing.length ? { ...next, groups: [...missing, ...next.groups] } : next);
    }

    function assign(of: Record<string, string>, key: string, id: string | null) {
        const b = byKey.get(key);
        const { [key]: _, ...rest } = of;
        if (id) return b && defGroup(b) === id && !grouping.groups.some(g => g.id === id) ? rest : { ...rest, [key]: id };
        return b?.group ? { ...rest, [key]: "" } : rest;
    }

    function dropOn(key: string, target: NonNullable<typeof drop>) {
        const keys = sorted.map(b => b.key).filter(k => k !== key);
        let group: string | null;
        if (target.key) {
            group = groupOf(target.key);
            keys.splice(keys.indexOf(target.key) + (target.after ? 1 : 0), 0, key);
        } else {
            group = target.group ?? null;
            const last = keys.map((k, i) => [k, i] as const).filter(([k]) => groupOf(k) === group).pop();
            keys.splice(last ? last[1] + 1 : keys.length, 0, key);
        }
        setGrouping({ ...grouping, of: assign(grouping.of, key, group), order: keys });
    }

    function targetAt(x: number, y: number, key: string): typeof drop {
        const el = document.elementFromPoint(x, y) as HTMLElement | null;
        const t = el?.closest<HTMLElement>("[data-brush]");
        if (t && t.dataset.brush !== key) {
            const r = t.getBoundingClientRect();
            return { key: t.dataset.brush, after: x > r.left + r.width / 2 };
        }
        const h = el?.closest<HTMLElement>("[data-brush-group]");
        if (h) return { group: h.dataset.brushGroup };
        if (el?.closest("[data-brush-list]") && !t) return { group: null };
        return null;
    }

    function startDrag(e: React.PointerEvent, key: string) {
        if (e.button !== 0) return;
        dragRef.current = { key, x: e.clientX, y: e.clientY, on: false };
        let target: typeof drop = null;
        const move = (ev: PointerEvent) => {
            const d = dragRef.current;
            if (!d) return;
            if (!d.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 4) {
                d.on = true;
                setDragging(d.key);
            }
            if (d.on) {
                target = targetAt(ev.clientX, ev.clientY, d.key);
                setDrop(target);
            }
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            const d = dragRef.current;
            dragRef.current = null;
            if (d?.on) {
                dragged.current = true;
                setTimeout(() => { dragged.current = false; }, 0);
                if (target) dropOn(d.key, target);
            }
            setDragging(null);
            setDrop(null);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }

    async function exportGroup(g: BrushGroup) {
        const files = sorted.filter(b => groupOf(b.key) === g.id).flatMap(b => {
            const f = toBrushFile(b);
            if (!f) return [];
            const st = settingFor(b, settings, b.key);
            return [{ ...f, size: st.size, opacity: st.opacity, overlap: st.overlap, ...attrsOf(st), group: g.name }];
        });
        if (!files.length) return api().notify(L("No brushes to export."), "error");
        const path = await api().files.saveFile({
            defaultName: (g.name.replace(/[\\/:*?"<>|]+/g, "_").trim() || "brushes") + ".vmbrushpack",
            filters: [{ name: "VMRM Brush Bundle", extensions: ["vmbrushpack"] }],
            data: bundleJson(g.name, "", files)
        });
        if (path) api().notify(path);
    }

    function addGroup(key?: string) {
        const g = { id: uid(), name: "Group " + (groups.length + 1) };
        setGrouping({ groups: [...groups, g], of: key ? { ...grouping.of, [key]: g.id } : grouping.of });
        setRenaming(g.id);
    }

    function renameGroup(id: string, name: string) {
        setRenaming(null);
        const v = name.trim().slice(0, 40);
        if (v) setGrouping({ ...grouping, groups: groups.map(g => g.id === id ? { ...g, name: v } : g) });
    }

    function moveGroup(id: string, by: number) {
        const i = groups.findIndex(g => g.id === id), j = i + by;
        if (i < 0 || j < 0 || j >= groups.length) return;
        const next = [...groups];
        [next[i], next[j]] = [next[j], next[i]];
        setGrouping({ ...grouping, groups: next });
    }

    function deleteGroup(id: string) {
        const of = Object.fromEntries(Object.entries(grouping.of).filter(([, g]) => g !== id));
        for (const b of brushes) if (defGroup(b) === id && of[b.key] === undefined) of[b.key] = "";
        storeGrouping({ ...grouping, groups: groups.filter(g => g.id !== id), of });
    }

    function toggleGroup(id: string) {
        setGrouping({ ...grouping, groups: groups.map(g => g.id === id ? { ...g, collapsed: !g.collapsed || undefined } : g) });
    }

    function setGroup(key: string, id: string | null) {
        setGrouping({ ...grouping, of: assign(grouping.of, key, id) });
    }

    function removeKey(key: string) {
        setUser(user.filter(u => "user:" + u.id !== key));
        const { [key]: _, ...rest } = settings;
        setSettings(rest);
        if (grouping.of[key] !== undefined) {
            const { [key]: _, ...of } = grouping.of;
            setGrouping({ ...grouping, of });
        }
        if (brush.key === key) setBrushKey(SQUARE);
    }

    function addUser(b: UserBrush) {
        setUser([...user, b]);
        setBrushKey("user:" + b.id);
    }

    function saveUser(b: UserBrush) {
        setUser(user.map(u => u.id === b.id ? b : u));
    }

    function sourceOf(b: typeof brush): UserBrush | null {
        if (b.user) return user.find(u => "user:" + u.id === b.key) ?? null;
        const f = toBrushFile(b);
        return f ? { ...f, id: "" } : null;
    }

    function duplicate(b: typeof brush) {
        const src = sourceOf(b);
        if (!src) return;
        const s = settingFor(b, settings, b.key);
        const copy: UserBrush = { ...src, id: uid(), name: (src.name + " Copy").slice(0, 64), size: s.size, opacity: s.opacity, overlap: s.overlap, ...attrsOf(s) };
        addUser(copy);
        const g = groupOf(b.key);
        if (g) setGrouping({ ...grouping, of: { ...grouping.of, ["user:" + copy.id]: g } });
        setEditing("user:" + copy.id);
    }

    function fromLayer() {
        if (!tex) return;
        const b = brushFromLayer(tex, "Brush " + (user.length + 1));
        if (!b) return api().notify(L("The layer is empty."), "error");
        addUser(b);
    }

    async function importFile() {
        try {
            const file = await api().files.openText({ filters: [{ name: "VMRM Brush", extensions: ["vmbrush", "vmbrushpack"] }] });
            if (!file) return;
            const parsed = parseBrushes(file.text);
            const list = parsed.brushes;
            if (!list.length) return;
            const r = await addUserBrushes(list, shared, /\.vmbrushpack$/i.test(file.name) ? parsed.name || file.name.replace(/\.vmbrushpack$/i, "") : undefined);
            if (r.keys[0]) setBrushKey(r.keys[0]);
        } catch (e) {
            api().notify(String(e instanceof Error ? e.message : e), "error");
        }
    }

    async function exportFile() {
        if (!exportable) return;
        const s = settingFor(brush, settings, brush.key);
        const file = { ...exportable, size: s.size, opacity: s.opacity, overlap: s.overlap, ...attrsOf(s) };
        const path = await api().files.saveFile({
            defaultName: (brush.name.replace(/[\\/:*?"<>|]+/g, "_").trim() || "brush") + ".vmbrush",
            filters: [{ name: "VMRM Brush", extensions: ["vmbrush"] }],
            data: brushJson(file)
        });
        if (path) api().notify(path);
    }

    function remove() {
        if (!brush.user) return;
        if (!armed) return setArmed(true);
        setArmed(false);
        removeKey(brush.key);
    }

    const brushMenu = (b: typeof brush): MenuEntry[] => [
        { label: L("No Group"), checked: !groupOf(b.key), run: () => setGroup(b.key, null) },
        ...groups.map(g => ({ label: g.name, checked: groupOf(b.key) === g.id, run: () => setGroup(b.key, g.id) })),
        { separator: true },
        { label: L("New Group"), run: () => addGroup(b.key) },
        { separator: true },
        ...(b.user ? [{ label: L("Edit"), run: () => { setBrushKey(b.key); setEditing(b.key); } } as MenuEntry] : []),
        { label: L("Duplicate"), disabled: !sourceOf(b), run: () => duplicate(b) },
        ...(b.user ? [{ separator: true } as MenuEntry, { label: L("Delete"), danger: true, run: () => removeKey(b.key) }] : [])
    ];

    const groupMenu = (g: BrushGroup, i: number): MenuEntry[] => [
        { label: L("Rename"), run: () => setRenaming(g.id) },
        { label: L("New Group"), run: () => addGroup() },
        { label: L("Export Bundle"), run: () => exportGroup(g) },
        { separator: true },
        { label: L("Move Up"), disabled: i === 0, run: () => moveGroup(g.id, -1) },
        { label: L("Move Down"), disabled: i === groups.length - 1, run: () => moveGroup(g.id, 1) },
        { separator: true },
        { label: L("Delete Group"), danger: true, run: () => deleteGroup(g.id) }
    ];

    const tile = (b: typeof brush) => {
        const on = b.key === brush.key;
        const mark = drop?.key === b.key ? (drop.after ? { boxShadow: "inset -2px 0 0 var(--stressText)" } : { boxShadow: "inset 2px 0 0 var(--stressText)" }) : {};
        return (
            <div key={b.key} title={brushTitle(b, settingFor(b, settings, b.key))} data-brush={b.key} onClick={() => { if (!dragged.current) setBrushKey(b.key); }}
                onPointerDown={e => startDrag(e, b.key)}
                onContextMenu={e => menu.open(e, brushMenu(b))}
                style={{
                    width: 36, height: 36, display: "flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box",
                    border: "1px solid " + (on ? "var(--stressText)" : "var(--subBorder)"),
                    backgroundColor: on ? "var(--glass-subsub)" : "transparent",
                    opacity: dragging === b.key ? .4 : 1, touchAction: "none", ...mark
                }}>
                <SvgIcon svg={brushPreview(b)} size={24} color={on ? "var(--stressText)" : "var(--subText)"} />
            </div>
        );
    };

    if (headless) return <KeyActions map={{
        "brushes.fromLayer": { run: fromLayer, enabled: () => !!tex },
        "brushes.import": importFile,
        "brushes.export": { run: exportFile, enabled: () => !!exportable },
        "brushes.delete": { run: remove, enabled: () => !!brush.user },
        "brushes.duplicate": { run: () => duplicate(brush), enabled: () => !!sourceOf(brush) }
    }} />;
    return (
        <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
            <div style={{ display: "flex", alignItems: "center", borderBottom: "1px solid var(--subBorder)", flexShrink: 0, flexWrap: "wrap" }}>
                <IconButton name="plus" title={L("New Brush From Layer")} data="brush-from-layer" size={12} disabled={!tex} onClick={fromLayer} />
                <IconButton name="fileImport" title={L("Import Brush")} data="brush-import" size={12} onClick={importFile} />
                <IconButton name="fileExport" title={exportable ? L("Export Brush") : L("Script brushes cannot be exported")} data="brush-export" size={12} disabled={!exportable} onClick={exportFile} />
                <div onMouseLeave={() => setArmed(false)}>
                    <IconButton name={armed ? "check" : "trash"} danger={armed} title={L("Delete Brush")} data="brush-delete" size={12} disabled={!brush.user} onClick={remove} />
                </div>
                <IconButton name="folderClosed" title={L("New Group")} data="brush-group-new" size={12} onClick={() => addGroup()} />
                <IconButton name="sliders" title={L("Edit Brush")} data="brush-edit" size={12} on={!!edited} disabled={!brush.user} onClick={() => setEditing(edited ? null : brush.key)} />
                <IconButton name="copy" title={L("Duplicate Brush")} data="brush-duplicate" size={12} disabled={!sourceOf(brush)} onClick={() => duplicate(brush)} />
            </div>
            <div data-brush-list onContextMenu={e => menu.open(e, [{ label: L("New Group"), run: () => addGroup() }])}
                style={{ flex: 1, minHeight: 0, overflow: "auto", display: "flex", flexWrap: "wrap", alignContent: "flex-start", gap: GAP, padding: 6 }}>
                {sorted.filter(b => !groupOf(b.key)).map(tile)}
                {groups.map((g, i) => {
                    const members = sorted.filter(b => groupOf(b.key) === g.id);
                    return [
                        <div key={"group:" + g.id} data-brush-group={g.id} onClick={() => renaming !== g.id && toggleGroup(g.id)} onDoubleClick={() => setRenaming(g.id)}
                            onContextMenu={e => menu.open(e, groupMenu(g, i))}
                            style={{ flexBasis: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", display: "flex", alignItems: "center", gap: 6, height: 24, marginTop: 4, borderBottom: "1px solid " + (drop && !drop.key && drop.group === g.id ? "var(--stressText)" : "var(--subBorder)"), cursor: "pointer", userSelect: "none" }}>
                            <Icon name={g.collapsed ? "chevronRight" : "chevronDown"} size={9} color="var(--darkText)" />
                            {renaming === g.id ? (
                                <input autoFocus className="textInput" defaultValue={g.name} spellCheck={false} data-field="group-name"
                                    style={{ height: 20, flex: 1, width: 0, minWidth: 0, boxSizing: "border-box", padding: "0 4px", fontSize: 12 }} onClick={e => e.stopPropagation()}
                                    onFocus={e => e.currentTarget.select()} onBlur={e => renameGroup(g.id, e.currentTarget.value)}
                                    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") setRenaming(null); }} />
                            ) : (
                                <span style={{ flex: 1, minWidth: 0, fontSize: 12, color: "var(--subText)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.name === DEFAULT_GROUP ? L(g.name) : g.name}</span>
                            )}
                            <span className="small dim">{members.length}</span>
                        </div>,
                        ...(g.collapsed ? [] : members.map(tile))
                    ];
                })}
            </div>
            {edited && editedInfo && editSetting && <BrushEditor brush={edited} save={saveUser} setting={editSetting}
                updateSetting={patch => setSettings({ ...settings, [editedInfo.key]: { ...editSetting, ...patch } })} onClose={() => setEditing(null)} />}
            {menu.menu}
        </div>
    );
}

function useBox(): [(el: HTMLElement | null) => void, { w: number, h: number }] {
    const [el, setEl] = useState<HTMLElement | null>(null);
    const [box, setBox] = useState({ w: 0, h: 0 });
    useEffect(() => {
        if (!el) return;
        const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
        ro.observe(el);
        return () => ro.disconnect();
    }, [el]);
    return [setEl, box];
}

function useHiddenPalettes(shared: P["shared"], projectId: string) {
    return useStored<string[]>(shared, K.paletteHidden, "paletteHidden:" + projectId, []);
}

function PaletteManager({ shared, project }: Pick<P, "shared" | "project">) {
    const [groups] = usePalettes(shared);
    const [hidden, setHidden] = useHiddenPalettes(shared, project.id);
    const shown = groups.filter(g => !hidden.includes(g.id)).length;
    return (
        <div data-palette-manager style={{ padding: "4px 0", minWidth: 200 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "0 4px 4px 10px", borderBottom: "1px solid var(--subBorder)" }}>
                <span className="dim small" style={{ flex: 1 }}>{project.name}</span>
                <IconButton name="eye" title={L("Show All")} data="palette-show-all" size={11} disabled={!hidden.length} onClick={() => setHidden([])} />
            </div>
            {groups.map(g => {
                const off = hidden.includes(g.id);
                const last = !off && shown <= 1;
                return (
                    <div key={g.id} className="listElement" data-palette-visible={g.name} data-off={off || undefined} title={last ? undefined : off ? L("Show In This Project") : L("Hide In This Project")}
                        style={{ minHeight: 26, fontSize: 12, display: "flex", alignItems: "center", gap: 8, padding: "0 10px", opacity: last ? .6 : 1, cursor: last ? "default" : "pointer" }}
                        onClick={() => { if (!last) setHidden(off ? hidden.filter(x => x !== g.id) : [...hidden, g.id]); }}>
                        <Icon name={off ? "eyeOff" : "eye"} size={11} color={off ? "var(--darkText)" : "var(--subText)"} />
                        <span style={{ display: "flex", flexShrink: 0, border: "1px solid var(--primaryBorder)" }}>
                            {g.colors.slice(0, 8).map((c, i) => <span key={i} style={{ width: 6, height: 10, ...checkerBg(c) }} />)}
                            {!g.colors.length && <span style={{ width: 6, height: 10 }} />}
                        </span>
                        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: off ? "var(--darkText)" : "var(--subText)" }}>{g.name}</span>
                    </div>
                );
            })}
        </div>
    );
}

function PaletteSettings(p: P & { close: () => void }) {
    return <PaletteManager shared={p.shared} project={p.project} />;
}

function Palette({ shared, dock, data, activeDoc, headless, project }: P & { headless?: boolean }) {
    const [groups, setGroups, ready] = usePalettes(shared);
    const [hidden, setHidden] = useHiddenPalettes(shared, project.id);
    const [groupId, setGroupId] = shared.use<string | null>(K.palette, null);
    const [color, setColor] = shared.use<string>(K.color, DEFAULT_COLOR);
    const [columns, setColumns] = useStored<number>(shared, "img.paletteColumns", "paletteColumns", 2);
    const [renaming, setRenaming] = useState<string | null>(null);
    const swatchCtx = useContextMenu();
    const tabCtx = useContextMenu();
    const [armed, setArmed] = useState(false);
    const [exportAt, setExportAt] = useState<DOMRect | null>(null);
    const [manageAt, setManageAt] = useState<DOMRect | null>(null);
    const [grid, box] = useBox();
    const visible = groups.filter(g => !hidden.includes(g.id));
    const shownGroups = visible.length ? visible : groups;
    const group = shownGroups.find(g => g.id === groupId) ?? shownGroups[0];
    const bottom = dock === "bottom";
    const [swatchDrop, setSwatchDrop] = useState<number | null>(null);
    const [swatchDrag, setSwatchDrag] = useState<number[] | null>(null);
    const swatchDragged = useRef(false);
    const [swatchSel, setSwatchSel] = useState<{ group: string, idx: number[] }>({ group: "", idx: [] });
    const swatchAnchor = useRef<number | null>(null);
    const [tabDrag, setTabDrag] = useState<{ from: number, to: number | null } | null>(null);
    const tabDragged = useRef(false);
    const [picked, setPicked] = useState<string[]>([]);
    const anchor = useRef<string | null>(null);
    const chosen = (picked.length ? picked : group ? [group.id] : []).filter(id => shownGroups.some(g => g.id === id));
    const many = chosen.length > 1;

    function clickTab(e: React.MouseEvent, g: PaletteGroup, gi: number) {
        if (tabDragged.current) return;
        if (e.shiftKey && anchor.current) {
            const a = shownGroups.findIndex(x => x.id === anchor.current);
            if (a >= 0) {
                const [lo, hi] = a < gi ? [a, gi] : [gi, a];
                setPicked(shownGroups.slice(lo, hi + 1).map(x => x.id));
                setGroupId(g.id);
                return;
            }
        }
        if (e.ctrlKey || e.metaKey) {
            const base = chosen;
            const next = base.includes(g.id) ? base.filter(id => id !== g.id) : [...base, g.id];
            setPicked(next.length ? next : [g.id]);
            anchor.current = g.id;
            if (!base.includes(g.id) || g.id !== group.id) setGroupId(next.includes(g.id) ? g.id : next[next.length - 1] ?? g.id);
            return;
        }
        anchor.current = g.id;
        setPicked([]);
        setGroupId(g.id);
    }

    function moveGroups(ids: string[], before: string | null) {
        const set = new Set(ids);
        const moving = groups.filter(g => set.has(g.id));
        const rest = groups.filter(g => !set.has(g.id));
        const i = before ? rest.findIndex(g => g.id === before) : -1;
        rest.splice(i < 0 ? rest.length : i, 0, ...moving);
        if (rest.some((g, k) => g !== groups[k])) {
            if (groupId !== group.id) setGroupId(group.id);
            setGroups(rest);
        }
    }

    function dragTab(e: React.PointerEvent, from: number) {
        if (e.button !== 0) return;
        const x0 = e.clientX, y0 = e.clientY;
        let on = false, to: number | null = null;
        tabDragged.current = false;
        const move = (ev: PointerEvent) => {
            if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
            on = true;
            tabDragged.current = true;
            const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest("[data-palette-tab-index]") as HTMLElement | null;
            if (el) {
                const i = Number(el.dataset.paletteTabIndex);
                const r = el.getBoundingClientRect();
                to = i + (ev.clientX > r.left + r.width / 2 ? 1 : 0);
            } else to = null;
            setTabDrag({ from, to });
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            setTabDrag(null);
            if (on && to !== null) {
                const id = shownGroups[from].id;
                const ids = many && chosen.includes(id) ? shownGroups.filter(g => chosen.includes(g.id)).map(g => g.id) : [id];
                const after = shownGroups.slice(to).find(g => !ids.includes(g.id));
                moveGroups(ids, after?.id ?? null);
            }
            setTimeout(() => { tabDragged.current = false; }, 0);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }

    function tabLine(i: number) {
        const to = tabDrag?.to;
        if (to === null || to === undefined || !tabDrag || to === tabDrag.from || to === tabDrag.from + 1) return null;
        if (to === i) return "inset 2px 0 0 var(--stressText)";
        if (to === i + 1 && i === shownGroups.length - 1) return "inset -2px 0 0 var(--stressText)";
        return null;
    }

    function hideGroups(ids: string[]) {
        const left = visible.filter(g => !ids.includes(g.id));
        if (!left.length) return api().notify(L("At least one palette must stay visible."), "error");
        setHidden([...new Set([...hidden, ...ids])]);
        setPicked([]);
        if (ids.includes(group.id)) setGroupId(left[0].id);
    }

    function deleteGroups(ids: string[]) {
        const next = groups.filter(g => !ids.includes(g.id));
        if (!next.length) return;
        setGroups(next);
        setPicked([]);
        const stay = next.filter(g => !hidden.includes(g.id));
        if (ids.includes(group.id)) setGroupId((stay[0] ?? next[0]).id);
    }

    function tabMenu(e: React.MouseEvent, g: PaletteGroup) {
        const ids = chosen.includes(g.id) ? chosen : [g.id];
        if (!chosen.includes(g.id)) { setPicked([]); setGroupId(g.id); }
        const n = ids.length;
        const at = new DOMRect(e.clientX, e.clientY, 0, 0);
        tabCtx.open(e, [
            { label: L("Rename"), action: "palette.rename", disabled: n > 1, run: () => setRenaming(g.id) },
            { label: n > 1 ? L("Delete {n} Palettes", { n }) : L("Delete"), action: "palette.delete", danger: true, disabled: groups.length - n < 1, run: () => deleteGroups(ids) },
            { separator: true },
            { label: n > 1 ? L("Hide {n} In This Project", { n }) : L("Hide In This Project"), disabled: visible.length - ids.filter(id => visible.some(v => v.id === id)).length < 1, run: () => hideGroups(ids) },
            { label: L("Show All"), disabled: !hidden.length, run: () => setHidden([]) },
            { label: L("Palettes In This Project…"), run: () => setManageAt(at) },
            { separator: true },
            { label: L("Select All"), disabled: shownGroups.length < 2, run: () => setPicked(shownGroups.map(x => x.id)) }
        ]);
    }

    const selIdx = group && swatchSel.group === group.id ? swatchSel.idx.filter(i => i < group.colors.length) : [];
    const multiSel = selIdx.length > 1;

    function selectSwatches(idx: number[]) {
        if (group) setSwatchSel({ group: group.id, idx: [...new Set(idx)].sort((a, b) => a - b) });
    }

    function clickSwatch(e: React.MouseEvent, i: number, c: string) {
        if (swatchDragged.current) return;
        if (e.shiftKey && swatchAnchor.current !== null) {
            const a = Math.min(swatchAnchor.current, group.colors.length - 1);
            const [lo, hi] = a < i ? [a, i] : [i, a];
            selectSwatches(Array.from({ length: hi - lo + 1 }, (_, k) => lo + k));
            setColor(c);
            return;
        }
        if (e.ctrlKey || e.metaKey) {
            const has = selIdx.includes(i);
            selectSwatches(has ? selIdx.filter(k => k !== i) : [...selIdx, i]);
            swatchAnchor.current = i;
            if (!has) setColor(c);
            return;
        }
        swatchAnchor.current = i;
        selectSwatches([i]);
        setColor(c);
    }

    function moveSwatches(ids: number[], to: number) {
        const set = new Set(ids);
        const moving = ids.map(k => group.colors[k]);
        const rest = group.colors.filter((_, k) => !set.has(k));
        const at = Math.max(0, Math.min(rest.length, to - ids.filter(k => k < to).length));
        rest.splice(at, 0, ...moving);
        if (rest.every((c, k) => c === group.colors[k])) return;
        setGroup(rest);
        selectSwatches(moving.map((_, k) => at + k));
        swatchAnchor.current = at;
    }

    function deleteSwatches(ids: number[]) {
        const set = new Set(ids);
        setGroup(group.colors.filter((_, k) => !set.has(k)));
        selectSwatches([]);
        swatchAnchor.current = null;
    }

    function swatchMenu(e: React.MouseEvent, i: number, c: string) {
        const ids = selIdx.includes(i) ? selIdx : [i];
        if (!selIdx.includes(i)) {
            selectSwatches([i]);
            swatchAnchor.current = i;
        }
        if (ids.length > 1) {
            swatchCtx.open(e, [
                { label: L("Copy Hex"), run: () => { navigator.clipboard.writeText(ids.map(k => group.colors[k]).join(" ")).catch(() => { }); } },
                { separator: true },
                { label: L("Move To Start"), disabled: ids.every((k, n) => k === n), run: () => moveSwatches(ids, 0) },
                { label: L("Move To End"), disabled: ids.every((k, n) => k === count - ids.length + n), run: () => moveSwatches(ids, count) },
                { separator: true },
                { label: L("Select All"), disabled: ids.length === count, run: () => selectSwatches(group.colors.map((_, k) => k)) },
                { label: L("Deselect"), run: () => selectSwatches([]) },
                { separator: true },
                { label: L("Delete {n} Colors", { n: ids.length }), danger: true, run: () => deleteSwatches(ids) }
            ]);
            return;
        }
        swatchCtx.open(e, [
            { label: L("Use Color"), run: () => setColor(c) },
            { label: L("Replace With Current"), disabled: c === color, run: () => setGroup(group.colors.map((x, j) => j === i ? color : x)) },
            { label: L("Insert Current Before"), run: () => { const a = group.colors.slice(); a.splice(i, 0, color); setGroup(a); } },
            { label: L("Copy Hex"), run: () => { navigator.clipboard.writeText(c).catch(() => { }); } },
            { separator: true },
            { label: L("Move Left"), disabled: i === 0, run: () => moveSwatches([i], i - 1) },
            { label: L("Move Right"), disabled: i >= count - 1, run: () => moveSwatches([i], i + 2) },
            { separator: true },
            { label: L("Select All"), disabled: count < 2, run: () => selectSwatches(group.colors.map((_, k) => k)) },
            { separator: true },
            { label: L("Delete"), danger: true, run: () => deleteSwatches([i]) }
        ]);
    }

    function dragSwatch(e: React.PointerEvent, from: number) {
        if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return;
        const x0 = e.clientX, y0 = e.clientY;
        let on = false, to: number | null = null;
        const ids = multiSel && selIdx.includes(from) ? selIdx : [from];
        swatchDragged.current = false;
        const move = (ev: PointerEvent) => {
            if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
            if (!on) setSwatchDrag(ids);
            on = true;
            swatchDragged.current = true;
            const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest("[data-swatch-index]") as HTMLElement | null;
            if (!el) { to = null; setSwatchDrop(null); return; }
            const i = Number(el.dataset.swatchIndex);
            const r = el.getBoundingClientRect();
            const after = bottom ? ev.clientY > r.top + r.height / 2 : ev.clientX > r.left + r.width / 2;
            to = Math.min(group.colors.length, i + (after && i < group.colors.length ? 1 : 0));
            setSwatchDrop(to);
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            setSwatchDrop(null);
            setSwatchDrag(null);
            if (on && to !== null) moveSwatches(ids, to);
            setTimeout(() => { swatchDragged.current = false; }, 0);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }

    function dropLine(i: number) {
        if (swatchDrop === null || !group) return null;
        if (swatchDrop === i) return bottom ? "inset 0 3px 0 var(--stressText)" : "inset 3px 0 0 var(--stressText)";
        if (swatchDrop === i + 1 && i === group.colors.length - 1) return bottom ? "inset 0 -3px 0 var(--stressText)" : "inset -3px 0 0 var(--stressText)";
        return null;
    }

    function setGroup(colors: string[]) {
        setGroups(groups.map(g => g.id === group.id ? { ...g, colors } : g));
    }

    function add() {
        const c = normalizeHex(color);
        if (c && !group.colors.includes(c)) setGroup([...group.colors, c]);
    }

    function fromImage() {
        const t = findTexture(data, activeDoc);
        if (!t) return;
        const colors = imageColors(t);
        if (!colors.length) return api().notify(L("The image has no colors."), "error");
        const g = { id: uid(), name: t.path.split("/").pop() || "Image", colors: colors.slice(0, 256) };
        setGroups([...groups, g]);
        setGroupId(g.id);
        if (colors.length > 256) api().notify(L("Only the first 256 colors were saved."));
    }

    function newGroup() {
        const g = { id: uid(), name: "Palette " + (groups.length + 1), colors: [] };
        setGroups([...groups, g]);
        setGroupId(g.id);
        setRenaming(g.id);
    }

    function removeGroup() {
        if (!armed) return setArmed(true);
        setArmed(false);
        deleteGroups(chosen);
    }

    async function importFile() {
        try {
            const path = await api().files.pickFile({ filters: [{ name: "Palette", extensions: PALETTE_IMPORT_EXTS }] });
            if (!path) return;
            const bytes = await api().files.readPicked(path);
            if (!bytes) return;
            const parsed = await readPaletteBytes(path.split(/[\\/]/).pop() ?? "palette", bytes);
            if (!parsed.colors.length) return api().notify(L("No colors found."), "error");
            const g = { id: uid(), name: parsed.name, colors: parsed.colors };
            setGroups([...groups, g]);
            setGroupId(g.id);
            if (parsed.more) api().notify(L("Only the first 256 colors were saved."));
        } catch (e) {
            api().notify(String(e instanceof Error ? e.message : e), "error");
        }
    }

    async function exportFile(format: string) {
        setExportAt(null);
        const f = PALETTE_FORMATS.find(x => x.id === format)!;
        const path = await api().files.saveFile({
            defaultName: (group.name.replace(/[\\/:*?"<>|]+/g, "_").trim() || "palette") + "." + f.ext,
            filters: [{ name: f.name, extensions: [f.ext] }],
            data: formatPalette(format, group)
        });
        if (path) api().notify(path);
    }

    if (!ready || !group) return null;
    const count = group.colors.length;
    const cell = Math.max(10, Math.floor((MIN_PANEL - 1 - 6 - 12 - (columns - 1) * GAP) / columns));
    const fit = (n: number) => Math.max(1, Math.floor((n - 12 + GAP) / (cell + GAP)));
    const lines = fit(bottom ? box.h : box.w);
    const along = fit(bottom ? box.w : box.h);
    const total = Math.ceil(Math.max(count + 1, lines * along) / lines) * lines;
    if (headless) return <KeyActions map={{
        "palette.new": newGroup,
        "palette.fromImage": { run: fromImage, enabled: () => !!findTexture(data, activeDoc) },
        "palette.import": importFile,
        "palette.delete": { run: removeGroup, enabled: () => groups.length - chosen.length >= 1 },
        "palette.larger": { run: () => setColumns(columns - 1), enabled: () => columns > 1 },
        "palette.smaller": { run: () => setColumns(columns + 1), enabled: () => columns < 8 }
    }} />;
    return (
        <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
            <KeyActions map={{
                "palette.export": () => setExportAt(exportAt ? null : (document.querySelector('[data-action="palette-export"]') as HTMLElement | null)?.getBoundingClientRect() ?? new DOMRect(200, 200, 0, 0)),
                "palette.rename": () => setRenaming(group.id)
            }} />
            {swatchCtx.menu}
            <div style={{ display: "flex", alignItems: "stretch", borderBottom: "1px solid var(--subBorder)", flexShrink: 0, overflowX: "auto" }} data-palette-tabs>
                {shownGroups.map((g, gi) => renaming === g.id ? (
                    <input key={g.id} className="textInput" autoFocus defaultValue={g.name} spellCheck={false} data-field="palette-name"
                        style={{ height: 24, width: 90, fontSize: 11 }}
                        onBlur={e => { const n = e.target.value.trim(); if (n) setGroups(groups.map(x => x.id === g.id ? { ...x, name: n } : x)); setRenaming(null); }}
                        onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
                ) : (
                    <div key={g.id} title={g.name} data-palette-tab={g.name} data-palette-tab-index={gi} data-picked={many && chosen.includes(g.id) || undefined}
                        onPointerDown={e => dragTab(e, gi)}
                        onClick={e => clickTab(e, g, gi)} onDoubleClick={() => setRenaming(g.id)}
                        onContextMenu={e => tabMenu(e, g)}
                        style={{
                            padding: "0 8px", display: "flex", alignItems: "center", fontSize: 11, fontWeight: 100, whiteSpace: "nowrap", cursor: "default", flexShrink: 0,
                            color: g.id === group.id || (many && chosen.includes(g.id)) ? "var(--stressText)" : "var(--darkText)",
                            boxShadow: [tabLine(gi), g.id === group.id ? "inset 0 -2px 0 var(--chosenWindowButtonBackground)" : null].filter(Boolean).join(", ") || "none",
                            backgroundColor: many && chosen.includes(g.id) ? "var(--glass-chosen)" : g.id === group.id ? "var(--glass-subsub)" : "transparent",
                            opacity: tabDrag && tabDrag.to !== null && (tabDrag.from === gi || (many && chosen.includes(g.id) && chosen.includes(shownGroups[tabDrag.from]?.id))) ? .5 : 1
                        }}>{g.name}</div>
                ))}
                <IconButton name="plus" title={L("New Palette")} data="palette-new" size={10} onClick={newGroup} />
            </div>
            <div style={{ display: "flex", alignItems: "center", borderBottom: "1px solid var(--subBorder)", flexShrink: 0, flexWrap: "wrap" }}>
                <IconButton name="image" title={L("New Palette From Image")} data="palette-from-image" size={12} disabled={!findTexture(data, activeDoc)} onClick={fromImage} />
                <IconButton name="fileImport" title={L("Import")} data="palette-import" size={12} onClick={importFile} />
                <div onClick={e => setExportAt((e.currentTarget as HTMLElement).getBoundingClientRect())}>
                    <IconButton name="fileExport" title={L("Export")} data="palette-export" size={12} on={!!exportAt} />
                </div>
                <div onMouseLeave={() => setArmed(false)}>
                    <IconButton name={armed ? "check" : "trash"} danger={armed} title={many ? L("Delete {n} Palettes", { n: chosen.length }) : L("Delete Palette")} data="palette-delete" size={12} disabled={groups.length - chosen.length < 1} onClick={removeGroup} />
                </div>
                <span style={{ marginLeft: "auto" }} />
                <IconButton name="minus" title={L("Larger Swatches")} data="palette-cols-minus" size={11} disabled={columns <= 1} onClick={() => setColumns(columns - 1)} />
                <span className="dim small" data-columns={columns} title={L("Columns At Minimum Width")} style={{ width: 14, textAlign: "center" }}>{columns}</span>
                <IconButton name="plus" title={L("Smaller Swatches")} data="palette-cols-plus" size={11} disabled={columns >= 8} onClick={() => setColumns(columns + 1)} />
            </div>
            <div ref={grid} style={{ flex: "1 1 auto", minHeight: 0, overflow: "auto", scrollbarGutter: "stable" }}>
                <div data-palette style={{
                    display: "grid", gap: GAP, padding: 6, boxSizing: "border-box",
                    ...(bottom
                        ? { gridTemplateRows: `repeat(${lines}, ${cell}px)`, gridAutoFlow: "column" as const, gridAutoColumns: `${cell}px` }
                        : { gridTemplateColumns: `repeat(${lines}, ${cell}px)`, gridAutoRows: `${cell}px` })
                }}>
                    {Array.from({ length: total }, (_, i) => {
                        if (i < count) {
                            const c = group.colors[i];
                            return (
                                <div key={i} title={c} data-swatch={c} data-swatch-index={i} data-picked={multiSel && selIdx.includes(i) || undefined}
                                    onPointerDown={e => dragSwatch(e, i)}
                                    onClick={e => clickSwatch(e, i, c)}
                                    onContextMenu={e => swatchMenu(e, i, c)}
                                    style={{
                                        boxSizing: "border-box", border: "1px solid var(--primaryBorder)", ...checkerBg(c),
                                        boxShadow: [dropLine(i), multiSel && selIdx.includes(i) ? "inset 0 0 0 2px var(--accent), inset 0 0 0 3px var(--primaryBackground)" : null, c === color ? "0 0 0 2px var(--stressText)" : null].filter(Boolean).join(", ") || "none",
                                        opacity: swatchDrag?.includes(i) ? .5 : 1
                                    }} />
                            );
                        }
                        return (
                            <div key={i} title={L("Add")} data-empty={i === count ? "plus" : "empty"} data-swatch-index={i === count ? count : undefined} onClick={add}
                                style={{ boxSizing: "border-box", border: "1px dashed var(--primaryBorder)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                {i === count && <Icon name="plus" size={9} color="var(--darkText)" />}
                            </div>
                        );
                    })}
                </div>
            </div>
            {tabCtx.menu}
            {manageAt && (
                <Popover anchor={manageAt} onClose={() => setManageAt(null)} width={220}>
                    <PaletteManager shared={shared} project={project} />
                </Popover>
            )}
            {exportAt && (
                <Popover anchor={exportAt} onClose={() => setExportAt(null)} width={160}>
                    {PALETTE_FORMATS.map(f => (
                        <div key={f.id} className="listElement" data-export-format={f.id} style={{ minHeight: 26, fontSize: 12 }} onClick={() => exportFile(f.id)}>{f.name} (.{f.ext})</div>
                    ))}
                </Popover>
            )}
        </div>
    );
}

const thumbCache = new WeakMap<object, string>();

function LayerThumb({ layer, all, w, h, mask, chosen, onClick, title }: { layer: Layer, all?: Layer[], w: number, h: number, mask?: boolean, chosen: boolean, onClick: (e: React.MouseEvent) => void, title: string }) {
    const group = !mask && layer.kind === "group" && all;
    const key = mask ? layer.mask : group ? all : layer.px;
    const url = useMemo(() => {
        if (!key) return null;
        if (group) return imageToUrl(groupThumb(all, layer.id, w, h));
        let u = thumbCache.get(key);
        if (!u) {
            const img = mask ? maskThumb(key as number[], w, h) : layerThumb(layer, w, h);
            if (img) thumbCache.set(key, u = imageToUrl(img));
        }
        return u ?? null;
    }, [key, layer.filters]);
    return (
        <div onClick={onClick} title={title} data-thumb={mask ? "mask" : url ? "layer" : "filter"} style={{
            width: 30, height: 30, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
            backgroundColor: "var(--glass-subsub)",
            border: "1px solid " + (chosen ? "var(--stressText)" : "var(--subBorder)")
        }}>
            {url ? <img src={url} draggable={false} style={{ width: 28, height: 28, imageRendering: "pixelated", objectFit: "contain", pointerEvents: "none" }} /> : <Icon name={layer.kind === "group" ? "folderClosed" : "filter"} size={12} color="var(--subText)" />}
        </div>
    );
}

function FilterEditor({ f, onChange, onRemove, onMove }: {
    f: Layer["filters"][number],
    onChange: (f: Layer["filters"][number]) => void,
    onRemove?: () => void,
    onMove?: (d: number) => void
}) {
    const def = FILTERS[f.type];
    const plain = def.params.every(p => (f.params[p.id] ?? p.default) === p.default);
    return (
        <div style={{ borderBottom: "1px solid var(--subBorder)", paddingBottom: 4 }} data-filter={f.type}>
            <div style={{ display: "flex", alignItems: "center", paddingLeft: 8 }}>
                <span style={{ fontSize: 12, flex: 1, color: f.enabled ? "var(--subText)" : "var(--darkText)" }}>{L(def.name)}</span>
                <IconButton name="undo" title={L("Reset To Default")} size={11} data="filter-reset" disabled={plain} onClick={() => onChange({ ...f, params: Object.fromEntries(def.params.map(p => [p.id, p.default])) })} />
                <IconButton name={f.enabled ? "eye" : "eyeOff"} title={f.enabled ? L("Disable") : L("Enable")} size={11} onClick={() => onChange({ ...f, enabled: !f.enabled })} />
                {onMove && <IconButton name="up" title={L("Move Up")} size={11} onClick={() => onMove(-1)} />}
                {onMove && <IconButton name="down" title={L("Move Down")} size={11} onClick={() => onMove(1)} />}
                {onRemove && <IconButton name="trash" title={L("Remove")} size={11} data="filter-remove" onClick={onRemove} />}
            </div>
            {def.params.map(p => p.kind === "range" ? (
                <Range key={p.id} label={L(cap(p.id))} min={p.min} max={p.max} value={Number(f.params[p.id] ?? p.default)} field={f.type + "." + p.id}
                    onChange={v => onChange({ ...f, params: { ...f.params, [p.id]: v } })} />
            ) : (
                <div key={p.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "2px 8px" }}>
                    <span className="dim" style={{ fontSize: 11, width: 66, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{L(cap(p.id))}</span>
                    <input type="color" title={L(cap(p.id))} value={String(f.params[p.id] ?? p.default)} onChange={e => onChange({ ...f, params: { ...f.params, [p.id]: e.target.value } })}
                        style={{ width: 28, height: 20, padding: 0, border: "1px solid var(--primaryBorder)", background: "none" }} />
                </div>
            ))}
        </div>
    );
}

function FilterList({ tex, layer, setData, adding, setAdding }: { tex: Texture, layer: Layer, setData: P["setData"], adding: boolean, setAdding: (v: boolean) => void }) {
    const set = (fn: (l: Layer) => Layer) => updateLayer(setData, tex.id, layer.id, fn);
    return (
        <div data-filter-list={layer.name}>
            {adding && layer.kind === "normal" && (
                <div style={{ borderBottom: "1px solid var(--subBorder)" }}>
                    {(Object.keys(FILTERS) as FilterType[]).map(f => (
                        <div key={f} className="listElement" data-add-filter={f} style={{ minHeight: 26, fontSize: 12 }}
                            onClick={() => { set(l => ({ ...l, filters: [...l.filters, newFilter(f)] })); setAdding(false); }}>{L(FILTERS[f].name)}</div>
                    ))}
                </div>
            )}
            {layer.filters.map((f, i) => (
                <FilterEditor key={f.id} f={f}
                    onChange={nf => set(l => ({ ...l, filters: l.filters.map(x => x.id === f.id ? nf : x) }))}
                    onRemove={layer.kind === "normal" ? () => set(l => ({ ...l, filters: l.filters.filter(x => x.id !== f.id) })) : undefined}
                    onMove={layer.kind === "normal" && layer.filters.length > 1 ? d => set(l => {
                        const a = l.filters.slice(), j = i + d;
                        if (j < 0 || j >= a.length) return l;
                        [a[i], a[j]] = [a[j], a[i]];
                        return { ...l, filters: a };
                    }) : undefined} />
            ))}
        </div>
    );
}

let layerClip: { layers: Layer[], top: string, w: number, h: number } | null = null;

function fitPixels(src: number[], w0: number, h0: number, w: number, h: number, fill: number) {
    if (w0 === w && h0 === h) return src;
    const out = new Array<number>(w * h).fill(fill);
    for (let y = 0; y < Math.min(h, h0); y++) for (let x = 0; x < Math.min(w, w0); x++) out[y * w + x] = src[y * w0 + x];
    return out;
}

function Layers(props: P & { headless?: boolean }) {
    const { data, setData, activeDoc, dock, shared, project } = props;
    const tex = findTexture(data, activeDoc);
    const [maskEdit, setMaskEdit] = shared.use<boolean>(K.maskEdit, false);
    const [color] = shared.use<string>(K.color, DEFAULT_COLOR);
    const sel = useSelection(tex?.id);
    const ctx = useContextMenu();
    const [menu, setMenu] = useState<DOMRect | null>(null);
    const [, bumpClip] = useState(0);
    const [drop, setDrop] = useState<{ id: string, at: "above" | "below" | "into" } | null>(null);
    const dragged = useRef(false);
    const [adding, setAdding] = useState(false);
    const [renaming, setRenaming] = useState<string | null>(null);
    const [tune, setTune] = useState<{ id: string, at: DOMRect } | null>(null);
    const tuneClosed = useRef<{ id: string, t: number } | null>(null);
    const [sections, setSections] = useStored<Record<string, boolean>>(shared, "img.layerSections", "layerSections", {});
    if (!tex) return null;
    const layer = activeLayer(tex);
    const index = tex.layers.indexOf(layer);
    const vertical = dock !== "bottom";
    const shown = tex.layers.filter(l => !hiddenByCollapse(tex.layers, l));
    const ordered = vertical ? [...shown].reverse() : shown;
    const toggle = (id: string) => setSections({ ...sections, [id]: !sections[id] });
    const set = (fn: (l: Layer) => Layer) => updateLayer(setData, tex.id, layer.id, fn);

    function edit(fn: (layers: Layer[]) => { layers: Layer[], active?: string }) {
        remember(project.id, tex!);
        updateTexture(setData, tex!.id, t => {
            const r = fn(t.layers);
            return { ...t, layers: r.layers, active: r.active ?? t.active };
        });
    }

    function placeNew(ls: Layer[], l: Layer) {
        const cur = ls.find(x => x.id === layer.id) ?? ls[ls.length - 1];
        const i = ls.indexOf(cur);
        const a = ls.slice();
        if (cur.kind === "group" && !cur.collapsed) a.splice(i, 0, { ...l, parent: cur.id });
        else a.splice(i + 1, 0, cur.parent ? { ...l, parent: cur.parent } : l);
        return a;
    }

    function insertAbove(l: Layer) {
        edit(ls => ({ layers: placeNew(ls, l), active: l.id }));
        setMaskEdit(false);
    }

    function select(id: string, mask: boolean) {
        updateTexture(setData, tex!.id, t => ({ ...t, active: id }));
        setMaskEdit(mask);
    }

    function siblings(ls: Layer[], l: Layer) {
        return ls.filter(x => x.parent === l.parent || (!x.parent && !l.parent));
    }

    function moveSibling(l: Layer, d: number) {
        edit(ls => {
            const sib = siblings(ls, l);
            const k = sib.findIndex(x => x.id === l.id), other = sib[k + d];
            if (!other) return { layers: ls };
            const [s0, e0] = blockRange(ls, other.id);
            return { layers: moveBlock(ls, l.id, d > 0 ? e0 + 1 : s0, l.parent) };
        });
    }

    function moveEnd(l: Layer, front: boolean) {
        edit(ls => {
            const sib = siblings(ls, l);
            const edge = front ? sib[sib.length - 1] : sib[0];
            if (!edge || edge.id === l.id) return { layers: ls };
            const [s0, e0] = blockRange(ls, edge.id);
            return { layers: moveBlock(ls, l.id, front ? e0 + 1 : s0, l.parent) };
        });
    }

    function canMove(l: Layer, d: number) {
        const sib = siblings(tex!.layers, l);
        const k = sib.findIndex(x => x.id === l.id);
        return k + d >= 0 && k + d < sib.length;
    }

    function moveBy(d: number) {
        moveSibling(layer, d);
    }

    function newPlain() {
        insertAbove(newLayer(tex!.w, tex!.h, "Layer " + (tex!.layers.filter(l => l.kind === "normal").length + 1)));
    }

    function newGroupLayer() {
        insertAbove(newGroup("Group " + (tex!.layers.filter(l => l.kind === "group").length + 1)));
    }

    function groupThis(l: Layer) {
        const g = newGroup("Group " + (tex!.layers.filter(x => x.kind === "group").length + 1));
        edit(ls => {
            const [, e0] = blockRange(ls, l.id);
            const a = ls.slice();
            a.splice(e0 + 1, 0, l.parent ? { ...g, parent: l.parent } : g);
            return { layers: a.map(x => x.id === l.id ? { ...x, parent: g.id } : x), active: g.id };
        });
    }

    function ungroup(g: Layer) {
        edit(ls => ({
            layers: ls.filter(x => x.id !== g.id).map(x => x.parent === g.id ? (g.parent ? { ...x, parent: g.parent } : (({ parent, ...r }) => r as Layer)(x)) : x),
            active: ls.find(x => x.parent === g.id)?.id ?? ls.find(x => x.id !== g.id)?.id
        }));
    }

    function duplicate(l: Layer) {
        edit(ls => {
            const [s0, e0] = blockRange(ls, l.id);
            const ids = new Map(ls.slice(s0, e0 + 1).map(x => [x.id, uid()]));
            const copies = ls.slice(s0, e0 + 1).map(x => ({
                ...x, id: ids.get(x.id)!, from: x.id, name: x.id === l.id ? x.name + " Copy" : x.name,
                parent: x.parent && ids.has(x.parent) ? ids.get(x.parent) : x.parent,
                filters: x.filters.map(f => ({ ...f, id: uid() }))
            }));
            const a = ls.slice();
            a.splice(e0 + 1, 0, ...copies);
            return { layers: a, active: ids.get(l.id) };
        });
        setMaskEdit(false);
    }

    function copyLayer(l: Layer) {
        const [s0, e0] = blockRange(tex!.layers, l.id);
        layerClip = { layers: tex!.layers.slice(s0, e0 + 1), top: l.id, w: tex!.w, h: tex!.h };
        bumpClip(v => v + 1);
    }

    function pasteLayer() {
        const clip = layerClip;
        if (!clip) return;
        const w = tex!.w, h = tex!.h;
        edit(ls => {
            const anchor = ls.find(x => x.id === layer.id) ?? ls[ls.length - 1];
            const [, e0] = anchor ? blockRange(ls, anchor.id) : [0, ls.length - 1];
            const ids = new Map(clip.layers.map(x => [x.id, uid()]));
            const copies = clip.layers.map(x => {
                const { from, ...base } = x;
                const parent = x.id === clip.top ? anchor?.parent : x.parent && ids.get(x.parent);
                const out: Layer = {
                    ...base, id: ids.get(x.id)!,
                    px: x.px && fitPixels(x.px, clip.w, clip.h, w, h, 0),
                    mask: x.mask && fitPixels(x.mask, clip.w, clip.h, w, h, 255),
                    filters: x.filters.map(f => ({ ...f, id: uid() }))
                };
                if (parent) out.parent = parent;
                else delete out.parent;
                return out;
            });
            const a = ls.slice();
            a.splice(e0 + 1, 0, ...copies);
            return { layers: a, active: ids.get(clip.top) };
        });
        setMaskEdit(false);
    }

    function remove(l: Layer) {
        edit(ls => {
            const [s0, e0] = blockRange(ls, l.id);
            const a = [...ls.slice(0, s0), ...ls.slice(e0 + 1)];
            if (!a.length) return { layers: ls };
            return { layers: a, active: a.some(x => x.id === layer.id) ? layer.id : a[Math.max(0, Math.min(a.length - 1, s0 - 1))].id };
        });
        setMaskEdit(false);
    }

    function dropOn(drag: string, id: string, at: "above" | "below" | "into") {
        const target = tex!.layers.find(x => x.id === id);
        if (!target || id === drag || isInside(tex!.layers, target, drag)) return;
        edit(ls => {
            const t = ls.find(x => x.id === id)!;
            const [s0, e0] = blockRange(ls, id);
            if (at === "into") return { layers: moveBlock(ls, drag, e0, t.id), active: drag };
            return { layers: moveBlock(ls, drag, at === "above" ? e0 + 1 : s0, t.parent), active: drag };
        });
    }

    function startDrag(e: React.PointerEvent, l: Layer) {
        if (e.button !== 0 || (e.target as HTMLElement).closest("input,[data-action]")) return;
        const x0 = e.clientX, y0 = e.clientY;
        let on = false, target: { id: string, at: "above" | "below" | "into" } | null = null;
        dragged.current = false;
        const move = (ev: PointerEvent) => {
            if (!on && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
            if (!on) {
                on = true;
                dragged.current = true;
                select(l.id, false);
            }
            const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest("[data-layer-id]") as HTMLElement | null;
            const id = el?.dataset.layerId;
            const t = id ? tex!.layers.find(x => x.id === id) : undefined;
            if (!el || !t || t.id === l.id || isInside(tex!.layers, t, l.id)) {
                target = null;
                setDrop(null);
                return;
            }
            const r = el.getBoundingClientRect();
            const f = vertical ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width;
            const high = vertical ? f < .5 : f > .5;
            const at = t.kind === "group" && f > .25 && f < .75 ? "into" : high ? "above" : "below";
            target = { id: t.id, at };
            setDrop(target);
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            setDrop(null);
            if (on && target) dropOn(l.id, target.id, target.at);
            setTimeout(() => { dragged.current = false; }, 0);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }

    function moveTo(l: Layer, front: boolean) {
        moveEnd(l, front);
    }

    function patch(l: Layer, fn: (x: Layer) => Layer) {
        edit(ls => ({ layers: ls.map(x => x.id === l.id ? fn(x) : x) }));
    }

    function layerItems(l: Layer, anchor: () => DOMRect): MenuEntry[] {
        const i = tex!.layers.findIndex(x => x.id === l.id);
        const n = tex!.layers.length;
        const size = tex!.w * tex!.h;
        const g = l.kind === "group";
        const others = tex!.layers.filter(x => x.id !== l.id);
        const solo = others.length > 0 && l.visible && others.every(x => !x.visible);
        return [
            { label: L("New Layer"), action: "layers.new", run: newPlain },
            { label: L("New Group"), action: "layers.newGroup", run: newGroupLayer },
            { label: L("Duplicate Layer"), action: "layers.duplicate", run: () => duplicate(l) },
            { label: L("Copy Layer"), action: "layers.copy", run: () => copyLayer(l) },
            { label: L("Paste Layer"), action: "layers.paste", disabled: !layerClip, run: pasteLayer },
            { label: L("Delete Layer"), action: "layers.delete", danger: true, disabled: blockRange(tex!.layers, l.id)[1] - blockRange(tex!.layers, l.id)[0] + 1 >= n, run: () => remove(l) },
            { separator: true },
            { label: L("Group Layer"), action: "layers.group", run: () => groupThis(l) },
            ...(g ? [{ label: L("Ungroup"), action: "layers.ungroup", run: () => ungroup(l) }, { label: l.collapsed ? L("Expand") : L("Collapse"), action: "layers.collapse", run: () => patch(l, x => ({ ...x, collapsed: !x.collapsed })) }] : []),
            { separator: true },
            { label: L("Rename"), action: "layers.rename", run: () => setRenaming(l.id) },
            { label: l.visible ? L("Hide") : L("Show"), action: "layers.visible", run: () => patch(l, x => ({ ...x, visible: !x.visible })) },
            { label: solo ? L("Show All") : L("Show Only This"), action: "layers.solo", run: () => edit(ls => ({ layers: ls.map(x => ({ ...x, visible: solo ? true : x.id === l.id })) })) },
            { separator: true },
            { label: L("Bring To Front"), action: "layers.front", disabled: !canMove(l, 1), run: () => moveTo(l, true) },
            { label: L("Move Up"), action: "layers.up", disabled: !canMove(l, 1), run: () => moveSibling(l, 1) },
            { label: L("Move Down"), action: "layers.down", disabled: !canMove(l, -1), run: () => moveSibling(l, -1) },
            { label: L("Send To Back"), action: "layers.back", disabled: !canMove(l, -1), run: () => moveTo(l, false) },
            { separator: true },
            { label: L("Merge Down"), action: "layers.mergeDown", disabled: !canMergeDown(tex!.layers, i), run: () => edit(ls => mergeDown(ls, i, tex!.w, tex!.h)) },
            { label: L("Merge Visible"), action: "layers.mergeVisible", disabled: tex!.layers.filter(x => x.visible).length < 2, run: () => edit(ls => mergeVisible(ls, tex!.w, tex!.h) ?? { layers: ls }) },
            { label: L("Flatten Image"), action: "layers.flatten", disabled: n < 2, run: () => edit(ls => flatten(ls, tex!.w, tex!.h)) },
            { separator: true },
            { label: L("Clipping Mask"), action: "layers.clip", checked: l.clip, disabled: i === 0, run: () => patch(l, x => ({ ...x, clip: !x.clip })) },
            ...(l.mask ? [
                { label: L("Edit Mask"), action: "layers.maskEdit", checked: maskEdit, run: () => { select(l.id, !maskEdit); } },
                { label: L("Invert Mask"), action: "layers.maskInvert", run: () => patch(l, x => ({ ...x, mask: x.mask!.map(v => 255 - v) })) },
                { label: L("Apply Mask"), action: "layers.maskApply", disabled: l.kind !== "normal", run: () => { patch(l, applyMask); setMaskEdit(false); } },
                { label: L("Delete Mask"), action: "layers.maskDelete", run: () => { patch(l, x => ({ ...x, mask: null })); setMaskEdit(false); } }
            ] : [
                { label: L("Add Mask"), action: "layers.maskAdd", run: () => { patch(l, x => ({ ...x, mask: new Array(size).fill(255) })); select(l.id, true); } },
                { label: L("Mask From Selection"), action: "layers.maskFromSelection", disabled: !sel, run: () => { patch(l, x => ({ ...x, mask: Array.from(sel!, v => v ? 255 : 0) })); select(l.id, true); } }
            ]),
            { separator: true },
            { label: L("Select Pixels"), action: "layers.selectPixels", disabled: g, run: () => selectionStore.set(tex!.id, alphaSelection(l, size)) },
            { label: sel ? L("Fill Selection") : L("Fill Layer"), action: "layers.fill", disabled: l.kind !== "normal", run: () => patch(l, x => fillLayer(x, hexToValue(color), sel)) },
            { label: sel ? L("Clear Selection") : L("Clear Layer"), action: "layers.clear", disabled: l.kind !== "normal", run: () => patch(l, x => fillLayer(x, 0, sel)) },
            { label: L("Flip Horizontal"), action: "layers.flipH", disabled: g, run: () => patch(l, x => flipLayer(x, tex!.w, tex!.h, false)) },
            { label: L("Flip Vertical"), action: "layers.flipV", disabled: g, run: () => patch(l, x => flipLayer(x, tex!.w, tex!.h, true)) },
            { separator: true },
            { label: L("Add Filter Layer"), action: "layers.filterLayer", run: () => setMenu(anchor()) }
        ];
    }

    function layerMenu(e: React.MouseEvent, l: Layer) {
        select(l.id, false);
        ctx.open(e, layerItems(l, () => new DOMRect(e.clientX, e.clientY, 0, 0)));
    }

    function listMenu(e: React.MouseEvent) {
        ctx.open(e, [
            { label: L("New Layer"), action: "layers.new", run: newPlain },
            { label: L("New Group"), action: "layers.newGroup", run: newGroupLayer },
            { label: L("Add Filter Layer"), action: "layers.filterLayer", run: () => setMenu(new DOMRect(e.clientX, e.clientY, 0, 0)) },
            { label: L("Paste Layer"), action: "layers.paste", disabled: !layerClip, run: pasteLayer },
            { separator: true },
            { label: L("Merge Visible"), action: "layers.mergeVisible", disabled: tex!.layers.filter(x => x.visible).length < 2, run: () => edit(ls => mergeVisible(ls, tex!.w, tex!.h) ?? { layers: ls }) },
            { label: L("Flatten Image"), action: "layers.flatten", disabled: tex!.layers.length < 2, run: () => edit(ls => flatten(ls, tex!.w, tex!.h)) },
            { label: L("Show All"), action: "layers.showAll", run: () => edit(ls => ({ layers: ls.map(x => ({ ...x, visible: true })) })) }
        ]);
    }

    function selectStep(d: number) {
        const list = shown.map(l => l.id);
        const i = list.indexOf(layer.id);
        const next = list[i + d];
        if (next) select(next, false);
    }

    const addAnchor = () => (document.querySelector('[data-action="layer-add"]') as HTMLElement | null)?.getBoundingClientRect() ?? new DOMRect(200, 200, 0, 0);
    const layerKeys: ActionMap = {
        ...menuActions(layerItems(layer, addAnchor)),
        "layers.showAll": () => edit(ls => ({ layers: ls.map(x => ({ ...x, visible: true })) })),
        "layers.selectAbove": { run: () => selectStep(1), enabled: () => shown.indexOf(layer) < shown.length - 1 },
        "layers.selectBelow": { run: () => selectStep(-1), enabled: () => shown.indexOf(layer) > 0 },
        "layers.blendNext": { run: () => set(l => ({ ...l, blend: cycle(BLENDS, l.blend, 1) })), enabled: () => layer.kind !== "filter" },
        "layers.blendPrev": { run: () => set(l => ({ ...l, blend: cycle(BLENDS, l.blend, -1) })), enabled: () => layer.kind !== "filter" },
        "layers.opacityUp": () => set(l => ({ ...l, opacity: Math.min(100, l.opacity + 10) })),
        "layers.opacityDown": () => set(l => ({ ...l, opacity: Math.max(0, l.opacity - 10) })),
        "layers.maskEdit": { run: () => setMaskEdit(!maskEdit), enabled: () => !!layer.mask },
        "layers.filterAdd": { run: () => setAdding(a => !a), enabled: () => layer.kind === "normal" },
        "layers.sideTab": { run: () => setSections({ ...sections, filtersTab: !sections.filtersTab }), enabled: () => !vertical },
        "layers.sectionList": () => toggle("list"),
        "layers.sectionProps": { run: () => toggle("props"), enabled: () => vertical },
        "layers.sectionFilters": { run: () => toggle("filters"), enabled: () => vertical }
    };
    const uiOnly = ["layers.rename", "layers.filterLayer", "layers.filterAdd", "layers.sideTab", "layers.sectionList", "layers.sectionProps", "layers.sectionFilters"];
    const pick = (ui: boolean) => Object.fromEntries(Object.entries(layerKeys).filter(([k]) => uiOnly.includes(k) === ui));
    if (props.headless) return <KeyActions map={pick(false)} />;

    const listActions = (
        <>
            <div onClick={e => setMenu(menu ? null : (e.currentTarget as HTMLElement).getBoundingClientRect())}>
                {small("addLayer", L("New Layer"), () => { }, { on: !!menu, data: "layer-add" })}
            </div>
            {small("clone", L("Duplicate Layer"), () => duplicate(layer), { data: "layer-dup" })}
            {small(vertical ? "up" : "right", L("Move Up"), () => moveBy(1), { disabled: !canMove(layer, 1), data: "layer-up" })}
            {small(vertical ? "down" : "left", L("Move Down"), () => moveBy(-1), { disabled: !canMove(layer, -1), data: "layer-down" })}
            {small("trash", L("Delete Layer"), () => remove(layer), { disabled: blockRange(tex.layers, layer.id)[1] - blockRange(tex.layers, layer.id)[0] + 1 >= tex.layers.length, data: "layer-delete" })}
        </>
    );

    const list = (
        <div onContextMenu={listMenu} data-layer-list style={{ display: "flex", flexDirection: vertical ? "column" : "row", height: vertical ? undefined : "100%", minHeight: vertical ? "100%" : undefined, overflowX: vertical ? "hidden" : "auto" }}>
            {ordered.map(l => {
                const on = l.id === layer.id;
                const depth = depthOf(tex.layers, l);
                const mark = drop?.id === l.id ? drop.at : null;
                const line = mark === "into" ? "inset 0 0 0 1px var(--stressText)"
                    : mark === "above" ? (vertical ? "inset 0 2px 0 var(--stressText)" : "inset -2px 0 0 var(--stressText)")
                        : mark === "below" ? (vertical ? "inset 0 -2px 0 var(--stressText)" : "inset 2px 0 0 var(--stressText)") : null;
                const chosen = on ? (vertical ? "inset 2px 0 0 var(--chosenWindowButtonBackground)" : "inset 0 -2px 0 var(--chosenWindowButtonBackground)") : null;
                return (
                    <div key={l.id} data-layer={l.name} data-layer-id={l.id}
                        onPointerDown={e => startDrag(e, l)}
                        onDragStart={e => e.preventDefault()}
                        onClick={() => { if (!dragged.current) select(l.id, false); }}
                        onContextMenu={e => layerMenu(e, l)}
                        style={{
                            display: "flex", alignItems: "center", gap: 6, flexShrink: 0,
                            padding: vertical ? "4px 6px" : "6px",
                            flexDirection: vertical ? "row" : "column",
                            width: vertical ? undefined : 92,
                            borderBottom: vertical ? "1px solid var(--subBorder)" : "none",
                            borderRight: vertical ? "none" : "1px solid var(--subBorder)",
                            backgroundColor: on ? "var(--glass-subsub)" : "transparent",
                            boxShadow: [line, chosen].filter(Boolean).join(", ") || "none",
                            transition: "background-color .2s",
                            opacity: l.visible ? 1 : .5,
                            paddingLeft: vertical ? 6 + depth * 14 + (l.clip ? 12 : 0) : undefined,
                            borderTop: !vertical && depth ? Math.min(depth, 4) * 2 + "px solid var(--decorationBackground)" : undefined,
                            cursor: "default"
                        }}>
                        <div style={vertical ? { display: "flex", alignItems: "center", gap: 4 } : { display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 4, width: "100%" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 4, justifyContent: "flex-end" }}>
                            {l.kind === "group" && (
                                <div data-action="layer-collapse" title={l.collapsed ? L("Expand") : L("Collapse")} onClick={e => { e.stopPropagation(); updateLayer(setData, tex.id, l.id, x => ({ ...x, collapsed: !x.collapsed })); }}>
                                    <Icon name={l.collapsed ? (vertical ? "chevronRight" : "chevronLeft") : "chevronDown"} size={9} color="var(--darkText)" />
                                </div>
                            )}
                            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                                <div data-action="layer-visible" title={l.visible ? L("Hide") : L("Show")} onClick={e => { e.stopPropagation(); edit(ls => ({ layers: ls.map(x => x.id === l.id ? { ...x, visible: !x.visible } : x) })); }}>
                                    <Icon name={l.visible ? "eye" : "eyeOff"} size={12} color="var(--darkText)" />
                                </div>
                                <div data-action="layer-tune" title={L("Layer Settings")} style={{ display: "flex", padding: "0 2px" }}
                                    onClick={e => {
                                        e.stopPropagation();
                                        const c = tuneClosed.current;
                                        if (c && c.id === l.id && performance.now() - c.t < 300) return;
                                        setTune({ id: l.id, at: (e.currentTarget as HTMLElement).getBoundingClientRect() });
                                    }}>
                                    <Icon name="chevronDown" size={8} color={tune?.id === l.id ? "var(--stressText)" : "var(--darkText)"} />
                                </div>
                            </div>
                            {l.clip && <span title={L("Clipped")}><Icon name="clip" size={10} color="var(--subText)" /></span>}
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                            <LayerThumb layer={l} all={tex.layers} w={tex.w} h={tex.h} title={l.kind === "filter" ? L("Filter Layer") : l.kind === "group" ? L("Group") : L("Layer")}
                                chosen={on && !(maskEdit || l.kind === "filter")}
                                onClick={e => { e.stopPropagation(); select(l.id, false); }} />
                            {l.mask && <LayerThumb layer={l} w={tex.w} h={tex.h} mask title={L("Mask")} chosen={on && (maskEdit || l.kind === "filter")} onClick={e => { e.stopPropagation(); select(l.id, true); }} />}
                            </div>
                            <div style={{ display: "flex", alignItems: "center" }}>
                            {l.kind === "normal" && l.filters.length > 0 && <span title={L("Filters")}><Icon name="filter" size={10} color="var(--subText)" /></span>}
                            </div>
                        </div>
                        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", alignItems: vertical ? "flex-start" : "center", width: vertical ? undefined : "100%" }}>
                            {renaming === l.id ? (
                                <input className="textInput" autoFocus defaultValue={l.name} spellCheck={false} data-field="layer-name"
                                    style={{ height: 20, width: vertical ? 120 : 80, fontSize: 12 }}
                                    onClick={e => e.stopPropagation()}
                                    onBlur={e => { const v = e.target.value.trim(); if (v && v !== l.name) updateLayer(setData, tex.id, l.id, x => ({ ...x, name: v })); setRenaming(null); }}
                                    onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(null); }} />
                            ) : (
                                <span title={L("Double-Click To Rename")} onDoubleClick={e => { e.stopPropagation(); setRenaming(l.id); }}
                                    style={{ fontSize: 12, fontWeight: 100, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%", color: on ? "var(--stressText)" : undefined }}>{l.name}</span>
                            )}
                            <span className="dim" style={{ fontSize: 10 }}>{l.blend === "normal" ? "" : L(BLEND_NAMES[l.blend]) + " "}{l.opacity}%</span>
                        </div>
                    </div>
                );
            })}
        </div>
    );

    const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 6, padding: "2px 8px" };
    const label: React.CSSProperties = { fontSize: 11, width: 66, flexShrink: 0, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
    const properties = (
        <div data-properties={layer.name} style={{ padding: "4px 0" }}>
            {layer.kind !== "filter" && (
                <div style={row}>
                    <span className="dim" style={label}>{L("Blend")}</span>
                    <select value={layer.blend} data-field="blend" title={L("Blend")} onChange={e => set(l => ({ ...l, blend: e.target.value as BlendMode }))}
                        style={{ flex: 1, minWidth: 0, height: 22, backgroundColor: "var(--subSubBackground)", border: "1px solid var(--primaryBorder)", font: "inherit", fontSize: 12, outline: "none" }}>
                        {BLENDS.map(b => <option key={b} value={b}>{L(BLEND_NAMES[b])}</option>)}
                    </select>
                </div>
            )}
            <Range label={L("Opacity")} min={0} max={100} value={layer.opacity} field="opacity" unit="%" onChange={v => set(l => ({ ...l, opacity: v }))} />
            <div style={row}>
                <span className="dim" style={label}>{L("Clipping")}</span>
                {small("clip", L("Clipping"), () => edit(ls => ({ layers: ls.map(l => l.id === layer.id ? { ...l, clip: !l.clip } : l) })), { on: layer.clip, disabled: index === 0, data: "layer-clip" })}
            </div>
            <div style={row}>
                <span className="dim" style={label}>{L("Mask")}</span>
                {layer.mask ? (
                    <>
                        {small("pen", L("Edit Mask"), () => setMaskEdit(!maskEdit), { on: maskEdit || layer.kind === "filter", data: "mask-edit" })}
                        {small("invert", L("Invert Mask"), () => set(l => ({ ...l, mask: l.mask!.map(v => 255 - v) })), { data: "mask-invert" })}
                        {small("trash", L("Delete Mask"), () => { edit(ls => ({ layers: ls.map(l => l.id === layer.id ? { ...l, mask: null } : l) })); setMaskEdit(false); }, { data: "mask-remove" })}
                    </>
                ) : small("plus", L("Add Mask"), () => { edit(ls => ({ layers: ls.map(l => l.id === layer.id ? { ...l, mask: new Array(tex.w * tex.h).fill(255) } : l) })); setMaskEdit(true); }, { data: "mask-add" })}
            </div>
        </div>
    );

    const filterActions = layer.kind === "normal" ? small("plus", L("Add Filter"), () => setAdding(a => !a), { on: adding, data: "filter-add" }) : null;

    return (
        <div style={{ display: "flex", flexDirection: vertical ? "column" : "row", height: "100%" }} data-layers={vertical ? "vertical" : "horizontal"}>
            <KeyActions map={pick(true)} />
            <Section data="list" title={L("Layers")} icon="layers" actions={listActions} collapsed={!!sections.list} toggle={() => toggle("list")} vertical={vertical} grow>
                {list}
            </Section>
            {vertical ? (
                <>
                    <Section data="props" title={layer.name} icon="sliders" collapsed={!!sections.props} toggle={() => toggle("props")} vertical>
                        {properties}
                    </Section>
                    <Section data="filters" title={layer.kind === "filter" ? L("Filter Layer") : L("Filters")} icon="filter" actions={filterActions}
                        collapsed={!!sections.filters} toggle={() => toggle("filters")} vertical>
                        <FilterList tex={tex} layer={layer} setData={setData} adding={adding} setAdding={setAdding} />
                    </Section>
                </>
            ) : (
                <div style={{ display: "flex", flexDirection: "column", width: 240, flexShrink: 0, minHeight: 0 }} data-layer-side>
                    <div style={{ display: "flex", alignItems: "stretch", height: 26, flexShrink: 0, backgroundColor: "var(--glass-subsub)", borderBottom: "1px solid var(--subBorder)" }}>
                        {([["props", "sliders", layer.name], ["filters", "filter", layer.kind === "filter" ? L("Filter Layer") : L("Filters")]] as [string, IconName, string][]).map(([id, icon, title]) => {
                            const on = (id === "filters") === !!sections.filtersTab;
                            return (
                                <div key={id} data-section-tab={id} title={title} onClick={() => setSections({ ...sections, filtersTab: id === "filters" })}
                                    style={{
                                        display: "flex", alignItems: "center", gap: 5, padding: "0 8px", cursor: "pointer", minWidth: 0, flex: id === "props" ? "0 1 auto" : "0 0 auto",
                                        boxShadow: on ? "inset 0 -2px 0 var(--chosenWindowButtonBackground)" : "none"
                                    }}>
                                    <Icon name={icon} size={11} color={on ? "var(--stressText)" : "var(--darkText)"} />
                                    <span style={{ fontSize: 11, color: on ? "var(--stressText)" : "var(--subText)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{title}</span>
                                    {id === "filters" && layer.filters.length > 0 && <span className="dim" style={{ fontSize: 10 }}>{layer.filters.length}</span>}
                                </div>
                            );
                        })}
                        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", paddingRight: 2 }}>{sections.filtersTab && filterActions}</div>
                    </div>
                    <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
                        {sections.filtersTab ? <FilterList tex={tex} layer={layer} setData={setData} adding={adding} setAdding={setAdding} /> : properties}
                    </div>
                </div>
            )}
            {ctx.menu}
            {tune && (() => {
                const t = tex.layers.find(x => x.id === tune.id);
                if (!t) return null;
                const tSet = (fn: (l: Layer) => Layer) => updateLayer(setData, tex.id, t.id, fn);
                const close = () => { tuneClosed.current = { id: t.id, t: performance.now() }; setTune(null); };
                return (
                    <Popover anchor={tune.at} onClose={close} width={230}>
                        <div data-layer-tune={t.name} style={{ padding: "4px 0" }}>
                            <div className="dim" style={{ fontSize: 11, padding: "2px 8px 4px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.name}</div>
                            <Range label={L("Opacity")} min={0} max={100} value={t.opacity} field="tune-opacity" unit="%" onChange={v => tSet(l => ({ ...l, opacity: v }))} />
                            {t.kind !== "filter" && (
                                <div style={row}>
                                    <span className="dim" style={label}>{L("Blend")}</span>
                                    <select value={t.blend} data-field="tune-blend" title={L("Blend")} onChange={e => tSet(l => ({ ...l, blend: e.target.value as BlendMode }))}
                                        style={{ flex: 1, minWidth: 0, height: 22, backgroundColor: "var(--subSubBackground)", border: "1px solid var(--primaryBorder)", font: "inherit", fontSize: 12, outline: "none" }}>
                                        {BLENDS.map(b => <option key={b} value={b}>{L(BLEND_NAMES[b])}</option>)}
                                    </select>
                                </div>
                            )}
                            <div style={row}>
                                <span className="dim" style={label}>{L("Clipping")}</span>
                                {small("clip", L("Clipping"), () => edit(ls => ({ layers: ls.map(l => l.id === t.id ? { ...l, clip: !l.clip } : l) })), { on: t.clip, disabled: tex.layers.indexOf(t) === 0, data: "tune-clip" })}
                            </div>
                        </div>
                    </Popover>
                );
            })()}
            {menu && (
                <Popover anchor={menu} onClose={() => setMenu(null)} width={180}>
                    <div className="listElement" data-new-layer="layer" style={{ minHeight: 28, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}
                        onClick={() => { newPlain(); setMenu(null); }}><Icon name="addLayer" size={11} color="var(--darkText)" />{L("Layer")}<KeyHint id="layers.new" /></div>
                    <div className="listElement" data-new-layer="group" style={{ minHeight: 28, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }}
                        onClick={() => { newGroupLayer(); setMenu(null); }}><Icon name="folderClosed" size={11} color="var(--darkText)" />{L("Group")}<KeyHint id="layers.newGroup" /></div>
                    <div className="dim" style={{ fontSize: 11, padding: "6px 10px 2px", borderTop: "1px solid var(--subBorder)", display: "flex", alignItems: "center", gap: 6 }}>
                        <Icon name="filter" size={10} color="var(--darkText)" />{L("Filter Layer")}
                    </div>
                    {(Object.keys(FILTERS) as FilterType[]).map(f => (
                        <div key={f} className="listElement" data-filter-layer={f} style={{ minHeight: 28, fontSize: 13 }}
                            onClick={() => { insertAbove(newFilterLayer(f)); setMenu(null); }}>{L(FILTERS[f].name)}</div>
                    ))}
                </Popover>
            )}
        </div>
    );
}

function Frames(props: P & { headless?: boolean }) {
    const { data, setData, activeDoc, project, shared, dock } = props;
    const tex = findTexture(data, activeDoc);
    const [onion, setOnion] = shared.use<boolean>(K.onion, false);
    const [play, setPlay] = shared.use<boolean>(K.play, false);
    const [tick, setTick] = useState(0);
    const vertical = dock !== "bottom";
    const ctx = useContextMenu();

    useEffect(() => {
        if (!play || !tex || props.headless) return;
        const f = tex.frames[tick % tex.frames.length];
        const ms = Math.max(1, f?.time ?? tex.anim.frametime) * 50;
        const t = setTimeout(() => setTick(x => (x + 1) % tex.frames.length), ms);
        return () => clearTimeout(t);
    }, [play, tick, tex?.frames, tex?.anim.frametime]);

    if (!tex) return null;
    const n = tex.frames.length;
    const current = tex.frames[tex.frame];

    function edit(fn: (t: Texture) => Texture) {
        remember(project.id, tex!);
        updateTexture(setData, tex!.id, fn);
    }

    function insert(blank: boolean) {
        edit(t => {
            const s = selectFrame(t, t.frame);
            const src = s.frames[s.frame];
            const layers = blank ? src.layers.map(l => ({ ...l, px: l.px ? new Array(t.w * t.h).fill(0) : null, mask: null })) : src.layers;
            const frames = s.frames.slice();
            frames.splice(s.frame + 1, 0, { id: uid(), layers, active: s.active });
            return selectFrame({ ...s, frames }, s.frame + 1);
        });
    }

    function remove() {
        edit(t => {
            const s = selectFrame(t, t.frame);
            const frames = s.frames.filter((_, i) => i !== s.frame);
            const next = { ...s, frames, frame: Math.min(s.frame, frames.length - 1) };
            const f = frames[next.frame];
            return { ...next, layers: f.layers, active: f.active };
        });
    }

    function moveBy(d: number) {
        const j = tex!.frame + d;
        if (j < 0 || j >= n) return;
        edit(t => {
            const s = selectFrame(t, t.frame);
            const frames = s.frames.slice();
            [frames[s.frame], frames[j]] = [frames[j], frames[s.frame]];
            return { ...s, frames, frame: j };
        });
    }

    function moveFrame(from: number, to: number) {
        edit(t => {
            const s = selectFrame(t, t.frame);
            const frames = s.frames.slice();
            const [f] = frames.splice(from, 1);
            frames.splice(to, 0, f);
            const f2 = frames[to];
            return { ...s, frames, frame: to, layers: f2.layers, active: f2.active };
        });
    }

    function frameMenu(e: React.MouseEvent, i: number) {
        updateTexture(setData, tex!.id, t => selectFrame(t, i));
        ctx.open(e, [
            { label: L("New Frame"), action: "frames.new", run: () => insert(true) },
            { label: L("Duplicate Frame"), action: "frames.duplicate", run: () => insert(false) },
            { label: L("Delete Frame"), action: "frames.delete", danger: true, disabled: n <= 1, run: remove },
            { separator: true },
            { label: L("Move To Start"), action: "frames.start", disabled: i <= 0, run: () => moveFrame(i, 0) },
            { label: L("Move Left"), action: "frames.left", disabled: i <= 0, run: () => moveFrame(i, i - 1) },
            { label: L("Move Right"), action: "frames.right", disabled: i >= n - 1, run: () => moveFrame(i, i + 1) },
            { label: L("Move To End"), action: "frames.end", disabled: i >= n - 1, run: () => moveFrame(i, n - 1) },
            { label: L("Reverse Frames"), action: "frames.reverse", disabled: n <= 1, run: () => edit(t => { const s = selectFrame(t, t.frame); const frames = s.frames.slice().reverse(); const j = n - 1 - s.frame; return { ...s, frames, frame: j, layers: frames[j].layers, active: frames[j].active }; }) },
            { separator: true },
            { label: L("Reset Frame Time"), action: "frames.resetTime", disabled: !tex!.frames[i].time, run: () => updateTexture(setData, tex!.id, t => ({ ...t, frames: t.frames.map((f, k) => k === i ? { ...f, time: undefined } : f) })) },
            { label: play ? L("Stop") : L("Play"), action: "frames.play", disabled: n <= 1, run: () => { setTick(i); setPlay(!play); } },
            { label: L("Onion Skin"), action: "frames.onion", checked: onion, disabled: n <= 1, run: () => setOnion(!onion) },
            { label: L("Interpolate"), action: "frames.interpolate", checked: tex!.anim.interpolate, run: () => edit(t => ({ ...t, anim: { ...t.anim, interpolate: !t.anim.interpolate } })) }
        ]);
    }

    const shown = play ? tick % n : tex.frame;
    const f0 = tex.frame;
    const goto = (i: number) => updateTexture(setData, tex!.id, t => selectFrame(t, (i + n) % n));
    const frameKeys: ActionMap = {
        "frames.new": () => insert(true),
        "frames.duplicate": () => insert(false),
        "frames.delete": { run: remove, enabled: () => n > 1 },
        "frames.left": { run: () => moveBy(-1), enabled: () => f0 > 0 },
        "frames.right": { run: () => moveBy(1), enabled: () => f0 < n - 1 },
        "frames.start": { run: () => moveFrame(f0, 0), enabled: () => f0 > 0 },
        "frames.end": { run: () => moveFrame(f0, n - 1), enabled: () => f0 < n - 1 },
        "frames.reverse": { run: () => edit(t => { const s = selectFrame(t, t.frame); const frames = s.frames.slice().reverse(); const j = n - 1 - s.frame; return { ...s, frames, frame: j, layers: frames[j].layers, active: frames[j].active }; }), enabled: () => n > 1 },
        "frames.resetTime": { run: () => updateTexture(setData, tex!.id, t => ({ ...t, frames: t.frames.map((f, k) => k === f0 ? { ...f, time: undefined } : f) })), enabled: () => !!tex!.frames[f0].time },
        "frames.prev": { run: () => goto(f0 - 1), enabled: () => n > 1 && !play },
        "frames.next": { run: () => goto(f0 + 1), enabled: () => n > 1 && !play },
        "frames.play": { run: () => { setTick(f0); setPlay(!play); }, enabled: () => n > 1 },
        "frames.onion": { run: () => setOnion(!onion), enabled: () => n > 1 },
        "frames.interpolate": () => edit(t => ({ ...t, anim: { ...t.anim, interpolate: !t.anim.interpolate } }))
    };
    if (props.headless) return <KeyActions map={frameKeys} />;
    const bar: React.CSSProperties = { display: "flex", flexWrap: "wrap", alignItems: "center", flexShrink: 0, flexDirection: vertical ? "row" : "column", borderBottom: vertical ? "1px solid var(--subBorder)" : "none", borderRight: vertical ? "none" : "1px solid var(--subBorder)" };
    const num: React.CSSProperties = { width: 42, height: 22, fontSize: 11, textAlign: "center" };

    return (
        <div style={{ display: "flex", flexDirection: vertical ? "column" : "row", height: "100%" }} data-frames={n}>
            <div style={bar}>
                <IconButton name="plus" title={L("New Frame")} data="frame-add" onClick={() => insert(true)} />
                <IconButton name="clone" title={L("Duplicate Frame")} data="frame-dup" onClick={() => insert(false)} />
                <IconButton name="left" title={L("Move Left")} data="frame-left" disabled={tex.frame <= 0} onClick={() => moveBy(-1)} />
                <IconButton name="right" title={L("Move Right")} data="frame-right" disabled={tex.frame >= n - 1} onClick={() => moveBy(1)} />
                <IconButton name="trash" title={L("Delete Frame")} data="frame-delete" disabled={n <= 1} onClick={remove} />
                <IconButton name={play ? "stop" : "play"} title={play ? L("Stop") : L("Play")} data="frame-play" on={play} disabled={n <= 1} onClick={() => { setTick(tex.frame); setPlay(!play); }} />
                <IconButton name="ghost" title={L("Onion Skin")} data="frame-onion" on={onion} disabled={n <= 1} onClick={() => setOnion(!onion)} />
                <IconButton name="wave" title={L("Interpolate")} data="frame-interpolate" on={tex.anim.interpolate} onClick={() => edit(t => ({ ...t, anim: { ...t.anim, interpolate: !t.anim.interpolate } }))} />
                <div title={L("Frame Time (Ticks)")} style={{ display: "flex", alignItems: "center", gap: 3, padding: "0 4px" }}>
                    <Icon name="film" size={10} color="var(--darkText)" />
                    <input className="textInput" type="number" min={1} max={200} value={tex.anim.frametime} data-field="frametime" style={num}
                        onChange={e => { const v = Math.max(1, Math.min(200, Number(e.target.value) || 1)); updateTexture(setData, tex.id, t => ({ ...t, anim: { ...t.anim, frametime: v } })); }} />
                </div>
                <div title={L("This Frame (Ticks)")} style={{ display: "flex", alignItems: "center", gap: 3, padding: "0 4px" }}>
                    <span className="dim" style={{ fontSize: 10 }}>#{tex.frame + 1}</span>
                    <input className="textInput" type="number" min={0} max={200} value={current.time ?? ""} placeholder={String(tex.anim.frametime)} data-field="frame-time" style={num}
                        onChange={e => { const v = Number(e.target.value); updateTexture(setData, tex.id, t => ({ ...t, frames: t.frames.map((f, i) => i === t.frame ? { ...f, time: v > 0 ? Math.min(200, v) : undefined } : f) })); }} />
                </div>
            </div>
            <div style={{ display: "flex", flexDirection: vertical ? "column" : "row", overflow: "auto", flex: 1, minWidth: 0, minHeight: 0, gap: 4, padding: 6 }}>
                {tex.frames.map((f, i) => {
                    const layers = i === tex.frame ? tex.layers : f.layers;
                    return (
                        <div key={f.id} data-frame={i} title={L("Frame {n} · {ticks} Ticks", { n: i + 1, ticks: f.time ?? tex.anim.frametime })}
                            onClick={() => updateTexture(setData, tex.id, t => selectFrame(t, i))}
                            onContextMenu={e => frameMenu(e, i)}
                            style={{
                                flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 2, padding: 3,
                                backgroundColor: i === tex.frame ? "var(--glass-subsub)" : "transparent",
                                outline: i === shown && play ? "1px solid var(--accent)" : "none",
                                boxShadow: i === tex.frame ? "inset 0 -2px 0 var(--chosenWindowButtonBackground)" : "none"
                            }}>
                            <img src={layersUrl(layers, tex.w, tex.h)} style={{ width: 32, height: 32, imageRendering: "pixelated", objectFit: "contain", ...checkerBg("transparent") }} />
                            <span style={{ fontSize: 10, color: i === tex.frame ? "var(--stressText)" : "var(--darkText)" }}>{i + 1}{f.time ? " · " + f.time : ""}</span>
                        </div>
                    );
                })}
            </div>
            {ctx.menu}
            {n > 1 && (
                <div title={L("Preview")} style={{ flexShrink: 0, padding: 6, display: "flex", alignItems: "center", borderLeft: vertical ? "none" : "1px solid var(--subBorder)", borderTop: vertical ? "1px solid var(--subBorder)" : "none" }}>
                    <img data-preview src={layersUrl(shown === tex.frame ? tex.layers : tex.frames[shown].layers, tex.w, tex.h)} style={{ width: 48, height: 48, imageRendering: "pixelated", objectFit: "contain", ...checkerBg("transparent") }} />
                </div>
            )}
        </div>
    );
}

function RadialSettings({ shared }: WorkspaceContext<PackData>) {
    const [pages, setPages] = useRadialPages(shared);
    const { brushes, settings } = useBrushes(shared);
    const [chosen, setChosen] = useState<string | null>(null);
    const page = pages.find(p => p.id === chosen) ?? pages[0];

    function patch(id: string, fn: (p: RadialPageDef) => RadialPageDef) {
        setPages(pages.map(p => p.id === id ? fn(p) : p));
    }

    const candidates = [
        ...toolKeys().map(k => ({ id: "tool:" + k, name: L(toolName(k)), icon: toolIcon(k) })),
        ...brushes.map(b => ({ id: "brush:" + b.key, name: brushTitle(b, settingFor(b, settings, b.key)), icon: brushPreview(b) }))
    ];

    return (
        <div data-radial-settings>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2, padding: "6px 10px", borderBottom: "1px solid var(--subBorder)" }}>
                <div className="choice">
                    {pages.map(p => (
                        <div key={p.id} className={"choiceItem" + (p.id === page?.id ? " chosen" : "")} data-preset={p.name} title={p.name} onClick={() => setChosen(p.id)}>{p.name}</div>
                    ))}
                </div>
                <IconButton name="plus" title={L("New Page")} data="preset-add" onClick={() => {
                    const p = { id: uid(), name: "Page " + (pages.length + 1), items: [] };
                    setPages([...pages, p]);
                    setChosen(p.id);
                }} />
            </div>
            {page && (
                <>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 10px" }}>
                        <input className="textInput" value={page.name} spellCheck={false} title={L("Name")} data-field="preset-name" style={{ height: 26, width: 200 }}
                            onChange={e => patch(page.id, p => ({ ...p, name: e.target.value }))} />
                        <IconButton name="left" title={L("Move Left")} disabled={pages.indexOf(page) <= 0} onClick={() => {
                            const i = pages.indexOf(page), a = pages.slice();
                            [a[i - 1], a[i]] = [a[i], a[i - 1]];
                            setPages(a);
                        }} />
                        <IconButton name="right" title={L("Move Right")} disabled={pages.indexOf(page) >= pages.length - 1} onClick={() => {
                            const i = pages.indexOf(page), a = pages.slice();
                            [a[i + 1], a[i]] = [a[i], a[i + 1]];
                            setPages(a);
                        }} />
                        <IconButton name="trash" title={L("Delete Page")} disabled={pages.length <= 1} onClick={() => setPages(pages.filter(p => p.id !== page.id))} />
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 2, padding: "0 10px 10px" }}>
                        {candidates.map(c => {
                            const on = page.items.includes(c.id);
                            return (
                                <div key={c.id} title={c.name} data-preset-item={c.id}
                                    onClick={() => patch(page.id, p => ({ ...p, items: on ? p.items.filter(x => x !== c.id) : [...p.items, c.id] }))}
                                    style={{ display: "flex", alignItems: "center", gap: 6, height: 28, padding: "0 8px", fontSize: 12, fontWeight: 100,
                                        backgroundColor: on ? "var(--glass-chosen)" : "transparent",
                                        color: on ? "var(--stressText)" : "var(--darkText)", opacity: on ? 1 : .7 }}>
                                    <SvgIcon svg={c.icon} size={12} color={on ? "var(--stressText)" : "var(--darkText)"} />
                                    {c.name}
                                </div>
                            );
                        })}
                    </div>
                </>
            )}
        </div>
    );
}

const EDGES: [ToolbarEdge, string][] = [["left", "Left"], ["right", "Right"], ["top", "Top"], ["bottom", "Bottom"]];

function ToolbarSettings({ shared }: WorkspaceContext<PackData>) {
    const [stored, setStored] = useToolbarItems(shared);
    const [edge, setEdge] = useToolbarEdge(shared);
    const { brushes, settings } = useBrushes(shared);
    const [chosen, setChosen] = useState<string | null>(null);
    const items = toolbarEntries(stored, brushes);
    const at = chosen ? items.indexOf(chosen) : -1;

    function info(id: string) {
        if (id.startsWith("tool:")) return { name: L(toolName(id.slice(5))), icon: toolIcon(id.slice(5)) };
        const b = brushes.find(x => "brush:" + x.key === id);
        return b ? { name: brushTitle(b, settingFor(b, settings, b.key)), icon: brushPreview(b) } : { name: id, icon: svgs.brush };
    }

    function moveBy(d: number) {
        const a = items.slice();
        [a[at], a[at + d]] = [a[at + d], a[at]];
        setStored(a);
    }

    const candidates = [...toolKeys().map(k => "tool:" + k), ...brushes.map(b => "brush:" + b.key)];

    return (
        <div data-toolbar-settings>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6, padding: "6px 10px", borderBottom: "1px solid var(--subBorder)" }}>
                <div className="choice">
                    {EDGES.map(([e, name]) => (
                        <div key={e} className={"choiceItem" + (e === edge ? " chosen" : "")} data-toolbar-edge={e} title={L(name)} onClick={() => setEdge(e)}>{L(name)}</div>
                    ))}
                </div>
                <span style={{ flex: 1 }} />
                <IconButton name="undo" title={L("Reset To Default")} data="toolbar-reset" disabled={!stored.length} onClick={() => { setStored([]); setChosen(null); }} />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "6px 10px", borderBottom: "1px solid var(--subBorder)" }}>
                <div data-toolbar-preview style={{ display: "flex", flexWrap: "wrap", flex: 1, minWidth: 0, backgroundColor: "var(--glass-sub)", border: "1px solid var(--subBorder)" }}>
                    {items.map(id => {
                        const c = info(id);
                        const on = id === chosen;
                        return (
                            <div key={id} title={c.name} data-toolbar-item={id} onClick={() => setChosen(on ? null : id)}
                                style={{ width: 28, height: 28, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer",
                                    backgroundColor: on ? "var(--glass-subsub)" : "transparent", boxShadow: on ? "inset 0 -2px 0 var(--accent)" : "none" }}>
                                <SvgIcon svg={c.icon} size={13} color={on ? "var(--stressText)" : "var(--darkText)"} />
                            </div>
                        );
                    })}
                </div>
                <IconButton name="left" title={L("Move Left")} data="toolbar-item-left" disabled={at <= 0} onClick={() => moveBy(-1)} />
                <IconButton name="right" title={L("Move Right")} data="toolbar-item-right" disabled={at < 0 || at >= items.length - 1} onClick={() => moveBy(1)} />
                <IconButton name="trash" title={L("Remove")} data="toolbar-item-remove" disabled={at < 0 || items.length <= 1} onClick={() => { setStored(items.filter(x => x !== chosen)); setChosen(null); }} />
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 2, padding: "6px 10px 10px" }}>
                {candidates.map(id => {
                    const c = info(id);
                    const on = items.includes(id);
                    return (
                        <div key={id} title={c.name} data-toolbar-candidate={id}
                            onClick={() => {
                                if (on && items.length <= 1) return;
                                setStored(on ? items.filter(x => x !== id) : [...items, id]);
                                if (on && chosen === id) setChosen(null);
                            }}
                            style={{ display: "flex", alignItems: "center", gap: 6, height: 28, padding: "0 8px", fontSize: 12, fontWeight: 100, cursor: "pointer",
                                backgroundColor: on ? "var(--glass-chosen)" : "transparent",
                                color: on ? "var(--stressText)" : "var(--darkText)", opacity: on ? 1 : .7 }}>
                            <SvgIcon svg={c.icon} size={12} color={on ? "var(--stressText)" : "var(--darkText)"} />
                            {c.name}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

function BrushSettings({ shared }: WorkspaceContext<PackData>) {
    const { brushes, settings, setSettings } = useBrushes(shared);
    return (
        <div data-brush-settings>
            {brushes.map(b => {
                const s = settingFor(b, settings, b.key);
                return (
                    <div key={b.key} style={{ display: "flex", alignItems: "center", borderBottom: "1px solid var(--subBorder)" }}>
                        <div style={{ width: 150, display: "flex", alignItems: "center", gap: 8, padding: "0 10px", flexShrink: 0 }} title={b.key}>
                            <SvgIcon svg={brushPreview(b)} size={18} color="var(--subText)" />
                            <span style={{ fontSize: 12, fontWeight: 100, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.name}</span>
                        </div>
                        <div style={{ flex: 1, maxWidth: 380 }}>
                            <BrushSettingEditor attrs setting={s} update={patch => setSettings({ ...settings, [b.key]: { ...s, ...patch } })} />
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

const isTexture = (data: PackData, doc: string | null) => !!findTexture(data, doc);
const isAnimated = (data: PackData, doc: string | null) => {
    const id = docTextureId(data, doc);
    const t = id ? data.textures.find(x => x.id === id) : undefined;
    return !!t && (t.animated ?? (t.frames?.length ?? 1) > 1);
};

export const imagePanels: Panel<PackData>[] = [
    { id: "tools", title: "Brush & Color", icon: svgs.brush, dock: "left", popOut: { width: 240, height: 420 }, when: isTexture, Component: Tools },
    { id: "brushes", title: "Brushes", icon: svgs.spray, dock: "left", popOut: { width: 240, height: 360 }, when: isTexture, Component: Brushes },
    { id: "tool", title: "Tool", icon: svgs.sliders, dock: "right", popOut: { width: 240, height: 560 }, when: isTexture, Component: ToolPanel },
    { id: "palette", title: "Palette", icon: svgs.palette, dock: "right", popOut: { width: 200, height: 460 }, when: isTexture, Component: Palette, Settings: PaletteSettings },
    { id: "model", title: "Model", icon: svgs.cube, dock: "right", popOut: { width: 280, height: 520 }, when: (data, doc) => !!findModel(data, doc), Component: ModelPanel },
    { id: "vanilla", title: "Vanilla & Mods", icon: svgs.cube, dock: "right", popOut: { width: 320, height: 600 }, when: isTexture, Component: Vanilla },
    { id: "layers", title: "Layers", icon: svgs.layers, dock: "bottom", when: isTexture, Component: Layers },
    { id: "frames", title: "Frames", icon: svgs.film, dock: "bottom", when: isAnimated, Component: Frames }
];

export const imageSurfaces: LookSurface[] = [
    { id: "toolbar", title: "Toolbar", icon: svgs.grip, shape: "strip" },
    { id: "radial", title: "Radial Menu", icon: svgs.pivot, shape: "round", float: true }
];

export const imageSettings: SettingsSection<PackData>[] = [
    { id: "toolbar", title: "Toolbar", Component: ToolbarSettings },
    { id: "radial", title: "Radial Menu", Component: RadialSettings },
    { id: "brushes", title: "Brushes", Component: BrushSettings }
];

export function TextureKeys(props: WorkspaceContext<PackData>) {
    const p = { ...props, dock: "right" as const, popOut: () => { }, headless: true };
    return <>
        <Layers {...p} />
        <Frames {...p} />
        <PaintKeys {...props} />
    </>;
}

export function PaintKeys(props: WorkspaceContext<PackData>) {
    const p = { ...props, dock: "right" as const, popOut: () => { }, headless: true };
    return <>
        <Brushes {...p} />
        <Palette {...p} />
    </>;
}
