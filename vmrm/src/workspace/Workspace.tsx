import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { emit as emitEvent } from "@tauri-apps/api/event";
import type { Command, TreeNode, WorkspaceContext } from "vmrm-sdk";
import "../startwindow/Pages.css";
import "./Workspace.css";
import { emit, pluginAiTools, projectTypes } from "../system/plugin/loader";
import { loadWorkspace, projectInfo, saveProject, saveWorkspace, saving, type PanelDock, type ProjectFile, type TabGroup, type Workspace as WorkspaceState } from "../system/projects";
import { errorText, notice, showNotice, useStore } from "../system/store";
import { settings } from "../system/settings";
import { useTr } from "../system/i18n";
import { forgetTabs, sharedFor, tabMemory } from "../system/shared";
import { destroyPanelWindow, EVENTS, exitApp, markExiting, onEvent, openPanelWindow, showStartWindow } from "../system/windows";
import { DEFAULT_SIZES } from "../system/projects";
import { SETTINGS_TABS, SettingsSection, ThemeEditMark, type SettingsTab } from "../settings/Settings";
import { ContextMenu, MenuBar, type Menu, type MenuItem } from "./MenuBar";
import { actionKeys, allKeyActions, commandKeyId, commandKeys, createHold, detectedLayout, displayBinding, eventBinding, handlerOf, keyMode, matches, matchesBinding, paneKeyId, panelKeyId, runHandlers, typing } from "../system/keys";
import { Icons } from "../ui/icons";
import { ErrorBoundary, PluginIcon, TypeIcon, typeIconName } from "../ui/common";
import { iconNameOf, iconOverrides, overrideSize } from "../system/icons";
import { activeStyle } from "../system/theme";
import { lineOpacity, resolveLook } from "../system/themeStyle";
import { DockArea, movePanel, PanelFrame, panelState, Splitter, usePanelDrag, useSurfaceLook, type DropTarget, type PanelDef } from "./Docks";
import { registerMcpTools, setMcpHandler, textResult, unregisterMcpTools, watchMcp } from "../system/mcp";
import { callHostTool, HOST_TOOL_NAMES, HOST_TOOLS, type HostAction, type HostApi } from "./hostTools";
import { listenFileDrops } from "./fileDrop";
import { finishWhenSettled } from "./Loading";

function NodeIcon({ icon, folder, open }: { icon?: string, folder: boolean, open: boolean }) {
    const overrides = useStore(iconOverrides);
    const o = icon?.trim().startsWith("<svg") ? overrides[iconNameOf(icon) ?? ""] : undefined;
    if (o) return <span className="nodeIcon override"><img data-icon-override src={o.url} {...overrideSize(o, 14)} draggable={false} /></span>;
    if (icon) {
        const src = icon.trim().startsWith("<svg") ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(icon) : icon;
        return <img className="nodeIcon" src={src} draggable={false} />;
    }
    if (folder) return open ? <Icons.folderOpen size={13} className="nodeGlyph" /> : <Icons.folderClosed size={13} className="nodeGlyph" />;
    return <Icons.file size={12} className="nodeGlyph" />;
}

function Marked({ text, hl }: { text: string, hl: string }) {
    const low = text.toLowerCase();
    if (!hl || low.length !== text.length) return <>{text}</>;
    const on = new Array<boolean>(text.length).fill(false);
    for (const word of hl.split(" ")) for (const part of word.split("/")) {
        if (!part) continue;
        for (let i = low.indexOf(part); i >= 0; i = low.indexOf(part, i + 1)) for (let j = i; j < i + part.length; j++) on[j] = true;
    }
    if (!on.includes(true)) return <>{text}</>;
    const out: React.ReactNode[] = [];
    for (let i = 0; i < text.length;) {
        let j = i;
        while (j < text.length && on[j] === on[i]) j++;
        out.push(on[i] ? <mark key={i} className="treeMark">{text.slice(i, j)}</mark> : text.slice(i, j));
        i = j;
    }
    return <>{out}</>;
}

type TreeHandlers = {
    open: (doc: string) => void,
    drag: (e: React.PointerEvent, id: string, doc: string, name: string) => void,
    menu: (e: React.MouseEvent, id: string | null) => void,
    commit: (id: string, name: string | null) => void
};

function RenameInput({ value, onDone }: { value: string, onDone: (name: string | null) => void }) {
    const done = useRef(false);
    const finish = (v: string | null) => {
        if (done.current) return;
        done.current = true;
        onDone(v);
    };
    return (
        <input className="treeRename" autoFocus defaultValue={value} spellCheck={false} data-field="tree-rename"
            onFocus={e => { const v = e.target.value, dot = v.lastIndexOf("."); e.target.setSelectionRange(0, dot > 0 ? dot : v.length); }}
            onClick={e => e.stopPropagation()}
            onBlur={e => finish(e.target.value)}
            onKeyDown={e => {
                if (e.key === "Enter") finish((e.target as HTMLInputElement).value);
                if (e.key === "Escape") finish(null);
                e.stopPropagation();
            }} />
    );
}

const Leaf = memo(function Leaf({ id, name, icon, tone, doc, chosen, depth, renaming, renameValue, parent, hl, h }: {
    id: string,
    parent: string,
    name: string,
    icon?: string,
    tone?: string,
    doc: string,
    chosen: boolean,
    depth: number,
    renaming: boolean,
    renameValue?: string,
    hl: string,
    h: TreeHandlers
}) {
    return (
        <div>
            <div className={"treeRow" + (chosen ? " chosen" : "") + (tone === "danger" ? " toneDanger" : "")} data-node={id} data-tone={tone} data-parent={parent}
                style={{ paddingLeft: 8 + depth * 14 }}
                onPointerDown={e => h.drag(e, id, doc, name)}
                onClick={() => h.open(doc)}
                onContextMenu={e => h.menu(e, id)}>
                <span className="twisty" />
                <NodeIcon icon={icon} folder={false} open={false} />
                {renaming ? <RenameInput value={renameValue ?? name} onDone={v => h.commit(id, v)} /> : <span className="treeName"><Marked text={name} hl={hl} /></span>}
            </div>
        </div>
    );
});

function guideRow(guide: HTMLElement) {
    return guide.parentElement?.previousElementSibling as HTMLElement | null;
}

function jumpToGuide(guide: HTMLElement) {
    const row = guideRow(guide);
    if (!row) return;
    row.scrollIntoView({ block: "nearest", behavior: "smooth" });
    row.classList.remove("treeFlash");
    void row.offsetWidth;
    row.classList.add("treeFlash");
    setTimeout(() => row.classList.remove("treeFlash"), 900);
}

function Tree({ nodes, depth, active, collapsed, toggle, renaming, hl, h, parent = "" }: {
    nodes: TreeNode[],
    parent?: string,
    depth: number,
    active: string | null,
    collapsed: Set<string>,
    toggle: (id: string) => void,
    renaming: string | null,
    hl: string,
    h: TreeHandlers
}) {
    return (
        <>
            {nodes.map(n => {
                const folder = Array.isArray(n.children);
                const isOpen = folder && !collapsed.has(n.id);
                const doc = n.doc ?? (folder ? undefined : n.id);
                if (!folder) return <Leaf key={n.id} id={n.id} name={n.name} icon={n.icon} tone={n.tone} doc={doc!} chosen={doc === active} depth={depth} renaming={renaming === n.id} renameValue={n.renameValue} parent={parent} hl={hl} h={h} />;
                return (
                    <div key={n.id}>
                        <div className={"treeRow" + (doc && doc === active ? " chosen" : "") + (n.tone === "danger" ? " toneDanger" : "")} data-node={n.id} data-folder="1" data-tone={n.tone} data-parent={parent}
                            style={{ paddingLeft: 8 + depth * 14 }}
                            onPointerDown={e => h.drag(e, n.id, doc ?? "", n.name)}
                            onClick={() => { if (doc) h.open(doc); else toggle(n.id); }}
                            onContextMenu={e => h.menu(e, n.id)}>
                            <span className="twisty" onClick={e => { if (doc) { e.stopPropagation(); toggle(n.id); } }}>
                                {folder && (isOpen ? <Icons.chevronDown size={9} /> : <Icons.chevronRight size={9} />)}
                            </span>
                            <NodeIcon icon={n.icon} folder={folder} open={isOpen} />
                            {renaming === n.id ? <RenameInput value={n.renameValue ?? n.name} onDone={v => h.commit(n.id, v)} /> : <span className="treeName"><Marked text={n.name} hl={hl} /></span>}
                        </div>
                        {isOpen && (
                            <div className="treeGroup">
                                <span className="treeGuide" data-tree-guide={n.id} title={n.name} data-tip-cursor="" data-tip-delay="0" style={{ left: 8 + depth * 14 }}
                                    onPointerEnter={e => guideRow(e.currentTarget)?.classList.add("treeGuideHot")}
                                    onPointerLeave={e => guideRow(e.currentTarget)?.classList.remove("treeGuideHot")}
                                    onClick={e => jumpToGuide(e.currentTarget)} />
                                <Tree nodes={n.children!} depth={depth + 1} active={active} collapsed={collapsed} toggle={toggle} renaming={renaming} hl={hl} h={h} parent={n.id} />
                            </div>
                        )}
                    </div>
                );
            })}
        </>
    );
}

type TreeMove = { can: () => boolean, drop: (target: string | null) => void };

function treeTarget(x: number, y: number) {
    const el = document.elementFromPoint(x, y);
    const scroll = el?.closest(".treeScroll") as HTMLElement | null;
    if (!el || !scroll) return null;
    const row = el.closest(".treeRow[data-node]") as HTMLElement | null;
    if (!row) return { el: scroll, id: null };
    if (row.dataset.folder) return { el: row, id: row.dataset.node! };
    const parent = row.dataset.parent || null;
    const prow = parent ? scroll.querySelector(`.treeRow[data-node="${CSS.escape(parent)}"]`) as HTMLElement | null : null;
    return { el: prow ?? scroll, id: parent };
}

function startTreeDrag(e: React.PointerEvent, id: string, doc: string, name: string, tree?: TreeMove) {
    if (e.button !== 0) return;
    e.stopPropagation();
    const sx = e.clientX, sy = e.clientY;
    let ghost: HTMLDivElement | null = null;
    let lit: HTMLElement | null = null;
    const light = (el: HTMLElement | null) => {
        if (lit === el) return;
        lit?.classList.remove("treeDropTarget");
        lit = el;
        lit?.classList.add("treeDropTarget");
    };
    function move(m: PointerEvent) {
        if (!ghost) {
            if (Math.hypot(m.clientX - sx, m.clientY - sy) < 6) return;
            ghost = document.createElement("div");
            ghost.className = "dragGhost";
            ghost.textContent = name;
            document.body.appendChild(ghost);
            document.body.classList.add("treeDragging");
            document.body.dataset.treeDrag = doc;
        }
        ghost.style.left = m.clientX + 12 + "px";
        ghost.style.top = m.clientY + 8 + "px";
        const t = tree?.can() ? treeTarget(m.clientX, m.clientY) : null;
        light(t && t.id !== id ? t.el : null);
    }
    function up(m: PointerEvent) {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", up);
        if (!ghost) return;
        light(null);
        ghost.remove();
        document.body.classList.remove("treeDragging");
        delete document.body.dataset.treeDrag;
        const swallow = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
        window.addEventListener("click", swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
        const t = tree?.can() ? treeTarget(m.clientX, m.clientY) : null;
        if (t) {
            if (t.id !== id) tree!.drop(t.id);
            return;
        }
        if (doc) document.elementFromPoint(m.clientX, m.clientY)?.dispatchEvent(new CustomEvent("vmrm-tree-drop", { bubbles: true, detail: { id, doc, x: m.clientX, y: m.clientY } }));
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
}

function filterTree(nodes: TreeNode[], words: string[], prefix = ""): TreeNode[] {
    const out: TreeNode[] = [];
    for (const n of nodes) {
        const path = (prefix + "/" + n.name).toLowerCase();
        const hit = words.every(w => path.includes(w));
        if (!Array.isArray(n.children)) {
            if (hit) out.push(n);
            continue;
        }
        if (hit) { out.push(n); continue; }
        const kids = filterTree(n.children, words, path);
        if (kids.length) out.push({ ...n, children: kids });
    }
    return out;
}

function firstDoc(nodes: TreeNode[]): string | null {
    for (const n of nodes) {
        if (!Array.isArray(n.children)) return n.doc ?? n.id;
        if (n.doc) return n.doc;
        const d = firstDoc(n.children);
        if (d) return d;
    }
    return null;
}

function docIcon(icon: string) {
    return icon.trim().startsWith("<svg") ? "data:image/svg+xml;charset=utf-8," + encodeURIComponent(icon) : icon;
}

let openedEmitted = false;
const QUIET_MS = 1200;
const HOLD_MAX_MS = 10000;
const OVERDUE_MS = 15000;

type SplitDir = "row" | "column";
type DropZone = { group: number, kind: "right" | "down" | "center" };
type TabDrop = { drag: string, from: number, id: string | null, after: boolean, group: number, zone?: DropZone };

function groupsOf(w: WorkspaceState): TabGroup[] {
    const main = { tabs: w.tabs, active: w.active };
    return w.split ? [main, { tabs: w.split.tabs, active: w.split.active }] : [main];
}

function focusOf(w: WorkspaceState | null) {
    return w?.split && w.focus === 1 ? 1 : 0;
}

function setGroup(w: WorkspaceState, g: number, next: TabGroup): WorkspaceState {
    const cur = g === 0 ? { tabs: w.tabs, active: w.active } : w.split;
    if (cur && cur.tabs === next.tabs && cur.active === next.active) return w;
    if (g === 0) return { ...w, tabs: next.tabs, active: next.active };
    return { ...w, split: { dir: w.split?.dir ?? "row", ratio: w.split?.ratio ?? .5, tabs: next.tabs, active: next.active } };
}

function settle(w: WorkspaceState): WorkspaceState {
    if (!w.split) return w.focus ? { ...w, focus: 0 } : w;
    if (!w.split.tabs.length) return { ...w, split: null, focus: 0 };
    if (!w.tabs.length) return { ...w, tabs: w.split.tabs, active: w.split.active, split: null, focus: 0 };
    return w;
}

function withoutTabs(g: TabGroup, ids: string[]): TabGroup {
    if (!g.tabs.some(t => ids.includes(t))) return g;
    const tabs = g.tabs.filter(t => !ids.includes(t));
    let active = g.active;
    if (active && ids.includes(active)) {
        const i = g.tabs.indexOf(active);
        active = g.tabs.slice(i + 1).find(t => !ids.includes(t)) ?? g.tabs.slice(0, i).reverse().find(t => !ids.includes(t)) ?? null;
    }
    return { tabs, active };
}

function withTab(g: TabGroup, id: string, before: string | null): TabGroup {
    const rest = g.tabs.filter(t => t !== id);
    const i = before ? rest.indexOf(before) : -1;
    rest.splice(i < 0 ? rest.length : i, 0, id);
    return { tabs: rest, active: id };
}

const SETTINGS_DOC = "vmrm:settings";

export default function Workspace({ project }: { project: ProjectFile }) {
    const types = useStore(projectTypes);
    const type = types.find(t => t.key === project.type);
    const message = useStore(notice);
    const looks = useStore(activeStyle)?.panels;
    useStore(settings);
    useStore(detectedLayout);
    const tr = useTr();
    const lang = settings.get().language;
    const [data, setDataState] = useState<unknown>(project.data);
    const [name, setName] = useState(project.name);
    const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
    const savedTimer = useRef<number | undefined>(undefined);
    const [ws, setWs] = useState<WorkspaceState | null>(null);
    const settling = useRef(false);

    useEffect(() => {
        if (!ws || settling.current) return;
        settling.current = true;
        finishWhenSettled();
    }, [ws]);
    const [settingsTab, setSettingsTab] = useState<string>("theme");
    const [tabMenu, setTabMenu] = useState<{ id: string, group: number, x: number, y: number } | null>(null);
    const [tabList, setTabList] = useState<{ rect: DOMRect, group: number } | null>(null);
    useEffect(() => {
        if (!tabList) return;
        const down = (e: PointerEvent) => { if (!(e.target as Element).closest?.("[data-tab-list], [data-tab-list-button]")) setTabList(null); };
        const key = (e: KeyboardEvent) => { if (e.key === "Escape") setTabList(null); };
        window.addEventListener("pointerdown", down, true);
        window.addEventListener("keydown", key);
        return () => {
            window.removeEventListener("pointerdown", down, true);
            window.removeEventListener("keydown", key);
        };
    }, [!!tabList]);
    const pending = useRef<unknown>(undefined);
    const pendingSince = useRef(0);
    const pointer = useRef({ down: false, at: 0 });
    const timer = useRef<number | undefined>(undefined);
    const wsTimer = useRef<number | undefined>(undefined);
    const wsRef = useRef<WorkspaceState | null>(null);
    const deleted = useRef(false);
    const shared = sharedFor(project.id);
    const info = useMemo(() => projectInfo({ ...project, name }), [project, name]);
    const defs: PanelDef[] = useMemo(() => ((type?.panels ?? []) as PanelDef[]).map(p => ({ ...p, title: tr(type?.plugin, p.title) })), [type, lang]);

    const flush = useCallback(async () => {
        clearTimeout(timer.current);
        if (deleted.current) return;
        if (pending.current === undefined) {
            await saving();
            return;
        }
        const next = pending.current;
        pending.current = undefined;
        try {
            await saveProject(project.id, { data: next });
            if (pending.current === undefined) {
                setSaveState("saved");
                clearTimeout(savedTimer.current);
                savedTimer.current = window.setTimeout(() => setSaveState(s => s === "saved" ? "idle" : s), 1500);
            }
        } catch (e) {
            setSaveState("error");
            showNotice("Project could not be saved: " + errorText(e));
        }
    }, [project.id]);

    const autoSave = useCallback(() => {
        clearTimeout(timer.current);
        const p = pointer.current, now = performance.now();
        const wait = p.down
            ? (now - p.at > HOLD_MAX_MS ? 0 : QUIET_MS)
            : (now - pendingSince.current > OVERDUE_MS ? 0 : p.at + QUIET_MS - now);
        if (wait > 0) {
            timer.current = window.setTimeout(autoSave, wait);
            return;
        }
        flush();
    }, [flush]);

    useEffect(() => {
        const mark = (e: PointerEvent) => {
            const down = e.buttons !== 0;
            if (down || pointer.current.down) pointer.current = { down, at: performance.now() };
        };
        const release = () => {
            if (pointer.current.down) pointer.current = { down: false, at: performance.now() };
        };
        window.addEventListener("pointerdown", mark, true);
        window.addEventListener("pointermove", mark, true);
        window.addEventListener("pointerup", mark, true);
        window.addEventListener("pointercancel", release, true);
        window.addEventListener("blur", release);
        return () => {
            window.removeEventListener("pointerdown", mark, true);
            window.removeEventListener("pointermove", mark, true);
            window.removeEventListener("pointerup", mark, true);
            window.removeEventListener("pointercancel", release, true);
            window.removeEventListener("blur", release);
        };
    }, []);

    const flushWs = useCallback(async () => {
        clearTimeout(wsTimer.current);
        if (wsRef.current && !deleted.current) await saveWorkspace(project.id, wsRef.current).catch(() => { });
    }, [project.id]);

    useEffect(() => {
        loadWorkspace(project.id).then(w => {
            if (!w.tabs.length && type?.initialDocs) {
                try {
                    w.tabs = type.initialDocs(project.data);
                    w.active = w.tabs[0] ?? null;
                } catch { }
            }
            setWs(w);
        });
        if (!openedEmitted) {
            openedEmitted = true;
            emit("projectOpened", { project: projectInfo(project) });
        }
    }, []);

    useEffect(() => {
        wsRef.current = ws;
        if (!ws) return;
        clearTimeout(wsTimer.current);
        wsTimer.current = window.setTimeout(flushWs, 500);
    }, [ws, flushWs]);

    useEffect(() => {
        const win = getCurrentWindow();
        const offClose = win.onCloseRequested(async () => {
            await flush();
            await flushWs();
            for (const [id, s] of Object.entries(wsRef.current?.panels ?? {})) {
                if (s.dock === "window") await destroyPanelWindow(project.id, id).catch(() => { });
            }
            await emit("projectClosed", { project: projectInfo(project) });
            await showStartWindow(win.label).catch(() => { });
        });
        const offExit = onEvent(EVENTS.appExit, () => {
            markExiting();
            win.close();
        });
        const offDeleted = onEvent<{ id: string }>(EVENTS.projectDeleted, async ({ id }) => {
            if (id !== project.id) return;
            deleted.current = true;
            await win.destroy();
        });
        const offPanel = onEvent<{ project: string, panel: string }>(EVENTS.panelClosed, ({ project: p, panel }) => {
            if (p !== project.id) return;
            setWs(w => {
                const s = w?.panels[panel];
                if (!w || !s || s.dock !== "window") return w;
                return { ...w, panels: { ...w.panels, [panel]: { ...s, dock: s.prev ?? "right", prev: undefined } } };
            });
        });
        return () => {
            offClose.then(f => f());
            offDeleted.then(f => f());
            offPanel.then(f => f());
            offExit.then(f => f());
        };
    }, [flush, flushWs]);

    const setData = useCallback((next: unknown) => {
        setDataState((prev: unknown) => {
            const value = typeof next === "function" ? (next as (p: unknown) => unknown)(prev) : next;
            if (value !== prev) {
                if (pending.current === undefined) pendingSince.current = performance.now();
                pending.current = value;
                clearTimeout(savedTimer.current);
                setSaveState("saving");
                clearTimeout(timer.current);
                timer.current = window.setTimeout(autoSave, 400);
            }
            return value;
        });
    }, [autoSave]);

    const open = useCallback((docId: string) => {
        setWs(w => {
            if (!w) return w;
            const gs = groupsOf(w), f = focusOf(w), o = 1 - f;
            if (gs[f].tabs.includes(docId)) return setGroup(w, f, { ...gs[f], active: docId });
            if (gs[o]?.tabs.includes(docId)) return { ...setGroup(w, o, { ...gs[o], active: docId }), focus: o };
            return setGroup(w, f, { tabs: [...gs[f].tabs, docId], active: docId });
        });
    }, []);

    const openAt = useCallback((docId: string, g: number) => {
        setWs(w => {
            if (!w) return w;
            const grp = groupsOf(w)[g];
            if (!grp) return w;
            const n = setGroup(w, g, grp.tabs.includes(docId) ? { ...grp, active: docId } : { tabs: [...grp.tabs, docId], active: docId });
            return focusOf(n) === g ? n : { ...n, focus: g };
        });
    }, []);

    const focusGroup = useCallback((g: number) => {
        setWs(w => w && w.split && focusOf(w) !== g ? { ...w, focus: g } : w);
    }, []);

    const closeMany = useCallback((ids: string[], g?: number) => {
        setWs(w => {
            if (!w) return w;
            let n = w;
            groupsOf(w).forEach((grp, i) => { if (g === undefined || g === i) n = setGroup(n, i, withoutTabs(grp, ids)); });
            return settle(n);
        });
    }, []);

    const close = useCallback((docId: string, g?: number) => closeMany([docId], g), [closeMany]);

    const moveTab = useCallback((id: string, before: string | null, from: number, to: number) => {
        setWs(w => {
            if (!w) return w;
            const gs = groupsOf(w);
            if (from === to) {
                const grp = gs[from];
                if (!grp || id === before) return w;
                const next = withTab(grp, id, before);
                return next.tabs.join("\n") === grp.tabs.join("\n") ? w : setGroup(w, from, { ...grp, tabs: next.tabs });
            }
            if (!gs[from]) return w;
            const n = setGroup(w, from, withoutTabs(gs[from], [id]));
            const target = groupsOf(n)[to] ?? { tabs: [], active: null };
            return settle({ ...setGroup(n, to, withTab(target, id, before)), focus: to });
        });
    }, []);

    const splitTab = useCallback((id: string, dir: SplitDir, move: boolean) => {
        setWs(w => {
            if (!w) return w;
            if (w.split) return w.split.dir === dir ? w : { ...w, split: { ...w.split, dir } };
            const main = groupsOf(w)[0];
            const n = move && main.tabs.length > 1 ? setGroup(w, 0, withoutTabs(main, [id])) : w;
            return { ...n, split: { tabs: [id], active: id, dir, ratio: .5 }, focus: 1 };
        });
    }, []);

    const openBeside = useCallback((docId: string, dir: SplitDir = "row") => {
        setWs(w => {
            if (!w) return w;
            if (!w.split) return { ...w, split: { tabs: [docId], active: docId, dir, ratio: .5 }, focus: 0 };
            const g = 1 - focusOf(w);
            const grp = groupsOf(w)[g];
            return setGroup(w, g, grp.tabs.includes(docId) ? { ...grp, active: docId } : { tabs: [...grp.tabs, docId], active: docId });
        });
    }, []);

    const unsplit = useCallback(() => {
        setWs(w => {
            if (!w?.split) return w;
            const s = w.split;
            return { ...w, tabs: [...w.tabs, ...s.tabs.filter(t => !w.tabs.includes(t))], active: (focusOf(w) === 1 ? s.active : w.active) ?? w.active, split: null, focus: 0 };
        });
    }, []);

    const [tabDrop, setTabDrop] = useState<TabDrop | null>(null);

    const dragTab = useCallback((e: React.PointerEvent, id: string, vertical: boolean, from: number) => {
        if (e.button !== 0) return;
        const sx = e.clientX, sy = e.clientY;
        let on = false;
        let drop: Omit<TabDrop, "drag" | "from"> | null = null;
        const zoneAt = (x: number, y: number, el: HTMLElement | null): DropZone | null => {
            const area = el?.closest("[data-doc-area]") as HTMLElement | null;
            if (!area) return null;
            const g = Number(area.dataset.docArea);
            if (wsRef.current?.split) return g === from ? null : { group: g, kind: "center" };
            const r = area.getBoundingClientRect();
            if (x > r.left + r.width * .6) return { group: g, kind: "right" };
            if (y > r.top + r.height * .6) return { group: g, kind: "down" };
            return null;
        };
        const move = (m: PointerEvent) => {
            if (!on && Math.hypot(m.clientX - sx, m.clientY - sy) < 5) return;
            on = true;
            const el = document.elementFromPoint(m.clientX, m.clientY) as HTMLElement | null;
            const tab = el?.closest("[data-tab-drop]") as HTMLElement | null;
            const bar = el?.closest("[data-tab-zone]") as HTMLElement | null;
            if (tab) {
                const r = tab.getBoundingClientRect();
                drop = { id: tab.dataset.tabDrop!, group: Number(tab.dataset.tabGroup ?? from), after: vertical ? m.clientY > r.top + r.height / 2 : m.clientX > r.left + r.width / 2 };
            } else if (bar) drop = { id: null, group: Number(bar.dataset.tabGroup ?? from), after: true };
            else {
                const zone = zoneAt(m.clientX, m.clientY, el);
                drop = zone ? { id: null, group: zone.group, after: true, zone } : null;
            }
            const next: TabDrop = drop ? { drag: id, from, ...drop } : { drag: id, from, id: "", group: -1, after: false };
            setTabDrop(cur => cur && cur.drag === next.drag && cur.from === next.from && cur.id === next.id && cur.group === next.group && cur.after === next.after
                && cur.zone?.group === next.zone?.group && cur.zone?.kind === next.zone?.kind ? cur : next);
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            setTabDrop(null);
            if (!on) return;
            const swallow = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
            window.addEventListener("click", swallow, { capture: true, once: true });
            setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
            if (!drop) return;
            if (drop.zone) {
                if (drop.zone.kind === "center") moveTab(id, null, from, drop.zone.group);
                else splitTab(id, drop.zone.kind === "right" ? "row" : "column", true);
                return;
            }
            const w = wsRef.current;
            const list = w ? groupsOf(w)[drop.group]?.tabs ?? [] : [];
            let before: string | null = drop.id;
            if (drop.id && drop.after) before = list[list.indexOf(drop.id) + 1] ?? null;
            if (before === id && drop.group === from) return;
            moveTab(id, before === id ? null : before, from, drop.group);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }, [moveTab, splitTab]);

    function dropShadow(id: string, vertical: boolean, group: number) {
        if (!tabDrop || tabDrop.id !== id || tabDrop.group !== group || (tabDrop.drag === id && tabDrop.from === group)) return undefined;
        const w = "2px";
        return vertical ? `inset 0 ${tabDrop.after ? "-" + w : w} 0 var(--stressText)` : `inset ${tabDrop.after ? "-" + w : w} 0 0 var(--stressText)`;
    }

    const toggle = useCallback((id: string) => {
        setWs(w => w && ({ ...w, collapsed: w.collapsed.includes(id) ? w.collapsed.filter(c => c !== id) : [...w.collapsed, id] }));
    }, []);

    const describe = useCallback((docId: string) => {
        if (docId === SETTINGS_DOC) return { title: "Settings" };
        try {
            return type?.describe(data, docId) ?? null;
        } catch {
            return null;
        }
    }, [type, data]);

    const groups = useMemo(() => (ws ? groupsOf(ws) : [{ tabs: [], active: null }]).map(g => {
        const list = g.tabs.map(id => ({ id, info: describe(id) })).filter(t => t.info);
        return { tabs: list, active: list.some(t => t.id === g.active) ? g.active : list[list.length - 1]?.id ?? null };
    }), [ws?.tabs, ws?.active, ws?.split, describe]);
    const focus = Math.min(focusOf(ws), groups.length - 1);
    const tabs = groups[focus].tabs;
    const active = groups[focus].active;
    const groupsKey = groups.map(g => g.tabs.map(t => t.id).join("\n") + "\u0000" + g.active).join("\u0001");

    useEffect(() => {
        if (!ws) return;
        const raw = groupsOf(ws);
        let n = ws;
        groups.forEach((g, i) => {
            const r = raw[i];
            if (!r) return;
            const ids = g.tabs.map(t => t.id);
            const same = ids.length === r.tabs.length && ids.every((x, k) => x === r.tabs[k]);
            if (!same || g.active !== r.active) n = setGroup(n, i, { tabs: same ? r.tabs : ids, active: g.active });
        });
        n = settle(n);
        if (n !== ws) setWs(n);
    }, [groupsKey]);

    useEffect(() => {
        if (ws) forgetTabs(project.id, [...ws.tabs, ...(ws.split?.tabs ?? [])]);
    }, [ws?.tabs, ws?.split?.tabs, project.id]);

    const groupsEl = useRef<HTMLDivElement>(null);
    const mainEl = useRef<HTMLDivElement>(null);
    const [barSlots, setBarSlots] = useState<(HTMLElement | null)[]>([]);
    const slotRefs = useRef<((el: HTMLDivElement | null) => void)[]>([]);
    const slotRef = (gi: number) => slotRefs.current[gi] ??= (el: HTMLDivElement | null) => setBarSlots(s => s[gi] === el ? s : Object.assign([...s], { [gi]: el }));
    const headObserver = useRef<ResizeObserver | null>(null);
    const observed = useRef<{ els: Element[], col: boolean }>({ els: [], col: false });
    const columnSplit = ws?.split?.dir === "column";
    useLayoutEffect(() => {
        const main = mainEl.current;
        if (!main) return;
        const els = [...main.querySelectorAll("[data-group-head], :scope > .dock, :scope > .splitter")];
        const prev = observed.current;
        if (prev.col === columnSplit && prev.els.length === els.length && prev.els.every((e, i) => e === els[i])) return;
        observed.current = { els, col: columnSplit };
        const measure = () => {
            const heads = [...main.querySelectorAll<HTMLElement>("[data-group-head]")];
            const center = main.querySelector<HTMLElement>(":scope > .centerColumn");
            if (!center || !heads.length) return;
            const c = center.getBoundingClientRect();
            const ld = main.querySelector<HTMLElement>(":scope > .dock.left");
            const rd = main.querySelector<HTMLElement>(":scope > .dock.right");
            const set = (k: string, v: number) => main.style.setProperty(k, Math.max(0, Math.round(v)) + "px");
            set("--head-l", heads[0].offsetHeight);
            set("--head-r", (observed.current.col ? heads[0] : heads[heads.length - 1]).offsetHeight);
            set("--dock-l", ld ? c.left - ld.getBoundingClientRect().left : 0);
            set("--dock-r", rd ? rd.getBoundingClientRect().right - c.right : 0);
        };
        headObserver.current?.disconnect();
        const ro = headObserver.current = new ResizeObserver(measure);
        for (const el of els) ro.observe(el);
        measure();
    });
    useEffect(() => () => headObserver.current?.disconnect(), []);
    useEffect(() => {
        const el = groupsEl.current;
        if (!el) return;
        const drop = (e: Event) => {
            const bar = (e.target as HTMLElement).closest?.("[data-tab-zone]") as HTMLElement | null;
            const doc = (e as CustomEvent<{ doc?: string }>).detail?.doc;
            if (bar && doc) openAt(doc, Number(bar.dataset.tabGroup ?? 0));
        };
        el.addEventListener("vmrm-tree-drop", drop);
        return () => el.removeEventListener("vmrm-tree-drop", drop);
    }, [openAt]);

    useEffect(() => listenFileDrops(), []);

    useEffect(() => {
        shared.set("__activeDoc", active);
    }, [active]);

    const [treeTick, setTreeTick] = useState(0);
    const treeData = useRef(data);
    treeData.current = data;
    useEffect(() => {
        const off = type?.watchExplorer?.(() => treeData.current, () => setTreeTick(n => n + 1));
        return () => { if (typeof off === "function") off(); };
    }, [type, project.id]);

    const tree = useMemo(() => {
        try {
            return type?.explorer(data) ?? [];
        } catch (e) {
            showNotice("Explorer: " + errorText(e));
            return [];
        }
    }, [type, data, treeTick]);

    const [search, setSearch] = useState<string | null>(null);
    const searchRef = useRef<HTMLInputElement>(null);
    const words = useMemo(() => (search ?? "").toLowerCase().split(/[\s\\]+/).filter(Boolean), [search]);
    const shown = useMemo(() => words.length ? filterTree(tree, words) : tree, [tree, words]);

    function openSearch() {
        setSearch(s => s ?? "");
        requestAnimationFrame(() => { searchRef.current?.focus(); searchRef.current?.select(); });
    }

    const [renaming, setRenaming] = useState<string | null>(null);
    const ctxRef = useRef<WorkspaceContext<unknown> | null>(null);
    const hostRef = useRef<HostApi | null>(null);

    const extraTools = useStore(pluginAiTools);
    useEffect(() => {
        const names = new Set(HOST_TOOL_NAMES);
        const own = (type?.aiTools ?? []).filter(t => !names.has(t.name) && (names.add(t.name), true));
        const extra = extraTools.filter(t => (!t.projectTypes?.length || t.projectTypes.includes(project.type)) && !names.has(t.name) && (names.add(t.name), true));
        const tools = [...own, ...extra] as typeof own;
        watchMcp();
        registerMcpTools(project.id, project.name, [...HOST_TOOLS, ...tools].map(t => ({
            name: t.name,
            description: t.description,
            inputSchema: { type: "object", properties: t.properties ?? {}, ...(t.required?.length ? { required: t.required } : {}) }
        })));
        setMcpHandler(async (name, args) => {
            if (HOST_TOOL_NAMES.has(name)) return hostRef.current ? callHostTool(() => hostRef.current!, name, args) : textResult("This window is not ready.", true);
            const tool = tools.find(t => t.name === name);
            const c = ctxRef.current;
            if (!tool || !c) return textResult("Unknown tool " + name, true);
            const out = await tool.run(c, args);
            return typeof out === "string" ? textResult(out) : { content: out };
        });
        return () => {
            setMcpHandler(null);
            unregisterMcpTools();
        };
    }, [type, extraTools, project.id, project.name, project.type]);
    const [treeMenu, setTreeMenu] = useState<{ x: number, y: number, items: MenuItem[] } | null>(null);
    const treeRef = useRef<{ menu: TreeHandlers["menu"], commit: TreeHandlers["commit"], move: (id: string, target: string | null) => void, canMove: () => boolean }>({ menu: () => { }, commit: () => { }, move: () => { }, canMove: () => false });
    const treeNode = useRef<string | null>(null);
    const treeHandlers = useMemo<TreeHandlers>(() => ({
        open: (doc: string) => { treeNode.current = doc; open(doc); },
        drag: (e, id, doc, name) => startTreeDrag(e, id, doc, name, { can: () => treeRef.current.canMove(), drop: t => treeRef.current.move(id, t) }),
        menu: (e, id) => { treeNode.current = id; treeRef.current.menu(e, id); },
        commit: (id, name) => treeRef.current.commit(id, name)
    }), [open]);

    const dropPanel = useCallback((id: string, target: DropTarget) => {
        setWs(w => w && movePanel(w, defs, id, target.dock, target.before));
    }, [defs]);
    const { drag, target, begin } = usePanelDrag(dropPanel);
    const keyRef = useRef<(e: KeyboardEvent) => void>(() => { });
    const bindingRef = useRef<(binding: string, code?: string) => boolean>(() => false);
    const hold = useMemo(createHold, []);
    const forwarded = useRef<string | null>(null);
    const runRef = useRef<(c: Command<unknown>) => void>(() => { });
    const togglePanelRef = useRef<(d: PanelDef) => void>(() => { });

    useEffect(() => {
        const handler = (e: KeyboardEvent) => keyRef.current(e);
        const up = (e: KeyboardEvent) => {
            hold.release(e.code);
            if (forwarded.current !== e.code) return;
            forwarded.current = null;
            emitEvent(EVENTS.keyForward, { project: project.id, binding: "", from: getCurrentWindow().label, code: e.code, up: true }).catch(() => { });
        };
        const blur = () => { hold.release(); };
        window.addEventListener("keydown", handler);
        window.addEventListener("keyup", up);
        window.addEventListener("blur", blur);
        const label = getCurrentWindow().label;
        const off = onEvent<{ project: string, binding: string, from: string, code?: string, up?: boolean }>(EVENTS.keyForward, p => {
            if (p.project !== project.id || p.from === label) return;
            if (p.up) hold.release(p.code);
            else bindingRef.current(p.binding, p.code);
        });
        return () => {
            window.removeEventListener("keydown", handler);
            window.removeEventListener("keyup", up);
            window.removeEventListener("blur", blur);
            off.then(f => f());
            hold.release();
        };
    }, [project.id]);

    async function rename() {
        const trimmed = name.trim();
        if (!trimmed || trimmed === project.name) {
            setName(project.name);
            return;
        }
        try {
            await saveProject(project.id, { name: trimmed });
            await getCurrentWindow().setTitle(trimmed + " - VMRM");
        } catch (e) {
            showNotice("Project could not be renamed: " + errorText(e));
        }
    }

    if (!type) {
        return <div className="centerMessage dangerText"><Icons.warning size={24} /><div className="small">{project.type}</div></div>;
    }

    const ctx: WorkspaceContext<unknown> = { project: info, data, setData, open, openBeside, close, activeDoc: active, shared, save: flush };
    ctx.services = type.services?.(ctx);
    const settingsTabs = [
        SETTINGS_TABS[0],
        ...(type.settings ?? []).map(s => ({ id: "plugin:" + s.id, title: tr(type.plugin, s.title) })),
        ...SETTINGS_TABS.slice(1)
    ];
    ctxRef.current = ctx;
    const Doc = type.Document;
    const barLook = useSurfaceLook("bar", { fill: "var(--paint-tabs, var(--glass-sub))" });
    const menuLook = useSurfaceLook("menu", { float: true, fill: "var(--subSubBackground)" });

    function findNode(nodes: TreeNode[], id: string): TreeNode | null {
        for (const n of nodes) {
            if (n.id === id) return n;
            const c = n.children && findNode(n.children, id);
            if (c) return c;
        }
        return null;
    }

    treeRef.current.menu = (e, id) => {
        e.preventDefault();
        e.stopPropagation();
        if (!type.treeMenu) return;
        const node = id ? findNode(tree, id) : null;
        try {
            const items = type.treeMenu(ctx, node, { rename: nodeId => setRenaming(nodeId) });
            if (items.length) setTreeMenu({ x: e.clientX, y: e.clientY, items: items.map(i => i.separator ? i : { ...i, label: tr(type.plugin, i.label) }) });
        } catch (err) {
            showNotice(errorText(err));
        }
    };

    treeRef.current.canMove = () => !!type.moveNode;
    treeRef.current.move = (id, target) => {
        if (!type.moveNode) return;
        const node = findNode(tree, id);
        const to = target ? findNode(tree, target) : null;
        if (!node || (target && !to)) return;
        try {
            const err = type.moveNode(ctx, node, to);
            if (err) showNotice(err);
        } catch (e) {
            showNotice(errorText(e));
        }
    };

    treeRef.current.commit = (id, name) => {
        setRenaming(null);
        const node = findNode(tree, id);
        if (!node || name === null || !type.renameNode) return;
        const v = name.trim();
        if (!v || v === (node.renameValue ?? node.name)) return;
        try {
            const err = type.renameNode(ctx, node, v);
            if (err) showNotice(err);
        } catch (e) {
            showNotice(errorText(e));
        }
    };

    function checked(command: Command<unknown>) {
        try {
            return !!command.checked?.(ctx);
        } catch {
            return false;
        }
    }

    function enabled(command: Command<unknown>) {
        try {
            return !command.enabled || command.enabled(ctx);
        } catch {
            return false;
        }
    }

    async function run(command: Command<unknown>) {
        if (!enabled(command)) return;
        try {
            await command.run(ctx);
        } catch (e) {
            showNotice(command.title + ": " + errorText(e));
        }
    }

    function applies(def: PanelDef) {
        try {
            return !def.when || def.when(data, active);
        } catch {
            return false;
        }
    }

    function inDock(side: PanelDock) {
        if (!ws) return [];
        return defs
            .filter(d => panelState(ws, defs, d.id).dock === side && !panelState(ws, defs, d.id).hidden && applies(d))
            .sort((a, b) => panelState(ws, defs, a.id).order - panelState(ws, defs, b.id).order);
    }

    function resizePanels(e: React.PointerEvent, a: PanelDef, b: PanelDef) {
        e.preventDefault();
        e.stopPropagation();
        const ea = document.querySelector(`[data-panel="${a.id}"]`) as HTMLElement | null;
        const eb = document.querySelector(`[data-panel="${b.id}"]`) as HTMLElement | null;
        if (!ea || !eb || !ws) return;
        const ha = ea.getBoundingClientRect().height, hb = eb.getBoundingClientRect().height;
        const ga = panelState(ws, defs, a.id).grow ?? 1, gb = panelState(ws, defs, b.id).grow ?? 1;
        const total = ha + hb, weight = ga + gb, sy = e.clientY, min = 60;
        const move = (m: PointerEvent) => {
            const na = Math.max(min, Math.min(total - min, ha + m.clientY - sy));
            const wa = weight * na / total;
            setWs(w => w && ({ ...w, panels: { ...w.panels, [a.id]: { ...panelState(w, defs, a.id), grow: wa }, [b.id]: { ...panelState(w, defs, b.id), grow: weight - wa } } }));
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            document.body.style.cursor = "";
        };
        document.body.style.cursor = "row-resize";
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }

    function patchPanel(id: string, patch: Partial<WorkspaceStatePanel>) {
        setWs(w => w && ({ ...w, panels: { ...w.panels, [id]: { ...panelState(w, defs, id), ...patch } } }));
    }

    async function popOut(def: PanelDef) {
        if (!ws) return;
        const s = panelState(ws, defs, def.id);
        if (s.dock === "window") return;
        try {
            await openPanelWindow(project.id, def.id, def.title, typeof def.popOut === "object" ? def.popOut : undefined);
            patchPanel(def.id, { dock: "window", prev: s.dock });
        } catch (e) {
            showNotice(def.title + ": " + errorText(e));
        }
    }

    function resize(side: keyof WorkspaceState["sizes"], size: number) {
        setWs(w => w && ({ ...w, sizes: { ...w.sizes, [side]: size } }));
    }

    const dragging = !!drag?.active;

    async function togglePanel(def: PanelDef) {
        if (!ws) return;
        const s = panelState(ws, defs, def.id);
        if (s.dock === "window") {
            await destroyPanelWindow(project.id, def.id).catch(() => { });
            patchPanel(def.id, { dock: s.prev ?? def.dock, prev: undefined, hidden: true });
            return;
        }
        patchPanel(def.id, { hidden: !s.hidden });
    }

    const keysOf = (id: string) => actionKeys(id).map(displayBinding).join(" / ") || undefined;

    function resetLayout() {
        for (const [id, s] of Object.entries(ws?.panels ?? {})) if (s.dock === "window") destroyPanelWindow(project.id, id).catch(() => { });
        setWs(w => w && ({ ...w, panels: {}, sizes: { ...DEFAULT_SIZES } }));
    }

    function cycleTab(step: number) {
        if (!tabs.length) return;
        const i = tabs.findIndex(t => t.id === active);
        openAt(tabs[(i + step + tabs.length) % tabs.length].id, focus);
    }

    function listAnchor(g: number) {
        const r = (document.querySelector(`[data-tab-list-button="${g}"]`) as HTMLElement | null)?.getBoundingClientRect();
        return r ? { rect: r, group: g } : null;
    }

    function tabActions(id: string | null, g: number): Record<string, () => void> {
        const ids = groups[g]?.tabs.map(t => t.id) ?? [];
        const i = id ? ids.indexOf(id) : -1;
        return {
            "vmrm.tab.close": () => { if (id) close(id, g); },
            "vmrm.tab.closeOthers": () => { if (id) closeMany(ids.filter(x => x !== id), g); },
            "vmrm.tab.closeRight": () => { if (i >= 0) closeMany(ids.slice(i + 1), g); },
            "vmrm.tab.closeAll": () => closeMany(ids, g),
            "vmrm.tab.list": () => setTabList(l => l ? null : listAnchor(g)),
            "vmrm.tab.splitRight": () => { if (id) splitTab(id, "row", false); },
            "vmrm.tab.splitDown": () => { if (id) splitTab(id, "column", false); },
            "vmrm.tab.moveOther": () => { if (!id) return; if (ws?.split) moveTab(id, null, g, 1 - g); else splitTab(id, "row", true); },
            "vmrm.tab.unsplit": unsplit,
            "vmrm.tab.focusOther": () => focusGroup(1 - focus)
        };
    }

    function hostActions(): Record<string, () => void> {
        return {
            ...tabActions(active, focus),
            "vmrm.tab.next": () => cycleTab(1),
            "vmrm.tab.prev": () => cycleTab(-1),
            "vmrm.layout.reset": resetLayout,
            "vmrm.settings.open": () => open(SETTINGS_DOC),
            "vmrm.window.close": () => { getCurrentWindow().close(); },
            "vmrm.tree.search": openSearch,
            ...Object.fromEntries((["open", "new", "newFolder", "rename", "duplicate", "delete", "import", "reveal"] as const).map(k => ["vmrm.tree." + k, () => runTreeKey(k)]))
        };
    }

    function runTreeKey(key: string) {
        if (!type?.treeMenu) return;
        const id = treeNode.current && findNode(tree, treeNode.current) ? treeNode.current : active;
        const node = id ? findNode(tree, id) : null;
        try {
            const item = type.treeMenu(ctx, node, { rename: nodeId => setRenaming(nodeId) }).find(i => !i.separator && i.key === key);
            if (item && !item.separator && !item.disabled) item.run();
        } catch (err) {
            showNotice(errorText(err));
        }
    }

    function commandItems(menu: string): MenuItem[] {
        return (type!.commands ?? [])
            .filter(c => (c.menu ?? "File") === menu)
            .map(c => ({ label: tr(type!.plugin, c.title), shortcut: commandKeys(type!.plugin, c.id, c.shortcut).map(displayBinding).join(" / ") || undefined, disabled: !enabled(c), checked: checked(c), run: () => { run(c); } }));
    }

    const extraMenus = [...new Set((type.commands ?? []).map(c => c.menu ?? "File"))].filter(m => !["File", "Edit", "View", "Settings"].includes(m));
    const settingsItems = commandItems("Settings");
    const buildMenus = (): Menu[] => [
        { name: "File", items: [...commandItems("File"), { separator: true }, { label: "Close", shortcut: keysOf("vmrm.window.close"), run: () => { getCurrentWindow().close(); } }, { label: "Exit", run: () => { exitApp(); } }] },
        { name: "Edit", items: commandItems("Edit") },
        ...extraMenus.map(m => ({ name: m, label: tr(type!.plugin, m), items: commandItems(m) })),
        { name: "View", items: [
            ...commandItems("View"),
            ...(commandItems("View").length ? [{ separator: true } as MenuItem] : []),
            ...defs.map((d): MenuItem => {
                const s = ws ? panelState(ws, defs, d.id) : null;
                return { label: d.title, shortcut: keysOf(panelKeyId(type!.plugin, d.id)), checked: !!s && !s.hidden, run: () => { togglePanel(d); } };
            }),
            ...panes.map((p): MenuItem => ({ label: tr(type!.plugin, p.title), shortcut: keysOf(paneKeyId(type!.plugin, p.id)), checked: ws?.pane === p.id, run: () => togglePane(p.id) })),
            { separator: true },
            { label: "Reset Layout", shortcut: keysOf("vmrm.layout.reset"), run: resetLayout }
        ] },
        { name: "Settings", items: [{ label: "Preferences", shortcut: keysOf("vmrm.settings.open"), run: () => open(SETTINGS_DOC) }, ...(settingsItems.length ? [{ separator: true } as MenuItem, ...settingsItems] : [])] }
    ];
    const visibleMenus = () => buildMenus().filter(m => m.items.some(i => !i.separator));

    function tabMenuItems(id: string, g: number): MenuItem[] {
        const ids = groups[g]?.tabs.map(t => t.id) ?? [];
        const i = ids.indexOf(id);
        const a = tabActions(id, g);
        const split = ws?.split ?? null;
        const other = groups[1 - g];
        return [
            { label: "Close", shortcut: keysOf("vmrm.tab.close"), run: a["vmrm.tab.close"] },
            { label: "Close Others", shortcut: keysOf("vmrm.tab.closeOthers"), disabled: ids.length < 2, run: a["vmrm.tab.closeOthers"] },
            { label: "Close To The Right", shortcut: keysOf("vmrm.tab.closeRight"), disabled: i < 0 || i === ids.length - 1, run: a["vmrm.tab.closeRight"] },
            { separator: true },
            { label: "Close All", shortcut: keysOf("vmrm.tab.closeAll"), run: a["vmrm.tab.closeAll"] },
            { separator: true },
            { label: "Split Right", shortcut: keysOf("vmrm.tab.splitRight"), checked: split?.dir === "row", run: a["vmrm.tab.splitRight"] },
            { label: "Split Down", shortcut: keysOf("vmrm.tab.splitDown"), checked: split?.dir === "column", run: a["vmrm.tab.splitDown"] },
            ...(split ? [
                { label: "Move To Other Side", shortcut: keysOf("vmrm.tab.moveOther"), run: a["vmrm.tab.moveOther"] },
                { label: "Open On Other Side", disabled: !!other?.tabs.some(t => t.id === id), run: () => openAt(id, 1 - g) },
                { label: "Unsplit", shortcut: keysOf("vmrm.tab.unsplit"), run: unsplit }
            ] : [
                { label: "Move Right", shortcut: keysOf("vmrm.tab.moveOther"), disabled: ids.length < 2, run: () => splitTab(id, "row", true) },
                { label: "Move Down", disabled: ids.length < 2, run: () => splitTab(id, "column", true) }
            ])
        ];
    }

    function resizeSplit(e: React.PointerEvent) {
        e.preventDefault();
        const box = groupsEl.current?.getBoundingClientRect();
        if (!box || !ws?.split) return;
        const column = ws.split.dir === "column";
        const move = (m: PointerEvent) => {
            const r = column ? (m.clientY - box.top) / box.height : (m.clientX - box.left) / box.width;
            const ratio = Math.max(.15, Math.min(.85, r));
            setWs(w => w?.split ? { ...w, split: { ...w.split, ratio } } : w);
        };
        const up = () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            document.body.style.cursor = "";
        };
        document.body.style.cursor = column ? "row-resize" : "col-resize";
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }

    function docView(g: number, docId: string | null) {
        if (docId === SETTINGS_DOC) return (
            <div className="settingsDoc">
                <div className="settingsNav">
                    {settingsTabs.map(t => (
                        <div key={t.id} className={"settingsNavItem" + (settingsTab === t.id ? " chosen" : "")} data-settings-nav={t.id} onClick={() => setSettingsTab(t.id)}>{t.title}{t.id === "theme" && <ThemeEditMark />}</div>
                    ))}
                </div>
                <div className="page" style={{ overflowY: "auto", height: "100%", flex: 1, width: "auto" }} data-settings-tab={settingsTab}>
                    {(type!.settings ?? []).filter(section => "plugin:" + section.id === settingsTab).map(section => (
                        <div key={section.id} data-settings={section.id}>
                            <div className="pageBar">{tr(type!.plugin, section.title)}</div>
                            <ErrorBoundary resetKey={section.id}>
                                <section.Component {...ctx} />
                            </ErrorBoundary>
                        </div>
                    ))}
                    {SETTINGS_TABS.some(t => t.id === settingsTab) && <SettingsSection tab={settingsTab as SettingsTab} />}
                </div>
            </div>
        );
        if (docId) return (
            <ErrorBoundary resetKey={docId}>
                <Doc key={docId} {...ctx} docId={docId} focused={g === focus} memory={tabMemory(project.id, docId)} barSlot={barSlots[g] ?? null} />
            </ErrorBoundary>
        );
        return ws && <div className="centerMessage">No open files.</div>;
    }

    runRef.current = c => { run(c); };
    togglePanelRef.current = d => { togglePanel(d); };
    bindingRef.current = (binding: string, code?: string) => {
        const c = (type.commands ?? []).find(c => matchesBinding(commandKeys(type.plugin, c.id, c.shortcut), binding) && enabled(c));
        if (c) {
            run(c);
            if (code && c.checked && keyMode(commandKeyId(type.plugin, c.id), binding) === "hold") hold.start(code, () => runRef.current(c));
            return true;
        }
        const host = Object.entries(hostActions()).find(([id]) => matchesBinding(actionKeys(id), binding));
        if (host) { host[1](); return true; }
        const sp = (type.panes ?? []).find(p => matchesBinding(actionKeys(paneKeyId(type.plugin, p.id)), binding));
        if (sp) { togglePane(sp.id); return true; }
        const d = defs.find(d => matchesBinding(actionKeys(panelKeyId(type.plugin, d.id)), binding));
        if (d) {
            togglePanel(d);
            if (code && keyMode(panelKeyId(type.plugin, d.id), binding) === "hold") hold.start(code, () => togglePanelRef.current(d));
            return true;
        }
        return runHandlers(binding, hold, code);
    };

    keyRef.current = (e: KeyboardEvent) => {
        if (hold.repeating(e)) { e.preventDefault(); return; }
        if (typing(e)) return;
        const binding = eventBinding(e);
        if (!binding) return;
        if (bindingRef.current(binding, e.code)) { e.preventDefault(); return; }
        if (allKeyActions().some(a => !a.fixed && matchesBinding(actionKeys(a.id), binding))) {
            emitEvent(EVENTS.keyForward, { project: project.id, binding, from: getCurrentWindow().label, code: e.code }).catch(() => { });
            forwarded.current = e.code;
        }
    };

    function dock(side: PanelDock) {
        const list = inDock(side);
        return (
            <DockArea side={side} size={ws?.sizes[side] ?? 200} show={list.length > 0} dragging={dragging} target={target}>
                {list.map((def, i) => {
                    const next = list[i + 1];
                    const sizable = side !== "bottom" && next && !panelState(ws!, defs, def.id).collapsed && !panelState(ws!, defs, next.id).collapsed;
                    return (
                    <PanelFrame key={def.id} def={def} state={panelState(ws!, defs, def.id)} dock={side} ctx={ctx}
                        onResize={sizable ? e => resizePanels(e, def, next) : undefined}
                        highlight={target?.dock === side && target.before === def.id}
                        onHeaderDown={e => begin(e, def.id, def.title)}
                        onToggle={() => patchPanel(def.id, { collapsed: !panelState(ws!, defs, def.id).collapsed })}
                        onPopOut={() => popOut(def)} />
                    );
                })}
            </DockArea>
        );
    }

    const panes = (type.panes ?? []).filter(p => { try { return !p.when || p.when(data); } catch { return false; } });
    const pane = panes.find(p => p.id === ws?.pane) ?? null;
    const togglePane = (id: string) => setWs(w => w && ({ ...w, pane: w.pane === id ? null : id }));

    hostRef.current = {
        actions: () => {
            const host = hostActions();
            const out: HostAction[] = [];
            for (const a of allKeyActions()) {
                if (a.fixed) continue;
                const base = { id: a.id, title: a.title, context: a.context ?? "Project", section: a.section, keys: actionKeys(a.id).map(displayBinding) };
                const c = (type.commands ?? []).find(c => commandKeyId(type.plugin, c.id) === a.id);
                const p = (type.panes ?? []).find(p => paneKeyId(type.plugin, p.id) === a.id);
                const d = defs.find(d => panelKeyId(type.plugin, d.id) === a.id);
                if (c) out.push({ ...base, kind: "command", ready: enabled(c), ...(c.checked ? { on: checked(c) } : {}) });
                else if (host[a.id]) out.push({ ...base, kind: "host", ready: true });
                else if (p) out.push({ ...base, kind: "pane", ready: panes.includes(p), on: ws?.pane === p.id });
                else if (d) out.push({ ...base, kind: "panel", ready: applies(d), on: !!ws && !panelState(ws, defs, d.id).hidden });
                else if (a.id.includes(".command.") || a.id.startsWith("vmrm.panel.") || a.id.startsWith("vmrm.pane.")) continue;
                else out.push({ ...base, kind: "action", ready: !!handlerOf(a.id)?.ready });
            }
            return out;
        },
        run: async id => {
            const c = (type.commands ?? []).find(c => commandKeyId(type.plugin, c.id) === id);
            if (c) {
                if (!enabled(c)) return id + " cannot run now.";
                await run(c);
                return null;
            }
            const host = hostActions()[id];
            if (host) { host(); return null; }
            const p = (type.panes ?? []).find(p => paneKeyId(type.plugin, p.id) === id);
            if (p) { togglePane(p.id); return null; }
            const d = defs.find(d => panelKeyId(type.plugin, d.id) === id);
            if (d) { await togglePanel(d); return null; }
            const h = handlerOf(id);
            if (!h) return allKeyActions().some(a => a.id === id) ? id + " is not available here. Open a document or panel that has it." : "No action " + id + ". Call list_actions.";
            if (!h.ready) return id + " cannot run now.";
            h.run();
            return null;
        },
        tree: () => tree,
        describe: doc => {
            try {
                return doc === SETTINGS_DOC ? "Preferences" : type.describe(data, doc)?.title ?? null;
            } catch {
                return null;
            }
        },
        open: doc => open(doc),
        close: doc => close(doc),
        state: () => ({
            project: project.name,
            type: project.type,
            active,
            tabs: groups.map(g => g.tabs.map(t => ({ doc: t.id, title: t.info?.title }))),
            focusedGroup: focus,
            panels: defs.map(d => ({ id: d.id, title: (type.panels ?? []).find(p => p.id === d.id)?.title ?? d.title, shown: !!ws && !panelState(ws, defs, d.id).hidden && applies(d), dock: ws ? panelState(ws, defs, d.id).dock : d.dock })),
            pane: ws?.pane ?? null,
            panes: panes.map(p => p.id),
            unsaved: !!(data as { unsaved?: boolean } | null)?.unsaved
        }),
        menu: node => {
            if (!type.treeMenu) return "This project has no explorer menu.";
            const n = node ? findNode(tree, node) : null;
            if (node && !n) return "No node " + node;
            treeNode.current = node;
            return type.treeMenu(ctx, n, { rename: id => setRenaming(id) });
        },
        rename: (node, name) => {
            const n = findNode(tree, node);
            if (!n) return "No node " + node;
            if (!type.renameNode) return "Nodes cannot be renamed here.";
            const v = name.trim();
            if (!v) return "The name is empty.";
            try {
                return type.renameNode(ctx, n, v) || null;
            } catch (e) {
                return errorText(e);
            }
        },
        move: (node, target) => {
            const n = findNode(tree, node);
            const t = target ? findNode(tree, target) : null;
            if (!n) return "No node " + node;
            if (target && !t) return "No node " + target;
            if (!type.moveNode) return "Nodes cannot be moved here.";
            try {
                return type.moveNode(ctx, n, t) || null;
            } catch (e) {
                return errorText(e);
            }
        }
    };
    const showBar = (type.commands ?? []).some(c => c.icon && c.place !== "status") || panes.length > 0;

    const fadeOf = (side: PanelDock) => {
        const ops = inDock(side).flatMap(d => { const l = resolveLook(looks, d.id); return l ? [lineOpacity(l)] : []; });
        return ops.length ? Math.min(...ops) : undefined;
    };
    const left = inDock("left").length > 0;
    const right = inDock("right").length > 0;
    const bottom = inDock("bottom").length > 0;

    return (
        <div className={"workspace" + (dragging ? " draggingPanel" : "")}>
            <MenuBar build={visibleMenus} />
            <div className="workspaceMain" ref={mainEl}>
                {!type.noExplorer && <div className="explorer" style={ws ? { width: ws.sizes.explorer } : undefined}>
                    <div className="explorerHead">
                        <span className="projectIcon" data-project-icon>
                            {(() => { let own: string | undefined; try { own = type.projectIcon?.(data); } catch { } return own ? <TypeIcon icon={own} size={20} big={32} /> : <TypeIcon icon={type.icon} name={typeIconName(type)} size={20} big={32} />; })()}
                        </span>
                        <input className="projectNameInput" value={name} spellCheck={false}
                            onChange={e => setName(e.target.value)} onBlur={rename}
                            onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
                    </div>
                    {showBar && (
                        <div className="commandBar">
                            {[...(type.commands ?? []).filter(c => c.icon && c.label && c.place !== "status"), ...(type.commands ?? []).filter(c => c.icon && !c.label && c.place !== "status")].map(c => {
                                let hot = false;
                                try { hot = !!c.attention?.(ctx); } catch { }
                                const on = enabled(c);
                                return (
                                    <div key={c.id} className={"barButton command" + (c.label ? " labeled" : "") + (on ? "" : " disabled")} title={tr(type.plugin, c.title)} data-command={c.id} data-attention={c.attention ? hot : undefined} data-disabled={!on || undefined} onClick={on ? () => run(c) : undefined}>
                                        <PluginIcon icon={c.icon!} size={13} />
                                        {c.label && <span>{tr(type.plugin, c.label)}</span>}
                                        {c.attention && <span className={"attentionDot" + (hot ? " hot" : "")} />}
                                    </div>
                                );
                            })}
                            {panes.map(p => {
                                const k = keysOf(paneKeyId(type.plugin, p.id));
                                return (
                                    <div key={p.id} className={"barButton command paneButton" + (ws?.pane === p.id ? " chosen" : "")} title={tr(type.plugin, p.title) + (k ? " (" + k + ")" : "")} data-pane-button={p.id} onClick={() => togglePane(p.id)}>
                                        <PluginIcon icon={p.icon} size={13} />
                                    </div>
                                );
                            })}
                        </div>
                    )}
                    {search !== null && (
                        <div className="treeSearch">
                            <Icons.search size={11} />
                            <input ref={searchRef} value={search} spellCheck={false} data-tree-search
                                onChange={e => setSearch(e.target.value)}
                                onKeyDown={e => {
                                    if (matches(actionKeys("vmrm.tree.search"), e.nativeEvent)) { e.preventDefault(); e.currentTarget.select(); }
                                    else if (e.key === "Escape") { e.preventDefault(); setSearch(null); }
                                    else if (e.key === "Enter") { const d = firstDoc(shown); if (d) treeHandlers.open(d); }
                                }} />
                            <span className="treeSearchClose" title="Close" onClick={() => setSearch(null)}><Icons.close size={10} /></span>
                        </div>
                    )}
                    <div className="treeScroll" onContextMenu={e => treeHandlers.menu(e, null)}>
                        <Tree nodes={shown} depth={0} active={active} collapsed={words.length ? new Set() : new Set(ws?.collapsed ?? [])} toggle={toggle} renaming={renaming} hl={words.join(" ")} h={treeHandlers} />
                        {words.length > 0 && !shown.length && <div className="treeEmpty dim small">0</div>}
                    </div>
                </div>}
                {ws && !type.noExplorer && <Splitter side="left" name="explorer"size={ws.sizes.explorer} onResize={s => resize("explorer", s)} />}
                {pane && ws && (
                    <div className="sidePane" data-side-pane={pane.id} style={{ width: ws.sizes.pane }}>
                        <div className="panelHead">
                            <PluginIcon icon={pane.icon} size={11} />
                            <span className="panelTitle">{tr(type.plugin, pane.title)}</span>
                            <span className="panelHeadButtons">
                                <span className="panelHeadButton" title="Close" data-side-pane-close onClick={() => togglePane(pane.id)}><Icons.close size={10} /></span>
                            </span>
                        </div>
                        <div className="sidePaneBody">
                            <ErrorBoundary resetKey={pane.id}>
                                <pane.Component {...ctx} close={() => togglePane(pane.id)} />
                            </ErrorBoundary>
                        </div>
                    </div>
                )}
                {pane && ws && <Splitter side="left" name="pane" size={ws.sizes.pane} onResize={s => resize("pane", s)} />}
                {dock("left")}
                {left && ws && <Splitter side="left" size={ws.sizes.left} fade={fadeOf("left")} onResize={s => resize("left", s)} />}
                <div className="centerColumn">
                    <div className="editorColumn">
                        <div ref={groupsEl} className={"editorGroups" + (ws?.split?.dir === "column" ? " column" : "")}>
                            {groups.map((g, gi) => {
                                const many = groups.length > 1;
                                const ratio = ws?.split?.ratio ?? .5;
                                const last = gi === groups.length - 1;
                                const splitKey = keysOf(ws?.split ? "vmrm.tab.unsplit" : "vmrm.tab.splitRight");
                                const extendR = columnSplit ? gi === 0 : last;
                                return (
                                    <Fragment key={gi}>
                                        {gi === 1 && <div className={"splitter " + (ws?.split?.dir === "column" ? "horizontal" : "vertical")} data-group-splitter onPointerDown={resizeSplit} />}
                                        <div className={"editorGroup" + (many && gi === focus ? " focused" : "")} data-doc-group={gi} data-focused={gi === focus || undefined}
                                            style={{ flex: many ? `${gi === 0 ? ratio : 1 - ratio} 1 0` : "1 1 0" }}
                                            onPointerDownCapture={e => { if (gi !== focus && !(e.target as Element).closest?.("[data-keep-focus]")) focusGroup(gi); }}>
                                            <div className={"groupHead" + (gi === 0 ? " extendL" : "") + (extendR ? " extendR" : "") + (barLook ? " " + barLook.className : "")} style={barLook?.style} data-group-head={gi}>
                                            {barLook?.layers}
                                            <div className="tabRow">
                                                <div className="tabBar" data-tab-zone data-tab-group={gi}>
                                                    {g.tabs.map(t => (
                                                        <div key={t.id} className={"tab" + (t.id === g.active ? " chosen" : "") + (tabDrop?.drag === t.id && tabDrop.from === gi ? " dragging" : "")} data-tab={t.id} data-tab-drop={t.id} data-tab-group={gi}
                                                            style={{ boxShadow: [dropShadow(t.id, false, gi), t.id === g.active ? (gi === focus ? "inset 0 2px 0 var(--chosenWindowButtonBackground)" : "none") : null].filter(Boolean).join(", ") || undefined }}
                                                            onPointerDown={e => dragTab(e, t.id, false, gi)}
                                                            onClick={() => openAt(t.id, gi)} onAuxClick={e => e.button === 1 && close(t.id, gi)}
                                                            onContextMenu={e => { e.preventDefault(); setTabMenu({ id: t.id, group: gi, x: e.clientX, y: e.clientY }); }}>
                                                            {t.info!.icon && <img className="nodeIcon" src={docIcon(t.info!.icon)} draggable={false} />}
                                                            <span>{t.info!.title}</span>
                                                            <span className="tabClose" title="Close" onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); close(t.id, gi); }}><Icons.close size={10} /></span>
                                                        </div>
                                                    ))}
                                                </div>
                                                {last && (many || !!g.active) && (
                                                    <div className={"tabListButton" + (many ? " open" : "")} title={(many ? "Unsplit" : "Split Right") + (splitKey ? " (" + splitKey + ")" : "")} data-split-button
                                                        onPointerDown={e => e.stopPropagation()}
                                                        onClick={() => { if (many) unsplit(); else if (g.active) splitTab(g.active, "row", false); }}>
                                                        <Icons.columns size={13} style={ws?.split?.dir === "column" ? { transform: "rotate(90deg)" } : undefined} />
                                                    </div>
                                                )}
                                                {g.tabs.length > 0 && (
                                                    <div className={"tabListButton" + (tabList?.group === gi ? " open" : "")} title={"Tab List" + (keysOf("vmrm.tab.list") ? " (" + keysOf("vmrm.tab.list") + ")" : "")} data-tab-list-button={gi}
                                                        onPointerDown={e => e.stopPropagation()}
                                                        onClick={e => setTabList(tabList?.group === gi ? null : { rect: e.currentTarget.getBoundingClientRect(), group: gi })}>
                                                        <Icons.ellipsis size={13} />
                                                    </div>
                                                )}
                                            </div>
                                            <div className="docBar" ref={slotRef(gi)} data-doc-bar-slot={gi} />
                                            </div>
                                            <div className="documentArea" data-doc-area={gi}>
                                                {docView(gi, g.active)}
                                                {tabDrop?.zone?.group === gi && <div className={"tabDropZone " + tabDrop.zone.kind} data-drop-zone={tabDrop.zone.kind} />}
                                            </div>
                                        </div>
                                    </Fragment>
                                );
                            })}
                        </div>
                    </div>
                    {bottom && ws && <Splitter side="bottom" size={ws.sizes.bottom} fade={fadeOf("bottom")} onResize={s => resize("bottom", s)} />}
                    {dock("bottom")}
                </div>
                {right && ws && <Splitter side="right" size={ws.sizes.right} fade={fadeOf("right")} onResize={s => resize("right", s)} />}
                {dock("right")}
            </div>
            <div className="statusBar">
                <span>{[type.group, type.name].filter(Boolean).map(x => tr(type.plugin, x!)).join(" · ")}</span>
                <span className="statusRight">
                    {(type.commands ?? []).filter(c => c.place === "status").map(c => {
                        const on = checked(c);
                        const ok = enabled(c);
                        return (
                            <span key={c.id} className={"statusCommand" + (on ? " on" : "") + (ok ? "" : " disabled")} title={tr(type.plugin, c.title)} data-command={c.id} data-checked={on || undefined} onClick={ok ? () => run(c) : undefined}>
                                {c.icon && <PluginIcon icon={c.icon} size={11} />}
                                {c.label ? tr(type.plugin, c.label) : c.icon ? null : tr(type.plugin, c.title)}
                            </span>
                        );
                    })}
                    <Fps />
                    {saveState !== "idle" && (
                        <span className={"saveState " + saveState}>
                            {saveState === "error" ? <Icons.warning size={11} /> : saveState === "saved" ? <Icons.check size={11} /> : <Icons.save size={11} />}
                            {saveState === "error" ? "Not saved" : saveState === "saved" ? "Saved" : "Saving"}
                        </span>
                    )}
                </span>
            </div>
            {treeMenu && (
                <ContextMenu x={treeMenu.x} y={treeMenu.y} onClose={() => setTreeMenu(null)} items={treeMenu.items} />
            )}
            {tabMenu && (
                <ContextMenu x={tabMenu.x} y={tabMenu.y} onClose={() => setTabMenu(null)} items={tabMenuItems(tabMenu.id, tabMenu.group)} />
            )}
            {tabList && (groups[tabList.group]?.tabs.length ?? 0) > 0 && (
                <div className={"menuDrop contextMenu tabList" + (menuLook ? " " + menuLook.className : "")} data-tab-list data-tab-zone data-tab-group={tabList.group} style={{ position: "fixed", top: tabList.rect.bottom, left: "auto", right: Math.max(0, window.innerWidth - tabList.rect.right), ...menuLook?.style }}>
                    {menuLook?.layers}
                    {groups[tabList.group].tabs.map(t => (
                        <div key={t.id} className={"tabListItem" + (t.id === groups[tabList.group].active ? " chosen" : "") + (tabDrop?.drag === t.id && tabDrop.from === tabList.group ? " dragging" : "")} data-tab-item={t.id} data-tab-drop={t.id} data-tab-group={tabList.group}
                            style={{ boxShadow: dropShadow(t.id, true, tabList.group) }}
                            onPointerDown={e => dragTab(e, t.id, true, tabList.group)}
                            onClick={() => { openAt(t.id, tabList.group); setTabList(null); }}
                            onAuxClick={e => e.button === 1 && close(t.id, tabList.group)}>
                            {t.info!.icon ? <img className="nodeIcon" src={docIcon(t.info!.icon)} draggable={false} /> : <span className="nodeIcon" />}
                            <span className="tabListTitle">{t.info!.title}</span>
                            <span className="tabClose" title="Close" onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); close(t.id, tabList.group); }}><Icons.close size={10} /></span>
                        </div>
                    ))}
                </div>
            )}
            {message && <div className={"notice " + message.kind} onClick={() => notice.set(null)}>{message.text}</div>}
        </div>
    );
}

type WorkspaceStatePanel = WorkspaceState["panels"][string];

function Fps() {
    const ref = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        let raf = 0, frames = 0, start = performance.now();
        const tick = (now: number) => {
            frames++;
            if (now - start >= 500) {
                if (ref.current) ref.current.textContent = `${Math.round(frames * 1000 / (now - start))} fps`;
                frames = 0;
                start = now;
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, []);
    return <span ref={ref} data-fps title="Frames Per Second">– fps</span>;
}
