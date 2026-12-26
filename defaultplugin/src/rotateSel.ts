import { useSyncExternalStore } from "react";
import type { WorkspaceContext } from "vmrm-sdk";
import type { PackData } from "./pack";
import { activeLayer, remember, updateTexture } from "./texture";
import { selectionStore } from "./selection";
import type { Texture } from "./layers";

type Session = { texId: string, layerId: string, orig: number[], sel: Uint8Array, angle: number, last: number[] | null };

let session: Session | null = null;
const listeners = new Set<() => void>();
let version = 0;

function changed() {
    version++;
    listeners.forEach(l => l());
}

function subscribe(fn: () => void) {
    listeners.add(fn);
    return () => { listeners.delete(fn); };
}

export function useRotation(tex: Texture | null | undefined) {
    useSyncExternalStore(subscribe, () => version);
    if (!tex || !session || session.texId !== tex.id) return 0;
    const l = activeLayer(tex);
    return l.id === session.layerId && l.px === session.last ? session.angle : 0;
}

export function rotatePixels(px: number[], sel: Uint8Array, w: number, h: number, deg: number) {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0; i < sel.length; i++) {
        if (!sel[i]) continue;
        const x = i % w, y = (i / w) | 0;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    }
    if (x1 < 0) return { px, sel };
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const r = deg * Math.PI / 180;
    const cos = Math.round(Math.cos(r) * 1e9) / 1e9, sin = Math.round(Math.sin(r) * 1e9) / 1e9;
    const half = Math.ceil(Math.hypot(x1 - x0 + 1, y1 - y0 + 1) / 2) + 1;
    const out = px.map((v, i) => sel[i] ? 0 : v);
    const outSel = new Uint8Array(w * h);
    for (let ty = Math.max(0, Math.floor(cy - half)); ty <= Math.min(h - 1, Math.ceil(cy + half)); ty++) {
        for (let tx = Math.max(0, Math.floor(cx - half)); tx <= Math.min(w - 1, Math.ceil(cx + half)); tx++) {
            const ux = tx - cx, uy = ty - cy;
            const sx = Math.round(cx + ux * cos + uy * sin + 1e-6), sy = Math.round(cy - ux * sin + uy * cos + 1e-6);
            if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
            const s = sy * w + sx;
            if (!sel[s]) continue;
            const i = ty * w + tx;
            outSel[i] = 1;
            if (px[s] & 255) out[i] = px[s];
        }
    }
    return { px: out, sel: outSel };
}

type Target = { projectId: string, setData: WorkspaceContext<PackData>["setData"], tex: Texture };

function live(t: Target) {
    const layer = activeLayer(t.tex);
    if (session && session.texId === t.tex.id && session.layerId === layer.id && layer.px === session.last) return session;
    return null;
}

export function canRotate(tex: Texture | null | undefined) {
    if (!tex) return false;
    const layer = activeLayer(tex);
    return !!layer.px && (!!selectionStore.get(tex.id) || !!(session && session.texId === tex.id && layer.px === session.last));
}

export function rotateTo(t: Target, angle: number) {
    const layer = activeLayer(t.tex);
    if (!layer.px) return;
    let s = live(t);
    if (!s) {
        const sel = selectionStore.get(t.tex.id);
        if (!sel) return;
        s = { texId: t.tex.id, layerId: layer.id, orig: layer.px.slice(), sel: sel.slice(), angle: 0, last: null };
    }
    const a = ((Math.round(angle / 5) * 5 + 540) % 360) - 180;
    if (a === s.angle && s.last) return;
    if (!s.last) remember(t.projectId, t.tex);
    const r = a === 0 ? { px: s.orig.slice(), sel: s.sel.slice() } : rotatePixels(s.orig, s.sel, t.tex.w, t.tex.h, a);
    s.angle = a;
    s.last = r.px;
    session = s;
    updateTexture(t.setData, t.tex.id, x => ({ ...x, layers: x.layers.map(l => l.id === s!.layerId ? { ...l, px: r.px } : l) }));
    selectionStore.set(t.tex.id, r.sel);
    changed();
}

export function rotateBy(t: Target, delta: number) {
    rotateTo(t, (live(t)?.angle ?? 0) + delta);
}

export function finishRotation(t: Target, keep: boolean) {
    const s = live(t);
    if (!s) return;
    session = null;
    if (!keep) {
        updateTexture(t.setData, t.tex.id, x => ({ ...x, layers: x.layers.map(l => l.id === s.layerId ? { ...l, px: s.orig.slice() } : l) }));
        selectionStore.set(t.tex.id, s.sel.slice());
    }
    changed();
}
