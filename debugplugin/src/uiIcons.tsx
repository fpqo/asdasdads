import { useEffect } from "react";
import type { WorkspaceContext } from "vmrm-sdk";
import type { PackData, TextureProjectSpec } from "../../defaultplugin/src/pack";
import { svgs } from "../../defaultplugin/src/icons";
import { newLayer, normalize, syncFrame, texturePng, type Texture } from "../../defaultplugin/src/layers";
import { blankTexture } from "../../defaultplugin/src/models";
import { decodePng } from "../../defaultplugin/src/textureImport";
import { api } from "../../defaultplugin/src/runtime";
import { pixelSeed } from "./pixelIcons";

export const UI_ICON = `<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="1" width="14" height="14" fill="#263238"/><rect x="2" y="2" width="12" height="1" fill="#3a4a52"/><g fill="#d6d6e4"><rect x="3" y="4" width="1" height="3"/><rect x="5" y="4" width="1" height="3"/><rect x="4" y="7" width="1" height="1"/><rect x="7" y="4" width="1" height="4"/><rect x="8" y="5" width="1" height="1"/><rect x="9" y="4" width="1" height="4"/><rect x="3" y="9" width="2" height="1"/><rect x="3" y="10" width="1" height="3"/><rect x="5" y="10" width="1" height="1"/><rect x="4" y="11" width="1" height="1"/><rect x="5" y="12" width="1" height="1"/><rect x="7" y="9" width="1" height="4"/><rect x="8" y="10" width="1" height="1"/><rect x="9" y="9" width="1" height="4"/></g></svg>`;

const TEMPLATE = 16;
const MARK = "titlebarMark";
const LINES = "titlebarLines";
const SPLASH = "splash";

const GLYPHS: Record<string, string[]> = {
    V: ["1...1", "1...1", "1...1", ".1.1.", "..1.."],
    M: ["1...1", "11.11", "1.1.1", "1...1", "1...1"],
    R: ["111.", "1..1", "111.", "1.1.", "1..1"]
};

const rgba = (r: number, g: number, b: number, a: number) => (((r & 255) << 24) | ((g & 255) << 16) | ((b & 255) << 8) | (a & 255)) >>> 0;

function markSeed() {
    const cells: [number, number][] = [];
    let left = 0;
    for (const ch of "VMRM") {
        const g = GLYPHS[ch];
        g.forEach((row, y) => [...row].forEach((c, x) => { if (c === "1") cells.push([left + x, y]); }));
        left += g[0].length + 1;
    }
    const w = left, h = 6;
    const px = new Array(w * h).fill(0);
    for (const [x, y] of cells) px[(y + 1) * w + x + 1] = rgba(0, 0, 0, 90);
    for (const [x, y] of cells) px[y * w + x] = y < 2 ? rgba(236, 236, 246, 255) : rgba(194, 194, 210, 255);
    return { w, h, px };
}

function linesSeed() {
    const px = new Array(16).fill(0);
    for (let y = 0; y < 4; y++) px[y * 4 + 3 - y] = rgba(214, 214, 228, 70);
    return { w: 4, h: 4, px };
}

async function svgSeed(svg: string) {
    const color = "#d8d8d8";
    const sized = svg.replace(/currentColor/g, color).replace("<svg", `<svg width="${TEMPLATE}" height="${TEMPLATE}" fill="${color}"`);
    const img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(sized);
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = TEMPLATE;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0, TEMPLATE, TEMPLATE);
    const d = g.getImageData(0, 0, TEMPLATE, TEMPLATE).data;
    const px: number[] = [];
    for (let i = 0; i < d.length; i += 4) px.push(rgba(d[i], d[i + 1], d[i + 2], d[i + 3]));
    return { w: TEMPLATE, h: TEMPLATE, px };
}

function snake(name: string) {
    return name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^a-z0-9_.-]+/g, "_");
}

function pathOf(name: string, owner: string) {
    if (name === MARK) return "titlebar/mark";
    if (name === LINES) return "titlebar/lines";
    if (name === SPLASH) return "splash";
    const short = owner !== "vmrm" && name.startsWith(owner + ".") ? name.slice(owner.length + 1) : name;
    return "icons/" + (owner === "vmrm" ? "app" : owner.split(".").pop()) + "/" + snake(short);
}

function hash(bytes: Uint8Array) {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
    return h.toString(36) + ":" + bytes.length;
}

export function pixelKey(t: Texture) {
    let h = 0x811c9dc5;
    const n = normalize(t);
    for (const l of n.layers) {
        h = Math.imul(h ^ (l.visible ? 1 : 2), 0x01000193) >>> 0;
        for (const v of l.px ?? []) h = Math.imul(h ^ v, 0x01000193) >>> 0;
    }
    return n.layers.length + ":" + h.toString(36);
}

export function untouched(t: Texture) {
    return !!t.templated && !!t.seedKey && pixelKey(t) === t.seedKey;
}

export function tinted(url: string, w: number, h: number) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><filter id="t" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".33 .33 .33 0 .12  .2 .2 .2 0 .06  .05 .05 .05 0 0  0 0 0 1 0"/></filter><image href="${url}" width="${w}" height="${h}" filter="url(#t)" style="image-rendering:pixelated"/></svg>`;
}

const pngOf = (t: Texture) => texturePng(syncFrame(normalize(t)), [0]);

type LayeredSeed = { w: number, h: number, layers: { name: string, px: number[] }[] };

async function splashSeed(): Promise<LayeredSeed | null> {
    const parts = await api().icons.layers(SPLASH).catch(() => null);
    if (!parts?.length) return null;
    const decoded = await Promise.all(parts.map(async p => ({ name: p.name, img: await decodePng(p.png).catch(() => null) })));
    const first = decoded[0].img;
    if (!first || decoded.some(d => !d.img || d.img.w !== first.w || d.img.h !== first.h)) return null;
    return { w: first.w, h: first.h, layers: decoded.map(d => ({ name: d.name, px: d.img!.px.map(v => v & 255 ? v : 0) })) };
}

function withLayers(t: Texture, seed: LayeredSeed): Texture {
    const layers = seed.layers.map((l, i) => ({ ...(t.layers[i] ?? newLayer(t.w, t.h, l.name)), name: l.name, px: l.px }));
    const active = layers[layers.length - 1].id;
    return { ...t, layers, active, frames: t.frames.map(f => ({ ...f, layers, active })) };
}

export async function uiTextures(have: Texture[]) {
    const taken = new Set(have.map(t => t.path));
    const targets = new Set(have.map(t => t.target).filter(Boolean));
    const out: Texture[] = [];
    for (const it of api().icons.list()) {
        if (targets.has(it.name)) continue;
        let seed: { w: number, h: number, px: number[] } | null = null;
        let templated = false;
        const layered = it.name === SPLASH && !it.overridden ? await splashSeed() : null;
        if (layered) {
            seed = { w: layered.w, h: layered.h, px: layered.layers[0].px };
            templated = true;
        }
        const bytes = it.overridden ? await api().icons.read(it.name).catch(() => null) : null;
        if (bytes) seed = await decodePng(bytes).catch(() => null);
        const pixel = pixelSeed(it.name);
        if (seed && pixel && seed.w === pixel.w && seed.h === pixel.h && seed.px.every((v, i) => (v & 255 ? v : 0) === pixel.px[i])) templated = true;
        if (!seed) {
            templated = true;
            seed = it.name === MARK ? markSeed() : it.name === LINES ? linesSeed() : pixelSeed(it.name) ?? await svgSeed(it.svg).catch(() => null);
        }
        if (!seed) continue;
        let path = pathOf(it.name, it.owner);
        for (let n = 2; taken.has(path); n++) path = pathOf(it.name, it.owner) + "_" + n;
        taken.add(path);
        const blank = blankTexture(path, seed.w, seed.h);
        const layer = { ...blank.layers[0], px: seed.px };
        const single: Texture = { ...blank, layers: [layer], frames: [{ ...blank.frames[0], layers: [layer] }], target: it.name, ...(templated ? { templated: true } : {}) };
        const t = layered ? withLayers(single, layered) : single;
        t.synced = hash(await pngOf(t));
        if (templated) t.seedKey = pixelKey(t);
        out.push(t);
    }
    out.sort((a, b) => a.path.localeCompare(b.path));
    return out;
}

const written = new Map<string, string>();
let queue: Promise<void> = Promise.resolve();

async function sync(textures: Texture[]) {
    for (const t of textures) {
        if (!t.target) continue;
        const png = await pngOf(t);
        const key = hash(png);
        if (key === (written.get(t.target) ?? t.synced)) continue;
        if (key === t.synced && t.templated) await api().icons.remove(t.target);
        else await api().icons.write(t.target, png);
        written.set(t.target, key);
    }
}

const splashChecked = new Set<string>();

async function upgradeSplash(t: Texture): Promise<Texture | null> {
    if (splashChecked.has(t.id) || !t.templated) return null;
    splashChecked.add(t.id);
    if (api().icons.list().find(i => i.name === SPLASH)?.overridden) return null;
    const seed = await splashSeed();
    if (!seed || t.w !== seed.w || t.h !== seed.h) return null;
    if (!untouched(t) && hash(await pngOf(t)) !== t.synced) return null;
    const next = withLayers(t, seed);
    const key = pixelKey(next);
    if (key === t.seedKey && next.layers.every((l, i) => l.name === t.layers[i]?.name)) return null;
    return { ...next, seedKey: key, synced: hash(await pngOf(next)) };
}

async function upgrade(t: Texture): Promise<Texture | null> {
    if (t.target === SPLASH) return upgradeSplash(t);
    const seed = t.target ? pixelSeed(t.target) : null;
    if (!seed || !t.templated || t.w !== seed.w || t.h !== seed.h) return null;
    if (!untouched(t) && hash(await pngOf(t)) !== t.synced) return null;
    const layer = { ...t.layers[0], px: seed.px };
    const next: Texture = { ...t, layers: [layer], active: layer.id, frames: t.frames.map(f => ({ ...f, layers: [layer], active: layer.id })) };
    const key = pixelKey(next);
    if (key === t.seedKey) return null;
    return { ...next, seedKey: key, synced: hash(await pngOf(next)) };
}

export function UiSync({ textures, setData }: { textures: Texture[], setData?: WorkspaceContext<PackData>["setData"] }) {
    useEffect(() => {
        if (!setData) return;
        let live = true;
        const before = new Map(textures.map(t => [t.id, pixelKey(t)]));
        Promise.all(textures.map(upgrade)).then(list => {
            const map = new Map(list.filter((t): t is Texture => !!t).map(t => [t.id, t]));
            if (!live || !map.size) return;
            setData(d => ({ ...d, textures: d.textures.map(t => map.has(t.id) && before.get(t.id) === pixelKey(t) ? map.get(t.id)! : t) }));
        });
        return () => { live = false; };
    }, [textures, setData]);
    useEffect(() => {
        const timer = window.setTimeout(() => {
            queue = queue.then(() => sync(textures)).catch(e => api().notify(e instanceof Error ? e.message : String(e), "error"));
        }, 400);
        return () => window.clearTimeout(timer);
    }, [textures]);
    return null;
}

async function addMissingIcons(ctx: WorkspaceContext<PackData>) {
    const fresh = await uiTextures(ctx.data.textures);
    if (fresh.length) ctx.setData(d => ({ ...d, textures: [...d.textures, ...fresh.filter(t => !d.textures.some(x => x.target === t.target))] }));
    api().notify(fresh.length ? `+${fresh.length}` : "No changes.");
}

const SOURCE = "vmrmSource";

async function buildInstaller() {
    const a = api();
    const saved = await a.storage.get<string>(SOURCE);
    for (const folder of saved ? [saved, null] : [null]) {
        const pick = folder ?? await a.files.pickFolder();
        if (!pick) return;
        try {
            await a.build.installer(pick);
            if (pick !== saved) {
                await a.files.remember(pick);
                await a.storage.set(SOURCE, pick);
            }
            return;
        } catch (e) {
            if (folder === null) a.notify(e instanceof Error ? e.message : String(e), "error");
        }
    }
}

export function uiIconsSpec(): TextureProjectSpec {
    return {
        id: "vmrm-ui",
        group: "VMRM",
        name: "UI Icons",
        description: "Icons, title bar and startup image · drawn here, applied to VMRM as you paint",
        icon: UI_ICON,
        single: true,
        kind: "ui",
        root: "ui",
        create: async () => ({ kind: "ui", version: "1.20.1", format: 15, description: "", namespace: "vmrm", icon: null, textures: await uiTextures([]) }),
        initialDocs: data => {
            const mark = data.textures.find(t => t.target === MARK);
            return mark ? [mark.id] : data.textures.length ? [data.textures[0].id] : [];
        },
        thumbnailTexture: data => data.textures.find(t => t.target === MARK),
        leafIcon: (t, url) => untouched(t) ? tinted(url, t.w, t.h) : url,
        Extra: UiSync,
        commands: [
            { id: "ui-reload", icon: svgs.redo, title: "Add Missing Icons", menu: "File", run: addMissingIcons },
            { id: "ui-build", icon: svgs.box, title: "Build Installer", menu: "File", run: buildInstaller }
        ]
    };
}
