import { small } from "./section";
import { comp, firstOf, getPath, LIFETIMES, RATES, SHAPES, type Json } from "./fxModel";
import { Check, cp, EventRefs, Field, Group, Input, Pick, RefField, Row, Sub, switchKeep, Timeline, useFx, Vec, write } from "./fxFields";
import { L } from "./i18n";

const RATE_NAMES: Record<string, string> = { "": "-", emitter_rate_instant: "Instant", emitter_rate_steady: "Steady", emitter_rate_manual: "Manual" };
const LIFE_NAMES: Record<string, string> = { "": "-", emitter_lifetime_looping: "Looping", emitter_lifetime_once: "Once", emitter_lifetime_expression: "Expression" };
const SHAPE_NAMES: Record<string, string> = { "": "-", emitter_shape_point: "Point", emitter_shape_sphere: "Sphere", emitter_shape_box: "Box", emitter_shape_disc: "Disc", emitter_shape_entity_aabb: "Entity Box", emitter_shape_custom: "Custom" };

function GroupPick({ group, names, title, data }: { group: string[], names: Record<string, string>, title: string, data: string }) {
    const { json, update } = useFx();
    const cur = firstOf(json, group) ?? "";
    return (
        <Pick value={cur} options={["", ...group]} names={names} title={title} data={data}
            onChange={v => update(pe => {
                if (v) switchKeep(pe, group, v);
                else for (const k of group) write(pe, cp(k), undefined);
            })} />
    );
}

export function EmitterGroups() {
    const { json, update } = useFx();
    const rate = firstOf(json, RATES);
    const life = firstOf(json, LIFETIMES);
    const shape = firstOf(json, SHAPES);
    const sh = shape ? comp(json, shape) ?? {} : {};
    const normal = sh.plane_normal;
    const normalMode = Array.isArray(normal) ? "custom" : normal === "x" || normal === "z" ? normal : "y";
    const dir = sh.direction;
    const dirMode = Array.isArray(dir) ? "custom" : dir === "inwards" ? "inwards" : "outwards";
    const vecDir = shape === "emitter_shape_point" || shape === "emitter_shape_custom";
    const surface = shape === "emitter_shape_sphere" || shape === "emitter_shape_box" || shape === "emitter_shape_disc" || shape === "emitter_shape_entity_aabb";

    return <>
        <Group id="variables" title={L("Variables")} icon="variable">
            <Sub title={L("Emitter")}>
                <Row label={L("Start")} title={L("Creation Expression")}><Field at={cp("emitter_initialization", "creation_expression")} kind="script" title={L("Creation Expression")} /></Row>
                <Row label={L("Update")} title={L("Per Update Expression")}><Field at={cp("emitter_initialization", "per_update_expression")} kind="script" title={L("Per Update Expression")} /></Row>
            </Sub>
            <Sub title={L("Particle")}>
                <Row label={L("Update")} title={L("Per Update Expression")}><Field at={cp("particle_initialization", "per_update_expression")} kind="script" title={L("Per Update Expression")} /></Row>
                <Row label={L("Render")} title={L("Per Render Expression")}><Field at={cp("particle_initialization", "per_render_expression")} kind="script" title={L("Per Render Expression")} /></Row>
            </Sub>
        </Group>
        <Group id="rate" title={L("Emitter Rate")} icon="gauge">
            <Row label={L("Mode")}><GroupPick group={RATES} names={RATE_NAMES} title={L("Rate Mode")} data="rate-mode" /></Row>
            {rate === "emitter_rate_instant" && <Row label={L("Amount")} title={L("Particles")}><Field at={cp(rate, "num_particles")} def={10} title={L("Particles")} /></Row>}
            {rate === "emitter_rate_steady" && <Row label={L("Rate")} title={L("Particles / Second")}><Field at={cp(rate, "spawn_rate")} def={1} title={L("Particles / Second")} /></Row>}
            {(rate === "emitter_rate_steady" || rate === "emitter_rate_manual") && <Row label={L("Max")} title={L("Max Particles")}><Field at={cp(rate, "max_particles")} def={50} title={L("Max Particles")} /></Row>}
        </Group>
        <Group id="lifetime" title={L("Emitter Lifetime")} icon="clock">
            <Row label={L("Mode")}><GroupPick group={LIFETIMES} names={LIFE_NAMES} title={L("Lifetime Mode")} data="lifetime-mode" /></Row>
            {(life === "emitter_lifetime_looping" || life === "emitter_lifetime_once") && <Row label={L("Active")} title={L("Active Time")}><Field at={cp(life, "active_time")} def={10} title={L("Active Time")} /></Row>}
            {life === "emitter_lifetime_looping" && <Row label={L("Sleep")} title={L("Sleep Time")}><Field at={cp(life, "sleep_time")} def={0} title={L("Sleep Time")} /></Row>}
            {life === "emitter_lifetime_expression" && <>
                <Row label={L("Activation")} title={L("Activation Expression")}><Field at={cp(life, "activation_expression")} def={1} title={L("Activation Expression")} /></Row>
                <Row label={L("Expiration")} title={L("Expiration Expression")}><Field at={cp(life, "expiration_expression")} def={0} title={L("Expiration Expression")} /></Row>
            </>}
        </Group>
        <Group id="shape" title={L("Emitter Shape")} icon="mesh">
            <Row label={L("Mode")}>
                <GroupPick group={SHAPES} names={SHAPE_NAMES} title={L("Shape")} data="shape-mode" />
                {shape && surface && <Check at={cp(shape, "surface_only")} icon="outline" title={L("Surface Only")} data="surface-only" />}
            </Row>
            {shape && shape !== "emitter_shape_entity_aabb" && <Row label={L("Offset")}><Vec at={cp(shape, "offset")} n={3} def={[0, 0, 0]} title={L("Offset")} /></Row>}
            {(shape === "emitter_shape_sphere" || shape === "emitter_shape_disc") && <Row label={L("Radius")}><Field at={cp(shape, "radius")} def={1} title={L("Radius")} /></Row>}
            {shape === "emitter_shape_box" && <Row label={L("Size")} title={L("Half Dimensions")}><Vec at={cp(shape, "half_dimensions")} n={3} def={[0, 0, 0]} title={L("Half Dimensions")} /></Row>}
            {shape === "emitter_shape_disc" && <>
                <Row label={L("Normal")} title={L("Plane Normal")}>
                    <Pick value={normalMode} options={["x", "y", "z", "custom"]} names={{ x: "X", y: "Y", z: "Z", custom: "Custom" }} title={L("Plane Normal")} data="plane-normal"
                        onChange={v => update(pe => write(pe, cp(shape, "plane_normal"), v === "custom" ? [0, 1, 0] : v === "y" ? undefined : v))} />
                </Row>
                {normalMode === "custom" && <Row label=""><Vec at={cp(shape, "plane_normal")} n={3} def={[0, 1, 0]} title={L("Plane Normal")} /></Row>}
            </>}
            {shape && (vecDir ? (
                <Row label={L("Direction")}><Vec at={cp(shape, "direction")} n={3} def={[0, 0, 0]} title={L("Direction")} /></Row>
            ) : <>
                <Row label={L("Direction")}>
                    <Pick value={dirMode} options={["outwards", "inwards", "custom"]} names={{ outwards: "Outwards", inwards: "Inwards", custom: "Custom" }} title={L("Direction")} data="direction-mode"
                        onChange={v => update(pe => write(pe, cp(shape, "direction"), v === "custom" ? [0, 1, 0] : v === "outwards" ? undefined : v))} />
                </Row>
                {dirMode === "custom" && <Row label=""><Vec at={cp(shape, "direction")} n={3} def={[0, 0, 0]} title={L("Direction")} /></Row>}
            </>)}
            <Row label={L("Local")} title={L("Local Space")}>
                <Check at={cp("emitter_local_space", "position")} icon="crosshairs" title={L("Local Position")} data="local-position" />
                <Check at={cp("emitter_local_space", "rotation")} icon="rotate" title={L("Local Rotation")} data="local-rotation" />
                <Check at={cp("emitter_local_space", "velocity")} icon="arrow" title={L("Local Velocity")} data="local-velocity" />
            </Row>
        </Group>
        <Group id="emitter-events" title={L("Emitter Events")} icon="bolt">
            <Row label={L("Creation")} title={L("Creation Event")}><RefField at={cp("emitter_lifetime_events", "creation_event")} title={L("Creation Event")} /></Row>
            <Row label={L("Expiration")} title={L("Expiration Event")}><RefField at={cp("emitter_lifetime_events", "expiration_event")} title={L("Expiration Event")} /></Row>
            <Sub title={L("Timeline")}><Timeline at={cp("emitter_lifetime_events", "timeline")} title={L("Timeline")} label={L("Time")} /></Sub>
            <Sub title={L("Travel Distance")}><Timeline at={cp("emitter_lifetime_events", "travel_distance_events")} title={L("Travel Distance")} label={L("Distance")} /></Sub>
            <Sub title={L("Looping Travel Distance")}><LoopingTravel /></Sub>
        </Group>
    </>;
}

function LoopingTravel() {
    const { json, update } = useFx();
    const at = cp("emitter_lifetime_events", "looping_travel_distance_events");
    const raw = getPath(json.particle_effect, at);
    const list: Json[] = Array.isArray(raw) ? raw : [];
    const set = (fn: (l: Json[]) => Json[], key = "") => update(pe => {
        const cur = getPath(pe, at);
        const next = fn(Array.isArray(cur) ? cur.map((x: Json) => ({ ...x })) : []);
        write(pe, at, next.length ? next : undefined);
    }, key);
    return <>
        {list.map((item, i) => (
            <Row key={i} label={L("Distance")} title={L("Looping Travel Distance")}>
                <Input value={item?.distance} kind="num" width={48} title={L("Distance")} placeholder="1" data={"looping-distance-" + i}
                    onChange={v => set(l => { l[i].distance = v ?? 1; return l; }, "loop" + i)} />
                <EventRefs value={item?.effects ?? item?.events} title={L("Events")} data={"looping-events-" + i}
                    onChange={v => set(l => { delete l[i].events; l[i].effects = v ?? []; return l; })} />
                {small("xmark", L("Remove"), () => set(l => l.filter((_, j) => j !== i)), { data: "looping-remove" })}
            </Row>
        ))}
        <Row label="" title={L("Looping Travel Distance")}>
            {small("plus", L("Add Looping Travel Distance"), () => set(l => [...l, { distance: 1, effects: [] }]), { data: "looping-add" })}
            <span className="dim" style={{ fontSize: 10 }}>{L("Looping Travel Distance")}</span>
        </Row>
    </>;
}
