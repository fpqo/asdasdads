import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { flyControls, type ShiftMode } from "./fly";
import type { DocumentProps } from "vmrm-sdk";
import { activeLayer, DEFAULT_COLOR, K, MODEL_PREFIX, nextSeq, remember } from "./texture";
import { history } from "./runtime";
import { EMISSION, FILL, GRADIENT, outlineCells, PEN, PICKER, SELECT_TOOLS, SHAPE_TOOLS, SMUDGE, toolName, useBrushes } from "./brushes";
import { commitPixels, fillStroke, finishStroke, line, onLiveStroke, pickColor, startStroke, strokeCells, type Stroke } from "./paint";
import { selectionStore } from "./selection";
import { EDGE_FLEX, EditorKeys, ToolRadial, ToolStrip, toolHeld, useToolbarEdge, useBrushWheel, useToolKeys, type RadialMode } from "./editorUi";
import { KeyActions } from "./actions";
import { useRecentColor } from "./CanvasDoc";
import { MissingParent, onParentModels, parentModelVersion, parseModel, type Geometry, type ModelEntry } from "./models";
import { loadParents, missingParentOf } from "./modelParents";
import { groupOf, UvView } from "./UvView";
import { emitView, hiddenParts, modelSelection, onView, partFaces, revealPart, useModelSelection, type ViewCommand } from "./modelState";
import { buildBvh, raycastBvh, type Bvh, type RayHit } from "./bvh";
import { polyCells } from "./selection";
import { compositeLayers, compositeRegion, hexToValue, normalize, normalizeHex, sameLook, type Region, type Texture } from "./layers";
import { Icon, IconButton, type IconName } from "./icons";
import type { PackData } from "./pack";
import { addTangents, applySky, materialSet, pbrMaterial, skyAt } from "./pbr";
import { L } from "./i18n";
import { ReferenceWindows, RefButton } from "./refImages";

const VERT = `
attribute float clear;
varying vec2 vUv;
varying vec3 vN;
varying float vClear;
void main() {
    vUv = uv;
    vClear = clear;
    vN = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = `
uniform sampler2D map;
uniform sampler2D hl;
uniform vec2 size;
uniform float missing;
uniform float checker;
uniform vec3 bgColor;
uniform float grid;
varying vec2 vUv;
varying vec3 vN;
varying float vClear;
void main() {
    vec4 t = texture2D(map, vUv);
    vec2 p = vUv * size;
    float ck = mod(floor(p.x) + floor(p.y), 2.0);
    vec3 base = checker > 1.5 ? bgColor : mix(vec3(0.42), vec3(0.52), ck);
    bool solid = (checker > 0.5 && vClear < 0.5) || missing > 0.5;
    if (missing > 0.5) base = vec3(0.6, 0.25, 0.25);
    float l = 0.72 + 0.28 * abs(dot(normalize(vN), normalize(vec3(0.4, 1.0, 0.7))));
    vec3 c = (solid ? mix(base, t.rgb, t.a) : t.rgb) * l;
    float h = texture2D(hl, vUv).a;
    c = mix(c, vec3(1.0), h * 0.55);
    vec2 d = abs(fract(p + 0.5) - 0.5) / max(fwidth(p), vec2(1e-5));
    float line = grid * (1.0 - clamp(min(d.x, d.y), 0.0, 1.0)) * 0.55;
    c = mix(c, vec3(0.08), line);
    if (!solid && max(t.a, max(h, line)) < 0.004) discard;
    gl_FragColor = vec4(c, 1.0);
}`;

const FRAG_BLEND = `
uniform sampler2D map;
uniform sampler2D hl;
uniform vec2 size;
uniform float missing;
uniform float checker;
uniform float grid;
varying vec2 vUv;
varying vec3 vN;
void main() {
    vec4 t = texture2D(map, vUv);
    if (missing > 0.5) t = vec4(0.6, 0.25, 0.25, 1.0);
    float l = 0.72 + 0.28 * abs(dot(normalize(vN), normalize(vec3(0.4, 1.0, 0.7))));
    float h = texture2D(hl, vUv).a * 0.55;
    vec3 c = mix(t.rgb * l, vec3(1.0), h);
    vec2 p = vUv * size;
    vec2 d = abs(fract(p + 0.5) - 0.5) / max(fwidth(p), vec2(1e-5));
    float line = grid * (1.0 - clamp(min(d.x, d.y), 0.0, 1.0)) * 0.55;
    c = mix(c, vec3(0.08), line);
    float a = max(max(t.a, h), line);
    if (a < 0.004) discard;
    gl_FragColor = vec4(c, a);
}`;

export type BgMode = "checker" | "clear" | "color";
const BG_MODES: BgMode[] = ["checker", "clear", "color"];
const BG_INFO: Record<BgMode, { icon: IconName, title: string }> = {
    checker: { icon: "chessBoard", title: "Background: Checker" },
    clear: { icon: "ghost", title: "Background: Transparent" },
    color: { icon: "droplet", title: "Background: Color" }
};

const D2 = Math.PI / 180;
const BLEND_REACH = .5;

const SEAM_VERT = `
void main() {
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position.z -= .0004 * gl_Position.w;
}`;

const SEAM_FRAG = `
uniform vec3 color;
void main() {
    gl_FragColor = vec4(color, 1.0);
}`;

function seamSegments(geo: Geometry, hidden: Uint8Array, skip: Set<number>) {
    const q = (v: number) => Math.round(v * 2048);
    const point = (t: number, j: number) => q(geo.pos[t * 9 + j * 3]) + "," + q(geo.pos[t * 9 + j * 3 + 1]) + "," + q(geo.pos[t * 9 + j * 3 + 2]);
    const byFace = new Map<number, Map<string, { t: number, a: number, b: number, n: number }>>();
    geo.triFace.forEach((f, t) => {
        if (hidden[geo.faces[f].part] || skip.has(geo.triSlot[t])) return;
        let edges = byFace.get(f);
        if (!edges) byFace.set(f, edges = new Map());
        for (let j = 0; j < 3; j++) {
            const a = j, b = (j + 1) % 3;
            const pa = point(t, a), pb = point(t, b);
            const key = pa < pb ? pa + "|" + pb : pb + "|" + pa;
            const e = edges.get(key);
            if (e) e.n++;
            else edges.set(key, { t, a, b, n: 1 });
        }
    });
    const uvAt = (t: number, j: number) => [geo.uv[t * 6 + j * 2], geo.uv[t * 6 + j * 2 + 1]];
    const shared = new Map<string, { f: number, slot: number, uv: Map<string, number[]>, pos: number[] }[]>();
    byFace.forEach((edges, f) => edges.forEach((e, key) => {
        if (e.n !== 1) return;
        const uv = new Map([[point(e.t, e.a), uvAt(e.t, e.a)], [point(e.t, e.b), uvAt(e.t, e.b)]]);
        const pos = [...geo.pos.slice(e.t * 9 + e.a * 3, e.t * 9 + e.a * 3 + 3), ...geo.pos.slice(e.t * 9 + e.b * 3, e.t * 9 + e.b * 3 + 3)];
        const list = shared.get(key);
        const item = { f, slot: geo.triSlot[e.t], uv, pos };
        if (list) list.push(item);
        else shared.set(key, [item]);
    }));
    const out: number[] = [];
    const same = (a: number[], b: number[] | undefined) => !!b && Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4;
    shared.forEach(list => {
        const smooth = list.length === 2 && list[0].slot === list[1].slot && [...list[0].uv].every(([k, v]) => same(v, list[1].uv.get(k)));
        if (!smooth) out.push(...list[0].pos);
    });
    return new Float32Array(out);
}

type MapGl = { tex: THREE.DataTexture, w: number, h: number, layers: unknown, id: string | null };
type SlotGl = {
    tex: THREE.DataTexture, hl: THREE.DataTexture, mat: THREE.ShaderMaterial, pbr: THREE.ShaderMaterial, maps: Record<"spec" | "normal", MapGl>, w: number, h: number, layers: unknown, under: unknown,
    sel: Uint8Array | null, selCells: number[], selKey: unknown, hoverCells: number[]
};
type Gl = {
    renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, controls: OrbitControls,
    mesh: THREE.Mesh | null, slots: SlotGl[], triSlot: number[], triFace: number[], render: () => void, fitted: boolean,
    bvh: Bvh | null, uv: Float32Array | null, slotKey: string,
    preview: { base: Float32Array, faces: number[], tris: number[] } | null,
    aim: (point: THREE.Vector3) => void
};

type PickMode = "part" | "center" | null;

const parsedModels: { format: ModelEntry["format"], source: string, geo: Geometry }[] = [];

function parseCached(format: ModelEntry["format"], source: string) {
    const hit = parsedModels.find(p => p.format === format && p.source === source);
    if (hit) return hit.geo;
    const geo = parseModel(format, source);
    parsedModels.unshift({ format, source, geo });
    parsedModels.length = Math.min(parsedModels.length, 4);
    return geo;
}

function disposeSlot(s: SlotGl) {
    s.tex.dispose();
    s.hl.dispose();
    s.mat.dispose();
    s.pbr.dispose();
    s.maps.spec.tex.dispose();
    s.maps.normal.tex.dispose();
}
type Hit = { slot: number, face: number, x: number, y: number };
type Painting = { strokes: Map<string, Stroke>, last: Hit | null, screen: [number, number] };

function dataTexture(w: number, h: number) {
    const t = new THREE.DataTexture(new Uint8Array(w * h * 4), w, h, THREE.RGBAFormat);
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.flipY = false;
    t.colorSpace = THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
}

function orbitPivot() {
    const group = new THREE.Group();
    const lines = (depthTest: boolean, opacity: number) => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute([-.5, 0, 0, .5, 0, 0, 0, -.5, 0, 0, .5, 0, 0, 0, -.5, 0, 0, .5], 3));
        geo.setAttribute("color", new THREE.Float32BufferAttribute([1, .25, .25, 1, .25, .25, .3, 1, .3, .3, 1, .3, .3, .55, 1, .3, .55, 1], 3));
        const seg = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, depthTest, depthWrite: false, transparent: true, opacity }));
        seg.renderOrder = depthTest ? 11 : 10;
        return seg;
    };
    const dotGeo = new THREE.BufferGeometry();
    dotGeo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0], 3));
    const dot = new THREE.Points(dotGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 5, sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true }));
    dot.renderOrder = 12;
    group.add(lines(false, .3), lines(true, 1), dot);
    return group;
}

function ShiftSwitch({ mode, setMode }: { mode: ShiftMode, setMode: (m: ShiftMode) => void }) {
    const move = mode === "move";
    const tone = (on: boolean) => on ? "var(--stressText)" : "var(--darkText)";
    return (
        <div data-shift-mode={mode} title={move ? L("Shift: Move Down") : L("Shift: Brush Size")} onClick={() => setMode(move ? "brush" : "move")}
            style={{ position: "absolute", right: 8, bottom: 4, display: "flex", alignItems: "center", gap: 5, padding: "2px 6px", cursor: "pointer", userSelect: "none", backgroundColor: "var(--subBackground)", border: "1px solid var(--subBorder)" }}>
            <span style={{ fontSize: 11, fontWeight: 100 }}>{L("Shift")}</span>
            <Icon name="resize" size={10} color={tone(!move)} />
            <div style={{ position: "relative", width: 22, height: 10, border: "1px solid var(--primaryBorder)", boxSizing: "border-box" }}>
                <div style={{ position: "absolute", top: 1, left: move ? 12 : 1, width: 7, height: 6, backgroundColor: "var(--stressText)", transition: "left .12s" }} />
            </div>
            <Icon name="down" size={10} color={tone(move)} />
        </div>
    );
}

function viewDir(entry: ModelEntry) {
    const v = entry.ext?.view;
    const ok = Array.isArray(v) && v.length === 3 && v.every(n => typeof n === "number" && Number.isFinite(n)) && v.some(n => n !== 0);
    return ok ? new THREE.Vector3(v[0], v[1], v[2]) : new THREE.Vector3(.8, .55, 1);
}

function restoreCamera(g: Gl, key: string) {
    let v: { p?: unknown, t?: unknown, n?: unknown, f?: unknown } | null = null;
    try {
        v = JSON.parse(localStorage.getItem(key) ?? "null");
    } catch { }
    const vec = (a: unknown) => Array.isArray(a) && a.length === 3 && a.every(x => typeof x === "number" && Number.isFinite(x)) ? new THREE.Vector3(a[0], a[1], a[2]) : null;
    const p = vec(v?.p), t = vec(v?.t);
    if (!v || !p || !t || p.distanceTo(t) <= 0) return false;
    const n = Number(v.n), f = Number(v.f);
    g.controls.target.copy(t);
    g.camera.position.copy(p);
    g.camera.near = n > 0 ? n : Math.max(.001, p.distanceTo(t) / 200);
    g.camera.far = f > g.camera.near ? f : p.distanceTo(t) * 20;
    g.camera.updateProjectionMatrix();
    g.controls.update();
    return true;
}

const VIEW_KEYS = [K.modelShader, K.modelNight, K.modelBg, K.modelBgColor, K.modelGrid, K.modelSeams, K.modelPivot, K.uvView];

export function useSavedView(shared: DocumentProps<PackData>["shared"], projectId: string) {
    const store = "vmrm.modelView." + projectId;
    const values = VIEW_KEYS.map(k => shared.use<unknown>(k, undefined)[0]);
    useEffect(() => {
        try {
            const saved = JSON.parse(localStorage.getItem(store) ?? "{}") as Record<string, unknown>;
            for (const k of VIEW_KEYS) if (shared.get(k) === undefined && saved[k] !== undefined) shared.set(k, saved[k]);
        } catch { }
    }, [store]);
    useEffect(() => {
        const out: Record<string, unknown> = {};
        for (const k of VIEW_KEYS) {
            const v = shared.get(k);
            if (v !== undefined) out[k] = v;
        }
        if (!Object.keys(out).length) return;
        try {
            localStorage.setItem(store, JSON.stringify(out));
        } catch { }
    }, [store, ...values]);
}

function frame(g: Gl, pos: number[], tris: number[] | null, dir: THREE.Vector3) {
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    const list = tris ?? Array.from({ length: pos.length / 9 }, (_, i) => i);
    for (const t of list) for (let k = 0; k < 3; k++) box.expandByPoint(v.set(pos[t * 9 + k * 3], pos[t * 9 + k * 3 + 1], pos[t * 9 + k * 3 + 2]));
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const radius = Math.max(sphere.radius, .01);
    const dist = radius / Math.sin(g.camera.fov * D2 / 2) * 1.15;
    g.controls.target.copy(sphere.center);
    g.camera.position.copy(sphere.center).add(dir.clone().normalize().multiplyScalar(dist));
    g.camera.near = Math.max(.001, dist / 200);
    g.camera.far = dist * 20;
    g.camera.updateProjectionMatrix();
    g.controls.update();
    g.render();
}

type Span = [number, number, number];
const MAX_SPANS = 512;

function uploadSpans(g: Gl, t: THREE.DataTexture, spans: Span[]) {
    if (!spans.length) return;
    const done = (g.renderer.properties.get(t.source) as { __version?: number }).__version === t.source.version;
    if (done || t.updateRanges.length) {
        if (t.updateRanges.length + spans.length > MAX_SPANS) t.clearUpdateRanges();
        else for (const [y, a, b] of spans) t.addUpdateRange((y * t.image.width + a) * 4, (b - a + 1) * 4);
    }
    t.needsUpdate = true;
}

function uploadCells(g: Gl, t: THREE.DataTexture, cells: number[]) {
    if (!cells.length) return;
    const w = t.image.width;
    if (cells.length > MAX_SPANS * 64) {
        t.clearUpdateRanges();
        t.needsUpdate = true;
        return;
    }
    const rows = new Map<number, [number, number]>();
    for (const i of cells) {
        const y = Math.floor(i / w), x = i - y * w;
        const r = rows.get(y);
        if (!r) rows.set(y, [x, x]);
        else {
            if (x < r[0]) r[0] = x;
            if (x > r[1]) r[1] = x;
        }
    }
    uploadSpans(g, t, [...rows].map(([y, [a, b]]) => [y, a, b]));
}

function fillRegion(g: Gl, t: THREE.DataTexture, st: Stroke, r: Region) {
    const buf = compositeRegion(st.layers, st.w, r);
    const out = t.image.data as Uint8Array;
    const spans: Span[] = [];
    for (let j = 0; j < r.h; j++) {
        const o = ((r.y + j) * st.w + r.x) * 4, b = j * r.w * 4;
        for (let k = 0; k < r.w * 4; k++) out[o + k] = Math.round(buf[b + k] * 255);
        spans.push([r.y + j, r.x, r.x + r.w - 1]);
    }
    uploadSpans(g, t, spans);
}

function fillTexture(t: THREE.DataTexture, tex: Texture) {
    const buf = compositeLayers(tex.layers, tex.w, tex.h);
    const out = t.image.data as Uint8Array;
    for (let i = 0; i < out.length; i++) out[i] = Math.round(buf[i] * 255);
    t.needsUpdate = true;
}

export function ModelDoc(props: DocumentProps<PackData>) {
    const { data, setData, docId, shared, project } = props;
    const entry = (data.models ?? []).find(m => "model:" + m.id === docId)!;
    const parentVer = useSyncExternalStore(onParentModels, parentModelVersion);
    const [loadingParents, setLoadingParents] = useState(() => entry.format === "java" && !!missingParentOf(entry.source));
    useEffect(() => {
        if (entry.format !== "java" || !missingParentOf(entry.source)) return;
        let alive = true;
        setLoadingParents(true);
        loadParents(entry.source).finally(() => { if (alive) setLoadingParents(false); });
        return () => { alive = false; };
    }, [entry.format, entry.source]);
    const parsed = useMemo<{ geo?: Geometry, error?: string, missing?: boolean }>(() => {
        try {
            return { geo: parseCached(entry.format, entry.source) };
        } catch (e) {
            return { error: e instanceof Error ? e.message : String(e), missing: e instanceof MissingParent };
        }
    }, [entry.format, entry.source, parentVer]);
    const geo = parsed.geo;
    const textures = useMemo(() => (geo?.slots ?? []).map(s => {
        const id = entry.bind[s.key];
        const raw = id ? data.textures.find(t => t.id === id) : undefined;
        return raw ? normalize(raw) : null;
    }), [geo, entry.bind, data.textures]);
    const pbrSets = useMemo(() => textures.map(t => t ? materialSet(data, t.path) : null), [textures, data.textures]);
    const [shader] = shared.use<boolean>(K.modelShader, false);
    const [night] = shared.use<boolean>(K.modelNight, false);
    const [bgMode] = shared.use<BgMode>(K.modelBg, "checker");
    const [bgColor] = shared.use<string>(K.modelBgColor, "#808080");
    const [pixelGrid] = shared.use<boolean>(K.modelGrid, false);
    const [seams] = shared.use<boolean>(K.modelSeams, false);
    const [pivotOn] = shared.use<boolean>(K.modelPivot, true);
    const pivotShown = useRef(pivotOn);
    pivotShown.current = pivotOn;
    useEffect(() => gl.current?.render(), [pivotOn]);
    const seamLines = useRef<THREE.LineSegments | null>(null);
    const look = useRef({ shader, night, bgMode, bgColor, pixelGrid });
    look.current = { shader, night, bgMode, bgColor, pixelGrid };

    function applyLook(g: Gl) {
        const sky = skyAt(look.current.night ? .75 : .3, 35);
        g.slots.forEach(s => {
            applySky(s.pbr, sky);
            s.mat.uniforms.checker.value = look.current.bgMode === "clear" ? 0 : look.current.bgMode === "color" ? 2 : 1;
            s.mat.uniforms.bgColor.value.set(look.current.bgColor);
            s.mat.uniforms.grid.value = look.current.pixelGrid ? 1 : 0;
        });
        if (g.mesh) g.mesh.material = g.slots.map(s => look.current.shader ? s.pbr : s.mat);
        g.renderer.setClearColor(look.current.shader ? sky.clear : 0x000000, look.current.shader ? 1 : 0);
    }

    const host = useRef<HTMLDivElement>(null);
    const gl = useRef<Gl | null>(null);
    const camKey = useRef("");
    camKey.current = "vmrm.camera." + project.id + "." + entry.id;
    useSavedView(shared, project.id);
    const texRef = useRef(textures);
    texRef.current = textures;
    useEffect(() => onLiveStroke((st, r) => {
        const g = gl.current;
        if (!g) return;
        let hit = false;
        g.slots.forEach((s, i) => {
            for (const m of [s.maps.spec, s.maps.normal]) {
                if (m.id !== st.texId || m.w !== st.w || m.h !== st.h) continue;
                fillRegion(g, m.tex, st, r);
                hit = true;
            }
            if (texRef.current[i]?.id !== st.texId || s.w !== st.w || s.h !== st.h) return;
            fillRegion(g, s.tex, st, r);
            s.layers = st.layers;
            s.under = texRef.current[i]?.layers;
            hit = true;
        });
        if (hit) g.render();
    }), []);
    const painting = useRef<Painting | null>(null);
    const rightDown = useRef<[number, number] | null>(null);
    const prevTool = useRef(PEN);
    const [shiftMode, setShiftMode] = shared.use<ShiftMode>(K.shiftMode, "move");
    const shiftRef = useRef(shiftMode);
    shiftRef.current = shiftMode;
    const fly = useRef<ReturnType<typeof flyControls> | null>(null);
    const [pick, setPick] = useState<PickMode>(null);
    const meter = useRef(16);
    meter.current = entry.format === "obj" ? 1 : 16;
    const [hover, setHover] = useState<Hit | null>(null);
    const [selected, setSelected] = useModelSelection(entry.id);
    const hiddenKey = (entry.hidden ?? []).join("\n");
    const blendKey = (entry.blend ?? []).join("\n");
    const hiddenMask = useMemo(() => geo ? hiddenParts(geo, entry.hidden) : new Uint8Array(0), [geo, hiddenKey]);
    const [uvOpen] = shared.use<boolean>(K.uvView, false);
    const [radial, setRadial] = useState<{ x: number, y: number, mode: RadialMode } | null>(null);
    const { brush, setting, tool, setTool } = useBrushes(shared);
    const [color, setColor] = shared.use<string>(K.color, DEFAULT_COLOR);
    const [maskEdit] = shared.use<boolean>(K.maskEdit, false);
    const rememberColor = useRecentColor(shared);
    const wheel = useBrushWheel(shared, shiftMode !== "move");
    useToolKeys(shared, "model", [...SELECT_TOOLS, ...SHAPE_TOOLS, GRADIENT]);

    useEffect(() => {
        if (SELECT_TOOLS.includes(tool) || SHAPE_TOOLS.includes(tool) || tool === EMISSION || tool === GRADIENT) setTool(PEN);
        else if (tool !== PICKER) prevTool.current = tool;
        setPick(null);
    }, [tool]);

    useEffect(() => {
        const el = host.current!;
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
        renderer.setPixelRatio(window.devicePixelRatio);
        renderer.setClearColor(0x000000, 0);
        renderer.domElement.style.display = "block";
        renderer.domElement.dataset.modelCanvas = "";
        el.appendChild(renderer.domElement);
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(40, 1, .05, 2000);
        const controls = new OrbitControls(camera, renderer.domElement);
        controls.mouseButtons = { LEFT: null as unknown as THREE.MOUSE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
        controls.enableDamping = false;
        let frame = 0;
        let saveTimer = 0;
        const saveCamera = () => {
            saveTimer = 0;
            if (!gl.current?.fitted) return;
            try {
                localStorage.setItem(camKey.current, JSON.stringify({ p: camera.position.toArray(), t: controls.target.toArray(), n: camera.near, f: camera.far }));
            } catch { }
        };
        const pivot = orbitPivot();
        scene.add(pivot);
        const glide = { delta: new THREE.Vector3(), start: -1, done: 0 };
        const aim = (point: THREE.Vector3) => {
            glide.delta.copy(point).sub(controls.target);
            glide.start = performance.now();
            glide.done = 0;
            render();
        };
        const draw = (now: number) => {
            frame = 0;
            if (flyer.advance(now)) render();
            if (glide.start >= 0) {
                const k = Math.min(1, Math.max(0, (now - glide.start) / 160));
                const eased = 1 - (1 - k) ** 3;
                controls.target.addScaledVector(glide.delta, eased - glide.done);
                glide.done = eased;
                controls.update();
                if (k < 1) render();
                else glide.start = -1;
            }
            pivot.visible = pivotShown.current;
            pivot.position.copy(controls.target);
            pivot.scale.setScalar(meter.current);
            renderer.render(scene, camera);
            clearTimeout(saveTimer);
            saveTimer = window.setTimeout(saveCamera, 400);
        };
        const render = () => {
            if (!frame) frame = requestAnimationFrame(draw);
        };
        controls.addEventListener("change", render);
        const flyer = flyControls(el, camera, controls, render, () => shiftRef.current);
        fly.current = flyer;
        const resize = () => {
            const w = el.clientWidth, h = el.clientHeight;
            if (!w || !h) return;
            renderer.setSize(w, h);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            render();
        };
        const ro = new ResizeObserver(resize);
        ro.observe(el);
        gl.current = { renderer, scene, camera, controls, mesh: null, slots: [], triSlot: [], triFace: [], render, fitted: false, bvh: null, uv: null, slotKey: "", preview: null, aim };
        resize();
        return () => {
            if (saveTimer) {
                clearTimeout(saveTimer);
                saveCamera();
            }
            ro.disconnect();
            cancelAnimationFrame(frame);
            flyer.dispose();
            fly.current = null;
            pivot.traverse(o => {
                if (o instanceof THREE.LineSegments || o instanceof THREE.Points) {
                    o.geometry.dispose();
                    (o.material as THREE.Material).dispose();
                }
            });
            controls.dispose();
            gl.current?.mesh?.geometry.dispose();
            gl.current?.slots.forEach(disposeSlot);
            renderer.dispose();
            renderer.domElement.remove();
            gl.current = null;
        };
    }, []);

    useEffect(() => {
        const g = gl.current;
        if (!g) return;
        if (g.mesh) {
            g.scene.remove(g.mesh);
            g.mesh.geometry.dispose();
            g.mesh = null;
        }
        g.bvh = null;
        g.uv = null;
        g.preview = null;
        const slotKey = geo ? [blendKey, ...geo.slots.map(s => s.key)].join("\u0000") : "";
        if (!geo || slotKey !== g.slotKey) {
            g.slots.forEach(disposeSlot);
            g.slots = [];
        }
        g.slotKey = slotKey;
        if (!geo) return g.render();
        const order = geo.triSlot.map((_, i) => i).filter(t => !hiddenMask[geo.faces[geo.triFace[t]].part]).sort((a, b) => geo.triSlot[a] - geo.triSlot[b]);
        const pos = new Float32Array(order.length * 9), uv = new Float32Array(order.length * 6), clear = new Float32Array(order.length * 3);
        order.forEach((t, k) => {
            for (let j = 0; j < 9; j++) pos[k * 9 + j] = geo.pos[t * 9 + j];
            for (let j = 0; j < 6; j++) uv[k * 6 + j] = geo.uv[t * 6 + j];
            if (geo.faces[geo.triFace[t]].clear) clear.fill(1, k * 3, k * 3 + 3);
        });
        const bg = new THREE.BufferGeometry();
        bg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        bg.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
        bg.setAttribute("clear", new THREE.BufferAttribute(clear, 1));
        bg.computeVertexNormals();
        addTangents(bg);
        g.triSlot = order.map(t => geo.triSlot[t]);
        g.triFace = order.map(t => geo.triFace[t]);
        g.bvh = buildBvh(pos);
        g.uv = uv;
        let start = 0;
        for (let s = 0; s < geo.slots.length; s++) {
            const count = g.triSlot.filter(x => x === s).length;
            if (count) bg.addGroup(start * 3, count * 3, s);
            start += count;
        }
        const blended = new Set(blendKey ? blendKey.split("\n") : []);
        g.slots.forEach(s => { s.selKey = undefined; });
        if (!g.slots.length) g.slots = geo.slots.map(slot => {
            const tex = dataTexture(1, 1), hl = dataTexture(1, 1);
            const over = blended.has(slot.key);
            const mat = new THREE.ShaderMaterial({
                vertexShader: VERT, fragmentShader: over ? FRAG_BLEND : FRAG, side: THREE.DoubleSide,
                transparent: over, depthWrite: !over,
                uniforms: { map: { value: tex }, hl: { value: hl }, size: { value: new THREE.Vector2(1, 1) }, missing: { value: 1 }, checker: { value: 1 }, bgColor: { value: new THREE.Color(0x808080) }, grid: { value: 0 } }
            });
            const pbr = pbrMaterial(false);
            pbr.uniforms.albedoMap.value = tex;
            pbr.uniforms.hlMap.value = hl;
            pbr.uniforms.hasHl.value = 1;
            pbr.uniforms.missing.value = 1;
            const map = (): MapGl => ({ tex: dataTexture(1, 1), w: 1, h: 1, layers: null, id: null });
            return { tex, hl, mat, pbr, maps: { spec: map(), normal: map() }, w: 1, h: 1, layers: null, under: null, sel: null, selCells: [], selKey: undefined, hoverCells: [] };
        });
        g.mesh = new THREE.Mesh(bg, g.slots.map(s => s.mat));
        g.scene.add(g.mesh);
        applyLook(g);
        if (!g.fitted && order.length) {
            if (!restoreCamera(g, camKey.current)) frame(g, geo.pos, null, viewDir(entry));
            g.fitted = true;
        }
        g.render();
    }, [geo, hiddenMask, blendKey]);

    useEffect(() => {
        const g = gl.current;
        if (!g) return;
        const old = seamLines.current;
        if (old) {
            g.scene.remove(old);
            old.geometry.dispose();
            (old.material as THREE.Material).dispose();
            seamLines.current = null;
        }
        if (seams && geo) {
            const blended = new Set(blendKey ? blendKey.split("\n") : []);
            const own = geo.slots.findIndex(s => s.key === entry.slot);
            const few = own >= 0 && geo.faces.filter(f => f.slot === own).length <= 256;
            const skip = new Set(geo.slots.map((s, i) => blended.has(s.key) && !(i === own && few) ? i : -1).filter(i => i >= 0));
            const pos = seamSegments(geo, hiddenMask, skip);
            if (pos.length) {
                const lg = new THREE.BufferGeometry();
                lg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
                const accent = getComputedStyle(host.current!).getPropertyValue("--accent").trim() || "#ffb000";
                const mat = new THREE.ShaderMaterial({ vertexShader: SEAM_VERT, fragmentShader: SEAM_FRAG, uniforms: { color: { value: new THREE.Color().setStyle(accent, THREE.LinearSRGBColorSpace) } }, depthTest: true, depthWrite: false });
                const lines = new THREE.LineSegments(lg, mat);
                lines.renderOrder = 2;
                g.scene.add(lines);
                seamLines.current = lines;
            }
        }
        g.render();
    }, [geo, hiddenMask, blendKey, seams, entry.slot]);

    useEffect(() => onView(cmd => {
        const g = gl.current;
        if (!g || !geo) return;
        const tris = geo.triFace.map((_, t) => t).filter(t => !hiddenMask[geo.faces[geo.triFace[t]].part]);
        const sel = new Set(modelSelection.get(entry.id));
        const picked = sel.size ? tris.filter(t => sel.has(geo.triFace[t])) : [];
        const use = picked.length ? picked : tris;
        if (!use.length) return;
        const dirs: Record<string, THREE.Vector3> = {
            front: new THREE.Vector3(0, 0, -1), back: new THREE.Vector3(0, 0, 1), right: new THREE.Vector3(1, 0, 0), left: new THREE.Vector3(-1, 0, 0),
            top: new THREE.Vector3(0, 1, .0001), bottom: new THREE.Vector3(0, -1, .0001), reset: viewDir(entry)
        };
        const dir = cmd === "center" ? g.camera.position.clone().sub(g.controls.target) : dirs[cmd];
        frame(g, geo.pos, use, dir);
    }), [geo, hiddenMask, entry.id, entry.ext]);

    useEffect(() => {
        const g = gl.current;
        if (!g || !geo) return;
        let changed = false;
        textures.forEach((tex, i) => {
            const s = g.slots[i];
            if (!s) return;
            const set = pbrSets[i];
            for (const key of ["spec", "normal"] as const) {
                const t = set?.[key] ?? null;
                const m = s.maps[key];
                if (t && (m.w !== t.w || m.h !== t.h)) {
                    m.tex.dispose();
                    m.tex = dataTexture(t.w, t.h);
                    m.w = t.w;
                    m.h = t.h;
                    m.layers = null;
                }
                m.id = t?.id ?? null;
                if (t && m.layers !== t.layers) {
                    if (!(Array.isArray(m.layers) && sameLook(m.layers, t.layers))) fillTexture(m.tex, t);
                    m.layers = t.layers;
                    changed = true;
                }
                const u = key === "spec" ? s.pbr.uniforms.specMap : s.pbr.uniforms.normalMap;
                const has = key === "spec" ? s.pbr.uniforms.hasSpec : s.pbr.uniforms.hasNormal;
                if (u.value !== m.tex) { u.value = m.tex; changed = true; }
                if (has.value !== (t ? 1 : 0)) { has.value = t ? 1 : 0; changed = true; }
            }
            if (!tex) {
                if (s.layers !== null || s.mat.uniforms.missing.value !== 1) {
                    s.mat.uniforms.missing.value = 1;
                    s.pbr.uniforms.missing.value = 1;
                    s.layers = null;
                    changed = true;
                }
                return;
            }
            if (s.w !== tex.w || s.h !== tex.h) {
                s.tex.dispose();
                s.hl.dispose();
                s.tex = dataTexture(tex.w, tex.h);
                s.hl = dataTexture(tex.w, tex.h);
                s.w = tex.w;
                s.h = tex.h;
                s.layers = null;
                s.sel = null;
                s.selCells = [];
                s.selKey = undefined;
                s.hoverCells = [];
                s.mat.uniforms.map.value = s.tex;
                s.mat.uniforms.hl.value = s.hl;
                s.pbr.uniforms.albedoMap.value = s.tex;
                s.pbr.uniforms.hlMap.value = s.hl;
                s.mat.uniforms.size.value.set(tex.w, tex.h);
            }
            s.mat.uniforms.missing.value = 0;
            s.pbr.uniforms.missing.value = 0;
            if (s.layers !== tex.layers && s.under !== tex.layers) {
                if (!(Array.isArray(s.layers) && sameLook(s.layers, tex.layers))) fillTexture(s.tex, tex);
                s.layers = tex.layers;
                s.under = null;
                changed = true;
            }
        });
        if (changed) g.render();
    });

    useEffect(() => {
        const g = gl.current;
        if (!g) return;
        applyLook(g);
        g.render();
    }, [shader, night, bgMode, bgColor, pixelGrid]);

    const single = tool === FILL || tool === PICKER;
    useEffect(() => {
        const g = gl.current;
        if (!g) return;
        const key = (uvOpen || pick === "part") && geo ? selected : null;
        g.slots.forEach((s, slot) => {
            if (s.selKey === key) return;
            const d = s.hl.image.data as Uint8Array;
            const touched = s.selCells;
            for (const i of touched) {
                d[i * 4 + 3] = 0;
                if (s.sel) s.sel[i] = 0;
            }
            const cells: number[] = [];
            if (key && geo && s.w > 1) {
                for (const fi of key) {
                    const f = geo.faces[fi];
                    if (f && f.slot === slot) polyCells(s.w, s.h, f.poly.map(([u, v]) => [u * s.w, v * s.h] as [number, number]), cells);
                }
            }
            if (cells.length) {
                s.sel ??= new Uint8Array(s.w * s.h);
                for (const i of cells) {
                    s.sel[i] = 110;
                    d[i * 4 + 3] = 110;
                }
            }
            for (const i of s.hoverCells) d[i * 4 + 3] = 255;
            s.selCells = cells;
            s.selKey = key;
            uploadCells(g, s.hl, touched.concat(cells));
        });
        g.render();
    }, [geo, selected, uvOpen, pick, textures, hiddenMask, blendKey]);

    useEffect(() => {
        if (shiftMode !== "move") fly.current?.dropShift();
    }, [shiftMode]);

    useEffect(() => {
        if (pick) setHover(null);
    }, [pick]);

    useEffect(() => {
        const g = gl.current;
        if (!g) return;
        g.slots.forEach(s => {
            if (!s.hoverCells.length) return;
            const d = s.hl.image.data as Uint8Array;
            for (const i of s.hoverCells) d[i * 4 + 3] = s.sel ? s.sel[i] : 0;
            uploadCells(g, s.hl, s.hoverCells);
            s.hoverCells = [];
        });
        const s = hover && g.slots[hover.slot];
        if (hover && s && s.w > 1) {
            const d = s.hl.image.data as Uint8Array;
            const list: number[] = [];
            for (const [dx, dy] of single ? [[0, 0] as [number, number]] : outlineCells(brush, setting.size)) {
                const x = hover.x + dx, y = hover.y + dy;
                if (x < 0 || y < 0 || x >= s.w || y >= s.h) continue;
                const i = y * s.w + x;
                d[i * 4 + 3] = 255;
                list.push(i);
            }
            s.hoverCells = list;
            uploadCells(g, s.hl, list);
        }
        g.render();
    }, [hover, brush, setting.size, single, geo, textures, hiddenMask, blendKey]);

    function previewUv(faces: number[] | null, du: number, dv: number) {
        const g = gl.current;
        const attr = g?.mesh?.geometry.getAttribute("uv") as THREE.BufferAttribute | undefined;
        if (!g || !attr) return;
        const arr = attr.array as Float32Array;
        if (!faces) {
            if (!g.preview) return;
            arr.set(g.preview.base);
            g.preview = null;
        } else {
            if (g.preview?.faces !== faces) {
                const base = g.preview?.base ?? arr.slice();
                arr.set(base);
                const set = new Set(faces);
                const tris: number[] = [];
                g.triFace.forEach((f, t) => { if (set.has(f)) tris.push(t); });
                g.preview = { base, faces, tris };
            }
            const { base, tris } = g.preview;
            for (const t of tris) {
                for (let k = t * 6; k < t * 6 + 6; k += 2) {
                    arr[k] = base[k] + du;
                    arr[k + 1] = base[k + 1] + dv;
                }
            }
        }
        attr.needsUpdate = true;
        g.render();
    }

    function hitAt(clientX: number, clientY: number): Hit | null {
        const g = gl.current;
        if (!g?.mesh || !g.bvh || !g.uv) return null;
        const r = g.renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2((clientX - r.left) / r.width * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
        const caster = new THREE.Raycaster();
        caster.setFromCamera(ndc, g.camera);
        const { origin: o, direction: dir } = caster.ray;
        const hits = raycastBvh(g.bvh, o.x, o.y, o.z, dir.x, dir.y, dir.z);
        let hit: RayHit | undefined = hits[0];
        if (blendKey && geo && hit) {
            const blended = blendKey.split("\n");
            const over = blended.includes(entry.slot);
            const want = Math.max(0, geo.slots.findIndex(s => s.key === entry.slot));
            const fits = (slot: number) => over ? slot === want : !blended.includes(geo.slots[slot]?.key ?? "");
            const mine = hits.find(x => fits(g.triSlot[x.tri]));
            hit = mine && mine.distance - hit.distance < BLEND_REACH ? mine : undefined;
        }
        if (!hit) return null;
        const t = hit.tri;
        const slot = g.triSlot[t];
        const s = g.slots[slot];
        const tex = textures[slot];
        if (!s || !tex) return { slot, face: g.triFace[t], x: -1, y: -1 };
        const uv = g.uv, k = t * 6, w0 = 1 - hit.u - hit.v;
        const hu = uv[k] * w0 + uv[k + 2] * hit.u + uv[k + 4] * hit.v;
        const hv = uv[k + 1] * w0 + uv[k + 3] * hit.u + uv[k + 5] * hit.v;
        const cu = (uv[k] + uv[k + 2] + uv[k + 4]) / 3, cv = (uv[k + 1] + uv[k + 3] + uv[k + 5]) / 3;
        const u = hu + (cu - hu) * 1e-3, v = hv + (cv - hv) * 1e-3;
        const x = Math.max(0, Math.min(tex.w - 1, Math.floor(u * tex.w)));
        const y = Math.max(0, Math.min(tex.h - 1, Math.floor(v * tex.h)));
        return { slot, face: g.triFace[t], x, y };
    }

    function strokeFor(p: Painting, slot: number) {
        const tex = textures[slot];
        if (!tex) return null;
        let st = p.strokes.get(tex.id);
        if (!st) {
            const layer = activeLayer(tex);
            remember(project.id, tex);
            st = startStroke({ brush, setting, tool, color: hexToValue(color), mask: layer.kind !== "normal" || maskEdit, layerId: layer.id, sel: selectionStore.get(tex.id) }, tex, layer);
            p.strokes.set(tex.id, st);
        }
        return st;
    }

    function selectSlot(slot: number) {
        const key = geo?.slots[slot]?.key;
        if (key && entry.slot !== key) setData(d => ({ ...d, models: (d.models ?? []).map(m => m.id === entry.id ? { ...m, slot: key } : m) }));
    }

    function stamp(p: Painting, h: Hit) {
        if (h.x < 0) return;
        const st = strokeFor(p, h.slot);
        if (!st) return;
        const prev = p.last;
        if (prev && prev.x === h.x && prev.y === h.y && prev.slot === h.slot) return;
        if (prev && tool === SMUDGE && prev.slot !== h.slot) {
            const from = p.strokes.get(textures[prev.slot]?.id ?? "");
            if (from && from !== st && coplanar(prev.face, h.face)) {
                st.carry = new Map(from.carry);
                st.lastStamp = undefined;
                st.trail = undefined;
            }
        }
        const connected = prev && prev.slot === h.slot && prev.face === h.face && Math.abs(prev.x - h.x) <= 4 && Math.abs(prev.y - h.y) <= 4;
        if (connected) strokeCells(st, line(prev!.x, prev!.y, h.x, h.y), true);
        else strokeCells(st, [[h.x, h.y]], false);
        p.last = h;
    }

    function coplanar(fa: number, fb: number) {
        if (!geo) return false;
        const plane = (f: number) => {
            const t = geo.triFace.indexOf(f);
            if (t < 0) return null;
            const p = geo.pos.slice(t * 9, t * 9 + 9);
            const a = new THREE.Vector3(p[0], p[1], p[2]), b = new THREE.Vector3(p[3], p[4], p[5]), c = new THREE.Vector3(p[6], p[7], p[8]);
            const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
            return { n, d: n.dot(a) };
        };
        const A = plane(fa), B = plane(fb);
        if (!A || !B) return false;
        const dot = A.n.dot(B.n);
        return Math.abs(dot) > .999 && Math.abs(A.d - Math.sign(dot) * B.d) < 1e-3;
    }

    function rayAt(clientX: number, clientY: number) {
        const g = gl.current;
        if (!g?.bvh) return null;
        const r = g.renderer.domElement.getBoundingClientRect();
        const caster = new THREE.Raycaster();
        caster.setFromCamera(new THREE.Vector2((clientX - r.left) / r.width * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), g.camera);
        const { origin: o, direction: dir } = caster.ray;
        const hit = raycastBvh(g.bvh, o.x, o.y, o.z, dir.x, dir.y, dir.z)[0];
        return hit ? { tri: hit.tri, point: caster.ray.at(hit.distance, new THREE.Vector3()) } : null;
    }

    function partAt(clientX: number, clientY: number) {
        const g = gl.current;
        const hit = rayAt(clientX, clientY);
        return hit && g && geo ? geo.faces[g.triFace[hit.tri]]?.part ?? -1 : -1;
    }

    function pickCenter(e: React.PointerEvent<HTMLDivElement>) {
        const hit = rayAt(e.clientX, e.clientY);
        if (hit) gl.current?.aim(hit.point);
    }

    function pickPart(e: React.PointerEvent<HTMLDivElement>) {
        if (!geo) return;
        const part = partAt(e.clientX, e.clientY);
        if (part < 0) {
            if (!e.ctrlKey) setSelected([]);
            return;
        }
        const faces = partFaces(geo, part);
        if (e.ctrlKey) {
            const chosen = new Set(selected);
            const all = faces.every(f => chosen.has(f));
            const mine = new Set(faces);
            setSelected(all ? selected.filter(f => !mine.has(f)) : [...new Set([...selected, ...faces])]);
        } else setSelected([...faces]);
        revealPart(entry.id, part);
    }

    function down(e: React.PointerEvent<HTMLDivElement>) {
        if (e.button === 2) {
            rightDown.current = [e.clientX, e.clientY];
            return;
        }
        if (e.button !== 0) return;
        if (pick === "part") return pickPart(e);
        if (pick === "center") return pickCenter(e);
        if (SELECT_TOOLS.includes(tool) || SHAPE_TOOLS.includes(tool) || tool === EMISSION) return;
        const h = hitAt(e.clientX, e.clientY);
        if (uvOpen && e.ctrlKey && geo) {
            if (!h) return setSelected([]);
            const group = groupOf(geo, h.face);
            selectSlot(h.slot);
            setSelected(e.shiftKey ? [...selected.filter(i => !group.includes(i)), ...(selected.includes(h.face) ? [] : group)] : group);
            return;
        }
        if (!h || h.x < 0) return;
        const tex = textures[h.slot]!;
        selectSlot(h.slot);
        if (tool === PICKER || e.altKey) {
            const picked = pickColor(tex, h.x, h.y);
            if (picked) setColor(picked);
            if (tool === PICKER && !toolHeld()) setTool(prevTool.current);
            return;
        }
        if (tool === PEN || tool === FILL) rememberColor();
        const p: Painting = { strokes: new Map(), last: null, screen: [e.clientX, e.clientY] };
        if (tool === FILL) {
            const st = strokeFor(p, h.slot);
            const out = st && fillStroke(st, h.x, h.y);
            if (st && out) commitPixels(setData, st.texId, st.layerId, st.mask, out);
            return;
        }
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        painting.current = p;
        stamp(p, h);
    }

    function move(e: React.PointerEvent<HTMLDivElement>) {
        const p = painting.current;
        if (p && e.buttons & 1) {
            const [sx, sy] = p.screen;
            const dist = Math.hypot(e.clientX - sx, e.clientY - sy);
            const steps = Math.max(1, Math.ceil(dist / 2));
            for (let k = 1; k <= steps; k++) {
                const h = hitAt(sx + (e.clientX - sx) * k / steps, sy + (e.clientY - sy) * k / steps);
                if (h) stamp(p, h);
                else p.last = null;
            }
            p.screen = [e.clientX, e.clientY];
        }
        if (pick || e.buttons & 6) {
            if (hover) setHover(null);
            return;
        }
        const h = hitAt(e.clientX, e.clientY);
        const next = h && h.x >= 0 ? h : null;
        if (next?.x !== hover?.x || next?.y !== hover?.y || next?.slot !== hover?.slot) setHover(next);
    }

    function up(e: React.PointerEvent<HTMLDivElement>) {
        if (e.button === 2 && rightDown.current) {
            const [x, y] = rightDown.current;
            rightDown.current = null;
            if (Math.hypot(e.clientX - x, e.clientY - y) < 4) setRadial({ x: e.clientX, y: e.clientY, mode: e.ctrlKey ? "colors" : e.shiftKey ? "recent" : "tools" });
            return;
        }
        finishPainting();
    }

    function finishPainting() {
        const p = painting.current;
        painting.current = null;
        p?.strokes.forEach(st => finishStroke(setData, st));
    }

    const [toolbarEdge] = useToolbarEdge(shared);
    const slotIndex = geo ? Math.max(0, geo.slots.findIndex(s => s.key === entry.slot)) : 0;
    const slotTex = geo ? textures[slotIndex] : null;
    const layer = slotTex ? activeLayer(slotTex) : null;

    return (
        <div style={{ height: "100%", width: "100%", display: "flex" }}>
            <div data-editor-root style={{ flex: 1, minWidth: 0, height: "100%", display: "flex", flexDirection: EDGE_FLEX[toolbarEdge] }}>
            <ToolStrip shared={shared} screen="model" hide={[...SELECT_TOOLS, ...SHAPE_TOOLS, EMISSION, GRADIENT]} idle={pick !== null} onTool={() => setPick(null)}
                extra={<>
                    <IconButton name="pointer" title={L("Part Picker")} on={pick === "part"} data="tool-part-pick" onClick={() => setPick(p => p === "part" ? null : "part")} />
                    <IconButton name="center" title={L("Center Picker")} on={pick === "center"} data="tool-center-pick" onClick={() => setPick(p => p === "center" ? null : "center")} />
                </>} />
            <div ref={wheel.ref} style={{ flex: 1, minWidth: 0, minHeight: 0, height: "100%", position: "relative", overflow: "hidden" }}>
                <div ref={host} data-model-view style={{ position: "absolute", inset: 0, cursor: pick === "part" ? "default" : "crosshair", backgroundColor: "var(--window-fill, var(--subSubBackground))" }}
                    onPointerDown={down} onPointerMove={move} onPointerUp={up} onLostPointerCapture={finishPainting} onPointerLeave={() => setHover(null)} />
                {parsed.error && !(parsed.missing && loadingParents) && <div className="centerMessage" style={{ position: "absolute", inset: 0, color: "var(--danger)" }} data-model-error>{parsed.error}</div>}
                {wheel.hud}
                <ReferenceWindows data={data} setData={setData} shared={shared} doc={docId} openBeside={props.openBeside} />
                <EditorKeys shared={shared} />
                <div className="dim small" data-status style={{ position: "absolute", left: 10, bottom: 6, pointerEvents: "none" }}>
                    {pick === "part" ? L("Part Picker") : pick === "center" ? L("Center Picker") : <>{L(toolName(tool))} · {brush.name} · {setting.size}px · {setting.opacity}%{layer ? " · " + layer.name : ""}{slotTex ? ` · ${slotTex.w}×${slotTex.h}` : ""} · {normalizeHex(color)}</>}
                </div>
                <ShiftSwitch mode={shiftMode} setMode={setShiftMode} />
                {radial && <ToolRadial shared={shared} x={radial.x} y={radial.y} mode={radial.mode} hide={[...SELECT_TOOLS, ...SHAPE_TOOLS, EMISSION, GRADIENT]} onClose={() => setRadial(null)} />}
            </div>
            </div>
            {uvOpen && geo && (
                <div style={{ flex: 1, minWidth: 0, height: "100%" }}>
                    <UvView ctx={props} geo={geo} entry={entry} slot={slotIndex} tex={slotTex} selected={selected} setSelected={setSelected} hidden={hiddenMask} preview={previewUv} />
                </div>
            )}
        </div>
    );
}


export function ViewOptions({ shared }: { shared: DocumentProps<PackData>["shared"] }) {
    const [bgMode, setBgMode] = shared.use<BgMode>(K.modelBg, "checker");
    const [bgColor, setBgColor] = shared.use<string>(K.modelBgColor, "#808080");
    const [pixelGrid, setPixelGrid] = shared.use<boolean>(K.modelGrid, false);
    return (
        <>
            <div style={{ display: "flex", height: "100%", borderLeft: "1px solid var(--subBorder)", borderRight: "1px solid var(--subBorder)" }} data-bg-modes>
                {BG_MODES.filter(m => m !== "color").map(m => (
                    <div key={m} className={"barButton" + (bgMode === m ? " chosen" : "")} title={L(BG_INFO[m].title)} onClick={() => setBgMode(m)} data-action={"model-bg-" + m}>
                        <Icon name={BG_INFO[m].icon} size={12} color={bgMode === m ? "var(--stressText)" : "var(--darkText)"} />
                    </div>
                ))}
                <label className={"barButton" + (bgMode === "color" ? " chosen" : "")} title={L(BG_INFO.color.title)} data-action="model-bg-color" style={{ position: "relative" }}
                    onClick={e => { if (bgMode !== "color") { e.preventDefault(); setBgMode("color"); } }}>
                    <span style={{ width: 12, height: 12, backgroundColor: bgColor, border: "1px solid var(--subBorder)" }} />
                    <input type="color" value={bgColor} onChange={e => setBgColor(e.target.value)} style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", cursor: "pointer" }} />
                </label>
            </div>
            <div className={"barButton" + (pixelGrid ? " chosen" : "")} title={L("Pixel Grid")} onClick={() => setPixelGrid(!pixelGrid)} data-action="model-grid">
                <Icon name="grid" size={12} color={pixelGrid ? "var(--stressText)" : "var(--darkText)"} />
            </div>
        </>
    );
}

export function ModelBar({ entry, remove, armed, shared, setData }: {
    entry: ModelEntry, remove: () => void, armed: boolean, shared: DocumentProps<PackData>["shared"], setData?: DocumentProps<PackData>["setData"]
}) {
    const [uvOpen, setUvOpen] = shared.use<boolean>(K.uvView, false);
    const [shader, setShader] = shared.use<boolean>(K.modelShader, false);
    const [night, setNight] = shared.use<boolean>(K.modelNight, false);
    const [seams, setSeams] = shared.use<boolean>(K.modelSeams, false);
    const [pivotOn, setPivot] = shared.use<boolean>(K.modelPivot, true);
    const toggle = (name: IconName, title: string, on: boolean, run: () => void, data: string) => (
        <div className={"barButton" + (on ? " chosen" : "")} title={title} onClick={run} data-action={data}>
            <Icon name={name} size={12} color={on ? "var(--stressText)" : "var(--darkText)"} />
        </div>
    );
    const view = (name: IconName, title: string, cmd: ViewCommand) => (
        <div className="barButton" title={title} onClick={() => emitView(cmd)} data-action={"view-" + cmd}>
            <Icon name={name} size={12} color="var(--darkText)" />
        </div>
    );
    return (
        <div className="pageBar" style={{ paddingRight: 0, gap: 8 }}>
            <KeyActions map={{ "model.uvEditor": () => setUvOpen(!uvOpen), "model.shader": () => setShader(!shader), "model.night": { run: () => setNight(!night), enabled: () => shader }, "model.pivot": () => setPivot(!pivotOn), "model.remove": remove }} />
            <Icon name="cube" size={12} color="var(--darkText)" />
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{entry.name}</span>
            <div className="barRight" style={{ flexShrink: 0 }}>
                {view("crosshairs", L("Center View (F)"), "center")}
                {view("home", L("Reset View (Home)"), "reset")}
                {setData && <RefButton setData={setData} doc={"model:" + entry.id} />}
                {!shader && <ViewOptions shared={shared} />}
                {toggle("outline", L("Texture Borders"), seams, () => setSeams(!seams), "model-seams")}
                {toggle("pivot", L("Orbit Center"), pivotOn, () => setPivot(!pivotOn), "model-pivot")}
                {shader && toggle(night ? "moon" : "sun", night ? L("Night") : L("Day"), false, () => setNight(!night), "model-night")}
                {toggle("lightbulb", L("Shader View"), shader, () => setShader(!shader), "model-shader")}
                <div className={"barButton" + (uvOpen ? " chosen" : "")} title={L("UV Editor")} onClick={() => setUvOpen(!uvOpen)} data-action="uv-toggle">
                    <Icon name="uvMap" size={12} color={uvOpen ? "var(--stressText)" : "var(--darkText)"} />
                </div>
                <div className={"barButton" + (armed ? " armed" : "")} title={L("Remove Model")} onClick={remove} data-action="delete-model">
                    <Icon name={armed ? "check" : "trash"} size={12} color={armed ? "var(--danger)" : "var(--darkText)"} />
                </div>
            </div>
        </div>
    );
}

export function rememberModel(projectId: string, entry: ModelEntry) {
    const h = history(projectId, MODEL_PREFIX + entry.id);
    h.undo.push({ source: entry.source, seq: nextSeq() });
    if (h.undo.length > 100) h.undo.shift();
    h.redo = [];
}

export function setModelSource(setData: DocumentProps<PackData>["setData"], id: string, source: string) {
    setData(d => ({ ...d, models: (d.models ?? []).map(m => m.id === id ? { ...m, source } : m) }));
}

export function undoModel(ctx: Pick<DocumentProps<PackData>, "project" | "setData">, entry: ModelEntry, redo: boolean) {
    const h = history(ctx.project.id, MODEL_PREFIX + entry.id);
    const from = redo ? h.redo : h.undo, to = redo ? h.undo : h.redo;
    const top = from.pop() as { source: string } | undefined;
    if (!top) return;
    to.push({ source: entry.source, seq: nextSeq() });
    setModelSource(ctx.setData, entry.id, top.source);
}

export function useModelGeometry(entry: ModelEntry) {
    const parentVer = useSyncExternalStore(onParentModels, parentModelVersion);
    useEffect(() => {
        if (entry.format === "java" && missingParentOf(entry.source)) loadParents(entry.source);
    }, [entry.format, entry.source]);
    return useMemo(() => {
        try {
            return parseCached(entry.format, entry.source);
        } catch {
            return null;
        }
    }, [entry.format, entry.source, parentVer]);
}

