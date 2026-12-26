import type { NewTextureSpec } from "vmrm-sdk";
import { javaQuads, quadsObj } from "./javamodel";

export const MOD_TYPE = "vmrm.default:je-1.20.1-forge-mod";
export const ID = /^[a-z0-9_]+$/;
export const FOLDER = /^[a-z0-9_.-]+(\/[a-z0-9_.-]+)*$/;
export const PATH = FOLDER;
export const INDENT = "        ";
export const PROPERTIES = ["STONE", "END_STONE", "IRON_BLOCK", "OAK_PLANKS", "SAND", "GRAVEL"];
export const TAGS: [string, string | null][] = [["Pickaxe", "MINEABLE_WITH_PICKAXE"], ["Axe", "MINEABLE_WITH_AXE"], ["Shovel", "MINEABLE_WITH_SHOVEL"], ["None", null]];
export const SHAPES: [string, string][] = [["Stairs", "STAIR"], ["Slab", "SLAB"], ["Wall", "WALL"], ["Fence", "FENCE"], ["Gate", "FENCE_GATE"], ["Cross", "CROSS"], ["Carpet", "CARPET"]];
export const TREE = "ruin blocks";

export type Faces = "all" | "sides" | "column";
export const FACE_PRESETS: [string, Faces][] = [["All", "all"], ["Side / Top / Bottom", "sides"], ["Side / End", "column"]];
export const SLOTS: Record<Faces, string[]> = { all: ["#all"], sides: ["#side", "#top", "#bottom"], column: ["#side", "#end"] };
export const SUFFIX: Record<string, string> = { "#all": "", "#side": "_side", "#top": "_top", "#bottom": "_bottom", "#end": "_end" };
export const SLOT_LABEL: Record<string, string> = { "#all": "All", "#side": "Side", "#top": "Top", "#bottom": "Bottom", "#end": "End" };
export const PARENT: Record<Faces, string> = { all: "cube_all", sides: "cube_bottom_top", column: "cube_column" };
export const FACE_SLOT: Record<Faces, Record<string, string>> = {
    all: { north: "#all", south: "#all", east: "#all", west: "#all", up: "#all", down: "#all" },
    sides: { north: "#side", south: "#side", east: "#side", west: "#side", up: "#top", down: "#bottom" },
    column: { north: "#side", south: "#side", east: "#side", west: "#side", up: "#end", down: "#end" }
};

export type Layout = "wall" | "cube" | "single";
export const LAYOUTS: [string, Layout][] = [["Wall", "wall"], ["Cube", "cube"], ["Single", "single"]];
export const PARTS = ["base", "border", "corner", "outer_corner", "flat_corner"] as const;
export const PART_LABEL: Record<string, string> = { base: "Base", border: "Border", corner: "Corner", outer_corner: "Outer", flat_corner: "Flat" };
export const BLEND = ["border", "corner", "outer_corner", "flat_corner"];

export type Common = { id: string, en: string, ja: string, group: string, groupEn?: string, groupJa?: string };
export type GroupDef = { id: string, en: string, ja: string };

export type Kind = "simple" | "continuous" | "fence" | "thinfence" | "connected" | "stackable" | "flat" | "door" | "trapdoor";
export type Sheet = { path: string, w: number, h: number };
export type Sprout = { texture: string, perFace: number, min: number, max: number, tilt: number };
export type Surface = "GROUND" | "CEILING" | "WALL";
export const SURFACES: [string, Surface][] = [["Ground", "GROUND"], ["Ceiling", "CEILING"], ["Wall", "WALL"]];
export const SPROUT_DEFAULT = { min: 0.7, max: 1, tilt: 0 };

export type RuinSpec = {
    kind: Kind,
    en: string,
    ja: string,
    group: string,
    groupEn?: string,
    groupJa?: string,
    open?: boolean,
    prop: string,
    tag: string | null,
    faces?: Faces,
    shapes?: string[],
    random?: boolean,
    axis?: boolean,
    size?: number,
    variants?: number,
    layout?: Layout,
    texture?: string,
    core?: string,
    north?: string,
    width?: number,
    height?: number,
    link?: string,
    solid?: boolean,
    models?: string[],
    sheets?: Sheet[],
    flatMode?: "sheet" | "lines",
    family?: string,
    level?: number,
    oriented?: boolean,
    mask?: string | null,
    connect?: Surface[],
    emissive?: boolean,
    item?: string,
    sprouts?: Sprout[],
    sproutView?: "one" | "off",
    doorModel?: string,
    obj?: boolean,
    sound?: string,
    hand?: boolean,
    propCode?: string,
    extra?: string[],
    code?: string,
    file?: string,
    fixed?: boolean,
    synced?: string,
    wrote?: string
};

export type Raw = { propCode?: string, extra?: string[] };

export const java = (s: string) => '"' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
export const titleOf = (id: string) => id.split("_").filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(" ");
const props = (p: string) => `BlockBehaviour.Properties.copy(Blocks.${p})`;
const num = (n: number) => String(Math.round(n * 1e4) / 1e4);

function head(method: string, c: Common, extra: string[] = []) {
    const lines = [`registry.${method}(${[java(c.id), java(c.en.trim() || titleOf(c.id)), ...extra].join(", ")})`];
    if (c.ja.trim()) lines.push(`${INDENT}.nameJa(${java(c.ja.trim())})`);
    return lines;
}

function tail(lines: string[], c: Common, tag: string | null, extra: string[] = []) {
    for (const x of extra) if (x.trim()) lines.push(INDENT + x.trim());
    if (tag) lines.push(`${INDENT}.blockTag(BlockTags.${tag})`);
    if (c.group) lines.push(`${INDENT}.creativeGroup(${java(c.group)})`);
    lines.push(`${INDENT}.register();`);
    return lines.join("\n");
}

export function groupCode(g: GroupDef) {
    const lines = [`registry.creativeGroup(${java(g.id)}, ${java(g.en.trim() || titleOf(g.id))})`];
    if (g.ja.trim()) lines.push(`${INDENT}.nameJa(${java(g.ja.trim())})`);
    lines.push(`${INDENT}.register();`);
    return lines.join("\n");
}

export const groupOf = (c: { group: string, groupEn?: string, groupJa?: string }): GroupDef | null => c.group ? { id: c.group, en: c.groupEn ?? "", ja: c.groupJa ?? "" } : null;

export const withGroup = (code: string, g: GroupDef | null, known: string[] | null) => g && known && !known.includes(g.id) ? groupCode(g) + "\n\n" + code : code;

export function simpleCode(c: Common, o: Raw & { faces: Faces, paths: Record<string, string>, shapes: string[], random: boolean, axis?: boolean, prop: string, tag: string | null }) {
    const p = (k: string) => o.paths[k] ?? "";
    const pr = o.propCode ?? props(o.prop);
    const lines = head("simpleBlock", c);
    if (o.faces === "all") lines.push(`${INDENT}.texture(${java(p("#all"))})`);
    else if (o.faces === "sides") lines.push(`${INDENT}.textures(${[p("#side"), p("#top"), p("#bottom")].map(java).join(", ")})`);
    else lines.push(`${INDENT}.textures(${[p("#side"), p("#end"), p("#end")].map(java).join(", ")})`);
    lines.push(`${INDENT}.cubeProperties(${pr})`);
    for (const [, s] of SHAPES) if (o.shapes.includes(s)) lines.push(`${INDENT}.blockShape(SimpleBlockBuilder.BlockModels.${s}, ${pr})`);
    if (o.axis) lines.push(`${INDENT}.horizontalAxis()`);
    else if (o.random) lines.push(`${INDENT}.randomRotate()`);
    return tail(lines, c, o.tag, o.extra);
}

export function continuousCode(c: Common, o: Raw & { base: string, size: number, variants: string[], prop: string, tag: string | null }) {
    const lines = head("continuousCube", c, [java(o.base), String(o.size)]);
    lines.push(`${INDENT}.properties(${o.propCode ?? props(o.prop)})`);
    for (const v of o.variants) lines.push(`${INDENT}.baseTextureVariant(${java(v)})`);
    return tail(lines, c, o.tag, o.extra);
}

export function partPath(base: string, part: string) {
    return part === "base" ? base : base + "_" + part;
}

export function partSize(part: string, t: number): [number, number] {
    if (part === "border") return [16 - 2 * t, t];
    if (part === "corner" || part === "outer_corner" || part === "flat_corner") return [t, t];
    return [16, 16];
}

export type Spec = { files: NewTextureSpec[], code: string, ok: boolean };

export type FlatOpts = Common & { folder: string, mode: "sheet" | "lines", w: number, h: number, count: number, family: string, level: number, oriented: boolean, noMask: boolean, emissive: boolean, item: boolean, sprouts?: number, sproutList?: Sprout[], connect?: Surface[], mask?: string, prop?: string, tag?: string | null };

export const flatItem = (folder: string, id: string) => "item/" + (folder.startsWith("block/") ? folder.slice(6) : "flat") + "/" + id;
export const sproutPath = (folder: string, id: string, i: number) => `${folder}/sprout/${id}_${i}`;
export const fl = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(Math.round(n * 1e4) / 1e4)) + "F";
const surfaceKey = (s: Surface[]) => [...s].sort().join(",");

export function flatSpecOf(o: FlatOpts): RuinSpec {
    const lines = o.mode === "lines";
    const sw = lines ? 4 : o.w, sh = lines ? 4 : o.h;
    const sheets = !o.id ? [] : Array.from({ length: o.count }, (_, i) => ({ path: `${o.folder}/${o.id}_${i}`, w: sw, h: sh }));
    const sprouts = !o.id ? [] : o.sproutList ?? Array.from({ length: o.sprouts ?? 0 }, (_, i) => ({ texture: sproutPath(o.folder, o.id, i), perFace: 0.5, ...SPROUT_DEFAULT }));
    return {
        kind: "flat", en: o.en, ja: o.ja, group: o.group, groupEn: o.groupEn, groupJa: o.groupJa, prop: o.prop ?? "", tag: o.tag ?? null, sheets, flatMode: o.mode,
        ...(o.family ? { family: o.family, level: o.level } : {}), ...(o.oriented ? { oriented: true } : {}), ...(o.noMask && !lines ? { mask: null } : o.mask && !lines ? { mask: o.mask } : {}),
        ...(o.connect && o.connect.length && surfaceKey(o.connect) !== "GROUND" ? { connect: o.connect } : {}),
        ...(o.emissive ? { emissive: true } : {}), ...(o.item && o.id ? { item: flatItem(o.folder, o.id) } : {}), ...(sprouts.length ? { sprouts } : {})
    };
}

export function flatSpec(o: FlatOpts): Spec {
    const spec = flatSpecOf(o);
    const files: NewTextureSpec[] = [
        ...(spec.sheets ?? []).map(s => ({ path: s.path, w: s.w * 16, h: s.h * 16 })),
        ...(spec.item ? [{ path: spec.item, w: 16, h: 16 }] : []),
        ...(spec.sprouts ?? []).map(s => ({ path: s.texture, w: 16, h: 16 }))
    ].filter((f, i, all) => all.findIndex(x => x.path === f.path) === i);
    return { files, code: flatCode(o, spec), ok: ID.test(o.id) && FOLDER.test(o.folder) };
}

export function flatCode(c: Common, s: RuinSpec) {
    const lines = head("flatBlock", c);
    const sheets = s.sheets ?? [];
    if (s.family) lines.push(`${INDENT}.family(${java(s.family)}, ${s.level ?? 1})`);
    if (s.flatMode === "lines") lines.push(`${INDENT}.lines(${sheets.map(x => java(x.path)).join(", ")})`);
    else sheets.forEach((x, i) => lines.push(i === 0 ? `${INDENT}.sheet(${java(x.path)}, ${x.w}, ${x.h})` : `${INDENT}.sheet(${java(x.path)})`));
    if (s.oriented) lines.push(`${INDENT}.oriented()`);
    if (s.item) lines.push(`${INDENT}.itemTexture(${java(s.item)})`);
    if (s.mask === null && s.flatMode !== "lines") lines.push(`${INDENT}.noEdgeMask()`);
    else if (s.mask) lines.push(`${INDENT}.edgeMask(${java(s.mask)})`);
    if (s.connect && surfaceKey(s.connect) !== "GROUND") lines.push(`${INDENT}.connectTo(${s.connect.map(x => "FlatBlockBuilder.Surface." + x).join(", ")})`);
    if (s.emissive) lines.push(`${INDENT}.emissive()`);
    for (const x of s.sprouts ?? []) {
        const plain = x.min === SPROUT_DEFAULT.min && x.max === SPROUT_DEFAULT.max && x.tilt === SPROUT_DEFAULT.tilt;
        lines.push(`${INDENT}.sprout(${[java(x.texture), fl(x.perFace), ...(plain ? [] : [fl(x.min), fl(x.max), fl(x.tilt)])].join(", ")})`);
    }
    if (s.propCode !== undefined) lines.push(`${INDENT}.properties(${s.propCode})`);
    else if (s.prop) lines.push(`${INDENT}.properties(${props(s.prop)})`);
    return tail(lines, c, s.tag, s.extra);
}

export type Rotate = "NONE" | "HORIZONTAL" | "ALL";
export const ROTATES: [string, Rotate][] = [["None", "NONE"], ["Horizontal", "HORIZONTAL"], ["All", "ALL"]];
export type Layer = "SOLID" | "CUTOUT" | "TRANSLUCENT";
export const LAYERS: [string, Layer][] = [["Solid", "SOLID"], ["Cutout", "CUTOUT"], ["Translucent", "TRANSLUCENT"]];
export type Start = "cube" | "slab" | "panel" | "post";
export const STARTS: [string, Start][] = [["Cube", "cube"], ["Slab", "slab"], ["Panel", "panel"], ["Post", "post"]];
export const START_BOX: Record<Start, [number, number, number, number, number, number]> = {
    cube: [0, 0, 0, 16, 16, 16],
    slab: [0, 0, 0, 16, 8, 16],
    panel: [0, 0, 14, 16, 16, 16],
    post: [6, 0, 6, 10, 16, 10]
};

const propsOf = (p: string, open: boolean) => props(p) + (open ? ".noOcclusion()" : "");

export function modelCode(c: Common, o: { rotate: Rotate, model: string, prop: string, tag: string | null, layer: Layer, box: number[] | null }) {
    const lines = head("customModel", c, [`CustomModelBlockBuilder.RotateTypes.${o.rotate}`, java(o.model)]);
    lines.push(`${INDENT}.properties(${propsOf(o.prop, o.layer !== "SOLID" || !!o.box)})`);
    if (o.box) lines.push(`${INDENT}.collisionBox(${o.box.join(", ")})`);
    if (o.layer !== "SOLID") lines.push(`${INDENT}.renderLayer(RenderLayer.${o.layer})`);
    return tail(lines, c, o.tag);
}

export function fenceCode(c: Common, o: Raw & { thin: boolean, pole: string, face: string, prop: string, tag: string | null }) {
    const lines = head(o.thin ? "thinFence" : "fence", c, [java(o.pole), java(o.face)]);
    lines.push(`${INDENT}.properties(${o.propCode ?? propsOf(o.prop, true)})`);
    lines.push(`${INDENT}.renderLayer(RenderLayer.CUTOUT)`);
    return tail(lines, c, o.tag, o.extra);
}

export function connectedCode(c: Common, o: Raw & { texture: string, core: string, north: string, width: number, height: number, link?: string, solid?: boolean, prop: string, tag: string | null }) {
    const args = [java(o.texture), java(o.core), java(o.north), num(o.width), num(o.height)];
    if (o.link?.trim() || o.solid === false) args.push(java(o.link?.trim() || c.id), String(o.solid !== false));
    const lines = head("connectedModel", c, args);
    lines.push(`${INDENT}.properties(${o.propCode ?? propsOf(o.prop, true)})`);
    return tail(lines, c, o.tag, o.extra);
}

export function stackableCode(c: Common, o: Raw & { models: string[], prop: string, tag: string | null }) {
    const lines = head("stackableModel", c, o.models.map(java));
    lines.push(`${INDENT}.properties(${o.propCode ?? propsOf(o.prop, true)})`);
    return tail(lines, c, o.tag, o.extra);
}

export const DOOR_PROPERTIES = ["IRON_DOOR", "OAK_DOOR"];
export const DOOR_SOUNDS: [string, string][] = [["Iron", "IRON"], ["Wood", "OAK"]];
export const DOOR_MODES: [string, "texture" | "model"][] = [["Texture", "texture"], ["Model", "model"]];
export const DOOR_SLOTS = ["bottom", "top", "item"];
export const DOOR_LABEL: Record<string, string> = { bottom: "Bottom", top: "Top", item: "Item Icon" };
export const DOOR_MODELS = ["empty", "icon", ...["lower", "upper"].flatMap(h => ["left", "right"].flatMap(s => ["closed", "open"].map(o => `${h}_${s}_${o}`)))];
export const doorItem = (id: string) => "item/" + id;

export function doorCode(c: Common, o: Raw & { model: string | null, texture: string, bottom: string, top: string, obj: boolean, sound: string, hand: boolean, prop: string, tag: string | null }) {
    const lines = o.model !== null ? head("door", c, [java(o.model), java(o.texture)]) : head("textureDoor", c, [java(o.bottom), java(o.top)]);
    if (o.model !== null && o.obj) lines.push(`${INDENT}.useObj()`);
    lines.push(`${INDENT}.properties(${o.propCode ?? props(o.prop)})`);
    if (o.sound !== "IRON" || !o.hand) lines.push(`${INDENT}.customSupplier(RuinDoorBlock.supplier(BlockSetType.${o.sound}, ${o.hand}))`);
    return tail(lines, c, o.tag, o.extra);
}

export const TRAPDOOR_PROPERTIES = ["IRON_TRAPDOOR", "OAK_TRAPDOOR"];
export const TRAPDOOR_SLOTS = ["texture"];
export const TRAPDOOR_MODELS = ["empty", "icon", "bottom", "top", "open_bottom", "open_top"];

export function trapdoorCode(c: Common, o: Raw & { model: string | null, texture: string, obj: boolean, sound: string, hand: boolean, prop: string, tag: string | null }) {
    const lines = o.model !== null ? head("trapdoor", c, [java(o.model), java(o.texture)]) : head("textureTrapdoor", c, [java(o.texture)]);
    if (o.model !== null && o.obj) lines.push(`${INDENT}.useObj()`);
    lines.push(`${INDENT}.properties(${o.propCode ?? props(o.prop)})`);
    if (o.sound !== "IRON" || !o.hand) lines.push(`${INDENT}.customSupplier(RuinTrapdoorBlock.supplier(BlockSetType.${o.sound}, ${o.hand}))`);
    return tail(lines, c, o.tag, o.extra);
}

export function stackCollision(n: number, box: number[]) {
    return `.collisionBoxWhenAll(CustomModelBlockBuilder.when(StackableCustomModelBlock.COUNT, ${n})).collisionBox(${box.map(num).join(", ")}).end()`;
}

export const STACK_BOXES: number[][][] = [
    [[4, 0, 6, 12, 6, 10]],
    [[4, 0, 2, 12, 6, 7], [4, 0, 9, 12, 6, 14]],
    [[4, 0, 2, 12, 6, 7], [4, 0, 9, 12, 6, 14], [4, 6, 5.5, 12, 12, 10.5]],
    [[4, 0, 2, 12, 6, 7], [4, 0, 9, 12, 6, 14], [4, 6, 2, 12, 12, 7], [4, 6, 9, 12, 12, 14]]
];

export function boundsOf(boxes: number[][]) {
    const out = [16, 16, 16, 0, 0, 0];
    for (const b of boxes) for (let i = 0; i < 3; i++) {
        out[i] = Math.min(out[i], b[i]);
        out[i + 3] = Math.max(out[i + 3], b[i + 3]);
    }
    return out;
}

type Box = [number, number, number, number, number, number];
const FACES6 = ["north", "east", "south", "west", "up", "down"] as const;

function faceUv(box: Box, face: string): number[] {
    const [x1, y1, z1, x2, y2, z2] = box;
    if (face === "north" || face === "south") return [16 - x2, 16 - y2, 16 - x1, 16 - y1];
    if (face === "east" || face === "west") return [16 - z2, 16 - y2, 16 - z1, 16 - y1];
    return [x1, z1, x2, z2];
}

export function startModel(start: Start, texture: string) {
    const box = START_BOX[start];
    const faces = Object.fromEntries(FACES6.map(f => [f, { uv: faceUv(box, f), texture: "#0" }]));
    return JSON.stringify({ parent: "block/block", textures: { "0": texture, particle: texture }, elements: [{ from: box.slice(0, 3), to: box.slice(3), faces }] }, null, 2) + "\n";
}

const POLE: El = { from: [6, 0, 6], to: [10, 16, 10], faces: { north: { uv: [0, 0, 2, 8] }, east: { uv: [2, 0, 4, 8] }, south: { uv: [4, 0, 6, 8] }, west: { uv: [6, 0, 8, 8] }, up: { uv: [2, 10, 0, 8] }, down: { uv: [10, 0, 8, 2] } } };
const FENCE_FACES: El[] = [
    { from: [7, 0, 0], to: [9, 16, 8], faces: { north: { uv: [8, 0, 9, 8] }, east: { uv: [4, 0, 8, 8] }, south: { uv: [0, 8, 1, 16] }, west: { uv: [0, 0, 4, 8] }, up: { uv: [2, 12, 1, 8], rotation: 180 }, down: { uv: [3, 8, 2, 12], rotation: 180 } } },
    { from: [8, 0, 7], to: [16, 16, 9], faces: { north: { uv: [0, 0, 4, 8] }, east: { uv: [8, 0, 9, 8] }, south: { uv: [4, 0, 8, 8] }, west: { uv: [0, 8, 1, 16] }, up: { uv: [2, 12, 1, 8], rotation: 270 }, down: { uv: [3, 8, 2, 12], rotation: 90 } } },
    { from: [7, 0, 8], to: [9, 16, 16], faces: { north: { uv: [0, 8, 1, 16] }, east: { uv: [0, 0, 4, 8] }, south: { uv: [8, 0, 9, 8] }, west: { uv: [4, 0, 8, 8] }, up: { uv: [2, 12, 1, 8] }, down: { uv: [3, 8, 2, 12] } } },
    { from: [0, 0, 7], to: [8, 16, 9], faces: { north: { uv: [4, 0, 8, 8] }, east: { uv: [0, 8, 1, 16] }, south: { uv: [0, 0, 4, 8] }, west: { uv: [8, 0, 9, 8] }, up: { uv: [2, 12, 1, 8], rotation: 90 }, down: { uv: [3, 8, 2, 12], rotation: 270 } } }
];
const THIN_FACES: El[] = [
    { from: [8, 0, 0], to: [8, 16, 8], faces: { east: { uv: [0, 0, 8, 16] }, west: { uv: [8, 0, 0, 16] } } },
    { from: [8, 0, 8], to: [16, 16, 8], faces: { north: { uv: [0, 0, 8, 16] }, south: { uv: [8, 0, 0, 16] } } },
    { from: [8, 0, 8], to: [8, 16, 16], faces: { east: { uv: [0, 0, 8, 16] }, west: { uv: [8, 0, 0, 16] } } },
    { from: [0, 0, 8], to: [8, 16, 8], faces: { north: { uv: [0, 0, 8, 16] }, south: { uv: [8, 0, 0, 16] } } }
];

type El = { from: number[], to: number[], rotation?: { origin: number[], axis: string, angle: number }, faces: Partial<Record<string, object>> };
const tex = (el: El, key: string) => ({ ...el, faces: Object.fromEntries(Object.entries(el.faces).map(([f, v]) => [f, { ...v, texture: key }])) });

const DOOR_SIDES: El["faces"] = { west: { uv: [3, 0, 0, 16] }, east: { uv: [0, 0, 3, 16] }, south: { uv: [0, 0, 16, 16] }, north: { uv: [16, 0, 0, 16] } };
const DOOR_LOWER: El = { from: [0, 0, 13], to: [16, 16, 16], faces: { down: { uv: [16, 13, 0, 16], rotation: 180 }, ...DOOR_SIDES } };
const DOOR_UPPER: El = { from: [0, 16, 13], to: [16, 32, 16], faces: { up: { uv: [0, 3, 16, 0] }, ...DOOR_SIDES } };
const DOOR_ITEM: El = { from: [20, 0, 16], to: [36, 16, 16], faces: { south: { uv: [0, 0, 16, 16] } } };

const DOOR_HINGE = { origin: [1.5, 0, 14.5], axis: "y", angle: 90 };

export function doorSource(open = false) {
    const leaf = (el: El) => open ? { ...el, rotation: DOOR_HINGE } : el;
    const elements = [tex(leaf(DOOR_LOWER), "#bottom"), tex(leaf(DOOR_UPPER), "#top"), tex(DOOR_ITEM, "#item")];
    return quadsObj("door", javaQuads({ textures: { bottom: "bottom", top: "top", item: "item" }, elements }, ref => ref), DOOR_SLOTS);
}

const TRAP_CLOSED: El = { from: [0, 0, 0], to: [16, 3, 16], faces: { down: { uv: [0, 0, 16, 16] }, up: { uv: [0, 0, 16, 16] }, north: { uv: [0, 16, 16, 13] }, south: { uv: [0, 16, 16, 13] }, west: { uv: [0, 16, 16, 13] }, east: { uv: [0, 16, 16, 13] } } };
const TRAP_OPEN: El = { from: [20, 0, 13], to: [36, 16, 16], faces: { down: { uv: [0, 13, 16, 16] }, up: { uv: [0, 16, 16, 13] }, north: { uv: [0, 0, 16, 16] }, south: { uv: [0, 0, 16, 16] }, west: { uv: [16, 0, 13, 16] }, east: { uv: [13, 0, 16, 16] } } };

export function trapdoorSource() {
    const elements = [tex(TRAP_CLOSED, "#texture"), tex(TRAP_OPEN, "#texture")];
    return quadsObj("trapdoor", javaQuads({ textures: { texture: "texture" }, elements }, ref => ref), TRAPDOOR_SLOTS);
}

export function fenceSource(thin: boolean) {
    return JSON.stringify({ elements: [tex(POLE, "#pole"), ...(thin ? THIN_FACES : FENCE_FACES).map(e => tex(e, "#face"))] }, null, 2) + "\n";
}

export const FENCE_SLOTS = ["#pole", "#face"];
export const FENCE_LABEL: Record<string, string> = { "#pole": "Pole", "#face": "Face" };
export const fenceSize = (thin: boolean, slot: string): [number, number] => slot === "#pole" ? [32, 32] : thin ? [16, 16] : [32, 32];

export function javaSource(faces: Faces) {
    return JSON.stringify({ parent: "minecraft:block/" + PARENT[faces] }, null, 2) + "\n";
}

export const variantKeys = (n: number) => Array.from({ length: n }, (_, i) => "variant_" + (i + 1));

export function specCode(id: string, spec: RuinSpec, path: (slot: string) => string | null) {
    if (spec.fixed) return spec.code ?? "";
    const c = { id, en: spec.en, ja: spec.ja, group: spec.group };
    if (spec.kind === "flat") return flatCode(c, spec);
    const raw = { propCode: spec.propCode, extra: spec.extra };
    if (spec.kind === "connected") return connectedCode(c, {
        ...raw, texture: path("texture") ?? spec.texture ?? "", core: spec.core ?? "", north: spec.north ?? "", width: spec.width ?? 4, height: spec.height ?? 16,
        link: spec.link, solid: spec.solid, prop: spec.prop, tag: spec.tag
    });
    if (spec.kind === "door") return doorCode(c, {
        ...raw, model: spec.doorModel ?? null, texture: path("texture") ?? spec.texture ?? "", bottom: path("bottom") ?? "", top: path("top") ?? "",
        obj: !!spec.obj, sound: spec.sound ?? "IRON", hand: spec.hand !== false, prop: spec.prop, tag: spec.tag
    });
    if (spec.kind === "trapdoor") return trapdoorCode(c, {
        ...raw, model: spec.doorModel ?? null, texture: path("texture") ?? spec.texture ?? "", obj: !!spec.obj, sound: spec.sound ?? "IRON", hand: spec.hand !== false, prop: spec.prop, tag: spec.tag
    });
    if (spec.kind === "stackable") return stackableCode(c, { ...raw, models: spec.models ?? [], prop: spec.prop, tag: spec.tag });
    if (spec.kind === "fence" || spec.kind === "thinfence") return fenceCode(c, { ...raw, thin: spec.kind === "thinfence", pole: path("#pole") ?? "", face: path("#face") ?? "", prop: spec.prop, tag: spec.tag });
    if (spec.kind === "continuous") {
        const variants = variantKeys(spec.variants ?? 0).map(path).filter((p): p is string => !!p);
        return continuousCode(c, { ...raw, base: path("base") ?? "", size: spec.size ?? 4, variants, prop: spec.prop, tag: spec.tag });
    }
    const paths: Record<string, string> = {};
    for (const k of SLOTS[spec.faces ?? "all"]) paths[k] = path(k) ?? "";
    return simpleCode(c, { ...raw, faces: spec.faces ?? "all", paths, shapes: spec.shapes ?? [], random: !!spec.random, axis: !!spec.axis, prop: spec.prop, tag: spec.tag });
}
