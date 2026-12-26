import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { grid, type Sprite } from "./ParticlePreview";
import { buildDef, DT, emitterYaw, ENTITY_BOX, newWorld, quadAxes, renderPos, spawnEmitter, spin, tickWorld, type Def, type FxWorld } from "./fxSim";
import { identifier, type FxEntry } from "./fxModel";

export type FxMove = "none" | "circle" | "line";
export type FxView = { play: boolean, restart: number, move: FxMove, box: boolean, repeat: boolean };
export type FxStats = { particles: number, emitters: number, log: string[] };

const CAP = 8000;
const MATERIALS = ["particles_opaque", "particles_alpha", "particles_blend", "particles_add"];

const VERT = `
attribute vec4 tint;
varying vec2 vUv;
varying vec4 vTint;
void main() {
    vUv = uv;
    vTint = tint;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = `
uniform sampler2D atlas;
varying vec2 vUv;
varying vec4 vTint;
void main() {
    vec4 c = texture2D(atlas, vUv) * vTint;
    if (c.a < 0.1) discard;
    gl_FragColor = c;
}`;

type Rect = [number, number, number, number];
type Atlas = { tex: THREE.CanvasTexture, rects: Map<string, Rect> };
const WHITE = "\u0000white";

function buildAtlas(sprites: Map<string, Sprite>): Atlas {
    const list: [string, Sprite][] = [[WHITE, { w: 1, h: 1, px: [0xffffffff] }], ...sprites];
    list.sort((a, b) => b[1].h - a[1].h);
    const width = Math.max(256, ...list.map(([, s]) => s.w + 2));
    const spots: [string, Sprite, number, number][] = [];
    let x = 0, y = 0, row = 0;
    for (const [key, s] of list) {
        if (x + s.w + 2 > width) { x = 0; y += row; row = 0; }
        spots.push([key, s, x + 1, y + 1]);
        x += s.w + 2;
        row = Math.max(row, s.h + 2);
    }
    const height = Math.max(1, y + row);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    const rects = new Map<string, Rect>();
    for (const [key, s, sx, sy] of spots) {
        const img = new ImageData(s.w, s.h);
        for (let i = 0; i < s.w * s.h; i++) {
            const v = s.px[i] >>> 0, o = i * 4;
            img.data[o] = v >>> 24; img.data[o + 1] = (v >>> 16) & 255; img.data[o + 2] = (v >>> 8) & 255; img.data[o + 3] = v & 255;
        }
        ctx.putImageData(img, sx, sy);
        rects.set(key, [sx / width, sy / height, s.w / width, s.h / height]);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.flipY = false;
    tex.colorSpace = THREE.NoColorSpace;
    return { tex, rects };
}

type Batch = { mesh: THREE.Mesh, geo: THREE.BufferGeometry, pos: Float32Array, uv: Float32Array, tint: Float32Array, n: number };

function batch(material: string, atlas: { value: THREE.Texture | null }): Batch {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(CAP * 12), uv = new Float32Array(CAP * 8), tint = new Float32Array(CAP * 16);
    const index = new Uint32Array(CAP * 6);
    for (let i = 0; i < CAP; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("tint", new THREE.BufferAttribute(tint, 4).setUsage(THREE.DynamicDrawUsage));
    const add = material === "particles_add", blend = material === "particles_blend";
    const mat = new THREE.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide,
        uniforms: { atlas },
        transparent: add || blend,
        depthWrite: !(add || blend),
        blending: add ? THREE.CustomBlending : blend ? THREE.NormalBlending : THREE.NoBlending,
        blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = MATERIALS.indexOf(material);
    return { mesh, geo, pos, uv, tint, n: 0 };
}

function entityBox() {
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(ENTITY_BOX.w, ENTITY_BOX.h, ENTITY_BOX.w)), new THREE.LineBasicMaterial({ color: 0xd9a84f }));
    const g = new THREE.Group();
    box.position.set(0, ENTITY_BOX.h / 2 - ENTITY_BOX.below, 0);
    g.add(box);
    return g;
}

export type FxSource = { entries: FxEntry[], rootId: string, ns: string, sprites: Map<string, Sprite>, vars: string, strict?: boolean };

export function FxPreview({ source, view, onStats }: { source: FxSource, view: FxView, onStats?: (s: FxStats) => void }) {
    const host = useRef<HTMLDivElement>(null);
    const state = useRef({
        source, view, onStats,
        defs: new Map<string, { json: unknown, def: Def }>(),
        world: null as FxWorld | null,
        atlas: null as Atlas | null,
        spritesDirty: true,
        reset: true,
        idle: 0,
        time: 0
    });
    const s0 = state.current;
    if (s0.source.sprites !== source.sprites) s0.spritesDirty = true;
    const root = source.entries.find(e => e.id === source.rootId);
    const prevRoot = s0.source.entries.find(e => e.id === s0.source.rootId);
    if (root?.json !== prevRoot?.json || source.vars !== s0.source.vars || source.ns !== s0.source.ns) s0.reset = true;
    s0.source = source;
    s0.view = view;
    s0.onStats = onStats;

    useEffect(() => { state.current.reset = true; }, [view.restart]);

    useEffect(() => {
        const el = host.current!;
        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
        renderer.setPixelRatio(window.devicePixelRatio);
        renderer.setClearColor(new THREE.Color().setStyle(getComputedStyle(el).getPropertyValue("--subSubBackground").trim() || "#202020", THREE.LinearSRGBColorSpace));
        renderer.domElement.style.display = "block";
        renderer.domElement.dataset.fxCanvas = "";
        el.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        scene.add(grid());
        const box = entityBox();
        scene.add(box);
        const camera = new THREE.PerspectiveCamera(50, 1, .05, 500);
        camera.position.set(4, 3.5, 5);
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.target.set(0, 1, 0);
        controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
        controls.update();
        const atlasUniform = { value: null as THREE.Texture | null };
        const batches = new Map(MATERIALS.map(m => [m, batch(m, atlasUniform)]));
        for (const b of batches.values()) scene.add(b.mesh);
        const resize = () => {
            const w = el.clientWidth, h = el.clientHeight;
            if (!w || !h) return;
            renderer.setSize(w, h);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
        };
        const ro = new ResizeObserver(resize);
        ro.observe(el);
        resize();

        const defOf = (e: FxEntry) => {
            const s = state.current;
            const id = identifier(s.source.ns, e.name);
            const hit = s.defs.get(e.id);
            if (hit && hit.json === e.json && hit.def.id === id) return hit.def;
            const def = buildDef(id, e.id, e.json);
            s.defs.set(e.id, { json: e.json, def });
            return def;
        };
        const resolve = (id: string) => {
            const s = state.current;
            const path = id.includes(":") ? id.slice(id.indexOf(":") + 1) : id;
            const e = s.source.entries.find(x => identifier(s.source.ns, x.name) === id) ?? (s.source.strict ? undefined : s.source.entries.find(x => x.name === path));
            return e ? defOf(e) : null;
        };
        const drive = (em: { x: number, y: number, z: number, vx: number, vy: number, vz: number, yaw: number }) => {
            const s = state.current;
            const t = s.time;
            let x = 0, z = 0, yaw = 0;
            if (s.view.move === "circle") {
                const a = t * Math.PI / 2;
                x = Math.cos(a) * 1.5;
                z = Math.sin(a) * 1.5;
                yaw = -a * 180 / Math.PI;
            } else if (s.view.move === "line") {
                const k = (t % 4) / 4;
                x = (k < .5 ? k * 4 - 1 : 3 - k * 4) * 1.5;
                yaw = k < .5 ? 90 : -90;
            }
            em.vx = (x - em.x) / DT; em.vy = 0; em.vz = (z - em.z) / DT;
            em.x = x; em.z = z; em.yaw = yaw;
        };
        const start = () => {
            const s = state.current;
            const w = newWorld(resolve, CAP);
            w.drive = drive;
            s.world = w;
            s.time = 0;
            s.idle = 0;
            const rootEntry = s.source.entries.find(e => e.id === s.source.rootId);
            w.root = rootEntry ? spawnEmitter(w, defOf(rootEntry), 0, 0, 0, { pre: s.source.vars.trim() || undefined }) : null;
        };

        const camPos: [number, number, number] = [0, 0, 0], camR: [number, number, number] = [1, 0, 0], camU: [number, number, number] = [0, 1, 0];
        const right: [number, number, number] = [0, 0, 0], up: [number, number, number] = [0, 0, 0];
        const vR = new THREE.Vector3(), vU = new THREE.Vector3();
        let raf = 0, last = performance.now(), acc = 0, statAt = 0;
        const frame = (now: number) => {
            raf = requestAnimationFrame(frame);
            const s = state.current;
            if (s.spritesDirty) {
                s.atlas?.tex.dispose();
                s.atlas = buildAtlas(s.source.sprites);
                atlasUniform.value = s.atlas.tex;
                s.spritesDirty = false;
            }
            if (s.reset) {
                s.reset = false;
                start();
                acc = 0;
            }
            const w = s.world!;
            const dt = Math.min(250, now - last);
            last = now;
            if (s.view.play) {
                acc += dt;
                while (acc >= 50) {
                    acc -= 50;
                    s.time += DT;
                    tickWorld(w);
                }
                if (w.emitters.length === 0) {
                    s.idle += dt;
                    if (s.view.repeat && s.idle > 600) start();
                }
            }
            const t = acc / 50;
            camPos[0] = camera.position.x; camPos[1] = camera.position.y; camPos[2] = camera.position.z;
            vR.set(1, 0, 0).applyQuaternion(camera.quaternion);
            vU.set(0, 1, 0).applyQuaternion(camera.quaternion);
            camR[0] = vR.x; camR[1] = vR.y; camR[2] = vR.z;
            camU[0] = vU.x; camU[1] = vU.y; camU[2] = vU.z;
            for (const b of batches.values()) b.n = 0;
            const rects = s.atlas!.rects;
            let total = 0;
            for (const em of w.emitters) {
                const d = em.def, b = batches.get(d.material) ?? batches.get("particles_alpha")!;
                const entry = s.source.entries.find(e => e.id === d.key);
                const rect = (entry?.texture ? rects.get(entry.texture) : undefined) ?? rects.get(WHITE)!;
                const bill = d.bill;
                if (!bill) continue;
                const yaw = emitterYaw(em, t);
                const opaque = d.material === "particles_opaque";
                for (const p of em.particles) {
                    total++;
                    if ((p.sx === 0 && p.sy === 0) || b.n >= CAP) continue;
                    const pos = renderPos(p, t);
                    quadAxes(bill.facing, pos, p.dir, camPos, camR, camU, yaw, right, up);
                    spin(right, up, p.prot + (p.rot - p.prot) * t);
                    const rx = right[0] * p.sx, ry = right[1] * p.sx, rz = right[2] * p.sx;
                    const ux = up[0] * p.sy, uy = up[1] * p.sy, uz = up[2] * p.sy;
                    const o = b.n * 12;
                    b.pos[o] = pos[0] + rx - ux; b.pos[o + 1] = pos[1] + ry - uy; b.pos[o + 2] = pos[2] + rz - uz;
                    b.pos[o + 3] = pos[0] + rx + ux; b.pos[o + 4] = pos[1] + ry + uy; b.pos[o + 5] = pos[2] + rz + uz;
                    b.pos[o + 6] = pos[0] - rx + ux; b.pos[o + 7] = pos[1] - ry + uy; b.pos[o + 8] = pos[2] - rz + uz;
                    b.pos[o + 9] = pos[0] - rx - ux; b.pos[o + 10] = pos[1] - ry - uy; b.pos[o + 11] = pos[2] - rz - uz;
                    const ua = rect[0] + rect[2] * p.u0, ub = rect[0] + rect[2] * p.u1, va = rect[1] + rect[3] * p.v0, vb = rect[1] + rect[3] * p.v1;
                    const q = b.n * 8;
                    b.uv[q] = ub; b.uv[q + 1] = vb; b.uv[q + 2] = ub; b.uv[q + 3] = va; b.uv[q + 4] = ua; b.uv[q + 5] = va; b.uv[q + 6] = ua; b.uv[q + 7] = vb;
                    const c = b.n * 16;
                    const cr = clamp(p.r), cg = clamp(p.g), cb = clamp(p.b), ca = opaque ? 1 : clamp(p.a);
                    for (let k = 0; k < 4; k++) { b.tint[c + k * 4] = cr; b.tint[c + k * 4 + 1] = cg; b.tint[c + k * 4 + 2] = cb; b.tint[c + k * 4 + 3] = ca; }
                    b.n++;
                }
            }
            for (const b of batches.values()) {
                b.geo.setDrawRange(0, b.n * 6);
                for (const k of ["position", "uv", "tint"]) (b.geo.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
            }
            const rootEm = w.root;
            box.visible = s.view.box;
            if (rootEm) {
                box.position.set(rootEm.px + (rootEm.x - rootEm.px) * t, rootEm.py + (rootEm.y - rootEm.py) * t, rootEm.pz + (rootEm.z - rootEm.pz) * t);
                box.rotation.y = emitterYaw(rootEm, t) * Math.PI / 180;
            }
            renderer.render(scene, camera);
            el.dataset.live = String(total);
            el.dataset.emitters = String(w.emitters.length);
            if (now - statAt > 200) {
                statAt = now;
                s.onStats?.({ particles: total, emitters: w.emitters.length, log: w.log.slice(-6) });
            }
        };
        raf = requestAnimationFrame(frame);
        return () => {
            cancelAnimationFrame(raf);
            ro.disconnect();
            controls.dispose();
            for (const b of batches.values()) { b.geo.dispose(); (b.mesh.material as THREE.Material).dispose(); }
            state.current.atlas?.tex.dispose();
            state.current.atlas = null;
            state.current.spritesDirty = true;
            state.current.reset = true;
            renderer.dispose();
            renderer.domElement.remove();
        };
    }, []);

    return <div ref={host} data-fx-view style={{ position: "absolute", inset: 0 }} />;
}

function clamp(v: number) {
    return Number.isNaN(v) ? 0 : v < 0 ? 0 : v > 1 ? 1 : v;
}
