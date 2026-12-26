import { C, type FxFile, type Json } from "./fxModel";

export type FxTemplate = { id: string, title: string, icon: "wand" | "sun" | "wind" | "droplet" | "moon" | "atom" | "burst" | "dice", sprite: "dot" | "soft" | "spark", make: (id: (name: string) => string, name: string) => { main: FxFile, extra?: { suffix: string, file: FxFile }[], javaSounds?: Record<string, string> } };

function file(material: string, components: Record<string, Json>, events?: Record<string, Json>, curves?: Record<string, Json>): FxFile {
    const c: Record<string, Json> = {};
    for (const [k, v] of Object.entries(components)) c[C + k] = v;
    return {
        format_version: "1.10.0",
        particle_effect: {
            description: { identifier: "", basic_render_parameters: { material, texture: "" } },
            ...(curves ? { curves } : {}),
            ...(events ? { events } : {}),
            components: c
        }
    };
}

export const TEMPLATES: FxTemplate[] = [
    {
        id: "basic", title: "Basic", icon: "wand", sprite: "dot",
        make: () => ({
            main: file("particles_alpha", {
                emitter_rate_steady: { spawn_rate: 8, max_particles: 50 },
                emitter_lifetime_looping: { active_time: 1 },
                emitter_shape_sphere: { radius: 0.2, direction: "outwards" },
                particle_initial_speed: 1.5,
                particle_lifetime_expression: { max_lifetime: 1 },
                particle_motion_dynamic: { linear_acceleration: [0, -2, 0] },
                particle_appearance_billboard: { size: [0.1, 0.1], facing_camera_mode: "rotate_xyz" },
                particle_appearance_tinting: { color: "#FFFFFFFF" }
            })
        })
    },
    {
        id: "flame", title: "Flame", icon: "sun", sprite: "soft",
        make: () => ({
            main: file("particles_add", {
                emitter_rate_steady: { spawn_rate: 40, max_particles: 80 },
                emitter_lifetime_looping: { active_time: 1 },
                emitter_shape_disc: { radius: 0.3, plane_normal: "y", direction: [0, 1, 0] },
                particle_initial_speed: "math.random(0.4, 0.9)",
                particle_lifetime_expression: { max_lifetime: "math.random(0.5, 0.9)" },
                particle_motion_dynamic: { linear_acceleration: [0, 1.5, 0], linear_drag_coefficient: 1 },
                particle_appearance_billboard: { size: ["0.15 * (1 - v.particle_age / v.particle_lifetime)", "0.15 * (1 - v.particle_age / v.particle_lifetime)"], facing_camera_mode: "rotate_xyz" },
                particle_appearance_tinting: { color: { gradient: { "0.0": "#FFFFF080", "0.4": "#FFFF8020", "1.0": "#00601808" }, interpolant: "v.particle_age / v.particle_lifetime" } }
            })
        })
    },
    {
        id: "smoke", title: "Smoke", icon: "wind", sprite: "soft",
        make: () => ({
            main: file("particles_blend", {
                emitter_rate_steady: { spawn_rate: 10, max_particles: 40 },
                emitter_lifetime_looping: { active_time: 1 },
                emitter_shape_sphere: { radius: 0.2, direction: [0, 1, 0] },
                particle_initial_speed: 0.3,
                particle_initial_spin: { rotation: "math.random(0, 360)", rotation_rate: "math.random(-40, 40)" },
                particle_lifetime_expression: { max_lifetime: "math.random(2, 3)" },
                particle_motion_dynamic: { linear_acceleration: [0, 0.6, 0], linear_drag_coefficient: 1 },
                particle_appearance_billboard: { size: ["0.1 + v.particle_age * 0.12", "0.1 + v.particle_age * 0.12"], facing_camera_mode: "rotate_xyz" },
                particle_appearance_tinting: { color: ["0.55", "0.55", "0.58", "0.8 * (1 - v.particle_age / v.particle_lifetime)"] }
            })
        })
    },
    {
        id: "rain", title: "Rain", icon: "droplet", sprite: "dot",
        make: () => ({
            main: file("particles_blend", {
                emitter_rate_steady: { spawn_rate: 150, max_particles: 400 },
                emitter_lifetime_looping: { active_time: 1 },
                emitter_shape_box: { offset: [0, 6, 0], half_dimensions: [4, 0, 4], direction: [0, -1, 0] },
                particle_initial_speed: 10,
                particle_lifetime_expression: { max_lifetime: 2 },
                particle_kill_plane: [0, 1, 0, 0],
                particle_motion_dynamic: {},
                particle_appearance_billboard: { size: [0.015, 0.25], facing_camera_mode: "lookat_y" },
                particle_appearance_tinting: { color: "#B080A8FF" }
            })
        })
    },
    {
        id: "snow", title: "Snow", icon: "moon", sprite: "dot",
        make: () => ({
            main: file("particles_alpha", {
                emitter_rate_steady: { spawn_rate: 30, max_particles: 300 },
                emitter_lifetime_looping: { active_time: 1 },
                emitter_shape_box: { offset: [0, 5, 0], half_dimensions: [4, 0, 4], direction: [0, -1, 0] },
                particle_initial_speed: 0.8,
                particle_lifetime_expression: { max_lifetime: 8 },
                particle_motion_dynamic: { linear_acceleration: ["math.sin(v.particle_age * 120 + v.particle_random_1 * 360) * 0.6", -0.2, "math.cos(v.particle_age * 90 + v.particle_random_2 * 360) * 0.6"], linear_drag_coefficient: 0.6 },
                particle_motion_collision: { collision_radius: 0.05, expire_on_contact: true },
                particle_appearance_billboard: { size: ["0.03 + v.particle_random_3 * 0.03", "0.03 + v.particle_random_3 * 0.03"], facing_camera_mode: "rotate_xyz" },
                particle_appearance_tinting: { color: "#FFFFFFFF" }
            })
        })
    },
    {
        id: "spiral", title: "Spiral", icon: "atom", sprite: "dot",
        make: () => ({
            main: file("particles_add", {
                emitter_local_space: { position: true, rotation: true },
                emitter_rate_steady: { spawn_rate: 30, max_particles: 100 },
                emitter_lifetime_looping: { active_time: 2 },
                emitter_shape_point: {},
                particle_lifetime_expression: { max_lifetime: 2 },
                particle_motion_parametric: { relative_position: ["math.cos(v.particle_age * 360 + v.emitter_age * 90) * 0.6", "v.particle_age", "math.sin(v.particle_age * 360 + v.emitter_age * 90) * 0.6"] },
                particle_appearance_billboard: { size: [0.06, 0.06], facing_camera_mode: "lookat_xyz" },
                particle_appearance_tinting: { color: { gradient: ["#FFB060FF", "#FF60D0FF", "#0060FFE0"], interpolant: "v.particle_age / v.particle_lifetime" } }
            })
        })
    },
    {
        id: "firework", title: "Firework", icon: "burst", sprite: "spark",
        make: (id, name) => ({
            main: file("particles_add", {
                emitter_rate_instant: { num_particles: 1 },
                emitter_lifetime_once: { active_time: 0 },
                emitter_shape_point: {},
                particle_initial_speed: [0, 12, 0],
                particle_lifetime_expression: { max_lifetime: 0.9 },
                particle_lifetime_events: { expiration_event: "burst" },
                particle_motion_dynamic: { linear_acceleration: [0, -9.8, 0] },
                particle_appearance_billboard: { size: [0.04, 0.2], facing_camera_mode: "lookat_direction" },
                particle_appearance_tinting: { color: "#FFFFE0A0" }
            }, { burst: { sequence: [{ particle_effect: { effect: id(name + "_burst"), type: "emitter" } }, { sound_effect: { event_name: "firework.blast" } }] } }),
            javaSounds: { "firework.blast": "minecraft:entity.firework_rocket.blast" },
            extra: [{
                suffix: "_burst",
                file: file("particles_add", {
                    emitter_initialization: { creation_expression: "v.hue = math.random_integer(0, 2);" },
                    emitter_rate_instant: { num_particles: 80 },
                    emitter_lifetime_once: { active_time: 0 },
                    emitter_shape_sphere: { radius: 0.1, surface_only: true, direction: "outwards" },
                    particle_initial_speed: "math.random(5, 6)",
                    particle_lifetime_expression: { max_lifetime: "math.random(1, 1.5)" },
                    particle_motion_dynamic: { linear_acceleration: [0, -3, 0], linear_drag_coefficient: 2 },
                    particle_appearance_billboard: { size: [0.06, 0.06], facing_camera_mode: "rotate_xyz" },
                    particle_appearance_tinting: { color: ["v.hue == 0 ? 1 : 0.4", "v.hue == 1 ? 1 : 0.5", "v.hue == 2 ? 1 : 0.4", "1 - v.particle_age / v.particle_lifetime"] }
                })
            }]
        })
    },
    {
        id: "bounce", title: "Bounce", icon: "dice", sprite: "dot",
        make: () => ({
            main: file("particles_alpha", {
                emitter_rate_instant: { num_particles: 20 },
                emitter_lifetime_looping: { active_time: 3 },
                emitter_shape_sphere: { offset: [0, 1, 0], radius: 0.2, direction: "outwards" },
                particle_initial_speed: 4,
                particle_lifetime_expression: { max_lifetime: 3 },
                particle_motion_dynamic: { linear_acceleration: [0, -9.8, 0] },
                particle_motion_collision: { collision_radius: 0.05, coefficient_of_restitution: 0.6, collision_drag: 2 },
                particle_appearance_billboard: { size: [0.05, 0.05], facing_camera_mode: "lookat_xyz" },
                particle_appearance_tinting: { color: "#FF60C0FF" },
                particle_appearance_lighting: {}
            })
        })
    }
];

const T = 0xffffffff;
const H = 0xffffff80;

export function templateSprite(kind: FxTemplate["sprite"]): { w: number, h: number, px: number[] } {
    if (kind === "spark") return { w: 8, h: 8, px: Array.from({ length: 64 }, (_, i) => { const x = i % 8, y = i >> 3; return x >= 3 && x <= 4 ? T : y >= 3 && y <= 4 && x >= 2 && x <= 5 ? H : 0; }) };
    if (kind === "soft") return {
        w: 8, h: 8, px: Array.from({ length: 64 }, (_, i) => {
            const x = i % 8 - 3.5, y = (i >> 3) - 3.5, d = Math.hypot(x, y);
            const a = Math.max(0, Math.min(1, (4 - d) / 2.5));
            return a <= 0 ? 0 : ((0xffffff00 | Math.round(a * 255)) >>> 0);
        })
    };
    return { w: 8, h: 8, px: Array.from({ length: 64 }, (_, i) => { const x = i % 8 - 3.5, y = (i >> 3) - 3.5; return Math.hypot(x, y) < 3.2 ? T : 0; }) };
}
