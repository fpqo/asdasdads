import { newScope, prog, type ChainKey, type Curve, type Prog, type Scope } from "./fxMolang";
import { comp, firstOf, gradientStops, LIFETIMES, parseHex, RATES, SHAPES, type FxFile, type Json } from "./fxModel";

export const DT = 1 / 20;
type V3 = [number, number, number];
const RAD = Math.PI / 180;

type ColorP = Prog[];
type Shape = { type: string, offset: Prog[], radius: Prog, half: Prog[], normal: Prog[], surface: boolean, dir: "outwards" | "inwards" | Prog[] };
type Bill = {
    size: Prog[], facing: string, dirMode: "velocity" | "custom", minSpeed: number, custom: Prog[],
    texW: number, texH: number, uv: Prog[] | null, uvSize: Prog[] | null,
    flip: { base: Prog[], size: number[], step: number[], fps: number, max: Prog, stretch: boolean, loop: boolean } | null
};

export type Def = {
    id: string, key: string, material: string, file: FxFile,
    curves: Map<string, Curve>, events: Record<string, Json>,
    emCreate: Prog | null, emUpdate: Prog | null,
    rate: { type: string, num: Prog, max: Prog } | null,
    life: { type: string, active: Prog, sleep: Prog, activation: Prog, expiration: Prog },
    emEvents: { creation: string[], expiration: string[], timeline: [number, string[]][], travel: [number, string[]][], looping: { distance: number, effects: string[] }[] },
    shape: Shape,
    local: { position: boolean, rotation: boolean, velocity: boolean },
    pUpdate: Prog | null, pRender: Prog | null,
    speed: Prog | Prog[] | null,
    spin: { rot: Prog, rate: Prog } | null,
    dynamic: { acc: Prog[], drag: Prog, racc: Prog, rdrag: Prog } | null,
    parametric: { pos: Prog[] | null, dir: Prog[] | null, rot: Prog | null } | null,
    collision: { enabled: Prog, drag: number, rest: number, radius: number, expire: boolean, events: { event: string, min: number }[] } | null,
    maxLife: Prog | null, expire: Prog | null,
    killPlane: number[] | null, inBlocks: string[] | null, notInBlocks: string[] | null,
    pEvents: { creation: string[], expiration: string[], timeline: [number, string[]][] },
    bill: Bill | null,
    tint: { mode: "none" | "static" | "gradient", color: ColorP, stops: { t: number, c: ColorP }[], interp: Prog },
    lighting: boolean
};

const zero: Prog = () => 0;
const one: Prog = () => 1;
const p = (v: Json, d: Prog = zero): Prog => v === undefined || v === null ? d : prog(v);
const pv = (v: Json, n: number, d: Json[]): Prog[] => {
    const a = Array.isArray(v) ? v : v === undefined || v === null ? d : Array(n).fill(v);
    return Array.from({ length: n }, (_, i) => p(a[i] ?? d[i]));
};
const num = (v: Json, d: number) => typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(+v) ? +v : d;
const names = (v: Json): string[] => typeof v === "string" ? [v] : Array.isArray(v) ? v.filter(x => typeof x === "string") : [];
const timeline = (v: Json): [number, string[]][] => v && typeof v === "object" && !Array.isArray(v)
    ? Object.entries(v).map(([k, e]) => [parseFloat(k), names(e)] as [number, string[]]).filter(([t]) => Number.isFinite(t)).sort((a, b) => a[0] - b[0]) : [];

function colorProgs(v: Json): ColorP {
    if (typeof v === "string") {
        const c = parseHex(v);
        if (c) return c.map(x => () => x);
        return [one, one, one, one];
    }
    if (Array.isArray(v)) return [p(v[0], one), p(v[1], one), p(v[2], one), p(v[3], one)];
    return [one, one, one, one];
}

function curves(file: FxFile): Map<string, Curve> {
    const out = new Map<string, Curve>();
    for (const [name, c] of Object.entries(file.particle_effect.curves ?? {})) {
        if (!c || typeof c !== "object") continue;
        const key = name.toLowerCase().replace(/^(v|variable)\./, "");
        let nodes: number[] | ChainKey[];
        if (c.type === "bezier_chain") {
            const obj = c.nodes && typeof c.nodes === "object" && !Array.isArray(c.nodes) ? c.nodes : {};
            nodes = Object.entries(obj).map(([k, n]: [string, Json]) => {
                const v = num(n?.value, 0), sl = num(n?.slope, 0);
                return { t: parseFloat(k), left: num(n?.left_value, v), right: num(n?.right_value, v), ls: num(n?.left_slope, sl), rs: num(n?.right_slope, sl) };
            }).filter(k => Number.isFinite(k.t)).sort((a, b) => a.t - b.t);
        } else nodes = (Array.isArray(c.nodes) ? c.nodes : []).map((x: Json) => num(x, 0));
        out.set(key, { type: String(c.type ?? "linear"), input: p(c.input), range: p(c.horizontal_range, one), nodes });
    }
    return out;
}

export function buildDef(id: string, key: string, file: FxFile): Def {
    const g = (k: string) => comp(file, k);
    const rateKey = firstOf(file, RATES);
    const rate = rateKey ? g(rateKey) ?? {} : null;
    const lifeKey = firstOf(file, LIFETIMES) ?? "emitter_lifetime_once";
    const life = g(lifeKey) ?? {};
    const le = g("emitter_lifetime_events") ?? {};
    const shapeKey = firstOf(file, SHAPES) ?? "emitter_shape_point";
    const sh = g(shapeKey) ?? {};
    const dir = sh.direction;
    const normal = sh.plane_normal === "x" ? [1, 0, 0] : sh.plane_normal === "z" ? [0, 0, 1] : sh.plane_normal === "y" || sh.plane_normal === undefined ? [0, 1, 0] : sh.plane_normal;
    const ls = g("emitter_local_space") ?? {};
    const ei = g("emitter_initialization") ?? {};
    const pi = g("particle_initialization") ?? {};
    const sp = g("particle_initial_speed");
    const spin = g("particle_initial_spin");
    const dyn = g("particle_motion_dynamic");
    const par = g("particle_motion_parametric");
    const col = g("particle_motion_collision");
    const lt = g("particle_lifetime_expression") ?? {};
    const kp = g("particle_kill_plane");
    const pe = g("particle_lifetime_events") ?? {};
    const bb = g("particle_appearance_billboard");
    const tint = g("particle_appearance_tinting");
    const uv = bb?.uv ?? {};
    const flip = uv.flipbook;
    const color = tint?.color;
    const grad = color && typeof color === "object" && !Array.isArray(color) && color.gradient !== undefined;
    const bm = bb?.direction?.mode;
    return {
        id, key, file,
        material: file.particle_effect.description.basic_render_parameters.material,
        curves: curves(file), events: file.particle_effect.events ?? {},
        emCreate: ei.creation_expression !== undefined ? p(ei.creation_expression) : null,
        emUpdate: ei.per_update_expression !== undefined ? p(ei.per_update_expression) : null,
        rate: rate ? { type: rateKey!, num: p(rate.num_particles ?? rate.spawn_rate, () => rateKey === "emitter_rate_instant" ? 10 : 1), max: p(rate.max_particles, () => 50) } : null,
        life: { type: lifeKey, active: p(life.active_time, () => 10), sleep: p(life.sleep_time), activation: p(life.activation_expression, one), expiration: p(life.expiration_expression) },
        emEvents: {
            creation: names(le.creation_event), expiration: names(le.expiration_event), timeline: timeline(le.timeline),
            travel: timeline(le.travel_distance_events),
            looping: (Array.isArray(le.looping_travel_distance_events) ? le.looping_travel_distance_events : []).map((x: Json) => ({ distance: num(x?.distance, 1), effects: names(x?.effects ?? x?.events) })).filter((x: { distance: number }) => x.distance > 0)
        },
        shape: {
            type: shapeKey, offset: pv(sh.offset, 3, [0, 0, 0]), radius: p(sh.radius, one), half: pv(sh.half_dimensions, 3, [0, 0, 0]),
            normal: pv(normal, 3, [0, 1, 0]), surface: !!sh.surface_only,
            dir: dir === "inwards" ? "inwards" : Array.isArray(dir) ? pv(dir, 3, [0, 0, 0]) : shapeKey === "emitter_shape_point" || shapeKey === "emitter_shape_custom" ? pv(undefined, 3, [0, 0, 0]) : "outwards"
        },
        local: { position: !!ls.position, rotation: !!ls.rotation && !!ls.position, velocity: !!ls.velocity },
        pUpdate: pi.per_update_expression !== undefined ? p(pi.per_update_expression) : null,
        pRender: pi.per_render_expression !== undefined ? p(pi.per_render_expression) : null,
        speed: sp === undefined ? null : Array.isArray(sp) ? pv(sp, 3, [0, 0, 0]) : p(sp),
        spin: spin ? { rot: p(spin.rotation), rate: p(spin.rotation_rate) } : null,
        dynamic: dyn ? { acc: pv(dyn.linear_acceleration, 3, [0, 0, 0]), drag: p(dyn.linear_drag_coefficient), racc: p(dyn.rotation_acceleration), rdrag: p(dyn.rotation_drag_coefficient) } : null,
        parametric: par ? { pos: par.relative_position !== undefined ? pv(par.relative_position, 3, [0, 0, 0]) : null, dir: par.direction !== undefined ? pv(par.direction, 3, [0, 0, 0]) : null, rot: par.rotation !== undefined ? p(par.rotation) : null } : null,
        collision: col ? {
            enabled: p(col.enabled, one), drag: num(col.collision_drag, 0), rest: num(col.coefficient_of_restitution, 0), radius: Math.max(0.001, num(col.collision_radius, 0.1)),
            expire: !!col.expire_on_contact,
            events: (Array.isArray(col.events) ? col.events : col.events ? [col.events] : []).map((e: Json) => ({ event: String(e?.event ?? ""), min: num(e?.min_speed, 2) })).filter((e: { event: string }) => e.event)
        } : null,
        maxLife: lt.max_lifetime !== undefined ? p(lt.max_lifetime) : null,
        expire: lt.expiration_expression !== undefined ? p(lt.expiration_expression) : null,
        killPlane: Array.isArray(kp) && kp.length >= 4 ? kp.slice(0, 4).map((x: Json) => num(x, 0)) : null,
        inBlocks: Array.isArray(g("particle_expire_if_in_blocks")) ? g("particle_expire_if_in_blocks").map(String) : null,
        notInBlocks: Array.isArray(g("particle_expire_if_not_in_blocks")) ? g("particle_expire_if_not_in_blocks").map(String) : null,
        pEvents: { creation: names(pe.creation_event), expiration: names(pe.expiration_event), timeline: timeline(pe.timeline) },
        bill: bb ? {
            size: pv(bb.size, 2, [0.1, 0.1]), facing: String(bb.facing_camera_mode ?? bb.face_camera_mode ?? "rotate_xyz"),
            dirMode: bm === "custom" || bm === "custom_direction" ? "custom" : "velocity", minSpeed: num(bb.direction?.min_speed_threshold, 0.01), custom: pv(bb.direction?.custom_direction, 3, [0, 0, 0]),
            texW: Math.max(1e-6, num(uv.texture_width, 1)), texH: Math.max(1e-6, num(uv.texture_height, 1)),
            uv: uv.uv !== undefined ? pv(uv.uv, 2, [0, 0]) : null, uvSize: uv.uv_size !== undefined ? pv(uv.uv_size, 2, [1, 1]) : null,
            flip: flip && typeof flip === "object" ? {
                base: pv(flip.base_UV, 2, [0, 0]), size: [num(flip.size_UV?.[0], 1), num(flip.size_UV?.[1], 1)], step: [num(flip.step_UV?.[0], 0), num(flip.step_UV?.[1], 0)],
                fps: num(flip.frames_per_second, 8), max: p(flip.max_frame, one), stretch: !!flip.stretch_to_lifetime, loop: !!flip.loop
            } : null
        } : null,
        tint: color === undefined ? { mode: "none", color: [one, one, one, one], stops: [], interp: zero }
            : grad ? { mode: "gradient", color: [one, one, one, one], stops: gradientStops(color.gradient).map(s => ({ t: s.t, c: colorProgs(s.color) })), interp: p(color.interpolant) }
                : { mode: "static", color: colorProgs(color), stops: [], interp: zero },
        lighting: g("particle_appearance_lighting") !== undefined
    };
}

export type Particle = {
    em: Emitter, def: Def, scope: Scope,
    x: number, y: number, z: number, px: number, py: number, pz: number,
    vx: number, vy: number, vz: number, age: number, life: number,
    rot: number, prot: number, rate: number, dir: V3, sx: number, sy: number,
    u0: number, v0: number, u1: number, v1: number, r: number, g: number, b: number, a: number,
    dead: boolean, sign: number, tl: number, ground: boolean
};

export type Emitter = {
    def: Def, scope: Scope, x: number, y: number, z: number, yaw: number, px: number, py: number, pz: number, pyaw: number,
    vx: number, vy: number, vz: number, parent: Emitter | null,
    age: number, activeTime: number, sleepTime: number, expired: boolean, started: boolean, single: boolean, pending: number,
    particles: Particle[], tl: number, travel: number, travelDone: number, loops: number[]
};

export type FxWorld = {
    emitters: Emitter[],
    total: number,
    log: string[],
    resolve: (id: string) => Def | null,
    cap: number,
    rand: () => number,
    drive?: (em: Emitter) => void,
    root?: Emitter | null
};

function rotY(yaw: number, x: number, y: number, z: number): V3 {
    const c = Math.cos(yaw * RAD), s = Math.sin(yaw * RAD);
    return [x * c + z * s, y, -x * s + z * c];
}

function norm(v: V3): V3 {
    const l = Math.hypot(v[0], v[1], v[2]);
    return l > 1e-9 ? [v[0] / l, v[1] / l, v[2] / l] : [0, 0, 0];
}

function randomUnit(rand: () => number): V3 {
    const u = rand() * 2 - 1, a = rand() * Math.PI * 2, w = Math.sqrt(1 - u * u);
    return [w * Math.cos(a), u, w * Math.sin(a)];
}

function basis(n: V3): [V3, V3] {
    const ref: V3 = Math.abs(n[1]) < 0.99 ? [0, 1, 0] : [1, 0, 0];
    const a = norm([ref[1] * n[2] - ref[2] * n[1], ref[2] * n[0] - ref[0] * n[2], ref[0] * n[1] - ref[1] * n[0]]);
    const b: V3 = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]];
    return [a, b];
}

export const ENTITY_BOX = { w: 0.6, h: 1.8, below: 0 };

function sample(w: FxWorld, d: Def, s: Scope): { pos: V3, dir: V3 } {
    const sh = d.shape, r = w.rand;
    const off: V3 = [sh.offset[0](s), sh.offset[1](s), sh.offset[2](s)];
    let local: V3 = [0, 0, 0];
    let center: V3 = [0, 0, 0];
    if (sh.type === "emitter_shape_sphere") {
        const u = randomUnit(r), rad = sh.radius(s), k = sh.surface ? rad : rad * Math.cbrt(r());
        local = [u[0] * k, u[1] * k, u[2] * k];
    } else if (sh.type === "emitter_shape_box") {
        const h = sh.half.map(f => f(s)) as V3;
        local = [(r() * 2 - 1) * h[0], (r() * 2 - 1) * h[1], (r() * 2 - 1) * h[2]];
        if (sh.surface) {
            const face = Math.floor(r() * 6), sign = face % 2 ? -1 : 1, axis = face >> 1;
            local[axis] = sign * h[axis];
        }
    } else if (sh.type === "emitter_shape_disc") {
        const n = norm(sh.normal.map(f => f(s)) as V3);
        const [a, b] = basis(n[0] || n[1] || n[2] ? n : [0, 1, 0]);
        const t = r() * Math.PI * 2, rad = sh.radius(s), k = sh.surface ? rad : rad * Math.sqrt(r());
        const c = Math.cos(t) * k, si = Math.sin(t) * k;
        local = [a[0] * c + b[0] * si, a[1] * c + b[1] * si, a[2] * c + b[2] * si];
    } else if (sh.type === "emitter_shape_entity_aabb") {
        const hw = ENTITY_BOX.w / 2;
        const lo: V3 = [-hw, -ENTITY_BOX.below, -hw], hi: V3 = [hw, ENTITY_BOX.h - ENTITY_BOX.below, hw];
        local = [lo[0] + r() * (hi[0] - lo[0]), lo[1] + r() * (hi[1] - lo[1]), lo[2] + r() * (hi[2] - lo[2])];
        if (sh.surface) {
            const face = Math.floor(r() * 6), axis = face >> 1;
            local[axis] = face % 2 ? lo[axis] : hi[axis];
        }
        center = [0, (lo[1] + hi[1]) / 2, 0];
    }
    let dir: V3;
    if (sh.dir === "outwards" || sh.dir === "inwards") {
        dir = norm([local[0] - center[0], local[1] - center[1], local[2] - center[2]]);
        if (sh.dir === "inwards") dir = [-dir[0], -dir[1], -dir[2]];
    } else dir = norm([sh.dir[0](s), sh.dir[1](s), sh.dir[2](s)]);
    return { pos: [off[0] + local[0], off[1] + local[1], off[2] + local[2]], dir };
}

function particleScope(w: FxWorld, em: Emitter): Scope {
    const s = newScope(em.scope, w.rand, em.def.curves);
    for (let i = 1; i <= 4; i++) s.vars.set("particle_random_" + i, w.rand());
    s.vars.set("particle_age", 0);
    s.vars.set("particle_lifetime", 0);
    return s;
}

function worldPos(em: Emitter, p: Particle): V3 {
    if (!em.def.local.position) return [p.x, p.y, p.z];
    const l = em.def.local.rotation ? rotY(em.yaw, p.x, p.y, p.z) : [p.x, p.y, p.z];
    return [em.x + l[0], em.y + l[1], em.z + l[2]];
}

export function emit(w: FxWorld, em: Emitter, inherit?: V3) {
    if (w.total >= w.cap) return null;
    const d = em.def;
    const s = particleScope(w, em);
    const { pos, dir } = sample(w, d, s);
    const life = d.maxLife ? d.maxLife(s) : Infinity;
    s.vars.set("particle_lifetime", life);
    let v: V3 = [0, 0, 0];
    if (Array.isArray(d.speed)) v = [d.speed[0](s), d.speed[1](s), d.speed[2](s)];
    else if (d.speed) { const k = d.speed(s); v = [dir[0] * k, dir[1] * k, dir[2] * k]; }
    let lp: V3 = pos;
    if (d.local.rotation) { lp = rotY(em.yaw, ...pos); v = rotY(em.yaw, ...v); }
    const wp: V3 = d.local.position ? pos : [em.x + lp[0], em.y + lp[1], em.z + lp[2]];
    if (d.local.velocity) { v[0] += em.vx; v[1] += em.vy; v[2] += em.vz; }
    if (inherit) { v[0] += inherit[0]; v[1] += inherit[1]; v[2] += inherit[2]; }
    const part: Particle = {
        em, def: d, scope: s, x: wp[0], y: wp[1], z: wp[2], px: wp[0], py: wp[1], pz: wp[2], vx: v[0], vy: v[1], vz: v[2],
        age: 0, life, rot: d.spin ? d.spin.rot(s) : 0, prot: 0, rate: d.spin ? d.spin.rate(s) : 0, dir: norm(v),
        sx: 0, sy: 0, u0: 0, v0: 0, u1: 1, v1: 1, r: 1, g: 1, b: 1, a: 1, dead: false, sign: 0, tl: 0, ground: false
    };
    part.prot = part.rot;
    if (d.killPlane) part.sign = Math.sign(plane(d.killPlane, part, em));
    em.particles.push(part);
    w.total++;
    fire(w, em, d.pEvents.creation, part);
    appearance(w, part);
    return part;
}

function plane(k: number[], p: Particle, em: Emitter) {
    const [x, y, z] = worldPos(em, p);
    return k[0] * (x - em.x) + k[1] * (y - em.y) + k[2] * (z - em.z) + k[3];
}

function setEmitterVars(em: Emitter) {
    em.scope.vars.set("emitter_age", em.age);
    em.scope.vars.set("emitter_lifetime", em.activeTime);
}

export function spawnEmitter(w: FxWorld, def: Def, x: number, y: number, z: number, opts: { parent?: Emitter | null, pre?: Json, single?: boolean, yaw?: number, inheritScope?: Scope | null } = {}): Emitter | null {
    if (w.emitters.length >= 256) return null;
    const scope = newScope(null, w.rand, def.curves);
    for (let i = 1; i <= 4; i++) scope.vars.set("emitter_random_" + i, w.rand());
    scope.vars.set("entity_scale", 1);
    const em: Emitter = {
        def, scope, x, y, z, yaw: opts.yaw ?? 0, px: x, py: y, pz: z, pyaw: opts.yaw ?? 0, vx: 0, vy: 0, vz: 0, parent: opts.parent ?? null,
        age: 0, activeTime: 0, sleepTime: 0, expired: false, started: false, single: !!opts.single, pending: 0,
        particles: [], tl: 0, travel: 0, travelDone: 0, loops: def.emEvents.looping.map(() => 0)
    };
    if (opts.pre !== undefined) prog(opts.pre)(scope);
    def.emCreate?.(scope);
    startLoop(em);
    w.emitters.push(em);
    fire(w, em, def.emEvents.creation);
    if (em.single) {
        emit(w, em);
        em.expired = true;
    }
    return em;
}

function startLoop(em: Emitter) {
    const d = em.def;
    setEmitterVars(em);
    em.activeTime = d.life.type === "emitter_lifetime_expression" ? Infinity : Math.max(0, d.life.active(em.scope));
    em.sleepTime = d.life.type === "emitter_lifetime_looping" ? Math.max(0, d.life.sleep(em.scope)) : 0;
    em.age = 0;
    em.tl = 0;
    em.started = false;
}

function soundLog(w: FxWorld, text: string) {
    w.log.push(text);
    if (w.log.length > 40) w.log.shift();
}

export function fire(w: FxWorld, em: Emitter, list: string[], p?: Particle) {
    for (const name of list) runEvent(w, em, em.def.events[name], p, 0);
}

function runEvent(w: FxWorld, em: Emitter, ev: Json, p: Particle | undefined, depth: number) {
    if (!ev || typeof ev !== "object" || depth > 8) return;
    const scope = p ? p.scope : em.scope;
    if (Array.isArray(ev.sequence)) for (const x of ev.sequence) runEvent(w, em, x, p, depth + 1);
    if (Array.isArray(ev.randomize) && ev.randomize.length) {
        const total = ev.randomize.reduce((n: number, x: Json) => n + Math.max(0, num(x?.weight, 1)), 0);
        let k = w.rand() * total;
        for (const x of ev.randomize) {
            k -= Math.max(0, num(x?.weight, 1));
            if (k <= 0) { runEvent(w, em, x, p, depth + 1); break; }
        }
    }
    if (typeof ev.expression === "string") prog(ev.expression)(scope);
    if (typeof ev.log === "string") soundLog(w, ev.log);
    if (ev.sound_effect && typeof ev.sound_effect.event_name === "string") soundLog(w, "♪ " + ev.sound_effect.event_name);
    const pe = ev.particle_effect;
    if (pe && typeof pe.effect === "string") {
        const def = w.resolve(pe.effect);
        if (!def) { soundLog(w, "? " + pe.effect); return; }
        const pos: V3 = p ? worldPos(em, p) : [em.x, em.y, em.z];
        const type = String(pe.type ?? "emitter");
        if (type === "particle" || type === "particle_with_velocity") {
            const child = spawnEmitter(w, def, pos[0], pos[1], pos[2], { pre: pe.pre_effect_expression, yaw: em.yaw, single: true });
            if (child) {
                if (type === "particle_with_velocity" && p) {
                    const last = child.particles[child.particles.length - 1];
                    if (last) { last.vx += p.vx; last.vy += p.vy; last.vz += p.vz; }
                }
            }
            return;
        }
        spawnEmitter(w, def, pos[0], pos[1], pos[2], { pre: pe.pre_effect_expression, parent: type === "emitter_bound" ? em : null, yaw: em.yaw });
    }
}

function appearance(_w: FxWorld, p: Particle) {
    const d = p.def, s = p.scope;
    s.vars.set("particle_age", p.age);
    s.vars.set("particle_lifetime", p.life);
    d.pRender?.(s);
    const b = d.bill;
    if (b) {
        p.sx = b.size[0](s);
        p.sy = b.size[1](s);
        if (b.dirMode === "custom") p.dir = norm([b.custom[0](s), b.custom[1](s), b.custom[2](s)]);
        else if (!d.parametric?.dir) {
            const sp = Math.hypot(p.vx, p.vy, p.vz);
            if (sp > b.minSpeed) p.dir = [p.vx / sp, p.vy / sp, p.vz / sp];
        }
        if (b.flip) {
            const f = b.flip;
            const max = Math.max(1, Math.floor(f.max(s)));
            const fps = f.stretch && Number.isFinite(p.life) && p.life > 0 ? max / p.life : f.fps;
            let frame = Math.floor(p.age * fps);
            frame = f.loop ? frame % max : Math.min(frame, max - 1);
            const bu = f.base[0](s) + f.step[0] * frame, bv = f.base[1](s) + f.step[1] * frame;
            p.u0 = bu / b.texW; p.v0 = bv / b.texH; p.u1 = (bu + f.size[0]) / b.texW; p.v1 = (bv + f.size[1]) / b.texH;
        } else if (b.uv) {
            const u = b.uv[0](s), v = b.uv[1](s);
            const su = b.uvSize ? b.uvSize[0](s) : b.texW, sv = b.uvSize ? b.uvSize[1](s) : b.texH;
            p.u0 = u / b.texW; p.v0 = v / b.texH; p.u1 = (u + su) / b.texW; p.v1 = (v + sv) / b.texH;
        } else { p.u0 = 0; p.v0 = 0; p.u1 = 1; p.v1 = 1; }
    } else { p.sx = 0; p.sy = 0; }
    const t = d.tint;
    if (t.mode === "static") {
        p.r = t.color[0](s); p.g = t.color[1](s); p.b = t.color[2](s); p.a = t.color[3](s);
    } else if (t.mode === "gradient" && t.stops.length) {
        const x = t.interp(s);
        const st = t.stops;
        let A = st[0], B = st[0], k = 0;
        if (x <= st[0].t) { A = B = st[0]; }
        else if (x >= st[st.length - 1].t) { A = B = st[st.length - 1]; }
        else for (let i = 1; i < st.length; i++) {
            if (x <= st[i].t) { A = st[i - 1]; B = st[i]; k = (x - A.t) / (B.t - A.t || 1); break; }
        }
        const ca = A.c.map(f => f(s)), cb = B === A ? ca : B.c.map(f => f(s));
        p.r = ca[0] + (cb[0] - ca[0]) * k; p.g = ca[1] + (cb[1] - ca[1]) * k; p.b = ca[2] + (cb[2] - ca[2]) * k; p.a = ca[3] + (cb[3] - ca[3]) * k;
    } else { p.r = p.g = p.b = p.a = 1; }
}

function blockName(s: string) {
    return s.includes(":") ? s : "minecraft:" + s;
}

function kill(w: FxWorld, p: Particle) {
    if (p.dead) return;
    p.dead = true;
    fire(w, p.em, p.def.pEvents.expiration, p);
}

function stepParticle(w: FxWorld, p: Particle) {
    const d = p.def, s = p.scope, em = p.em;
    p.px = p.x; p.py = p.y; p.pz = p.z;
    p.prot = p.rot;
    s.vars.set("particle_age", p.age);
    s.vars.set("particle_lifetime", p.life);
    d.pUpdate?.(s);
    if (p.age >= p.life || (d.expire && d.expire(s) !== 0)) return kill(w, p);
    if (d.parametric) {
        const pm = d.parametric;
        if (pm.pos) {
            let l: V3 = [pm.pos[0](s), pm.pos[1](s), pm.pos[2](s)];
            if (d.local.rotation) l = rotY(em.yaw, ...l);
            if (d.local.position) { p.x = l[0]; p.y = l[1]; p.z = l[2]; }
            else { p.x = em.x + l[0]; p.y = em.y + l[1]; p.z = em.z + l[2]; }
            p.vx = (p.x - p.px) / DT; p.vy = (p.y - p.py) / DT; p.vz = (p.z - p.pz) / DT;
        }
        if (pm.dir) p.dir = norm([pm.dir[0](s), pm.dir[1](s), pm.dir[2](s)]);
        if (pm.rot) p.rot = pm.rot(s);
    } else if (d.dynamic) {
        const dy = d.dynamic;
        const drag = dy.drag(s);
        const ax = dy.acc[0](s) - drag * p.vx, ay = dy.acc[1](s) - drag * p.vy, az = dy.acc[2](s) - drag * p.vz;
        p.vx += ax * DT; p.vy += ay * DT; p.vz += az * DT;
        const racc = dy.racc(s) - dy.rdrag(s) * p.rate;
        p.rate += racc * DT;
        move(w, p);
        p.rot += p.rate * DT;
    } else {
        p.rot += p.rate * DT;
    }
    if (p.dead) return;
    if (d.killPlane) {
        const v = Math.sign(plane(d.killPlane, p, em));
        if (p.sign === 0) p.sign = v;
        else if (v !== 0 && v !== p.sign) return kill(w, p);
    }
    if (d.inBlocks || d.notInBlocks) {
        const [, y] = worldPos(em, p);
        const block = y < 0 ? "minecraft:stone" : "minecraft:air";
        if (d.inBlocks?.some(b => blockName(b) === block)) return kill(w, p);
        if (d.notInBlocks && !d.notInBlocks.some(b => blockName(b) === block)) return kill(w, p);
    }
    const next = p.age + DT;
    for (const [t, ev] of d.pEvents.timeline) if (t >= p.age && t < next) fire(w, em, ev, p);
    p.age = next;
    appearance(w, p);
}

function move(w: FxWorld, p: Particle) {
    const d = p.def, c = d.collision, em = p.em;
    let dx = p.vx * DT, dy = p.vy * DT, dz = p.vz * DT;
    if (c && !d.local.position && c.enabled(p.scope) !== 0) {
        const bottom = p.y - c.radius;
        if (bottom + dy < 0 && dy < 0) {
            const impact = Math.abs(p.vy);
            dy = -bottom;
            if (bottom < 0) dy = 0;
            for (const e of c.events) if (impact >= e.min) fire(w, em, [e.event], p);
            if (c.expire) { p.x += dx; p.y += dy; p.z += dz; return kill(w, p); }
            p.vy = -p.vy * c.rest;
            if (Math.abs(p.vy) < 0.01) p.vy = 0;
            p.ground = true;
        } else if (bottom > 0.001 || dy > 0) p.ground = false;
        if (p.ground && c.drag > 0) {
            const h = Math.hypot(p.vx, p.vz);
            if (h > 0) {
                const k = Math.max(0, h - c.drag * DT) / h;
                p.vx *= k; p.vz *= k;
                dx = p.vx * DT; dz = p.vz * DT;
            }
        }
    }
    p.x += dx; p.y += dy; p.z += dz;
}

export function tickEmitter(w: FxWorld, em: Emitter) {
    const d = em.def;
    em.px = em.x; em.py = em.y; em.pz = em.z; em.pyaw = em.yaw;
    if (w.drive && w.root === em) w.drive(em);
    if (em.parent) {
        if (em.parent.particles.length === 0 && em.parent.expired && !w.emitters.includes(em.parent)) em.parent = null;
        else {
            em.vx = (em.parent.x - em.x) / DT; em.vy = (em.parent.y - em.y) / DT; em.vz = (em.parent.z - em.z) / DT;
            em.x = em.parent.x; em.y = em.parent.y; em.z = em.parent.z; em.yaw = em.parent.yaw;
        }
    }
    setEmitterVars(em);
    if (!em.expired) {
        d.emUpdate?.(em.scope);
        let active = true, end = false;
        if (d.life.type === "emitter_lifetime_expression") {
            active = d.life.activation(em.scope) !== 0;
            end = d.life.expiration(em.scope) !== 0;
        } else if (em.age >= em.activeTime) {
            if (d.life.type === "emitter_lifetime_looping") {
                active = false;
                if (em.age >= em.activeTime + em.sleepTime) { startLoop(em); setEmitterVars(em); active = true; }
            } else {
                active = !em.started;
                end = true;
            }
        }
        if (active) {
            const r = d.rate;
            if (r?.type === "emitter_rate_instant") {
                if (!em.started) {
                    const n = Math.max(0, Math.round(r.num(em.scope)));
                    for (let i = 0; i < n; i++) emit(w, em);
                }
            } else if (r?.type === "emitter_rate_steady") {
                em.pending += Math.max(0, r.num(em.scope)) * DT;
                const max = r.max(em.scope);
                while (em.pending >= 1) {
                    em.pending -= 1;
                    if (em.particles.length < max) emit(w, em);
                }
            } else if (r?.type === "emitter_rate_manual") {
                if (!em.started) emit(w, em);
            }
            em.started = true;
            const next = em.age + DT;
            for (const [t, ev] of d.emEvents.timeline) if (t >= em.age && t < next) fire(w, em, ev);
        }
        if (end) {
            em.expired = true;
            fire(w, em, d.emEvents.expiration);
        }
    }
    const moved = Math.hypot(em.vx, em.vy, em.vz) * DT;
    if (moved > 0) {
        const before = em.travel;
        em.travel += moved;
        for (const [t, ev] of d.emEvents.travel) if (t > before && t <= em.travel) fire(w, em, ev);
        d.emEvents.looping.forEach((l, i) => {
            em.loops[i] += moved;
            while (em.loops[i] >= l.distance) { em.loops[i] -= l.distance; fire(w, em, l.effects); }
        });
    }
    let n = 0;
    for (const p of em.particles) {
        stepParticle(w, p);
        if (!p.dead) em.particles[n++] = p;
        else w.total--;
    }
    em.particles.length = n;
    em.age += DT;
    return !(em.expired && em.particles.length === 0);
}

export function tickWorld(w: FxWorld) {
    const list = w.emitters.slice();
    const keep = new Set<Emitter>();
    for (const em of list) if (tickEmitter(w, em)) keep.add(em);
    w.emitters = w.emitters.filter(e => keep.has(e) || !list.includes(e));
}

export function newWorld(resolve: (id: string) => Def | null, cap: number): FxWorld {
    return { emitters: [], total: 0, log: [], resolve, cap, rand: Math.random };
}

function wrap180(a: number) {
    return ((a + 180) % 360 + 360) % 360 - 180;
}

export function emitterYaw(em: Emitter, t: number) {
    return em.pyaw + wrap180(em.yaw - em.pyaw) * t;
}

export function renderPos(p: Particle, t: number): V3 {
    const em = p.em, d = p.def;
    const x = p.px + (p.x - p.px) * t, y = p.py + (p.y - p.py) * t, z = p.pz + (p.z - p.pz) * t;
    if (!d.local.position) return [x, y, z];
    const l = d.local.rotation ? rotY(emitterYaw(em, t), x, y, z) : [x, y, z];
    return [em.px + (em.x - em.px) * t + l[0], em.py + (em.y - em.py) * t + l[1], em.pz + (em.z - em.pz) * t + l[2]];
}

function set(dst: V3, src: V3) {
    dst[0] = src[0]; dst[1] = src[1]; dst[2] = src[2];
}

const isZero = (v: V3) => v[0] === 0 && v[1] === 0 && v[2] === 0;
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export function quadAxes(facing: string, pos: V3, d: V3, cam: V3, camR: V3, camU: V3, yaw: number, right: V3, up: V3) {
    const dir = norm(d);
    const hasDir = !isZero(dir);
    switch (facing) {
        case "rotate_y": {
            let r = norm([camR[0], 0, camR[2]]);
            if (r[0] === 0 && r[2] === 0) r = [1, 0, 0];
            set(right, r); set(up, [0, 1, 0]);
            return;
        }
        case "lookat_xyz":
        case "lookat_direction": {
            const n = norm([cam[0] - pos[0], cam[1] - pos[1], cam[2] - pos[2]]);
            if (facing === "lookat_direction" && hasDir) {
                const u = norm(cross(n, dir));
                if (!isZero(u)) { set(right, dir); set(up, u); return; }
            }
            const r = norm([n[2], 0, -n[0]]);
            if (r[0] === 0 && r[2] === 0) { set(right, camR); set(up, camU); return; }
            set(right, r); set(up, cross(n, r));
            return;
        }
        case "lookat_y": {
            const n = norm([cam[0] - pos[0], 0, cam[2] - pos[2]]);
            let r = norm([n[2], 0, -n[0]]);
            if (r[0] === 0 && r[2] === 0) r = norm([camR[0], 0, camR[2]]);
            if (r[0] === 0 && r[2] === 0) r = [1, 0, 0];
            set(right, r); set(up, [0, 1, 0]);
            return;
        }
        case "direction_x":
        case "direction_y":
        case "direction_z": {
            if (!hasDir) break;
            let a = norm([-dir[2], 0, dir[0]]);
            if (a[0] === 0 && a[2] === 0) a = norm([0, dir[2], -dir[1]]);
            const b = cross(a, dir);
            if (facing === "direction_x") { set(right, dir); set(up, b); }
            else if (facing === "direction_y") { set(right, a); set(up, dir); }
            else { set(right, cross(b, dir)); set(up, b); }
            return;
        }
        case "emitter_transform_xy": set(right, rotY(yaw, 1, 0, 0)); set(up, [0, 1, 0]); return;
        case "emitter_transform_xz": set(right, rotY(yaw, 1, 0, 0)); set(up, rotY(yaw, 0, 0, 1)); return;
        case "emitter_transform_yz": set(right, rotY(yaw, 0, 0, 1)); set(up, [0, 1, 0]); return;
    }
    set(right, camR); set(up, camU);
}

export function spin(right: V3, up: V3, deg: number) {
    if (!deg) return;
    const a = deg * RAD, c = Math.cos(a), s = Math.sin(a);
    const r: V3 = [right[0] * c + up[0] * s, right[1] * c + up[1] * s, right[2] * c + up[2] * s];
    const u: V3 = [up[0] * c - right[0] * s, up[1] * c - right[1] * s, up[2] * c - right[2] * s];
    set(right, r); set(up, u);
}

