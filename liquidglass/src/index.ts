import { definePlugin } from "vmrm-sdk";
import { mountLens } from "./lens";
import { attachMotion, trackPointer } from "./motion";

const SIZE = 256;
const SVG = "http://www.w3.org/2000/svg";
const ROOT_ID = "vmrm-liquid-root";

const CSS = `
.vmrm-lens {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    pointer-events: none;
}
.vmrm-liquid-shine {
    box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .2), inset 0 1px 1px rgba(255, 255, 255, .45), inset 0 -16px 24px -14px rgba(0, 0, 0, .6), inset 0 0 28px rgba(0, 0, 0, .22);
    background: linear-gradient(160deg, rgba(255, 255, 255, .14), rgba(255, 255, 255, 0) 40%);
}
.vmrm-liquid-shine::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: inherit;
    padding: 1.5px;
    pointer-events: none;
    background: linear-gradient(135deg, rgba(255, 255, 255, 0) 0%, rgba(255, 255, 255, .25) 33%, rgba(255, 255, 255, .55) 66%, rgba(255, 255, 255, 0) 100%);
    -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    mix-blend-mode: screen;
}
.vmrm-liquid-shine.vmrm-liquid-strong {
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, .22), inset 8px 8px 22px -16px rgba(255, 255, 255, .3), inset 0 -34px 40px -20px rgba(0, 0, 0, .8), inset 0 0 64px rgba(0, 0, 0, .45);
    background: linear-gradient(160deg, rgba(255, 255, 255, .16), rgba(255, 255, 255, 0) 38%);
}
.vmrm-liquid-shine.vmrm-liquid-strong::after {
    padding: 1.5px;
    background: radial-gradient(circle at 0 0, rgba(255, 255, 255, .7), rgba(255, 255, 255, 0) 70px), radial-gradient(circle at 100% 100%, rgba(255, 255, 255, .3), rgba(255, 255, 255, 0) 56px);
}
`;

const rim = (d: number, band: number, power: number) => d >= band ? 0 : (1 - d / band) ** power;

function drawMap(shift: (u: number, v: number) => [number, number]) {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE;
    canvas.height = SIZE;
    const g = canvas.getContext("2d")!;
    const img = g.createImageData(SIZE, SIZE);
    for (let y = 0; y < SIZE; y++) {
        const v = (y + 0.5) / SIZE;
        for (let x = 0; x < SIZE; x++) {
            const [dx, dy] = shift((x + 0.5) / SIZE, v);
            const i = (y * SIZE + x) * 4;
            img.data[i] = Math.round(128 + 127 * dx);
            img.data[i + 1] = Math.round(128 + 127 * dy);
            img.data[i + 2] = 128;
            img.data[i + 3] = 255;
        }
    }
    g.putImageData(img, 0, 0);
    return canvas.toDataURL();
}

const edgeMap = (band: number, power: number) => drawMap((u, v) => [rim(u, band, power) - rim(1 - u, band, power), rim(v, band, power) - rim(1 - v, band, power)]);

const roundMap = (band: number, power: number) => drawMap((u, v) => {
    const x = u - 0.5, y = v - 0.5, r = Math.hypot(x, y);
    if (r < 1e-6 || r > 0.5) return [0, 0];
    const m = rim(0.5 - r, band, power);
    return [-x / r * m, -y / r * m];
});

function element(name: string, attrs: Record<string, string>) {
    const e = document.createElementNS(SVG, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
}

function filterOf(id: string) {
    return element("filter", { id, x: "0%", y: "0%", width: "100%", height: "100%", "color-interpolation-filters": "sRGB" });
}

function plain(id: string, map: string, scale: number) {
    const f = filterOf(id);
    f.append(
        element("feImage", { href: map, preserveAspectRatio: "none", result: "map" }),
        element("feDisplacementMap", { in: "SourceGraphic", in2: "map", scale: String(scale), xChannelSelector: "R", yChannelSelector: "G" })
    );
    return f;
}

const CHANNEL = [
    "1 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0",
    "0 0 0 0 0 0 1 0 0 0 0 0 0 0 0 0 0 0 1 0",
    "0 0 0 0 0 0 0 0 0 0 0 0 1 0 0 0 0 0 1 0"
];

function fringe(id: string, map: string, scale: number, spread: number) {
    const f = filterOf(id);
    f.append(element("feImage", { href: map, preserveAspectRatio: "none", result: "map" }));
    CHANNEL.forEach((values, k) => f.append(
        element("feDisplacementMap", { in: "SourceGraphic", in2: "map", scale: String(scale * (1 + spread * k)), xChannelSelector: "R", yChannelSelector: "G", result: "d" + k }),
        element("feColorMatrix", { in: "d" + k, type: "matrix", values, result: "c" + k })
    ));
    f.append(
        element("feComposite", { in: "c0", in2: "c1", operator: "arithmetic", k2: "1", k3: "1", result: "rg" }),
        element("feComposite", { in: "rg", in2: "c2", operator: "arithmetic", k2: "1", k3: "1" })
    );
    return f;
}

function mount() {
    if (document.getElementById(ROOT_ID)) return;
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    const svg = element("svg", { id: ROOT_ID, width: "0", height: "0", "aria-hidden": "true", style: "position:absolute;width:0;height:0;overflow:hidden" });
    svg.append(
        plain("vmrm-liquid", edgeMap(0.14, 2), 36),
        plain("vmrm-liquid-round", roundMap(0.28, 2), 22),
        fringe("vmrm-liquid-strong", edgeMap(0.22, 1.5), 80, 0.08),
        fringe("vmrm-liquid-strong-round", roundMap(0.42, 1.5), 46, 0.1)
    );
    document.body.append(svg);
    trackPointer();
}

export default definePlugin({
    registerEvents(bus) {
        bus.on("addPanelEffects", ({ context }) => {
            mount();
            context.register({
                id: "liquid",
                name: "Liquid",
                title: "Bend the window behind along the edges",
                backdrop: "url(#vmrm-liquid)",
                round: "url(#vmrm-liquid-round)",
                shine: "vmrm-liquid-shine",
                mount: (_, info) => attachMotion(info)
            });
            context.register({
                id: "liquid-strong",
                name: "Liquid Strong",
                title: "Stronger bend with color fringes, a bright edge and deep inner shadows (heavier)",
                backdrop: "url(#vmrm-liquid-strong) saturate(150%)",
                round: "url(#vmrm-liquid-strong-round) saturate(150%)",
                shine: "vmrm-liquid-shine vmrm-liquid-strong",
                mount: (_, info) => attachMotion(info)
            });
            context.register({
                id: "lens",
                name: "Lens",
                title: "Glass lens edge with a light rim (avenra liquid-glass)",
                mount: mountLens
            });
        });
    }
});
