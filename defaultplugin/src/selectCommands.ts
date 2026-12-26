import type { Command, WorkspaceContext } from "vmrm-sdk";
import { newLayer, uid, type Filter, type Layer, type Texture } from "./layers";
import { activeLayer, findTexture, K, remember, updateTexture } from "./texture";
import { invertMask, selectionStore } from "./selection";
import { MOVE } from "./brushes";
import { canRotate, rotateBy } from "./rotateSel";
import type { PackData } from "./pack";
import { pixelsOf } from "./textureImport";

type Ctx = WorkspaceContext<PackData>;
type Clip = { w: number, h: number, px: number[], mask: Uint8Array, filters?: Filter[] };

let clipboard: Clip | null = null;
let written = "";

function bounds(mask: Uint8Array, w: number, h: number) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const x = i % w, y = (i / w) | 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
    }
    return x1 < 0 ? null : { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

async function blobKey(b: Blob) {
    const d = new Uint8Array(await b.arrayBuffer());
    let h = 2166136261;
    for (let i = 0; i < d.length; i += 7) { h ^= d[i]; h = Math.imul(h, 16777619); }
    return `${d.length}:${h >>> 0}`;
}

async function toSystem(clip: Clip) {
    const b = bounds(clip.mask, clip.w, clip.h);
    if (!b || typeof ClipboardItem === "undefined") return;
    const c = document.createElement("canvas");
    c.width = b.w;
    c.height = b.h;
    const g = c.getContext("2d")!;
    const img = g.createImageData(b.w, b.h);
    for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
        const v = clip.px[(y + b.y0) * clip.w + x + b.x0] >>> 0, o = (y * b.w + x) * 4;
        img.data[o] = v >>> 24;
        img.data[o + 1] = (v >>> 16) & 255;
        img.data[o + 2] = (v >>> 8) & 255;
        img.data[o + 3] = v & 255;
    }
    g.putImageData(img, 0, 0);
    const blob = await new Promise<Blob | null>(r => c.toBlob(r, "image/png"));
    if (!blob) return;
    written = await blobKey(blob);
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
}

async function fromSystem(): Promise<Clip | null> {
    try {
        for (const item of await navigator.clipboard.read()) {
            const type = item.types.find(t => t.startsWith("image/"));
            if (!type) continue;
            const blob = await item.getType(type);
            if (written && await blobKey(blob) === written) return null;
            const bmp = await createImageBitmap(blob);
            const img = pixelsOf(bmp, bmp.width, bmp.height);
            return { w: img.w, h: img.h, px: img.px, mask: new Uint8Array(img.w * img.h).fill(1) };
        }
    } catch {
        return null;
    }
    return null;
}

function current(ctx: Ctx) {
    const tex = findTexture(ctx.data, ctx.activeDoc);
    return tex ? { tex, layer: activeLayer(tex), sel: selectionStore.get(tex.id) } : null;
}

export function copySelection(tex: Texture, layer: Layer, sel: Uint8Array | null) {
    const px = layer.px;
    if (!px) return false;
    const mask = sel ?? new Uint8Array(tex.w * tex.h).fill(1);
    clipboard = { w: tex.w, h: tex.h, px: px.map((v, i) => mask[i] ? v : 0), mask, filters: layer.filters };
    toSystem(clipboard).catch(() => { });
    return true;
}

function copy(ctx: Ctx) {
    const c = current(ctx);
    return c ? copySelection(c.tex, c.layer, c.sel) : false;
}

function clear(ctx: Ctx) {
    const c = current(ctx);
    if (!c?.sel || !c.layer.px) return;
    const sel = c.sel;
    remember(ctx.project.id, c.tex);
    updateTexture(ctx.setData, c.tex.id, t => ({
        ...t,
        layers: t.layers.map(l => l.id === c.layer.id && l.px ? { ...l, px: l.px.map((v, i) => sel[i] ? 0 : v) } : l)
    }));
}

async function paste(ctx: Ctx) {
    const c = current(ctx);
    if (!c) return;
    const outside = await fromSystem();
    const clip = outside ?? clipboard;
    if (!clip) return;
    const { tex } = c;
    const layer = newLayer(tex.w, tex.h, "Pasted");
    if (!outside && clip.filters) layer.filters = clip.filters.map(f => ({ ...f, params: { ...f.params }, id: uid() }));
    const mask = new Uint8Array(tex.w * tex.h);
    for (let y = 0; y < Math.min(tex.h, clip.h); y++) for (let x = 0; x < Math.min(tex.w, clip.w); x++) {
        const i = y * tex.w + x, j = y * clip.w + x;
        layer.px![i] = clip.px[j];
        mask[i] = clip.mask[j];
    }
    remember(ctx.project.id, tex);
    updateTexture(ctx.setData, tex.id, t => {
        const index = t.layers.findIndex(l => l.id === t.active);
        const layers = t.layers.slice();
        layers.splice(index + 1, 0, layer);
        return { ...t, layers, active: layer.id };
    });
    ctx.shared.set(K.maskEdit, false);
    ctx.shared.set(K.tool, MOVE);
    selectionStore.set(tex.id, mask);
}

const has = (ctx: Ctx) => !!findTexture(ctx.data, ctx.activeDoc);
const hasSel = (ctx: Ctx) => { const c = current(ctx); return !!c?.sel; };

export const selectCommands: Command<PackData>[] = [
    { id: "copy", title: "Copy", menu: "Edit", shortcut: "Ctrl+C", enabled: has, run: ctx => { copy(ctx); } },
    { id: "cut", title: "Cut", menu: "Edit", shortcut: "Ctrl+X", enabled: hasSel, run: ctx => { if (hasSel(ctx) && copy(ctx)) clear(ctx); } },
    { id: "paste", title: "Paste", menu: "Edit", shortcut: "Ctrl+V", enabled: has, run: ctx => { paste(ctx); } },
    { id: "delete", title: "Delete", menu: "Edit", shortcut: "Delete", enabled: hasSel, run: clear },
    { id: "select-all", title: "Select All", menu: "Edit", shortcut: "Ctrl+A", enabled: has, run: ctx => { const c = current(ctx); if (c) selectionStore.set(c.tex.id, new Uint8Array(c.tex.w * c.tex.h).fill(1)); } },
    { id: "deselect", title: "Deselect", menu: "Edit", shortcut: "Ctrl+D", enabled: hasSel, run: ctx => { const c = current(ctx); if (c) selectionStore.set(c.tex.id, null); } },
    { id: "rotate-ccw", title: "Rotate Selection -5°", menu: "Edit", enabled: ctx => canRotate(findTexture(ctx.data, ctx.activeDoc)), run: ctx => { const tex = findTexture(ctx.data, ctx.activeDoc); if (tex) rotateBy({ projectId: ctx.project.id, setData: ctx.setData, tex }, -5); } },
    { id: "rotate-cw", title: "Rotate Selection +5°", menu: "Edit", enabled: ctx => canRotate(findTexture(ctx.data, ctx.activeDoc)), run: ctx => { const tex = findTexture(ctx.data, ctx.activeDoc); if (tex) rotateBy({ projectId: ctx.project.id, setData: ctx.setData, tex }, 5); } },
    { id: "invert-selection", title: "Invert Selection", menu: "Edit", shortcut: "Ctrl+Shift+I", enabled: has, run: ctx => { const c = current(ctx); if (c) selectionStore.set(c.tex.id, invertMask(c.sel, c.tex.w * c.tex.h)); } }
];
