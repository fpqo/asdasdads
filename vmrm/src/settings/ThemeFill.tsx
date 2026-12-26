import { useEffect, useRef, useState } from "react";
import { Icons } from "../ui/icons";
import { createStore, errorText, showNotice, useStore } from "../system/store";
import { panelEffects, projectTypes } from "../system/plugin/loader";
import { useTr } from "../system/i18n";
import { PluginIcon } from "../ui/common";
import { HOST_SURFACES } from "../workspace/Docks";
import {
    ALL_PANELS, FITS, KINDS, LOOK_DEFAULT, LOOK_RANGE, MAX_LAYERS, MAX_STOPS, OWN_LOOK, REGIONS, fontValue, gradientCss, imageSize, imageUrls, isPlainLook, newGradient, newImage, putImage, regionCss,
    type Fit, type LookNumber, type PanelLook, type GradientKind, type GradientLayer, type ImageLayer, type Layer, type RegionId, type RegionStyle, type Stop, type ThemeStyle
} from "../system/themeStyle";

type SetStyle = (f: (s: ThemeStyle) => ThemeStyle) => void;
type Update<T> = (f: (v: T) => T) => void;

const KIND_LABEL: Record<GradientKind, string> = { linear: "Linear", radial: "Radial", conic: "Conic" };
const FIT_LABEL: Record<Fit, string> = { cover: "Cover", contain: "Contain", stretch: "Stretch", tile: "Tile", center: "Center" };
const SHAPE_LABEL = { ellipse: "Ellipse", circle: "Circle" };
const ANCHORS: [number, number, string][] = [
    [0, 0, "Top Left"], [50, 0, "Top"], [100, 0, "Top Right"],
    [0, 50, "Left"], [50, 50, "Center"], [100, 50, "Right"],
    [0, 100, "Bottom Left"], [50, 100, "Bottom"], [100, 100, "Bottom Right"]
];
const FONTS = ["Yu Gothic UI", "Meiryo UI", "BIZ UDPGothic", "BIZ UDGothic", "MS UI Gothic", "Segoe UI", "Noto Sans JP", "Consolas", "Cascadia Code", "system-ui", "sans-serif", "serif", "monospace"];
const EMPTY: RegionStyle = { layers: [], opacity: 100 };

function rgba(c: string) {
    return [1, 3, 5, 7].map(i => i < c.length ? parseInt(c.slice(i, i + 2), 16) : 255);
}

function hexOf(ch: number[]) {
    const [r, g, b, a] = ch.map(n => Math.round(Math.min(255, Math.max(0, n))));
    return "#" + [r, g, b].map(n => n.toString(16).padStart(2, "0")).join("") + (a >= 255 ? "" : a.toString(16).padStart(2, "0"));
}

function mixAt(stops: Stop[], p: number) {
    const s = [...stops].sort((a, b) => a.p - b.p);
    if (p <= s[0].p) return s[0].c;
    if (p >= s[s.length - 1].p) return s[s.length - 1].c;
    const i = s.findIndex(x => x.p >= p);
    const a = s[i - 1], b = s[i];
    const t = b.p === a.p ? 0 : (p - a.p) / (b.p - a.p);
    const ca = rgba(a.c), cb = rgba(b.c);
    return hexOf(ca.map((v, k) => v + (cb[k] - v) * t));
}

function Range({ label, min, max, value, unit, field, title, onChange }: { label: string, min: number, max: number, value: number, unit: string, field: string, title?: string, onChange: (v: number) => void }) {
    const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v)));
    return (
        <label className="fillRange" title={title ?? label} data-field={field}>
            <span className="dim">{label}</span>
            <input type="range" min={min} max={max} value={value} onChange={e => onChange(clamp(+e.target.value))} />
            <input className="textInput fillNum" type="number" min={min} max={max} value={value} onChange={e => { if (e.target.value !== "") onChange(clamp(+e.target.value)); }} />
            <span className="dim">{unit}</span>
        </label>
    );
}

function Toggle({ on, label, title, field, onChange }: { on: boolean, label: string, title?: string, field: string, onChange: (v: boolean) => void }) {
    return (
        <div className="fillToggle" title={title ?? label} data-field={field} onClick={() => onChange(!on)}>
            <span className={"switch" + (on ? " on" : "")} />
            <span>{label}</span>
        </div>
    );
}

function Choice<T extends string>({ value, list, labels, field, onChange }: { value: T, list: readonly T[], labels: Record<T, string>, field: string, onChange: (v: T) => void }) {
    return (
        <div className="choice" data-field={field}>
            {list.map(v => <div key={v} className={"choiceItem" + (v === value ? " chosen" : "")} data-choice={v} onClick={() => onChange(v)}>{labels[v]}</div>)}
        </div>
    );
}

function StopBar({ g, chosen, setChosen, set }: { g: GradientLayer, chosen: number, setChosen: (i: number) => void, set: Update<GradientLayer> }) {
    const bar = useRef<HTMLDivElement>(null);
    const css = `linear-gradient(90deg, ${[...g.stops].sort((a, b) => a.p - b.p).map(s => `${s.c} ${s.p}%`).join(", ")})`;
    const at = (x: number) => {
        const r = bar.current!.getBoundingClientRect();
        return Math.round(Math.min(100, Math.max(0, (x - r.left) / r.width * 100)));
    };
    function add(e: React.MouseEvent) {
        if (g.stops.length >= MAX_STOPS) return;
        const p = at(e.clientX);
        set(l => ({ ...l, stops: [...l.stops, { c: mixAt(l.stops, p), p }] }));
        setChosen(g.stops.length);
    }
    function drag(e: React.PointerEvent<HTMLSpanElement>, i: number) {
        e.preventDefault();
        setChosen(i);
        const el = e.currentTarget;
        el.setPointerCapture(e.pointerId);
        const move = (ev: PointerEvent) => {
            const p = at(ev.clientX);
            set(l => ({ ...l, stops: l.stops.map((s, k) => k === i ? { ...s, p } : s) }));
        };
        const up = () => {
            el.removeEventListener("pointermove", move);
            el.removeEventListener("pointerup", up);
            el.removeEventListener("pointercancel", up);
        };
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", up);
    }
    return (
        <div className="stopBar" data-stop-bar>
            <div ref={bar} className="stopTrack checker" title="Add Stop" data-action="stop-add" onClick={add}><span style={{ background: css }} /></div>
            <div className="stopMarks">
                {g.stops.map((s, i) => (
                    <span key={i} className={"stopMark" + (i === chosen ? " chosen" : "")} style={{ left: s.p + "%" }} title={s.p + "%"} data-stop={i}
                        onPointerDown={e => drag(e, i)}><i style={{ background: s.c }} /></span>
                ))}
            </div>
        </div>
    );
}

function GradientControls({ g, set, fixable }: { g: GradientLayer, set: Update<GradientLayer>, fixable: boolean }) {
    const [chosen, setChosen] = useState(0);
    const i = Math.min(chosen, g.stops.length - 1);
    const stop = g.stops[i];
    const ch = rgba(stop.c);
    const setStop = (f: (s: Stop) => Stop) => set(l => ({ ...l, stops: l.stops.map((s, k) => k === i ? f(s) : s) }));
    return (
        <div className="fillBody">
            <div className="fillRow">
                <Choice value={g.kind} list={KINDS} labels={KIND_LABEL} field="fill-kind" onChange={kind => set(l => ({ ...l, kind }))} />
                <Toggle on={g.repeat} label="Repeat" field="fill-repeat" onChange={repeat => set(l => ({ ...l, repeat }))} />
                {fixable && <Toggle on={g.fixed} label="Fixed" title="Align to Window" field="fill-fixed" onChange={fixed => set(l => ({ ...l, fixed }))} />}
            </div>
            <StopBar g={g} chosen={i} setChosen={setChosen} set={set} />
            <div className="fillRow">
                <input type="color" title="Color" data-field="stop-color" value={hexOf([ch[0], ch[1], ch[2], 255])}
                    onChange={e => setStop(s => ({ ...s, c: hexOf([...rgba(e.target.value).slice(0, 3), rgba(s.c)[3]]) }))} />
                <Range label="Alpha" min={0} max={100} value={Math.round(ch[3] / 2.55)} unit="%" field="stop-alpha"
                    onChange={v => setStop(s => ({ ...s, c: hexOf([...rgba(s.c).slice(0, 3), v * 2.55]) }))} />
                <Range label="Position" min={0} max={100} value={stop.p} unit="%" field="stop-pos" onChange={p => setStop(s => ({ ...s, p }))} />
                <div className={"fillIcon" + (g.stops.length <= 2 ? " disabled" : "")} title="Delete Stop" data-action="stop-delete"
                    onClick={() => { set(l => ({ ...l, stops: l.stops.filter((_, k) => k !== i) })); setChosen(Math.max(0, i - 1)); }}><Icons.close size={12} /></div>
            </div>
            <div className="fillRow">
                {g.kind !== "radial" && <Range label="Angle" min={0} max={360} value={g.angle} unit="°" field="fill-angle" onChange={angle => set(l => ({ ...l, angle }))} />}
                {g.kind !== "linear" && <Range label="X" min={0} max={100} value={g.x} unit="%" field="fill-x" onChange={x => set(l => ({ ...l, x }))} />}
                {g.kind !== "linear" && <Range label="Y" min={0} max={100} value={g.y} unit="%" field="fill-y" onChange={y => set(l => ({ ...l, y }))} />}
                {g.kind === "radial" && <Choice value={g.shape} list={["ellipse", "circle"] as const} labels={SHAPE_LABEL} field="fill-shape" onChange={shape => set(l => ({ ...l, shape }))} />}
            </div>
        </div>
    );
}

function ImageControls({ l, set, fixable, url, onReplace }: { l: ImageLayer, set: Update<ImageLayer>, fixable: boolean, url?: string, onReplace: () => void }) {
    return (
        <div className="fillBody">
            <div className="fillRow">
                <span className="fillThumb checker">{url && <img src={url} alt="" draggable={false} />}</span>
                <span className="dim small">{l.w} × {l.h}</span>
                <div className="fillAdd" title="Replace Image" data-action="fill-replace" onClick={onReplace}><Icons.image size={12} /><span>Replace</span></div>
                {fixable && <Toggle on={l.fixed} label="Fixed" title="Align to Window" field="fill-fixed" onChange={fixed => set(v => ({ ...v, fixed }))} />}
            </div>
            <div className="fillRow">
                <Choice value={l.fit} list={FITS} labels={FIT_LABEL} field="fill-fit" onChange={fit => set(v => ({ ...v, fit }))} />
            </div>
            <div className="fillRow">
                <div className="anchorGrid" title="Position" data-field="fill-anchor">
                    {ANCHORS.map(([x, y, t]) => <span key={t} title={t} data-anchor={x + "," + y} className={l.x === x && l.y === y ? "chosen" : ""} onClick={() => set(v => ({ ...v, x, y }))} />)}
                </div>
                {(l.fit === "tile" || l.fit === "center") && <Range label="Scale" min={5} max={400} value={l.scale} unit="%" field="fill-scale" onChange={scale => set(v => ({ ...v, scale }))} />}
                <Range label="Opacity" min={0} max={100} value={l.opacity} unit="%" field="fill-opacity" onChange={opacity => set(v => ({ ...v, opacity }))} />
            </div>
        </div>
    );
}

function layerSwatch(l: Layer, urls: Record<string, string>) {
    if (l.type === "gradient") return gradientCss(l);
    return urls[l.file] ? `url("${urls[l.file]}") center / cover no-repeat` : "none";
}

function RegionCard({ id, label, base, value, urls, onChange }: { id: RegionId, label: string, base: string, value: RegionStyle | undefined, urls: Record<string, string>, onChange: Update<RegionStyle> }) {
    const r = value ?? EMPTY;
    const [open, setOpen] = useState<number | null>(null);
    const file = useRef<HTMLInputElement>(null);
    const target = useRef<number | null>(null);
    const full = r.layers.length >= MAX_LAYERS;
    const fixable = id !== "window";

    function setLayer<T extends Layer>(i: number, f: (l: T) => T) {
        onChange(v => ({ ...v, layers: v.layers.map((l, k) => k === i ? f(l as T) : l) }));
    }
    function move(i: number, d: number) {
        const j = i + d;
        if (j < 0 || j >= r.layers.length) return;
        onChange(v => {
            const layers = [...v.layers];
            [layers[i], layers[j]] = [layers[j], layers[i]];
            return { ...v, layers };
        });
        if (open === i) setOpen(j);
    }
    function remove(i: number) {
        onChange(v => ({ ...v, layers: v.layers.filter((_, k) => k !== i) }));
        setOpen(null);
    }
    function pickImage(at: number | null) {
        if (at === null && full) return;
        target.current = at;
        file.current?.click();
    }
    async function addImage(files: FileList | null) {
        const f = files?.[0];
        if (!f) return;
        try {
            const bytes = new Uint8Array(await f.arrayBuffer());
            const fileId = await putImage(bytes);
            const { w, h } = await imageSize(imageUrls.get()[fileId]);
            const at = target.current;
            if (at !== null) {
                setLayer<ImageLayer>(at, l => ({ ...l, file: fileId, w, h }));
            } else {
                onChange(v => ({ ...v, layers: [newImage(fileId, w, h), ...v.layers] }));
                setOpen(0);
            }
        } catch (e) {
            showNotice(errorText(e));
        }
    }

    return (
        <div className="fillRegion" data-region={id}>
            <div className="fillHead">
                <span className="fillSwatch checker"><span style={{ background: regionCss(id, r, urls, true) || `var(--${base})` }} /></span>
                <span className="fillName">{label}</span>
                {fixable && <Range label="Opacity" min={0} max={100} value={r.opacity} unit="%" field="region-opacity" onChange={opacity => onChange(v => ({ ...v, opacity }))} />}
                <div className="fillHeadRight">
                    <div className={"fillAdd" + (full ? " disabled" : "")} title="Add Gradient" data-action="fill-add-gradient"
                        onClick={() => { if (full) return; onChange(v => ({ ...v, layers: [newGradient(getComputedStyle(document.documentElement).getPropertyValue("--" + base).trim().match(/^#[0-9a-f]{6}$/i)?.[0].toLowerCase() ?? "#263238"), ...v.layers] })); setOpen(0); }}>
                        <Icons.fill size={12} /><span>Gradient</span>
                    </div>
                    <div className={"fillAdd" + (full ? " disabled" : "")} title="Add Image" data-action="fill-add-image" onClick={() => pickImage(null)}>
                        <Icons.image size={12} /><span>Image</span>
                    </div>
                    <input ref={file} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden data-fill-file={id}
                        onChange={e => { addImage(e.target.files); e.target.value = ""; }} />
                </div>
            </div>
            {r.layers.map((l, i) => (
                <div key={i} className={"fillLayer" + (open === i ? " open" : "") + (l.on ? "" : " off")} data-layer={i}>
                    <div className="fillLayerHead" onClick={() => setOpen(open === i ? null : i)}>
                        {open === i ? <Icons.chevronDown size={10} /> : <Icons.chevronRight size={10} />}
                        <span className="fillSwatch checker"><span style={{ background: layerSwatch(l, urls) }} /></span>
                        {l.type === "gradient" ? <Icons.fill size={11} /> : <Icons.image size={11} />}
                        <span>{l.type === "gradient" ? KIND_LABEL[l.kind] : FIT_LABEL[l.fit]}</span>
                        <div className="fillTools" onClick={e => e.stopPropagation()}>
                            <div className="fillIcon" title={l.on ? "Hide" : "Show"} data-action="fill-toggle" onClick={() => setLayer(i, x => ({ ...x, on: !x.on }))}>
                                {l.on ? <Icons.eye size={12} /> : <Icons.eyeSlash size={12} />}
                            </div>
                            <div className={"fillIcon" + (i === 0 ? " disabled" : "")} title="Move Up" data-action="fill-up" onClick={() => move(i, -1)}><Icons.up size={11} /></div>
                            <div className={"fillIcon" + (i === r.layers.length - 1 ? " disabled" : "")} title="Move Down" data-action="fill-down" onClick={() => move(i, 1)}><Icons.down size={11} /></div>
                            <div className="fillIcon" title="Delete" data-action="fill-delete" onClick={() => remove(i)}><Icons.trash size={11} /></div>
                        </div>
                    </div>
                    {open === i && (l.type === "gradient"
                        ? <GradientControls g={l} set={f => setLayer<GradientLayer>(i, f)} fixable={fixable} />
                        : <ImageControls l={l} set={f => setLayer<ImageLayer>(i, f)} fixable={fixable} url={urls[l.file]} onReplace={() => pickImage(i)} />)}
                </div>
            ))}
        </div>
    );
}

export function FillEditor({ style, setStyle }: { style: ThemeStyle, setStyle: SetStyle }) {
    const urls = useStore(imageUrls);
    return (
        <div className="fillEditor" data-fill-editor>
            <div className="themeSection"><Icons.fill size={13} /><span>Fill</span></div>
            <div className="fillRow fillPad">
                <Range label="Surfaces" title="Opacity of unfilled areas, bars, lists and highlights when something is filled" min={0} max={100} value={style.glass} unit="%" field="theme-glass"
                    onChange={v => setStyle(s => ({ ...s, glass: v }))} />
            </div>
            {REGIONS.map(r => (
                <RegionCard key={r.id} id={r.id} label={r.label} base={r.base} value={style.regions[r.id]} urls={urls}
                    onChange={f => setStyle(s => ({ ...s, regions: { ...s.regions, [r.id]: f(s.regions[r.id] ?? EMPTY) } }))} />
            ))}
            <PanelLookEditor style={style} setStyle={setStyle} />
        </div>
    );
}

const LOOK_FIELDS: { key: LookNumber, label: string, title: string, unit: string }[] = [
    { key: "opacity", label: "Opacity", title: "Opacity of the panel background", unit: "%" },
    { key: "lines", label: "Lines", title: "Opacity of borders and scrollbars, relative to the panel", unit: "%" },
    { key: "blur", label: "Blur", title: "Blur the window behind the panel", unit: "px" },
    { key: "brightness", label: "Brightness", title: "Brightness of the window behind the panel", unit: "%" },
    { key: "saturate", label: "Saturation", title: "Saturation of the window behind the panel", unit: "%" }
];

function lookSummary(l: PanelLook, effect: string) {
    return [effect, ...LOOK_FIELDS.filter(f => l[f.key] !== LOOK_DEFAULT[f.key]).map(f => `${f.label} ${l[f.key]}${f.unit}`)].filter(Boolean).join(" · ");
}

export type LookPick = { id: string, title: string, icon?: string, surface?: boolean, shape?: "strip" | "round", float?: boolean };
export const lookPreview = createStore<LookPick | null>(null);

export function PanelLookEditor({ style, setStyle }: { style: ThemeStyle, setStyle: SetStyle }) {
    const tr = useTr();
    const types = useStore(projectTypes);
    const effects = useStore(panelEffects);
    const effectName = (key: string) => { const e = effects.find(x => x.key === key); return e ? tr(e.plugin, e.name) : key; };
    const [open, setOpen] = useState<string | null>(null);
    const seen = new Set<string>();
    const panels: LookPick[] = types.flatMap(t => (t.panels ?? []).flatMap(p => seen.has(p.id) ? [] : (seen.add(p.id), [{ id: p.id, icon: p.icon, title: tr(t.plugin, p.title) }])));
    const surfaces: LookPick[] = [
        ...types.flatMap(t => (t.surfaces ?? []).flatMap(s => seen.has(s.id) ? [] : (seen.add(s.id), [{ id: s.id, icon: s.icon, title: tr(t.plugin, s.title), surface: true, shape: s.shape, float: s.float }]))),
        ...HOST_SURFACES.flatMap(s => seen.has(s.id) ? [] : (seen.add(s.id), [{ id: s.id, icon: s.icon, title: s.title, surface: true, shape: s.shape, float: s.float }]))
    ];
    const list: LookPick[] = [{ id: ALL_PANELS, title: "All Panels" }, ...panels, ...surfaces];
    const looks = style.panels ?? {};
    const allLook = looks[ALL_PANELS];

    useEffect(() => {
        lookPreview.set(open ? list.find(p => p.id === open) ?? null : null);
    }, [open, list.map(p => p.id + p.title).join()]);
    useEffect(() => () => lookPreview.set(null), []);

    function setLook(id: string, f: (l: PanelLook) => PanelLook) {
        setStyle(s => {
            const next = { ...(s.panels ?? {}) };
            const own = id === ALL_PANELS || OWN_LOOK.has(id);
            const all = own ? undefined : next[ALL_PANELS];
            const l = f(next[id] ?? all ?? LOOK_DEFAULT);
            const inherit = own || !all || isPlainLook(all);
            if (isPlainLook(l) && inherit) delete next[id];
            else next[id] = l;
            return { ...s, panels: next };
        });
    }

    function clearLook(id: string) {
        setStyle(s => {
            const next = { ...(s.panels ?? {}) };
            delete next[id];
            return { ...s, panels: next };
        });
    }

    if (!panels.length) return null;
    return (
        <>
            <div className="themeSection"><Icons.columns size={13} /><span>Each Panel</span></div>
            <div className="fillRegion" data-panel-looks>
                {list.map(p => {
                    const own = looks[p.id];
                    const inherited = !own && p.id !== ALL_PANELS && !OWN_LOOK.has(p.id) && !!allLook && !isPlainLook(allLook);
                    const look = own ?? (inherited ? allLook : undefined);
                    const on = open === p.id;
                    return (
                        <div key={p.id} className={"fillLayer" + (on ? " open" : "")} data-panel-look={p.id}>
                            <div className="fillLayerHead" title={p.id === ALL_PANELS ? "Used by every panel and part without its own style" : OWN_LOOK.has(p.id) ? p.id + " (not affected by All Panels)" : p.id} onClick={() => setOpen(on ? null : p.id)}>
                                {on ? <Icons.chevronDown size={10} /> : <Icons.chevronRight size={10} />}
                                {p.id === ALL_PANELS ? <Icons.columns size={11} /> : <PluginIcon icon={p.icon} size={11} />}
                                <span>{p.title}</span>
                                {inherited && <span className="dim small lookSummary" title="Same as All Panels" data-inherited>All</span>}
                                {own && <span className="dim small lookSummary" title={lookSummary(own, own.effect ? effectName(own.effect) : "")}>{[own.effect ? effectName(own.effect) : "", own.motion ? "Motion" : "", own.opacity !== 100 ? own.opacity + "%" : "", own.blur ? own.blur + "px" : ""].filter(Boolean).join(" · ") || "•"}</span>}
                                {own && <div className="fillTools" onClick={e => e.stopPropagation()}>
                                    <div className="fillIcon" title={p.id === ALL_PANELS || OWN_LOOK.has(p.id) || !allLook ? "Reset" : "Use All Panels"} data-action="panel-look-reset" onClick={() => clearLook(p.id)}><Icons.reload size={11} /></div>
                                </div>}
                            </div>
                            {on && (
                                <div className="fillBody">
                                    {(effects.length > 0 || !!look?.effect) && <div className="fillRow">
                                        <div className="choice" data-field="panel-look-effect">
                                            {[{ key: "", label: "None", title: "No effect" }, ...effects.map(e => ({ key: e.key, label: tr(e.plugin, e.name), title: e.title ? tr(e.plugin, e.title) : tr(e.plugin, e.name) }))].map(e => (
                                                <div key={e.key} className={"choiceItem" + ((look?.effect ?? "") === e.key ? " chosen" : "")} data-choice={e.key || "none"} title={e.title}
                                                    onClick={() => setLook(p.id, l => ({ ...l, effect: e.key }))}>{e.label}</div>
                                            ))}
                                            {!!look?.effect && !effects.some(e => e.key === look.effect) && <div className="choiceItem chosen" title="Plugin not found" data-choice="missing"><Icons.warning size={10} /> {look.effect}</div>}
                                        </div>
                                    </div>}
                                    {!!look?.effect && (p.id === ALL_PANELS || p.float) && <div className="fillRow">
                                        <Toggle on={!!look.motion} label="Motion" field="panel-look-motion" title="Menus, the radial menu and the selection bar pop in and stretch toward the cursor (needs effect support)"
                                            onChange={v => setLook(p.id, l => ({ ...l, motion: v }))} />
                                    </div>}
                                    <div className="fillRow">
                                    {LOOK_FIELDS.map(f => (
                                        <Range key={f.key} label={f.label} title={f.title} min={LOOK_RANGE[f.key][0]} max={LOOK_RANGE[f.key][1]} value={(look ?? LOOK_DEFAULT)[f.key]} unit={f.unit}
                                            field={"panel-look-" + f.key} onChange={v => setLook(p.id, l => ({ ...l, [f.key]: v }))} />
                                    ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </>
    );
}

export function OtherEditor({ style, setStyle }: { style: ThemeStyle, setStyle: SetStyle }) {
    const font = fontValue(style.font);
    const bad = !!style.font.trim() && !font;
    return (
        <div className="fillEditor">
            <div className="themeSection"><Icons.font size={13} /><span>Font</span></div>
            <div className="fillRow fillPad">
                <input className="textInput" list="vmrm-theme-fonts" value={style.font} placeholder="Default" spellCheck={false} data-field="theme-font"
                    style={{ borderColor: bad ? "var(--danger)" : undefined }} onChange={e => setStyle(s => ({ ...s, font: e.target.value }))} />
                <datalist id="vmrm-theme-fonts">{FONTS.map(f => <option key={f} value={f} />)}</datalist>
                <span className="fontSample" style={{ fontFamily: font || undefined }}>Aa あア 123</span>
            </div>
            <div className="themeSection"><Icons.code size={13} /><span>CSS</span></div>
            <div className="fillPad">
                <textarea className="textInput themeCss" value={style.css} spellCheck={false} data-field="theme-css"
                    placeholder={".tab.chosen {\n    box-shadow: inset 0 -2px 0 var(--accent);\n}"} onChange={e => setStyle(s => ({ ...s, css: e.target.value }))} />
            </div>
        </div>
    );
}
