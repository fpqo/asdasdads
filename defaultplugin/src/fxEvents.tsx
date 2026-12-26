import { useState } from "react";
import { small } from "./section";
import type { IconName } from "./icons";
import { C, EFFECT_TYPES, getPath, type Json } from "./fxModel";
import { Field, Group, Input, Pick, Row, Sub, useFx, write, type PE, type Path } from "./fxFields";
import { L } from "./i18n";

const PARTS: [string, IconName, string][] = [
    ["particle_effect", "burst", "Particle Effect"],
    ["sound_effect", "volume", "Sound"],
    ["expression", "variable", "Expression"],
    ["log", "message", "Log"],
    ["sequence", "list", "Sequence"],
    ["randomize", "shuffle", "Randomize"]
];

const TYPE_NAMES: Record<string, string> = { emitter: "Emitter", emitter_bound: "Emitter (Bound)", particle: "Particle", particle_with_velocity: "Particle + Velocity" };
const EVENT_NAME = /^[A-Za-z0-9_.:-]+$/;

function mapRefs(pe: PE, fn: (n: string) => string | null) {
    const c = pe.components;
    const swap = (v: Json): Json => {
        if (typeof v === "string") return fn(v) ?? [];
        if (Array.isArray(v)) return v.map(x => typeof x === "string" ? fn(x) : x).filter(x => x !== null);
        return v;
    };
    for (const k of ["emitter_lifetime_events", "particle_lifetime_events"]) {
        const o = c[C + k];
        if (!o || typeof o !== "object") continue;
        for (const f of ["creation_event", "expiration_event"]) if (o[f] !== undefined) o[f] = swap(o[f]);
        for (const f of ["timeline", "travel_distance_events"]) if (o[f] && typeof o[f] === "object") for (const t of Object.keys(o[f])) o[f][t] = swap(o[f][t]);
        if (Array.isArray(o.looping_travel_distance_events)) for (const x of o.looping_travel_distance_events) {
            if (x?.effects !== undefined) x.effects = swap(x.effects);
            if (x?.events !== undefined) x.events = swap(x.events);
        }
    }
    const col = c[C + "particle_motion_collision"];
    if (col?.events) {
        const list: Json[] = Array.isArray(col.events) ? col.events : [col.events];
        const kept = list.filter(e => fn(String(e?.event ?? "")) !== null);
        for (const e of kept) e.event = fn(String(e.event));
        col.events = Array.isArray(col.events) ? kept : kept[0];
        if (col.events === undefined) delete col.events;
    }
}

export function NameInput({ value, taken, onCommit, pattern = EVENT_NAME, title = "Event Name" }: { value: string, taken: string[], onCommit: (v: string) => void, pattern?: RegExp, title?: string }) {
    const [text, setText] = useState<string | null>(null);
    const cur = text ?? value;
    const ok = pattern.test(cur) && (cur === value || !taken.includes(cur));
    const done = () => {
        if (text !== null && ok && text !== value) onCommit(text);
        setText(null);
    };
    return (
        <input className={"textInput" + (ok ? "" : " invalid")} value={cur} spellCheck={false} title={L(title)} data-field={title === "Event Name" ? "event-name" : "curve-name"}
            style={{ flex: 1, minWidth: 0, height: 22, padding: "0 4px", fontSize: 12 }}
            onFocus={() => setText(value)} onChange={e => setText(e.target.value)} onBlur={done}
            onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
    );
}

function Node({ at, depth }: { at: Path, depth: number }) {
    const { json, update, effects } = useFx();
    const node = getPath(json.particle_effect, at) ?? {};
    const has = (k: string) => node[k] !== undefined;
    const tag = at.join("-");
    const add = (k: string) => update(pe => write(pe, [...at, k],
        k === "particle_effect" ? { effect: effects[0] ?? "", type: "emitter" }
            : k === "sound_effect" ? { event_name: "" }
                : k === "sequence" || k === "randomize" ? [{}] : ""));
    const remove = (k: string) => small("xmark", L("Remove"), () => update(pe => write(pe, [...at, k], undefined)), { data: "part-remove-" + k });
    const list = (k: "sequence" | "randomize") => {
        const items: Json[] = Array.isArray(node[k]) ? node[k] : [];
        const listAt = [...at, k];
        const edit = (fn: (l: Json[]) => Json[]) => update(pe => write(pe, listAt, fn([...(getPath(pe, listAt) ?? [])])));
        return (
            <Sub title={k === "sequence" ? L("Sequence") : L("Randomize")}>
                <div style={{ display: "flex", alignItems: "center", padding: "0 8px" }}>
                    <div style={{ flex: 1 }} />
                    {remove(k)}
                </div>
                {items.map((_, i) => (
                    <div key={i} data-event-step={i} style={{ margin: "2px 0 2px 10px", borderLeft: "2px solid var(--subBorder)" }}>
                        <Row label={"#" + (i + 1)} title={k === "randomize" ? L("Option") : L("Step")}>
                            {k === "randomize" && <Input value={items[i]?.weight} kind="num" width={48} placeholder="1" title={L("Weight")} data={"weight-" + i}
                                onChange={v => update(pe => write(pe, [...listAt, i, "weight"], v), [...listAt, i].join("."))} />}
                            <div style={{ flex: 1 }} />
                            {small("up", L("Move Up"), () => edit(l => { [l[i - 1], l[i]] = [l[i], l[i - 1]]; return l; }), { disabled: i === 0, data: "step-up" })}
                            {small("xmark", L("Remove"), () => edit(l => l.filter((_, j) => j !== i)), { data: "step-remove" })}
                        </Row>
                        <Node at={[...listAt, i]} depth={depth + 1} />
                    </div>
                ))}
                <Row label="">{small("plus", k === "sequence" ? L("Add Step") : L("Add Option"), () => edit(l => [...l, k === "randomize" ? { weight: 1 } : {}]), { data: "step-add" })}</Row>
            </Sub>
        );
    };
    const missing = PARTS.filter(([k]) => !has(k));
    return (
        <div data-event-node={tag}>
            {has("particle_effect") && <>
                <Row label={L("Effect")} title={L("Particle Effect")}>
                    <Field at={[...at, "particle_effect", "effect"]} kind="text" def="" keep list="fx-effect-ids" title={L("Effect Identifier")} data="event-effect" />
                    {remove("particle_effect")}
                </Row>
                <Row label={L("Type")}>
                    <Pick value={String(node.particle_effect?.type ?? "emitter")} options={EFFECT_TYPES} names={TYPE_NAMES} title={L("Type")} data="event-effect-type"
                        onChange={v => update(pe => write(pe, [...at, "particle_effect", "type"], v))} />
                </Row>
                <Row label={L("Pre")} title={L("Pre Effect Expression")}><Field at={[...at, "particle_effect", "pre_effect_expression"]} kind="script" title={L("Pre Effect Expression")} /></Row>
            </>}
            {has("sound_effect") && (
                <Row label={L("Sound")} title={L("Sound Event")}>
                    <Field at={[...at, "sound_effect", "event_name"]} kind="text" def="" keep title={L("Sound Event")} data="event-sound" />
                    {remove("sound_effect")}
                </Row>
            )}
            {has("expression") && (
                <Row label={L("Expression")}>
                    <Field at={[...at, "expression"]} kind="script" def="" keep title={L("Expression")} data="event-expression" />
                    {remove("expression")}
                </Row>
            )}
            {has("log") && (
                <Row label={L("Log")}>
                    <Field at={[...at, "log"]} kind="text" def="" keep title={L("Log")} data="event-log" />
                    {remove("log")}
                </Row>
            )}
            {has("sequence") && list("sequence")}
            {has("randomize") && list("randomize")}
            {missing.length > 0 && (
                <Row label="" title={L("Add")}>
                    {missing.map(([k, icon, title]) => <span key={k}>{small(icon, L("Add {name}", { name: L(title) }), () => add(k), { data: "part-add-" + k })}</span>)}
                </Row>
            )}
        </div>
    );
}

export function EventsGroup() {
    const { json, update, effects } = useFx();
    const events = json.particle_effect.events ?? {};
    const names = Object.keys(events);

    function addEvent() {
        let name = "event", n = 1;
        while (names.includes(name)) name = "event_" + ++n;
        update(pe => { pe.events = { ...(pe.events ?? {}), [name]: {} }; });
    }

    function rename(from: string, to: string) {
        update(pe => {
            const next: Record<string, Json> = {};
            for (const [k, v] of Object.entries(pe.events ?? {})) next[k === from ? to : k] = v;
            pe.events = next;
            mapRefs(pe, n => n === from ? to : n);
        });
    }

    function remove(name: string) {
        update(pe => {
            const next = { ...(pe.events ?? {}) };
            delete next[name];
            if (Object.keys(next).length) pe.events = next;
            else delete pe.events;
            mapRefs(pe, n => n === name ? null : n);
        });
    }

    return (
        <Group id="events" title={L("Events")} icon="bolt" actions={small("plus", L("Add Event"), addEvent, { data: "event-add" })}>
            <datalist id="fx-effect-ids">{effects.map(e => <option key={e} value={e} />)}</datalist>
            {names.map(n => (
                <div key={n} data-fx-event={n} style={{ borderTop: "1px solid var(--subBorder)", paddingTop: 2 }}>
                    <Row label="" title={L("Event")}>
                        <NameInput value={n} taken={names} onCommit={to => rename(n, to)} />
                        {small("xmark", L("Remove Event"), () => remove(n), { data: "event-remove" })}
                    </Row>
                    <Node at={["events", n]} depth={0} />
                </div>
            ))}
            {!names.length && <div className="dim" style={{ padding: "2px 8px", fontSize: 11 }}>-</div>}
        </Group>
    );
}
