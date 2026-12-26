import { useRef } from "react";
import { small } from "./section";
import { NameInput } from "./fxEvents";
import { CURVE_TYPES, getPath, type Json } from "./fxModel";
import { evalCurve, newScope, type ChainKey } from "./fxMolang";
import { Field, Group, Input, Pick, Row, tkey, useFx, write } from "./fxFields";
import { L } from "./i18n";

const num = (v: Json, d = 0) => typeof v === "number" && Number.isFinite(v) ? v : d;

function chainKeys(nodes: Json): ChainKey[] {
    const o = nodes && typeof nodes === "object" && !Array.isArray(nodes) ? nodes : {};
    return Object.entries(o).map(([k, n]: [string, Json]) => {
        const v = num(n?.value), s = num(n?.slope);
        return { t: parseFloat(k), left: num(n?.left_value, v), right: num(n?.right_value, v), ls: num(n?.left_slope, s), rs: num(n?.right_slope, s) };
    }).filter(k => Number.isFinite(k.t)).sort((a, b) => a.t - b.t);
}

function Graph({ type, nodes, onSet }: { type: string, nodes: Json, onSet: (key: number | string, v: number) => void }) {
    const drag = useRef<{ key: number | string, lo: number, hi: number } | null>(null);
    const list = type === "bezier_chain" ? chainKeys(nodes) : (Array.isArray(nodes) ? nodes : []).map(x => num(x));
    const ys: number[] = [];
    for (let i = 0; i <= 60; i++) {
        const x = i / 60;
        ys.push(evalCurve({ type, input: () => x, range: () => 1, nodes: list as number[] | ChainKey[] }, newScope(null)));
    }
    const arr = (Array.isArray(nodes) ? nodes : []).map(x => num(x));
    const n = arr.length;
    const pos = (i: number) => type === "bezier" ? i / 3 : type === "catmull_rom" && n >= 4 ? (i - 1) / (n - 3) : n > 1 ? i / (n - 1) : 0;
    const handles: { key: number | string, x: number, y: number }[] = type === "bezier_chain"
        ? Object.entries(nodes && typeof nodes === "object" && !Array.isArray(nodes) ? nodes : {}).map(([k, v]: [string, Json]) => ({ key: k, x: parseFloat(k), y: num(v?.left_value, num(v?.value)) })).filter(h => Number.isFinite(h.x))
        : arr.map((v, i) => ({ key: i, x: pos(i), y: v }));
    const lo = drag.current?.lo ?? Math.min(0, ...ys, ...handles.map(h => h.y)), hi = drag.current?.hi ?? Math.max(1, ...ys, ...handles.map(h => h.y));
    const W = 300, H = 80;
    const sy = (y: number) => H - (y - lo) / (hi - lo || 1) * H;
    const pts = ys.map((y, i) => `${(i / 60 * W).toFixed(1)},${sy(y).toFixed(1)}`).join(" ");
    const move = (e: React.PointerEvent<SVGSVGElement>) => {
        const d = drag.current;
        if (!d) return;
        const r = e.currentTarget.getBoundingClientRect();
        const py = (e.clientY - r.top) / r.height * (H + 8) - 4;
        onSet(d.key, Math.round((d.lo + (H - py) / H * (d.hi - d.lo)) * 100) / 100);
    };
    return (
        <svg data-fx-curve-graph width="100%" viewBox={`-4 -4 ${W + 8} ${H + 8}`} style={{ display: "block", margin: "2px 0", touchAction: "none" }}
            onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}>
            <rect x={0} y={0} width={W} height={H} fill="none" stroke="var(--subBorder)" />
            <polyline points={pts} fill="none" stroke="var(--stressText)" strokeWidth={1.5} />
            <text x={2} y={10} fontSize={9} fill="var(--darkText)">{hi.toFixed(2)}</text>
            <text x={2} y={H - 2} fontSize={9} fill="var(--darkText)">{lo.toFixed(2)}</text>
            {handles.map(h => (
                <circle key={String(h.key)} cx={Math.max(0, Math.min(1, h.x)) * W} cy={sy(h.y)} r={4} fill="var(--primaryBackground)" stroke="var(--stressText)" strokeWidth={1.5}
                    style={{ cursor: "ns-resize" }} data-curve-handle={String(h.key)}
                    onPointerDown={e => { e.currentTarget.ownerSVGElement?.setPointerCapture(e.pointerId); drag.current = { key: h.key, lo, hi }; }}>
                    <title>{`${typeof h.key === "number" ? "#" + (h.key + 1) : h.key}: ${h.y}`}</title>
                </circle>
            ))}
        </svg>
    );
}

export function CurvesGroup() {
    const { json, update } = useFx();
    const curves = json.particle_effect.curves ?? {};
    const names = Object.keys(curves);

    function add() {
        let n = 1;
        while (names.includes("variable.curve" + n)) n++;
        update(pe => { pe.curves = { ...(pe.curves ?? {}), ["variable.curve" + n]: { type: "linear", input: "v.particle_age", horizontal_range: "v.particle_lifetime", nodes: [0, 1] } }; });
    }

    function rename(from: string, to: string) {
        update(pe => {
            const next: Record<string, Json> = {};
            for (const [k, v] of Object.entries(pe.curves ?? {})) next[k === from ? to : k] = v;
            pe.curves = next;
        });
    }

    function setType(name: string, type: string) {
        update(pe => {
            const c = getPath(pe, ["curves", name]);
            const vals: number[] = c.type === "bezier_chain" ? chainKeys(c.nodes).map(k => k.left) : (Array.isArray(c.nodes) ? c.nodes : []).map((x: Json) => num(x));
            let nodes: Json = vals.length ? vals : [0, 1];
            if (type === "bezier") nodes = [0, 1, 2, 3].map(i => nodes[Math.min(i, nodes.length - 1)]);
            if (type === "catmull_rom") while (nodes.length < 4) nodes = [...nodes, nodes[nodes.length - 1]];
            if (type === "bezier_chain") nodes = Object.fromEntries(vals.map((v, i) => [tkey(vals.length > 1 ? i / (vals.length - 1) : 0), { value: v, slope: 0 }]));
            write(pe, ["curves", name], { ...c, type, nodes });
        });
    }

    return (
        <Group id="curves" title={L("Curves")} icon="bezier" actions={small("plus", L("Add Curve"), add, { data: "curve-add" })}>
            {names.map(name => {
                const c = curves[name] ?? {};
                const type = String(c.type ?? "linear");
                const at = ["curves", name];
                const arr: Json[] = Array.isArray(c.nodes) ? c.nodes : [];
                const min = type === "bezier" ? 4 : type === "catmull_rom" ? 4 : 2;
                return (
                    <div key={name} data-fx-curve={name} style={{ borderTop: "1px solid var(--subBorder)", paddingTop: 2 }}>
                        <Row label="" title={name}>
                            <NameInput value={name} taken={names} pattern={/^(v|variable)\.[a-z_][a-z0-9_]*$/i} title={L("Curve Name")} onCommit={to => rename(name, to)} />
                            <Pick value={type} options={CURVE_TYPES} title={L("Curve Type")} data="curve-type" width={100} onChange={v => setType(name, v)} />
                            {small("xmark", L("Remove Curve"), () => update(pe => { const n = { ...(pe.curves ?? {}) }; delete n[name]; if (Object.keys(n).length) pe.curves = n; else delete pe.curves; }), { data: "curve-remove" })}
                        </Row>
                        <Row label={L("Input")}><Field at={[...at, "input"]} def={0} keep title={L("Input")} /></Row>
                        <Row label={L("Range")} title={L("Horizontal Range")}><Field at={[...at, "horizontal_range"]} def={1} title={L("Horizontal Range")} /></Row>
                        <div style={{ padding: "0 8px" }}>
                            <Graph type={type} nodes={c.nodes} onSet={(k, v) => update(pe => {
                                if (typeof k === "number") return write(pe, [...at, "nodes", k], v);
                                const node = getPath(pe, [...at, "nodes", k]);
                                if (!node || typeof node !== "object") return;
                                node.value = v;
                                delete node.left_value;
                                delete node.right_value;
                            }, name + "drag" + k)} />
                        </div>
                        {type !== "bezier_chain" ? (
                            <Row label={L("Nodes")}>
                                <div style={{ flex: 1, minWidth: 0, display: "flex", flexWrap: "wrap", gap: 2 }}>
                                    {arr.map((v, i) => <Input key={i} value={v} kind="num" width={44} title={L("Node {n}", { n: i + 1 })} data={"curve-node-" + i}
                                        onChange={nv => update(pe => write(pe, [...at, "nodes", i], nv ?? 0), name + i)} />)}
                                </div>
                                {type !== "bezier" && small("plus", L("Add Node"), () => update(pe => write(pe, [...at, "nodes"], [...arr, arr[arr.length - 1] ?? 0])), { data: "curve-node-add" })}
                                {type !== "bezier" && small("minus", L("Remove Node"), () => update(pe => write(pe, [...at, "nodes"], arr.slice(0, -1))), { disabled: arr.length <= min, data: "curve-node-remove" })}
                            </Row>
                        ) : <>
                            {Object.keys(c.nodes ?? {}).map(k => (
                                <Row key={k} label={k} title={L("Key")}>
                                    <Input value={c.nodes[k]?.value} kind="num" title={L("Value")} data="chain-value" onChange={nv => update(pe => { const node = getPath(pe, [...at, "nodes", k]); if (node && typeof node === "object") { delete node.left_value; delete node.right_value; } write(pe, [...at, "nodes", k, "value"], nv ?? 0); }, name + k + "v")} />
                                    <Input value={c.nodes[k]?.slope} kind="num" title={L("Slope")} data="chain-slope" onChange={nv => update(pe => { const node = getPath(pe, [...at, "nodes", k]); if (node && typeof node === "object") { delete node.left_slope; delete node.right_slope; } write(pe, [...at, "nodes", k, "slope"], nv ?? 0); }, name + k + "s")} />
                                    {small("xmark", L("Remove"), () => update(pe => write(pe, [...at, "nodes", k], undefined)), { data: "chain-remove" })}
                                </Row>
                            ))}
                            <Row label="">{small("plus", L("Add Key"), () => update(pe => { let t = 0.5; while (c.nodes?.[tkey(t)] !== undefined) t = Math.round((t + 0.1) * 100) / 100; write(pe, [...at, "nodes", tkey(t)], { value: 0, slope: 0 }); }), { data: "chain-add" })}</Row>
                        </>}
                    </div>
                );
            })}
        </Group>
    );
}
