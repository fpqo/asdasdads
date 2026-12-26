import { definePlugin, type BrushStampInput, type PixelToolInput } from "vmrm-sdk";

const HATCH = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M0 7 7 0h2L0 9zm0 6L13 0h2L0 15zm5 3L16 5v2L7 16z"/></svg>`;

export function cross({ size, random }: BrushStampInput): [number, number, number][] {
    const r = Math.floor(size / 2);
    const cells: [number, number, number][] = [[0, 0, 1]];
    for (let i = 1; i <= r; i++) {
        const s = 1 - (i - 1) / (r + 1);
        cells.push([i, 0, s], [-i, 0, s], [0, i, s], [0, -i, s]);
    }
    if (random() < 0.5) cells.push([r, -r, 0.7]);
    return cells;
}

export function hatch(value: number, { x, y, color, strength }: PixelToolInput): number {
    if ((x + y) % 3 !== 0) return value;
    const k = (color & 255) / 255 * strength;
    const mix = (shift: number) => Math.round(((value >>> shift) & 255) * (1 - k) + ((color >>> shift) & 255) * k);
    const alpha = Math.max(value & 255, Math.round(255 * k));
    return ((mix(24) << 24) | (mix(16) << 16) | (mix(8) << 8) | alpha) >>> 0;
}

export default definePlugin({
    registerEvents(bus) {
        bus.on("addBrushes", ({ context }) => {
            context.register({ id: "cross", name: "Cross", stamp: cross, size: 7, opacity: 100, spacing: 200, overlap: false });
            context.register({ id: "plus", name: "Plus", shape: { w: 3, h: 3, data: [0, 255, 0, 255, 255, 255, 0, 255, 0] }, size: 6 });
        });
        bus.on("addPixelTools", ({ context }) => {
            context.register({ id: "hatch", name: "Hatch", icon: HATCH, pixel: hatch });
        });
    }
});
