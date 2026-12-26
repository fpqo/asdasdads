import { small } from "./section";
import { comp, FACING, getPath, type Json } from "./fxModel";
import { Check, cp, Field, Group, Input, Pick, RefField, Row, Sub, Timeline, useFx, Vec, write, type PE } from "./fxFields";
import { L } from "./i18n";

const FACING_NAMES: Record<string, string> = {
    rotate_xyz: "Rotate XYZ", rotate_y: "Rotate Y", lookat_xyz: "Look At XYZ", lookat_y: "Look At Y", lookat_direction: "Look At Direction",
    direction_x: "Direction X", direction_y: "Direction Y", direction_z: "Direction Z",
    emitter_transform_xy: "Emitter XY", emitter_transform_xz: "Emitter XZ", emitter_transform_yz: "Emitter YZ"
};

function blocksText(v: Json) {
    return Array.isArray(v) ? v.join(", ") : "";
}

function blocksValue(v: Json) {
    if (v === undefined) return undefined;
    const list = String(v).split(/[\s,]+/).map(s => s.trim()).filter(Boolean);
    return list.length ? list : undefined;
}

function Blocks({ c, title }: { c: string, title: string }) {
    const { json, update } = useFx();
    return <Input value={blocksText(comp(json, c))} kind="text" title={title} placeholder="minecraft:water" data={c}
        onChange={v => update(pe => write(pe, cp(c), blocksValue(v)), c)} />;
}

function uvMode(uv: Json) {
    if (!uv || typeof uv !== "object") return "full";
    if (uv.flipbook && typeof uv.flipbook === "object") return "flipbook";
    return "static";
}

export function ParticleGroups() {
    const { json, update, tex } = useFx();
    const dyn = comp(json, "particle_motion_dynamic") !== undefined;
    const par = comp(json, "particle_motion_parametric") !== undefined;
    const motion = dyn ? "dynamic" : par ? "parametric" : "static";
    const speed = comp(json, "particle_initial_speed");
    const vecSpeed = Array.isArray(speed);
    const kill = comp(json, "particle_kill_plane");
    const col = comp(json, "particle_motion_collision");
    const bb = comp(json, "particle_appearance_billboard");
    const facing = String(bb?.facing_camera_mode ?? bb?.face_camera_mode ?? "rotate_xyz");
    const usesDir = facing === "lookat_direction" || facing.startsWith("direction_");
    const bdm = bb?.direction?.mode;
    const dirMode = bdm === "custom" || bdm === "custom_direction" ? "custom" : "derive_from_velocity";
    const uv = bb?.uv;
    const mode = uvMode(uv);
    const B = (...p: (string | number)[]) => cp("particle_appearance_billboard", ...p);
    const tw = tex?.w ?? 16, th = tex?.h ?? 16;

    function setMotion(m: string) {
        update(pe => {
            const c = pe.components;
            const k = (s: string) => "minecraft:" + s;
            if (m === "dynamic") { delete c[k("particle_motion_parametric")]; c[k("particle_motion_dynamic")] ??= {}; }
            else if (m === "parametric") { delete c[k("particle_motion_dynamic")]; c[k("particle_motion_parametric")] ??= {}; }
            else { delete c[k("particle_motion_dynamic")]; delete c[k("particle_motion_parametric")]; }
        });
    }

    function setUv(m: string) {
        update(pe => {
            const cur = getPath(pe, B("uv"));
            const w = typeof cur?.texture_width === "number" ? cur.texture_width : tw;
            const h = typeof cur?.texture_height === "number" ? cur.texture_height : th;
            if (m === "full") return write(pe, B("uv"), undefined);
            if (m === "static") return write(pe, B("uv"), { texture_width: w, texture_height: h, uv: [0, 0], uv_size: [w, h] });
            const side = Math.min(w, h);
            const frames = Math.max(1, Math.floor(Math.max(w, h) / Math.max(1, side)));
            write(pe, B("uv"), {
                texture_width: w, texture_height: h,
                flipbook: { base_UV: [0, 0], size_UV: [side, side], step_UV: w >= h ? [side, 0] : [0, side], frames_per_second: 8, max_frame: frames, stretch_to_lifetime: true }
            });
        });
    }

    function fit(pe: PE) {
        write(pe, B("uv", "texture_width"), tw);
        write(pe, B("uv", "texture_height"), th);
    }

    const collisionEvents: Json[] = Array.isArray(col?.events) ? col.events : col?.events && typeof col.events === "object" ? [col.events] : [];
    const setCollisionEvents = (fn: (l: Json[]) => Json[], key = "") => update(pe => {
        const cur = getPath(pe, cp("particle_motion_collision", "events"));
        const list: Json[] = Array.isArray(cur) ? cur.map((x: Json) => ({ ...x })) : cur && typeof cur === "object" ? [{ ...cur }] : [];
        const next = fn(list);
        write(pe, cp("particle_motion_collision", "events"), next.length ? next : undefined);
    }, key);
    const events = Object.keys(json.particle_effect.events ?? {});

    return <>
        <Group id="particle-lifetime" title={L("Particle Lifetime")} icon="hourglass">
            <Row label={L("Max")} title={L("Max Lifetime")}><Field at={cp("particle_lifetime_expression", "max_lifetime")} title={L("Max Lifetime")} /></Row>
            <Row label={L("Expire")} title={L("Expiration Expression")}><Field at={cp("particle_lifetime_expression", "expiration_expression")} def={0} title={L("Expiration Expression")} /></Row>
            <Row label={L("Kill Plane")} title={L("Kill Plane (A B C D)")}>
                {kill !== undefined ? <Vec at={cp("particle_kill_plane")} n={4} def={[0, 1, 0, 0]} kind="num" title={L("Kill Plane")} /> : <div style={{ flex: 1 }} />}
                {small(kill !== undefined ? "check" : "plus", kill !== undefined ? L("Remove Kill Plane") : L("Add Kill Plane"), () => update(pe => write(pe, cp("particle_kill_plane"), kill !== undefined ? undefined : [0, 1, 0, 0])), { on: kill !== undefined, data: "kill-plane" })}
            </Row>
            <Row label={L("In Blocks")} title={L("Expire If In Blocks")}><Blocks c="particle_expire_if_in_blocks" title={L("Expire If In Blocks")} /></Row>
            <Row label={L("Not In")} title={L("Expire If Not In Blocks")}><Blocks c="particle_expire_if_not_in_blocks" title={L("Expire If Not In Blocks")} /></Row>
        </Group>
        <Group id="motion" title={L("Motion")} icon="wind">
            <Row label={L("Mode")}>
                <Pick value={motion} options={["static", "dynamic", "parametric"]} names={{ static: "Static", dynamic: "Dynamic", parametric: "Parametric" }} title={L("Motion Mode")} data="motion-mode" onChange={setMotion} />
            </Row>
            {motion !== "parametric" && (
                <Row label={L("Speed")} title={L("Initial Speed")}>
                    {vecSpeed ? <Vec at={cp("particle_initial_speed")} n={3} def={[0, 0, 0]} title={L("Initial Speed")} /> : <Field at={cp("particle_initial_speed")} def={0} title={L("Initial Speed")} />}
                    {small("arrow", vecSpeed ? L("Speed: Vector") : L("Speed: Number"), () => update(pe => {
                        const v = getPath(pe, cp("particle_initial_speed"));
                        write(pe, cp("particle_initial_speed"), Array.isArray(v) ? v[0] ?? 0 : [0, v ?? 0, 0]);
                    }), { on: vecSpeed, data: "speed-vector" })}
                </Row>
            )}
            {dyn && <>
                <Row label={L("Accel")} title={L("Linear Acceleration")}><Vec at={cp("particle_motion_dynamic", "linear_acceleration")} n={3} def={[0, 0, 0]} title={L("Linear Acceleration")} /></Row>
                <Row label={L("Drag")} title={L("Linear Drag Coefficient")}><Field at={cp("particle_motion_dynamic", "linear_drag_coefficient")} def={0} title={L("Linear Drag Coefficient")} /></Row>
            </>}
            {par && <>
                <Row label={L("Position")} title={L("Relative Position")}><Vec at={cp("particle_motion_parametric", "relative_position")} n={3} def={[0, 0, 0]} title={L("Relative Position")} /></Row>
                <Row label={L("Direction")}><Vec at={cp("particle_motion_parametric", "direction")} n={3} def={[0, 0, 0]} title={L("Direction")} /></Row>
            </>}
        </Group>
        <Group id="rotation" title={L("Rotation")} icon="rotate">
            {!par && <>
                <Row label={L("Start")} title={L("Initial Rotation")}><Field at={cp("particle_initial_spin", "rotation")} def={0} title={L("Initial Rotation")} /></Row>
                <Row label={L("Rate")} title={L("Rotation Rate")}><Field at={cp("particle_initial_spin", "rotation_rate")} def={0} title={L("Rotation Rate")} /></Row>
            </>}
            {dyn && <>
                <Row label={L("Accel")} title={L("Rotation Acceleration")}><Field at={cp("particle_motion_dynamic", "rotation_acceleration")} def={0} title={L("Rotation Acceleration")} /></Row>
                <Row label={L("Drag")} title={L("Rotation Drag Coefficient")}><Field at={cp("particle_motion_dynamic", "rotation_drag_coefficient")} def={0} title={L("Rotation Drag Coefficient")} /></Row>
            </>}
            {par && <Row label={L("Rotation")}><Field at={cp("particle_motion_parametric", "rotation")} def={0} title={L("Rotation")} /></Row>}
        </Group>
        <Group id="collision" title={L("Collision")} icon="cube" on={col !== undefined}
            onToggle={() => update(pe => write(pe, cp("particle_motion_collision"), col !== undefined ? undefined : { collision_radius: 0.1 }))}>
            <Row label={L("Enabled")} title={L("Enabled Expression")}>
                <Field at={cp("particle_motion_collision", "enabled")} def={1} title={L("Enabled Expression")} />
                <Check at={cp("particle_motion_collision", "expire_on_contact")} icon="xmark" title={L("Expire On Contact")} data="expire-on-contact" />
            </Row>
            <Row label={L("Radius")} title={L("Collision Radius")}><Field at={cp("particle_motion_collision", "collision_radius")} kind="num" def={0.1} title={L("Collision Radius")} /></Row>
            <Row label={L("Drag")} title={L("Collision Drag")}><Field at={cp("particle_motion_collision", "collision_drag")} kind="num" def={0} title={L("Collision Drag")} /></Row>
            <Row label={L("Bounce")} title={L("Coefficient Of Restitution")}><Field at={cp("particle_motion_collision", "coefficient_of_restitution")} kind="num" def={0} title={L("Coefficient Of Restitution")} /></Row>
            <Sub title={L("Events")}>
                {collisionEvents.map((e, i) => (
                    <Row key={i} label={L("Event")} title={L("Collision Event")}>
                        <Pick value={String(e?.event ?? "")} options={events} title={L("Event")} data={"collision-event-" + i}
                            onChange={v => setCollisionEvents(l => { l[i].event = v; return l; })} />
                        <Input value={e?.min_speed} kind="num" width={48} placeholder="2" title={L("Min Speed")} data={"collision-speed-" + i}
                            onChange={v => setCollisionEvents(l => { if (v === undefined) delete l[i].min_speed; else l[i].min_speed = v; return l; }, "cs" + i)} />
                        {small("xmark", L("Remove"), () => setCollisionEvents(l => l.filter((_, j) => j !== i)), { data: "collision-event-remove" })}
                    </Row>
                ))}
                <Row label="">
                    {small("plus", L("Add Collision Event"), () => setCollisionEvents(l => [...l, { event: events[0] ?? "", min_speed: 2 }]), { data: "collision-event-add", disabled: !events.length })}
                </Row>
            </Sub>
        </Group>
        <Group id="billboard" title={L("Billboard")} icon="image" on={bb !== undefined}
            onToggle={() => update(pe => write(pe, cp("particle_appearance_billboard"), bb !== undefined ? undefined : { size: [0.1, 0.1], facing_camera_mode: "rotate_xyz" }))}>
            <Row label={L("Size")} title={L("Size (Half Width, Half Height)")}><Vec at={B("size")} n={2} def={[0.1, 0.1]} title={L("Size")} /></Row>
            <Row label={L("Facing")} title={L("Facing Camera Mode")}>
                <Pick value={facing} options={FACING} names={FACING_NAMES} title={L("Facing Camera Mode")} data="facing"
                    onChange={v => update(pe => { write(pe, B("face_camera_mode"), undefined); write(pe, B("facing_camera_mode"), v); })} />
            </Row>
            {usesDir && <>
                <Row label={L("Direction")}>
                    <Pick value={dirMode} options={["derive_from_velocity", "custom"]} names={{ derive_from_velocity: "Velocity", custom: "Custom" }} title={L("Direction")} data="billboard-direction"
                        onChange={v => update(pe => write(pe, B("direction"), v === "custom" ? { mode: "custom", custom_direction: [0, 1, 0] } : undefined))} />
                </Row>
                {dirMode === "custom"
                    ? <Row label="" title={L("Custom Direction")}><Vec at={B("direction", "custom_direction")} n={3} def={[0, 0, 0]} title={L("Custom Direction")} /></Row>
                    : <Row label={L("Min Speed")} title={L("Min Speed Threshold")}><Field at={B("direction", "min_speed_threshold")} kind="num" def={0.01} title={L("Min Speed Threshold")} /></Row>}
            </>}
            <Sub title={L("UV")}>
                <Row label={L("Mode")}>
                    <Pick value={mode} options={["full", "static", "flipbook"]} names={{ full: "Full", static: "Static", flipbook: "Flipbook" }} title={L("UV Mode")} data="uv-mode" onChange={setUv} />
                </Row>
                {mode !== "full" && (
                    <Row label={L("Texture")} title={L("Texture Size")}>
                        <Field at={B("uv", "texture_width")} kind="num" def={1} title={L("Texture Width")} />
                        <Field at={B("uv", "texture_height")} kind="num" def={1} title={L("Texture Height")} />
                        {small("resize", L("Fit Texture Size"), () => update(fit), { disabled: !tex, data: "uv-fit" })}
                    </Row>
                )}
                {mode === "static" && <>
                    <Row label={L("UV")}><Vec at={B("uv", "uv")} n={2} def={[0, 0]} title={L("UV")} /></Row>
                    <Row label={L("UV Size")}><Vec at={B("uv", "uv_size")} n={2} def={[1, 1]} title={L("UV Size")} /></Row>
                </>}
                {mode === "flipbook" && <>
                    <Row label={L("Base")} title={L("Base UV")}><Vec at={B("uv", "flipbook", "base_UV")} n={2} def={[0, 0]} title={L("Base UV")} /></Row>
                    <Row label={L("Size")} title={L("Frame Size")}><Vec at={B("uv", "flipbook", "size_UV")} n={2} def={[1, 1]} kind="num" title={L("Frame Size")} /></Row>
                    <Row label={L("Step")} title={L("Step UV")}><Vec at={B("uv", "flipbook", "step_UV")} n={2} def={[0, 0]} kind="num" title={L("Step UV")} /></Row>
                    <Row label={L("FPS")} title={L("Frames Per Second")}>
                        <Field at={B("uv", "flipbook", "frames_per_second")} kind="num" def={8} title={L("Frames Per Second")} />
                        <Check at={B("uv", "flipbook", "stretch_to_lifetime")} icon="hourglass" title={L("Stretch To Lifetime")} data="stretch-to-lifetime" />
                        <Check at={B("uv", "flipbook", "loop")} icon="repeat" title={L("Loop")} data="flipbook-loop" />
                    </Row>
                    <Row label={L("Frames")} title={L("Max Frame")}><Field at={B("uv", "flipbook", "max_frame")} def={1} title={L("Max Frame")} /></Row>
                </>}
            </Sub>
        </Group>
        <Group id="particle-events" title={L("Particle Events")} icon="bolt">
            <Row label={L("Creation")} title={L("Creation Event")}><RefField at={cp("particle_lifetime_events", "creation_event")} title={L("Creation Event")} /></Row>
            <Row label={L("Expiration")} title={L("Expiration Event")}><RefField at={cp("particle_lifetime_events", "expiration_event")} title={L("Expiration Event")} /></Row>
            <Sub title={L("Timeline")}><Timeline at={cp("particle_lifetime_events", "timeline")} title={L("Timeline")} label={L("Time")} /></Sub>
        </Group>
    </>;
}
