import type { Command, OptionValue, ProjectType, WorkspaceContext } from "vmrm-sdk";
import shirtSvg from "@fortawesome/fontawesome-free/svgs/solid/shirt.svg";
import cubeSvg from "@fortawesome/fontawesome-free/svgs/solid/cube.svg";
import { normalize, syncFrame, texturePng, type Texture } from "./layers";
import { decodePng, buildTexture } from "./textureImport";
import { addModelExtra, textureProject, type ModelExtraProps, type PackData } from "./pack";
import { blankTexture, BONE_SLOT, parseModel, SLOT_SIZES, type ModelEntry } from "./models";
import { prepareModel } from "./modelImport";
import { templatePixels } from "./UvView";
import { MODEL_PREFIX } from "./texture";
import { Icon, svgs, type IconName } from "./icons";
import { api } from "./runtime";
import { L } from "./i18n";

const themed = (svg: string) => svg.replace(/fill="currentColor"/g, `style="fill: var(--stressText)"`);

type SkinShape = { slim: boolean, legacy: boolean, pose: "stand" | "tpose", cape?: boolean };
type SkinExt = SkinShape & { part: "player" | "cape" };

const OVERLAY = ["hat", "jacket", "rightSleeve", "leftSleeve", "rightPants", "leftPants"];
const CAPE = "b:cape";
const FRONT = [-.8, .55, -1];
const CHARACTERS = ["Steve", "Alex", "Ari", "Efe", "Kai", "Makena", "Noor", "Sunny", "Zuri"];

function emptyData(kind: string, textures: Texture[], models: ModelEntry[]): PackData {
    return { kind, version: "1.20.1", format: 15, description: "", namespace: kind, icon: null, textures, models };
}

function fail(e: unknown) {
    api().notify(e instanceof Error ? e.message : String(e), "error");
}

const run = (f: (ctx: WorkspaceContext<PackData>) => Promise<void>) => (ctx: WorkspaceContext<PackData>) => { f(ctx).catch(fail); };

function compact(j: unknown) {
    return JSON.stringify(j, null, 2).replace(/\[\s*([-\d.,\s]+?)\s*\]/g, (_, nums: string) => "[" + nums.split(/[\s,]+/).filter(Boolean).join(", ") + "]") + "\n";
}

function playerGeo(o: SkinShape, overlay = true) {
    const arm = o.slim ? 3 : 4;
    const bones: Record<string, unknown>[] = [];
    const cube = (origin: number[], size: number[], uv: number[], inflate = 0, mirror = false) => ({ origin, size, uv, ...(inflate ? { inflate } : {}), ...(mirror ? { mirror: true } : {}) });
    const bone = (name: string, pivot: number[], cubes: unknown[], extra: Record<string, unknown> = {}) => bones.push({ name, pivot, ...extra, cubes });
    const turn = (z: number) => o.pose === "tpose" ? { rotation: [0, 0, z] } : {};
    const shoulder = o.slim ? 21.5 : 22;
    bone("head", [0, 24, 0], [cube([-4, 24, -4], [8, 8, 8], [0, 0])]);
    if (overlay) bone("hat", [0, 24, 0], [cube([-4, 24, -4], [8, 8, 8], [32, 0], .5)], { parent: "head" });
    bone("body", [0, 24, 0], [cube([-4, 12, -2], [8, 12, 4], [16, 16])]);
    if (overlay && !o.legacy) bone("jacket", [0, 24, 0], [cube([-4, 12, -2], [8, 12, 4], [16, 32], .25)], { parent: "body" });
    bone("rightArm", [-5, shoulder, 0], [cube([-4 - arm, 12, -2], [arm, 12, 4], [40, 16])], turn(90));
    if (overlay && !o.legacy) bone("rightSleeve", [-5, shoulder, 0], [cube([-4 - arm, 12, -2], [arm, 12, 4], [40, 32], .25)], { parent: "rightArm" });
    bone("leftArm", [5, shoulder, 0], [o.legacy ? cube([4, 12, -2], [arm, 12, 4], [40, 16], 0, true) : cube([4, 12, -2], [arm, 12, 4], [32, 48])], turn(-90));
    if (overlay && !o.legacy) bone("leftSleeve", [5, shoulder, 0], [cube([4, 12, -2], [arm, 12, 4], [48, 48], .25)], { parent: "leftArm" });
    bone("rightLeg", [-1.9, 12, 0], [cube([-3.9, 0, -2], [4, 12, 4], [0, 16])]);
    if (overlay && !o.legacy) bone("rightPants", [-1.9, 12, 0], [cube([-3.9, 0, -2], [4, 12, 4], [0, 32], .25)], { parent: "rightLeg" });
    bone("leftLeg", [1.9, 12, 0], [o.legacy ? cube([-.1, 0, -2], [4, 12, 4], [0, 16], 0, true) : cube([-.1, 0, -2], [4, 12, 4], [16, 48])]);
    if (overlay && !o.legacy) bone("leftPants", [1.9, 12, 0], [cube([-.1, 0, -2], [4, 12, 4], [0, 48], .25)], { parent: "leftLeg" });
    if (o.cape) bone("cape", [0, 24, 3], [cube([-5, 8, 3], [10, 16, 1], [0, 0])], { rotation: [0, 180, 0], [BONE_SLOT]: "cape" });
    return compact({
        format_version: "1.12.0",
        "minecraft:geometry": [{
            description: { identifier: "geometry.vmrm.player", texture_width: 64, texture_height: o.legacy ? 32 : 64, ...(o.cape ? { [SLOT_SIZES]: { cape: [64, 32] } } : {}) },
            bones
        }]
    });
}

function capeGeo() {
    return compact({
        format_version: "1.12.0",
        "minecraft:geometry": [{
            description: { identifier: "geometry.vmrm.cape", texture_width: 64, texture_height: 32 },
            bones: [{ name: "cape", pivot: [0, 24, 3], rotation: [0, 180, 0], cubes: [{ origin: [-5, 8, 3], size: [10, 16, 1], uv: [0, 0] }] }]
        }]
    });
}

function shaded(t: Texture, px: number[]): Texture {
    const layers = [{ ...t.layers[0], px }];
    return { ...t, layers, frames: [{ ...t.frames[0], layers }] };
}

function verOf(v: string) {
    return (/(\d+(?:\.\d+)+)/.exec(v)?.[1] ?? "0").split(".").map(Number);
}

function newerFirst(a: string, b: string) {
    const x = verOf(a), y = verOf(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (y[i] ?? 0) - (x[i] ?? 0);
        if (d) return d;
    }
    return 0;
}

async function vanillaSkin(name: string, slim: boolean) {
    const jars = (await api().minecraft.jars().catch(() => [])).filter(j => !j.mod).sort((a, b) => newerFirst(a.version, b.version));
    const id = name.toLowerCase();
    const paths = [`entity/player/${slim ? "slim" : "wide"}/${id}.png`, `entity/player/${slim ? "wide" : "slim"}/${id}.png`, ...(id === "steve" || id === "alex" ? [`entity/${id}.png`] : [])];
    for (const j of jars) for (const p of paths) {
        const bytes = await api().minecraft.read(j.path, p).catch(() => null);
        if (bytes && bytes.length > 8) return decodePng(bytes);
    }
    throw new Error(L("No Minecraft version with this skin was found."));
}

async function pickedPng(path: string) {
    const bytes = await api().files.readPicked(path);
    if (!bytes) throw new Error(L("The PNG could not be read."));
    return decodePng(bytes);
}

function skinSize(size: OptionValue) {
    if (size === "64×32") return { w: 64, h: 32 };
    if (size === "128×128") return { w: 128, h: 128 };
    return { w: 64, h: 64 };
}

function skinModel(shape: SkinShape, textureId: string, overlay: boolean, capeId?: string): ModelEntry {
    return {
        id: crypto.randomUUID(), name: "player.geo.json", format: "bedrock", source: playerGeo(shape), bind: { texture: textureId, ...(capeId ? { cape: capeId } : {}) }, slot: "texture",
        ...(overlay ? {} : { hidden: OVERLAY.filter(b => !shape.legacy || b === "hat").map(b => "b:" + b) }),
        ext: { skin: { ...shape, part: "player" } satisfies SkinExt, view: FRONT }
    };
}

function newCape(skinW: number, template: boolean) {
    const cape = blankTexture("cape", skinW === 128 ? 128 : 64, skinW === 128 ? 64 : 32);
    return template ? shaded(cape, templatePixels(parseModel("bedrock", capeGeo()), 0, cape.w, cape.h)) : cape;
}

async function createSkin(o: Record<string, OptionValue>): Promise<PackData> {
    const slim = o.model === "Slim";
    let skin: Texture;
    if (o.start === "PNG" || o.start === "Vanilla") {
        const img = o.start === "PNG" ? await pickedPng(String(o.file)) : await vanillaSkin(String(o.character), slim);
        if (img.w < 8 || img.w > 1024 || (img.h !== img.w && img.h * 2 !== img.w)) throw new Error(L("A skin is 64×64 or 64×32."));
        skin = buildTexture("1.20.1", "skin", img, null);
    } else {
        const { w, h } = skinSize(o.size);
        skin = blankTexture("skin", w, h);
    }
    const shape: SkinShape = { slim, legacy: skin.h * 2 === skin.w, pose: o.pose === "T-Pose" ? "tpose" : "stand", cape: o.cape === "On" };
    if (o.start === "Template") skin = shaded(skin, templatePixels(parseModel("bedrock", playerGeo(shape, false)), 0, skin.w, skin.h));
    const cape = shape.cape ? newCape(skin.w, o.start === "Template") : null;
    const textures = cape ? [skin, cape] : [skin];
    return emptyData("skin", textures, [skinModel(shape, skin.id, o.overlay !== "Hidden", cape?.id)]);
}

function playerOf(data: PackData) {
    return (data.models ?? []).find(m => (m.ext?.skin as SkinExt | undefined)?.part === "player");
}

function shapeOf(m: ModelEntry | undefined): SkinShape {
    const s = m?.ext?.skin as Partial<SkinShape> | undefined;
    return { slim: !!s?.slim, legacy: !!s?.legacy, pose: s?.pose === "tpose" ? "tpose" : "stand", cape: !!s?.cape };
}

type SkinCtx = Pick<WorkspaceContext<PackData>, "data" | "setData">;

function reshape(ctx: SkinCtx, patch: Partial<SkinShape>) {
    const m = playerOf(ctx.data);
    if (!m) return;
    const old = shapeOf(m);
    const shape = { ...old, ...patch };
    if (shape.slim === old.slim && shape.legacy === old.legacy && shape.pose === old.pose && shape.cape === old.cape) return;
    ctx.setData(d => ({
        ...d,
        models: (d.models ?? []).map(x => x.id === m.id ? { ...x, source: playerGeo(shape), ext: { ...x.ext, skin: { ...shape, part: "player" } satisfies SkinExt } } : x)
    }));
}

function overlayShown(data: PackData) {
    const m = playerOf(data);
    return !!m && !(m.hidden ?? []).some(h => OVERLAY.includes(h.slice(2)));
}

function toggleOverlay(ctx: SkinCtx) {
    const m = playerOf(ctx.data);
    if (!m) return;
    const shown = overlayShown(ctx.data);
    const rest = (m.hidden ?? []).filter(h => !OVERLAY.includes(h.slice(2)));
    const hidden = shown ? [...rest, ...OVERLAY.map(b => "b:" + b)] : rest;
    ctx.setData(d => ({ ...d, models: (d.models ?? []).map(x => x.id === m.id ? { ...x, hidden } : x) }));
}

function capeShown(data: PackData) {
    const m = playerOf(data);
    return !!m && !!shapeOf(m).cape && !(m.hidden ?? []).includes(CAPE);
}

function toggleCape(ctx: SkinCtx) {
    const m = playerOf(ctx.data);
    if (!m) return;
    const bound = !!m.bind.cape && ctx.data.textures.some(t => t.id === m.bind.cape);
    if (shapeOf(m).cape && bound) {
        const hidden = capeShown(ctx.data) ? [...(m.hidden ?? []), CAPE] : (m.hidden ?? []).filter(h => h !== CAPE);
        ctx.setData(d => ({ ...d, models: (d.models ?? []).map(x => x.id === m.id ? { ...x, hidden } : x) }));
        return;
    }
    const existing = ctx.data.textures.find(t => t.path === "cape");
    const cape = existing ?? newCape(ctx.data.textures.find(t => t.path === "skin")?.w ?? 64, true);
    const shape: SkinShape = { ...shapeOf(m), cape: true };
    ctx.setData(d => ({
        ...d,
        textures: d.textures.some(t => t.id === cape.id) ? d.textures : [...d.textures, cape],
        models: (d.models ?? []).map(x => x.id === m.id ? {
            ...x, source: playerGeo(shape), bind: { ...x.bind, cape: cape.id }, hidden: (x.hidden ?? []).filter(h => h !== CAPE),
            ext: { ...x.ext, skin: { ...shape, part: "player" } satisfies SkinExt }
        } : x)
    }));
}

function SkinBar(props: ModelExtraProps) {
    const shape = shapeOf(playerOf(props.data));
    const button = (on: boolean, icon: IconName | null, label: string, title: string, run: () => void, action: string) => (
        <div className={"barButton" + (on ? " chosen" : "")} title={title} onClick={run} data-action={action} style={{ width: "auto", height: "100%", padding: "0 10px", gap: 6, cursor: "pointer" }}>
            {icon && <Icon name={icon} size={12} color={on ? "var(--stressText)" : "var(--darkText)"} />}
            <span className="small" style={{ color: on ? "var(--stressText)" : "var(--subText)" }}>{label}</span>
        </div>
    );
    return (
        <div className="pageBar" style={{ height: 30, gap: 0, paddingLeft: 10 }} data-skin-bar>
            <span title={L("Pose")} style={{ display: "flex", marginRight: 6 }}><Icon name="person" size={12} color="var(--darkText)" /></span>
            {button(shape.pose === "stand", null, L("Stand"), L("Pose: Stand"), () => reshape(props, { pose: "stand" }), "skin-pose-stand")}
            {button(shape.pose === "tpose", null, L("T-Pose"), L("Pose: T-Pose"), () => reshape(props, { pose: "tpose" }), "skin-pose-tpose")}
            <div style={{ width: 1, height: 16, margin: "0 6px", backgroundColor: "var(--primaryBorder)" }} />
            {button(overlayShown(props.data), "vest", L("Outer Layer"), L("Outer Layer"), () => toggleOverlay(props), "skin-overlay")}
            {button(capeShown(props.data), "flag", L("Cape"), L("Cape"), () => toggleCape(props), "skin-cape")}
        </div>
    );
}

function activeTexture(ctx: WorkspaceContext<PackData>) {
    const data = ctx.data;
    const direct = data.textures.find(t => t.id === ctx.activeDoc);
    if (direct) return direct;
    const m = (data.models ?? []).find(x => MODEL_PREFIX + x.id === ctx.activeDoc);
    const bound = m ? data.textures.find(t => t.id === m.bind[m.slot]) : undefined;
    return bound ?? data.textures[0];
}

function safeName(name: string, fallback: string) {
    return name.replace(/[\\/:*?"<>|]+/g, "_").trim() || fallback;
}

async function exportPng(ctx: WorkspaceContext<PackData>) {
    const t = activeTexture(ctx);
    if (!t) return;
    const main = ctx.data.kind === "skin" && t.path === "skin";
    const path = await api().files.saveFile({
        defaultName: (main ? safeName(ctx.project.name, "skin") : t.path.split("/").pop()) + ".png",
        filters: [{ name: "PNG", extensions: ["png"] }],
        data: await texturePng(syncFrame(normalize(t)), [0])
    });
    if (path) api().notify("✓ " + path);
}

async function exportAll(ctx: WorkspaceContext<PackData>) {
    const folder = await api().files.pickFolder();
    if (!folder) return;
    const files: { path: string, data: Uint8Array | string }[] = await Promise.all(ctx.data.textures.map(async t => ({ path: t.path + ".png", data: await texturePng(syncFrame(normalize(t)), [0]) })));
    if (ctx.data.kind === "model") for (const m of ctx.data.models ?? []) files.push({ path: m.name, data: m.source });
    const r = await api().files.writeFiles(folder, files);
    api().notify(`${r.written} files → ${folder}`);
}

async function importSkin(ctx: WorkspaceContext<PackData>) {
    const old = ctx.data.textures.find(t => t.path === "skin");
    const path = await api().files.pickFile({ filters: [{ name: "PNG", extensions: ["png"] }] });
    if (!path || !old) return;
    const img = await pickedPng(path);
    if (img.w < 8 || img.w > 1024 || (img.h !== img.w && img.h * 2 !== img.w)) throw new Error(L("A skin is 64×64 or 64×32."));
    const t = { ...buildTexture("1.20.1", "skin", img, null), id: old.id };
    ctx.setData(d => ({ ...d, textures: d.textures.map(x => x.id === old.id ? t : x) }));
    if (shapeOf(playerOf(ctx.data)).legacy !== (img.h * 2 === img.w)) reshape(ctx, { legacy: img.h * 2 === img.w });
}

async function exportModel(ctx: WorkspaceContext<PackData>) {
    const m = (ctx.data.models ?? []).find(x => MODEL_PREFIX + x.id === ctx.activeDoc) ?? ctx.data.models?.[0];
    if (!m) return;
    const ext = /\.obj$/i.test(m.name) ? "obj" : "json";
    const path = await api().files.saveFile({ defaultName: m.name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }], data: m.source });
    if (path) api().notify("✓ " + path);
}

const skinCommands: Command<PackData>[] = [
    { id: "skin-import", icon: svgs.fileImport, title: "Import PNG", menu: "File", run: run(importSkin) },
    { id: "skin-export", icon: svgs.fileExport, title: "Export PNG", menu: "File", run: run(exportPng) },
    { id: "skin-export-all", title: "Export All to Folder", menu: "File", run: run(exportAll) },
    { id: "skin-slim", title: "Slim Arms", menu: "Skin", checked: ctx => shapeOf(playerOf(ctx.data)).slim, enabled: ctx => !!playerOf(ctx.data), run: ctx => reshape(ctx, { slim: !shapeOf(playerOf(ctx.data)).slim }) },
    { id: "skin-tpose", title: "T-Pose", menu: "Skin", checked: ctx => shapeOf(playerOf(ctx.data)).pose === "tpose", enabled: ctx => !!playerOf(ctx.data), run: ctx => reshape(ctx, { pose: shapeOf(playerOf(ctx.data)).pose === "tpose" ? "stand" : "tpose" }) },
    { id: "skin-overlay", title: "Outer Layer", menu: "Skin", checked: ctx => overlayShown(ctx.data), enabled: ctx => !!playerOf(ctx.data), run: toggleOverlay },
    { id: "skin-cape", title: "Cape", menu: "Skin", checked: ctx => capeShown(ctx.data), enabled: ctx => !!playerOf(ctx.data), run: toggleCape }
];

const modelCommands: Command<PackData>[] = [
    { id: "model-export", icon: svgs.fileExport, title: "Export Model", menu: "File", enabled: ctx => !!ctx.data.models?.length, run: run(exportModel) },
    { id: "model-export-png", title: "Export PNG", menu: "File", enabled: ctx => ctx.data.textures.length > 0, run: run(exportPng) },
    { id: "model-export-all", title: "Export All to Folder", menu: "File", run: run(exportAll) }
];

export function minecraftSkin(): ProjectType<PackData> {
    addModelExtra({ id: "vmrm-skin", match: e => (e.ext?.skin as SkinExt | undefined)?.part === "player", Bar: SkinBar });
    return textureProject({
        id: "minecraft-skin",
        group: "Model",
        name: "Minecraft Skin",
        description: "skin.png",
        icon: themed(shirtSvg),
        kind: "skin",
        root: "textures",
        options: [
            { id: "model", label: "Model", choices: ["Classic", "Slim"], default: "Classic" },
            { id: "start", label: "Start", choices: ["Template", "Blank", "Vanilla", "PNG"], default: "Template" },
            { id: "size", label: "Size", choices: ["64×64", "64×32", "128×128"], default: "64×64", when: v => v.start === "Template" || v.start === "Blank" },
            { id: "character", label: "Character", choices: CHARACTERS, default: "Steve", when: v => v.start === "Vanilla" },
            { id: "file", label: "PNG", kind: "file", extensions: ["png"], default: "", required: true, when: v => v.start === "PNG" },
            { id: "overlay", label: "Outer Layer", choices: ["Shown", "Hidden"], default: "Shown" },
            { id: "pose", label: "Pose", choices: ["Stand", "T-Pose"], default: "Stand" },
            { id: "cape", label: "Cape", choices: ["Off", "On"], default: "Off" }
        ],
        create: createSkin,
        initialDocs: data => {
            const m = playerOf(data);
            const skin = data.textures.find(t => t.path === "skin");
            return [...(m ? [MODEL_PREFIX + m.id] : []), ...(skin ? [skin.id] : [])];
        },
        thumbnailTexture: data => data.textures.find(t => t.path === "skin"),
        commands: skinCommands
    });
}

async function createModel(o: Record<string, OptionValue>): Promise<PackData> {
    const file = String(o.file);
    const bytes = await api().files.readPicked(file);
    if (!bytes) throw new Error(L("The model could not be read."));
    const name = file.split(/[\\/]/).pop() ?? "model.json";
    const text = new TextDecoder().decode(bytes);
    const { entry, created } = prepareModel([], name, text, o.texture === "Template");
    const taken = new Set<string>();
    let textures = created.map(t => {
        let path = t.path.split("/").pop() || "texture";
        for (let n = 2; taken.has(path); n++) path = t.path.split("/").pop() + "_" + n;
        taken.add(path);
        return { ...t, path };
    });
    if (o.texture === "PNG" && textures.length) {
        const img = await pickedPng(String(o.png));
        const first = textures[0];
        textures = [{ ...buildTexture("1.20.1", first.path, img, null), id: first.id }, ...textures.slice(1)];
    }
    return emptyData("model", textures, [entry]);
}

export function singleModel(): ProjectType<PackData> {
    return textureProject({
        id: "single-model",
        group: "Model",
        name: "Single Model",
        description: "*.obj, *.geo.json, *.json",
        icon: themed(cubeSvg),
        hidePanels: ["vanilla"],
        kind: "model",
        root: "textures",
        options: [
            { id: "file", label: "Model", kind: "file", extensions: ["obj", "json"], default: "", required: true },
            { id: "texture", label: "Texture", choices: ["Template", "Blank", "PNG"], default: "Template" },
            { id: "png", label: "PNG", kind: "file", extensions: ["png"], default: "", required: true, when: v => v.texture === "PNG" }
        ],
        create: createModel,
        initialDocs: data => data.models?.length ? [MODEL_PREFIX + data.models[0].id] : [],
        thumbnailTexture: data => data.textures[0],
        commands: modelCommands
    });
}
