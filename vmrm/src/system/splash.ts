import { invoke } from "@tauri-apps/api/core";
import { iconOverrides } from "./icons";
import { MARK } from "../ui/mark";

export const SPLASH = "splash";
export const SPLASH_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path fill="currentColor" fill-rule="evenodd" d="M1 3h14v10H1zM2 4v8h12V4zM4 6h8v2H4zM2 11h12v1H2z"/></svg>`;

const W = 320;
const H = 180;
const MARK_Y = .45;

type Rgb = [number, number, number];

function themeColor(name: string): Rgb {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    const g = c.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue("--" + name).trim() || "#000";
    g.fillRect(0, 0, 1, 1);
    const d = g.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]];
}

const toLinear = (v: number) => {
    const s = v / 255;
    return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
};

const toSrgb = (v: number) => {
    const c = Math.max(0, Math.min(1, v));
    return Math.round((c <= .0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - .055) * 255);
};

const luminance = (c: Rgb) => .2126 * toLinear(c[0]) + .7152 * toLinear(c[1]) + .0722 * toLinear(c[2]);

function smooth(xs: number[], ys: number[], t: number) {
    const n = xs.length;
    const d = ys.slice(1).map((y, i) => (y - ys[i]) / (xs[i + 1] - xs[i]));
    const m = ys.map((_, i) => i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]));
    let i = 0;
    while (i < n - 2 && t > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const s = (t - xs[i]) / h;
    const s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * ys[i] + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * ys[i + 1] + (s3 - s2) * h * m[i + 1];
}

function background(g: CanvasRenderingContext2D) {
    const stops = (["decorationBackground", "primaryBackground", "chosenWindowButtonBackground"] as const).map(themeColor).sort((a, b) => luminance(a) - luminance(b));
    const xs = [0, .55, 1];
    for (let y = 0; y < H; y++) {
        const t = y / (H - 1);
        const rgb = [0, 1, 2].map(k => toSrgb(smooth(xs, stops.map(s => toLinear(s[k])), t)));
        g.fillStyle = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
        g.fillRect(0, y, W, 1);
    }
}

function underline(g: CanvasRenderingContext2D, x: number, y: number, w: number) {
    g.fillStyle = "#fff";
    g.fillRect(x, y, w, 1);
}

async function mark(g: CanvasRenderingContext2D, line: CanvasRenderingContext2D) {
    const custom = iconOverrides.get().titlebarMark;
    const gap = 3;
    if (custom) {
        const img = new Image();
        img.src = custom.url;
        await img.decode();
        const k = Math.max(1, Math.round(MARK.w * 5 / custom.w));
        const w = custom.w * k, h = custom.h * k;
        const x = Math.floor((W - w) / 2), y = Math.round(H * MARK_Y - (h + gap + 1) / 2);
        g.imageSmoothingEnabled = false;
        g.drawImage(img, x, y, w, h);
        underline(line, x, y + h + gap, w);
        return;
    }
    const k = 5, shadow = Math.round(k / 2);
    const x0 = Math.floor((W - MARK.w * k) / 2), y0 = Math.round(H * MARK_Y - (MARK.h * k + shadow + gap + 1) / 2);
    const [stress, text] = [themeColor("stressText"), themeColor("primaryText")].map(c => `rgb(${c[0]}, ${c[1]}, ${c[2]})`);
    g.fillStyle = "rgba(0, 0, 0, .35)";
    for (const c of MARK.cells) g.fillRect(x0 + c.x * k + shadow, y0 + c.y * k + shadow, k, k);
    for (const c of MARK.cells) {
        g.fillStyle = c.y < 2 ? stress : text;
        g.globalAlpha = c.y < 2 ? 1 : .8;
        g.fillRect(x0 + c.x * k, y0 + c.y * k, k, k);
    }
    g.globalAlpha = 1;
    underline(line, x0, y0 + MARK.h * k + shadow + gap, MARK.w * k);
}

function sheet() {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    return { c, g: c.getContext("2d")! };
}

async function pngOf(c: HTMLCanvasElement) {
    const blob = await new Promise<Blob | null>(r => c.toBlob(r, "image/png"));
    if (!blob) throw new Error("Startup image could not be drawn.");
    return new Uint8Array(await blob.arrayBuffer());
}

async function splashSheets() {
    const back = sheet(), title = sheet(), line = sheet();
    background(back.g);
    await mark(title.g, line.g);
    return [{ name: "Background", c: back.c }, { name: "Title", c: title.c }, { name: "Underline", c: line.c }];
}

export async function defaultSplashLayers() {
    return Promise.all((await splashSheets()).map(async s => ({ name: s.name, png: await pngOf(s.c) })));
}

export async function defaultSplash() {
    const all = sheet();
    for (const s of await splashSheets()) all.g.drawImage(s.c, 0, 0);
    return pngOf(all.c);
}

async function currentSplash() {
    const drawn = iconOverrides.get()[SPLASH];
    if (drawn) return new Uint8Array(await (await fetch(drawn.url)).arrayBuffer());
    return defaultSplash();
}

function keyOf(bytes: Uint8Array) {
    let h = 0x811c9dc5;
    for (let i = 0; i < bytes.length; i++) h = Math.imul(h ^ bytes[i], 0x01000193) >>> 0;
    return h.toString(36) + ":" + bytes.length;
}

export function watchSplash() {
    let timer = 0;
    let last = "";
    const schedule = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(async () => {
            try {
                const png = await currentSplash();
                const key = keyOf(png);
                if (key === last) return;
                await invoke("splash_store", { data: Array.from(png) });
                last = key;
            } catch { }
        }, 500);
    };
    iconOverrides.subscribe(schedule);
    new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    schedule();
}
