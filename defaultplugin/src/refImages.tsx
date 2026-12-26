import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { DocumentProps, FileDropDetail } from "vmrm-sdk";
import { api, checkerStore } from "./runtime";
import { compositeLayers, normalize, toImageData, uid } from "./layers";
import { K } from "./texture";
import { PICKER, useBrushes } from "./brushes";
import { bright, Icon, svgs, type IconName } from "./icons";
import { L } from "./i18n";
import { useContextMenu, type MenuEntry } from "./contextMenu";
import { ensureLibrary, forgetImage, library, libraryItem, readLibraryImage, refreshLibrary, rememberImage, thumbUrl, type LibImage, type LibItem } from "./refLibrary";
import type { PackData } from "./pack";

type ImageSource = { kind: "image", name: string, type: string, bytes: number[], lib?: string };
export type RefSource = ImageSource | { kind: "texture", id: string };
export type RefWindow = { id: string, doc: string, x: number | null, y: number, w: number, h: number, zoom: number | null, pan: [number, number], pick?: boolean, src: RefSource | null };

type Props = Pick<DocumentProps<PackData>, "data" | "setData" | "shared">;
type SetData = Props["setData"];
type Shared = Props["shared"];
type OpenBeside = DocumentProps<PackData>["openBeside"];
type Area = { w: number, h: number };
type View = { zoom: number | null, pan: [number, number] };

export const REF = "ref:";
const REF_TEX = REF + "tex:", REF_LIB = REF + "lib:";
const FIT: View = { zoom: null, pan: [0, 0] };
const MAX_SIDE = 2048;
const MAX_BYTES = 4 * 1024 * 1024;
const MIN_W = 170, MIN_H = 120, HEAD = 24;
const LEVELS = [.05, .075, .1, .15, .2, .25, .33, .5, .67, .75, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48, 64];
const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", bmp: "image/bmp" };

const bitmaps = new WeakMap<number[], Promise<ImageBitmap>>();

function bitmapOf(src: ImageSource) {
    let p = bitmaps.get(src.bytes);
    if (!p) {
        p = createImageBitmap(new Blob([new Uint8Array(src.bytes)], { type: src.type }));
        bitmaps.set(src.bytes, p);
    }
    return p;
}

async function prepare(bytes: Uint8Array, type: string, name: string): Promise<ImageSource> {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
    try {
        const big = Math.max(bmp.width, bmp.height);
        if (big <= MAX_SIDE && bytes.length <= MAX_BYTES) return { kind: "image", name, type, bytes: Array.from(bytes) };
        const k = Math.min(1, MAX_SIDE / big);
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(bmp.width * k));
        c.height = Math.max(1, Math.round(bmp.height * k));
        const g = c.getContext("2d")!;
        g.imageSmoothingQuality = "high";
        g.drawImage(bmp, 0, 0, c.width, c.height);
        const blob = await new Promise<Blob | null>(r => c.toBlob(r, "image/webp", .92));
        if (!blob) throw new Error("encode");
        return { kind: "image", name, type: blob.type || "image/webp", bytes: Array.from(new Uint8Array(await blob.arrayBuffer())) };
    } finally {
        bmp.close();
    }
}

async function adopt(img: LibImage, path?: string): Promise<ImageSource> {
    const src = await prepare(img.bytes, img.type, img.name);
    const lib = await rememberImage(path ? img : { name: img.name, type: src.type, bytes: new Uint8Array(src.bytes) }, path);
    return lib ? { ...src, lib } : src;
}

function imageType(path: string): string | undefined {
    return TYPES[path.split(".").pop()?.toLowerCase() ?? ""];
}

function failRead() {
    api().notify(L("The image could not be read."), "error");
}

async function readImage(path: string): Promise<ImageSource> {
    const bytes = await api().files.readPicked(path);
    if (!bytes) throw new Error("read");
    const name = path.split(/[\\/]/).pop() ?? "image";
    return adopt({ name, type: imageType(name) ?? "image/png", bytes }, path);
}

async function openImage(): Promise<RefSource | null> {
    const path = await api().files.pickFile({ filters: [{ name: L("Image"), extensions: Object.keys(TYPES) }] });
    if (!path) return null;
    try {
        return await readImage(path);
    } catch {
        failRead();
        return null;
    }
}

async function droppedImages(paths: string[], max: number): Promise<RefSource[]> {
    const out: RefSource[] = [];
    for (const path of paths.filter(p => imageType(p)).slice(0, max)) {
        try {
            out.push(await readImage(path));
        } catch { }
    }
    if (!out.length) failRead();
    return out;
}

function fileDrop(e: Event) {
    return (e as CustomEvent<FileDropDetail>).detail;
}

async function pasteImage(): Promise<RefSource | null> {
    const paths = await api().files.clipboardFiles(Object.keys(TYPES)).catch(() => [] as string[]);
    if (paths.length) {
        try {
            return await readImage(paths[0]);
        } catch {
            failRead();
            return null;
        }
    }
    try {
        for (const item of await navigator.clipboard.read()) {
            const type = item.types.find(t => t.startsWith("image/"));
            if (!type) continue;
            const blob = await item.getType(type);
            const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
            return await adopt({ name: `${L("Clipboard")} ${time}`, type, bytes: new Uint8Array(await blob.arrayBuffer()) });
        }
    } catch { }
    api().notify(L("No image in the clipboard."), "error");
    return null;
}

async function fromLibrary(item: LibItem): Promise<RefSource | null> {
    try {
        const img = await readLibraryImage(item);
        if (img) return { ...(await prepare(img.bytes, img.type, img.name)), lib: item.id };
    } catch { }
    failRead();
    refreshLibrary();
    return null;
}

function libDoc(item: { id: string, name: string }) {
    return REF_LIB + item.id + "/" + encodeURIComponent(item.name);
}

function libDocParts(docId: string) {
    const rest = docId.slice(REF_LIB.length);
    const cut = rest.indexOf("/");
    if (cut < 0) return { id: rest, name: "" };
    try {
        return { id: rest.slice(0, cut), name: decodeURIComponent(rest.slice(cut + 1)) };
    } catch {
        return { id: rest.slice(0, cut), name: "" };
    }
}

async function refDocOf(src: RefSource): Promise<string | null> {
    if (src.kind === "texture") return REF_TEX + src.id;
    const have = src.lib ? await libraryItem(src.lib) : null;
    const id = have ? have.id : await rememberImage({ name: src.name, type: src.type, bytes: new Uint8Array(src.bytes) });
    return id ? libDoc({ id, name: have?.name ?? src.name }) : null;
}

function besideEntries(openBeside: OpenBeside, doc: () => Promise<string | null>, disabled: boolean): MenuEntry[] {
    if (!openBeside) return [];
    const go = (dir?: "row" | "column") => doc().then(d => { if (d) openBeside(d, dir); });
    if (document.querySelectorAll("[data-doc-group]").length > 1) return [{ label: L("Open On Other Side"), disabled, run: () => go() }];
    return [
        { label: L("Split Right"), disabled, run: () => go("row") },
        { label: L("Split Down"), disabled, run: () => go("column") }
    ];
}

function patchRef(setData: SetData, id: string, patch: Partial<RefWindow>) {
    setData(d => ({ ...d, refs: (d.refs ?? []).map(r => r.id === id ? { ...r, ...patch } : r) }));
}

export function addRef(setData: SetData, doc: string, src: RefSource | null = null, at?: { x: number, y: number }) {
    setData(d => {
        const n = (d.refs ?? []).filter(r => r.doc === doc).length;
        const w = 260, h = 220;
        const win: RefWindow = {
            id: uid(), doc, w, h, zoom: null, pan: [0, 0], src,
            x: at ? Math.round(at.x - w / 2) : null,
            y: at ? Math.max(0, Math.round(at.y - HEAD / 2)) : 36 + (n % 6) * 24
        };
        return { ...d, refs: [...(d.refs ?? []), win] };
    });
}

function textureName(data: PackData, id: string) {
    const t = data.textures.find(x => x.id === id);
    return t ? t.path.split("/").pop() ?? t.path : "";
}

export function describeRef(data: PackData, docId: string) {
    const icon = bright(svgs.image);
    if (docId.startsWith(REF_TEX)) {
        const name = textureName(data, docId.slice(REF_TEX.length));
        return name ? { title: name, icon } : null;
    }
    const { id, name } = libDocParts(docId);
    if (name) return { title: name, icon };
    ensureLibrary();
    return { title: library.get().find(i => i.id === id)?.name ?? L("Reference Image"), icon };
}

function HeadButton({ name, title, on, onClick, data }: { name: IconName, title: string, on?: boolean, onClick: () => void, data: string }) {
    return (
        <div className={"barButton" + (on ? " chosen" : "")} title={title} data-action={data} onPointerDown={e => e.stopPropagation()} onClick={onClick}
            style={{ width: 22, height: HEAD - 1, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
            <Icon name={name} size={11} color={on ? "var(--stressText)" : "var(--darkText)"} />
        </div>
    );
}

function nextLevel(z: number, up: boolean) {
    if (up) return LEVELS.find(l => l > z + 1e-6) ?? z;
    return [...LEVELS].reverse().find(l => l < z - 1e-6) ?? z;
}

function drag(e: React.PointerEvent<HTMLElement>, onMove: (dx: number, dy: number) => void, onEnd: () => void, busy?: { current: boolean }) {
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    if (busy) busy.current = true;
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    const move = (m: PointerEvent) => {
        const dx = m.clientX - sx, dy = m.clientY - sy;
        if (!moved && Math.hypot(dx, dy) < 3) return;
        moved = true;
        onMove(dx, dy);
    };
    const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("lostpointercapture", up);
        if (busy) busy.current = false;
        if (moved) onEnd();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("lostpointercapture", up);
}

function Viewer({ src, data, shared, view, onView, pick, overlay }: {
    src: RefSource | null, data: PackData, shared: Shared, view: View, onView: (v: View, commit: boolean) => void, pick: boolean,
    overlay: (empty: boolean, failed: boolean) => ReactNode
}) {
    const body = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const [box, setBox] = useState<Area>({ w: 0, h: 0 });
    const [size, setSize] = useState<Area | null>(null);
    const [failed, setFailed] = useState(false);
    const [color, setColor] = shared.use<string>(K.color, "#000000ff");
    const { tool } = useBrushes(shared);
    const checker = useSyncExternalStore(checkerStore.subscribe, checkerStore.get);
    const raw = src?.kind === "texture" ? data.textures.find(t => t.id === src.id) : undefined;
    const tex = raw ? normalize(raw) : undefined;

    useEffect(() => {
        const el = body.current;
        if (!el) return;
        const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
        ro.observe(el);
        return () => ro.disconnect();
    }, []);

    useEffect(() => {
        setFailed(false);
        if (src?.kind !== "image") return;
        let alive = true;
        bitmapOf(src).then(b => {
            const c = canvas.current;
            if (!alive || !c) return;
            c.width = b.width;
            c.height = b.height;
            c.getContext("2d", { willReadFrequently: true })!.drawImage(b, 0, 0);
            setSize({ w: b.width, h: b.height });
        }, () => { if (alive) { setSize(null); setFailed(true); } });
        return () => { alive = false; };
    }, [src]);

    useEffect(() => {
        if (src?.kind !== "texture") return;
        const c = canvas.current;
        if (!tex || !c) { setSize(null); return; }
        c.width = tex.w;
        c.height = tex.h;
        c.getContext("2d", { willReadFrequently: true })!.putImageData(toImageData(compositeLayers(tex.layers, tex.w, tex.h), tex.w, tex.h), 0, 0);
        setSize({ w: tex.w, h: tex.h });
    }, [src, tex?.layers, tex?.w, tex?.h]);

    const fitRaw = size && box.w && box.h ? Math.min(box.w / size.w, box.h / size.h) : 1;
    const fit = fitRaw >= 1 ? Math.max(1, Math.floor(fitRaw)) : fitRaw;
    const zoom = view.zoom ?? fit;
    const live = useRef({ zoom, view, box, size, onView });
    live.current = { zoom, view, box, size, onView };

    useEffect(() => {
        const el = body.current;
        if (!el) return;
        const wheel = (e: WheelEvent) => {
            if ((e.target as Element).closest?.("[data-ref-overlay]")) return;
            e.preventDefault();
            e.stopPropagation();
            const { zoom: z, view: v, box, size, onView } = live.current;
            if (!size) return;
            const nz = nextLevel(z, (e.deltaY || e.deltaX) < 0);
            if (nz === z) return;
            const r = el.getBoundingClientRect();
            const px = e.clientX - r.left - box.w / 2, py = e.clientY - r.top - box.h / 2;
            onView({ zoom: nz, pan: [px - (px - v.pan[0]) * nz / z, py - (py - v.pan[1]) * nz / z] }, true);
        };
        el.addEventListener("wheel", wheel, { passive: false });
        return () => el.removeEventListener("wheel", wheel);
    }, []);

    const iw = size ? size.w * zoom : 0, ih = size ? size.h * zoom : 0;
    const ix = box.w / 2 + view.pan[0] - iw / 2, iy = box.h / 2 + view.pan[1] - ih / 2;
    const picking = pick || tool === PICKER;
    const empty = !src || (src.kind === "texture" && !tex) || failed;

    function pickAt(e: React.PointerEvent) {
        const c = canvas.current, r = body.current?.getBoundingClientRect();
        if (!c || !r || !size) return;
        const x = Math.floor((e.clientX - r.left - ix) / zoom), y = Math.floor((e.clientY - r.top - iy) / zoom);
        if (x < 0 || y < 0 || x >= size.w || y >= size.h) return;
        const [cr, cg, cb, ca] = c.getContext("2d", { willReadFrequently: true })!.getImageData(x, y, 1, 1).data;
        if (!ca) return;
        const hex = "#" + [cr, cg, cb, ca].map(v => v.toString(16).padStart(2, "0")).join("");
        if (hex !== color) setColor(hex);
    }

    function bodyDown(e: React.PointerEvent<HTMLDivElement>) {
        if (e.button === 2) return;
        if (e.button === 0 && (picking || e.altKey)) {
            pickAt(e);
            return;
        }
        if (e.button !== 0 && e.button !== 1) return;
        e.preventDefault();
        const z = zoom, p0 = view.pan;
        let next: View = { zoom: view.zoom, pan: p0 };
        drag(e, (dx, dy) => { next = { zoom: z, pan: [p0[0] + dx, p0[1] + dy] }; onView(next, false); }, () => onView(next, true));
    }

    return (
        <div ref={body} data-ref-body onPointerDown={bodyDown} onDoubleClick={e => { if (!picking && !e.altKey) onView(FIT, true); }}
            style={{ flex: 1, minHeight: 0, position: "relative", overflow: "hidden", cursor: picking ? "crosshair" : "grab" }}>
            <canvas ref={canvas} data-ref-canvas style={{
                position: "absolute", left: ix, top: iy, width: iw, height: ih, display: size && !empty ? "block" : "none",
                imageRendering: zoom >= 1.5 ? "pixelated" : "auto", pointerEvents: "none",
                backgroundColor: checker.b, backgroundImage: `conic-gradient(${checker.a} 25%, transparent 0 50%, ${checker.a} 0 75%, transparent 0)`,
                backgroundSize: "16px 16px"
            }} />
            {size && !empty && <span className="dim small" data-ref-zoom style={{ position: "absolute", left: 4, bottom: 2, pointerEvents: "none", textShadow: "0 0 2px var(--subSubBackground)" }}>{size.w}×{size.h} · {Math.round(zoom * 100)}%</span>}
            {overlay(empty, failed)}
        </div>
    );
}

function Thumb({ item, onClick, onMenu }: { item: LibItem, onClick: () => void, onMenu: (e: React.MouseEvent) => void }) {
    const [url, setUrl] = useState<string | null>(null);
    useEffect(() => {
        let alive = true;
        thumbUrl(item).then(u => { if (alive) setUrl(u); });
        return () => { alive = false; };
    }, [item.id]);
    return (
        <div className="barButton" title={item.path ?? item.name} data-lib-item={item.id} onClick={onClick} onContextMenu={onMenu}
            style={{ width: 50, height: 50, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid var(--subBorder)", cursor: "pointer", boxSizing: "border-box" }}>
            {url && <img src={url} draggable={false} style={{ maxWidth: 46, maxHeight: 46, pointerEvents: "none" }} />}
        </div>
    );
}

function BigButton({ name, title, data, onClick, size }: { name: IconName, title: string, data: string, onClick: () => void, size: number }) {
    return (
        <div className="barButton" title={title} data-action={data} onClick={onClick}
            style={{ width: size, height: size, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", border: "1px solid var(--subBorder)", boxSizing: "border-box" }}>
            <Icon name={name} size={size > 30 ? 16 : 12} color="var(--darkText)" />
        </div>
    );
}

function Picker({ failed, cover, onPick, onOpen, onPaste, openBeside }: {
    failed: boolean, cover: boolean, onPick: (item: LibItem) => void, onOpen: () => void, onPaste: () => void, openBeside: OpenBeside
}) {
    const list = useSyncExternalStore(library.subscribe, library.get);
    const menu = useContextMenu();
    useEffect(() => { refreshLibrary(); }, []);
    const hint = <span className="dim small" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{failed ? L("The image could not be read.") : L("Drag A Texture Or Image Here")}</span>;
    const itemMenu = (e: React.MouseEvent, item: LibItem) => menu.open(e, [
        { label: L("Open"), run: () => onPick(item) },
        ...besideEntries(openBeside, async () => libDoc(item), false),
        { separator: true },
        { label: L("Remove From List"), danger: true, run: () => forgetImage(item.id) }
    ]);
    return (
        <div data-ref-overlay data-ref-empty onPointerDown={e => e.stopPropagation()} onDoubleClick={e => e.stopPropagation()}
            style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", cursor: "default", backgroundColor: cover ? "var(--subSubBackground)" : "transparent" }}>
            {list.length ? (
                <>
                    <div style={{ display: "flex", alignItems: "center", gap: 4, padding: 4, flexShrink: 0 }}>
                        <BigButton name="folder" title={L("Open Image")} data="ref-open-big" size={26} onClick={onOpen} />
                        <BigButton name="paste" title={L("Paste Image")} data="ref-paste-big" size={26} onClick={onPaste} />
                        {hint}
                    </div>
                    <div data-ref-library style={{ flex: 1, minHeight: 0, overflow: "auto", display: "flex", flexWrap: "wrap", alignContent: "flex-start", gap: 4, padding: "0 4px 4px" }}>
                        {list.map(item => <Thumb key={item.id} item={item} onClick={() => onPick(item)} onMenu={e => itemMenu(e, item)} />)}
                    </div>
                </>
            ) : (
                <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, padding: 4 }}>
                    <div style={{ display: "flex", gap: 4 }}>
                        <BigButton name="folder" title={L("Open Image")} data="ref-open-big" size={40} onClick={onOpen} />
                        <BigButton name="paste" title={L("Paste Image")} data="ref-paste-big" size={40} onClick={onPaste} />
                    </div>
                    {hint}
                </div>
            )}
            {menu.menu}
        </div>
    );
}

function RefWin({ win, area, data, setData, shared, z, onRaise, openBeside }: Props & { win: RefWindow, area: Area, z: number, onRaise: () => void, openBeside: OpenBeside }) {
    const [pos, setPos] = useState({ x: win.x, y: win.y, w: win.w, h: win.h });
    const [view, setView] = useState<View>({ zoom: win.zoom, pan: win.pan });
    const [over, setOver] = useState(false);
    const [fileOver, setFileOver] = useState(false);
    const [browse, setBrowse] = useState(false);
    const busy = useRef(false);
    const timer = useRef<number | undefined>(undefined);
    const root = useRef<HTMLDivElement>(null);
    const menu = useContextMenu();
    const src = win.src;

    useEffect(() => { if (!busy.current) setPos({ x: win.x, y: win.y, w: win.w, h: win.h }); }, [win.x, win.y, win.w, win.h]);
    useEffect(() => { setView({ zoom: win.zoom, pan: win.pan }); }, [win.zoom, win.pan]);
    useEffect(() => () => clearTimeout(timer.current), []);

    useEffect(() => {
        const el = root.current;
        if (!el) return;
        const drop = (e: Event) => {
            e.stopPropagation();
            setOver(false);
            const doc = (e as CustomEvent<{ doc: string }>).detail.doc;
            if (data.textures.some(t => t.id === doc)) setSource({ kind: "texture", id: doc });
        };
        el.addEventListener("vmrm-tree-drop", drop);
        return () => el.removeEventListener("vmrm-tree-drop", drop);
    }, [data.textures, win.id]);

    useEffect(() => {
        const el = root.current;
        if (!el) return;
        const watch = new MutationObserver(() => setFileOver(el.hasAttribute("data-file-over")));
        watch.observe(el, { attributes: true, attributeFilter: ["data-file-over"] });
        const drop = (e: Event) => {
            e.stopPropagation();
            droppedImages(fileDrop(e).paths, 1).then(([s]) => { if (s) setSource(s); });
        };
        el.addEventListener("vmrm-file-drop", drop);
        return () => { watch.disconnect(); el.removeEventListener("vmrm-file-drop", drop); };
    }, [win.id]);

    const w = Math.max(MIN_W, Math.min(pos.w, area.w - 16)), h = Math.max(MIN_H, Math.min(pos.h, area.h - 8));
    const left = Math.max(0, Math.min(area.w - w, pos.x ?? area.w - w - 16));
    const top = Math.max(0, Math.min(area.h - h, pos.y));

    function setSource(s: RefSource) {
        setBrowse(false);
        patchRef(setData, win.id, { src: s, ...FIT });
    }

    function changeView(next: View, commit: boolean) {
        setView(next);
        if (!commit) return;
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => patchRef(setData, win.id, next), 300);
    }

    function moveDown(e: React.PointerEvent<HTMLElement>) {
        if (e.button !== 0) return;
        const x0 = left, y0 = top;
        let next = { x: x0, y: y0 };
        drag(e, (dx, dy) => { next = { x: Math.round(x0 + dx), y: Math.round(Math.max(0, y0 + dy)) }; setPos(p => ({ ...p, ...next })); },
            () => patchRef(setData, win.id, next), busy);
    }

    function resizeDown(e: React.PointerEvent<HTMLElement>) {
        if (e.button !== 0) return;
        e.stopPropagation();
        const w0 = w, h0 = h;
        let next = { w: w0, h: h0, x: left as number | null };
        drag(e, (dx, dy) => { next = { w: Math.round(Math.max(MIN_W, w0 + dx)), h: Math.round(Math.max(MIN_H, h0 + dy)), x: left }; setPos(p => ({ ...p, ...next })); },
            () => patchRef(setData, win.id, next), busy);
    }

    async function load(get: () => Promise<RefSource | null>) {
        const s = await get();
        if (s) setSource(s);
    }

    const close = () => setData(d => ({ ...d, refs: (d.refs ?? []).filter(r => r.id !== win.id) }));
    const togglePick = () => patchRef(setData, win.id, { pick: !win.pick });
    const fit = () => changeView(FIT, true);

    function openMenu(e: React.MouseEvent) {
        menu.open(e, [
            ...besideEntries(openBeside, () => src ? refDocOf(src) : Promise.resolve(null), !src),
            { separator: true },
            { label: L("Open Image"), run: () => load(openImage) },
            { label: L("Paste Image"), run: () => load(pasteImage) },
            { label: L("Image Library"), checked: browse, run: () => setBrowse(!browse) },
            { separator: true },
            { label: L("Pick Color (Alt+Click)"), checked: !!win.pick, run: togglePick },
            { label: L("Fit"), disabled: !src, run: fit },
            { separator: true },
            { label: L("Close"), run: close }
        ]);
    }

    const name = src?.kind === "texture" ? textureName(data, src.id) : src?.kind === "image" ? src.name : L("Reference Image");

    return (
        <div ref={root} data-float data-file-drop data-ref-window={win.id}
            onPointerDownCapture={onRaise} onPointerDown={e => e.stopPropagation()} onContextMenu={openMenu} onAuxClick={e => e.preventDefault()}
            onPointerEnter={() => setOver(!!document.body.dataset.treeDrag)} onPointerLeave={() => setOver(false)}
            style={{
                position: "absolute", left, top, width: w, height: h, zIndex: z, boxSizing: "border-box", pointerEvents: "auto",
                display: "flex", flexDirection: "column", backgroundColor: "var(--subSubBackground)",
                border: "1px solid " + (over || fileOver ? "var(--stressText)" : "var(--subBorder)"), boxShadow: "0 2px 10px rgba(0,0,0,.35)"
            }}>
            <div data-ref-head title={L("Move")} onPointerDown={moveDown} onDoubleClick={fit}
                style={{ height: HEAD, flexShrink: 0, display: "flex", alignItems: "center", gap: 2, paddingLeft: 6, borderBottom: "1px solid var(--subBorder)", backgroundColor: "var(--subBackground)", cursor: "move", userSelect: "none" }}>
                <Icon name="image" size={11} color="var(--darkText)" />
                <span className="small" data-ref-name style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", paddingLeft: 4, color: "var(--darkText)" }}>{name}</span>
                <HeadButton name="picker" title={L("Pick Color (Alt+Click)")} on={!!win.pick} data="ref-pick" onClick={togglePick} />
                <HeadButton name="images" title={L("Image Library")} on={browse} data="ref-library" onClick={() => setBrowse(!browse)} />
                <HeadButton name="paste" title={L("Paste Image")} data="ref-paste" onClick={() => load(pasteImage)} />
                <HeadButton name="expand" title={L("Fit")} data="ref-fit" onClick={fit} />
                <HeadButton name="xmark" title={L("Close")} data="ref-close" onClick={close} />
            </div>
            <Viewer src={src} data={data} shared={shared} view={view} onView={changeView} pick={!!win.pick}
                overlay={(empty, failed) => empty || browse ? (
                    <Picker failed={failed && !browse} cover={!empty} openBeside={openBeside}
                        onPick={item => load(() => fromLibrary(item))} onOpen={() => load(openImage)} onPaste={() => load(pasteImage)} />
                ) : null} />
            <div data-ref-resize title={L("Resize")} onPointerDown={resizeDown}
                style={{ position: "absolute", right: 0, bottom: 0, width: 12, height: 12, zIndex: 1, cursor: "nwse-resize", background: "linear-gradient(135deg, transparent 50%, var(--darkText) 50% 60%, transparent 60% 72%, var(--darkText) 72% 82%, transparent 82%)" }} />
            {menu.menu}
        </div>
    );
}

export function ReferenceWindows({ data, setData, shared, doc, openBeside }: Props & { doc: string, openBeside: OpenBeside }) {
    const layer = useRef<HTMLDivElement>(null);
    const [area, setArea] = useState<Area>({ w: 0, h: 0 });
    const [stack, setStack] = useState<string[]>([]);
    const textures = useRef(data.textures);
    textures.current = data.textures;

    useEffect(() => {
        const host = layer.current?.parentElement;
        if (!host) return;
        const measure = () => setArea({ w: host.clientWidth, h: host.clientHeight });
        const ro = new ResizeObserver(measure);
        ro.observe(host);
        measure();
        const drop = (e: Event) => {
            const d = (e as CustomEvent<{ doc: string, x?: number, y?: number }>).detail;
            if (!textures.current.some(t => t.id === d.doc)) return;
            const r = host.getBoundingClientRect();
            addRef(setData, doc, { kind: "texture", id: d.doc }, typeof d.x === "number" && typeof d.y === "number" ? { x: d.x - r.left, y: d.y - r.top } : undefined);
        };
        const fileDropped = (e: Event) => {
            const d = fileDrop(e);
            const r = host.getBoundingClientRect();
            droppedImages(d.paths, 8).then(list => list.forEach((s, i) => addRef(setData, doc, s, { x: d.x - r.left + i * 24, y: d.y - r.top + i * 24 })));
        };
        host.addEventListener("vmrm-tree-drop", drop);
        host.addEventListener("vmrm-file-drop", fileDropped);
        return () => { ro.disconnect(); host.removeEventListener("vmrm-tree-drop", drop); host.removeEventListener("vmrm-file-drop", fileDropped); };
    }, [doc]);

    const wins = (data.refs ?? []).filter(r => r.doc === doc);
    const ids = wins.map(w => w.id);
    const order = [...stack.filter(id => ids.includes(id)), ...ids.filter(id => !stack.includes(id))];
    const raise = (id: string) => { if (order[order.length - 1] !== id) setStack([...order.filter(i => i !== id), id]); };
    return (
        <div ref={layer} data-ref-layer style={{ position: "absolute", inset: 0, pointerEvents: "none", zIndex: 4 }}>
            {area.w > 0 && wins.map(w => <RefWin key={w.id} win={w} area={area} data={data} setData={setData} shared={shared} z={order.indexOf(w.id) + 1} onRaise={() => raise(w.id)} openBeside={openBeside} />)}
        </div>
    );
}

export function RefButton({ setData, doc }: { setData: SetData, doc: string }) {
    return (
        <div className="barButton" title={L("Reference Image")} data-action="ref-add" onClick={() => addRef(setData, doc)}>
            <Icon name="image" size={12} color="var(--darkText)" />
        </div>
    );
}

export function RefDoc({ docId, data, shared }: DocumentProps<PackData>) {
    const [src, setSrc] = useState<RefSource | null>(null);
    const [missing, setMissing] = useState(false);
    const [view, setView] = useState<View>(FIT);
    const [pick, setPick] = useState(false);
    const menu = useContextMenu();

    useEffect(() => {
        setView(FIT);
        setMissing(false);
        if (docId.startsWith(REF_TEX)) {
            setSrc({ kind: "texture", id: docId.slice(REF_TEX.length) });
            return;
        }
        setSrc(null);
        let alive = true;
        (async () => {
            const item = await libraryItem(libDocParts(docId).id);
            const img = item ? await readLibraryImage(item) : null;
            return img ? { ...(await prepare(img.bytes, img.type, img.name)), lib: item!.id } : null;
        })().then(s => { if (alive) { setSrc(s); setMissing(!s); } }, () => { if (alive) setMissing(true); });
        return () => { alive = false; };
    }, [docId]);

    const fit = () => setView(FIT);
    return (
        <div data-keep-focus data-ref-doc={docId} onAuxClick={e => e.preventDefault()}
            onContextMenu={e => menu.open(e, [
                { label: L("Pick Color (Alt+Click)"), checked: pick, run: () => setPick(!pick) },
                { label: L("Fit"), run: fit }
            ])}
            style={{ width: "100%", height: "100%", position: "relative", display: "flex", flexDirection: "column", backgroundColor: "var(--glass-subsub)" }}>
            <Viewer src={src} data={data} shared={shared} view={view} onView={v => setView(v)} pick={pick}
                overlay={empty => empty && missing ? (
                    <div data-ref-overlay className="dim small" style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>{L("The image could not be read.")}</div>
                ) : null} />
            <div style={{ position: "absolute", top: 4, right: 4, display: "flex", border: "1px solid var(--subBorder)", backgroundColor: "var(--subBackground)" }}>
                <HeadButton name="picker" title={L("Pick Color (Alt+Click)")} on={pick} data="ref-doc-pick" onClick={() => setPick(!pick)} />
                <HeadButton name="expand" title={L("Fit")} data="ref-doc-fit" onClick={fit} />
            </div>
            {menu.menu}
        </div>
    );
}
