import { useEffect, useMemo, useRef, useState } from "react";
import type { Shared, WorkspaceContext } from "vmrm-sdk";
import { hexToValue, normalizeHex, type Layer, type Texture } from "./layers";
import { remember, K } from "./texture";
import { commitPixels, layerTarget, line } from "./paint";
import { ELLIPSE, ERASER, FILL, LINE, PEN, RECT, SEL_ELLIPSE, SEL_LASSO, SEL_RECT, SEL_WAND, SHAPE_KIND, toolIcon, toolKeys, useBrushes, usePaintOptions, useStored } from "./brushes";
import { areaBox, centerOf, cleanGradient, DEFAULT_GRADIENT, GRADIENT_KINDS, gradientPixels, intersect, normAngle, relativeCenter, type GradientKind, type GradientSettings } from "./gradient";
import { boxOf } from "./rectSize";
import { combine, edgePath, ellipseMask, modeOf, polygonMask, rectMask, wandMask, type SelectMode } from "./selection";
import { constrain, shapeCells } from "./shapes";
import { setKeyRoute, stripProps, toolbarEntries, toolTitle, useStripLook, useToolbarEdge, useToolbarItems } from "./editorUi";
import { Icon, IconButton } from "./icons";
import { checkerBg } from "./Radial";
import { KeyActions } from "./actions";
import type { PackData } from "./pack";
import { api } from "./runtime";

const RANGE_TOOLS = [PEN, ERASER, FILL, LINE, RECT, ELLIPSE, SEL_RECT, SEL_ELLIPSE, SEL_LASSO, SEL_WAND];
const BRUSHY = [PEN, ERASER, LINE, RECT, ELLIPSE];

type Cell = [number, number];
type Mods = { shiftKey: boolean, altKey: boolean };
type Drawing =
    | { kind: "brush", erase: boolean, m: Uint8Array, last: Cell }
    | { kind: "shape", shape: "line" | "rect" | "ellipse", base: Uint8Array | null, start: Cell, end: Cell, shift: boolean }
    | { kind: "select", tool: string, base: Uint8Array | null, start: Cell, end: Cell, points: Cell[], mode: SelectMode };

function floodMask(m: Uint8Array, w: number, h: number, x: number, y: number) {
    const out = new Uint8Array(m);
    if (out[y * w + x]) return out;
    const stack = [y * w + x];
    while (stack.length) {
        const i = stack.pop()!;
        if (out[i]) continue;
        out[i] = 1;
        const cx = i % w, cy = (i / w) | 0;
        if (cx > 0) stack.push(i - 1);
        if (cx < w - 1) stack.push(i + 1);
        if (cy > 0) stack.push(i - w);
        if (cy < h - 1) stack.push(i + w);
    }
    return out;
}

type Session = { texId: string, layerId: string, mask: boolean, base: number[], saved: boolean, written: number[][] };

const KEEP_WRITTEN = 8;

type Input = {
    projectId: string,
    setData: WorkspaceContext<PackData>["setData"],
    shared: Shared,
    tex: Texture,
    layer: Layer,
    mask: boolean,
    sel: Uint8Array | null,
    color: string,
    active: boolean,
    footprint: [number, number][]
};

export function useGradient(input: Input) {
    const { tex, layer, mask, active } = input;
    const [stored, setStored] = useStored<GradientSettings>(input.shared, K.gradient, "gradient", DEFAULT_GRADIENT);
    const [draft, setDraft] = useState<GradientSettings | null>(null);
    const g = draft ?? cleanGradient(stored);
    const [pen, setPen] = useState(false);
    const [region, setRegionState] = useState<{ tex: string, m: Uint8Array } | null>(null);
    const [live, setLive] = useState(false);
    const [drawn, setDrawn] = useState<Uint8Array | null>(null);
    const [dragLine, setDragLine] = useState<[number, number, number, number] | null>(null);
    const session = useRef<Session | null>(null);
    const drag = useRef<{ start: [number, number] } | null>(null);
    const drawing = useRef<Drawing | null>(null);
    const frame = useRef(0);
    const [rangeTool, setRangeTool] = input.shared.use<string>(K.gradientRange, PEN);
    const { filled } = usePaintOptions(input.shared);
    const { brushes } = useBrushes(input.shared);
    const [toolbar] = useToolbarItems(input.shared);
    const ordered = toolbarEntries(toolbar, brushes).filter(e => e.startsWith("tool:")).map(e => e.slice(5)).filter(k => RANGE_TOOLS.includes(k));
    const rangeTools = ordered.length ? [...new Set(ordered)] : toolKeys().filter(k => RANGE_TOOLS.includes(k));
    const range = rangeTools.includes(rangeTool) ? rangeTool : rangeTools[0];
    const latest = useRef({ input, g, region, range, filled, setRangeTool });
    latest.current = { input, g, region, range, filled, setRangeTool };

    function areaOf(r = latest.current.region) {
        const { tex, sel } = latest.current.input;
        const own = r && r.tex === tex.id ? r.m : null;
        return intersect(own, sel);
    }

    function apply(next: GradientSettings = latest.current.g, area = areaOf()) {
        const { tex, layer, mask, projectId, setData } = latest.current.input;
        if (!mask && !layer.px) return;
        let s = session.current;
        if (!s) {
            s = { texId: tex.id, layerId: layer.id, mask, base: layerTarget(tex, layer, mask).slice(), saved: false, written: [] };
            session.current = s;
            setLive(true);
        }
        const out = gradientPixels(s.base, tex.w, tex.h, area, next.stops.map(hexToValue), next, s.mask);
        if (!s.saved) {
            remember(projectId, tex);
            s.saved = true;
        }
        s.written.push(out);
        if (s.written.length > KEEP_WRITTEN) s.written.shift();
        commitPixels(setData, s.texId, s.layerId, s.mask, out);
    }

    function set(patch: Partial<GradientSettings>, preview = true, persist = true) {
        const next = cleanGradient({ ...latest.current.g, ...patch });
        latest.current.g = next;
        if (persist) {
            setStored(next);
            setDraft(null);
        } else setDraft(next);
        if (preview) apply(next);
    }

    function finish(keep: boolean) {
        const s = session.current;
        session.current = null;
        setLive(false);
        if (s && !keep && s.saved) commitPixels(latest.current.input.setData, s.texId, s.layerId, s.mask, s.base);
        setRegionState(null);
    }

    useEffect(() => {
        const s = session.current;
        if (s && (!active || s.texId !== tex.id || s.layerId !== layer.id || s.mask !== mask)) finish(true);
    }, [active, tex.id, layer.id, mask]);

    useEffect(() => {
        const s = session.current;
        if (!s || !s.written.length || s.texId !== tex.id || s.layerId !== layer.id) return;
        const cur = s.mask ? layer.mask : layer.px;
        if (cur && (s.written.includes(cur) || s.written.some(w => w.length === cur.length && w.every((v, i) => v === cur[i])))) return;
        cancelAnimationFrame(frame.current);
        session.current = null;
        setLive(false);
    }, [layer.px, layer.mask]);

    useEffect(() => () => { if (session.current) finish(true); }, []);

    function stamp(m: Uint8Array, x: number, y: number, v = 1) {
        const { tex, footprint } = latest.current.input;
        for (const [dx, dy] of footprint) {
            const px = x + dx, py = y + dy;
            if (px >= 0 && py >= 0 && px < tex.w && py < tex.h) m[py * tex.w + px] = v;
        }
    }

    function baseMask() {
        const { tex } = latest.current.input;
        const r = latest.current.region;
        return r && r.tex === tex.id ? r.m : null;
    }

    function preview(d: Drawing) {
        const { tex } = latest.current.input;
        if (d.kind === "brush") return d.m;
        if (d.kind === "shape") {
            const m = d.base ? new Uint8Array(d.base) : new Uint8Array(tex.w * tex.h);
            const to = d.shift ? constrain(d.shape, d.start, d.end) : d.end;
            for (const [x, y] of shapeCells(d.shape, d.start, to, latest.current.filled)) stamp(m, x, y);
            return m;
        }
        const mask = d.tool === SEL_RECT ? rectMask(tex.w, tex.h, d.start, d.end)
            : d.tool === SEL_ELLIPSE ? ellipseMask(tex.w, tex.h, d.start, d.end)
                : polygonMask(tex.w, tex.h, d.points);
        return combine(d.base, mask, d.mode) ?? new Uint8Array(tex.w * tex.h);
    }

    function commitRange(m: Uint8Array | null) {
        const { tex } = latest.current.input;
        const r = m && m.some(v => v) ? { tex: tex.id, m } : null;
        latest.current.region = r;
        setRegionState(r);
        setDrawn(null);
        if (r || session.current) apply(latest.current.g, areaOf(r));
    }

    function cellOf(p: [number, number]): Cell {
        const { tex } = latest.current.input;
        return [Math.max(0, Math.min(tex.w - 1, Math.floor(p[0]))), Math.max(0, Math.min(tex.h - 1, Math.floor(p[1])))];
    }

    function downRange(p: [number, number], mods: Mods) {
        const { tex, layer, mask } = latest.current.input;
        const t = latest.current.range;
        const c = cellOf(p);
        const base = baseMask();
        if (t === PEN || t === ERASER) {
            const m = base ? new Uint8Array(base) : new Uint8Array(tex.w * tex.h);
            stamp(m, c[0], c[1], t === ERASER ? 0 : 1);
            drawing.current = { kind: "brush", erase: t === ERASER, m, last: c };
            setDrawn(new Uint8Array(m));
            return;
        }
        if (t === FILL) return commitRange(floodMask(base ?? new Uint8Array(tex.w * tex.h), tex.w, tex.h, c[0], c[1]));
        if (t === SEL_WAND) {
            const src = layerTarget(tex, layer, mask);
            return commitRange(combine(base, wandMask(src, tex.w, tex.h, c[0], c[1]), modeOf(mods)));
        }
        const shape = SHAPE_KIND[t];
        const d: Drawing = shape && shape !== "custom"
            ? { kind: "shape", shape, base, start: c, end: c, shift: mods.shiftKey }
            : { kind: "select", tool: t, base, start: c, end: c, points: [p], mode: modeOf(mods) };
        drawing.current = d;
        setDrawn(preview(d));
    }

    function moveRange(p: [number, number], mods?: Mods) {
        const d = drawing.current!;
        const c = cellOf(p);
        if (d.kind === "brush") {
            if (c[0] === d.last[0] && c[1] === d.last[1]) return;
            for (const [x, y] of line(d.last[0], d.last[1], c[0], c[1])) stamp(d.m, x, y, d.erase ? 0 : 1);
            d.last = c;
            setDrawn(new Uint8Array(d.m));
            return;
        }
        if (d.kind === "shape") {
            const shift = mods?.shiftKey ?? d.shift;
            if (c[0] === d.end[0] && c[1] === d.end[1] && shift === d.shift) return;
            d.end = c;
            d.shift = shift;
        } else {
            const lastP = d.points[d.points.length - 1];
            if (d.tool === SEL_LASSO && Math.hypot(p[0] - lastP[0], p[1] - lastP[1]) > .3) d.points = [...d.points, p];
            else if (c[0] === d.end[0] && c[1] === d.end[1]) return;
            d.end = c;
        }
        setDrawn(preview(d));
    }

    function down(p: [number, number], mods: Mods = { shiftKey: false, altKey: false }) {
        const { tex } = latest.current.input;
        if (pen) return downRange(p, mods);
        drag.current = { start: p };
        setDragLine([p[0], p[1], p[0], p[1]]);
        if (latest.current.g.kind === "linear") return;
        const box = areaBox(tex.w, tex.h, areaOf());
        if (!box) return;
        const center = relativeCenter(box, p);
        latest.current.g = { ...latest.current.g, center };
        set({ center }, true, false);
    }

    function move(p: [number, number], mods?: Mods) {
        if (drawing.current) return moveRange(p, mods);
        const g0 = drag.current;
        if (!g0) return;
        const dx = p[0] - g0.start[0], dy = p[1] - g0.start[1];
        setDragLine([g0.start[0], g0.start[1], p[0], p[1]]);
        if (Math.hypot(dx, dy) < .5) return;
        const angle = normAngle(Math.atan2(dy, dx) * 180 / Math.PI);
        if (angle === latest.current.g.angle && session.current) return;
        latest.current.g = { ...latest.current.g, angle };
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => set({ angle: latest.current.g.angle }, true, false));
    }

    function up() {
        const d = drawing.current;
        if (d) {
            drawing.current = null;
            commitRange(preview(d));
            return;
        }
        if (drag.current) {
            drag.current = null;
            setDragLine(null);
            cancelAnimationFrame(frame.current);
            set({ angle: latest.current.g.angle });
        }
    }

    function clearRegion() {
        latest.current.region = null;
        setRegionState(null);
        if (session.current) apply(latest.current.g, areaOf(null));
    }

    const shown = drawn ?? (region && region.tex === tex.id ? region.m : null);
    const regionPath = shown ? edgePath(shown, tex.w, tex.h) : "";
    const centerBox = active && g.kind !== "linear" ? areaBox(tex.w, tex.h, areaOf()) : null;
    const center = centerBox ? centerOf(centerBox, g.center) : null;
    const arm = Math.max(1, Math.min(tex.w, tex.h) / 16);
    const cross = center ? `M${center[0] - arm} ${center[1]}H${center[0] + arm}M${center[0]} ${center[1] - arm}V${center[1] + arm}` : "";
    const overlay = active ? (
        <g data-gradient-overlay pointerEvents="none">
            {regionPath && <path d={regionPath} stroke="var(--accent)" strokeWidth={1} vectorEffect="non-scaling-stroke" fill="none" strokeDasharray="3 3" data-gradient-region />}
            {cross && (
                <>
                    <path d={cross} stroke="#000000" strokeOpacity={.6} strokeWidth={3} vectorEffect="non-scaling-stroke" />
                    <path d={cross} stroke="#ffffff" strokeWidth={1} vectorEffect="non-scaling-stroke" data-gradient-center />
                </>
            )}
            {dragLine && (
                <>
                    <line x1={dragLine[0]} y1={dragLine[1]} x2={dragLine[2]} y2={dragLine[3]} stroke="#000000" strokeOpacity={.6} strokeWidth={3} vectorEffect="non-scaling-stroke" />
                    <line x1={dragLine[0]} y1={dragLine[1]} x2={dragLine[2]} y2={dragLine[3]} stroke="#ffffff" strokeWidth={1} vectorEffect="non-scaling-stroke" data-gradient-line />
                </>
            )}
        </g>
    ) : null;

    useEffect(() => {
        if (!active || !pen) return;
        setKeyRoute({ tools: rangeTools, get: () => latest.current.range, set: t => latest.current.setRangeTool(t) });
        return () => setKeyRoute(null);
    }, [active, pen, rangeTools.join("|")]);

    const busy = () => !!(drag.current || drawing.current);
    const d = drawn ? drawing.current : null;
    const box = d?.kind === "shape" && d.shape === "rect" ? boxOf(d.start, d.shift ? constrain("rect", d.start, d.end) : d.end)
        : d?.kind === "select" && d.tool === SEL_RECT ? boxOf(d.start, d.end, tex.w, tex.h) : null;
    const usable = mask || !!layer.px;

    const bar = active ? (
        <GradientBar g={g} live={live} pen={pen} usable={usable} hasRegion={!!(region && region.tex === tex.id)} color={input.color}
            set={set} setPen={setPen} clearRegion={clearRegion} apply={() => apply()} finish={finish} />
    ) : null;

    const strip = active && pen ? <RangeStrip shared={input.shared} tools={rangeTools} tool={range} setTool={setRangeTool} /> : null;
    const brushy = pen && BRUSHY.includes(range);

    return { down, move, up, busy, overlay, bar, pen, strip, brushy, box };
}

function RangeStrip({ shared, tools, tool, setTool }: { shared: Shared, tools: string[], tool: string, setTool: (t: string) => void }) {
    const [edge] = useToolbarEdge(shared);
    const look = useStripLook();
    return (
        <div data-range-tools {...stripProps(edge, look)}>
            {look?.layers}
            {tools.map(k => <IconButton key={k} svg={toolIcon(k)} title={toolTitle("texture", k)} on={k === tool} data={"range-tool-" + k} onClick={() => setTool(k)} />)}
        </div>
    );
}

function Dial({ angle, onChange, onDone }: { angle: number, onChange: (a: number) => void, onDone: () => void }) {
    const ref = useRef<SVGSVGElement>(null);
    const t = api().i18n.useT();
    function at(e: { clientX: number, clientY: number }) {
        const r = ref.current!.getBoundingClientRect();
        const a = Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180 / Math.PI;
        onChange(normAngle(a));
    }
    const rad = angle * Math.PI / 180;
    return (
        <svg ref={ref} viewBox="-14 -14 28 28" width={26} height={26} data-gradient-dial style={{ flexShrink: 0, cursor: "pointer", margin: "0 2px" }}
            onPointerDown={e => {
                e.currentTarget.setPointerCapture(e.pointerId);
                at(e);
            }}
            onPointerMove={e => { if (e.buttons & 1) at(e); }}
            onPointerUp={onDone}>
            <title>{t("Angle")}</title>
            <circle r={12} fill="var(--subSubBackground)" stroke="var(--darkText)" strokeWidth={1} />
            <line x1={0} y1={0} x2={Math.cos(rad) * 11} y2={Math.sin(rad) * 11} stroke="var(--stressText)" strokeWidth={1.5} />
            <circle cx={Math.cos(rad) * 11} cy={Math.sin(rad) * 11} r={2} fill="var(--accent)" />
        </svg>
    );
}

const KIND_TITLES: Record<GradientKind, string> = {
    linear: "Linear Gradient",
    radial: "Radial Gradient",
    diamond: "Diamond Gradient",
    square: "Square Gradient",
    conic: "Conic Gradient"
};

function swatchUrl(g: GradientSettings) {
    const n = 16;
    const px = gradientPixels(new Array(n * n).fill(0), n, n, null, g.stops.map(hexToValue), g, false);
    const c = document.createElement("canvas");
    c.width = c.height = n;
    const ctx = c.getContext("2d")!;
    const img = ctx.createImageData(n, n);
    px.forEach((v, i) => {
        img.data[i * 4] = v >>> 24;
        img.data[i * 4 + 1] = (v >>> 16) & 255;
        img.data[i * 4 + 2] = (v >>> 8) & 255;
        img.data[i * 4 + 3] = v & 255;
    });
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
}

function KindSwatch({ kind, g, onClick }: { kind: GradientKind, g: GradientSettings, onClick: () => void }) {
    const t = api().i18n.useT();
    const url = useMemo(() => swatchUrl({ ...g, kind, center: null, grain: 1, rough: 0, smooth: true }), [kind, g.stops.join(), g.angle]);
    const on = g.kind === kind;
    return (
        <div title={t(KIND_TITLES[kind])} data-gradient-kind={kind} onClick={onClick}
            style={{
                width: 22, height: 22, padding: 2, boxSizing: "border-box", flexShrink: 0, cursor: "pointer",
                backgroundColor: on ? "var(--subSubBackground)" : "transparent", boxShadow: on ? "inset 0 -2px 0 var(--accent)" : "none"
            }}>
            <img src={url} width={16} height={16} draggable={false} style={{ display: "block", imageRendering: "pixelated", opacity: on ? 1 : .75 }} />
        </div>
    );
}

function GradientBar({ g, live, pen, usable, hasRegion, color, set, setPen, clearRegion, apply, finish }: {
    g: GradientSettings,
    live: boolean,
    pen: boolean,
    usable: boolean,
    hasRegion: boolean,
    color: string,
    set: (patch: Partial<GradientSettings>, preview?: boolean, persist?: boolean) => void,
    setPen: (v: boolean) => void,
    clearRegion: () => void,
    apply: () => void,
    finish: (keep: boolean) => void
}) {
    const t = api().i18n.useT();
    const [angleText, setAngleText] = useState(String(g.angle));
    const [stepsText, setStepsText] = useState<string | null>(null);
    useEffect(() => setAngleText(String(g.angle)), [g.angle]);
    const current = normalizeHex(color) ?? "#000000ff";
    const sep = <span style={{ width: 1, alignSelf: "stretch", margin: "6px 2px", backgroundColor: "var(--subBorder)" }} />;
    const choice = (on: boolean): React.CSSProperties => ({
        height: 22, padding: "0 6px", display: "flex", alignItems: "center", fontSize: 11, cursor: "pointer", whiteSpace: "nowrap", flexShrink: 0,
        color: on ? "var(--stressText)" : "var(--darkText)", backgroundColor: on ? "var(--subSubBackground)" : "transparent",
        boxShadow: on ? "inset 0 -2px 0 var(--accent)" : "none"
    });
    return (
        <div data-gradient-bar onPointerDown={e => e.stopPropagation()} style={{
            position: "absolute", zIndex: 5, left: "50%", bottom: 28, transform: "translateX(-50%)",
            display: "flex", flexDirection: "column", backgroundColor: "var(--subBackground)", border: "1px solid var(--subBorder)"
        }}>
            <KeyActions map={{
                "gradient.apply": { run: () => finish(true), enabled: () => live },
                "gradient.cancel": { run: () => finish(false), enabled: () => live },
                "gradient.reverse": () => set({ stops: [...g.stops].reverse() }, live),
                "gradient.shape": () => setPen(!pen),
                "gradient.addColor": () => set({ stops: [...g.stops, current] }, live)
            }} />
            <div style={{ display: "flex", alignItems: "center", gap: 3, padding: "4px 4px 0 6px" }}>
                {g.stops.map((s, i) => (
                    <div key={i} title={t("{color} · Click: Current Color · Right Click: Remove", { color: s })} data-gradient-stop={i}
                        onClick={() => set({ stops: g.stops.map((x, j) => j === i ? current : x) }, live)}
                        onContextMenu={e => { e.preventDefault(); e.stopPropagation(); if (g.stops.length > 2) set({ stops: g.stops.filter((_, j) => j !== i) }, live); }}
                        style={{ width: 18, height: 18, flexShrink: 0, boxSizing: "border-box", border: "1px solid var(--primaryBorder)", cursor: "pointer", ...checkerBg(s) }} />
                ))}
                <IconButton name="plus" title={t("Add Current Color")} data="gradient-add" size={10} disabled={g.stops.length >= 16} onClick={() => set({ stops: [...g.stops, current] }, live)} />
                <span style={{ flex: 1 }} />
                <IconButton name="swap" title={t("Reverse")} data="gradient-reverse" size={11} onClick={() => set({ stops: [...g.stops].reverse() }, live)} />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 1, padding: "2px 4px 0" }}>
                {GRADIENT_KINDS.map(k => <KindSwatch key={k} kind={k} g={g} onClick={() => set({ kind: k }, live)} />)}
                {g.kind !== "linear" && g.center && <IconButton name="crosshairs" title={t("Reset Center")} data="gradient-center-reset" size={11} onClick={() => set({ center: null }, live)} />}
                {sep}
                <span className="dim" style={{ fontSize: 11, padding: "0 4px", whiteSpace: "nowrap" }}>{t("Roughness")}</span>
                <input type="range" min={0} max={100} value={g.rough} data-field="gradient-rough" title={t("Roughness")}
                    onChange={e => set({ rough: Number(e.target.value) }, live, false)}
                    onPointerUp={() => set({}, false)}
                    onKeyUp={() => set({}, false)}
                    style={{ width: 72, accentColor: "var(--chosenWindowButtonBackground)" }} />
                <span style={{ fontSize: 11, width: 24, textAlign: "right", flexShrink: 0 }} data-gradient-rough>{g.rough}</span>
                <span style={choice(g.pattern === "bayer")} data-gradient-pattern="bayer" title={t("Dither")} onClick={() => set({ pattern: "bayer" }, live)}>{t("Dither")}</span>
                <span style={choice(g.pattern === "noise")} data-gradient-pattern="noise" title={t("Noise")} onClick={() => set({ pattern: "noise" }, live)}>{t("Noise")}</span>
                {sep}
                <span className="dim" style={{ fontSize: 11, padding: "0 4px", whiteSpace: "nowrap" }} title={t("Grain Size")}>{t("Grain")}</span>
                <input className="textInput" type="number" min={1} max={16} value={g.grain} data-field="gradient-grain" title={t("Grain Size")}
                    onChange={e => {
                        const n = Number(e.target.value);
                        if (e.target.value.trim() !== "" && isFinite(n)) set({ grain: n }, live);
                    }}
                    onKeyDown={e => e.stopPropagation()}
                    style={{ width: 38, height: 22, fontSize: 11, padding: "0 4px", textAlign: "right" }} />
            </div>
            <div style={{ display: "flex", alignItems: "center", padding: "0 0 0 4px" }}>
                <Dial angle={g.angle} onChange={a => set({ angle: a }, true, false)} onDone={() => set({}, false)} />
                <input className="textInput" value={angleText} data-field="gradient-angle" title={t("Angle")} inputMode="numeric"
                    onChange={e => {
                        setAngleText(e.target.value);
                        const n = Number(e.target.value);
                        if (e.target.value.trim() !== "" && isFinite(n)) set({ angle: n });
                    }}
                    onBlur={() => setAngleText(String(g.angle))}
                    onKeyDown={e => {
                        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                            e.preventDefault();
                            set({ angle: g.angle + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 15 : 1) });
                        }
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        e.stopPropagation();
                    }}
                    style={{ width: 38, height: 22, fontSize: 11, padding: "0 4px", textAlign: "right" }} />
                <span className="dim small" style={{ padding: "0 4px 0 2px" }}>°</span>
                {sep}
                <span style={choice(g.smooth)} data-gradient-mode="smooth" title={t("Smooth")} onClick={() => set({ smooth: true }, live)}>{t("Smooth")}</span>
                <span style={choice(!g.smooth)} data-gradient-mode="steps" title={t("Steps")} onClick={() => set({ smooth: false }, live)}>{t("Steps")}</span>
                {!g.smooth && <input className="textInput" type="number" min={2} max={64} value={stepsText ?? String(g.steps ?? g.stops.length)} data-field="gradient-steps" title={t("Step Count")}
                    onChange={e => {
                        setStepsText(e.target.value);
                        const n = Number(e.target.value);
                        if (e.target.value.trim() !== "" && isFinite(n) && n >= 2) set({ steps: n }, live);
                    }}
                    onBlur={() => setStepsText(null)}
                    onKeyDown={e => {
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                        e.stopPropagation();
                    }}
                    style={{ width: 38, height: 22, fontSize: 11, padding: "0 4px", marginLeft: 2, textAlign: "right" }} />}
                {sep}
                <div title={t("Drag To Set The Angle")} data-gradient-drag="rotate" onClick={() => setPen(false)}
                    style={{ ...choice(!pen), gap: 4 }}>
                    <Icon name="rotate" size={10} color={!pen ? "var(--stressText)" : "var(--darkText)"} />
                    <span>{t("Rotate")}</span>
                </div>
                <div title={t("Draw The Range")} data-gradient-drag="shape" data-action="gradient-shape" onClick={() => setPen(true)}
                    style={{ ...choice(pen), gap: 4 }}>
                    <Icon name="pen" size={10} color={pen ? "var(--stressText)" : "var(--darkText)"} />
                    <span>{t("Shape")}</span>
                </div>
                {hasRegion && <IconButton name="eraser" title={t("Clear Shape")} data="gradient-clear-shape" size={10} onClick={clearRegion} />}
                {sep}
                {live ? (
                    <>
                        <IconButton name="xmark" title={t("Cancel")} data="gradient-cancel" size={12} onClick={() => finish(false)} />
                        <IconButton name="check" title={t("Apply")} data="gradient-apply" size={12} onClick={() => finish(true)} />
                    </>
                ) : (
                    <IconButton name="play" title={t("Preview")} data="gradient-preview" size={11} disabled={!usable} onClick={apply} />
                )}
            </div>
            {!usable && <div className="dim small" style={{ padding: "0 8px 4px" }}>{t("Not on this layer")}</div>}
            {usable && !live && (
                <div className="dim small" style={{ padding: "0 8px 4px" }}>
                    {pen ? t("Draw the range") : g.kind === "linear" ? t("Drag to set the angle") : g.kind === "radial" ? t("Click to set the center") : t("Click to set the center, drag to set the angle")}
                </div>
            )}
        </div>
    );
}
