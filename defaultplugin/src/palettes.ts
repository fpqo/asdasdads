import { compositeLayers, frameLayers, normalizeHex, valueToHex, type Texture } from "./layers";
import type { PaletteGroup } from "./brushes";

export const MIN_PANEL = 120;

export function colorsOf(images: number[][]) {
    const seen = new Map<string, number>();
    for (const px of images) for (const v of px) {
        if (!(v & 255)) continue;
        const hex = valueToHex(v);
        if (!seen.has(hex)) seen.set(hex, .2126 * (v >>> 24) + .7152 * ((v >>> 16) & 255) + .0722 * ((v >>> 8) & 255));
    }
    return [...seen.entries()].sort((a, b) => a[1] - b[1]).map(e => e[0]);
}

export function imageColors(t: Texture) {
    return colorsOf(t.frames.map((_, f) => {
        const buf = compositeLayers(frameLayers(t, f), t.w, t.h);
        const px: number[] = [];
        for (let i = 0; i < buf.length; i += 4) {
            const v = [0, 1, 2, 3].map(k => Math.round(Math.max(0, Math.min(1, buf[i + k])) * 255));
            px.push(((v[0] << 24) | (v[1] << 16) | (v[2] << 8) | v[3]) >>> 0);
        }
        return px;
    }));
}

export type PaletteFormat = { id: string, name: string, ext: string };

export const PALETTE_FORMATS: PaletteFormat[] = [
    { id: "gpl", name: "GIMP Palette", ext: "gpl" },
    { id: "hex", name: "HEX", ext: "hex" },
    { id: "txt", name: "Paint.NET", ext: "txt" },
    { id: "pal", name: "JASC Palette", ext: "pal" },
    { id: "json", name: "VMRM JSON", ext: "json" }
];

export const PALETTE_IMPORT_EXTS = [...PALETTE_FORMATS.map(f => f.ext), "png"];

const hex2 = (n: number) => n.toString(16).padStart(2, "0");

export function formatPalette(format: string, group: PaletteGroup) {
    const colors = group.colors.map(c => normalizeHex(c) ?? "#000000ff");
    switch (format) {
        case "gpl":
            return ["GIMP Palette", "Name: " + group.name, "Columns: 8", "#", ...colors.map(c => {
                const v = parseInt(c.slice(1, 7), 16);
                return [(v >> 16) & 255, (v >> 8) & 255, v & 255].map(n => String(n).padStart(3)).join(" ") + "\t" + c.slice(1, 7);
            })].join("\n") + "\n";
        case "hex":
            return colors.map(c => c.slice(1, 7)).join("\n") + "\n";
        case "txt":
            return ["; paint.net Palette File", "; " + group.name, ...colors.map(c => (c.slice(7, 9) + c.slice(1, 7)).toUpperCase())].join("\n") + "\n";
        case "pal":
            return ["JASC-PAL", "0100", String(colors.length), ...colors.map(c => {
                const v = parseInt(c.slice(1, 7), 16);
                return [(v >> 16) & 255, (v >> 8) & 255, v & 255].join(" ");
            })].join("\r\n") + "\r\n";
        default:
            return JSON.stringify({ name: group.name, colors }, null, 2) + "\n";
    }
}

export function parsePalette(fileName: string, text: string): { name: string, colors: string[] } {
    const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
    let name = fileName.replace(/\.[^.]+$/, "") || "Imported";
    const colors: string[] = [];
    const push = (c: string | null) => { if (c && !colors.includes(c)) colors.push(c); };
    if (ext === "json") {
        const j = JSON.parse(text);
        if (typeof j?.name === "string" && j.name.trim()) name = j.name.trim();
        const list = Array.isArray(j) ? j : Array.isArray(j?.colors) ? j.colors : [];
        for (const c of list) push(typeof c === "string" ? normalizeHex(c) : null);
        return { name, colors };
    }
    if (ext === "pal" || /^JASC-PAL/i.test(text)) {
        for (const raw of text.split(/\r?\n/).slice(3)) {
            const rgb = raw.trim().match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/);
            if (rgb) push(normalizeHex([rgb[1], rgb[2], rgb[3]].map(n => hex2(Math.min(255, Number(n)))).join("")));
        }
        return { name, colors };
    }
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        if (ext === "gpl") {
            const m = line.match(/^Name:\s*(.+)$/i);
            if (m) { name = m[1].trim() || name; continue; }
            const rgb = line.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})/);
            if (rgb) push(normalizeHex([rgb[1], rgb[2], rgb[3]].map(n => hex2(Math.min(255, Number(n)))).join("")));
            continue;
        }
        if (line.startsWith(";") || line.startsWith("#") && !/^#[0-9a-f]{3,8}$/i.test(line)) continue;
        const token = line.replace(/^#/, "").split(/\s+/)[0];
        if (ext === "txt" && /^[0-9a-f]{8}$/i.test(token)) push(normalizeHex(token.slice(2) + token.slice(0, 2)));
        else push(normalizeHex(token));
    }
    return { name, colors };
}

function riffColors(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const tag = (at: number) => String.fromCharCode(...bytes.slice(at, at + 4));
    if (bytes.length < 24 || tag(0) !== "RIFF" || tag(8) !== "PAL ") return null;
    const colors: string[] = [];
    for (let at = 12; at + 8 <= bytes.length;) {
        const size = view.getUint32(at + 4, true);
        if (tag(at) === "data") {
            const count = view.getUint16(at + 10, true);
            for (let i = 0; i < count && at + 12 + i * 4 + 3 <= bytes.length; i++) {
                const o = at + 12 + i * 4;
                const c = "#" + hex2(bytes[o]) + hex2(bytes[o + 1]) + hex2(bytes[o + 2]) + "ff";
                if (!colors.includes(c)) colors.push(c);
            }
            return colors;
        }
        at += 8 + size + (size & 1);
    }
    return colors;
}

async function pngColors(bytes: Uint8Array) {
    const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: "image/png" }));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(bitmap, 0, 0);
    bitmap.close();
    const px = g.getImageData(0, 0, canvas.width, canvas.height).data;
    const colors: string[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < px.length && colors.length <= 256; i += 4) {
        if (!px[i + 3]) continue;
        const c = "#" + hex2(px[i]) + hex2(px[i + 1]) + hex2(px[i + 2]) + hex2(px[i + 3]);
        if (seen.has(c)) continue;
        seen.add(c);
        colors.push(c);
    }
    return colors;
}

export async function readPaletteBytes(fileName: string, bytes: Uint8Array): Promise<{ name: string, colors: string[], more: boolean }> {
    const name = fileName.replace(/\.[^.]+$/, "") || "Imported";
    const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
    const riff = ext === "pal" ? riffColors(bytes) : null;
    const parsed = ext === "png" ? { name, colors: await pngColors(bytes) }
        : riff ? { name, colors: riff }
            : parsePalette(fileName, new TextDecoder().decode(bytes));
    return { name: parsed.name, colors: parsed.colors.slice(0, 256), more: parsed.colors.length > 256 };
}
