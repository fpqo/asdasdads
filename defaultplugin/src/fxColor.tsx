import { small } from "./section";
import { argbHex, comp, gradientStops, parseHex, rgbHex, type Json } from "./fxModel";
import { cp, Field, Group, Input, Pick, Row, Sub, tkey, useFx, write, type PE } from "./fxFields";
import { L } from "./i18n";

type RGBA = [number, number, number, number];
const T = (...p: (string | number)[]) => cp("particle_appearance_tinting", ...p);
const INTERP = "v.particle_age / v.particle_lifetime";

function rgba(c: Json): RGBA | null {
    if (typeof c === "string") return parseHex(c);
    if (Array.isArray(c) && c.slice(0, 3).every(x => typeof x === "number")) return [c[0], c[1], c[2], typeof c[3] === "number" ? c[3] : 1];
    return null;
}

function modeOf(color: Json) {
    if (color === undefined) return "none";
    if (typeof color === "string") return "static";
    if (Array.isArray(color)) return "expression";
    if (color && typeof color === "object" && color.gradient !== undefined) return "gradient";
    return "expression";
}

function key(t: number, taken: Set<string>) {
    let v = Math.round(t * 1000) / 1000;
    let k = tkey(v);
    while (taken.has(k)) { v = Math.round((v + .001) * 1000) / 1000; k = tkey(v); }
    taken.add(k);
    return k;
}

function css(c: RGBA) {
    return `rgba(${Math.round(c[0] * 255)}, ${Math.round(c[1] * 255)}, ${Math.round(c[2] * 255)}, ${c[3]})`;
}

function ColorInput({ value, onChange, title, data }: { value: RGBA | null, onChange: (c: RGBA) => void, title: string, data: string }) {
    const c = value ?? [1, 1, 1, 1];
    return <>
        <input type="color" value={rgbHex(c[0], c[1], c[2])} title={title} data-field={data}
            onChange={e => { const p = parseHex(e.target.value); if (p) onChange([p[0], p[1], p[2], c[3]]); }}
            style={{ width: 30, height: 22, padding: 0, border: "1px solid var(--primaryBorder)", background: "none", flexShrink: 0 }} />
        <Input value={Math.round(c[3] * 1000) / 1000} kind="num" width={44} title={L(title) + " " + L("Alpha")} data={data + "-alpha"}
            onChange={v => typeof v === "number" && onChange([c[0], c[1], c[2], Math.max(0, Math.min(1, v))])} />
    </>;
}

export function ColorGroup() {
    const { json, update } = useFx();
    const tint = comp(json, "particle_appearance_tinting");
    const color = tint?.color;
    const mode = modeOf(color);
    const lit = comp(json, "particle_appearance_lighting") !== undefined;
    const stops = mode === "gradient" ? gradientStops(color.gradient) : [];
    const span = stops.length ? [stops[0].t, stops[stops.length - 1].t] : [0, 1];
    const bar = stops.map(s => {
        const c = rgba(s.color) ?? [1, 1, 1, 1];
        const pct = span[1] > span[0] ? (s.t - span[0]) / (span[1] - span[0]) * 100 : 0;
        return `${css(c)} ${pct.toFixed(1)}%`;
    });

    function setMode(m: string) {
        update(pe => {
            const cur = rgba(color) ?? (mode === "gradient" ? rgba(stops[0]?.color) : null) ?? [1, 1, 1, 1];
            if (m === "none") return write(pe, cp("particle_appearance_tinting"), undefined);
            if (m === "static") return write(pe, T("color"), argbHex(...cur));
            if (m === "expression") return write(pe, T("color"), [...cur]);
            write(pe, T("color"), { interpolant: INTERP, gradient: { "0.0": argbHex(...cur), "1.0": argbHex(cur[0], cur[1], cur[2], 0) } });
        });
    }

    function setStops(fn: (l: { t: number, color: Json }[]) => { t: number, color: Json }[], k = "") {
        update(pe => {
            const g = (pe.components["minecraft:particle_appearance_tinting"]?.color?.gradient);
            const next = fn(gradientStops(g).map(s => ({ ...s })));
            const taken = new Set<string>();
            const out: Record<string, Json> = {};
            for (const s of next.sort((a, b) => a.t - b.t)) out[key(s.t, taken)] = s.color;
            write(pe, T("color", "gradient"), out);
        }, k);
    }

    function addStop() {
        setStops(l => {
            if (!l.length) return [{ t: 0, color: "#FFFFFFFF" }];
            if (l.length === 1) return [...l, { t: l[0].t + 1, color: l[0].color }];
            let gi = 0, gap = -1;
            for (let i = 1; i < l.length; i++) if (l[i].t - l[i - 1].t > gap) { gap = l[i].t - l[i - 1].t; gi = i; }
            const a = rgba(l[gi - 1].color) ?? [1, 1, 1, 1], b = rgba(l[gi].color) ?? [1, 1, 1, 1];
            const mid = a.map((x, i) => (x + b[i]) / 2) as RGBA;
            return [...l, { t: (l[gi - 1].t + l[gi].t) / 2, color: argbHex(...mid) }];
        });
    }

    const setLit = (pe: PE) => write(pe, cp("particle_appearance_lighting"), lit ? undefined : {});

    return (
        <Group id="color" title={L("Color")} icon="palette">
            <Row label={L("Mode")}>
                <Pick value={mode} options={["none", "static", "gradient", "expression"]} names={{ none: "-", static: "Static", gradient: "Gradient", expression: "Expression" }} title={L("Color Mode")} data="color-mode" onChange={setMode} />
                {small("lightbulb", L("Lighting"), () => update(setLit), { on: lit, data: "lighting" })}
            </Row>
            {mode === "static" && (
                <Row label={L("Color")}>
                    <ColorInput value={rgba(color)} title={L("Color")} data="color" onChange={c => update(pe => write(pe, T("color"), argbHex(...c)), "color")} />
                    <Input value={color} kind="text" title={L("Color")} data="color-hex" onChange={v => typeof v === "string" && parseHex(v.trim()) && update(pe => write(pe, T("color"), v.trim()), "color")} />
                </Row>
            )}
            {mode === "expression" && ["R", "G", "B", "A"].map((c, i) => (
                <Row key={c} label={c}><Field at={T("color", i)} def={1} keep title={L("Color") + " " + c} data={"color-" + i} /></Row>
            ))}
            {mode === "gradient" && <>
                <Row label={L("Interpolant")}><Field at={T("color", "interpolant")} def={0} keep title={L("Interpolant")} data="color-interpolant" /></Row>
                <div data-fx-gradient title={L("Gradient")} style={{
                    margin: "4px 8px", height: 14, border: "1px solid var(--primaryBorder)",
                    backgroundImage: `linear-gradient(to right, ${bar.length > 1 ? bar.join(", ") : (bar[0] ?? "transparent") + ", " + (bar[0] ?? "transparent")}), repeating-conic-gradient(#888 0 25%, #555 0 50%)`,
                    backgroundSize: "100% 100%, 8px 8px"
                }} />
                <Sub title={L("Stops")}>
                    {stops.map((s, i) => (
                        <Row key={i} label="" title={L("Stop")}>
                            <Input value={s.t} kind="num" width={48} lazy title={L("Position")} data={"stop-t-" + i}
                                onChange={v => typeof v === "number" && setStops(l => { l[i].t = v; return l; }, "stop-t" + i)} />
                            {rgba(s.color)
                                ? <ColorInput value={rgba(s.color)} title={L("Color")} data={"stop-" + i} onChange={c => setStops(l => { l[i].color = argbHex(...c); return l; }, "stop-c" + i)} />
                                : <Input value={JSON.stringify(s.color)} kind="text" title={L("Color")} data={"stop-raw-" + i}
                                    onChange={v => typeof v === "string" && parseHex(v.trim()) && setStops(l => { l[i].color = v.trim(); return l; }, "stop-c" + i)} />}
                            <div style={{ flex: 1 }} />
                            {small("xmark", L("Remove"), () => setStops(l => l.filter((_, j) => j !== i)), { disabled: stops.length <= 1, data: "stop-remove" })}
                        </Row>
                    ))}
                    <Row label="">{small("plus", L("Add Stop"), addStop, { data: "stop-add" })}</Row>
                </Sub>
            </>}
        </Group>
    );
}
