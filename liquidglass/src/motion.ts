import { Spring } from "@avenra/liquid-glass";
import type { PanelEffectInfo } from "vmrm-sdk";

const ZONE = 200;
const REACH = 40;
const PULL = 8;
const ELASTIC = 0.3;
const STEP = 1 / 120;

let px = NaN;
let py = NaN;
const live = new Set<() => void>();

function track(e: PointerEvent) {
    px = e.clientX;
    py = e.clientY;
    for (const kick of live) kick();
}

export function trackPointer() {
    window.addEventListener("pointermove", track, { capture: true, passive: true });
    window.addEventListener("pointerdown", track, { capture: true, passive: true });
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function shift(el: HTMLElement) {
    const t = getComputedStyle(el).transform;
    if (!t || t === "none") return [0, 0] as const;
    const m = new DOMMatrixReadOnly(t);
    return [m.e, m.f] as const;
}

export function attachMotion(info: PanelEffectInfo) {
    const surface = info.surface;
    if (!info.motion || !info.float || !surface || matchMedia("(prefers-reduced-motion: reduce)").matches) return () => { };
    const pop = { x: new Spring(0.55, 420, 21), y: new Spring(0.35, 300, 14) };
    pop.x.setTarget(1);
    pop.y.setTarget(1);
    const st = { sx: new Spring(1, 300, 20), sy: new Spring(1, 300, 20), tx: new Spring(0, 300, 20), ty: new Spring(0, 300, 20) };
    const springs = [...Object.values(pop), ...Object.values(st)];
    let popping = true;
    let raf = 0;
    let last = 0;

    const center = () => {
        const r = surface.getBoundingClientRect();
        const [ex, ey] = shift(surface);
        return { x: r.left + r.width / 2 - ex - st.tx.value, y: r.top + r.height / 2 - ey - st.ty.value, w: surface.offsetWidth, h: surface.offsetHeight };
    };
    const c0 = center();
    const ox = Number.isFinite(px) ? clamp(px - c0.x, -c0.w, c0.w) : 0;
    const oy = Number.isFinite(py) ? clamp(py - c0.y, -c0.h, c0.h) : -c0.h / 2;

    function aim() {
        const c = center();
        let sx = 1, sy = 1, tx = 0, ty = 0;
        if (Number.isFinite(px)) {
            const dx = px - c.x, dy = py - c.y;
            const edge = Math.hypot(Math.max(0, Math.abs(dx) - c.w / 2), Math.max(0, Math.abs(dy) - c.h / 2));
            const dist = Math.hypot(dx, dy);
            if (edge > 0 && edge < ZONE && dist > 0) {
                const k = ELASTIC * (1 - edge / ZONE) * Math.min(edge / REACH, 1);
                const nx = dx / dist, ny = dy / dist;
                sx = 1 + Math.abs(nx) * k * 0.15 - Math.abs(ny) * k * 0.075;
                sy = 1 + Math.abs(ny) * k * 0.15 - Math.abs(nx) * k * 0.075;
                tx = nx * k * PULL;
                ty = ny * k * PULL;
            }
        }
        st.sx.setTarget(sx);
        st.sy.setTarget(sy);
        st.tx.setTarget(tx);
        st.ty.setTarget(ty);
    }

    function paint() {
        const p = popping ? [pop.x.value, pop.y.value] : [1, 1];
        const sx = p[0] * st.sx.value, sy = p[1] * st.sy.value;
        const tx = ox * (1 - p[0]) + st.tx.value, ty = oy * (1 - p[1]) + st.ty.value;
        const still = Math.abs(sx - 1) < 1e-3 && Math.abs(sy - 1) < 1e-3 && Math.abs(tx) < 0.05 && Math.abs(ty) < 0.05;
        surface.style.scale = still ? "" : `${sx} ${sy}`;
        surface.style.translate = still ? "" : `${tx}px ${ty}px`;
    }

    function frame(t: number) {
        const dt = last ? Math.min(0.05, (t - last) / 1000) : 1 / 60;
        last = t;
        aim();
        const n = Math.max(1, Math.ceil(dt / STEP));
        for (let i = 0; i < n; i++) for (const s of springs) s.update(dt / n);
        if (popping && pop.x.isSettled() && pop.y.isSettled()) popping = false;
        paint();
        if (popping || !Object.values(st).every(s => s.isSettled())) raf = requestAnimationFrame(frame);
        else {
            raf = 0;
            last = 0;
        }
    }

    const kick = () => {
        if (!raf) raf = requestAnimationFrame(frame);
    };
    live.add(kick);
    paint();
    kick();
    return () => {
        cancelAnimationFrame(raf);
        live.delete(kick);
        surface.style.scale = "";
        surface.style.translate = "";
    };
}
