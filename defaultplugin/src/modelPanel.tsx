import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { PanelProps } from "vmrm-sdk";
import { Icon } from "./icons";
import { Section, small } from "./section";
import { KeyActions } from "./actions";
import { findModel } from "./texture";
import { baseName, blankTexture, type Geometry, type ModelEntry } from "./models";
import { useModelGeometry } from "./ModelDoc";
import { hiddenParts, onRevealPart, partFaceIndex, partFaces, useModelSelection } from "./modelState";
import type { PackData } from "./pack";
import { TexturePicker, useTreeDrop } from "./texturePicker";
import type { Slot } from "./models";
import { L } from "./i18n";

type P = PanelProps<PackData>;

function updateModel(setData: P["setData"], id: string, fn: (m: ModelEntry) => ModelEntry) {
    setData(d => ({ ...d, models: (d.models ?? []).map(m => m.id === id ? fn(m) : m) }));
}

function SlotRow({ data, setData, entry, slot, open, children }: {
    data: PackData, setData: P["setData"], entry: ModelEntry, slot: Slot, open: (doc: string) => void, children: (bound: string | null) => React.ReactNode
}) {
    const id = entry.bind[slot.key] ?? "";
    const ok = !!id && data.textures.some(t => t.id === id);
    const on = entry.slot === slot.key;
    const { over, props } = useTreeDrop(doc => {
        if (!data.textures.some(t => t.id === doc)) return;
        updateModel(setData, entry.id, m => ({ ...m, bind: { ...m.bind, [slot.key]: doc }, slot: slot.key }));
    });
    return (
        <div {...props} data-slot={slot.key} onClick={() => !on && updateModel(setData, entry.id, m => ({ ...m, slot: slot.key }))}
            onDoubleClick={() => ok && open(id)}
            style={{
                padding: "4px 6px 4px 8px", borderBottom: "1px solid var(--subBorder)", cursor: "pointer",
                backgroundColor: over ? "var(--glass-chosen)" : on ? "var(--glass-subsub)" : "transparent",
                boxShadow: on ? "inset 2px 0 0 var(--chosenWindowButtonBackground)" : "none"
            }}>
            <div style={{ fontSize: 11, color: ok ? (on ? "var(--stressText)" : "var(--subText)") : "var(--danger)", marginBottom: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={L(slot.label)}>{L(slot.label)}</div>
            {children(ok ? id : null)}
        </div>
    );
}

function Textures({ data, setData, entry, geo, open }: { data: PackData, setData: P["setData"], entry: ModelEntry, geo: Geometry, open: (doc: string) => void }) {
    const [creating, setCreating] = useState<{ key: string, path: string, size: string } | null>(null);
    const slots = geo.slots;
    const sorted = [...data.textures].sort((a, b) => a.path.localeCompare(b.path));
    const pathOk = (p: string) => /^[a-z0-9_.-]+(\/[a-z0-9_.-]+)*$/.test(p) && !data.textures.some(t => t.path === p);

    function create() {
        if (!creating || !pathOk(creating.path)) return;
        const [w, h] = creating.size.split("x").map(Number);
        const t = blankTexture(creating.path, w, h || w);
        const key = creating.key;
        setData(d => ({
            ...d,
            textures: [...d.textures, t],
            models: (d.models ?? []).map(m => m.id === entry.id ? { ...m, bind: { ...m.bind, [key]: t.id }, slot: key } : m)
        }));
        setCreating(null);
    }

    function startCreate(key: string) {
        const s = slots.find(x => x.key === key);
        const base = baseName(entry.name);
        const suggestion = s?.ref ?? (slots.length > 1 ? `entity/${base}_${key.replace(/[^a-z0-9_]+/gi, "_").toLowerCase()}` : `entity/${base}`);
        setCreating({ key, path: suggestion, size: s && s.w === s.h ? String(s.w) : s ? `${s.w}x${s.h}` : "64" });
    }

    const select: React.CSSProperties = { flex: 1, minWidth: 0, height: 22, backgroundColor: "var(--subSubBackground)", border: "1px solid var(--primaryBorder)", font: "inherit", fontSize: 12, outline: "none" };

    return (
        <div>
            {slots.map(s => (
                <SlotRow key={s.key} data={data} setData={setData} entry={entry} slot={s} open={open}>
                    {bound => creating?.key === s.key ? (
                        <div style={{ display: "flex", alignItems: "center", gap: 4 }} onClick={e => e.stopPropagation()}>
                            <input className={"textInput" + (pathOk(creating.path) ? "" : " invalid")} style={{ height: 22, flex: 1, minWidth: 0 }} autoFocus spellCheck={false}
                                value={creating.path} data-new-path={s.key}
                                onChange={e => setCreating({ ...creating, path: e.target.value.toLowerCase() })}
                                onKeyDown={e => { if (e.key === "Enter") create(); if (e.key === "Escape") setCreating(null); }} />
                            <select style={{ ...select, flex: "0 0 auto" }} value={creating.size} title={L("Size")} data-new-size={s.key}
                                onChange={e => setCreating({ ...creating, size: e.target.value })}>
                                {[...new Set([creating.size, "16", "32", "64", "128", "256", "64x32", "128x64"])].map(v => <option key={v} value={v}>{v}</option>)}
                            </select>
                            {small("check", L("Create"), create, { disabled: !pathOk(creating.path), data: "new-create-" + s.key })}
                        </div>
                    ) : (
                        <div style={{ display: "flex", alignItems: "center", gap: 4 }} onClick={e => e.stopPropagation()}>
                            <TexturePicker textures={sorted} value={bound} data={s.key}
                                onPick={v => updateModel(setData, entry.id, m => ({ ...m, bind: { ...m.bind, [s.key]: v }, slot: s.key }))} />
                            {small("jump", L("Open Texture"), () => bound && open(bound), { disabled: !bound, data: "open-texture-" + s.key })}
                            {small("plus", L("New Texture"), () => startCreate(s.key), { data: "new-texture-" + s.key })}
                        </div>
                    )}
                </SlotRow>
            ))}
        </div>
    );
}

const ROW = 22, INDENT = 14;

function useViewport(ref: React.RefObject<HTMLDivElement | null>) {
    const [view, setView] = useState({ top: 0, height: 600 });
    useLayoutEffect(() => {
        const el = ref.current?.parentElement;
        if (!el) return;
        const read = () => setView(v => v.top === el.scrollTop && v.height === el.clientHeight ? v : { top: el.scrollTop, height: el.clientHeight });
        read();
        el.addEventListener("scroll", read, { passive: true });
        const ro = new ResizeObserver(read);
        ro.observe(el);
        return () => {
            el.removeEventListener("scroll", read);
            ro.disconnect();
        };
    }, []);
    return view;
}

function Outliner({ setData, entry, geo, collapsed, setCollapsed }: { setData: P["setData"], entry: ModelEntry, geo: Geometry, collapsed: Set<string>, setCollapsed: (s: Set<string>) => void }) {
    const [selected, setSelected] = useModelSelection(entry.id);
    const [hover, setHover] = useState(-1);
    const root = useRef<HTMLDivElement>(null);
    const view = useViewport(root);
    const hidden = useMemo(() => hiddenParts(geo, entry.hidden), [geo, entry.hidden]);
    const own = useMemo(() => new Set(entry.hidden ?? []), [entry.hidden]);
    const children = useMemo(() => {
        const out: number[][] = geo.parts.map(() => []);
        const top: number[] = [];
        geo.parts.forEach((p, i) => {
            if (p.parent === -1) top.push(i);
            else if (p.parent >= 0) out[p.parent]?.push(i);
        });
        return { out, top };
    }, [geo]);
    const hasChild = useMemo(() => new Set(geo.parts.map(p => p.parent).filter(k => k >= 0)), [geo]);
    const rows = useMemo(() => {
        const list: { i: number, depth: number }[] = [];
        const visit = (ids: number[], depth: number) => {
            if (depth > 32) return;
            for (const i of ids) {
                list.push({ i, depth });
                if (!collapsed.has(geo.parts[i].id)) visit(children.out[i] ?? [], depth + 1);
            }
        };
        visit(children.top, 0);
        return list;
    }, [geo, children, collapsed]);
    const faceIndex = partFaceIndex(geo);
    const chosen = useMemo(() => new Set(selected), [selected]);
    const isOn = (i: number) => { const f = faceIndex[i] ?? []; return f.length > 0 && f.every(x => chosen.has(x)); };

    function toggle(i: number, solo: boolean) {
        const id = geo.parts[i].id;
        updateModel(setData, entry.id, m => {
            if (solo) {
                const inSub = (j: number) => { let k = j, g = 0; while (k >= 0 && g++ < 64) { if (k === i) return true; k = geo.parts[k].parent; } return false; };
                const keep = new Set<number>();
                let k = geo.parts[i].parent;
                while (k >= 0 && keep.size < 64) { keep.add(k); k = geo.parts[k].parent; }
                return { ...m, hidden: geo.parts.filter((q, j) => !inSub(j) && !keep.has(j) && (q.parent < 0 || keep.has(q.parent))).map(q => q.id) };
            }
            const cur = new Set(m.hidden ?? []);
            if (cur.has(id)) cur.delete(id); else cur.add(id);
            return { ...m, hidden: [...cur] };
        });
    }

    function pick(i: number, add: boolean) {
        const faces = partFaces(geo, i);
        const all = faces.every(f => chosen.has(f));
        const mine = new Set(faces);
        if (add) setSelected(all ? selected.filter(f => !mine.has(f)) : [...new Set([...selected, ...faces])]);
        else setSelected(all && chosen.size === faces.length ? [] : [...faces]);
    }

    function fold(id: string) {
        const next = new Set(collapsed);
        if (next.has(id)) next.delete(id); else next.add(id);
        setCollapsed(next);
    }

    const [reveal, setReveal] = useState(-1);
    const collapsedRef = useRef(collapsed);
    collapsedRef.current = collapsed;
    useEffect(() => onRevealPart((id, part) => {
        if (id !== entry.id || !geo.parts[part]) return;
        const up: string[] = [];
        for (let k = geo.parts[part].parent, guard = 0; k >= 0 && guard < 64; k = geo.parts[k].parent, guard++) up.push(geo.parts[k].id);
        if (up.some(x => collapsedRef.current.has(x))) {
            const next = new Set(collapsedRef.current);
            up.forEach(x => next.delete(x));
            setCollapsed(next);
        }
        setReveal(part);
    }), [entry.id, geo, setCollapsed]);
    useLayoutEffect(() => {
        if (reveal < 0) return;
        const idx = rows.findIndex(r => r.i === reveal);
        if (idx < 0) return;
        setReveal(-1);
        const box = root.current?.parentElement;
        if (!box) return;
        const y = idx * ROW + 2;
        if (y < box.scrollTop || y + ROW > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, y - (box.clientHeight - ROW) / 2);
    }, [reveal, rows]);

    const cur = useMemo(() => rows.findIndex(({ i }) => isOn(i)), [rows, chosen, faceIndex]);
    const curPart = cur >= 0 ? rows[cur].i : -1;
    const step = (d: number) => { if (!rows.length) return; const j = cur < 0 ? (d > 0 ? 0 : rows.length - 1) : (cur + d + rows.length) % rows.length; pick(rows[j].i, false); };

    const top = Math.max(0, Math.min(view.top, rows.length * ROW + 4 - view.height));
    const first = Math.max(0, Math.floor((top - 2) / ROW) - 8);
    const last = Math.min(rows.length, Math.ceil((top + view.height) / ROW) + 8);

    return (
        <div ref={root} data-outliner onPointerLeave={() => setHover(-1)} style={{ padding: "2px 0", height: rows.length * ROW + 4, boxSizing: "border-box", overflow: "hidden" }}>
            <KeyActions map={{
                "parts.prev": { run: () => step(-1), enabled: () => rows.length > 0 },
                "parts.next": { run: () => step(1), enabled: () => rows.length > 0 },
                "parts.visible": { run: () => toggle(curPart, false), enabled: () => curPart >= 0 },
                "parts.solo": { run: () => toggle(curPart, true), enabled: () => curPart >= 0 },
                "parts.fold": { run: () => fold(geo.parts[curPart].id), enabled: () => curPart >= 0 && hasChild.has(curPart) }
            }} />
            <div style={{ height: first * ROW }} />
            {rows.slice(first, last).map(({ i, depth }) => {
                const p = geo.parts[i];
                const off = !!hidden[i];
                const on = isOn(i);
                const group = p.kind === "group";
                const open = !collapsed.has(p.id);
                const icon = group ? (open ? "folder" : "folderClosed") : p.kind === "mesh" ? "mesh" : "cube";
                const tone = on ? "var(--stressText)" : "var(--darkText)";
                return (
                    <div key={p.id} data-part={p.name} data-kind={p.kind} onClick={e => pick(i, e.shiftKey || e.ctrlKey)}
                        onDoubleClick={() => group && fold(p.id)} onPointerEnter={() => setHover(i)}
                        style={{
                            display: "flex", alignItems: "center", height: ROW, paddingLeft: 2 + depth * INDENT, cursor: "pointer", userSelect: "none",
                            backgroundColor: on ? "var(--glass-chosen)" : hover === i ? "var(--glass-subsub)" : "transparent"
                        }}>
                        <div data-action="part-fold" title={group && hasChild.has(i) ? (open ? L("Collapse") : L("Expand")) : undefined} onClick={e => { e.stopPropagation(); if (group && hasChild.has(i)) fold(p.id); }}
                            style={{ width: 14, height: ROW, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                            {group && hasChild.has(i) && <Icon name={open ? "chevronDown" : "chevronRight"} size={9} color={tone} />}
                        </div>
                        <div style={{ width: 18, display: "flex", justifyContent: "center", flexShrink: 0, opacity: off ? .45 : 1 }}>
                            <Icon name={icon} size={group ? 12 : 11} color={group ? (on ? "var(--stressText)" : "var(--subText)") : tone} />
                        </div>
                        <span style={{
                            flex: 1, minWidth: 0, paddingLeft: 4, fontSize: 12, fontWeight: 100, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis",
                            color: on ? "var(--stressText)" : undefined, opacity: off ? .45 : 1
                        }}>{p.name}</span>
                        <div title={own.has(p.id) ? L("Show (Alt: Solo)") : L("Hide (Alt: Solo)")} data-action="part-visible"
                            onClick={e => { e.stopPropagation(); toggle(i, e.altKey); }}
                            style={{ width: 26, height: ROW, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                            <Icon name={own.has(p.id) || off ? "eyeOff" : "eye"} size={11} color={own.has(p.id) || off ? "var(--darkText)" : tone} />
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

export function ModelPanel(props: P) {
    const { data, setData, activeDoc, dock, shared, open } = props;
    const entry = findModel(data, activeDoc);
    const [sections, setSections] = shared.use<Record<string, boolean>>("img.modelSections", {});
    if (!entry) return null;
    return <ModelPanelBody key={entry.id} entry={entry} data={data} setData={setData} open={open} vertical={dock !== "bottom"} sections={sections} setSections={setSections} />;
}

function ModelPanelBody({ entry, data, setData, open, vertical, sections, setSections }: {
    entry: ModelEntry, data: PackData, setData: P["setData"], open: (doc: string) => void, vertical: boolean, sections: Record<string, boolean>, setSections: (s: Record<string, boolean>) => void
}) {
    const geo = useModelGeometry(entry);
    const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
    const groups = useMemo(() => {
        if (!geo) return [];
        const parents = new Set(geo.parts.map(p => p.parent));
        return geo.parts.filter((p, i) => p.kind === "group" && parents.has(i)).map(p => p.id);
    }, [geo]);
    if (!geo) return null;
    const allClosed = groups.length > 0 && groups.every(id => collapsed.has(id));
    const toggle = (id: string) => setSections({ ...sections, [id]: !sections[id] });
    const anyHidden = (entry.hidden ?? []).length > 0;
    const slotKeys = geo.slots.map(s => s.key);
    return (
        <div style={{ display: "flex", flexDirection: vertical ? "column" : "row", height: "100%" }} data-model-panel>
            <KeyActions map={{
                "parts.foldAll": { run: () => setCollapsed(allClosed ? new Set() : new Set(groups)), enabled: () => groups.length > 0 },
                "parts.showAll": { run: () => updateModel(setData, entry.id, m => ({ ...m, hidden: [] })), enabled: () => anyHidden },
                "slots.prev": { run: () => updateModel(setData, entry.id, m => ({ ...m, slot: slotKeys[(Math.max(0, slotKeys.indexOf(m.slot ?? "")) - 1 + slotKeys.length) % slotKeys.length] })), enabled: () => slotKeys.length > 1 },
                "slots.next": { run: () => updateModel(setData, entry.id, m => ({ ...m, slot: slotKeys[(Math.max(0, slotKeys.indexOf(m.slot ?? "")) + 1) % slotKeys.length] })), enabled: () => slotKeys.length > 1 }
            }} />
            <Section data="model-textures" title={L("Textures")} icon="image" collapsed={!!sections.textures} toggle={() => toggle("textures")} vertical={vertical} width={240}>
                <Textures data={data} setData={setData} entry={entry} geo={geo} open={open} />
            </Section>
            <Section data="model-parts" title={L("Outliner")} icon="layers" collapsed={!!sections.parts} toggle={() => toggle("parts")} vertical={vertical} grow
                actions={<>
                    {small(allClosed ? "folder" : "folderClosed", allClosed ? L("Expand All") : L("Collapse All"), () => setCollapsed(allClosed ? new Set() : new Set(groups)), { disabled: !groups.length, data: "parts-fold-all" })}
                    {small("eye", L("Show All"), () => updateModel(setData, entry.id, m => ({ ...m, hidden: [] })), { disabled: !anyHidden, data: "parts-show-all" })}
                </>}>
                <Outliner setData={setData} entry={entry} geo={geo} collapsed={collapsed} setCollapsed={setCollapsed} />
            </Section>
        </div>
    );
}
