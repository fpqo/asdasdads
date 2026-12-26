import { useEffect, useMemo, useRef, useState } from "react";
import type { PanelProps } from "vmrm-sdk";
import type { PackData } from "./pack";
import { Icon, IconButton, SvgIcon, type IconName } from "./icons";
import {
    CUSTOM_SHAPE, ELLIPSE, FILL, LINE, maskPreview, patternAt, PICKER, MOVE, RECT, SELECT_TOOLS, SHAPE_KIND, SHAPE_TOOLS, spacingStep, stampCells, stampTri, toolIcon, toolName,
    useBrushes, usePaintOptions, useShapes, type BrushInfo, type BrushSetting
} from "./brushes";
import { shapeCells, type Cell } from "./shapes";
import { scriptShapeCells, SHAPE_TEMPLATE, shapeError, type ShapeDef } from "./jsShape";
import { useJsReady } from "./jsBrush";
import { findTexture } from "./texture";
import { useSelection } from "./selection";
import { canRotate, finishRotation, rotateBy, rotateTo, useRotation } from "./rotateSel";
import { BrushAttrSliders, Slider } from "./panels";
import { L } from "./i18n";
import { useJob, type Job } from "./idleJob";

type P = PanelProps<PackData>;

const BOX = 24;

function seeded(seed: number) {
    let s = seed;
    return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function Section({ title, children }: { title: string, children: React.ReactNode }) {
    return (
        <div style={{ borderTop: "1px solid var(--subBorder)", paddingBottom: 4 }}>
            <div className="dim" style={{ fontSize: 11, padding: "6px 8px 2px" }}>{title}</div>
            {children}
        </div>
    );
}

function Toggle({ icon, label, title, on, data, onClick }: { icon: IconName, label: string, title: string, on: boolean, data: string, onClick: () => void }) {
    return (
        <div title={title} data-toggle={data} onClick={onClick} className="listElement"
            style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 24, padding: "0 8px", fontSize: 12, fontWeight: 100, color: on ? "var(--stressText)" : "var(--subText)" }}>
            <Icon name={icon} size={11} color={on ? "var(--stressText)" : "var(--darkText)"} />
            <span style={{ flex: 1 }}>{label}</span>
            <span style={{ fontSize: 10 }}>{on ? L("On") : L("Off")}</span>
        </div>
    );
}

function Preview({ svg, size, data, children }: { svg: string, size: number, data: string, children?: React.ReactNode }) {
    return (
        <div data-preview={data} style={{ position: "relative", margin: "4px 8px", height: size + 12, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "var(--glass-subsub)", border: "1px solid var(--subBorder)" }}>
            {svg ? <SvgIcon svg={svg} size={size} color="var(--stressText)" /> : null}
            {children}
        </div>
    );
}

type Sample = { w: number, h: number, on: Uint8Array };

function* tipJob(brush: BrushInfo, setting: BrushSetting, seed: number): Job<string> {
    yield;
    return maskPreview(stampCells(brush, setting.size, 0, 0, seeded(seed), setting));
}

const SAMPLE_STAMPS = 48;

function* sampleJob(brush: BrushInfo, setting: BrushSetting, seed: number): Job<Sample | null> {
    yield;
    const random = seeded(seed);
    const size = setting.size;
    const length = Math.max(24, size * 6);
    const step = Math.max(spacingStep(setting.spacing ?? brush.spacing, size), Math.ceil(length / SAMPLE_STAMPS));
    const reach = Math.ceil((setting.scatter ?? 0) / 100 * 64);
    const pad = (setting.sizeJitter ? 64 : size) + reach + 2;
    const gx = -pad, gy = -size - pad, gw = length + pad * 2 + 1, gh = size * 2 + pad * 2 + 1;
    const grid = new Uint8Array(gw * gh);
    let x0 = gw, y0 = gh, x1 = -1, y1 = -1;
    for (let x = 0; x <= length; x += step) {
        const y = Math.round(Math.sin(x / length * Math.PI * 2) * size);
        const t = stampTri(brush, size, x, y, random, setting);
        for (let i = 0; i < t.n; i++) {
            const dx = t.d[i * 3] + t.ox, dy = t.d[i * 3 + 1] + t.oy;
            if (!(t.d[i * 3 + 2] * patternAt(brush, x + dx, y + dy) > 0)) continue;
            const cx = x + dx - gx, cy = y + dy - gy;
            if (cx < 0 || cy < 0 || cx >= gw || cy >= gh) continue;
            grid[cy * gw + cx] = 1;
            if (cx < x0) x0 = cx;
            if (cx > x1) x1 = cx;
            if (cy < y0) y0 = cy;
            if (cy > y1) y1 = cy;
        }
        yield;
    }
    if (x1 < 0) return null;
    const w = x1 - x0 + 1, h = y1 - y0 + 1, on = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) on.set(grid.subarray((y + y0) * gw + x0, (y + y0) * gw + x0 + w), y * w);
    return { w, h, on };
}

function SampleView({ sample }: { sample: Sample | null }) {
    const ref = useRef<HTMLCanvasElement>(null);
    useEffect(() => {
        const c = ref.current;
        if (!c || !sample) return;
        c.width = sample.w;
        c.height = sample.h;
        const g = c.getContext("2d");
        if (!g) return;
        const m = getComputedStyle(c).color.match(/[\d.]+/g)?.map(Number) ?? [255, 255, 255];
        const img = g.createImageData(sample.w, sample.h);
        for (let i = 0; i < sample.on.length; i++) {
            if (!sample.on[i]) continue;
            img.data[i * 4] = m[0];
            img.data[i * 4 + 1] = m[1];
            img.data[i * 4 + 2] = m[2];
            img.data[i * 4 + 3] = 255;
        }
        g.putImageData(img, 0, 0);
    }, [sample]);
    return <canvas ref={ref} style={{ width: "100%", height: 34, objectFit: "contain", imageRendering: "pixelated", visibility: sample ? "visible" : "hidden" }} />;
}

function BrushSection({ shared }: { shared: P["shared"] }) {
    const { brush, setting, updateSetting } = useBrushes(shared);
    const { perfect, setPerfect } = usePaintOptions(shared);
    const [seed, setSeed] = useState(7);
    const deps = [brush.key, brush.stamp, brush.shape, brush.pattern, brush.spacing, JSON.stringify(setting), seed];
    const tip = useJob(() => tipJob(brush, setting, seed), deps, "");
    const sample = useJob(() => sampleJob(brush, setting, seed), deps, null);
    const jitter = !!(setting.angleJitter || setting.sizeJitter || setting.scatter);
    return (
        <Section title={brush.name}>
            <Preview svg={tip} size={96} data="brush-tip">
                {jitter && <div style={{ position: "absolute", right: 2, top: 2 }}><IconButton name="dice" title={L("Shuffle")} data="tool-shuffle" size={11} onClick={() => setSeed(s => s * 7 % 2147483647 + 1)} /></div>}
            </Preview>
            <div data-preview="brush-stroke" style={{ margin: "0 8px 4px", height: 40, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "var(--glass-subsub)", border: "1px solid var(--subBorder)", color: "var(--stressText)" }}>
                <SampleView sample={sample} />
            </div>
            <Slider label={L("Size")} min={1} max={64} value={setting.size} text={setting.size + "px"} field="tool-size" onChange={v => updateSetting({ size: v })} />
            <Slider label={L("Opacity")} min={1} max={100} value={setting.opacity} text={setting.opacity + "%"} field="tool-opacity" onChange={v => updateSetting({ opacity: v })} />
            <BrushAttrSliders setting={setting} update={updateSetting} />
            <Toggle icon="overlap" label={L("Overlap")} title={L("Overlap In Stroke")} on={setting.overlap} data="tool-overlap" onClick={() => updateSetting({ overlap: !setting.overlap })} />
            <Toggle icon="stairs" label={L("Pixel Perfect")} title={L("Pixel Perfect")} on={perfect} data="tool-perfect" onClick={() => setPerfect(!perfect)} />
        </Section>
    );
}

const BASIC: { tool: string, name: string, icon: IconName }[] = [
    { tool: LINE, name: "Line", icon: "line" },
    { tool: RECT, name: "Rectangle", icon: "rect" },
    { tool: ELLIPSE, name: "Ellipse", icon: "ellipse" }
];

function ShapeSection({ shared, tool, setTool }: { shared: P["shared"], tool: string, setTool: (t: string) => void }) {
    const { filled, setFilled } = usePaintOptions(shared);
    const { shapes, user, setUser, shape, setShapeId } = useShapes(shared);
    const ready = useJsReady();
    const custom = tool === CUSTOM_SHAPE;
    const [draft, setDraft] = useState<{ id: string, text: string } | null>(null);
    const text = draft && draft.id === shape.id ? draft.text : shape.script;
    const err = custom && ready ? shapeError(text, shape.lang ?? "js") : null;
    const preview = useMemo(() => {
        const a: Cell = [2, 2], b: Cell = [BOX - 3, BOX - 3];
        const kind = SHAPE_KIND[tool];
        const cells = kind === "custom" ? (ready ? scriptShapeCells(shape, a, b, filled) : []) : kind === "line" ? shapeCells("line", [2, BOX - 3], [BOX - 3, 2], filled) : shapeCells(kind, a, b, filled);
        return maskPreview(cells, { x: 0, y: 0, w: BOX, h: BOX });
    }, [tool, shape, filled, ready]);

    function pick(t: string, id?: string) {
        setTool(t);
        if (id) setShapeId(id);
    }

    function add(base?: ShapeDef) {
        const id = crypto.randomUUID();
        const def: ShapeDef = { id, name: base ? (base.name + " Copy").slice(0, 40) : "Shape " + (user.length + 1), script: base?.script ?? SHAPE_TEMPLATE, lang: base?.lang ?? "js" };
        setUser([...user, def]);
        pick(CUSTOM_SHAPE, id);
    }

    function commit() {
        if (!draft || draft.id !== shape.id || shape.builtin) return;
        setUser(user.map(s => s.id === shape.id ? { ...s, script: draft.text } : s));
    }

    function remove() {
        const rest = user.filter(s => s.id !== shape.id);
        setUser(rest);
        setShapeId(shapes[0].id);
    }

    const row = (key: string, on: boolean, icon: IconName, name: string, onClick: () => void, data: string) => (
        <div key={key} className="listElement" data-shape={data} title={name} onClick={onClick}
            style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 24, padding: "0 8px", fontSize: 12, fontWeight: 100, color: on ? "var(--stressText)" : undefined, backgroundColor: on ? "var(--glass-subsub)" : undefined, boxShadow: on ? "inset 2px 0 0 var(--chosenWindowButtonBackground)" : undefined }}>
            <Icon name={icon} size={11} color={on ? "var(--stressText)" : "var(--darkText)"} />
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</span>
        </div>
    );

    return (
        <Section title={L("Shapes")}>
            <Preview svg={preview} size={120} data="shape" />
            <Toggle icon="roller" label={L("Fill")} title={L("Filled Shapes")} on={filled} data="tool-fill" onClick={() => setFilled(!filled)} />
            <div style={{ borderTop: "1px solid var(--subBorder)", marginTop: 4 }} data-shape-list>
                {BASIC.map(b => row(b.tool, tool === b.tool, b.icon, L(b.name), () => pick(b.tool), b.tool))}
                {shapes.map(s => row(s.id, custom && shape.id === s.id, "burst", s.name, () => pick(CUSTOM_SHAPE, s.id), s.id))}
            </div>
            <div style={{ display: "flex", alignItems: "center", padding: "2px 4px" }}>
                <IconButton name="plus" title={L("New Script Shape")} data="shape-new" size={11} onClick={() => add()} />
                {custom && <IconButton name="clone" title={L("Duplicate")} data="shape-duplicate" size={12} onClick={() => add(shape)} />}
                {custom && !shape.builtin && <IconButton name="trash" title={L("Delete")} data="shape-delete" size={12} onClick={remove} />}
            </div>
            {custom && (
                <div style={{ padding: "2px 8px" }}>
                    {!shape.builtin && (
                        <input className="textInput" value={shape.name} spellCheck={false} data-field="shape-name" title={L("Name")}
                            onChange={e => setUser(user.map(s => s.id === shape.id ? { ...s, name: e.target.value.slice(0, 40) } : s))}
                            style={{ width: "100%", boxSizing: "border-box", height: 22, fontSize: 12, marginBottom: 4 }} />
                    )}
                    <textarea className="textInput" value={text} spellCheck={false} readOnly={shape.builtin} data-field="shape-script" title={shape.builtin ? L("Built-in (Duplicate To Edit)") : L("Script")}
                        onChange={e => setDraft({ id: shape.id, text: e.target.value })} onBlur={commit}
                        style={{ width: "100%", boxSizing: "border-box", height: 150, resize: "vertical", fontFamily: "monospace", fontSize: 11, borderColor: err ? "var(--dangerText, #d55)" : undefined, opacity: shape.builtin ? .75 : 1 }} />
                    {err && <div data-shape-error style={{ fontSize: 11, color: "var(--dangerText, #d55)", wordBreak: "break-word" }}>{err}</div>}
                    <div className="dim" style={{ fontSize: 10, lineHeight: 1.5 }}>(a, b, {"{"} line, poly, fill, rect, plot, filled, cx, cy, w, h {"}"})</div>
                </div>
            )}
        </Section>
    );
}

function RotateSection(props: P) {
    const tex = findTexture(props.data, props.activeDoc);
    useSelection(tex?.id);
    const angle = useRotation(tex);
    const ok = canRotate(tex);
    if (!tex) return null;
    const target = { projectId: props.project.id, setData: props.setData, tex };
    return (
        <Section title={L("Rotate")}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "6px 8px" }}>
                <IconButton name="undo" title="-5°" data="rotate-ccw" disabled={!ok} onClick={() => rotateBy(target, -5)} />
                <span data-rotate-angle style={{ fontSize: 22, fontWeight: 100, minWidth: 64, textAlign: "center", color: ok ? "var(--stressText)" : "var(--darkText)" }}>{angle}°</span>
                <IconButton name="redo" title="+5°" data="rotate-cw" disabled={!ok} onClick={() => rotateBy(target, 5)} />
            </div>
            {ok ? (
                <>
                    <Slider label={L("Angle")} min={-180} max={180} step={5} value={angle} text={angle + "°"} field="rotate-angle" onChange={v => rotateTo(target, v)} />
                    <div style={{ display: "flex", padding: "2px 4px", gap: 2 }}>
                        <div className="listElement" title={L("Apply")} data-rotate="apply" onClick={() => finishRotation(target, true)} style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, minHeight: 24, padding: "0 6px", fontSize: 12, fontWeight: 100 }}>
                            <Icon name="check" size={11} color="var(--darkText)" />{L("Apply")}
                        </div>
                        <div className="listElement" title={L("Cancel")} data-rotate="cancel" onClick={() => finishRotation(target, false)} style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, minHeight: 24, padding: "0 6px", fontSize: 12, fontWeight: 100 }}>
                            <Icon name="xmark" size={11} color="var(--darkText)" />{L("Cancel")}
                        </div>
                    </div>
                </>
            ) : (
                <div className="dim" style={{ fontSize: 11, textAlign: "center", padding: "0 8px 4px" }}>{L("No Selection")}</div>
            )}
        </Section>
    );
}

export function ToolPanel(props: P) {
    const { shared } = props;
    const { tool, setTool } = useBrushes(shared);
    const shape = SHAPE_TOOLS.includes(tool);
    const select = SELECT_TOOLS.includes(tool) || tool === MOVE;
    const plain = tool === FILL || tool === PICKER;
    return (
        <div data-tool-panel={tool} style={{ height: "100%", overflowY: "auto" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 8px 6px" }} title={L(toolName(tool))}>
                <SvgIcon svg={toolIcon(tool)} size={16} color="var(--stressText)" />
                <span style={{ fontSize: 13, fontWeight: 100, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{L(toolName(tool))}</span>
            </div>
            {shape && <ShapeSection shared={shared} tool={tool} setTool={setTool} />}
            {select && <RotateSection {...props} />}
            {!select && !plain && <BrushSection shared={shared} />}
        </div>
    );
}
