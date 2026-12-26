import { useContext, useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";
import type { Command, DocumentProps, NewModelSpec, NewTextureSpec, OptionValue, ProjectFill, ProjectOption, ProjectType, TreeActions, TreeMenuItem, TreeNode, WorkspaceContext } from "vmrm-sdk";
import plusSvg from "@fortawesome/fontawesome-free/svgs/solid/plus.svg";
import gearSvg from "@fortawesome/fontawesome-free/svgs/solid/gear.svg";
import zipSvg from "@fortawesome/fontawesome-free/svgs/solid/file-zipper.svg";
import folderSvg from "@fortawesome/fontawesome-free/svgs/solid/folder-open.svg";
import liveSvg from "@fortawesome/fontawesome-free/svgs/solid/tower-broadcast.svg";
import { compositeLayers, DEFAULT_ANIM, frameLayers, newLayer, normalize, syncFrame, texturePng, textureUrl, uid, type Texture } from "./layers";
import { findLight } from "./light";
import { CanvasDoc, undoTexture } from "./CanvasDoc";
import { ModelBar, ModelDoc, ViewOptions } from "./ModelDoc";
import { parseModel, type ModelEntry } from "./models";
import { bindByName, modelEdited, prepareModel, readLooseModel, readModModels, sourceKey } from "./modelImport";
import { selectCommands } from "./selectCommands";
import { emitView, type ViewCommand } from "./modelState";
import { bedrockPackTextures, bedrockVanillaTextures, fillBedrock, fillPack, generateIcon, iconTexture, packTextures, vanillaTextures } from "./packImport";
import { atlasFiles, BEDROCK_FOLDERS, encodeTga, bedrockVersions, manifestJson, migrateBedrock, newIds, type BedrockIds } from "./bedrock";
import { contentHash, isCut, markTemplate } from "./template";
import { askDialog } from "./dialog";
import { migratePack } from "./migrate";
import { docTextureId, findModel, MODEL_PREFIX, topSeq } from "./texture";
import { undoModel } from "./ModelDoc";
import { bright, svgs } from "./icons";
import { imagePanels, imageSettings, imageSurfaces, PaintKeys, TextureKeys } from "./panels";
import { cycle, DocFocus, docQuery, KeyActions } from "./actions";
import { animatedFrames, animationFormat, mcmeta } from "./anim";
import { clearHistory, history } from "./runtime";
import { Icon, IconButton, SvgIcon } from "./icons";
import { api } from "./runtime";
import { entryBytes, readZip, zip, type ZipItem } from "./zip";
import { findParticle, lookJson, particleFile, particleIcon, PARTICLE_PREFIX, type ParticleEntry } from "./particles";
import { BarSlot, newCommandEntry, newLookEntry, ParticleDoc, undoParticle } from "./ParticleDoc";
import { codeOptions, newSpecEntry, ParticlePackage, specFiles } from "./SpecDoc";
import { newFxEntry } from "./FxDoc";
import { bedrockParticleFiles } from "./fxExport";
import { TEMPLATES } from "./fxTemplates";
import { identifier, renameEffectRefs } from "./fxModel";
import { limitNotice, LOADER_NAMES, modLimits, scanMod, type ModInfo } from "./modProject";
import { hasFolder, JAVA_VERSIONS, loadAtlases, onAtlases, packFormat, packMeta, particleCommands, particleLooks, textureFolder } from "./versions";
import { readFolderTextures, readTextureFile } from "./textureImport";
import { hookLines } from "./particleSpec";
import { MODRINTH, ModrinthDoc } from "./modrinth";
import { canvasView, emitFit } from "./canvasView";
import { aiTools } from "./aiTools";
import { editTools } from "./aiEdit";
import { addDiskNodes, DISK, DISK_DIR, DISK_MODEL, DiskDoc, diskTitle, rescanDisk, watchDisk } from "./modDisk";
import { GradlePane } from "./gradlePane";
import { loadParents, setParentSource } from "./modelParents";
import { diskModelFor, linkedModels, modelsForTexture, refreshGuessIndex, texturesForModel, texturesForRefs, type ModelCandidate } from "./modelGuess";
import { L } from "./i18n";
import { describeRef, REF, RefButton, RefDoc, type RefWindow } from "./refImages";

export type PackKind = "resourcepack" | "forge-mod" | (string & {});

export type PackData = {
    kind: PackKind,
    unsaved?: boolean,
    projectIcon?: string,
    version: string,
    format: number,
    description: string,
    namespace: string,
    icon: string | null,
    textures: Texture[],
    models?: ModelEntry[],
    particles?: ParticleEntry[],
    folders?: string[],
    modelFolders?: string[],
    code?: { lang: "java" | "kotlin", pkg: string },
    particlePkg?: string,
    codeFiles?: string[],
    codeKey?: string,
    bedrock?: BedrockIds,
    live?: boolean,
    liveRoot?: string,
    zipFile?: { path: string, backup?: string, keys?: Record<string, string> },
    mod?: ModInfo,
    refs?: RefWindow[]
};

const PATH = /^[a-z0-9_.-]+(\/[a-z0-9_.-]+)*$/;
const BEDROCK = "bedrock-pack";
const MOD_ID = "[a-z][a-z0-9_]{1,63}";
const FOLDERS: Record<string, string[]> = {
    "resourcepack": ["block", "item", "entity", "painting", "particle", "mob_effect", "gui", "environment", "misc", "models/armor"],
    "forge-mod": ["block", "item", "entity", "particle", "gui", "models/armor"],
    [BEDROCK]: BEDROCK_FOLDERS
};

export type TextureKind = {
    root: string,
    leafIcon?: (t: Texture, url: string) => string,
    Extra?: ComponentType<{ textures: Texture[], setData?: WorkspaceContext<PackData>["setData"] }>,
    noPath?: boolean
};

const customKinds = new Map<string, TextureKind>([[BEDROCK, { root: "textures" }]]);

function texRoot(data: PackData) {
    return customKinds.get(data.kind)?.root ?? `assets/${data.namespace}/textures`;
}

function baseFolders(data: PackData) {
    return (FOLDERS[data.kind] ?? []).filter(f => hasFolder(data.version, f)).map(f => textureFolder(data.version, f));
}
const SIZES = ["4", "8", "16", "32", "64", "128", "64x32"];
const MAX_SIZE = 1024;
const FRAME_COUNTS = ["2", "4", "8", "16"];
const SETTINGS = "settings";
const NEW = "new";

const PACK_ICON = `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="14" height="14" fill="#6b4421"/><rect x="1" y="1" width="14" height="5" fill="#5d9c3a"/><rect x="3" y="3" width="3" height="2" fill="#79c05a"/><rect x="9" y="2" width="4" height="2" fill="#79c05a"/><rect x="4" y="9" width="2" height="2" fill="#8b5a2b"/><rect x="10" y="11" width="3" height="2" fill="#8b5a2b"/></svg>`;
const MOD_ICON = `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="14" height="14" fill="#3c3f46"/><rect x="3" y="3" width="10" height="10" fill="#e0a030"/><rect x="5" y="5" width="6" height="6" fill="#3c3f46"/><rect x="7" y="7" width="2" height="2" fill="#e0a030"/></svg>`;

function thumb(t: Texture) {
    return textureUrl(normalize(t));
}

function base(path: string) {
    return path.split("/").pop()!;
}

function fileName(name: string) {
    return name.replace(/[\\/:*?"<>|]+/g, "_").trim() || "pack";
}

function explorer(data: PackData): TreeNode[] {
    const root: TreeNode[] = [];
    const cube = bright(svgs.cube);
    const custom = customKinds.get(data.kind);
    const prefix = custom ? custom.root : `assets/${data.namespace}/textures`;
    const folders = new Map<string, TreeNode>();
    function folder(path: string): TreeNode[] {
        if (!path) return root;
        const existing = folders.get(path);
        if (existing) return existing.children!;
        const i = path.lastIndexOf("/");
        const parent = folder(i < 0 ? "" : path.slice(0, i));
        const node: TreeNode = { id: "dir:" + path, name: path.slice(i + 1), children: [] };
        parent.push(node);
        folders.set(path, node);
        return node.children!;
    }
    if (data.kind === "resourcepack") {
        root.push({ id: "pack.mcmeta", name: "pack.mcmeta", doc: SETTINGS });
        const icon = data.textures.find(t => t.id === data.icon);
        if (icon) root.push({ id: "pack.png", name: "pack.png", icon: thumb(icon), doc: icon.id });
    }
    if (data.kind === BEDROCK) {
        root.push({ id: "manifest.json", name: "manifest.json", doc: SETTINGS });
        const icon = data.textures.find(t => t.id === data.icon);
        if (icon) root.push({ id: "pack_icon.png", name: "pack_icon.png", icon: thumb(icon), doc: icon.id });
    }
    folder(prefix);
    for (const f of data.folders ?? []) folder(prefix + "/" + f);
    const modelById = new Map((data.models ?? []).map(m => [m.id, m]));
    const groups = textureGroups(data);
    const sorted = [...data.textures].filter(t => !t.iconOnly).sort((a, b) => a.path.localeCompare(b.path));
    const dirOf = (t: Texture) => { const i = t.path.lastIndexOf("/"); return i < 0 ? "" : t.path.slice(0, i); };
    const groupId = (t: Texture) => { const g = groups.get(t.id); return g ? TEX_GROUP + g.key + "|" + dirOf(t) : null; };
    const groupSize = new Map<string, number>();
    for (const t of sorted) { const id = groupId(t); if (id) groupSize.set(id, (groupSize.get(id) ?? 0) + 1); }
    const groupNodes = new Map<string, TreeNode>();
    for (const t of sorted) {
        const i = t.path.lastIndexOf("/");
        const node: TreeNode = { id: t.id, name: base(t.path) + ".png", icon: custom?.leafIcon ? custom.leafIcon(t, thumb(t)) : thumb(t), ...(isCut(t) ? { tone: "danger" as const } : {}) };
        const links = linkedModels(t).map(id => modelById.get(id)).filter((m): m is ModelEntry => !!m);
        if (links.length) {
            node.doc = t.id;
            node.children = links.map(linked => {
                const id = TEX_MODEL + t.id + ":" + linked.id;
                return { id, name: linked.name.split("/").pop()!, icon: cube, doc: linked.bind[linked.slot] === t.id ? MODEL_PREFIX + linked.id : id };
            });
        }
        const gid = groupId(t);
        const g = groups.get(t.id);
        if (gid && g && (g.model || groupSize.get(gid)! > 1)) {
            let gnode = groupNodes.get(gid);
            if (!gnode) {
                gnode = { id: gid, name: g.name, icon: bright(g.model ? svgs.cube : svgs.layers), children: [], ...(g.model ? { doc: MODEL_PREFIX + g.model.id } : {}) };
                groupNodes.set(gid, gnode);
                folder(prefix + (i < 0 ? "" : "/" + t.path.slice(0, i))).push(gnode);
            }
            gnode.children!.push(node);
            continue;
        }
        folder(prefix + (i < 0 ? "" : "/" + t.path.slice(0, i))).push(node);
    }
    const sortTree = (nodes: TreeNode[]) => {
        const dir = (n: TreeNode) => Number(!!n.children && !n.doc);
        nodes.sort((a, b) => dir(b) - dir(a) || 0);
        nodes.forEach(n => n.children && sortTree(n.children));
    };
    const modelRoot: TreeNode = { id: MODELS_DIR, name: "models", children: [] };
    const modelDirs = new Map<string, TreeNode>();
    function modelDir(path: string): TreeNode[] {
        if (!path) return modelRoot.children!;
        const hit = modelDirs.get(path);
        if (hit) return hit.children!;
        const i = path.lastIndexOf("/");
        const parent = modelDir(i < 0 ? "" : path.slice(0, i));
        const node: TreeNode = { id: MODEL_DIR + path, name: path.slice(i + 1), children: [] };
        parent.push(node);
        modelDirs.set(path, node);
        return node.children!;
    }
    for (const f of data.modelFolders ?? []) modelDir(f);
    const trees = new Map<string, TreeNode>();
    for (const m of [...(data.models ?? [])].sort((a, b) => a.name.localeCompare(b.name))) {
        if (m.loose) continue;
        if (m.tree) {
            let node = trees.get(m.tree);
            if (!node) {
                node = { id: TREE_DIR + m.tree, name: m.tree, children: [] };
                trees.set(m.tree, node);
                root.push(node);
            }
            node.children!.push({ id: MODEL_PREFIX + m.id, name: m.name, icon: cube });
            continue;
        }
        const i = m.name.lastIndexOf("/");
        modelDir(i < 0 ? "" : m.name.slice(0, i)).push({ id: MODEL_PREFIX + m.id, name: m.name.slice(i + 1), icon: cube });
    }
    if (!custom) folder(`assets/${data.namespace}`).push(modelRoot);
    else if (data.kind !== BEDROCK && modelRoot.children!.length) root.push(modelRoot);
    const particles = data.particles ?? [];
    if (particles.length) {
        const children = [...particles].sort((a, b) => particleFile(a).localeCompare(particleFile(b))).map(e => ({ id: PARTICLE_PREFIX + e.id, name: particleFile(e), icon: bright(svgs[particleIcon(e)]) }));
        root.push({ id: "dir:particles", name: "particles", children });
    }
    addDiskNodes(data, root, folder, n => n.id.startsWith(TREE_DIR));
    sortTree(root);
    return root;
}

const MODELS_DIR = "dir:models";
const TEX_MODEL = "tmodel:";

function texModelIds(id: string) {
    const [tex, model] = id.slice(TEX_MODEL.length).split(":");
    return { tex, model };
}
const MODEL_DIR = "mdir:";
const TREE_DIR = "vdir:";
const TEX_GROUP = "tgroup:";

type TexGroup = { key: string, name: string, model?: ModelEntry };

const groupKeyOf = (m: ModelEntry) => m.group ?? "m:" + m.id;

function ownedTextures(data: PackData, m: ModelEntry): Texture[] {
    if (!m.tree) return [];
    if (m.group) return data.textures.filter(t => t.group === m.group);
    const bound = new Set(Object.values(m.bind).filter(Boolean));
    return data.textures.filter(t => !t.group && bound.has(t.id) && base(t.path).startsWith(m.name));
}

function textureGroups(data: PackData) {
    const out = new Map<string, TexGroup>();
    for (const m of data.models ?? []) {
        if (!m.tree) continue;
        const g = { key: groupKeyOf(m), name: m.name, model: m };
        for (const t of ownedTextures(data, m)) out.set(t.id, g);
    }
    for (const t of data.textures) if (t.group && !out.has(t.id)) out.set(t.id, { key: t.group, name: t.group });
    return out;
}

function groupParts(data: PackData, key: string) {
    const groups = textureGroups(data);
    return {
        textures: data.textures.filter(t => groups.get(t.id)?.key === key),
        models: (data.models ?? []).filter(m => m.tree && groupKeyOf(m) === key)
    };
}

function removeParts(ctx: { close: (id: string) => void, setData: WorkspaceContext<PackData>["setData"] }, textures: Texture[], models: ModelEntry[]) {
    const tex = new Set(textures.map(t => t.id)), mod = new Set(models.map(m => m.id));
    for (const id of tex) ctx.close(id);
    for (const id of mod) ctx.close(MODEL_PREFIX + id);
    ctx.setData(d => ({
        ...d,
        icon: d.icon && tex.has(d.icon) ? null : d.icon,
        projectIcon: d.projectIcon && tex.has(d.projectIcon) ? undefined : d.projectIcon,
        textures: d.textures.filter(t => !tex.has(t.id)),
        models: (d.models ?? []).filter(m => !mod.has(m.id))
    }));
}

function removeModel(ctx: { close: (id: string) => void, setData: WorkspaceContext<PackData>["setData"] }, data: PackData, model: ModelEntry) {
    if (!model.tree) return removeParts(ctx, [], [model]);
    const parts = groupParts(data, groupKeyOf(model));
    removeParts(ctx, parts.textures, parts.models.some(m => m.id === model.id) ? parts.models : [...parts.models, model]);
}

function groupOfNode(id: string) {
    if (!id.startsWith(TEX_GROUP)) return null;
    const rest = id.slice(TEX_GROUP.length), i = rest.lastIndexOf("|");
    return { key: rest.slice(0, i), dir: rest.slice(i + 1) };
}
const NAME = /^[a-z0-9_.-]+$/;

function texturePrefix(data: PackData) {
    const custom = customKinds.get(data.kind);
    return custom ? "dir:" + custom.root : `dir:assets/${data.namespace}/textures`;
}

function textureDirOf(data: PackData, id: string) {
    const p = texturePrefix(data);
    if (id === p) return "";
    return id.startsWith(p + "/") ? id.slice(p.length + 1) : null;
}

function modelDirOf(id: string) {
    if (id === MODELS_DIR) return "";
    return id.startsWith(MODEL_DIR) ? id.slice(MODEL_DIR.length) : null;
}

const join = (dir: string, name: string) => dir ? dir + "/" + name : name;

function uniqueName(taken: (name: string) => boolean, base: string) {
    let name = base;
    for (let n = 2; taken(name); n++) name = base + "_" + n;
    return name;
}

function diskPath(data: PackData, node: TreeNode | null): string | null {
    const mod = data.mod;
    if (!mod || customKinds.has(data.kind)) return null;
    const assets = `${mod.resources}assets/${data.namespace}`;
    if (!node) return "";
    if (node.id.startsWith(DISK)) return node.id.slice(DISK.length);
    if (node.id.startsWith(DISK_DIR)) return node.id.slice(DISK_DIR.length);
    const tdir = textureDirOf(data, node.id);
    if (tdir !== null) return `${assets}/textures` + (tdir ? "/" + tdir : "");
    const mdir = modelDirOf(node.id);
    if (mdir !== null) return `${assets}/models` + (mdir ? "/" + mdir : "");
    const tex = data.textures.find(t => t.id === node.id);
    if (tex) return `${assets}/textures/${tex.path}.png`;
    const model = findModel(data, node.id);
    if (model) {
        const i = model.name.lastIndexOf("/");
        return model.file ?? `${assets}/models` + (i < 0 ? "" : "/" + model.name.slice(0, i));
    }
    if (node.id.startsWith("dir:")) return mod.resources + node.id.slice(4);
    return null;
}

function linkTexModel(ctx: WorkspaceContext<PackData>, texId: string, modelId: string) {
    ctx.setData(d => ({
        ...d,
        textures: d.textures.map(t => t.id !== texId || linkedModels(t).includes(modelId) ? t : { ...t, models: [...(t.models ?? []), modelId] })
    }));
}

function unlinkTexModel(ctx: WorkspaceContext<PackData>, texId: string, modelId: string) {
    ctx.setData(d => ({
        ...d,
        textures: d.textures.map(t => {
            if (t.id !== texId) return t;
            const models = (t.models ?? []).filter(x => x !== modelId);
            return { ...t, model: t.model === modelId ? undefined : t.model, models: models.length ? models : undefined };
        })
    }));
}

function guessMenu(ctx: WorkspaceContext<PackData>, orig: TreeNode, node: TreeNode): TreeMenuItem[] {
    const data = ctx.data;
    const fail = (e: unknown) => api().notify(e instanceof Error ? e.message : String(e), "error");
    const tex = data.textures.find(t => t.id === node.id);
    if (tex) {
        const { ready, list } = modelsForTexture(data, tex);
        const linked = new Set(linkedModels(tex));
        const on = (c: ModelCandidate) => !!c.modelId && linked.has(c.modelId);
        const add = (c: ModelCandidate) => {
            if (c.modelId) linkTexModel(ctx, tex.id, c.modelId);
            else if (c.file) openLoose(ctx, c.file).then(id => linkTexModel(ctx, tex.id, id), fail);
        };
        const toggle = (c: ModelCandidate) => () => { if (on(c)) unlinkTexModel(ctx, tex.id, c.modelId!); else add(c); };
        if (!list.length) return [{ label: ready ? L("No Model Candidates") : L("Finding Models…"), disabled: true, run: () => { } }];
        if (list.length === 1) return [{ label: L("Show Model: {name}", { name: list[0].name }), checked: on(list[0]), run: toggle(list[0]) }];
        return [
            { label: L("{n} Model Candidates", { n: list.length }), disabled: true, run: () => { } },
            ...list.slice(0, 16).map((c): TreeMenuItem => ({ label: c.name, checked: on(c), run: toggle(c) })),
            { label: L("Show All"), disabled: list.every(on), run: () => list.filter(c => !on(c)).forEach(add) }
        ];
    }
    let cands: Texture[] | null = null;
    let on: (t: Texture) => boolean = () => false;
    let toggle: (t: Texture) => void = () => { };
    const model = findModel(data, node.id);
    if (model) {
        cands = texturesForModel(data, model);
        on = t => linkedModels(t).includes(model.id);
        toggle = t => on(t) ? unlinkTexModel(ctx, t.id, model.id) : linkTexModel(ctx, t.id, model.id);
    } else if (orig.id.startsWith(DISK) && /\.json$/i.test(orig.id)) {
        const file = orig.id.slice(DISK.length);
        const disk = diskModelFor(data, file);
        if (!disk) return [];
        const have = (data.models ?? []).find(m => m.file === file);
        cands = texturesForRefs(data, disk.refs, have ? Object.values(have.bind) : []);
        on = t => !!have && linkedModels(t).includes(have.id);
        toggle = t => {
            if (have && on(t)) unlinkTexModel(ctx, t.id, have.id);
            else openLoose(ctx, file).then(id => linkTexModel(ctx, t.id, id), fail);
        };
    }
    if (!cands) return [];
    if (!cands.length) return [{ label: L("No Texture Candidates"), disabled: true, run: () => { } }];
    const rows = cands.slice(0, 16).map((t): TreeMenuItem => ({ label: L("Show Under {name}", { name: base(t.path) + ".png" }), checked: on(t), run: () => toggle(t) }));
    return cands.length > 1 ? [{ label: L("{n} Texture Candidates", { n: cands.length }), disabled: true, run: () => { } }, ...rows] : rows;
}

function treeMenu(ctx: WorkspaceContext<PackData>, node: TreeNode | null, actions: TreeActions): TreeMenuItem[] {
    const orig = node;
    if (node?.id.startsWith(TEX_MODEL)) node = { ...node, id: MODEL_PREFIX + texModelIds(node.id).model };
    const items = baseMenu(ctx, node, actions);
    const guess = node && orig ? guessMenu(ctx, orig, node) : [];
    if (guess.length) items.push(...(items.length ? [{ separator: true } as TreeMenuItem] : []), ...guess);
    if (node && (node.id.startsWith(TREE_DIR) || node.id.startsWith(TEX_GROUP) || findModel(ctx.data, node.id)?.tree)) return items;
    const path = diskPath(ctx.data, node);
    const folder = ctx.data.mod?.folder;
    const fail = (e: unknown) => api().notify(e instanceof Error ? e.message : String(e), "error");
    const reveal: TreeMenuItem = path !== null && folder
        ? { label: "Open in Explorer", key: "reveal", run: () => { api().files.reveal(folder, path).catch(fail); } }
        : { label: "Open in Explorer", key: "reveal", run: () => { revealCopy(ctx, node).catch(fail); } };
    return items.length ? [...items, { separator: true }, reveal] : [reveal];
}

async function revealCopy(ctx: WorkspaceContext<PackData>, node: TreeNode | null) {
    const data = ctx.data;
    const custom = customKinds.get(data.kind);
    const loose = !!custom && data.kind !== BEDROCK;
    const modelBase = loose ? "models" : `assets/${data.namespace}/models`;
    const texFiles = async (t: Texture): Promise<OutFile[]> => loose ? [{ path: `${custom!.root}/${t.path}.png`, data: await texturePng(syncFrame(normalize(t)), [0]) }] : textureOutput(data, t);
    const many = async (list: Texture[]) => (await Promise.all(list.filter(t => !t.iconOnly).map(texFiles))).flat();
    const modelFile = (m: ModelEntry): OutFile => ({ path: modelBase + "/" + m.name, data: m.source });
    let files: OutFile[] = [];
    let target = "";
    const tex = node && data.textures.find(t => t.id === node.id);
    const tdir = node ? textureDirOf(data, node.id) : null;
    const mdir = node ? modelDirOf(node.id) : null;
    const model = node ? findModel(data, node.id) : undefined;
    if (!node) {
        files = loose ? await many(data.textures) : await packFiles(data, undefined, ctx.project.name);
        files.push(...(data.models ?? []).filter(m => !m.tree).map(modelFile));
    } else if (tex) {
        files = await texFiles(tex);
        target = files[0]?.path ?? "";
    } else if (tdir !== null) {
        files = await many(data.textures.filter(t => !tdir || t.path.startsWith(tdir + "/")));
        target = texturePrefix(data).slice(4) + (tdir ? "/" + tdir : "");
    } else if (mdir !== null) {
        files = (data.models ?? []).filter(m => !m.tree && (!mdir || m.name.startsWith(mdir + "/"))).map(modelFile);
        target = modelBase + (mdir ? "/" + mdir : "");
    } else if (model) {
        files = [modelFile(model)];
        target = files[0].path;
    } else {
        files = loose ? [] : await packFiles(data, new Set(data.textures.map(t => t.id)), ctx.project.name);
        target = files.find(f => f.path === node.name)?.path ?? "";
    }
    const folder = await api().files.workFolder(ctx.project.id.replace(/[^\w-]/g, "").slice(0, 64) || "project", !node);
    if (files.length) await api().files.writeFiles(folder, files);
    await api().files.reveal(folder, target);
}

function baseMenu(ctx: WorkspaceContext<PackData>, node: TreeNode | null, actions: TreeActions): TreeMenuItem[] {
    const data = ctx.data;
    const newHere = (dir: string) => {
        ctx.shared.set("img.newFolder", dir);
        ctx.open(NEW);
    };
    const newFolder = (dir: string) => {
        const name = uniqueName(n => (data.folders ?? []).includes(join(dir, n)) || data.textures.some(t => t.path.startsWith(join(dir, n) + "/")), "new_folder");
        ctx.setData(d => ({ ...d, folders: [...(d.folders ?? []), join(dir, name)] }));
        actions.rename(texturePrefix(data) + "/" + join(dir, name));
    };
    const newModelFolder = (dir: string) => {
        const name = uniqueName(n => (data.modelFolders ?? []).includes(join(dir, n)) || (data.models ?? []).some(m => m.name.startsWith(join(dir, n) + "/")), "new_folder");
        ctx.setData(d => ({ ...d, modelFolders: [...(d.modelFolders ?? []), join(dir, name)] }));
        actions.rename(MODEL_DIR + join(dir, name));
    };
    if (!node) return [
        { label: "New", key: "new", run: () => ctx.open(NEW) },
        { label: "New Folder", key: "newFolder", run: () => newFolder("") }
    ];
    const tdir = textureDirOf(data, node.id);
    if (tdir !== null) {
        const empty = !data.textures.some(t => t.path.startsWith(tdir + "/"));
        return [
            { label: "New Texture", key: "new", run: () => newHere(tdir) },
            { label: "New Folder", key: "newFolder", run: () => newFolder(tdir) },
            { separator: true },
            { label: "Rename", key: "rename", disabled: !tdir, run: () => actions.rename(node.id) },
            { label: "Delete Folder", key: "delete", disabled: !tdir || !empty, run: () => ctx.setData(d => ({ ...d, folders: (d.folders ?? []).filter(f => f !== tdir && !f.startsWith(tdir + "/")) })) }
        ];
    }
    const mdir = modelDirOf(node.id);
    if (mdir !== null) {
        const empty = !(data.models ?? []).some(m => m.name.startsWith(mdir + "/"));
        return [
            { label: "Import Model", key: "import", run: () => importModel(ctx, mdir) },
            { label: "New Folder", key: "newFolder", run: () => newModelFolder(mdir) },
            { separator: true },
            { label: "Rename", key: "rename", disabled: !mdir, run: () => actions.rename(node.id) },
            { label: "Delete Folder", key: "delete", disabled: !mdir || !empty, run: () => ctx.setData(d => ({ ...d, modelFolders: (d.modelFolders ?? []).filter(f => f !== mdir && !f.startsWith(mdir + "/")) })) }
        ];
    }
    const group = groupOfNode(node.id);
    if (group) {
        const parts = groupParts(data, group.key);
        const model = parts.models[0];
        return [
            ...(model ? [{ label: "Open", key: "open" as const, run: () => ctx.open(MODEL_PREFIX + model.id) }] : []),
            { separator: true },
            { label: "Delete", key: "delete", run: () => removeParts(ctx, parts.textures, parts.models) }
        ];
    }
    const tex = data.textures.find(t => t.id === node.id);
    if (tex) return [
        { label: "Open", key: "open", run: () => ctx.open(tex.id) },
        { label: "Rename", key: "rename", run: () => actions.rename(node.id) },
        { label: "Duplicate", key: "duplicate", run: () => {
            const path = uniqueName(p => data.textures.some(t => t.path === p), tex.path + "_copy");
            const copy = { ...tex, id: uid(), path, synced: undefined, group: undefined };
            ctx.setData(d => ({ ...d, textures: [...d.textures, copy] }));
            ctx.open(copy.id);
        } },
        { label: data.projectIcon === tex.id ? L("Clear Project Icon") : L("Set As Project Icon"), run: () => ctx.setData(d => ({ ...d, projectIcon: d.projectIcon === tex.id ? undefined : tex.id })) },
        ...customKinds.has(data.kind) && data.kind !== BEDROCK ? [] : [{ label: tex.cut ? L("Unmark Exclude") : L("Mark Exclude"), run: () => ctx.setData(d => ({ ...d, textures: d.textures.map(t => t.id === tex.id ? { ...t, cut: !t.cut || undefined } : t) })) }],
        { separator: true },
        { label: "Delete", key: "delete", run: () => { ctx.close(tex.id); ctx.setData(d => ({ ...d, icon: d.icon === tex.id ? null : d.icon, projectIcon: d.projectIcon === tex.id ? undefined : d.projectIcon, textures: d.textures.filter(t => t.id !== tex.id) })); } }
    ];
    const model = findModel(data, node.id);
    if (model) return [
        { label: "Open", key: "open", run: () => ctx.open(node.id) },
        { label: "Rename", key: "rename", run: () => actions.rename(node.id) },
        { separator: true },
        { label: "Delete", key: "delete", run: () => removeModel(ctx, data, model) }
    ];
    if (findParticle(data, node.id)) return [
        { label: "Open", key: "open", run: () => ctx.open(node.id) },
        { separator: true },
        { label: "Delete", key: "delete", run: () => { ctx.close(node.id); ctx.setData(d => ({ ...d, particles: (d.particles ?? []).filter(e => PARTICLE_PREFIX + e.id !== node.id) })); } }
    ];
    return [];
}

function renameNode(ctx: WorkspaceContext<PackData>, node: TreeNode, name: string): string | void {
    const data = ctx.data;
    const tdir = textureDirOf(data, node.id);
    if (tdir !== null) {
        if (!tdir || !NAME.test(name)) return L("Use lowercase letters, numbers, _ - and . only.");
        const i = tdir.lastIndexOf("/");
        const next = join(i < 0 ? "" : tdir.slice(0, i), name);
        if ((data.folders ?? []).includes(next) || data.textures.some(t => t.path.startsWith(next + "/"))) return L("A folder with that name already exists.");
        const move = (p: string) => p === tdir ? next : p.startsWith(tdir + "/") ? next + p.slice(tdir.length) : p;
        ctx.setData(d => ({ ...d, folders: (d.folders ?? []).map(move), textures: d.textures.map(t => t.path.startsWith(tdir + "/") ? { ...t, path: move(t.path) } : t) }));
        return;
    }
    const mdir = modelDirOf(node.id);
    if (mdir !== null) {
        if (!mdir || !NAME.test(name)) return L("Use lowercase letters, numbers, _ - and . only.");
        const i = mdir.lastIndexOf("/");
        const next = join(i < 0 ? "" : mdir.slice(0, i), name);
        if ((data.modelFolders ?? []).includes(next)) return L("A folder with that name already exists.");
        const move = (p: string) => p === mdir ? next : p.startsWith(mdir + "/") ? next + p.slice(mdir.length) : p;
        ctx.setData(d => ({ ...d, modelFolders: (d.modelFolders ?? []).map(move), models: (d.models ?? []).map(m => m.name.startsWith(mdir + "/") ? { ...m, name: move(m.name) } : m) }));
        return;
    }
    const tex = data.textures.find(t => t.id === node.id);
    if (tex) {
        const bare = name.replace(/\.png$/i, "").toLowerCase();
        if (!NAME.test(bare)) return L("Use lowercase letters, numbers, _ - and . only.");
        const i = tex.path.lastIndexOf("/");
        const path = join(i < 0 ? "" : tex.path.slice(0, i), bare);
        if (data.textures.some(t => t.id !== tex.id && t.path === path)) return L("A texture with that name already exists.");
        ctx.setData(d => ({ ...d, textures: d.textures.map(t => t.id === tex.id ? { ...t, path } : t) }));
        return;
    }
    const model = findModel(data, node.id);
    if (model) {
        if (/[\\/:*?"<>|]/.test(name)) return "The name cannot contain / \\ : * ? \" < > |.";
        const i = model.name.lastIndexOf("/");
        const full = join(i < 0 ? "" : model.name.slice(0, i), name);
        ctx.setData(d => ({ ...d, models: (d.models ?? []).map(m => m.id === model.id ? { ...m, name: full } : m) }));
    }
}

const lastOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
const parentOf = (p: string) => { const i = p.lastIndexOf("/"); return i < 0 ? "" : p.slice(0, i); };

function moveNode(ctx: WorkspaceContext<PackData>, node: TreeNode, target: TreeNode | null): string | void {
    const data = ctx.data;
    const onTex = target ? data.textures.find(t => t.id === target.id) : undefined;
    const onGroup = target ? groupOfNode(target.id) : null;
    const tdirTo = onTex ? parentOf(onTex.path) : onGroup ? onGroup.dir : target ? textureDirOf(data, target.id) : "";
    const moving = groupOfNode(node.id);
    if (moving) {
        if (tdirTo === null) return L("Textures can only go into texture folders.");
        if (moving.dir === tdirTo) return;
        const list = groupParts(data, moving.key).textures.filter(t => parentOf(t.path) === moving.dir);
        const next = new Map(list.map(t => [t.id, join(tdirTo, lastOf(t.path))]));
        if (data.textures.some(t => !next.has(t.id) && [...next.values()].includes(t.path))) return L("A texture with that name already exists.");
        ctx.setData(d => ({ ...d, textures: d.textures.map(t => next.has(t.id) ? { ...t, path: next.get(t.id)! } : t) }));
        return;
    }
    const mdirTo = target ? modelDirOf(target.id) : null;
    const tex = data.textures.find(t => t.id === node.id && !t.iconOnly);
    if (tex) {
        if (tdirTo === null) return L("Textures can only go into texture folders.");
        if (parentOf(tex.path) === tdirTo) return;
        const path = join(tdirTo, lastOf(tex.path));
        if (data.textures.some(t => t.id !== tex.id && t.path === path)) return L("A texture with that name already exists.");
        ctx.setData(d => ({ ...d, textures: d.textures.map(t => t.id === tex.id ? { ...t, path } : t) }));
        return;
    }
    const tdir = textureDirOf(data, node.id);
    if (tdir) {
        if (tdirTo === null) return L("Texture folders can only go into texture folders.");
        if (tdirTo === tdir || tdirTo.startsWith(tdir + "/")) return L("A folder cannot go into itself.");
        if (parentOf(tdir) === tdirTo) return;
        const next = join(tdirTo, lastOf(tdir));
        if ((data.folders ?? []).includes(next) || data.textures.some(t => t.path.startsWith(next + "/"))) return L("A folder with that name already exists.");
        const move = (p: string) => p === tdir ? next : p.startsWith(tdir + "/") ? next + p.slice(tdir.length) : p;
        ctx.setData(d => ({ ...d, folders: [...new Set([...(d.folders ?? []).map(move), next])], textures: d.textures.map(t => t.path.startsWith(tdir + "/") ? { ...t, path: move(t.path) } : t) }));
        return;
    }
    const model = findModel(data, node.id);
    if (model) {
        if (model.tree) return L("This item cannot be moved.");
        if (mdirTo === null) return L("Models can only go into model folders.");
        if (parentOf(model.name) === mdirTo) return;
        const name = join(mdirTo, lastOf(model.name));
        if ((data.models ?? []).some(m => m.id !== model.id && m.name === name)) return L("A model with that name already exists.");
        ctx.setData(d => ({ ...d, models: (d.models ?? []).map(m => m.id === model.id ? { ...m, name } : m) }));
        return;
    }
    const mdir = modelDirOf(node.id);
    if (mdir) {
        if (mdirTo === null) return L("Model folders can only go into model folders.");
        if (mdirTo === mdir || mdirTo.startsWith(mdir + "/")) return L("A folder cannot go into itself.");
        if (parentOf(mdir) === mdirTo) return;
        const next = join(mdirTo, lastOf(mdir));
        if ((data.modelFolders ?? []).includes(next) || (data.models ?? []).some(m => m.name.startsWith(next + "/"))) return L("A folder with that name already exists.");
        const move = (p: string) => p === mdir ? next : p.startsWith(mdir + "/") ? next + p.slice(mdir.length) : p;
        ctx.setData(d => ({ ...d, modelFolders: [...new Set([...(d.modelFolders ?? []).map(move), next])], models: (d.models ?? []).map(m => m.name.startsWith(mdir + "/") ? { ...m, name: move(m.name) } : m) }));
        return;
    }
    return L("This item cannot be moved.");
}

function describe(data: PackData, docId: string) {
    if (docId === SETTINGS) return { title: data.kind === "resourcepack" ? "pack.mcmeta" : data.kind === BEDROCK ? "manifest.json" : data.namespace };
    if (docId === NEW) return { title: "+" };
    if (docId === MODRINTH) return { title: L("Modrinth"), icon: bright(svgs.box) };
    if (docId.startsWith(DISK) || docId.startsWith(DISK_MODEL)) return diskTitle(docId);
    if (docId.startsWith(REF)) return describeRef(data, docId);
    if (docId.startsWith(TEX_MODEL)) {
        const m = (data.models ?? []).find(x => x.id === texModelIds(docId).model);
        return m ? { title: m.name.split("/").pop()!, icon: bright(svgs.cube) } : null;
    }
    const m = findModel(data, docId);
    if (m) return { title: m.name.split("/").pop()!, icon: bright(svgs.cube) };
    const pe = findParticle(data, docId);
    if (pe) return { title: particleFile(pe), icon: bright(svgs[particleIcon(pe)]) };
    const t = data.textures.find(t => t.id === docId);
    return t ? { title: base(t.path) + ".png", icon: thumb(t) } : null;
}

type OutFile = { path: string, data: Uint8Array | string };

async function textureOutput(data: PackData, raw: Texture, prefix = ""): Promise<OutFile[]> {
    if (data.kind === BEDROCK) {
        const t = syncFrame(normalize(raw));
        if (raw.tintMask && raw.tintMask.length) {
            const n = Math.round(Math.sqrt(raw.tintMask.length));
            return [{ path: `${prefix}textures/${raw.path}.tga`, data: encodeTga(compositeLayers(frameLayers(t, t.frame), t.w, t.h), t.w, t.h, raw.tintMask, n, n) }];
        }
        return [{ path: `${prefix}textures/${raw.path}.png`, data: await texturePng(t, [0]) }];
    }
    const base = `${prefix}assets/${data.namespace}/textures/${raw.path}.png`;
    const anim = animatedFrames(data.version, raw);
    if (anim) return [
        { path: base, data: await texturePng(anim, anim.frames.map((_, i) => i)) },
        { path: base + ".mcmeta", data: mcmeta(anim) }
    ];
    return [{ path: base, data: await texturePng(syncFrame(normalize(raw)), [0]) }];
}

function filesKey(files: OutFile[]) {
    let h = 0x811c9dc5;
    const mix = (v: number) => { h = Math.imul(h ^ v, 0x01000193) >>> 0; };
    for (const f of files) {
        const bytes = typeof f.data === "string" ? new TextEncoder().encode(f.data) : f.data;
        for (let i = 0; i < f.path.length; i++) mix(f.path.charCodeAt(i));
        mix(bytes.length);
        for (let i = 0; i < bytes.length; i++) mix(bytes[i]);
    }
    return h.toString(36) + ":" + files.reduce((n, f) => n + (typeof f.data === "string" ? f.data.length : f.data.length), 0);
}

async function textureFiles(data: PackData, prefix = "", skip?: Set<string>) {
    const out: OutFile[] = [];
    for (const raw of data.textures) if (!raw.iconOnly && !skip?.has(raw.id)) out.push(...await textureOutput(data, raw, prefix));
    return out;
}

async function cutChoice(data: PackData): Promise<Set<string> | null> {
    const cuts = data.textures.filter(isCut);
    if (!cuts.length) return new Set();
    const r = await askDialog({
        text: L("{n} files are unchanged or marked. Exclude them?", { n: cuts.length }),
        list: cuts.map(t => t.path + ".png").sort(),
        buttons: [{ id: "cut", label: L("Exclude"), primary: true }, { id: "keep", label: L("Keep All") }]
    });
    if (!r) return null;
    return r.button === "cut" ? new Set(cuts.map(t => t.id)) : new Set();
}

async function modTextures(data: PackData, info: ModInfo) {
    const base = `${info.resources}assets/${data.namespace}/textures`;
    const { textures, failed } = await readFolderTextures(info.folder, base, data.version, path => data.textures.some(t => t.path === path));
    for (const t of textures) t.synced = filesKey(await textureOutput(data, t, info.resources));
    return { textures, failed };
}

function modelNotice(n: number, failed: number) {
    if (n) api().notify(`${n} Models`);
    if (failed) api().notify(`${failed} models could not be read.`, "error");
}

function importNotice(n: number, failed: number) {
    if (n) api().notify(`${n} Textures`);
    if (failed) api().notify(`${failed} textures could not be read.`, "error");
}

async function bedrockFiles(data: PackData, name: string, skip?: Set<string>) {
    const files: OutFile[] = [{ path: "manifest.json", data: manifestJson(name, data.description, data.version, data.bedrock ?? newIds()) }];
    const icon = data.textures.find(t => t.id === data.icon);
    if (icon) files.push({ path: "pack_icon.png", data: await texturePng(syncFrame(normalize(icon)), [0]) });
    const kept = data.textures.filter(t => !t.iconOnly && !skip?.has(t.id));
    const particles = bedrockParticleFiles(data.particles ?? [], data.namespace, id => data.textures.find(t => t.id === id)?.path ?? null).map(f => ({ path: f.path, data: f.text }));
    return [...files, ...particles, ...await textureFiles(data, "", skip), ...await atlasFiles(data.version, kept.map(t => t.path))];
}

async function packFiles(data: PackData, skip?: Set<string>, name = "") {
    if (data.kind === BEDROCK) return bedrockFiles(data, name, skip);
    const files: { path: string, data: Uint8Array | string }[] = [
        { path: "pack.mcmeta", data: JSON.stringify(packMeta(data.version, data.format, data.description), null, 2) + "\n" }
    ];
    const icon = data.textures.find(t => t.id === data.icon);
    if (icon) files.push({ path: "pack.png", data: await texturePng(syncFrame(normalize(icon)), [0]) });
    const looks = particleLooks(data.version) ? (data.particles ?? []).filter(e => e.kind === "look") : [];
    for (const e of looks) {
        if (e.kind !== "look") continue;
        files.push({ path: `assets/${data.namespace}/particles/${e.name}.json`, data: lookJson(e, id => data.textures.find(t => t.id === id)?.path ?? null, data.namespace) });
    }
    return [...files, ...await textureFiles(data, "", skip)];
}

async function exportZip(ctx: WorkspaceContext<PackData>) {
    const skip = await cutChoice(ctx.data);
    if (!skip) return;
    const files = await packFiles(ctx.data, skip, ctx.project.name);
    const ext = ctx.data.kind === BEDROCK ? "mcpack" : "zip";
    const path = await api().files.saveFile({
        defaultName: fileName(ctx.project.name) + "." + ext,
        filters: [{ name: "Resource pack", extensions: [ext] }],
        data: zip(files)
    });
    if (path) api().notify(`${files.length} files → ${path}`);
}

async function exportPackFolder(ctx: WorkspaceContext<PackData>) {
    const skip = await cutChoice(ctx.data);
    if (!skip) return;
    const folder = await api().files.pickFolder();
    if (!folder) return;
    const dir = fileName(ctx.project.name) + "/";
    const files = (await packFiles(ctx.data, skip, ctx.project.name)).map(f => ({ ...f, path: dir + f.path }));
    const r = await api().files.writeFiles(folder, files);
    api().notify(`${r.written} files → ${folder}\\${dir.slice(0, -1)}`);
}

type ZipKeys = Record<string, string>;
type ZipState = { timer?: number, running?: boolean, pending?: PackData, set?: (f: (d: PackData) => PackData) => void, snap?: unknown[], warned?: boolean, keys?: ZipKeys, backedUp?: boolean };
const zipStates = new Map<string, ZipState>();

function strKey(text: string) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(36) + ":" + text.length;
}

function textureKey(d: PackData, t: Texture) {
    return contentHash(t) + "|" + d.version + "|" + d.namespace;
}

function metaKey(d: PackData) {
    return JSON.stringify([d.format, d.description]);
}

export function zipKeys(d: PackData): ZipKeys {
    const keys: ZipKeys = { "#meta": metaKey(d) };
    for (const t of d.textures) if (!t.iconOnly) keys[t.path] = textureKey(d, t);
    const icon = d.textures.find(t => t.id === d.icon);
    if (icon) keys["#icon"] = contentHash(icon);
    return keys;
}

function zipLooks(d: PackData) {
    const out = new Map<string, string>();
    if (!particleLooks(d.version)) return out;
    for (const e of d.particles ?? []) {
        if (e.kind === "look") out.set(`assets/${d.namespace}/particles/${e.name}.json`, lookJson(e, id => d.textures.find(t => t.id === id)?.path ?? null, d.namespace));
    }
    return out;
}

function scheduleZip(id: string, d: PackData, set: (f: (d: PackData) => PackData) => void) {
    if (d.kind !== "resourcepack" || !d.zipFile) { zipStates.delete(id); return; }
    const snap = [d.textures, d.particles, d.icon, d.description, d.version, d.format, d.namespace, d.zipFile.path];
    let st = zipStates.get(id);
    if (!st) zipStates.set(id, st = {});
    else if (st.snap?.every((x, i) => x === snap[i])) return;
    st.snap = snap;
    st.pending = d;
    st.set = set;
    clearTimeout(st.timer);
    st.timer = window.setTimeout(() => { runZip(id); }, 400);
}

async function runZip(id: string) {
    const st = zipStates.get(id);
    if (!st || st.running) return;
    st.running = true;
    try {
        while (st.pending && zipStates.get(id) === st) {
            const d = st.pending;
            st.pending = undefined;
            try {
                const r = await writeZip(st, d);
                st.warned = false;
                if (!r) continue;
                st.keys = r.keys;
                const path = d.zipFile!.path;
                st.set?.(x => x.zipFile?.path === path ? { ...x, zipFile: { ...x.zipFile, keys: r.keys, ...(r.backup ? { backup: r.backup } : {}) } } : x);
            } catch (e) {
                const busy = String(e).includes("in use");
                if (!st.warned) api().notify(busy ? L("The zip is in use. It will be saved when it is free.") : "Zip: " + (e instanceof Error ? e.message : String(e)), "error");
                st.warned = true;
                if (!st.pending) {
                    st.pending = d;
                    clearTimeout(st.timer);
                    st.timer = window.setTimeout(() => { runZip(id); }, 5000);
                }
                break;
            }
        }
    } finally {
        st.running = false;
    }
}

async function writeZip(st: ZipState, d: PackData) {
    const link = d.zipFile!;
    const keys: ZipKeys = st.keys ?? link.keys ?? {};
    const want: ZipKeys = { "#meta": metaKey(d) };
    const dirty: Texture[] = [];
    for (const t of d.textures) {
        if (t.iconOnly) continue;
        const k = want[t.path] = textureKey(d, t);
        if (keys[t.path] !== k) dirty.push(t);
    }
    const icon = d.textures.find(t => t.id === d.icon);
    if (icon) want["#icon"] = contentHash(icon);
    const looks = zipLooks(d);
    for (const [path, json] of looks) want["#look:" + path] = strKey(json);
    const has = (k: string) => Object.prototype.hasOwnProperty.call(want, k);
    const gone = Object.keys(keys).filter(k => !has(k));
    const iconDirty = !!icon && keys["#icon"] !== want["#icon"];
    const metaDirty = keys["#meta"] !== want["#meta"];
    const lookDirty = [...looks.keys()].filter(path => keys["#look:" + path] !== want["#look:" + path]);
    if (!dirty.length && !gone.length && !iconDirty && !metaDirty && !lookDirty.length) return null;

    const buf = await api().files.readPicked(link.path);
    if (!buf) throw new Error(L("The zip could not be read."));
    const entries = readZip(buf);
    const metas = entries.filter(e => e.path === "pack.mcmeta" || e.path.endsWith("/pack.mcmeta")).sort((a, b) => a.path.split("/").length - b.path.split("/").length);
    const root = metas.length ? metas[0].path.slice(0, -"pack.mcmeta".length) : "";
    const nsOf = (k: string | undefined) => k?.split("|").pop() ?? d.namespace;
    const drop = new Set<string>();
    const out = new Map<string, Uint8Array | string>();
    for (const k of gone) {
        if (k.startsWith("#look:")) drop.add(root + k.slice(6));
        else if (!k.startsWith("#")) {
            const base = root + `assets/${nsOf(keys[k])}/textures/${k}.png`;
            drop.add(base);
            drop.add(base + ".mcmeta");
        }
    }
    for (const t of dirty) {
        const old = root + `assets/${nsOf(keys[t.path])}/textures/${t.path}.png`;
        drop.add(old);
        drop.add(old + ".mcmeta");
        drop.add(root + `assets/${d.namespace}/textures/${t.path}.png.mcmeta`);
        for (const f of await textureOutput(d, t)) out.set(root + f.path, f.data);
    }
    if (icon && iconDirty) out.set(root + "pack.png", await texturePng(syncFrame(normalize(icon)), [0]));
    for (const path of lookDirty) out.set(root + path, looks.get(path)!);
    if (metaDirty || !metas.length) {
        const orig = metas.length ? await entryBytes(metas[0]) : null;
        let json: Record<string, unknown> = {};
        try { json = orig ? JSON.parse(new TextDecoder().decode(orig)) : {}; } catch { }
        const pack: Record<string, unknown> = { ...(json.pack && typeof json.pack === "object" ? json.pack as Record<string, unknown> : {}) };
        let prevFormat: unknown;
        try { prevFormat = keys["#meta"] ? JSON.parse(keys["#meta"])[0] : undefined; } catch { }
        if (prevFormat !== d.format || !metas.length) {
            for (const k of ["pack_format", "supported_formats", "min_format", "max_format"]) delete pack[k];
            Object.assign(pack, packMeta(d.version, d.format, d.description).pack);
        }
        pack.description = d.description;
        out.set(root + "pack.mcmeta", JSON.stringify({ ...json, pack }, null, 2) + "\n");
    }
    const items: ZipItem[] = [];
    const done = new Set<string>();
    for (const e of entries) {
        const data = out.get(e.path);
        if (data !== undefined) {
            if (!done.has(e.path)) items.push({ path: e.path, data });
            done.add(e.path);
        } else if (!drop.has(e.path)) items.push(e);
    }
    for (const [path, data] of out) if (!done.has(path)) items.push({ path, data });
    const backup = !st.backedUp && !link.backup;
    if (backup) st.backedUp = true;
    const r = await api().files.writePicked(link.path, zip(items), { backup });
    return { keys: want, backup: r.backup };
}

async function toggleZip(ctx: WorkspaceContext<PackData>) {
    const id = ctx.project.id;
    zipStates.delete(id);
    if (ctx.data.zipFile) {
        ctx.setData(d => ({ ...d, zipFile: undefined }));
        return;
    }
    const path = await api().files.pickFile({ filters: [{ name: "Resource pack", extensions: ["zip"] }] });
    if (!path) return;
    await api().files.rememberPicked(path).catch(() => { });
    ctx.setData(d => ({ ...d, zipFile: { path } }));
}

type LiveState = { timer?: number, running?: boolean, folder?: string, root?: string, error?: string, written: Map<string, string>, pending?: { data: PackData, name: string } };
const liveStates = new Map<string, LiveState>();
const liveOut = new WeakMap<Texture, { key: string, files: OutFile[] }>();
const liveCut = new WeakMap<Texture, boolean>();

function bytesKey(d: Uint8Array | string) {
    if (typeof d === "string") return "s" + d;
    let h = 2166136261;
    for (let i = 0; i < d.length; i++) { h ^= d[i]; h = Math.imul(h, 16777619); }
    return `${d.length}:${(h >>> 0).toString(36)}`;
}

async function liveFiles(data: PackData, name: string) {
    const java = data.kind !== BEDROCK;
    const files: OutFile[] = java
        ? [{ path: "pack.mcmeta", data: JSON.stringify(packMeta(data.version, data.kind === "forge-mod" ? packFormat(data.version) : data.format, data.description || name), null, 2) + "\n" }]
        : [{ path: "manifest.json", data: manifestJson(name, data.description, data.version, data.bedrock ?? newIds()) }];
    const at = data.version + "|" + data.namespace;
    const cached = async (t: Texture, key: string, make: () => Promise<OutFile[]>) => {
        const c = liveOut.get(t);
        if (c?.key === key) return c.files;
        const f = await make();
        liveOut.set(t, { key, files: f });
        return f;
    };
    const icon = data.textures.find(t => t.id === data.icon);
    if (icon) files.push(...await cached(icon, "icon", async () => [{ path: java ? "pack.png" : "pack_icon.png", data: await texturePng(syncFrame(normalize(icon)), [0]) }]));
    if (java && particleLooks(data.version)) {
        for (const e of data.particles ?? []) {
            if (e.kind === "look") files.push({ path: `assets/${data.namespace}/particles/${e.name}.json`, data: lookJson(e, id => data.textures.find(t => t.id === id)?.path ?? null, data.namespace) });
        }
    }
    const kept = data.textures.filter(t => {
        if (t.iconOnly) return false;
        let c = liveCut.get(t);
        if (c === undefined) { c = isCut(t); liveCut.set(t, c); }
        return !c;
    });
    for (const t of kept) files.push(...await cached(t, at, () => textureOutput(data, t)));
    if (!java) files.push(...await atlasFiles(data.version, kept.map(t => t.path)));
    const prefix = data.mod?.resources;
    if (java && prefix) {
        for (const m of data.models ?? []) if (m.file?.startsWith(prefix + "assets/")) files.push({ path: m.file.slice(prefix.length), data: m.source });
    }
    return files;
}

async function liveSync(id: string, s: LiveState, data: PackData, name: string) {
    try {
        if (s.folder && s.root !== data.liveRoot) {
            if (data.kind !== BEDROCK) await api().minecraft.javaDevPack(liveName(id), true, s.root).catch(() => { });
            s.folder = undefined;
        }
        const reset = !s.folder;
        s.root = data.liveRoot;
        s.folder = await (data.kind === BEDROCK ? api().minecraft.bedrockDevPack(liveName(id), reset) : api().minecraft.javaDevPack(liveName(id), reset, data.liveRoot));
        if (reset) s.written.clear();
        const files = await liveFiles(data, name);
        const next = new Map(files.map(f => [f.path, bytesKey(f.data)]));
        const changed = files.filter(f => s.written.get(f.path) !== next.get(f.path));
        const stale = [...s.written.keys()].filter(p => !next.has(p));
        if (changed.length) await api().files.writeFiles(s.folder, changed);
        if (stale.length) await api().files.removeFiles(s.folder, stale);
        s.written = next;
        s.error = undefined;
        if (reset) api().notify(`${files.length} files → ${s.folder} · ${data.kind === BEDROCK ? "/reload all" : "F3+T"}`);
    } catch (e) {
        s.folder = undefined;
        if (s.error !== String(e)) api().notify(String(e), "error");
        s.error = String(e);
    }
}

function liveName(id: string) {
    return "VMRM_" + id.replace(/[^A-Za-z0-9]/g, "").slice(0, 12);
}

function liveProbe(id: string, root?: string) {
    return api().minecraft.javaDevPack(liveName(id), false, root).then(() => true, () => false);
}

async function pickLiveRoot(id: string) {
    const root = await api().files.pickFolder();
    if (!root) return null;
    await api().files.remember(root).catch(() => { });
    const err = await api().minecraft.javaDevPack(liveName(id), false, root).then(() => null, e => String(e));
    if (err) { api().notify(err, "error"); return null; }
    return root;
}

function scheduleLive(id: string, name: string, data: PackData) {
    if (!data.live) return;
    let s = liveStates.get(id);
    if (!s) { s = { written: new Map() }; liveStates.set(id, s); }
    const st = s;
    st.pending = { data, name };
    clearTimeout(st.timer);
    st.timer = window.setTimeout(async () => {
        if (st.running) return;
        st.running = true;
        while (st.pending) {
            const p = st.pending;
            st.pending = undefined;
            await liveSync(id, st, p.data, p.name);
        }
        st.running = false;
    }, 400);
}

type Linker = { data: PackData, setData: (f: (d: PackData) => PackData) => void };

function applyMod(d: PackData, info: ModInfo, code: boolean): PackData {
    return {
        ...d,
        version: info.minecraft || d.version,
        namespace: new RegExp("^" + MOD_ID + "$").test(info.modId) ? info.modId : d.namespace || info.namespaces[0] || "",
        mod: info,
        code: code || !d.code ? { lang: info.lang, pkg: info.pkg || d.code?.pkg || "" } : d.code
    };
}

function sorted(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(sorted);
    if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted((v as Record<string, unknown>)[k])]));
    return v;
}

function syncMod(d: PackData, info: ModInfo): PackData {
    const namespace = new RegExp("^" + MOD_ID + "$").test(info.modId) ? info.modId : d.namespace;
    const pkg = info.pkg || d.code?.pkg || "";
    const lang = d.code?.lang ?? info.lang;
    if (namespace === d.namespace && pkg === (d.code?.pkg ?? "") && lang === d.code?.lang && JSON.stringify(sorted(info)) === JSON.stringify(sorted(d.mod))) return d;
    return { ...d, namespace, mod: info, code: { lang, pkg } };
}

const refreshed = new Set<string>();
const outKeys = new WeakMap<Texture, { env: string, key: string }>();
const editedModels = new WeakMap<ModelEntry, boolean>();
const codeBase = new Map<string, string>();
const dirtyRuns = new Map<string, number>();

function outEnv(d: PackData) {
    return [d.kind, d.version, d.namespace, d.mod?.resources ?? ""].join("|");
}

function modCode(d: PackData): OutFile[] {
    const mod = d.mod;
    if (!mod || modLimits(d.version, mod.loader, mod.targets, mod.mappings).includes("Particle Code")) return [];
    const prefix = mod.resources;
    return specFiles(d).filter(f => prefix || f.path.startsWith("src/main/resources/")).map(f => ({ path: prefix ? f.path : f.path.slice("src/main/resources/".length), data: f.text }));
}

async function outKey(d: PackData, t: Texture) {
    const env = outEnv(d);
    const hit = outKeys.get(t);
    if (hit && hit.env === env) return hit.key;
    const key = filesKey(await textureOutput(d, t, d.mod?.resources ?? ""));
    outKeys.set(t, { env, key });
    return key;
}

async function modDirty(id: string, d: PackData) {
    if ((d.models ?? []).some(m => {
        let hit = editedModels.get(m);
        if (hit === undefined) editedModels.set(m, hit = modelEdited(m));
        return hit;
    })) return true;
    if (filesKey(modCode(d)) !== (d.codeKey ?? codeBase.get(id))) return true;
    for (const t of d.textures) if (await outKey(d, t) !== t.synced) return true;
    return false;
}

function trackChanges(ctx: WorkspaceContext<PackData>) {
    const d = ctx.data;
    if (d.kind !== "forge-mod" || !d.mod) return;
    const id = ctx.project.id;
    if (!codeBase.has(id)) {
        codeBase.set(id, d.unsaved ? filesKey([]) : filesKey(modCode(d)));
        if (!d.unsaved) for (const t of d.textures) if (t.synced) outKeys.set(t, { env: outEnv(d), key: t.synced });
    }
    const run = (dirtyRuns.get(id) ?? 0) + 1;
    dirtyRuns.set(id, run);
    setTimeout(async () => {
        if (dirtyRuns.get(id) !== run) return;
        const dirty = await modDirty(id, d).catch(() => true);
        if (dirtyRuns.get(id) !== run) return;
        ctx.setData(x => !!x.unsaved === dirty ? x : { ...x, unsaved: dirty || undefined });
    }, 250);
}

async function refreshMod(ctx: WorkspaceContext<PackData>) {
    const linked = ctx.data.mod;
    if (ctx.data.kind !== "forge-mod" || !linked || refreshed.has(ctx.project.id)) return;
    refreshed.add(ctx.project.id);
    const info = await scanMod(linked.folder);
    if (typeof info === "string") {
        api().notify(info, "error");
        return;
    }
    ctx.setData(d => syncMod(d, info));
}

async function fillMod(folder: string): Promise<ProjectFill | string> {
    const info = await scanMod(folder);
    if (typeof info === "string") return info;
    return { name: info.name || info.modId || undefined };
}

export async function linkMod(ctx: Linker, folder?: string, textures = false): Promise<PackData | null> {
    const picked = folder ?? await api().files.pickFolder();
    if (!picked) return null;
    const info = await scanMod(picked);
    if (typeof info === "string") {
        api().notify(info, "error");
        return null;
    }
    await api().files.remember(info.folder).catch(() => { });
    const next = applyMod(ctx.data, info, !folder);
    const found = textures ? await modTextures(next, info) : { textures: [], failed: 0 };
    const pool = [...next.textures, ...found.textures.filter(t => !next.textures.some(x => x.path === t.path))];
    const models = textures ? await readModModels(next.namespace, pool, info) : { models: [], failed: 0 };
    ctx.setData(d => {
        const n = applyMod(d, info, !folder);
        const add = found.textures.filter(t => !n.textures.some(x => x.path === t.path));
        const files = new Set((n.models ?? []).map(m => m.file));
        const addModels = models.models.filter(m => !files.has(m.file));
        return add.length || addModels.length ? { ...n, textures: [...n.textures, ...add], models: [...(n.models ?? []), ...addModels] } : n;
    });
    setTimeout(rescanDisk, 300);
    if (textures) {
        importNotice(found.textures.length, found.failed);
        modelNotice(models.models.length, models.failed);
        const limit = limitNotice(next.version, info.loader, info.targets, info.mappings);
        if (limit) api().notify(limit);
    }
    const files = new Set((next.models ?? []).map(m => m.file));
    return { ...next, textures: pool, models: [...(next.models ?? []), ...models.models.filter(m => !files.has(m.file))] };
}

async function reloadMod(ctx: WorkspaceContext<PackData>) {
    const linked = ctx.data.mod;
    if (!linked) {
        await linkMod(ctx, undefined, true);
        return;
    }
    const info = await scanMod(linked.folder);
    if (typeof info === "string") {
        api().notify(info, "error");
        return;
    }
    const next = applyMod(ctx.data, info, false);
    const base = `${info.resources}assets/${next.namespace}/textures`;
    const { textures: disk, failed } = await readFolderTextures(info.folder, base, next.version, () => false);
    const byPath = new Map(next.textures.map(t => [t.path, t]));
    const added: Texture[] = [];
    const replaced: Texture[] = [];
    const clashes: { name: string, take: () => Promise<void> }[] = [];
    for (const t of disk) {
        t.synced = filesKey(await textureOutput(next, t, info.resources));
        const old = byPath.get(t.path);
        if (!old) { added.push(t); continue; }
        if (old.synced === t.synced) continue;
        if (!old.synced || layered(old) || filesKey(await textureOutput(next, old, info.resources)) !== old.synced) {
            clashes.push({ name: t.path + ".png" + (layered(old) ? " (layers)" : ""), take: async () => { replaced.push(textureFromDisk(t, old)); } });
            continue;
        }
        replaced.push(textureFromDisk(t, old));
    }
    const pool = [...next.textures, ...added];
    const { models: diskModels, failed: diskFailed } = await readModModels(next.namespace, pool, info);
    let modelFailed = diskFailed;
    const byFile = new Map((next.models ?? []).filter(m => m.file).map(m => [m.file!, m]));
    const addedModels: ModelEntry[] = [];
    const replacedModels: ModelEntry[] = [];
    for (const m of diskModels) {
        const old = byFile.get(m.file!);
        if (!old) { addedModels.push(m); continue; }
        if (old.synced === m.synced) continue;
        if (modelEdited(old)) {
            clashes.push({ name: m.file!, take: async () => { replacedModels.push(modelFromDisk(m, old)); } });
            continue;
        }
        replacedModels.push(modelFromDisk(m, old));
    }
    const gone = new Set<string>();
    for (const m of (next.models ?? []).filter(m => m.loose && m.file)) {
        const text = await api().files.readText(info.folder, m.file!).catch(() => null);
        if (text === null) {
            if (!modelEdited(m)) gone.add(m.id);
            continue;
        }
        if (sourceKey(text) === m.synced) continue;
        const take = async () => {
            try {
                replacedModels.push(modelFromDisk(await readLooseModel(pool, info.folder, m.file!), m));
            } catch {
                modelFailed++;
            }
        };
        if (modelEdited(m)) clashes.push({ name: m.file!, take });
        else await take();
    }
    let kept = 0;
    if (clashes.length) {
        clashes.sort((a, b) => a.name.localeCompare(b.name));
        const r = await askDialog({
            text: L("{files} changed on disk and in VMRM.", { files: fileCount(clashes.length) }),
            list: clashes.map(c => c.name),
            buttons: [{ id: "keep", label: L("Keep VMRM"), primary: true }, { id: "disk", label: L("Use Disk") }]
        });
        if (!r) return;
        if (r.button === "disk") for (const c of clashes) await c.take();
        else kept = clashes.length;
    }
    const swap = new Map(replaced.map(t => [t.id, t]));
    const swapModel = new Map(replacedModels.map(m => [m.id, m]));
    ctx.setData(d => {
        const n = applyMod(d, info, false);
        const add = added.filter(t => !n.textures.some(x => x.path === t.path));
        const files = new Set((n.models ?? []).map(m => m.file));
        const addModels = addedModels.filter(m => !files.has(m.file));
        return { ...n, textures: [...n.textures.map(t => swap.get(t.id) ?? t), ...add], models: [...(n.models ?? []).filter(m => !gone.has(m.id)).map(m => swapModel.get(m.id) ?? m), ...addModels] };
    });
    for (const t of replaced) clearHistory(ctx.project.id, t.id);
    for (const m of replacedModels) clearHistory(ctx.project.id, MODEL_PREFIX + m.id);
    const plus = added.length + addedModels.length, swapped = replaced.length + replacedModels.length;
    const parts = [plus && `+${plus}`, swapped && `↻${swapped}`, kept && `${kept} edited, kept`].filter(Boolean);
    const errors = [failed && `${failed} textures could not be read.`, modelFailed && `${modelFailed} models could not be read.`].filter(Boolean);
    api().notify([parts.length ? parts.join("  ") : L("No changes."), ...errors].join("  "), errors.length ? "error" : "info");
}

function fileCount(n: number) {
    return n === 1 ? L("1 file") : L("{n} files", { n });
}

function layered(t: Texture) {
    return t.frames.some(f => f.layers.length > 1);
}

function textureFromDisk(disk: Texture, old: Texture): Texture {
    return { ...disk, id: old.id, ...(old.model ? { model: old.model } : {}), ...(old.models ? { models: old.models } : {}), ...(old.group ? { group: old.group } : {}), ...(old.modelView ? { modelView: old.modelView } : {}) };
}

function modelFromDisk(disk: ModelEntry, old: ModelEntry): ModelEntry {
    const bind = Object.fromEntries(Object.entries(disk.bind).map(([k, v]) => [k, old.bind[k] ?? v]));
    return { ...old, format: disk.format, source: disk.source, synced: disk.synced, bind, slot: old.slot in bind ? old.slot : disk.slot };
}

async function exportMod(ctx: WorkspaceContext<PackData>) {
    let data = ctx.data.mod ? await linkMod(ctx, ctx.data.mod.folder) : null;
    if (!data) data = await linkMod(ctx);
    if (!data?.mod) return;
    const { folder, resources: prefix } = data.mod;
    const code = modCode(data);
    const outputs = await Promise.all(data.textures.map(async t => {
        const files = await textureOutput(data!, t, prefix);
        return { t, files, key: filesKey(files) };
    }));
    let changed = outputs.filter(o => o.t.synced !== o.key);
    let models = (data.models ?? []).filter(modelEdited);
    const base = `${prefix}assets/${data.namespace}/textures`;
    const clashTextures = new Set<Texture>();
    for (const o of changed) {
        const disk = await readTextureFile(folder, base, data.version, o.t.path).catch(() => null);
        if (disk && filesKey(await textureOutput(data, disk, prefix)) !== o.t.synced) clashTextures.add(o.t);
    }
    const clashModels = new Set<ModelEntry>();
    for (const m of models) {
        const text = await api().files.readText(folder, m.file!).catch(() => null);
        if (text !== null && sourceKey(text) !== m.synced) clashModels.add(m);
    }
    let skipped = 0;
    if (clashTextures.size || clashModels.size) {
        const r = await askDialog({
            text: L("{files} changed on disk since the last sync.", { files: fileCount(clashTextures.size + clashModels.size) }),
            list: [...[...clashTextures].map(t => t.path + ".png"), ...[...clashModels].map(m => m.file!)].sort(),
            buttons: [{ id: "skip", label: L("Skip"), primary: true }, { id: "overwrite", label: L("Overwrite") }]
        });
        if (!r) return;
        if (r.button === "skip") {
            changed = changed.filter(o => !clashTextures.has(o.t));
            models = models.filter(m => !clashModels.has(m));
            skipped = clashTextures.size + clashModels.size;
        }
    }
    const r = await api().files.writeFiles(folder, [...changed.flatMap(o => o.files), ...models.map(m => ({ path: m.file!, data: m.source })), ...code]);
    const classes = code.map(f => f.path).filter(p => /\.(java|kt)$/.test(p));
    const stale = (data.codeFiles ?? []).filter(p => !classes.includes(p));
    if (stale.length) await api().files.removeFiles(folder, stale).catch(e => api().notify(String(e), "error"));
    ctx.setData(d => ({
        ...d,
        unsaved: skipped > 0 || undefined,
        codeFiles: classes.length ? classes : undefined,
        codeKey: filesKey(code),
        textures: d.textures.map(t => { const o = changed.find(x => x.t === t); return o ? { ...t, synced: o.key } : t; }),
        models: d.models?.map(m => { const o = models.find(x => x.id === m.id); return o ? { ...m, synced: sourceKey(o.source) } : m; })
    }));
    api().notify(`${r.written} files → ${folder}` + (skipped ? `  ${skipped} skipped` : ""));
    rescanDisk();
    if (code.some(f => /\.(java|kt)$/.test(f.path))) {
        const o = codeOptions(data);
        const hooks = o.target ? hookLines({ ...o, target: o.target }) : [];
        if (hooks.length) {
            await navigator.clipboard.writeText(hooks.map(h => h.text).join("\n")).catch(() => { });
            api().notify(hooks.length === 1 ? hooks[0].text : hooks.map(h => `${h.path}: ${h.text}`).join("\n"));
        }
    }
}

function Bar({ children }: { children: React.ReactNode }) {
    const slot = useContext(BarSlot);
    const bar = <div className="pageBar" data-doc-bar style={{ paddingRight: 0 }}>{children}</div>;
    return slot ? createPortal(bar, slot) : bar;
}

function Settings({ data, setData }: DocumentProps<PackData>) {
    const mod = data.kind === "forge-mod";
    const [busy, setBusy] = useState(false);
    const info = data.mod;

    async function link(folder?: string) {
        setBusy(true);
        const next = await linkMod({ data, setData }, folder, true);
        setBusy(false);
        if (next) setNs(next.namespace);
    }
    const [ns, setNs] = useState(data.namespace);
    const nsOk = new RegExp("^(?:" + (mod ? MOD_ID : "[a-z0-9_.-]+") + ")$").test(ns);

    function commitNs() {
        if (nsOk && ns !== data.namespace) setData(d => ({ ...d, namespace: ns }));
        else setNs(data.namespace);
    }

    const limits = mod ? modLimits(data.version, info?.loader, info?.targets, info?.mappings) : [];
    const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderBottom: "1px solid var(--subBorder)", fontWeight: 100 };
    const label: React.CSSProperties = { width: 120, color: "var(--darkText)" };

    return (
        <div className="page">
            <Bar>{data.kind === "resourcepack" ? "pack.mcmeta" : LOADER_NAMES[info?.loader ?? "forge"]} <span className="dim small">{mod ? data.version || "-" : `${data.version} · pack_format ${data.format}`}</span></Bar>
            <div style={row}>
                <span style={label}>{mod ? "mod_id" : L("Namespace")}</span>
                {mod
                    ? <span data-mod-id>{data.namespace || "-"}</span>
                    : <input className={"textInput" + (nsOk ? "" : " invalid")} value={ns} spellCheck={false} data-field="namespace"
                        onChange={e => setNs(e.target.value)} onBlur={commitNs} onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />}
            </div>
            {mod && (
                <div style={row}>
                    <span style={label}>{L("Package")}</span>
                    <span data-mod-package>{data.code?.pkg || "-"}</span>
                </div>
            )}
            {mod && (
                <div style={row}>
                    <span style={label}>{L("Folder")}</span>
                    <span data-mod-folder style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: info ? undefined : "var(--darkText)" }} title={info?.folder}>{info?.folder ?? "-"}</span>
                    <IconButton name="folder" title={L("Link Mod Folder")} data="mod-link" disabled={busy} onClick={() => link()} />
                    {info && <IconButton name="redo" title={L("Rescan")} data="mod-rescan" disabled={busy} onClick={() => link(info.folder)} />}
                </div>
            )}
            {mod && info && ([
                ["Loader", `${info.loader} ${info.loaderVersion}`.trim(), limits.includes("Particle Code")],
                ["Minecraft", info.minecraft, limits.length > 0],
                ...(info.targets ? [["Targets", info.targets.map(t => t.name === info.active ? t.name + " *" : t.name).join(", "), false]] : []),
                ...(limits.length ? [["Unavailable", limits.map(x => L(x)).join(", "), true]] : []),
                ["Name", info.name, false],
                ["Version", info.version, false],
                ["Authors", info.authors, false],
                ["License", info.license, false],
                ["Main", info.mainClass, false],
                ["Manifest", info.manifest, false],
                ["Assets", info.namespaces.join(", "), false]
            ] as [string, string, boolean][]).map(([k, v, bad]) => (
                <div key={k} style={row} data-mod-info={k}>
                    <span style={label}>{L(k)}</span>
                    <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: bad ? "var(--danger)" : undefined }} title={v}>{v || "-"}</span>
                </div>
            ))}
            {mod && (
                <div style={row}>
                    <span style={label}>{L("Code")}</span>
                    <div className="choice">
                        {(["java", "kotlin"] as const).map(l => (
                            <div key={l} data-lang={l} className={"choiceItem" + ((data.code?.lang ?? "java") === l ? " chosen" : "")}
                                onClick={() => setData(d => ({ ...d, code: { pkg: d.code?.pkg ?? "", lang: l } }))}>{l === "java" ? L("Java") : L("Kotlin")}</div>
                        ))}
                    </div>
                </div>
            )}
            {!mod && (
                <div style={row}>
                    <span style={label}>{L("Minecraft")}</span>
                    <select value={data.version} data-field="version" onChange={e => { const v = e.target.value; setData(d => ({ ...d, version: v, format: packFormat(v) })); }}
                        style={{ height: 22, backgroundColor: "var(--subSubBackground)", border: "1px solid var(--primaryBorder)", font: "inherit", fontSize: 12, outline: "none" }}>
                        {[...new Set([data.version, ...JAVA_VERSIONS])].map(v => <option key={v} value={v}>{v}</option>)}
                    </select>
                </div>
            )}
            {!mod && (
                <div style={row}>
                    <span style={label}>{L("Description")}</span>
                    <input className="textInput" style={{ width: 360 }} value={data.description} spellCheck={false} data-field="description"
                        onChange={e => setData(d => ({ ...d, description: e.target.value }))} />
                </div>
            )}
            {!mod && (
                <div style={row}>
                    <span style={label}>pack.png</span>
                    <div className="choice">
                        <div className={"choiceItem" + (data.icon ? "" : " chosen")} onClick={() => setData(d => ({ ...d, icon: null }))}>-</div>
                        {data.textures.map(t => (
                            <div key={t.id} className={"choiceItem" + (data.icon === t.id ? " chosen" : "")} title={t.path}
                                style={{ display: "flex", alignItems: "center", padding: "0 6px" }}
                                onClick={() => setData(d => ({ ...d, icon: t.id }))}>
                                <img src={thumb(t)} width={16} height={16} style={{ imageRendering: "pixelated" }} />
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

function parseSize(s: string) {
    const [w, h] = s.split("x").map(Number);
    return { w, h: h || w };
}

function sizeOk(n: number) {
    return Number.isInteger(n) && n >= 1 && n <= MAX_SIZE;
}

type FolderNode = { path: string, name: string, children: FolderNode[] };

function folderTree(paths: string[]) {
    const root: FolderNode[] = [];
    const byPath = new Map<string, FolderNode>();
    const ensure = (path: string): FolderNode => {
        const hit = byPath.get(path);
        if (hit) return hit;
        const i = path.lastIndexOf("/");
        const node: FolderNode = { path, name: path.slice(i + 1), children: [] };
        byPath.set(path, node);
        (i < 0 ? root : ensure(path.slice(0, i)).children).push(node);
        return node;
    };
    paths.forEach(ensure);
    return root;
}

function FolderPicker({ folders, value, onChange }: { folders: string[], value: string, onChange: (f: string) => void }) {
    const tree = useMemo(() => folderTree(folders), [folders.join("|")]);
    const [open, setOpen] = useState<Set<string>>(() => new Set(value.split("/").map((_, i, a) => a.slice(0, i + 1).join("/"))));
    useEffect(() => {
        setOpen(o => {
            const next = new Set(o);
            value.split("/").forEach((_, i, a) => next.add(a.slice(0, i + 1).join("/")));
            return next;
        });
    }, [value]);
    const toggle = (path: string) => setOpen(o => {
        const next = new Set(o);
        if (next.has(path)) next.delete(path); else next.add(path);
        return next;
    });
    const rows: React.ReactNode[] = [];
    const walk = (nodes: FolderNode[], depth: number) => {
        for (const n of nodes) {
            const expanded = open.has(n.path);
            const chosen = n.path === value;
            rows.push(
                <div key={n.path} className={"treeRow" + (chosen ? " chosen" : "")} data-folder={n.path} onClick={() => onChange(n.path)}
                    onDoubleClick={() => n.children.length && toggle(n.path)}
                    style={{ display: "flex", alignItems: "center", gap: 6, height: 24, paddingLeft: 8 + depth * 16, cursor: "pointer",
                        backgroundColor: chosen ? "var(--glass-chosen)" : undefined }}>
                    <span style={{ width: 12, display: "flex", justifyContent: "center", visibility: n.children.length ? "visible" : "hidden" }}
                        onClick={e => { e.stopPropagation(); toggle(n.path); }}>
                        <Icon name={expanded ? "chevronDown" : "chevronRight"} size={9} color="var(--darkText)" />
                    </span>
                    <Icon name={expanded && n.children.length ? "folder" : "folderClosed"} size={12} color={chosen ? "var(--stressText)" : "var(--darkText)"} />
                    <span style={{ color: chosen ? "var(--stressText)" : undefined }}>{n.name}</span>
                </div>
            );
            if (expanded) walk(n.children, depth + 1);
        }
    };
    walk(tree, 0);
    return <div data-folder-tree style={{ padding: "4px 0", borderBottom: "1px solid var(--subBorder)" }}>{rows}</div>;
}

type NewKind = string;

function makeTextures(list: NewTextureSpec[], taken: string[]): Texture[] {
    const used = new Set(taken);
    const out: Texture[] = [];
    for (const s of list) {
        const w = Math.round(Number(s.w)), h = Math.round(Number(s.h));
        if (typeof s.path !== "string" || !PATH.test(s.path) || used.has(s.path)) continue;
        if (!(w >= 1 && h >= 1 && w <= 1024 && h <= 1024)) continue;
        used.add(s.path);
        const layer = newLayer(w, h, "Layer 1");
        if (Array.isArray(s.px) && s.px.length === w * h) layer.px = s.px.map(v => Number(v) >>> 0);
        out.push({ id: crypto.randomUUID(), path: s.path, w, h, layers: [layer], active: layer.id, frames: [{ id: uid(), layers: [layer], active: layer.id }], frame: 0, anim: { ...DEFAULT_ANIM }, animated: false, ...(typeof s.group === "string" && s.group ? { group: s.group } : {}) });
    }
    return out;
}

function NewTexture({ data, setData, open, close, shared, project, memory }: DocumentProps<PackData>) {
    const base = baseFolders(data);
    const folders = [...new Set([...base, ...(data.folders ?? []), ...data.textures.map(t => t.path.split("/").slice(0, -1).join("/")).filter(Boolean)])].sort((a, b) => {
        const ia = base.indexOf(a), ib = base.indexOf(b);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.localeCompare(b);
    });
    const [folder, setFolder] = memory.use("folder", folders[0] ?? "");
    const [preset, setPreset] = shared.use<string | null>("img.newFolder", null);
    const [kind, setKind] = memory.use<NewKind>("kind", "texture");
    const specOk = data.kind === "forge-mod" && !modLimits(data.version, data.mod?.loader, data.mod?.targets, data.mod?.mappings).includes("Particle Code");
    const kinds: { id: NewKind, icon: "image" | "atom" | "terminal" | "burst" | "wand", title: string }[] = [
        { id: "texture", icon: "image", title: "Texture" },
        ...(specOk || data.kind === BEDROCK ? [{ id: "fx" as const, icon: "wand" as const, title: "Particle Effect" }] : []),
        ...(specOk ? [{ id: "spec" as const, icon: "atom" as const, title: "Particle" }] : []),
        ...(!customKinds.has(data.kind) && particleCommands(data.version) ? [{ id: "command" as const, icon: "terminal" as const, title: "Particle Command" }] : []),
        ...(data.kind === "resourcepack" && particleLooks(data.version) ? [{ id: "look" as const, icon: "burst" as const, title: "Particle Look" }] : [])
    ];
    const extra = api().newItems().filter(n => !n.projectTypes?.length || n.projectTypes.includes(project.type));
    const item = extra.find(n => n.key === kind);

    const presetUsed = useRef(false);
    const [clicked, setClicked] = memory.use<string | null>("clicked", null);

    useEffect(() => {
        if (preset === null) return;
        presetUsed.current = true;
        setFolder(preset);
        setClicked(preset);
        setKind("texture");
        setPreset(null);
    }, [preset]);

    const [template, setTemplate] = memory.use("template", TEMPLATES[0].id);

    function createParticle() {
        if (kind === "fx") {
            const { entries, textures } = newFxEntry(data, template);
            setData(d => ({ ...d, textures: [...d.textures, ...textures], particles: [...(d.particles ?? []), ...entries] }));
            open(PARTICLE_PREFIX + entries[0].id);
        } else if (kind === "spec") {
            const { entry, texture } = newSpecEntry(data);
            setData(d => ({ ...d, textures: [...d.textures, texture], particles: [...(d.particles ?? []), entry] }));
            open(PARTICLE_PREFIX + entry.id);
        } else {
            const e = kind === "command" ? newCommandEntry(data) : newLookEntry(data);
            setData(d => ({ ...d, particles: [...(d.particles ?? []), e] }));
            open(PARTICLE_PREFIX + e.id);
        }
        close(NEW);
    }
    const [name, setName] = memory.use("name", "");
    const [dims, setDims] = memory.use("dims", { w: 16, h: 16 });
    const [frames, setFrames] = memory.use("frames", "2");
    const [animated, setAnimated] = memory.use("animated", false);
    const animatable = data.kind !== BEDROCK && !!animationFormat(data.version, folder + "/" + name.trim());

    useEffect(() => {
        if (memory.get("restored")) return;
        memory.set("restored", true);
        api().storage.get<{ folder?: string, size?: string }>("newTexture", {}).then(p => {
            if (p?.folder && folders.includes(p.folder) && !presetUsed.current && shared.get("img.newFolder") == null) setFolder(p.folder);
            if (p?.size && /^\d+(x\d+)?$/.test(p.size)) { const c = parseSize(p.size); if (sizeOk(c.w) && sizeOk(c.h)) setDims(c); }
        });
    }, []);

    const path = folder ? folder + "/" + name.trim() : name.trim();
    const taken = data.textures.some(t => t.path === path);
    const ok = PATH.test(path) && !!name.trim() && !taken && sizeOk(dims.w) && sizeOk(dims.h);

    function create() {
        if (!ok) return;
        const { w, h } = dims;
        const layer = newLayer(w, h, "Layer 1");
        const anim = animatable && animated;
        const count = anim ? Number(frames) : 1;
        const list = Array.from({ length: count }, (_, i) => ({ id: uid(), layers: i === 0 ? [layer] : [{ ...layer, px: new Array(w * h).fill(0) }], active: layer.id }));
        const t: Texture = { id: crypto.randomUUID(), path, w, h, layers: list[0].layers, active: layer.id, frames: list, frame: 0, anim: { ...DEFAULT_ANIM }, animated: anim };
        setData(d => ({ ...d, textures: [...d.textures, t] }));
        api().storage.set("newTexture", { folder, size: `${w}x${h}` }).catch(() => { });
        setName("");
        open(t.id);
        close(NEW);
    }

    const kindIds = [...kinds.map(k => k.id), ...extra.map(n => n.key)];
    const kindBar = (
        <div className="choice" data-new-kind style={{ margin: "8px 12px" }}>
            <KeyActions map={{
                "new.create": () => docQuery('[data-action="create"]')?.click(),
                "new.kindPrev": () => setKind(cycle(kindIds, kind, -1)),
                "new.kindNext": () => setKind(cycle(kindIds, kind, 1))
            }} />
            {kinds.map(k => (
                <div key={k.id} className={"choiceItem" + (k.id === kind ? " chosen" : "")} title={L(k.title)} data-kind={k.id} onClick={() => setKind(k.id)}
                    style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <Icon name={k.icon} size={12} color="var(--stressText)" />{L(k.title)}
                </div>
            ))}
            {extra.map(n => (
                <div key={n.key} className={"choiceItem" + (n.key === kind ? " chosen" : "")} title={L(n.title)} data-kind={n.key} onClick={() => setKind(n.key)}
                    style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    {n.icon && <SvgIcon svg={n.icon} size={12} color="var(--stressText)" />}{L(n.title)}
                </div>
            ))}
        </div>
    );

    if (item) {
        const Form = item.Form;
        return (
            <div className="page" data-new-item={item.key}>
                {kindBar}
                <Form
                    project={project}
                    namespace={data.namespace}
                    modFolder={data.mod?.folder}
                    folder={clicked || undefined}
                    textures={data.textures.map(t => t.path)}
                    shared={shared}
                    memory={memory}
                    open={open}
                    done={() => close(NEW)}
                    createTextures={(list: NewTextureSpec[]) => {
                        const made = makeTextures(Array.isArray(list) ? list : [], data.textures.map(t => t.path));
                        if (made.length) setData(d => ({ ...d, textures: [...d.textures, ...made.filter(t => !d.textures.some(x => x.path === t.path))] }));
                        return made.map(t => t.id);
                    }}
                    createModel={(spec: NewModelSpec) => createModel(setData, spec)} />
            </div>
        );
    }

    if (kind !== "texture") return (
        <div className="page">
            {kindBar}
            {kind === "spec" && <div className="formRow"><ParticlePackage data={data} setData={setData} /></div>}
            {kind === "fx" && (
                <div className="formRow">
                    <div className="choice" data-fx-templates title={L("Template")}>
                        {TEMPLATES.map(t => (
                            <div key={t.id} className={"choiceItem" + (t.id === template ? " chosen" : "")} title={L(t.title)} data-template={t.id} onClick={() => setTemplate(t.id)}
                                style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <Icon name={t.icon} size={12} color="var(--stressText)" />{L(t.title)}
                            </div>
                        ))}
                    </div>
                </div>
            )}
            {kind === "fx" && data.kind === "forge-mod" && <div className="formRow"><ParticlePackage data={data} setData={setData} /></div>}
            <div className="formRow">
                <div className="squareButton" title={L("Create")} onClick={createParticle} data-action="create">
                    <Icon name="plus" size={13} />
                </div>
            </div>
        </div>
    );

    return (
        <div className="page">
            {kindBar}
            <div className="formRow">
                <span className="dim" data-new-path style={{ whiteSpace: "nowrap" }}>{texRoot(data)}/{folder ? folder + "/" : ""}</span>
                <input className={"textInput" + (!name.trim() || ok ? "" : " invalid")} value={name} placeholder={L("Name")} spellCheck={false} data-field="name" autoFocus
                    onChange={e => setName(e.target.value.toLowerCase())} onKeyDown={e => e.key === "Enter" && create()} />
                <span className="dim">.png</span>
                <div className={"squareButton" + (ok ? "" : " disabled")} title={L("Create")} onClick={create} data-action="create">
                    <Icon name="plus" size={13} />
                </div>
            </div>
            <div className="formRow">
                <div style={{ display: "flex", alignItems: "center", gap: 4 }} data-custom-size title={L("Size")}>
                    <input className={"textInput" + (sizeOk(dims.w) ? "" : " invalid")} type="number" min={1} max={MAX_SIZE} value={dims.w || ""} title={L("Width")} data-field="size-w"
                        style={{ width: 56 }} onChange={e => setDims(c => ({ ...c, w: Math.floor(+e.target.value) }))} onKeyDown={e => e.key === "Enter" && create()} />
                    <span className="dim small">×</span>
                    <input className={"textInput" + (sizeOk(dims.h) ? "" : " invalid")} type="number" min={1} max={MAX_SIZE} value={dims.h || ""} title={L("Height")} data-field="size-h"
                        style={{ width: 56 }} onChange={e => setDims(c => ({ ...c, h: Math.floor(+e.target.value) }))} onKeyDown={e => e.key === "Enter" && create()} />
                </div>
                <div className="choice" title={L("Size")}>
                    {SIZES.map(s => {
                        const d = parseSize(s);
                        return <div key={s} className={"choiceItem" + (d.w === dims.w && d.h === dims.h ? " chosen" : "")} data-size={s} onClick={() => setDims(d)}>{s}</div>;
                    })}
                </div>
                {animatable && (
                    <div className="choice" data-animated-choice>
                        <div className={"choiceItem" + (animated ? "" : " chosen")} title={L("Static")} data-animated="no" onClick={() => setAnimated(false)}
                            style={{ display: "flex", alignItems: "center" }}><Icon name="image" size={12} color="var(--stressText)" /></div>
                        <div className={"choiceItem" + (animated ? " chosen" : "")} title={L("Animated")} data-animated="yes" onClick={() => setAnimated(true)}
                            style={{ display: "flex", alignItems: "center" }}><Icon name="film" size={12} color="var(--stressText)" /></div>
                    </div>
                )}
                {animatable && animated && (
                    <div className="choice" title={L("Frames")} data-frames-choice>
                        {FRAME_COUNTS.map(s => (
                            <div key={s} className={"choiceItem" + (s === frames ? " chosen" : "")} data-frames={s} onClick={() => setFrames(s)}>{s}</div>
                        ))}
                    </div>
                )}
            </div>
            <Bar>{texRoot(data)}/</Bar>
            {folders.length > 0 && <FolderPicker folders={folders} value={folder} onChange={f => setFolder(f === folder && !base.length ? "" : f)} />}
        </div>
    );
}

function TextureDoc(props: DocumentProps<PackData>) {
    const { data, setData, docId, close } = props;
    const t = normalize(data.textures.find(t => t.id === docId)!);
    const [path, setPath] = useState(t.path);
    const anim = animationFormat(data.version, t.path);
    const isAnim = t.animated ?? t.frames.length > 1;
    const [armed, setArmed] = useState(false);
    const ok = PATH.test(path) && !data.textures.some(o => o.id !== t.id && o.path === path);

    function rename() {
        if (ok && path !== t.path) setData(d => ({ ...d, textures: d.textures.map(o => o.id === t.id ? { ...o, path } : o) }));
        else setPath(t.path);
    }

    function remove() {
        if (!armed) return setArmed(true);
        close(t.id);
        setData(d => ({ ...d, icon: d.icon === t.id ? null : d.icon, textures: d.textures.filter(o => o.id !== t.id) }));
    }

    return (
        <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
            <Bar>
                {t.target ? <span data-target={t.target}>{t.target}</span> : t.iconOnly ? <span>pack.png</span> : customKinds.get(data.kind)?.noPath ? null : (
                    <>
                        <span className="dim" style={{ minWidth: 0, flexShrink: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", direction: "rtl" }}>{texRoot(data)}/</span>
                        <input className={"textInput" + (ok ? "" : " invalid")} style={{ height: 26, width: 260, minWidth: 80, flexShrink: 1 }} value={path} spellCheck={false} data-field="path"
                            onChange={e => setPath(e.target.value.toLowerCase())} onBlur={rename} onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
                        <span className="dim">.png</span>
                    </>
                )}
                <span className="dim small">{t.w}×{t.h}</span>
                {t.origin && (
                    <span title={L("Based on {origin}. Do not redistribute.", { origin: t.origin })} data-origin={t.origin} style={{ display: "flex", alignItems: "center" }}>
                        <Icon name="cube" size={11} color="var(--danger)" />
                    </span>
                )}
                {isAnim && (
                    <span className="dim small" title={anim ? L("Animated (.png.mcmeta)") : L("Not animated in this folder. Only the first frame is exported.")}
                        style={{ display: "flex", alignItems: "center", gap: 4, color: anim ? undefined : "var(--danger)" }}>
                        <Icon name="film" size={11} color={anim ? "var(--darkText)" : "var(--danger)"} />{t.frames.length}
                    </span>
                )}
                <div className="barRight">
                    <RefButton setData={setData} doc={t.id} />
                    <ViewOptions shared={props.shared} />
                    <div className={"barButton" + (armed ? " armed" : "")} title={L("Delete Texture")} onClick={remove} onMouseLeave={() => setArmed(false)} data-action="delete">
                        <Icon name={armed ? "check" : "trash"} size={12} color={armed ? "var(--danger)" : "var(--darkText)"} />
                    </div>
                </div>
            </Bar>
            <TextureKeys {...props} activeDoc={t.id} />
            <KeyActions map={{
                "texture.delete": remove,
                "texture.path": () => { const el = docQuery<HTMLInputElement>('[data-field="path"]'); el?.focus(); el?.select(); }
            }} />
            <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                    <CanvasDoc {...props} />
                </div>
                {t.modelView && (
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", borderLeft: "1px solid var(--subBorder)" }} data-model-view>
                        <ModelSide {...props} tex={t} />
                    </div>
                )}
            </div>
        </div>
    );
}

function linkModel(d: PackData, texId: string, modelId: string | null): PackData {
    return {
        ...d,
        textures: d.textures.map(t => t.id === texId ? { ...t, model: modelId ?? undefined } : t),
        models: (d.models ?? []).map(m => {
            if (m.id !== modelId || Object.values(m.bind).includes(texId)) return m;
            const keys = Object.keys(m.bind);
            const key = keys.find(k => !m.bind[k] || !d.textures.some(t => t.id === m.bind[k])) ?? m.slot ?? keys[0];
            return key ? { ...m, bind: { ...m.bind, [key]: texId }, slot: key } : m;
        })
    };
}

function ModelSide(props: DocumentProps<PackData> & { tex: Texture }) {
    const { data, setData, tex } = props;
    const models = data.models ?? [];
    const uses = (m: ModelEntry) => Object.values(m.bind).includes(tex.id);
    const sorted = [...models].sort((a, b) => Number(uses(b)) - Number(uses(a)) || a.name.localeCompare(b.name));
    const model = models.find(m => m.id === tex.model) ?? null;
    const importForTexture = async () => {
        const before = new Set(models.map(m => m.id));
        await importModel({ ...props, activeDoc: tex.id, open: () => { } } as WorkspaceContext<PackData>);
        setData(d => {
            const added = (d.models ?? []).find(m => !before.has(m.id));
            return added ? linkModel(d, tex.id, added.id) : d;
        });
    };
    const closeView = () => setData(d => ({ ...d, textures: d.textures.map(t => t.id === tex.id ? { ...t, modelView: false } : t) }));
    return (
        <>
            <KeyActions map={{ "texture.modelImport": importForTexture, "texture.modelClose": closeView }} />
            <div style={{ display: "flex", alignItems: "center", gap: 6, height: 30, padding: "0 6px", borderBottom: "1px solid var(--subBorder)", flexShrink: 0 }}>
                <Icon name="cube" size={12} color="var(--darkText)" />
                <select value={model?.id ?? ""} title={L("Model")} data-field="texture-model" onChange={e => setData(d => linkModel(d, tex.id, e.target.value || null))}
                    style={{ flex: 1, minWidth: 0, height: 22, backgroundColor: "var(--subSubBackground)", border: "1px solid var(--primaryBorder)", font: "inherit", fontSize: 12, outline: "none" }}>
                    <option value="">-</option>
                    {sorted.map(m => <option key={m.id} value={m.id}>{m.name}{uses(m) ? "" : " +"}</option>)}
                </select>
                <IconButton name="fileImport" title={L("Import Model")} data="texture-model-import" size={12} onClick={importForTexture} />
                <IconButton name="xmark" title={L("Close Model View")} data="texture-model-close" size={12} onClick={closeView} />
            </div>
            <div style={{ flex: 1, minHeight: 0 }}>
                {model
                    ? <ModelDoc key={model.id} {...props} docId={MODEL_PREFIX + model.id} />
                    : <div className="centerMessage dim small">{models.length ? L("Choose a model.") : L("No models.")}</div>}
            </div>
        </>
    );
}

export type ModelExtraProps = DocumentProps<PackData> & { entry: ModelEntry };
export type ModelExtra = { id: string, match: (entry: ModelEntry) => boolean, Bar?: ComponentType<ModelExtraProps>, Side?: ComponentType<ModelExtraProps> };

const modelExtras: ModelExtra[] = [];

export function addModelExtra(extra: ModelExtra) {
    if (!extra || typeof extra.id !== "string" || typeof extra.match !== "function" || modelExtras.some(x => x.id === extra.id)) return;
    modelExtras.push(extra);
}

function ModelPage(props: DocumentProps<PackData> & { entry: ModelEntry }) {
    const { entry, setData, close } = props;
    const [armed, setArmed] = useState(false);
    const extras = modelExtras.filter(x => { try { return x.match(entry); } catch { return false; } });
    function remove() {
        if (!armed) return setArmed(true);
        removeModel({ close, setData }, props.data, entry);
    }
    return (
        <div style={{ height: "100%", display: "flex", flexDirection: "column" }} onMouseLeave={() => setArmed(false)}>
            <PaintKeys {...props} />
            <ModelBar entry={entry} remove={remove} armed={armed} shared={props.shared} setData={props.setData} />
            {extras.map(x => x.Bar && <x.Bar key={x.id} {...props} entry={entry} />)}
            <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                    <ModelDoc {...props} />
                </div>
                {extras.map(x => x.Side && <x.Side key={x.id} {...props} entry={entry} />)}
            </div>
        </div>
    );
}

function Document(props: DocumentProps<PackData>) {
    return (
        <DocFocus.Provider value={props.focused !== false}>
            <BarSlot.Provider value={props.barSlot ?? null}>
                <DocumentBody {...props} />
            </BarSlot.Provider>
        </DocFocus.Provider>
    );
}

function DocumentBody(props: DocumentProps<PackData>) {
    const [, bump] = useState(0);
    useEffect(() => {
        const off = onAtlases(() => bump(n => n + 1));
        loadAtlases(props.data.version);
        return off;
    }, [props.data.version]);
    useEffect(() => { refreshMod(props); }, [props.project.id]);
    useEffect(() => { trackChanges(props); }, [props.data.textures, props.data.models, props.data.particles, props.data.mod, props.data.code, props.data.version, props.data.namespace, props.data.codeKey]);
    useEffect(() => { scheduleLive(props.project.id, props.project.name, props.data); }, [props.data, props.project.name]);
    useEffect(() => { scheduleZip(props.project.id, props.data, props.setData); }, [props.data.textures, props.data.particles, props.data.icon, props.data.description, props.data.version, props.data.format, props.data.namespace, props.data.zipFile?.path]);
    useEffect(() => () => { const st = zipStates.get(props.project.id); if (st?.pending) { clearTimeout(st.timer); runZip(props.project.id); } }, []);
    if (props.docId === SETTINGS) return props.data.kind === BEDROCK ? <BedrockSettings {...props} /> : <Settings {...props} />;
    if (props.docId === MODRINTH) return <ModrinthDoc {...props} />;
    if (props.docId.startsWith(REF)) return <RefDoc key={props.docId} {...props} />;
    if (props.docId.startsWith(DISK)) return <DiskDoc key={props.docId} folder={props.data.mod?.folder} docId={props.docId} />;
    if (props.docId.startsWith(DISK_MODEL)) return <DiskModel key={props.docId} {...props} />;
    if (props.docId.startsWith(TEX_MODEL)) return <TexModel key={props.docId} {...props} />;
    const model = findModel(props.data, props.docId);
    if (model) return <ModelPage key={props.docId} {...props} entry={model} />;
    const particle = findParticle(props.data, props.docId);
    if (particle) return <ParticleDoc key={props.docId} props={props} entry={particle} />;
    if (props.docId === NEW) return <NewTexture {...props} />;
    if (!props.data.textures.some(t => t.id === props.docId)) return null;
    const Extra = customKinds.get(props.data.kind)?.Extra;
    return (
        <>
            {Extra && <Extra textures={props.data.textures} setData={props.setData} />}
            <TextureDoc key={props.docId} {...props} />
        </>
    );
}

const looseJobs = new Map<string, Promise<string>>();

function openLoose(ctx: WorkspaceContext<PackData>, file: string) {
    const key = ctx.project.id + "\u0000" + file;
    let job = looseJobs.get(key);
    if (!job) {
        job = (async () => {
            const have = (ctx.data.models ?? []).find(m => m.loose && m.file === file);
            if (have) return have.id;
            const folder = ctx.data.mod?.folder;
            if (!folder) throw new Error(L("No mod folder"));
            const entry = await readLooseModel(ctx.data.textures, folder, file);
            ctx.setData(d => ({ ...d, models: [...(d.models ?? []).filter(m => !(m.loose && m.file === file)), entry] }));
            return entry.id;
        })().finally(() => looseJobs.delete(key));
        looseJobs.set(key, job);
    }
    return job;
}

function DiskModel(props: DocumentProps<PackData>) {
    const file = props.docId.slice(DISK_MODEL.length);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        let alive = true;
        openLoose(props, file).then(id => {
            if (!alive) return;
            props.open(MODEL_PREFIX + id);
            props.close(props.docId);
        }, e => {
            if (alive) setError(`${file.split("/").pop()}: ${e instanceof Error ? e.message : String(e)}`);
        });
        return () => { alive = false; };
    }, [file]);
    return <div className="centerMessage dim">{error ?? ""}</div>;
}

function TexModel(props: DocumentProps<PackData>) {
    useEffect(() => {
        const { tex, model } = texModelIds(props.docId);
        const m = (props.data.models ?? []).find(x => x.id === model);
        const key = m && Object.keys(m.bind).find(k => m.bind[k] === tex);
        if (m && key && m.slot !== key) props.setData(d => ({ ...d, models: (d.models ?? []).map(x => x.id === model ? { ...x, slot: key } : x) }));
        if (m) props.open(MODEL_PREFIX + model);
        props.close(props.docId);
    }, [props.docId]);
    return null;
}

function activeTexture(ctx: WorkspaceContext<PackData>) {
    const id = docTextureId(ctx.data, ctx.activeDoc);
    return id && ctx.data.textures.some(t => t.id === id) ? id : null;
}

async function importModel(ctx: WorkspaceContext<PackData>, folder = "") {
    const file = await api().files.openText({ filters: [{ name: "Model", extensions: ["json", "obj"] }] });
    if (!file) return;
    if (/\.json$/i.test(file.name)) await loadParents(file.text);
    let r: ReturnType<typeof prepareModel>;
    try {
        r = prepareModel(ctx.data.textures, file.name, file.text, false, !/\.obj$/i.test(file.name));
        if (/\.obj$/i.test(file.name)) bindByName(r.entry, ctx.data.textures);
    } catch (e) {
        api().notify(`${file.name}: ${e instanceof Error ? e.message : String(e)}`, "error");
        return;
    }
    const { created } = r;
    const entry = folder ? { ...r.entry, name: folder + "/" + r.entry.name } : r.entry;
    ctx.setData(d => ({ ...d, textures: [...d.textures, ...created], models: [...(d.models ?? []), entry] }));
    ctx.open(MODEL_PREFIX + entry.id);
    if (created.length) api().notify(`${created.length} new textures: ${created.map(t => t.path).join(", ")}`);
}

export function addModels(ctx: WorkspaceContext<PackData>, list: { name: string, text: string }[]) {
    const have = new Set((ctx.data.models ?? []).map(m => m.name));
    const textures = [...ctx.data.textures];
    const entries: ModelEntry[] = [];
    const created: Texture[] = [];
    for (const item of list) {
        if (have.has(item.name)) continue;
        const r = prepareModel(textures, item.name, item.text, true);
        textures.push(...r.created);
        created.push(...r.created);
        entries.push(r.entry);
    }
    if (!entries.length) {
        const first = (ctx.data.models ?? []).find(m => m.name === list[0]?.name);
        if (first) ctx.open(MODEL_PREFIX + first.id);
        return { models: 0, textures: 0 };
    }
    ctx.setData(d => ({ ...d, textures: [...d.textures, ...created], models: [...(d.models ?? []), ...entries] }));
    for (const e of entries) ctx.open(MODEL_PREFIX + e.id);
    return { models: entries.length, textures: created.length };
}

export function addTextures(ctx: WorkspaceContext<PackData>, list: Texture[], options: { open?: (t: Texture) => boolean, shader?: boolean } = {}) {
    const have = new Set(ctx.data.textures.map(t => t.path));
    const fresh = list.filter(t => !have.has(t.path));
    if (fresh.length) ctx.setData(d => ({ ...d, textures: [...d.textures, ...fresh.filter(t => !d.textures.some(x => x.path === t.path))] }));
    const pick = options.open ?? (() => true);
    const paths = new Set(list.map(t => t.path));
    const first = fresh.find(pick) ?? ctx.data.textures.find(t => paths.has(t.path) && pick(t));
    if (first) ctx.open(first.id);
    if (options.shader) canvasView.set({ shader: true });
    return fresh.length;
}

function textureTarget(ctx: WorkspaceContext<PackData>, redo: boolean) {
    const t = activeTexture(ctx);
    if (!t) return { id: null, seq: -1 };
    const raw = ctx.data.textures.find(x => x.id === t)!;
    const lt = findLight(ctx.data, normalize(raw));
    const seqOf = (id: string) => { const h = history(ctx.project.id, id); return topSeq(redo ? h.redo : h.undo); };
    const ts = seqOf(t), ls = lt ? seqOf(lt.id) : -1;
    return ls > ts ? { id: lt!.id, seq: ls } : { id: t, seq: ts };
}

function undoTarget(ctx: WorkspaceContext<PackData>, redo: boolean): "model" | "texture" | "particle" | null {
    const pe = findParticle(ctx.data, ctx.activeDoc);
    if (pe) {
        const h = history(ctx.project.id, PARTICLE_PREFIX + pe.id);
        return topSeq(redo ? h.redo : h.undo) >= 0 ? "particle" : null;
    }
    const ts = textureTarget(ctx, redo).seq;
    const m = findModel(ctx.data, ctx.activeDoc);
    const mh = m ? history(ctx.project.id, MODEL_PREFIX + m.id) : null;
    const ms = mh ? topSeq(redo ? mh.redo : mh.undo) : -1;
    if (ms < 0 && ts < 0) return null;
    return ms > ts ? "model" : "texture";
}

function canUndo(ctx: WorkspaceContext<PackData>, redo: boolean) {
    return !!undoTarget(ctx, redo);
}

function undo(ctx: WorkspaceContext<PackData>, redo: boolean) {
    const target = undoTarget(ctx, redo);
    if (target === "particle") {
        const pe = findParticle(ctx.data, ctx.activeDoc);
        if (pe) undoParticle(ctx, pe, redo);
        return;
    }
    if (target === "model") {
        const m = findModel(ctx.data, ctx.activeDoc);
        if (m) undoModel(ctx, m, redo);
        return;
    }
    const t = textureTarget(ctx, redo).id;
    if (t) undoTexture(ctx, t, redo);
}

const isModelDoc = (ctx: WorkspaceContext<PackData>) => !!findModel(ctx.data, ctx.activeDoc);
const viewCommands: Command<PackData>[] = ([
    ["center", "Center View", "F"], ["front", "Front View", "1"], ["back", "Back View", "Ctrl+1"], ["right", "Right View", "3"],
    ["left", "Left View", "Ctrl+3"], ["top", "Top View", "7"], ["bottom", "Bottom View", "Ctrl+7"], ["reset", "Reset View", "Home"]
] as [ViewCommand, string, string][]).map(([cmd, title, shortcut]) => ({ id: "view-" + cmd, title, menu: "View", shortcut, context: "Model", enabled: isModelDoc, run: () => emitView(cmd) }));

const isTextureDoc = (ctx: WorkspaceContext<PackData>) => !findModel(ctx.data, ctx.activeDoc) && !!ctx.data.textures.find(t => t.id === ctx.activeDoc);
const canvasCommands: Command<PackData>[] = [
    { id: "canvas-fit", title: "Fit Canvas", menu: "View", context: "Texture", enabled: isTextureDoc, run: () => emitFit() },
    {
        id: "model-view", title: "Model View", menu: "View", context: "Texture", enabled: isTextureDoc,
        checked: ctx => !!ctx.data.textures.find(t => t.id === ctx.activeDoc)?.modelView,
        run: ctx => ctx.setData(d => ({ ...d, textures: d.textures.map(t => t.id === ctx.activeDoc ? { ...t, modelView: !t.modelView } : t) }))
    },
    { id: "canvas-loop", title: "Tiled View", menu: "View", context: "Texture", enabled: isTextureDoc, checked: () => canvasView.get().loop, run: () => canvasView.set({ loop: !canvasView.get().loop }) },
    { id: "canvas-rotate", title: "Random Tile Rotation", menu: "View", context: "Texture", enabled: ctx => isTextureDoc(ctx) && canvasView.get().loop, checked: () => canvasView.get().rotate, run: () => canvasView.set({ rotate: !canvasView.get().rotate }) },
    { id: "canvas-shuffle", title: "Shuffle Tiles", menu: "View", context: "Texture", enabled: ctx => isTextureDoc(ctx) && canvasView.get().loop && canvasView.get().rotate, run: () => canvasView.set({ seed: canvasView.get().seed + 1 }) },
    { id: "canvas-seams", title: "Tile Seams", menu: "View", context: "Texture", enabled: ctx => isTextureDoc(ctx) && canvasView.get().loop, checked: () => canvasView.get().seams, run: () => canvasView.set({ seams: !canvasView.get().seams }) },
    { id: "canvas-edges", title: "Edge Pairs", menu: "View", context: "Texture", enabled: ctx => { const t = ctx.data.textures.find(x => x.id === ctx.activeDoc); return isTextureDoc(ctx) && !!t && t.w === t.h; }, checked: () => canvasView.get().edges, run: () => canvasView.set({ edges: !canvasView.get().edges }) },
    { id: "canvas-check", title: "Seam Check", menu: "View", context: "Texture", enabled: isTextureDoc, checked: () => canvasView.get().check, run: () => canvasView.set({ check: !canvasView.get().check }) },
    { id: "canvas-shader", title: "Shader Preview", menu: "View", context: "Texture", enabled: isTextureDoc, checked: () => canvasView.get().shader, run: () => canvasView.set({ shader: !canvasView.get().shader }) },
    { id: "canvas-cube", title: "Cube Preview", menu: "View", context: "Texture", enabled: isTextureDoc, checked: () => canvasView.get().cube, run: () => canvasView.set({ cube: !canvasView.get().cube }) }
];

const templateCommands: Command<PackData>[] = [
    { id: "template-mark", title: "Use Current As Template", menu: "File", run: ctx => ctx.setData(d => ({ ...d, textures: markTemplate(d.textures.map(t => ({ ...t }))) })) },
    { id: "template-clear", title: "Clear Template", menu: "File", enabled: ctx => ctx.data.textures.some(t => t.base || t.cut), run: ctx => ctx.setData(d => ({ ...d, textures: d.textures.map(({ base: _, cut: __, ...t }) => t) })) }
];

const liveCommand: Command<PackData> = { id: "live", icon: liveSvg, title: "Live Test", label: "Live", place: "status", menu: "File", checked: ctx => !!ctx.data.live, run: async ctx => {
    const id = ctx.project.id;
    const live = !ctx.data.live;
    const java = ctx.data.kind !== BEDROCK;
    const s = liveStates.get(id);
    if (!live) {
        ctx.setData(d => ({ ...d, live }));
        if (s) {
            clearTimeout(s.timer);
            s.pending = undefined;
            for (let i = 0; s.running && i < 100; i++) await new Promise(r => setTimeout(r, 50));
            s.folder = undefined;
            s.error = undefined;
            s.written.clear();
        }
        if (java) await api().minecraft.javaDevPack(liveName(id), true, ctx.data.liveRoot).catch(() => { });
        return;
    }
    if (s) { s.folder = undefined; s.error = undefined; }
    let liveRoot = ctx.data.liveRoot;
    if (java && !liveRoot) {
        const guess = ctx.data.kind === "forge-mod" ? ctx.data.mod?.folder ?? null : undefined;
        if (guess !== null && await liveProbe(id, guess)) liveRoot = guess;
        else {
            liveRoot = await pickLiveRoot(id) ?? undefined;
            if (!liveRoot) return;
        }
    }
    ctx.setData(d => ({ ...d, live, liveRoot }));
    scheduleLive(id, ctx.project.name, { ...ctx.data, live, liveRoot });
} };

const liveRootCommand: Command<PackData> = { id: "live-folder", icon: folderSvg, title: "Live Test Folder", place: "status", menu: "File", run: async ctx => {
    const liveRoot = await pickLiveRoot(ctx.project.id);
    if (!liveRoot) return;
    ctx.setData(d => ({ ...d, liveRoot }));
    scheduleLive(ctx.project.id, ctx.project.name, { ...ctx.data, liveRoot });
} };

function commands(kind: PackKind): Command<PackData>[] {
    const list: Command<PackData>[] = [
        { id: "new", icon: plusSvg, title: "New", menu: "File", run: ctx => ctx.open(NEW) },
        { id: "import-model", icon: svgs.fileImport, title: "Import Model", menu: "File", run: ctx => importModel(ctx) },
        { id: "modrinth", title: "Modrinth", menu: "File", run: ctx => ctx.open(MODRINTH) },
    ];
    if (kind === BEDROCK) {
        list.splice(1, 2);
        list.push({ id: "zip", icon: zipSvg, title: "Export .mcpack", menu: "File", run: exportZip });
        list.push({ id: "folder", icon: folderSvg, title: "Export to Folder", menu: "File", run: exportPackFolder });
        list.push(liveCommand);
        list.push({ id: "migrate", title: "Migrate Version", menu: "Settings", run: async ctx => {
            const r = await migrateBedrock({ version: ctx.data.version, namespace: ctx.data.namespace, textures: ctx.data.textures }, ctx.project.name, t => textureOutput(ctx.data, t));
            if (!r) return;
            const keep = new Set(r.textures.map(t => t.id));
            for (const t of ctx.data.textures) if (!keep.has(t.id)) ctx.close(t.id);
            ctx.setData(d => ({ ...d, version: r.version, textures: r.textures }));
        } });
        list.push(...templateCommands);
    } else if (kind === "resourcepack") {
        list.push({ id: "zip", icon: zipSvg, title: "Export .zip", menu: "File", run: exportZip });
        list.push({ id: "zip-edit", title: "Edit Zip", menu: "File", checked: ctx => !!ctx.data.zipFile, run: toggleZip });
        list.push({ id: "folder", icon: folderSvg, title: "Export to Folder", menu: "File", run: exportPackFolder });
        list.push(liveCommand, liveRootCommand);
        list.push({ id: "migrate", title: "Migrate Version", menu: "Settings", run: async ctx => {
            const r = await migratePack({ version: ctx.data.version, namespace: ctx.data.namespace, textures: ctx.data.textures }, ctx.project.name, t => textureOutput(ctx.data, t));
            if (!r) return;
            const keep = new Set(r.textures.map(t => t.id));
            for (const t of ctx.data.textures) if (!keep.has(t.id)) ctx.close(t.id);
            const move = (f: string) => { const i = f.indexOf("/"), head = i < 0 ? f : f.slice(0, i); const base = head === "blocks" ? "block" : head === "items" ? "item" : head; return textureFolder(r.version, base) + (i < 0 ? "" : f.slice(i)); };
            ctx.setData(d => ({ ...d, version: r.version, format: r.format, textures: r.textures, ...(d.folders ? { folders: [...new Set(d.folders.map(move))] } : {}) }));
        } });
        list.push(...templateCommands);
    } else {
        list.push({ id: "mod", icon: svgs.save, label: "Save", title: "Save to Mod Project", menu: "File", run: exportMod, enabled: ctx => !ctx.data.mod || !!ctx.data.unsaved, attention: ctx => !ctx.data.mod || !!ctx.data.unsaved });
        list.push({ id: "mod-reload", icon: svgs.redo, title: "Reload Folder", menu: "File", run: reloadMod });
        list.push(liveCommand, liveRootCommand);
    }
    list.push(
        { id: "undo", title: "Undo", menu: "Edit", shortcut: "Ctrl+Z", enabled: ctx => canUndo(ctx, false), run: ctx => undo(ctx, false) },
        { id: "redo", title: "Redo", menu: "Edit", shortcut: "Ctrl+Y / Ctrl+Shift+Z", enabled: ctx => canUndo(ctx, true), run: ctx => undo(ctx, true) },
        ...selectCommands,
        ...canvasCommands,
        ...viewCommands,
        { id: "settings", icon: gearSvg, title: kind === "forge-mod" ? "Mod Settings" : "Pack Settings", menu: "Settings", run: ctx => ctx.open(SETTINGS) }
    );
    return list;
}

function packThumb(data: PackData) {
    const t = data.textures.find(t => t.id === data.projectIcon) ?? data.textures.find(t => t.id === data.icon) ?? data.textures[0];
    return t ? thumb(t) : undefined;
}

const common = {
    explorer,
    watchExplorer: (get: () => PackData, refresh: () => void) => {
        const off = watchDisk(get, refresh);
        setParentSource(get);
        const warm = () => refreshGuessIndex(get());
        warm();
        window.addEventListener("focus", warm);
        return () => {
            off();
            window.removeEventListener("focus", warm);
        };
    },
    describe,
    Document,
    thumbnail: packThumb,
    projectIcon: (data: PackData) => { const t = data.textures.find(t => t.id === data.projectIcon) ?? data.textures.find(t => t.id === data.icon); return t ? thumb(t) : undefined; },
    initialDocs: (data: PackData) => data.textures.length ? [data.textures[0].id] : [NEW],
    settings: imageSettings,
    treeMenu,
    renameNode,
    moveNode,
    aiTools: [...aiTools, ...editTools],
    services: (ctx: WorkspaceContext<PackData>) => ({
        namespace: ctx.data.namespace,
        modFolder: ctx.data.mod?.folder,
        textures: () => ctx.data.textures.map(t => t.path),
        createTextures: (list: NewTextureSpec[]) => {
            const made = makeTextures(Array.isArray(list) ? list : [], ctx.data.textures.map(t => t.path));
            if (made.length) ctx.setData(d => ({ ...d, textures: [...d.textures, ...made.filter(t => !d.textures.some(x => x.path === t.path))] }));
            return made.map(t => t.path);
        },
        createModel: (spec: NewModelSpec) => createModel(ctx.setData, spec)
    })
};

function createModel(setData: WorkspaceContext<PackData>["setData"], spec: NewModelSpec): string | null {
    const name = typeof spec?.name === "string" ? spec.name.trim() : "";
    if (!name || (spec.format !== "java" && spec.format !== "obj") || typeof spec.source !== "string") return null;
    try {
        parseModel(spec.format, spec.source);
    } catch {
        return null;
    }
    const id = uid();
    const strings = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    setData(d => {
        const byPath = new Map(d.textures.map(t => [t.path, t.id]));
        const bind: Record<string, string | null> = {};
        for (const [k, p] of Object.entries(spec.bind ?? {})) bind[k] = byPath.get(String(p)) ?? null;
        const blend = strings(spec.blend);
        const tree = typeof spec.tree === "string" && !!spec.tree;
        const file = !tree && d.mod ? `${d.mod.resources}assets/${d.namespace}/models/${name}` : null;
        const entry: ModelEntry = {
            ...(file && !(d.models ?? []).some(m => m.file === file) ? { file } : {}),
            id, name, format: spec.format, source: spec.source, bind,
            slot: typeof spec.slot === "string" && spec.slot in bind ? spec.slot : Object.keys(bind)[0] ?? "",
            ...(typeof spec.tree === "string" && spec.tree ? { tree: spec.tree } : {}),
            ...(typeof spec.group === "string" && spec.group ? { group: spec.group } : {}),
            ...(blend.length ? { blend } : {}),
            ...(spec.ext && typeof spec.ext === "object" ? { ext: { ...spec.ext } } : {})
        };
        return { ...d, models: [...(d.models ?? []), entry] };
    });
    return MODEL_PREFIX + id;
}

export const resourcePack: ProjectType<PackData> = {
    ...common,
    id: "je-1.20.1-resourcepack",
    group: "Java Edition",
    name: "Resource Pack",
    description: "1.6.1 – " + JAVA_VERSIONS[0] + " · assets/<namespace>/textures",
    icon: PACK_ICON,
    iconName: "resourcePack",
    options: [
        { id: "source", label: "Source", step: "Source", choicesFrom: async () => (await api().files.installedPacks().catch(() => [])).length ? ["New", "Vanilla", "Installed", "Folder", "Zip"] : ["New", "Vanilla", "Folder", "Zip"], default: "New" },
        { id: "parts", label: "Textures", step: "Source", choices: ["block", "item", "block + item", "All"], default: "block", when: v => v.source === "Vanilla" },
        { id: "installed", label: "Pack", step: "Source", choicesFrom: async () => (await api().files.installedPacks()).map(p => p.name), default: "", required: true, when: v => v.source === "Installed",
            fill: async name => { const p = (await api().files.installedPacks()).find(x => x.name === name); return p ? fillPack(p.kind, p.path) : null; } },
        { id: "template", label: "Template", step: "Source", choices: ["Yes", "No"], default: "Yes", when: v => v.source !== "New" && v.source !== "Vanilla" },
        { id: "folder", label: "Folder", step: "Source", kind: "folder", default: "", required: true, when: v => v.source === "Folder", fill: f => fillPack("folder", f) },
        { id: "zip", label: "Zip", step: "Source", kind: "file", extensions: ["zip"], default: "", required: true, when: v => v.source === "Zip", fill: f => fillPack("zip", f) },
        { id: "edit", label: "Edit Zip", step: "Source", choices: ["Yes", "No"], default: "Yes", when: v => v.source === "Zip" || (v.source === "Installed" && /\.zip$/i.test(String(v.installed ?? ""))) },
        { id: "version", label: "Minecraft", choices: JAVA_VERSIONS, default: "1.20.1" },
        { id: "description", label: "Description", default: "" },
        { id: "namespace", label: "Namespace", default: "minecraft", pattern: "[a-z0-9_.-]+", required: true },
        { id: "icon", label: "pack.png", step: "Icon", kind: "image", default: "", generate: (_, name) => generateIcon(name) }
    ],
    create: async o => {
        const version = String(o.version || "1.20.1");
        const namespace = o.source === "Vanilla" ? "minecraft" : String(o.namespace || "minecraft");
        const installed = o.source === "Installed" ? (await api().files.installedPacks()).find(p => p.name === o.installed) : undefined;
        const source = installed ? installed.kind : o.source === "Folder" ? "folder" : o.source === "Zip" ? "zip" : null;
        const path = installed ? installed.path : source ? String(o[source] ?? "") : "";
        if (source && !path) throw new Error(L("Choose a pack."));
        const parts = o.parts === "All" ? [] : o.parts === "item" ? ["item"] : o.parts === "block + item" ? ["block", "item"] : ["block"];
        const found = o.source === "Vanilla" ? await vanillaTextures(version, parts) : source ? await packTextures(source, path, namespace, version) : { textures: [], failed: 0 };
        if (o.source === "Vanilla" || (source && o.template !== "No")) markTemplate(found.textures);
        if (source || o.source === "Vanilla") importNotice(found.textures.length, found.failed);
        const icon = o.icon ? await iconTexture(String(o.icon), version).catch(() => null) : null;
        const linkZip = source === "zip" && o.edit !== "No";
        if (linkZip) await api().files.rememberPicked(path).catch(() => { });
        const made: PackData = {
            kind: "resourcepack",
            version,
            format: packFormat(version),
            description: String(o.description ?? ""),
            namespace,
            icon: icon?.id ?? null,
            textures: [...(icon ? [icon] : []), ...found.textures]
        };
        return linkZip ? { ...made, zipFile: { path, keys: zipKeys(made) } } : made;
    },
    commands: commands("resourcepack"),
    panels: imagePanels,
    surfaces: imageSurfaces
};

export const forgeModPack: ProjectType<PackData> = {
    ...common,
    id: "je-1.20.1-forge-mod",
    group: "Java Edition",
    name: "Mod Resources",
    description: "Forge · NeoForge · Fabric · src/main/resources/assets/<mod_id>/textures",
    icon: MOD_ICON,
    iconName: "modProject",
    options: [
        { id: "folder", label: "Mod Folder", kind: "folder", default: "", required: true, fill: fillMod }
    ],
    create: async o => {
        const folder = String(o.folder ?? "");
        if (!folder) throw new Error(L("Choose a mod folder."));
        const info = await scanMod(folder);
        if (typeof info === "string") throw new Error(info);
        const linked = applyMod({ kind: "forge-mod", version: "", format: 15, description: "", namespace: "", icon: null, textures: [] }, info, true);
        if (!linked.namespace) throw new Error(L("mod_id was not found."));
        await api().files.remember(info.folder).catch(() => { });
        const found = await modTextures(linked, info);
        const models = await readModModels(linked.namespace, found.textures, info);
        importNotice(found.textures.length, found.failed);
        modelNotice(models.models.length, models.failed);
        const limit = limitNotice(linked.version, info.loader, info.targets, info.mappings);
        if (limit) api().notify(limit);
        return { ...linked, textures: found.textures, ...(models.models.length ? { models: models.models } : {}) };
    },
    initialDocs: (data: PackData) => [...(modLimits(data.version, data.mod?.loader, data.mod?.targets, data.mod?.mappings).length ? [SETTINGS] : []), data.textures.length ? data.textures[0].id : NEW],
    commands: commands("forge-mod"),
    panels: imagePanels,
    surfaces: imageSurfaces,
    panes: [{
        id: "gradle",
        title: "Gradle",
        icon: svgs.gradle,
        when: (data: PackData) => !!data.mod?.folder,
        Component: (p: WorkspaceContext<PackData> & { close: () => void }) => <GradlePane {...p} saveMod={() => { exportMod(p); }} />
    }]
};

const BEDROCK_ICON = `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="14" height="14" fill="#5a5a5a"/><rect x="1" y="1" width="14" height="5" fill="#5d9c3a"/><rect x="3" y="3" width="3" height="2" fill="#79c05a"/><rect x="9" y="2" width="4" height="2" fill="#79c05a"/><rect x="3" y="8" width="3" height="3" fill="#3f3f3f"/><rect x="9" y="10" width="4" height="3" fill="#3f3f3f"/></svg>`;

export const typeSvgs = { resourcePack: PACK_ICON, modProject: MOD_ICON, bedrockPack: BEDROCK_ICON };

export const bedrockPack: ProjectType<PackData> = {
    ...common,
    id: "be-resourcepack",
    group: "Bedrock Edition",
    name: "Resource Pack",
    description: "manifest.json · textures",
    icon: BEDROCK_ICON,
    iconName: "bedrockPack",
    options: [
        { id: "source", label: "Source", step: "Source", choices: ["New", "Vanilla", "Folder", "Zip"], default: "New" },
        { id: "parts", label: "Textures", step: "Source", choices: ["blocks", "items", "blocks + items", "All"], default: "blocks", when: v => v.source === "Vanilla" },
        { id: "template", label: "Template", step: "Source", choices: ["Yes", "No"], default: "Yes", when: v => v.source !== "New" && v.source !== "Vanilla" },
        { id: "folder", label: "Folder", step: "Source", kind: "folder", default: "", required: true, when: v => v.source === "Folder", fill: f => fillBedrock("folder", f) },
        { id: "zip", label: "Zip", step: "Source", kind: "file", extensions: ["mcpack", "zip"], default: "", required: true, when: v => v.source === "Zip", fill: f => fillBedrock("zip", f) },
        { id: "version", label: "Minecraft", choicesFrom: () => bedrockVersions(), default: "", required: true },
        { id: "description", label: "Description", default: "" },
        { id: "icon", label: "pack_icon.png", step: "Icon", kind: "image", default: "", generate: (_, name) => generateIcon(name) }
    ],
    create: async o => {
        const version = String(o.version || "");
        if (!version) throw new Error(L("Choose a version."));
        const source = o.source === "Folder" ? "folder" : o.source === "Zip" ? "zip" : null;
        const path = source ? String(o[source] ?? "") : "";
        if (source && !path) throw new Error(L("Choose a pack."));
        const parts = o.parts === "All" ? [] : o.parts === "items" ? ["items"] : o.parts === "blocks + items" ? ["blocks", "items"] : ["blocks"];
        const found = o.source === "Vanilla" ? { ...await bedrockVanillaTextures(version, parts), ids: null } : source ? await bedrockPackTextures(source, path, version) : { textures: [], failed: 0, ids: null };
        if (o.source === "Vanilla" || (source && o.template !== "No")) markTemplate(found.textures);
        if (source || o.source === "Vanilla") importNotice(found.textures.length, found.failed);
        const icon = o.icon ? await iconTexture(String(o.icon), version).catch(() => null) : null;
        return {
            kind: BEDROCK,
            version,
            format: 0,
            description: String(o.description ?? ""),
            namespace: "minecraft",
            icon: icon?.id ?? null,
            bedrock: found.ids ?? newIds(),
            textures: [...(icon ? [icon] : []), ...found.textures]
        };
    },
    commands: commands(BEDROCK),
    panels: imagePanels,
    surfaces: imageSurfaces
};

function BedrockSettings({ data, setData }: DocumentProps<PackData>) {
    const [desc, setDesc] = useState(data.description);
    const [ns, setNs] = useState(data.namespace);
    const nsOk = /^[a-z0-9_.-]+$/.test(ns);
    const row: React.CSSProperties = { display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderBottom: "1px solid var(--subBorder)", fontWeight: 100 };
    const label: React.CSSProperties = { width: 120, color: "var(--darkText)" };
    const ids = data.bedrock;
    return (
        <div className="page">
            <Bar>manifest.json <span className="dim small">{data.version}</span></Bar>
            <div style={row}>
                <span style={label}>{L("Minecraft")}</span>
                <span data-bedrock-version>{data.version}</span>
            </div>
            <div style={row}>
                <span style={label}>{L("Description")}</span>
                <input className="textInput" style={{ flex: 1 }} value={desc} spellCheck={false} data-field="description"
                    onChange={e => setDesc(e.target.value)} onBlur={() => desc !== data.description && setData(d => ({ ...d, description: desc }))}
                    onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
            </div>
            <div style={row}>
                <span style={label} title={L("Particle Namespace")}>{L("Namespace")}</span>
                <input className={"textInput" + (nsOk ? "" : " invalid")} style={{ width: 200 }} value={ns} spellCheck={false} data-field="namespace" title={L("Particle Namespace")}
                    onChange={e => setNs(e.target.value.toLowerCase())} onBlur={() => nsOk ? ns !== data.namespace && setData(d => ({ ...d, namespace: ns, particles: (d.particles ?? []).reduce((list, p) => p.kind === "fx" ? renameEffectRefs(list, identifier(d.namespace, p.name), identifier(ns, p.name)) : list, d.particles ?? []) })) : setNs(data.namespace)}
                    onKeyDown={e => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
            </div>
            {ids && ([["Header", ids.header], ["Module", ids.module]] as const).map(([k, v]) => (
                <div key={k} style={row}>
                    <span style={label}>{L(k)}</span>
                    <span className="dim" data-bedrock-uuid={k}>{v}</span>
                </div>
            ))}
        </div>
    );
}

export type TextureProjectSpec = {
    id: string,
    name: string,
    group?: string,
    description?: string,
    icon?: string,
    iconName?: string,
    single?: boolean,
    noExplorer?: boolean,
    noPath?: boolean,
    hidePanels?: string[],
    options?: ProjectOption[],
    kind: string,
    root: string,
    create: (options: Record<string, OptionValue>) => PackData | Promise<PackData>,
    initialDocs?: (data: PackData) => string[],
    projectIcon?: (data: PackData) => string | undefined,
    thumbnailTexture?: (data: PackData) => Texture | undefined,
    leafIcon?: (t: Texture, url: string) => string,
    Extra?: ComponentType<{ textures: Texture[], setData?: WorkspaceContext<PackData>["setData"] }>,
    commands?: Command<PackData>[]
};

export function textureProject(spec: TextureProjectSpec): ProjectType<PackData> {
    customKinds.set(spec.kind, { root: spec.root, leafIcon: spec.leafIcon, Extra: spec.Extra, noPath: spec.noPath });
    return {
        ...common,
        id: spec.id,
        group: spec.group,
        name: spec.name,
        description: spec.description,
        icon: spec.icon,
        iconName: spec.iconName,
        single: spec.single,
        noExplorer: spec.noExplorer,
        options: spec.options,
        create: spec.create,
        initialDocs: spec.initialDocs ?? (data => data.textures.length ? [data.textures[0].id] : []),
        projectIcon: data => { const t = data.textures.find(t => t.id === data.projectIcon); return t ? thumb(t) : spec.projectIcon ? spec.projectIcon(data) : spec.icon; },
        thumbnail: data => { const t = data.textures.find(x => x.id === data.projectIcon) ?? spec.thumbnailTexture?.(data); return t ? thumb(t) : undefined; },
        commands: [
            ...(spec.commands ?? []),
            { id: "undo", title: "Undo", menu: "Edit", shortcut: "Ctrl+Z", enabled: ctx => canUndo(ctx, false), run: ctx => undo(ctx, false) },
            { id: "redo", title: "Redo", menu: "Edit", shortcut: "Ctrl+Y / Ctrl+Shift+Z", enabled: ctx => canUndo(ctx, true), run: ctx => undo(ctx, true) },
            ...selectCommands,
            ...canvasCommands
        ],
        panels: imagePanels.filter(p => !spec.hidePanels?.includes(p.id)),
        surfaces: imageSurfaces
    };
}

export function openNewTexture(ctx: WorkspaceContext<PackData>) {
    ctx.open(NEW);
}

export function addPackCommands(list: Command<PackData>[]) {
    for (const type of [resourcePack, forgeModPack]) {
        const cmds = type.commands!;
        const at = cmds.findIndex(c => c.id === "import-model") + 1;
        cmds.splice(at, 0, ...list.filter(c => !cmds.some(x => x.id === c.id)));
    }
}

export { PACK_ICON };
