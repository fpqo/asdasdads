import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { DocumentProps } from "vmrm-sdk";
import { checkerStore, history, preloadRecentColors, saveRecentColors } from "./runtime";
import { compositeLayers, compositeRegion, hexToValue, normalizeHex, sameLook, toImageData, type Layer, type Region } from "./layers";
import { findLight, isMapPath, lightImage, newLight } from "./light";
import { activeLayer, DEFAULT_COLOR, findTexture, K, nextSeq, remember, restore, updateTexture, type Snapshot } from "./texture";
import { EMISSION, FILL, GRADIENT, MOVE, outlineCells, PEN, PICKER, SEL_ELLIPSE, SEL_LASSO, SEL_RECT, SEL_WAND, SELECT_TOOLS, SHAPE_KIND, singleCell, stampCells, toolName, useBrushes, usePaintOptions, useShapes } from "./brushes";
import { scriptShapeCells, type ShapeDef } from "./jsShape";
import { CarryBadge, SelectionBar } from "./selectionBar";
import { useGradient } from "./gradientTool";
import { commitPixels, drawStroke, emitLive, fillStroke, finishStroke, layerTarget, line, onLiveStroke, pickColor, resetStroke, startStroke, strokeCells, unionRegion, type Stroke } from "./paint";
import { constrain, shapeCells, type Cell } from "./shapes";
import { boxOf, RectSize, type Box } from "./rectSize";
import { combine, edgePath, ellipseMask, modeOf, polygonMask, rectMask, selectionStore, shiftMask, useSelection, wandMask, type SelectMode } from "./selection";
import { EDGE_FLEX, EditorKeys, ToolRadial, ToolStrip, toolHeld, useToolbarEdge, useBrushWheel, useToolKeys, type RadialMode } from "./editorUi";
import type { PackData } from "./pack";
import { useSavedView, type BgMode } from "./ModelDoc";

function backdrop(mode: BgMode, color: string, checker: { a: string, b: string }, scale: number): React.CSSProperties {
    if (mode === "clear") return { backgroundColor: "transparent" };
    if (mode === "color") return { backgroundColor: color };
    return { backgroundColor: checker.b, backgroundImage: `conic-gradient(${checker.a} 25%, transparent 0 50%, ${checker.a} 0 75%, transparent 0)`, backgroundSize: `${scale * 2}px ${scale * 2}px` };
}
import { canvasView, onFit, useCanvasView } from "./canvasView";
import { CubePreview, type Stamp } from "./CubePreview";
import { ShaderPreview } from "./ShaderPreview";
import { drawTiles, EdgePreview, tileLayout, tileRotation, unrotate } from "./tiles";
import { SeamBadge, SeamOverlay, useSeamReport } from "./seamView";
import { L } from "./i18n";
import { ReferenceWindows } from "./refImages";

const LEVELS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128];

function outlinePath(cells: [number, number][]) {
    const set = new Set(cells.map(([x, y]) => x + "," + y));
    const parts: string[] = [];
    for (const [x, y] of cells) {
        if (!set.has(x + "," + (y - 1))) parts.push(`M${x} ${y}h1`);
        if (!set.has(x + "," + (y + 1))) parts.push(`M${x} ${y + 1}h1`);
        if (!set.has((x - 1) + "," + y)) parts.push(`M${x} ${y}v1`);
        if (!set.has((x + 1) + "," + y)) parts.push(`M${x + 1} ${y}v1`);
    }
    return parts.join("");
}

export function undoTexture(ctx: Pick<DocumentProps<PackData>, "project" | "setData">, texId: string, redo = false) {
    const h = history(ctx.project.id, texId);
    const from = redo ? h.redo : h.undo, to = redo ? h.undo : h.redo;
    const snap = from.pop() as Snapshot | undefined;
    if (!snap) return false;
    const sel = selectionStore.get(texId);
    updateTexture(ctx.setData, texId, t => {
        to.push({ frames: t.frames.map((f, i) => i === t.frame ? { ...f, layers: t.layers, active: t.active } : f), frame: t.frame, seq: nextSeq(), sel });
        return restore(t, snap);
    });
    if (snap.sel !== undefined) selectionStore.set(texId, snap.sel);
    return true;
}

export function useRecentColor(shared: DocumentProps<PackData>["shared"]) {
    const [color] = shared.use<string>(K.color, DEFAULT_COLOR);
    const [recent, setRecent] = shared.use<string[]>(K.recent, []);
    useEffect(() => {
        if (!recent.length) preloadRecentColors().then(r => {
            const list = r.map(c => normalizeHex(c)).filter((c): c is string => !!c);
            if (list.length && !shared.get<string[]>(K.recent)?.length) setRecent(list);
        });
    }, []);
    return () => {
        const c = normalizeHex(color) ?? DEFAULT_COLOR;
        const next = [c, ...recent.filter(x => x !== c)].slice(0, 16);
        if (next.join() !== recent.join()) {
            setRecent(next);
            saveRecentColors(next);
        }
    };
}

type RadialState = { x: number, y: number, mode: RadialMode };
type Selecting = { tool: string, mode: SelectMode, start: [number, number], end: [number, number], points: [number, number][] };
type Shaping = { kind: "line" | "rect" | "ellipse" | "custom", start: Cell, end: Cell, shift: boolean, region: Region | null, def?: ShapeDef };
type Moving = { start: [number, number], base: number[], cleared: number[], float: number[], sel: Uint8Array, hadSel: boolean, layerId: string, offset: [number, number], out: number[] | null };

export function CanvasDoc(props: DocumentProps<PackData>) {
    const { project, data, setData, docId, shared } = props;
    const tex = findTexture(data, docId)!;
    const layer = activeLayer(tex);
    const canvas = useRef<HTMLCanvasElement>(null);
    const onionCanvas = useRef<HTMLCanvasElement>(null);
    const area = useRef<HTMLDivElement>(null);
    const last = useRef<[number, number] | null>(null);
    const stroke = useRef<Stroke | null>(null);
    const moving = useRef<Moving | null>(null);
    const shaping = useRef<Shaping | null>(null);
    const [shapeBox, setShapeBox] = useState<Box | null>(null);
    const lastClick = useRef<{ texId: string, c: [number, number] } | null>(null);
    const prevTool = useRef(PEN);
    const [scale, setScale] = useState(8);
    const [offset, setOffset] = useState<[number, number]>([0, 0]);
    const manual = useRef(false);
    const zoom = useRef({ scale, offset });
    zoom.current = { scale, offset };
    const view = useCanvasView();
    const tilesCanvas = useRef<HTMLCanvasElement>(null);
    const stamp = useRef<Stamp>({ v: 0 }).current;
    const [mainCanvas, setMainCanvas] = useState<HTMLCanvasElement | null>(null);
    const canvasRef = useCallback((el: HTMLCanvasElement | null) => { canvas.current = el; setMainCanvas(el); }, []);
    const pan = useRef<{ x: number, y: number, ox: number, oy: number } | null>(null);
    const hoverRef = useRef<SVGGElement>(null);
    const hoverFill = useRef<SVGGElement>(null);
    const hoverKey = useRef("");
    const painted = useRef<{ layers: Layer[], w: number, h: number } | null>(null);
    const lightCanvas = useRef<HTMLCanvasElement>(null);
    const hoverCell = useRef<string>("");
    const hoverTex = useRef<Cell | null>(null);
    const [areaSize, setAreaSize] = useState({ w: 0, h: 0 });
    const lastRaw = useRef<Cell | null>(null);
    const [radial, setRadial] = useState<RadialState | null>(null);
    const [selecting, setSelectingState] = useState<Selecting | null>(null);
    const selectingRef = useRef<Selecting | null>(null);
    const setSelecting = (s: Selecting | null) => { selectingRef.current = s; setSelectingState(s); };
    const { brush, setting, tool, setTool } = useBrushes(shared);
    const { perfect, filled } = usePaintOptions(shared);
    const { shape } = useShapes(shared);
    const [color, setColor] = shared.use<string>(K.color, DEFAULT_COLOR);
    const [maskEdit] = shared.use<boolean>(K.maskEdit, false);
    const [onion] = shared.use<boolean>(K.onion, false);
    const checker = useSyncExternalStore(checkerStore.subscribe, checkerStore.get);
    const [bgMode] = shared.use<BgMode>(K.modelBg, "checker");
    const [bgColor] = shared.use<string>(K.modelBgColor, "#808080");
    const [pixelGrid] = shared.use<boolean>(K.modelGrid, false);
    const sel = useSelection(tex.id);
    const rememberColor = useRecentColor(shared);
    const wheel = useBrushWheel(shared);
    const onMask = layer.kind !== "normal" || maskEdit;
    const light = findLight(data, tex);
    const lightOn = tool === EMISSION && !isMapPath(tex.path);
    const gradFoot = useMemo(() => outlineCells(brush, setting.size), [brush, setting.size]);
    const grad = useGradient({ projectId: project.id, setData, shared, tex, layer, mask: onMask, sel, color, active: tool === GRADIENT, footprint: gradFoot });
    const freeTool = !(tool === FILL || tool === PICKER || SELECT_TOOLS.includes(tool) || (tool === GRADIENT && !grad.brushy));
    useToolKeys(shared, "texture");
    const [toolbarEdge] = useToolbarEdge(shared);
    useSavedView(shared, project.id);
    const areaRef = useCallback((el: HTMLDivElement | null) => { area.current = el; wheel.ref(el); }, []);

    useEffect(() => {
        if (tool !== PICKER) prevTool.current = tool;
    }, [tool]);

    useEffect(() => {
        const el = area.current;
        if (!el) return;
        const fit = () => {
            if (manual.current) return;
            setScale(Math.max(1, Math.floor(Math.min(el.clientWidth - 40, el.clientHeight - 40) / Math.max(tex.w, tex.h))));
            setOffset([0, 0]);
        };
        fit();
        const ro = new ResizeObserver(fit);
        ro.observe(el);
        const off = onFit(() => { manual.current = false; fit(); });
        return () => { ro.disconnect(); off(); };
    }, [tex.w, tex.h]);

    useEffect(() => {
        const el = area.current;
        if (!el) return;
        function wheel(e: WheelEvent) {
            if (e.shiftKey || e.ctrlKey || e.altKey) return;
            if ((e.target as Element).closest?.("[data-cube], [data-float]")) return;
            e.preventDefault();
            const r = el!.getBoundingClientRect();
            const px = e.clientX - (r.left + r.width / 2), py = e.clientY - (r.top + r.height / 2);
            const { scale: s, offset: [ox, oy] } = zoom.current;
            const next = e.deltaY < 0 ? LEVELS.find(l => l > s) ?? s : [...LEVELS].reverse().find(l => l < s) ?? s;
            if (next === s) return;
            manual.current = true;
            const o: [number, number] = [px - (px - ox) * next / s, py - (py - oy) * next / s];
            zoom.current = { scale: next, offset: o };
            setScale(next);
            setOffset(o);
        }
        el.addEventListener("wheel", wheel, { passive: false });
        return () => el.removeEventListener("wheel", wheel);
    }, []);

    useEffect(() => {
        const el = area.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setAreaSize({ w: el.clientWidth, h: el.clientHeight }));
        ro.observe(el);
        setAreaSize({ w: el.clientWidth, h: el.clientHeight });
        return () => ro.disconnect();
    }, []);

    const sw = tex.w * scale, sh = tex.h * scale;
    const x0 = areaSize.w / 2 + offset[0] - sw / 2, y0 = areaSize.h / 2 + offset[1] - sh / 2;
    const layout = view.loop && areaSize.w ? tileLayout(areaSize.w, areaSize.h, x0, y0, sw, sh) : null;
    const layoutRef = useRef(layout);
    layoutRef.current = layout;
    const viewRef = useRef(view);
    viewRef.current = view;
    const checkRotate = tex.w === tex.h && (!view.loop || view.rotate);
    const report = useSeamReport(view.check, tex.layers, tex.w, tex.h, checkRotate);

    function syncTiles() {
        stamp.v++;
        const t = tilesCanvas.current, c = canvas.current, L = layoutRef.current;
        if (!t || !c || !L) return;
        drawTiles(t, c, L, viewRef.current.rotate, viewRef.current.seed);
    }

    useEffect(() => { if (view.loop) syncTiles(); }, [view.loop, view.rotate, view.seed, tex.w, tex.h, layout?.cols, layout?.rows, layout?.tx0, layout?.ty0]);

    useEffect(() => {
        const s = painted.current;
        painted.current = { layers: tex.layers, w: tex.w, h: tex.h };
        if (s && s.w === tex.w && s.h === tex.h && sameLook(s.layers, tex.layers)) return;
        canvas.current?.getContext("2d")?.putImageData(toImageData(compositeLayers(tex.layers, tex.w, tex.h), tex.w, tex.h), 0, 0);
        syncTiles();
    }, [tex.layers]);

    useEffect(() => {
        if (lightOn) lightCanvas.current?.getContext("2d")?.putImageData(lightImage(light?.layers ?? null, tex.w, { x: 0, y: 0, w: tex.w, h: tex.h }), 0, 0);
    }, [lightOn, light?.layers, tex.w, tex.h]);

    useEffect(() => {
        function key(e: KeyboardEvent) {
            const s = shaping.current;
            if (s && e.key === "Shift") drawShape(s.end, e.type === "keydown");
        }
        window.addEventListener("keydown", key);
        window.addEventListener("keyup", key);
        return () => { window.removeEventListener("keydown", key); window.removeEventListener("keyup", key); };
    });

    const liveDraw = useRef<(st: Stroke, r: Region) => void>(() => { });
    liveDraw.current = (st, r) => {
        if (st !== stroke.current && st.texId === tex.id && st.w === tex.w && st.h === tex.h) paintRegion(st, r);
    };
    useEffect(() => onLiveStroke((st, r) => liveDraw.current(st, r)), []);

    function paintRegion(st: Stroke, r: Region) {
        if (st.texId !== tex.id) {
            lightCanvas.current?.getContext("2d")?.putImageData(lightImage(st.layers, st.w, r), r.x, r.y);
            return;
        }
        drawStroke(st, canvas.current?.getContext("2d"), r);
        painted.current = { layers: st.layers, w: st.w, h: st.h };
        syncTiles();
    }

    function startLight(e: React.PointerEvent<HTMLElement>, c: [number, number]) {
        if (isMapPath(tex.path)) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        let lt = light;
        if (!lt) {
            const made = newLight(tex);
            lt = made;
            setData(d => ({ ...d, textures: [...d.textures, made] }));
        }
        remember(project.id, lt);
        const ll = activeLayer(lt);
        const st = startStroke({ brush, setting, tool, color: hexToValue(color), mask: false, layerId: ll.id, sel }, lt, ll);
        st.perfect = perfect && singleCell(brush, setting.size);
        rememberColor();
        stroke.current = st;
        last.current = c;
        const r = strokeCells(st, firstCells(e, c), false);
        if (r) paintRegion(st, r);
    }

    function firstCells(e: React.PointerEvent, c: [number, number]): [number, number][] {
        const p = lastClick.current;
        return e.shiftKey && p?.texId === tex.id ? line(p.c[0], p.c[1], c[0], c[1]) : [c];
    }

    function rawCell(e: { clientX: number, clientY: number }): Cell {
        const [x, y] = point(e);
        return [Math.floor(x), Math.floor(y)];
    }

    function drawShape(end: Cell, shift: boolean) {
        const s = shaping.current, st = stroke.current;
        if (!s || !st) return;
        if (s.region && end[0] === s.end[0] && end[1] === s.end[1] && shift === s.shift) return;
        s.end = end;
        s.shift = shift;
        const to = shift ? constrain(s.kind, s.start, end) : end;
        setShapeBox(s.kind === "rect" ? boxOf(s.start, to) : null);
        resetStroke(st, s.region);
        const cells = s.kind === "custom" ? (s.def ? scriptShapeCells(s.def, s.start, to, filled) : []) : shapeCells(s.kind, s.start, to, filled);
        const r = strokeCells(st, cells.map(texCell), false);
        const all = unionRegion(s.region, r);
        s.region = r;
        if (all) {
            paintRegion(st, all);
            emitLive(st, all);
        }
    }

    function beginShape(e: React.PointerEvent<HTMLElement>) {
        e.currentTarget.setPointerCapture(e.pointerId);
        remember(project.id, tex);
        const st = startStroke({ brush, setting, tool: PEN, color: hexToValue(color), mask: onMask, layerId: layer.id, sel }, tex, layer);
        st.wrap = view.loop;
        rememberColor();
        stroke.current = st;
        const start = rawCell(e);
        shaping.current = { kind: SHAPE_KIND[tool], start, end: start, shift: e.shiftKey, region: null, def: SHAPE_KIND[tool] === "custom" ? shape : undefined };
        drawShape(start, e.shiftKey);
    }

    const onionIndex = onion && tex.frames.length > 1 ? (tex.frame + tex.frames.length - 1) % tex.frames.length : -1;
    const onionLayers = onionIndex >= 0 ? tex.frames[onionIndex].layers : null;

    useEffect(() => {
        if (onionLayers) onionCanvas.current?.getContext("2d")?.putImageData(toImageData(compositeLayers(onionLayers, tex.w, tex.h), tex.w, tex.h), 0, 0);
    }, [onionLayers]);

    function texCell(raw: Cell): Cell {
        if (!view.loop) return raw;
        const tx = Math.floor(raw[0] / tex.w), ty = Math.floor(raw[1] / tex.h);
        const x = raw[0] - tx * tex.w, y = raw[1] - ty * tex.h;
        return view.rotate ? unrotate(tileRotation(tx, ty, view.seed, tex.w === tex.h), x, y, tex.w, tex.h) : [x, y];
    }

    function tileTurn(raw: Cell) {
        if (!view.loop || !view.rotate) return 0;
        return tileRotation(Math.floor(raw[0] / tex.w), Math.floor(raw[1] / tex.h), view.seed, tex.w === tex.h);
    }

    function cell(e: { clientX: number, clientY: number }, clamp = false, free = false): [number, number] | null {
        const [x, y] = rawCell(e);
        if (clamp) return [Math.max(0, Math.min(tex.w - 1, x)), Math.max(0, Math.min(tex.h - 1, y))];
        if (view.loop && tool !== MOVE) return texCell([x, y]);
        if (free) return [x, y];
        return x < 0 || y < 0 || x >= tex.w || y >= tex.h ? null : [x, y];
    }

    function point(e: { clientX: number, clientY: number }): [number, number] {
        const r = canvas.current!.getBoundingClientRect();
        return [(e.clientX - r.left) / r.width * tex.w, (e.clientY - r.top) / r.height * tex.h];
    }

    function selectionOf(s: Selecting) {
        if (s.tool === SEL_RECT) return rectMask(tex.w, tex.h, s.start, s.end);
        if (s.tool === SEL_ELLIPSE) return ellipseMask(tex.w, tex.h, s.start, s.end);
        return polygonMask(tex.w, tex.h, s.points);
    }

    function beginMove(c: [number, number]) {
        if (onMask || !layer.px) return;
        const base = layerTarget(tex, layer, false);
        const area = sel ?? new Uint8Array(tex.w * tex.h).fill(1);
        const cleared = base.slice(), float = new Array(base.length).fill(0);
        for (let i = 0; i < base.length; i++) if (area[i]) { float[i] = base[i]; cleared[i] = 0; }
        remember(project.id, tex);
        moving.current = { start: c, base, cleared, float, sel: area, hadSel: !!sel, layerId: layer.id, offset: [0, 0], out: null };
    }

    function updateMove(c: [number, number]) {
        const m = moving.current!;
        const dx = c[0] - m.start[0], dy = c[1] - m.start[1];
        if (dx === m.offset[0] && dy === m.offset[1]) return;
        m.offset = [dx, dy];
        const out = m.cleared.slice();
        for (let y = 0; y < tex.h; y++) for (let x = 0; x < tex.w; x++) {
            const i = y * tex.w + x;
            if (!m.sel[i]) continue;
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= tex.w || ny >= tex.h) continue;
            if (m.float[i] & 0xff) out[ny * tex.w + nx] = m.float[i];
        }
        m.out = out;
        const layers = tex.layers.map(l => l.id === m.layerId ? { ...l, px: out } : l);
        canvas.current?.getContext("2d")?.putImageData(toImageData(compositeRegion(layers, tex.w, { x: 0, y: 0, w: tex.w, h: tex.h }), tex.w, tex.h), 0, 0);
        painted.current = { layers, w: tex.w, h: tex.h };
        if (m.hadSel) selectionStore.set(tex.id, shiftMask(m.sel, tex.w, tex.h, dx, dy));
    }

    function down(e: React.PointerEvent<HTMLElement>) {
        if (e.button === 2) {
            e.preventDefault();
            setRadial({ x: e.clientX, y: e.clientY, mode: e.ctrlKey ? "colors" : e.shiftKey ? "recent" : "tools" });
            return;
        }
        if (e.button !== 0) return;
        if (tool === SEL_RECT || tool === SEL_ELLIPSE || tool === SEL_LASSO) {
            const c = cell(e, true)!;
            e.currentTarget.setPointerCapture(e.pointerId);
            setSelecting({ tool, mode: modeOf(e), start: c, end: c, points: [point(e)] });
            return;
        }
        if (tool === GRADIENT && (grad.pen || !e.altKey)) {
            e.currentTarget.setPointerCapture(e.pointerId);
            grad.down(point(e), e);
            return;
        }
        const c = cell(e, false, freeTool && !e.altKey);
        if (!c) return;
        lastRaw.current = rawCell(e);
        if (tool === SEL_WAND) {
            const src = onMask ? layerTarget(tex, layer, true) : layerTarget(tex, layer, false);
            selectionStore.set(tex.id, combine(sel, wandMask(src, tex.w, tex.h, c[0], c[1]), modeOf(e)));
            return;
        }
        if (tool === MOVE) {
            e.currentTarget.setPointerCapture(e.pointerId);
            beginMove(c);
            return;
        }
        if (tool === PICKER || e.altKey) {
            const picked = pickColor(tex, c[0], c[1]);
            if (picked) setColor(picked);
            if (tool === PICKER && !toolHeld()) setTool(prevTool.current);
            return;
        }
        if (tool === EMISSION) return startLight(e, c);
        if (SHAPE_KIND[tool]) return beginShape(e);
        e.currentTarget.setPointerCapture(e.pointerId);
        remember(project.id, tex);
        const st = startStroke({ brush, setting, tool, color: hexToValue(color), mask: onMask, layerId: layer.id, sel }, tex, layer);
        st.wrap = view.loop;
        if (tool === PEN || tool === FILL) rememberColor();
        if (tool === FILL) {
            const out = fillStroke(st, c[0], c[1]);
            if (out) commitPixels(setData, tex.id, st.layerId, st.mask, out);
            return;
        }
        st.perfect = perfect && singleCell(brush, setting.size);
        stroke.current = st;
        last.current = c;
        const r = strokeCells(st, firstCells(e, c), false);
        if (r) paintRegion(st, r);
    }

    function showHover(raw: Cell | null, c: Cell | null) {
        const k = raw && c ? tileTurn(raw) : 0;
        const key = raw && c ? [raw[0], raw[1], c[0], c[1], k].join(",") : "";
        if (key === hoverCell.current) return;
        hoverCell.current = key;
        hoverTex.current = raw && c;
        const g = hoverRef.current;
        if (!g) return;
        if (raw && c) {
            g.setAttribute("transform", `translate(${raw[0]} ${raw[1]})` + (k ? ` rotate(${k * 90} .5 .5)` : ""));
            drawHover(c);
            g.style.display = "";
        } else g.style.display = "none";
    }

    useEffect(() => {
        if (hoverTex.current) drawHover(hoverTex.current);
    }, [brush, setting.size, setting.opacity, tool, grad.brushy]);

    function drawHover(c: [number, number]) {
        const g = hoverFill.current;
        if (!g) return;
        const brushy = !(tool === FILL || tool === PICKER || SELECT_TOOLS.includes(tool) || (tool === GRADIENT && !grad.brushy));
        const moving = brushy && (!!brush.stamp || !!brush.pattern);
        const key = [moving ? c.join(",") : "", brushy, brush.key, setting.size, setting.opacity, setting.angle, setting.sizeJitter, setting.angleJitter, setting.angleStep, setting.scatter].join("|");
        if (key === hoverKey.current) return;
        hoverKey.current = key;
        if (!brushy) { g.innerHTML = ""; return; }
        let seed = 7;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const alpha = .2 + .4 * setting.opacity / 100;
        const levels = new Map<number, string[]>();
        for (const [dx, dy, s] of stampCells(brush, setting.size, c[0], c[1], rnd, { angle: setting.angle })) {
            if (s <= 0) continue;
            const q = Math.max(1, Math.round(s * 20));
            const list = levels.get(q) ?? [];
            list.push(`M${dx} ${dy}h1v1h-1z`);
            levels.set(q, list);
        }
        g.innerHTML = [...levels].map(([q, d]) => `<path d="${d.join("")}" fill="#ffffff" fill-opacity="${(q / 20 * alpha).toFixed(3)}"/>`).join("");
    }

    function move(e: React.PointerEvent<HTMLElement>) {
        const raw = rawCell(e);
        showHover(raw, cell(e, false, freeTool));
        const selecting = selectingRef.current;
        if (selecting && e.buttons & 1) {
            const end = cell(e, true)!;
            const p = point(e);
            const lastP = selecting.points[selecting.points.length - 1];
            const points = selecting.tool === SEL_LASSO && Math.hypot(p[0] - lastP[0], p[1] - lastP[1]) > .3 ? [...selecting.points, p] : selecting.points;
            if (end[0] !== selecting.end[0] || end[1] !== selecting.end[1] || points !== selecting.points) setSelecting({ ...selecting, end, points });
            return;
        }
        if (moving.current && e.buttons & 1) {
            updateMove(cell(e, true)!);
            return;
        }
        if (grad.busy() && e.buttons & 1) {
            grad.move(point(e), e);
            return;
        }
        if (shaping.current && e.buttons & 1) {
            drawShape(rawCell(e), e.shiftKey);
            return;
        }
        if (!last.current || !stroke.current || !(e.buttons & 1)) return;
        const prev = lastRaw.current ?? raw;
        if (raw[0] === prev[0] && raw[1] === prev[1]) return;
        const st = stroke.current;
        const cells = line(prev[0], prev[1], raw[0], raw[1]).map(texCell);
        lastRaw.current = raw;
        const r = strokeCells(st, cells, true);
        if (r) paintRegion(st, r);
        last.current = cells[cells.length - 1];
    }

    function finish() {
        grad.up();
        const m = moving.current;
        if (m?.out) commitPixels(setData, tex.id, m.layerId, false, m.out);
        if (stroke.current) finishStroke(setData, stroke.current);
        if (stroke.current && last.current && !shaping.current) lastClick.current = { texId: tex.id, c: last.current };
        if (shaping.current) {
            const s = shaping.current;
            const to = s.shift ? constrain(s.kind, s.start, s.end) : s.end;
            if (s.kind === "line" && to[0] >= 0 && to[1] >= 0 && to[0] < tex.w && to[1] < tex.h) lastClick.current = { texId: tex.id, c: to };
        }
        shaping.current = null;
        setShapeBox(null);
        moving.current = null;
        last.current = null;
        stroke.current = null;
    }

    function end(e: React.PointerEvent<HTMLElement>) {
        const cur = selectingRef.current;
        const selecting = cur && { ...cur, end: cell(e, true)!, points: cur.tool === SEL_LASSO ? [...cur.points, point(e)] : cur.points };
        if (selecting) {
            const tiny = selecting.tool !== SEL_LASSO && selecting.start[0] === selecting.end[0] && selecting.start[1] === selecting.end[1];
            if (tiny && selecting.mode === "replace") selectionStore.set(tex.id, null);
            else selectionStore.set(tex.id, combine(sel, selectionOf(selecting), selecting.mode));
            setSelecting(null);
        }
        finish();
    }

    function paintTarget(e: React.PointerEvent<HTMLElement>) {
        const t = e.target as Element;
        return t === e.currentTarget || !!t.matches?.("[data-canvas], [data-tiles]");
    }

    function busy() {
        return !!(stroke.current || selectingRef.current || moving.current || shaping.current || grad.busy());
    }

    const single = !freeTool;
    const outline = useMemo(() => outlinePath(single ? [[0, 0]] : outlineCells(brush, setting.size)), [brush, setting.size, single]);

    const shown = selecting ? combine(sel, selectionOf(selecting), selecting.mode) : sel;
    const ants = useMemo(() => shown ? edgePath(shown, tex.w, tex.h) : "", [shown, tex.w, tex.h]);
    const size = { width: tex.w * scale, height: tex.h * scale };
    const cursor = tool === MOVE ? "move" : "crosshair";

    return (
        <div data-editor-root style={{ height: "100%", width: "100%", display: "flex", flexDirection: EDGE_FLEX[toolbarEdge] }}>
            <ToolStrip shared={shared} screen="texture" beside={grad.strip} />
            <div ref={areaRef} data-canvas-area data-zoom={scale} style={{ flex: 1, minWidth: 0, minHeight: 0, height: "100%", display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden", position: "relative", cursor: pan.current ? "grabbing" : cursor }}
                onPointerDown={e => {
                    if (e.button === 1) {
                        e.preventDefault();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        pan.current = { x: e.clientX, y: e.clientY, ox: offset[0], oy: offset[1] };
                        return;
                    }
                    if (paintTarget(e)) down(e);
                }}
                onPointerMove={e => {
                    const p = pan.current;
                    if (p) {
                        manual.current = true;
                        setOffset([p.ox + e.clientX - p.x, p.oy + e.clientY - p.y]);
                        return;
                    }
                    if (busy() || paintTarget(e)) move(e);
                    else showHover(null, null);
                }}
                onPointerUp={e => {
                    if (e.button === 1) pan.current = null;
                    else if (busy()) end(e);
                }}
                onLostPointerCapture={finish}
                onPointerLeave={() => showHover(null, null)}
                onAuxClick={e => e.preventDefault()}>
                {layout && (
                    <canvas ref={tilesCanvas} data-tiles
                        style={{
                            position: "absolute", left: layout.left, top: layout.top, width: layout.cols * sw, height: layout.rows * sh, imageRendering: "pixelated", cursor,
                            ...backdrop(bgMode, bgColor, checker, scale),
                            backgroundPosition: `${(layout.left - x0) % (scale * 2)}px ${(layout.top - y0) % (scale * 2)}px`
                        }} />
                )}
                <div style={{
                    position: "relative", ...size, flexShrink: 0,
                    transform: `translate(${offset[0]}px, ${offset[1]}px)`,
                    ...backdrop(bgMode, bgColor, checker, scale),
                    outline: onMask ? "2px solid var(--chosenWindowButtonBackground)" : "1px solid var(--primaryBorder)"
                }}>
                    {onionLayers && <canvas ref={onionCanvas} width={tex.w} height={tex.h} data-onion style={{ position: "absolute", inset: 0, ...size, imageRendering: "pixelated", opacity: .3, pointerEvents: "none" }} />}
                    <canvas ref={canvasRef} width={tex.w} height={tex.h} data-canvas
                        style={{ position: "absolute", inset: 0, ...size, imageRendering: "pixelated", cursor }} />
                    {pixelGrid && scale >= 4 && <div data-pixel-grid style={{
                        position: "absolute", inset: 0, pointerEvents: "none",
                        backgroundImage: "linear-gradient(to right, rgba(0,0,0,.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(0,0,0,.35) 1px, transparent 1px)",
                        backgroundSize: `${scale}px ${scale}px`
                    }} />}
                    {lightOn && <canvas ref={lightCanvas} width={tex.w} height={tex.h} data-light style={{ position: "absolute", inset: 0, ...size, imageRendering: "pixelated", pointerEvents: "none" }} />}
                    <svg viewBox={`0 0 ${tex.w} ${tex.h}`} preserveAspectRatio="none" data-outline style={{ position: "absolute", inset: 0, ...size, pointerEvents: "none", overflow: "visible" }}>
                            {ants && <path d={ants} stroke="#000000" strokeWidth={1} vectorEffect="non-scaling-stroke" fill="none" data-selection />}
                            {ants && (
                                <path d={ants} stroke="#ffffff" strokeWidth={1} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" fill="none">
                                    <animate attributeName="stroke-dashoffset" from="0" to="8" dur=".6s" repeatCount="indefinite" />
                                </path>
                            )}
                            {selecting?.tool === SEL_LASSO && (
                                <polyline points={selecting.points.map(p => p.join(",")).join(" ")} stroke="#ffffff" strokeWidth={1} vectorEffect="non-scaling-stroke" fill="none" />
                            )}
                            {grad.overlay}
                            <g ref={hoverRef} style={{ display: "none" }} data-hover>
                                <g ref={hoverFill} data-hover-fill />
                                <path d={outline} stroke="rgba(0,0,0,.6)" strokeWidth={3} vectorEffect="non-scaling-stroke" fill="none" />
                                <path d={outline} stroke="#ffffff" strokeWidth={1} vectorEffect="non-scaling-stroke" fill="none" />
                            </g>
                    </svg>
                    <RectSize box={selecting?.tool === SEL_RECT ? boxOf(selecting.start, selecting.end, tex.w, tex.h) : shapeBox ?? grad.box} w={tex.w} h={tex.h} />
                </div>
                {layout && view.seams && (
                    <div data-seams style={{
                        position: "absolute", inset: 0, pointerEvents: "none",
                        backgroundImage: "linear-gradient(to right, var(--accent) 1px, transparent 1px), linear-gradient(to bottom, var(--accent) 1px, transparent 1px)",
                        backgroundSize: `${sw}px ${sh}px`,
                        backgroundPosition: `${x0}px ${y0}px`,
                        opacity: .6
                    }} />
                )}
                {report && view.check && areaSize.w > 0 && <SeamOverlay report={report} area={areaSize} x0={x0} y0={y0} scale={scale} layout={layout} rotate={view.rotate} seed={view.seed} />}
                {report && view.check && <SeamBadge report={report} rotate={checkRotate} />}
                {wheel.hud}
                {view.cube && <CubePreview source={mainCanvas} stamp={stamp} w={tex.w} h={tex.h} onClose={() => canvasView.set({ cube: false })} />}
                {view.shader && <ShaderPreview data={data} setData={setData} path={tex.path} bottom={30 + (view.cube ? 232 : 0)} onClose={() => canvasView.set({ shader: false })} />}
                {view.edges && tex.w === tex.h && <EdgePreview source={mainCanvas} stamp={stamp} w={tex.w} h={tex.h} pairs={view.check ? report?.pairs : undefined} shift={view.cube ? 232 : 0} limit={areaSize.w * .45 - (view.cube ? 232 : 0)} onClose={() => canvasView.set({ edges: false })} />}
                <div className="dim small" data-status style={{ position: "absolute", left: 10, bottom: 6 }}>
                    {L(toolName(tool))} · {brush.name} · {setting.size}px · {setting.opacity}% · {layer.name}{onMask ? L(" · Mask") : ""}{tex.frames.length > 1 ? " · " + L("Frame {n}/{total}", { n: tex.frame + 1, total: tex.frames.length }) : ""} · {tex.w}×{tex.h} · {normalizeHex(color)}
                </div>
                <ReferenceWindows data={data} setData={setData} shared={shared} doc={tex.id} openBeside={props.openBeside} />
                <EditorKeys shared={shared} />
                <CarryBadge />
                {grad.bar}
                {sel && !selecting && tool !== GRADIENT && <SelectionBar projectId={project.id} setData={setData} tex={tex} layer={layer} mask={onMask} sel={sel} color={color} />}
                {radial && <ToolRadial shared={shared} x={radial.x} y={radial.y} mode={radial.mode} onClose={() => setRadial(null)} />}
            </div>
        </div>
    );
}
