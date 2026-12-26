import { createContext, useContext, useState } from "react";
import { Icon, type IconName } from "./icons";
import { small } from "./section";
import { molangError } from "./fxMolang";
import { C, exprText, exprValue, getPath, setPath, type FxFile, type Json } from "./fxModel";
import { L } from "./i18n";

export type PE = FxFile["particle_effect"];
export type Path = (string | number)[];

export type FxCtx = {
    json: FxFile,
    update: (fn: (pe: PE) => void, key?: string) => void,
    shut: Record<string, boolean>,
    toggle: (id: string) => void,
    tex: { w: number, h: number } | null,
    effects: string[]
};

export const FxContext = createContext<FxCtx | null>(null);
export const useFx = () => useContext(FxContext)!;

export const cp = (c: string, ...rest: Path): Path => ["components", C + c, ...rest];

const PRUNE = new Set(["emitter_initialization", "particle_initialization", "emitter_lifetime_events", "particle_lifetime_events", "emitter_local_space"].map(k => C + k));

export function write(pe: PE, at: Path, value: Json) {
    setPath(pe, at, value);
    if (value !== undefined || at[0] !== "components") return;
    for (let i = at.length - 1; i >= 2; i--) {
        const o = getPath(pe, at.slice(0, i));
        if (!o || typeof o !== "object" || Array.isArray(o) || Object.keys(o).length) return;
        if (i === 2 && !PRUNE.has(String(at[1]))) return;
        setPath(pe, at.slice(0, i), undefined);
    }
}

export const select: React.CSSProperties = { flex: 1, minWidth: 0, height: 22, backgroundColor: "var(--subSubBackground)", border: "1px solid var(--primaryBorder)", font: "inherit", fontSize: 12, outline: "none" };
const mono: React.CSSProperties = { width: 0, flex: 1, minWidth: 0, height: 22, padding: "0 4px", fontSize: 11, fontFamily: "Consolas, monospace" };

export function Row({ label, title, children }: { label: string, title?: string, children: React.ReactNode }) {
    return (
        <div style={{ display: "flex", alignItems: "center", gap: 3, padding: "2px 8px", minHeight: 26 }}>
            <span className="dim" title={L(title ?? label)} style={{ width: 62, flexShrink: 0, fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{L(label)}</span>
            {children}
        </div>
    );
}

export type Kind = "expr" | "num" | "text" | "script";

function parse(text: string, kind: Kind): { ok: boolean, v: Json } {
    const t = text.trim();
    if (t === "") return { ok: true, v: undefined };
    if (kind === "text") return { ok: true, v: text };
    if (kind === "num") {
        const n = Number(t);
        return Number.isFinite(n) ? { ok: true, v: n } : { ok: false, v: undefined };
    }
    if (kind === "script") return { ok: molangError(t) === null, v: t };
    const v = exprValue(t);
    return { ok: molangError(v) === null, v };
}

function problem(v: Json, kind: Kind) {
    if (v === undefined) return null;
    if (kind === "num") return typeof v === "number" ? null : L("Number");
    if (kind === "text") return null;
    return molangError(v);
}

export function Input({ value, onChange, kind = "expr", title, placeholder, width, data, lazy, list }: {
    value: Json, onChange: (v: Json) => void, kind?: Kind, title: string, placeholder?: string, width?: number, data?: string, lazy?: boolean, list?: string
}) {
    const shown = exprText(value);
    const [text, setText] = useState<string | null>(null);
    const cur = text ?? shown;
    const err = text !== null ? (parse(text, kind).ok ? null : kind === "num" ? L("Number") : molangError(kind === "script" ? text : exprValue(text))) : problem(value, kind);
    const style: React.CSSProperties = width ? { ...mono, flex: `0 0 ${width}px`, width } : mono;
    const props = {
        className: "textInput" + (err ? " invalid" : ""),
        value: cur,
        spellCheck: false,
        placeholder,
        list,
        title: err ? L(title) + "\n" + err : L(title),
        "data-field": data,
        onFocus: () => setText(shown),
        onBlur: () => {
            if (lazy && text !== null && text !== shown) {
                const r = parse(text, kind);
                if (r.ok) onChange(r.v);
            }
            setText(null);
        },
        onKeyDown: (e: React.KeyboardEvent) => { if (lazy && e.key === "Enter") (e.target as HTMLElement).blur(); },
        onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            setText(e.target.value);
            if (lazy) return;
            const r = parse(e.target.value, kind);
            if (r.ok) onChange(r.v);
        }
    };
    if (kind === "script") return <textarea {...props} rows={Math.min(6, Math.max(2, cur.split("\n").length))} style={{ ...style, height: "auto", resize: "vertical", padding: "2px 4px" }} />;
    return <input {...props} style={style} />;
}

export function Field({ at, def, kind = "expr", title, width, data, keep, list }: { at: Path, def?: Json, kind?: Kind, title: string, width?: number, data?: string, keep?: boolean, list?: string }) {
    const { json, update } = useFx();
    const v = getPath(json.particle_effect, at);
    return (
        <Input value={v} kind={kind} title={title} width={width} list={list} data={data ?? at.slice(1).join(".").replace(C, "")}
            placeholder={def === undefined ? "" : String(def)}
            onChange={nv => update(pe => write(pe, at, nv === undefined && keep ? def ?? 0 : nv), at.join("."))} />
    );
}

export function vecOf(v: Json, n: number, def: Json[]): Json[] {
    if (Array.isArray(v)) return Array.from({ length: n }, (_, i) => v[i] ?? def[i]);
    if (v === undefined || v === null) return def.slice(0, n);
    return Array(n).fill(v);
}

const AXES = ["X", "Y", "Z", "W"];

export function Vec({ at, n, def, title, kind = "expr" }: { at: Path, n: number, def: Json[], title: string, kind?: Kind }) {
    const { json, update } = useFx();
    const v = getPath(json.particle_effect, at);
    const cur = v === undefined ? null : vecOf(v, n, def);
    return <>
        {Array.from({ length: n }, (_, i) => (
            <Input key={i} value={cur ? cur[i] : undefined} kind={kind} title={L(title) + " " + AXES[i]} placeholder={String(def[i])} data={at.slice(1).join(".").replace(C, "") + "." + i}
                onChange={nv => update(pe => {
                    const arr = vecOf(getPath(pe, at), n, def);
                    arr[i] = nv === undefined ? def[i] : nv;
                    write(pe, at, arr);
                }, at.join(".") + i)} />
        ))}
    </>;
}

export function Check({ at, title, icon, data }: { at: Path, title: string, icon: IconName, data?: string }) {
    const { json, update } = useFx();
    const on = !!getPath(json.particle_effect, at);
    return small(icon, L(title), () => update(pe => write(pe, at, on ? undefined : true)), { on, data: data ?? at.slice(1).join(".").replace(C, "") });
}

export function Pick<T extends string>({ value, options, names, onChange, title, data, width }: { value: T, options: readonly T[], names?: Record<string, string>, onChange: (v: T) => void, title: string, data: string, width?: number }) {
    return (
        <select style={width ? { ...select, flex: `0 0 ${width}px` } : select} value={value} title={title} data-field={data} onChange={e => onChange(e.target.value as T)}>
            {!options.includes(value) && <option value={value}>{value}</option>}
            {options.map(o => <option key={o} value={o}>{names?.[o] !== undefined ? L(names[o]) : o}</option>)}
        </select>
    );
}

export function Group({ id, title, icon, on, onToggle, actions, children }: { id: string, title: string, icon: IconName, on?: boolean, onToggle?: () => void, actions?: React.ReactNode, children?: React.ReactNode }) {
    const { shut, toggle } = useFx();
    const closed = !!shut[id] || on === false;
    return (
        <div data-fx-group={id} style={{ borderBottom: "1px solid var(--subBorder)" }}>
            <div onClick={() => on !== false && toggle(id)} title={L(title)} data-section-head={id} style={{
                display: "flex", alignItems: "center", gap: 6, height: 26, padding: "0 4px 0 6px", cursor: on === false ? "default" : "pointer",
                backgroundColor: "var(--glass-subsub)"
            }}>
                <Icon name={closed ? "chevronRight" : "chevronDown"} size={9} color={on === false ? "transparent" : "var(--darkText)"} />
                <Icon name={icon} size={11} color={on === false ? "var(--darkText)" : "var(--subText)"} />
                <span style={{ fontSize: 11, color: on === false ? "var(--darkText)" : "var(--subText)", flex: 1, whiteSpace: "nowrap" }}>{L(title)}</span>
                <div style={{ display: "flex", alignItems: "center" }} onClick={e => e.stopPropagation()}>
                    {!closed && actions}
                    {onToggle && small(on ? "check" : "plus", on ? L("Remove {name}", { name: L(title) }) : L("Add {name}", { name: L(title) }), onToggle, { on, data: "toggle-" + id })}
                </div>
            </div>
            {!closed && <div style={{ padding: "3px 0" }}>{children}</div>}
        </div>
    );
}

export function Sub({ title, children }: { title: string, children: React.ReactNode }) {
    return (
        <div style={{ margin: "4px 0 0" }}>
            <div className="dim" style={{ fontSize: 10, padding: "2px 8px", letterSpacing: .3 }}>{L(title)}</div>
            {children}
        </div>
    );
}

export function tkey(t: number) {
    const v = Math.round(t * 1000) / 1000;
    return Number.isInteger(v) ? v.toFixed(1) : String(v);
}

export function names(v: Json): string[] {
    return typeof v === "string" ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

export function EventRefs({ value, onChange, title, data }: { value: Json, onChange: (v: Json) => void, title: string, data: string }) {
    const { json } = useFx();
    const list = names(value);
    const all = Object.keys(json.particle_effect.events ?? {});
    const free = all.filter(n => !list.includes(n));
    const set = (l: string[]) => onChange(l.length === 0 ? undefined : l.length === 1 ? l[0] : l);
    return (
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 2 }} title={L(title)} data-field={data}>
            {list.map(n => (
                <span key={n} data-event-ref={n} style={{
                    display: "flex", alignItems: "center", gap: 2, height: 20, padding: "0 2px 0 6px", fontSize: 11,
                    border: "1px solid " + (all.includes(n) ? "var(--primaryBorder)" : "var(--danger)"), backgroundColor: "var(--glass-subsub)"
                }}>
                    {n}
                    <span title={L("Remove")} style={{ cursor: "pointer", display: "flex" }} onClick={() => set(list.filter(x => x !== n))}><Icon name="xmark" size={9} color="var(--darkText)" /></span>
                </span>
            ))}
            {free.length > 0 && (
                <span title={L("Add {name}", { name: L(title) })} style={{ position: "relative", width: 22, height: 22, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    <Icon name="plus" size={10} color="var(--darkText)" />
                    <select style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }} value="" title={L("Add {name}", { name: L(title) })} data-field={data + "-add"}
                        onChange={e => e.target.value && set([...list, e.target.value])}>
                        <option value="" />
                        {free.map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                </span>
            )}
            {!all.length && !list.length && <span className="dim" style={{ fontSize: 11 }}>-</span>}
        </div>
    );
}

export function RefField({ at, title }: { at: Path, title: string }) {
    const { json, update } = useFx();
    const data = at.slice(1).join(".").replace(C, "");
    return <EventRefs value={getPath(json.particle_effect, at)} title={title} data={data} onChange={v => update(pe => write(pe, at, v))} />;
}

export function Timeline({ at, title, label }: { at: Path, title: string, label: string }) {
    const { json, update } = useFx();
    const raw = getPath(json.particle_effect, at);
    const obj: Record<string, Json> = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const keys = Object.keys(obj).sort((a, b) => parseFloat(a) - parseFloat(b));
    const data = at.slice(1).join(".").replace(C, "");
    const rekey = (from: string, to: number) => update(pe => {
        const o: Record<string, Json> = { ...(getPath(pe, at) ?? {}) };
        const v = o[from];
        delete o[from];
        let k = to.toFixed(2);
        while (o[k] !== undefined) k = (parseFloat(k) + .01).toFixed(2);
        o[k] = v;
        write(pe, at, o);
    }, at.join(".") + "key" + from);
    return <>
        {keys.map(k => (
            <Row key={k} label={label} title={title}>
                <Input value={parseFloat(k)} kind="num" width={48} lazy title={L(title) + " " + L(label)} data={data + "-key"} onChange={v => typeof v === "number" && rekey(k, v)} />
                <EventRefs value={obj[k]} title={title} data={data + "-" + k} onChange={v => update(pe => write(pe, [...at, k], v ?? []))} />
                {small("xmark", L("Remove"), () => update(pe => {
                    const o = { ...(getPath(pe, at) ?? {}) };
                    delete o[k];
                    write(pe, at, Object.keys(o).length ? o : undefined);
                }), { data: data + "-remove" })}
            </Row>
        ))}
        <Row label="" title={title}>
            {small("plus", L("Add {name}", { name: L(title) }), () => update(pe => {
                const o: Record<string, Json> = { ...(getPath(pe, at) ?? {}) };
                let t = keys.length ? parseFloat(keys[keys.length - 1]) + 1 : 0;
                while (o[t.toFixed(2)] !== undefined) t += 1;
                o[t.toFixed(2)] = [];
                write(pe, at, o);
            }), { data: data + "-add" })}
            <span className="dim" style={{ fontSize: 10 }}>{L(title)}</span>
        </Row>
    </>;
}

const SPECIAL: Record<string, string[]> = {
    emitter_rate_instant: ["num_particles"],
    emitter_rate_steady: ["spawn_rate", "max_particles"],
    emitter_rate_manual: ["max_particles"],
    emitter_lifetime_looping: ["active_time", "sleep_time"],
    emitter_lifetime_once: ["active_time"],
    emitter_lifetime_expression: ["activation_expression", "expiration_expression"],
    emitter_shape_point: ["offset", "direction"],
    emitter_shape_sphere: ["offset", "radius", "surface_only", "direction"],
    emitter_shape_box: ["offset", "half_dimensions", "surface_only", "direction"],
    emitter_shape_disc: ["offset", "radius", "plane_normal", "surface_only", "direction"],
    emitter_shape_entity_aabb: ["surface_only", "direction"],
    emitter_shape_custom: ["offset", "direction"]
};

export function switchKeep(pe: PE, group: string[], key: string) {
    const comps = pe.components;
    const old = group.find(k => comps[C + k] !== undefined);
    const prev = old ? comps[C + old] : undefined;
    for (const k of group) delete comps[C + k];
    const next: Record<string, Json> = {};
    if (prev && typeof prev === "object" && !Array.isArray(prev)) {
        for (const f of SPECIAL[key] ?? []) if (prev[f] !== undefined) next[f] = prev[f];
    }
    if ((key === "emitter_shape_point" || key === "emitter_shape_custom") && typeof next.direction === "string") delete next.direction;
    comps[C + key] = next;
}
