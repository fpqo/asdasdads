import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { LookSurface, Panel, PanelEffect, SurfaceLook, SurfaceLookOptions, WorkspaceContext } from "vmrm-sdk";
import BarsSvg from "@fortawesome/fontawesome-free/svgs/solid/bars.svg?raw";
import WindowSvg from "@fortawesome/fontawesome-free/svgs/solid/window-maximize.svg?raw";
import type { PanelDock, PanelState, Workspace } from "../system/projects";
import { Icons } from "../ui/icons";
import { ErrorBoundary, PluginIcon } from "../ui/common";
import { useStore } from "../system/store";
import { activeStyle } from "../system/theme";
import { panelEffects, type Owned } from "../system/plugin/loader";
import { floatLook, lineOpacity, lookFilter, resolveLook, type PanelLook } from "../system/themeStyle";

export type PanelDef = Panel<unknown>;

export function usePanelLook(id: string): PanelLook | undefined {
    return resolveLook(useStore(activeStyle)?.panels, id);
}

export function lookVars(look: PanelLook | undefined) {
    return look ? { "--look-line": lineOpacity(look) + "%", "--look-k": look.opacity / 100 } as CSSProperties : undefined;
}

export const HOST_SURFACES: LookSurface[] = [
    { id: "menu", title: "Menus", icon: BarsSvg, float: true },
    { id: "bar", title: "Top Bars", icon: WindowSvg }
];

function EffectMount({ effect, round, motion, float }: { effect: Owned<PanelEffect>, round: boolean, motion: boolean, float: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const el = ref.current;
        const glass = el?.parentElement, surface = glass?.parentElement;
        if (!el || !glass || !surface || !effect.mount) return;
        let undo: unknown;
        try {
            undo = effect.mount(el, { round, motion, float, glass, surface });
        } catch (err) {
            console.error(effect.key, err);
        }
        return () => {
            try {
                if (typeof undo === "function") undo();
            } catch (err) {
                console.error(effect.key, err);
            }
            el.replaceChildren();
            el.removeAttribute("style");
        };
    }, [effect, round, motion, float]);
    return <div ref={ref} className="lookMount" />;
}

export function LookLayers({ look, round, fill, float }: { look: PanelLook, round?: boolean, fill?: string, float?: boolean }) {
    const effects = useStore(panelEffects);
    const effect = look.effect ? effects.find(e => e.key === look.effect) : undefined;
    const filter = [(round ? effect?.round : undefined) ?? effect?.backdrop ?? "", lookFilter(look)].filter(Boolean).join(" ");
    return (
        <div className="lookGlass">
            {filter && <div className="lookBackdrop" style={{ backdropFilter: filter }} />}
            {effect?.mount && <EffectMount effect={effect} round={!!round} motion={look.motion} float={!!float} />}
            <div className="lookFill" style={{ opacity: look.opacity / 100, ...(fill ? { background: fill } : {}) }} />
            {effect?.shine && <div className={"lookShine " + effect.shine} />}
        </div>
    );
}

export function useSurfaceLook(id: string, options?: SurfaceLookOptions): SurfaceLook | null {
    const panels = useStore(activeStyle)?.panels;
    const look = options?.float ? floatLook(panels, id) : resolveLook(panels, id);
    if (!look) return null;
    return { className: "lookSurface", style: lookVars(look)!, layers: <LookLayers look={look} round={!!options?.round} float={!!options?.float} fill={typeof options?.fill === "string" ? options.fill : undefined} /> };
}

export function PanelWindowLook({ id }: { id: string }) {
    const look = usePanelLook(id);
    const op = look ? lineOpacity(look) + "%" : "";
    const k = look ? String(look.opacity / 100) : "";
    useEffect(() => {
        const root = document.documentElement.style;
        if (op) { root.setProperty("--look-line", op); root.setProperty("--look-k", k); }
        return () => { root.removeProperty("--look-line"); root.removeProperty("--look-k"); };
    }, [op, k]);
    return look ? <div className="panelWindowLook" data-panel-look={id}><LookLayers look={look} /></div> : null;
}

export function panelState(ws: Workspace, defs: PanelDef[], id: string): PanelState {
    const def = defs.find(d => d.id === id)!;
    return ws.panels[id] ?? { dock: def.dock, order: defs.indexOf(def) };
}

export function movePanel(ws: Workspace, defs: PanelDef[], id: string, dock: PanelDock, before?: string): Workspace {
    const panels = { ...ws.panels };
    const list = defs
        .map(d => d.id)
        .filter(pid => pid !== id && panelState(ws, defs, pid).dock === dock)
        .sort((a, b) => panelState(ws, defs, a).order - panelState(ws, defs, b).order);
    const i = before ? list.indexOf(before) : -1;
    list.splice(i < 0 ? list.length : i, 0, id);
    list.forEach((pid, order) => {
        panels[pid] = { ...panelState(ws, defs, pid), dock, order, prev: undefined };
    });
    return { ...ws, panels };
}

export type DragState = { id: string, title: string, x: number, y: number, active: boolean };
export type DropTarget = { dock: PanelDock, before?: string };

export function usePanelDrag(onDrop: (id: string, target: DropTarget) => void) {
    const [drag, setDrag] = useState<DragState | null>(null);
    const [target, setTarget] = useState<DropTarget | null>(null);
    const dropRef = useRef(onDrop);
    dropRef.current = onDrop;

    function begin(e: React.PointerEvent, id: string, title: string) {
        if (e.button !== 0) return;
        const sx = e.clientX, sy = e.clientY;
        let ghost: HTMLDivElement | null = null;
        let over: DropTarget | null = null;
        let frame = 0;
        let last: PointerEvent | null = null;
        function place(m: PointerEvent) {
            if (!ghost) {
                if (Math.hypot(m.clientX - sx, m.clientY - sy) <= 5) return;
                ghost = document.createElement("div");
                ghost.className = "dragGhost";
                ghost.textContent = title;
                document.body.appendChild(ghost);
                setDrag({ id, title, x: m.clientX, y: m.clientY, active: true });
            }
            ghost.style.left = m.clientX + 12 + "px";
            ghost.style.top = m.clientY + 8 + "px";
            const el = document.elementFromPoint(m.clientX, m.clientY) as HTMLElement | null;
            const zone = el?.closest("[data-drop]") as HTMLElement | null;
            let next: DropTarget | null = null;
            if (zone) {
                const dock = zone.dataset.drop as PanelDock;
                const list = Array.from(zone.querySelectorAll<HTMLElement>("[data-panel]")).filter(p => p.closest("[data-drop]") === zone);
                const vertical = dock !== "bottom";
                let before: string | undefined;
                for (const p of list) {
                    const r = p.getBoundingClientRect();
                    const mid = vertical ? r.top + r.height / 2 : r.left + r.width / 2;
                    if ((vertical ? m.clientY : m.clientX) < mid) { before = p.dataset.panel; break; }
                }
                if (before === id) {
                    const i = list.findIndex(p => p.dataset.panel === id);
                    before = list[i + 1]?.dataset.panel;
                }
                next = { dock, before };
            }
            if (next?.dock === over?.dock && next?.before === over?.before) return;
            over = next;
            setTarget(next);
        }
        function move(m: PointerEvent) {
            last = m;
            if (frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                if (last) place(last);
            });
        }
        function up(m: PointerEvent) {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
            cancelAnimationFrame(frame);
            if (ghost) place(m);
            ghost?.remove();
            if (ghost && over) dropRef.current(id, over);
            setDrag(null);
            setTarget(null);
        }
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }

    return { drag, target, begin };
}

export function PanelFrame({ def, state, dock, ctx, onHeaderDown, onToggle, onPopOut, highlight, onResize }: {
    def: PanelDef,
    state: PanelState,
    dock: PanelDock,
    ctx: WorkspaceContext<unknown>,
    onHeaderDown: (e: React.PointerEvent) => void,
    onToggle: () => void,
    onPopOut: () => void,
    highlight: boolean,
    onResize?: (e: React.PointerEvent) => void
}) {
    const C = def.Component;
    const S = def.Settings;
    const [settings, setSettings] = useState<DOMRect | null>(null);
    const look = usePanelLook(def.id);
    useEffect(() => {
        if (!settings) return;
        const down = (e: PointerEvent) => { if (!(e.target as Element).closest?.("[data-panel-settings], [data-panel-settings-button]")) setSettings(null); };
        const key = (e: KeyboardEvent) => { if (e.key === "Escape") setSettings(null); };
        window.addEventListener("pointerdown", down, true);
        window.addEventListener("keydown", key);
        return () => {
            window.removeEventListener("pointerdown", down, true);
            window.removeEventListener("keydown", key);
        };
    }, [!!settings]);
    return (
        <div className={"panel" + (state.collapsed ? " collapsed" : "") + (highlight ? " dropBefore" : "") + (look ? " looked" : "")} data-panel={def.id}
            style={{ ...(state.collapsed ? {} : { flexGrow: state.grow ?? 1 }), ...lookVars(look) } as CSSProperties}>
            {look && <LookLayers look={look} />}
            <div className="panelHead" onPointerDown={onHeaderDown}>
                {def.icon && <PluginIcon icon={def.icon} size={11} />}
                <span className="panelTitle">{def.title}</span>
                <span className="panelHeadButtons" onPointerDown={e => e.stopPropagation()}>
                    {S && (
                        <span className={"panelHeadButton" + (settings ? " open" : "")} title="Settings" data-panel-settings-button={def.id}
                            onClick={e => setSettings(settings ? null : e.currentTarget.getBoundingClientRect())}><Icons.gear size={10} /></span>
                    )}
                    {def.popOut && (
                        <span className="panelHeadButton" title="Pop out" onClick={onPopOut} data-popout={def.id}><Icons.popOut size={10} /></span>
                    )}
                    <span className="panelHeadButton" title={state.collapsed ? "Expand" : "Collapse"} onClick={onToggle}>
                        {state.collapsed ? <Icons.chevronRight size={9} /> : <Icons.chevronDown size={9} />}
                    </span>
                </span>
            </div>
            {!state.collapsed && (
                <div className="panelBody">
                    <ErrorBoundary resetKey={def.id}>
                        <C {...ctx} dock={dock} popOut={onPopOut} />
                    </ErrorBoundary>
                </div>
            )}
            {onResize && !state.collapsed && <div className="panelResize" data-panel-resize={def.id} onPointerDown={onResize} />}
            {S && settings && createPortal(
                <div className="panelSettings" data-panel-settings={def.id}
                    style={{ top: settings.bottom + 2, ...(settings.right > window.innerWidth / 2 ? { right: Math.max(4, window.innerWidth - settings.right) } : { left: settings.left }) }}>
                    <ErrorBoundary resetKey={def.id + ":settings"}>
                        <S {...ctx} dock={dock} popOut={onPopOut} close={() => setSettings(null)} />
                    </ErrorBoundary>
                </div>,
                document.body
            )}
        </div>
    );
}

export function DockArea({ side, size, show, dragging, target, children }: {
    side: PanelDock,
    size: number,
    show: boolean,
    dragging: boolean,
    target: DropTarget | null,
    children: ReactNode
}) {
    if (!show && !dragging) return null;
    const style = side === "bottom" ? { height: show ? size : 44 } : { width: show ? size : 44 };
    return (
        <div className={"dock " + side + (target?.dock === side ? " dropTarget" + (target.before ? "" : " dropEnd") : "") + (show ? "" : " placeholder")}
            data-drop={side} data-dock={side} style={style}>
            {children}
        </div>
    );
}

export function Splitter({ side, size, onResize, name, fade }: { side: PanelDock, size: number, onResize: (size: number) => void, name?: string, fade?: number }) {
    function down(e: React.PointerEvent) {
        e.preventDefault();
        const sx = e.clientX, sy = e.clientY, s = size;
        function move(m: PointerEvent) {
            const d = side === "left" ? m.clientX - sx : side === "right" ? sx - m.clientX : sy - m.clientY;
            const [min, max] = side === "bottom" ? [70, 480] : [120, 520];
            onResize(Math.max(min, Math.min(max, s + d)));
        }
        function up() {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", up);
        }
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
    }
    return <div className={"splitter " + (side === "bottom" ? "horizontal" : "vertical") + (fade === undefined ? "" : " looked")} data-splitter={name ?? side} onPointerDown={down}
        style={fade === undefined ? undefined : { "--look-line": fade + "%" } as CSSProperties} />;
}
