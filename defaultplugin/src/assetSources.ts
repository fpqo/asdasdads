import type { AssetSource } from "vmrm-sdk";
import { addUserBrushes, brushJson, DEFAULT_PALETTES, NO_GROUPS, parseBrushes, readUserBrushes, type BrushGroups, type BrushSetting, type PaletteGroup, type UserBrush } from "./brushes";
import { formatPalette, PALETTE_FORMATS, PALETTE_IMPORT_EXTS, readPaletteBytes } from "./palettes";
import { uid } from "./layers";
import { filePreview } from "./brushProject";
import { svgs } from "./icons";
import { api } from "./runtime";
import { L } from "./i18n";

function fileOf(u: UserBrush) {
    const { id: _, pack: __, ...f } = u;
    return f;
}

function paletteSvg(colors: string[]) {
    const n = Math.max(1, Math.ceil(Math.sqrt(colors.length)));
    const cells = colors.map((c, i) => `<rect x="${i % n}" y="${Math.floor(i / n)}" width="1" height="1" fill="#${c.replace("#", "").slice(0, 6)}"/>`).join("");
    return `<svg viewBox="0 0 ${n} ${n}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges">${cells}</svg>`;
}

const brushSource: AssetSource = {
    id: "brushes",
    title: "Brushes",
    icon: svgs.brush,
    async list() {
        const groups = (await api().storage.get<BrushGroups>("brushGroups")) ?? NO_GROUPS;
        const groupName = (id: string) => groups.groups.find(g => g.id === groups.of["user:" + id])?.name;
        return (await readUserBrushes()).map(u => {
            const f = fileOf(u);
            const kind = f.script ? L("Script") : typeof f.shape === "object" ? `${f.shape.w}×${f.shape.h}` : f.shape;
            return {
                id: u.id, name: f.name, preview: filePreview(f), info: `${kind} · ${f.size ?? "-"}px · ${f.opacity ?? 100}%`, group: u.pack ?? groupName(u.id) ?? "",
                view: () => ({ preview: filePreview(f), text: brushJson(f) })
            };
        });
    },
    async remove(id) {
        const user = await readUserBrushes();
        await api().storage.set("userBrushes", user.filter(u => u.id !== id));
        const settings = await api().storage.get<Record<string, BrushSetting>>("brushSettings");
        if (settings?.["user:" + id]) {
            const { ["user:" + id]: _, ...rest } = settings;
            await api().storage.set("brushSettings", rest);
        }
    },
    async import() {
        const file = await api().files.openText({ filters: [{ name: "VMRM Brush", extensions: ["vmbrush", "vmbrushpack"] }] });
        if (!file) return 0;
        const parsed = parseBrushes(file.text);
        const pack = /\.vmbrushpack$/i.test(file.name) ? parsed.name || file.name.replace(/\.vmbrushpack$/i, "") : undefined;
        const n = (await addUserBrushes(parsed.brushes, undefined, pack)).added;
        api().notify(n ? `+${n}` : L("No changes."));
        return n;
    }
};

const paletteSource: AssetSource = {
    id: "palettes",
    title: "Palettes",
    icon: svgs.palette,
    async list() {
        const list = (await api().storage.get<PaletteGroup[]>("palettes")) ?? DEFAULT_PALETTES;
        return list.map(p => ({
            id: p.id, name: p.name, preview: paletteSvg(p.colors), info: String(p.colors.length),
            view: () => ({ preview: paletteSvg(p.colors), text: p.colors.map(c => "#" + c.replace("#", "")).join("\n") })
        }));
    },
    async remove(id) {
        const list = (await api().storage.get<PaletteGroup[]>("palettes")) ?? DEFAULT_PALETTES;
        await api().storage.set("palettes", list.filter(p => p.id !== id));
    },
    async import() {
        const path = await api().files.pickFile({ filters: [{ name: "Palette", extensions: PALETTE_IMPORT_EXTS }] });
        if (!path) return 0;
        const bytes = await api().files.readPicked(path);
        if (!bytes) return 0;
        const parsed = await readPaletteBytes(path.split(/[\\/]/).pop() ?? "palette", bytes);
        if (!parsed.colors.length) {
            api().notify(L("No colors found."), "error");
            return 0;
        }
        const list = (await api().storage.get<PaletteGroup[]>("palettes")) ?? DEFAULT_PALETTES;
        await api().storage.set("palettes", [...list, { id: uid(), name: parsed.name, colors: parsed.colors }]);
        if (parsed.more) api().notify(L("Only the first 256 colors were saved."));
        return 1;
    },
    exportFormats: PALETTE_FORMATS.map(f => ({ id: f.id, name: f.name })),
    async export(id, format) {
        const list = (await api().storage.get<PaletteGroup[]>("palettes")) ?? DEFAULT_PALETTES;
        const p = list.find(x => x.id === id);
        if (!p) return;
        const f = PALETTE_FORMATS.find(x => x.id === format) ?? PALETTE_FORMATS[0];
        const path = await api().files.saveFile({
            defaultName: (p.name.replace(/[\\/:*?"<>|]+/g, "_").trim() || "palette") + "." + f.ext,
            filters: [{ name: f.name, extensions: [f.ext] }],
            data: formatPalette(f.id, p)
        });
        if (path) api().notify(path);
    }
};

export const assetSources = [brushSource, paletteSource];
