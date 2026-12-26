import { buildMaps, createFilterSVG, injectImages, nextFilterId } from "@avenra/liquid-glass";
import type { PanelEffectInfo } from "vmrm-sdk";
import { attachMotion } from "./motion";

const RADIUS = 24;
const BEZEL = 24;
const WAIT = 180;

function maps(w: number, h: number, round: boolean) {
    const half = Math.floor(Math.min(w, h) / 2);
    const radius = round ? half : Math.min(RADIUS, half);
    const bezel = Math.max(1, Math.min(BEZEL, radius, Math.round(half * 0.6)));
    return buildMaps({ width: w, height: h, radius, bezelWidth: bezel, glassThickness: 90, refractiveIndex: 1.5, profile: "convexSquircle" });
}

export function mountLens(layer: HTMLElement, info: PanelEffectInfo) {
    const round = info.round;
    const size = () => [Math.max(2, Math.round(layer.clientWidth)), Math.max(2, Math.round(layer.clientHeight))] as const;
    let [w, h] = size();
    const first = maps(w, h, round);
    const id = nextFilterId("vmrm-lens");
    const { svg, refs } = createFilterSVG({ filterId: id, width: w, height: h, blur: 0.5, scale: first.maxDisplacement, saturation: 1.4, specularSlope: 0.8, filterMode: "screen" });
    injectImages(refs, first.dispUrl, first.specUrl);
    const glass = document.createElement("div");
    glass.className = "vmrm-lens";
    glass.style.backdropFilter = `url("#${id}")`;
    layer.append(svg, glass);
    let timer = 0;
    const rebuild = () => {
        timer = 0;
        const m = maps(w, h, round);
        injectImages(refs, m.dispUrl, m.specUrl);
        refs.dispMapEl.setAttribute("scale", String(m.maxDisplacement));
    };
    const ro = new ResizeObserver(() => {
        const [nw, nh] = size();
        if (nw === w && nh === h) return;
        w = nw;
        h = nh;
        for (const el of [refs.dispImgEl, refs.specImgEl]) {
            el.setAttribute("width", String(w));
            el.setAttribute("height", String(h));
        }
        clearTimeout(timer);
        timer = window.setTimeout(rebuild, WAIT);
    });
    ro.observe(layer);
    const still = attachMotion(info);
    return () => {
        still();
        ro.disconnect();
        clearTimeout(timer);
        svg.remove();
        glass.remove();
    };
}
