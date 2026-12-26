import { definePlugin, type Command, type WorkspaceContext } from "vmrm-sdk";
import cubesSvg from "./icons/cubes.svg";
import importSvg from "./icons/file-import.svg";
import { importBlocks } from "./importer";
import { RuinForm } from "./forms";
import { RuinBar, RuinSide, ruinOf, type ExtraProps, type Model, type Pack } from "./block";
import { planFlat, planConnected, planContinuous, planDoor, planFence, planModel, planSimple, planStackable, planTrapdoor, type Plan } from "./plan";
import { errText, runtime } from "./runtime";
import { TakenError, writeBlock } from "./target";
import { DOOR_MODELS, DOOR_PROPERTIES, TRAPDOOR_MODELS, TRAPDOOR_PROPERTIES, groupOf, SPROUT_DEFAULT, sproutPath, SURFACES, type Surface, LAYERS, LAYOUTS, MOD_TYPE, PROPERTIES, ROTATES, SHAPES, STARTS, TAGS, type Common, type Spec } from "./spec";
import type { ComponentType } from "react";

type PackExports = {
    addModelExtra?: (x: { id: string, match: (m: Model) => boolean, Bar?: ComponentType<ExtraProps>, Side?: ComponentType<ExtraProps> }) => void,
    addPackCommands?: (list: Command<unknown>[]) => void
};

const pick = <T,>(v: unknown, options: readonly T[], fallback: T) => options.includes(v as T) ? v as T : fallback;
const int = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Math.round(Number(v));
    return v === undefined || v === null || !Number.isFinite(n) ? fallback : Math.max(min, Math.min(max, n));
};
const text = (v: unknown) => typeof v === "string" ? v.trim() : "";
const num = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Number(v);
    return v === undefined || v === null || !Number.isFinite(n) ? fallback : Math.max(min, Math.min(max, Math.round(n * 1e4) / 1e4));
};
const idOf = (a: Record<string, any>) => text(a.id).toLowerCase().replace(/[\s-]+/g, "_");

function planFromArgs(a: Record<string, any>, namespace: string, models: string[]): Plan | Spec {
    const c: Common = {
        id: idOf(a),
        en: text(a.en),
        ja: text(a.ja),
        group: text(a.group).toLowerCase().replace(/[^a-z0-9_]/g, ""),
        groupEn: text(a.group_en),
        groupJa: text(a.group_ja)
    };
    const prop = pick(String(a.like ?? "").toUpperCase(), PROPERTIES, "STONE");
    const tag = a.tool === "none" ? null : pick(`MINEABLE_WITH_${String(a.tool ?? "pickaxe").toUpperCase()}`, TAGS.map(([, t]) => t).filter(Boolean), "MINEABLE_WITH_PICKAXE");
    const kind = pick(a.kind, ["simple", "continuous", "flat", "model", "fence", "thinfence", "connected", "stackable", "door", "trapdoor"] as const, "simple");
    const has = (path: string) => models.includes(path + ".json");
    if (kind === "door") {
        const like = pick(String(a.like ?? "").toUpperCase(), DOOR_PROPERTIES, "IRON_DOOR");
        const wood = like === "OAK_DOOR";
        const doorTag = a.tool === undefined || a.tool === null ? (wood ? "MINEABLE_WITH_AXE" : "MINEABLE_WITH_PICKAXE") : tag;
        return planDoor({
            ...c, folder: text(a.folder) || "block", mode: text(a.door_model) ? "model" : "texture", bottom: text(a.bottom_texture), top: text(a.top_texture),
            model: text(a.door_model), texture: text(a.texture), size: int(a.size, 16, 64, 16), obj: !!a.obj,
            sound: a.sound === "wood" ? "OAK" : a.sound === "iron" ? "IRON" : wood ? "OAK" : "IRON", hand: a.open_by_hand !== false, prop: like, tag: doorTag, handle: a.handle !== false
        });
    }
    if (kind === "trapdoor") {
        const like = pick(String(a.like ?? "").toUpperCase(), TRAPDOOR_PROPERTIES, "IRON_TRAPDOOR");
        const wood = like === "OAK_TRAPDOOR";
        const doorTag = a.tool === undefined || a.tool === null ? (wood ? "MINEABLE_WITH_AXE" : "MINEABLE_WITH_PICKAXE") : tag;
        return planTrapdoor({
            ...c, folder: text(a.folder) || "block", mode: text(a.door_model) ? "model" : "texture", model: text(a.door_model), texture: text(a.texture),
            size: int(a.size, 16, 64, 16), obj: !!a.obj, sound: a.sound === "wood" ? "OAK" : a.sound === "iron" ? "IRON" : wood ? "OAK" : "IRON", hand: a.open_by_hand !== false, prop: like, tag: doorTag
        });
    }
    if (kind === "connected") {
        const folder = text(a.folder) || "block";
        const core = text(a.core_model) || `${folder}/${c.id}_core`, north = text(a.north_model) || `${folder}/${c.id}_north`;
        return planConnected({
            ...c, namespace, folder, texture: text(a.texture), size: int(a.size, 16, 64, 32), core, north, existing: has(core) && has(north),
            width: Math.max(0.5, Math.min(16, Number(a.width) || 4)), height: Math.max(0.5, Math.min(32, Number(a.height) || 16)),
            link: text(a.link).toLowerCase().replace(/[^a-z0-9_]/g, ""), solid: a.connects_to_solid !== false, prop, tag
        });
    }
    if (kind === "stackable") {
        const folder = text(a.folder) || "block";
        const model = text(a.model) || `${folder}/${c.id}`;
        return planStackable({ ...c, namespace, folder, texture: text(a.texture), model, size: int(a.size, 16, 64, 32), count: int(a.count, 1, 4, 4), existing: has(model), prop, tag });
    }
    if (kind === "model") return planModel({
        ...c, existing: has(text(a.model) || `${text(a.folder) || "block"}/${c.id}`), namespace, folder: text(a.folder) || "block", model: text(a.model), texture: text(a.texture), size: int(a.size, 16, 64, 32),
        start: pick(a.start, STARTS.map(([, x]) => x), "cube"), rotate: pick(String(a.rotate ?? "").toUpperCase(), ROTATES.map(([, x]) => x), "HORIZONTAL"),
        layer: pick(String(a.render ?? "").toUpperCase(), LAYERS.map(([, x]) => x), "SOLID"), prop, tag
    });
    if (kind === "fence" || kind === "thinfence") return planFence({
        ...c, folder: text(a.folder) || "block", thin: kind === "thinfence", pole: text(a.pole_texture), face: text(a.face_texture), prop, tag
    });
    if (kind === "continuous") return planContinuous({
        ...c, folder: text(a.folder) || "block", size: int(a.border, 2, 6, 4), variants: int(a.variants, 0, 4, 0), prop, tag,
        outline: a.outline !== false, layout: pick(a.preview, LAYOUTS.map(([, l]) => l), "wall")
    });
    if (kind === "flat") return planFlat({
        ...c, folder: text(a.folder) || "block/flat", mode: pick(a.mode, ["sheet", "lines"] as const, "sheet"),
        w: int(a.blocks_w, 1, 4, 4), h: int(a.blocks_h, 1, 4, 4), count: int(a.count, 1, 4, 2),
        family: text(a.family).toLowerCase().replace(/[^a-z0-9_:]/g, ""), level: int(a.level, 1, 3, 1),
        oriented: !!a.oriented, noMask: !!a.sharp_edges || a.edge_mask === "none", emissive: !!a.emissive, item: a.item_icon !== false,
        mask: text(a.edge_mask) && a.edge_mask !== "none" ? text(a.edge_mask) : undefined,
        connect: Array.isArray(a.connect_to) ? a.connect_to.map((x: unknown) => String(x).toUpperCase()).filter((x: string): x is Surface => SURFACES.some(([, s]) => s === x)) : undefined,
        ...(Array.isArray(a.sprouts) ? {
            sproutList: a.sprouts.map((x: Record<string, unknown>, i: number) => ({
                texture: text(x?.texture) || sproutPath(text(a.folder) || "block/flat", idOf(a), i),
                perFace: num(x?.per_face, 0.01, 16, 0.5), min: num(x?.min_scale, 0.1, 4, SPROUT_DEFAULT.min), max: num(x?.max_scale, 0.1, 4, SPROUT_DEFAULT.max), tilt: num(x?.max_tilt, 0, 90, SPROUT_DEFAULT.tilt)
            }))
        } : {}),
        prop: a.like ? pick(String(a.like).toUpperCase(), PROPERTIES, "") : "", tag: a.tool === undefined ? null : tag
    });
    const shapes = (Array.isArray(a.shapes) ? a.shapes : []).map((s: unknown) => String(s).toUpperCase().replace(/[\s-]+/g, "_")).filter((s: string) => SHAPES.some(([, x]) => x === s));
    const faces = pick(a.faces, ["all", "sides", "column"] as const, "all");
    const paths: Record<string, string> = {};
    for (const [k, key] of [["#side", "side_texture"], ["#top", "top_texture"], ["#bottom", "bottom_texture"], ["#end", "end_texture"], ["#all", "texture"]]) if (text(a[key])) paths[k] = text(a[key]);
    return planSimple({ ...c, folder: text(a.folder) || "block", faces, paths, size: int(a.size, 16, 64, 16), shapes, random: !!a.random_rotate && !a.horizontal_axis, axis: !!a.horizontal_axis, prop, tag });
}

const ruinTool = {
    id: "ruin_block",
    name: "ruin_block",
    description: "Ruin Blocks API: build the Java registration code for a block (registry.simpleBlock / continuousCube / flatBlock / customModel / fence / thinFence / connectedModel / stackableModel / textureDoor / door / textureTrapdoor / trapdoor), list the textures it needs with exact paths and sizes, and optionally create the missing ones. simple, continuous, fence, thinfence, connected, stackable, texture doors and texture trapdoors also get a paintable 3D preview under the \"ruin blocks\" tree folder; model creates a real block model (models/<model>.json) with one starting box to edit, and connected / stackable create their part models the same way unless they already exist. With create, the code is also written into the mod (see write); otherwise paste it into the mod's registry. Then run ./gradlew :mod:runData. Blocks the mod already registers show up in the tree after File > Import Ruin Blocks.",
    projectTypes: [MOD_TYPE],
    properties: {
        kind: { type: "string", enum: ["simple", "continuous", "flat", "model", "fence", "thinfence", "connected", "stackable", "door", "trapdoor"], description: "simple = cube (+ stairs/slab/... shapes), continuous = connected cube with border and corner textures, flat = flat sheet or line pattern block, model = customModel with its own JSON model, fence = thick fence (pole + 2px panels), thinfence = fence with flat panels, connected = post + arms that join neighbours (sandbag wall, railing; a core model and a north arm model turned to all four sides), stackable = 1-4 items in one block, one model per count (ammo cans), door = two-block door that works like a vanilla door (hinge side, double doors, redstone); by default a texture door with the vanilla door shape (bottom and top textures plus a flat item texture), or with door_model, your own models. trapdoor = trapdoor that works like a vanilla trapdoor (top/bottom half, redstone, climbable over a ladder); by default the vanilla trapdoor shape with one texture, or with door_model, your own models." },
        id: { type: "string", description: "Block id, lowercase a-z 0-9 _." },
        en: { type: "string", description: "English name, default from the id." },
        ja: { type: "string", description: "Japanese name." },
        group: { type: "string", description: "Creative tab item group (the + folding header in the mod's tab), by id. If the mod does not register it yet, registry.creativeGroup(...).register() is written too." },
        group_en: { type: "string", description: "English name of a new group, default from the id." },
        group_ja: { type: "string", description: "Japanese name of a new group." },
        folder: { type: "string", description: "Texture folder, default block (flat: block/flat)." },
        like: { type: "string", enum: [...PROPERTIES, ...DOOR_PROPERTIES, ...TRAPDOOR_PROPERTIES].map(p => p.toLowerCase()), description: "Copy block properties from this vanilla block, default stone (fences in the form default to iron_block). door: iron_door (default) or oak_door only. trapdoor: iron_trapdoor (default) or oak_trapdoor only." },
        tool: { type: "string", enum: ["pickaxe", "axe", "shovel", "none"], description: "Mineable tag, default pickaxe (door with like=oak_door, trapdoor with like=oak_trapdoor: axe)." },
        faces: { type: "string", enum: ["all", "sides", "column"], description: "simple: all = one texture, sides = side/top/bottom, column = side + end (top and bottom share)." },
        texture: { type: "string", description: "simple faces=all, model, connected, stackable or trapdoor: texture path to use instead of <folder>/<id>; may be an existing texture. A texture trapdoor uses it like the vanilla trapdoor (the whole texture on top and bottom, the outer 3px rows on the edges)." },
        model: { type: "string", description: "model: model path without .json, default <folder>/<id>. If the project already has this model, it is kept as is (no new model or texture), and only the code is made. stackable: the count-1 model path; counts 2-4 add _2, _3, _4. Existing models are kept." },
        core_model: { type: "string", description: "connected: core (post) model path without .json, default <folder>/<id>_core." },
        north_model: { type: "string", description: "connected: north arm model path without .json, default <folder>/<id>_north; it is turned for east, south and west. If both models exist they are kept." },
        width: { type: "number", description: "connected: collision width in pixels (1-16), default 4. New part models are boxes this wide." },
        height: { type: "number", description: "connected: collision height in pixels, default 16." },
        link: { type: "string", description: "connected: connect group; blocks with the same group join. Default the id." },
        connects_to_solid: { type: "boolean", description: "connected: also join full solid blocks, default true." },
        start: { type: "string", enum: STARTS.map(([, x]) => x), description: "model: starting box, default cube. Non-cube also gets a matching collision box." },
        rotate: { type: "string", enum: ROTATES.map(([, x]) => x.toLowerCase()), description: "model: rotate type, default horizontal." },
        render: { type: "string", enum: LAYERS.map(([, x]) => x.toLowerCase()), description: "model: render layer, default solid." },
        pole_texture: { type: "string", description: "fence/thinfence: pole texture path (default <folder>/<id>_pole, 32x32)." },
        face_texture: { type: "string", description: "fence/thinfence: panel texture path (default <folder>/<id>_face; 32x32, thinfence 16x16)." },
        side_texture: { type: "string", description: "simple: side texture path (default <folder>/<id>_side)." },
        top_texture: { type: "string", description: "simple faces=sides: top texture path. door: upper half texture (default <folder>/<id>_top). A texture door's item texture is always item/<id> (16x16)." },
        door_model: { type: "string", description: "door: model path prefix of your own models, for example block/door/<id>. The mod must have <prefix>_" + DOOR_MODELS.join(", _") + " (north-facing, hinge on the west side, leaf at z 13-16 when closed); texture is the one texture they use (default <folder>/<id>). Only code (and a missing texture) is made; File > Import Ruin Blocks shows it later, using the _icon model for the preview. trapdoor: the same, with <prefix>_" + TRAPDOOR_MODELS.join(", _") + " (north-facing: hinge on the south edge, open leaf at z 13-16)." },
        obj: { type: "boolean", description: "door or trapdoor with door_model: the models are OBJ (.obj next to the model path), adds .useObj()." },
        sound: { type: "string", enum: ["iron", "wood"], description: "door and trapdoor: open and close sounds, default iron (wood with like=oak_door or oak_trapdoor)." },
        handle: { type: "boolean", description: "texture door: start the new Bottom and Top textures grey with a dark handle where they meet (x 11-12: Top rows 14-15, Bottom row 0; the game mirrors it for the other hinge), default true." },
        open_by_hand: { type: "boolean", description: "door and trapdoor: players can open it by hand, default true. Redstone always works." },
        bottom_texture: { type: "string", description: "simple faces=sides: bottom texture path. door: lower half texture (default <folder>/<id>_bottom)." },
        end_texture: { type: "string", description: "simple faces=column: top and bottom texture path." },
        size: { type: "number", description: "simple, model, connected, stackable, door and trapdoor: new texture size 16, 32 or 64 (default 16 for simple, door and trapdoor, else 32). A door's item texture is always 16." },
        shapes: { type: "array", items: { type: "string", enum: SHAPES.map(([, s]) => s.toLowerCase()) }, description: "simple: extra shapes." },
        random_rotate: { type: "boolean", description: "simple: random texture rotation per block." },
        horizontal_axis: { type: "boolean", description: "simple: cube, slab and stairs take a horizontal axis (X/Z) from the placing direction, and the top and bottom textures turn 90 degrees on X, so stripes follow the direction (stairs use their facing). Not with random_rotate." },
        border: { type: "number", description: "continuous: border thickness t in pixels, 2-6, default 4." },
        variants: { type: "number", description: "continuous: extra base texture variants, 0-4." },
        outline: { type: "boolean", description: "continuous: start the new textures with a grey base and a 1px dark outline, default true." },
        preview: { type: "string", enum: LAYOUTS.map(([, l]) => l), description: "continuous: preview layout, default wall." },
        mode: { type: "string", enum: ["sheet", "lines"], description: "flat: sheet, or line pattern (64x64 phases)." },
        blocks_w: { type: "number", description: "flat sheet: width in blocks 1-4." },
        blocks_h: { type: "number", description: "flat sheet: height in blocks 1-4." },
        count: { type: "number", description: "flat: number of sheets or phases 1-4, default 2. stackable: most items in one block 1-4, default 4." },
        family: { type: "string", description: "flat: family id." },
        level: { type: "number", description: "flat: family level 1-3." },
        oriented: { type: "boolean", description: "flat: oriented." },
        sharp_edges: { type: "boolean", description: "flat sheet: noEdgeMask." },
        emissive: { type: "boolean", description: "flat: emissive." },
        item_icon: { type: "boolean", description: "flat: separate 16x16 item texture, default true." },
        edge_mask: { type: "string", description: "flat sheet: edge mask texture path (soft edge shape), or \"none\" for sharp edges (same as sharp_edges). Default: the API's own mask." },
        connect_to: { type: "array", items: { type: "string", enum: ["ground", "ceiling", "wall"] }, description: "flat: surfaces whose edges count as joined and stay unblurred. Default [ground]." },
        sprouts: { type: "array", items: { type: "object", properties: { texture: { type: "string", description: "Texture path, default <folder>/sprout/<id>_<n>." }, per_face: { type: "number", description: "Average count per face, can be below 1. Default 0.5." }, min_scale: { type: "number", description: "Default 0.7." }, max_scale: { type: "number", description: "Default 1.0." }, max_tilt: { type: "number", description: "Degrees, default 0." } } }, description: "flat: small cross-shaped plants (grass tufts, flowers, moss, ivy leaves) growing out of the decal. Each gets a 16x16 texture and shows in the 3D preview." },
        create: { type: "boolean", description: "Create the missing textures (and the 3D preview, or the model for kind=model). Default false." },
        write: { type: "boolean", description: "With create: also write the code into the mod, between the lines \"// VMRM ruinblocks begin\" and \"// VMRM ruinblocks end\" of the file set in vmrm.json (ruinblocks.file) in the mod folder. A block with the same id there is replaced. Default true." }
    },
    required: ["kind", "id"],
    run: async (ctx: WorkspaceContext<unknown>, a: Record<string, any>) => {
        const data = ctx.data as { models?: { name: string }[] } | null;
        const plan = planFromArgs(a, ctx.services?.namespace ?? "", (data?.models ?? []).map(m => m?.name).filter((n): n is string => typeof n === "string"));
        const keep = "model" in plan && !plan.model.tree && plan.files.length === 0;
        if (!plan.ok) throw new Error("Use lowercase a-z, 0-9 and _ in the id, and valid folders and paths.");
        const services = ctx.services;
        const have = new Set(services?.textures?.() ?? []);
        let made: string[] = [];
        let preview = "";
        let mod = "";
        if (a.create) {
            if (!services?.createTextures) throw new Error("This project cannot create textures.");
            const id = idOf(a);
            let wrote: { synced: string, wrote: string } | null = null;
            if (a.write !== false) {
                if (!services.modFolder) mod = "\n\nMod: no mod folder linked";
                else try {
                    const r = await writeBlock(services.modFolder, [id], plan.code, groupOf({ group: text(a.group).toLowerCase().replace(/[^a-z0-9_]/g, ""), groupEn: text(a.group_en), groupJa: text(a.group_ja) }));
                    wrote = { synced: plan.code, wrote: id };
                    mod = `\n\nMod: wrote ${r.file}` + (r.group ? ` (registered creative group ${r.group})` : "") + (r.imported.length ? ` (added imports: ${r.imported.join(", ")})` : "") + (r.missing.length ? ` (the file needs imports: ${r.missing.join(", ")})` : "");
                } catch (e) {
                    if (e instanceof TakenError) throw new Error(`${errText(e)}. Nothing was created; use another id.`);
                    mod = `\n\nMod: not written. ${errText(e)}`;
                }
            }
            made = services.createTextures(plan.files.filter(f => !have.has(f.path)).map(f => ({ ...f, group: id })));
            if ("models" in plan) for (const m of plan.models ?? []) services.createModel?.(m);
            if (keep) preview = `\n\nModel: ${plan.model.name} exists, kept`;
            else if ("model" in plan && services.createModel) {
                const model = { ...plan.model, group: id, ...(wrote && plan.model.ext?.ruin ? { ext: { ...plan.model.ext, ruin: { ...(plan.model.ext?.ruin as object), ...wrote } } } : {}) };
                const doc = services.createModel(model);
                if (doc) {
                    ctx.open(doc);
                    preview = plan.model.tree ? `\n\nPreview: ruin blocks/${plan.model.name}` : `\n\nModel: ${plan.model.name}`;
                }
            }
        }
        const ns = services?.namespace ? services.namespace + ":" : "";
        const list = plan.files.map(f => `${ns}${f.path} ${f.w}x${f.h} ${made.includes(f.path) ? "created" : have.has(f.path) ? "exists" : "missing"}`);
        return `Textures:\n${list.join("\n")}\n\nCode:\n${plan.code}${preview}${mod}`;
    }
};

export default definePlugin({
    registerEvents(bus, pluginApi) {
        runtime.api = pluginApi;
        const pack = pluginApi.exports.get<PackExports>("vmrm.default", "pack");
        pack?.addModelExtra?.({
            id: "ruinblocks",
            match: m => !!ruinOf(m),
            Bar: RuinBar,
            Side: RuinSide
        });
        pack?.addPackCommands?.([{
            id: "ruinblocks-import", title: "Import Ruin Blocks", icon: importSvg, menu: "File",
            enabled: ctx => !!(ctx.data as Pack | null)?.mod?.folder,
            run: ctx => importBlocks(ctx)
        }]);
        bus.on("addNewItems", ({ context }) => {
            context.register({ id: "blocks", title: "Ruin Blocks", icon: cubesSvg, projectTypes: [MOD_TYPE], Form: RuinForm });
        });
        bus.on("addAiTools", ({ context }) => {
            context.register(ruinTool);
        });
    }
});
