import { useEffect, useState } from "react";
import type { TreeNode } from "vmrm-sdk";
import fileSvg from "@fortawesome/fontawesome-free/svgs/solid/file.svg";
import fileCodeSvg from "@fortawesome/fontawesome-free/svgs/solid/file-code.svg";
import fileImageSvg from "@fortawesome/fontawesome-free/svgs/solid/file-image.svg";
import fileAudioSvg from "@fortawesome/fontawesome-free/svgs/solid/file-audio.svg";
import cubeSvg from "@fortawesome/fontawesome-free/svgs/solid/cube.svg";
import { api } from "./runtime";
import { bright, IconButton } from "./icons";
import { MODEL_PREFIX } from "./texture";
import { L } from "./i18n";

export const DISK = "disk:";
export const DISK_DIR = "ddir:";
export const DISK_MODEL = "dmodel:";

const GENERATED = "src/generated/resources";
const MAX_ENTRIES = 4000;
const TEXT = /\.(json|mcmeta|lang|toml|java|kt|kts|txt|md|properties|cfg|glsl|fsh|vsh|json5|mtl|obj|gradle|yml|yaml|xml|accesswidener|cs)$/i;
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const AUDIO = /\.(ogg|wav|mp3)$/i;
export const MODEL_FILE = /\.(obj|geo\.json)$/i;

type Entry = { path: string, dir: boolean };
type Mod = { folder: string, resources: string };
type Scan = { key: string, entries: Entry[] };

const scans = new Map<string, Scan>();
const runners = new Set<() => void>();

export function rescanDisk() {
    runners.forEach(run => run());
}

function managed(mod: Mod, ns: string) {
    return ["textures", "models", "particles"].map(d => `${mod.resources}assets/${ns}/${d}`);
}

async function scanDisk(mod: Mod, ns: string): Promise<Entry[]> {
    const skip = new Set(managed(mod, ns));
    const out: Entry[] = [];
    const queue = [mod.resources.replace(/\/$/, ""), GENERATED];
    while (queue.length && out.length < MAX_ENTRIES) {
        const dir = queue.shift()!;
        const list = await api().files.list(mod.folder, dir).catch(() => null);
        if (!list) continue;
        for (const e of list) {
            const path = dir + "/" + e.name;
            if (skip.has(path) || e.name.startsWith(".")) continue;
            out.push({ path, dir: e.dir });
            if (e.dir) queue.push(path);
        }
    }
    return out;
}

function fileIcon(name: string) {
    return bright(IMAGE.test(name) ? fileImageSvg : AUDIO.test(name) ? fileAudioSvg : TEXT.test(name) ? fileCodeSvg : fileSvg);
}

type DiskData = { kind?: string, namespace: string, mod?: Mod | null, models?: { id: string, file?: string, loose?: boolean }[] };

export function watchDisk(get: () => DiskData, refresh: () => void) {
    let alive = true;
    let busy = false;
    const run = async () => {
        const d = get();
        const mod = d.kind === "forge-mod" ? d.mod : null;
        if (!mod || busy) return;
        busy = true;
        try {
            const entries = await scanDisk(mod, d.namespace);
            const key = entries.map(e => e.path + (e.dir ? "/" : "")).join("\n");
            if (!alive || scans.get(mod.folder)?.key === key) return;
            scans.set(mod.folder, { key, entries });
            refresh();
        } finally {
            busy = false;
        }
    };
    run();
    window.addEventListener("focus", run);
    runners.add(run);
    return () => {
        alive = false;
        window.removeEventListener("focus", run);
        runners.delete(run);
    };
}

export function addDiskNodes(data: DiskData, root: TreeNode[], resourceFolder: (path: string) => TreeNode[], keepTop: (node: TreeNode) => boolean) {
    const mod = data.kind === "forge-mod" ? data.mod : null;
    if (!mod) return;
    const scan = scans.get(mod.folder);
    const res = mod.resources.replace(/\/$/, "");
    const cube = bright(cubeSvg);
    const loose = new Map((data.models ?? []).filter(m => m.loose && m.file).map(m => [m.file!, m.id]));
    const leaf = (path: string, name: string): TreeNode => {
        if (!MODEL_FILE.test(name)) return { id: DISK + path, name, icon: fileIcon(name) };
        const id = loose.get(path);
        return { id: DISK + path, name, icon: cube, doc: id ? MODEL_PREFIX + id : DISK_MODEL + path };
    };
    const generated: TreeNode = { id: DISK_DIR + GENERATED, name: "generated", children: [] };
    const genDirs = new Map<string, TreeNode[]>([[GENERATED, generated.children!]]);
    function genFolder(path: string): TreeNode[] {
        const hit = genDirs.get(path);
        if (hit) return hit;
        const i = path.lastIndexOf("/");
        const node: TreeNode = { id: DISK_DIR + path, name: path.slice(i + 1), children: [] };
        genFolder(path.slice(0, i)).push(node);
        genDirs.set(path, node.children!);
        return node.children!;
    }
    for (const e of scan?.entries ?? []) {
        const i = e.path.lastIndexOf("/");
        const dir = e.path.slice(0, i), name = e.path.slice(i + 1);
        if (e.path.startsWith(res + "/")) {
            const rel = e.path.slice(res.length + 1);
            if (e.dir) resourceFolder(rel);
            else resourceFolder(dir === res ? "" : dir.slice(res.length + 1)).push(leaf(e.path, name));
            continue;
        }
        if (!e.path.startsWith(GENERATED + "/")) continue;
        if (e.dir) genFolder(e.path);
        else genFolder(dir).push({ id: DISK + e.path, name, icon: fileIcon(name) });
    }
    const resources: TreeNode = { id: DISK_DIR + res, name: "resources", children: [] };
    const top = root.splice(0);
    root.push(resources);
    if (generated.children!.length) root.push(generated);
    for (const n of top) (keepTop(n) ? root : resources.children!).push(n);
}

export function diskTitle(docId: string) {
    const name = docId.split("/").pop()!.replace(/^(disk|dmodel):/, "");
    return { title: name, icon: docId.startsWith(DISK_MODEL) ? bright(cubeSvg) : fileIcon(name) };
}

const bytesUrl = (bytes: Uint8Array, type: string) => URL.createObjectURL(new Blob([bytes as BlobPart], { type }));

export function DiskDoc({ folder, docId }: { folder: string | undefined, docId: string }) {
    const path = docId.slice(DISK.length);
    const name = path.split("/").pop()!;
    const [text, setText] = useState<string | null>(null);
    const [url, setUrl] = useState<string | null>(null);
    const [missing, setMissing] = useState(false);
    const [tick, setTick] = useState(0);
    useEffect(() => {
        if (!folder) return;
        let made: string | null = null;
        let alive = true;
        setMissing(false);
        (async () => {
            if (!TEXT.test(name) && !IMAGE.test(name) && !AUDIO.test(name)) return;
            if (TEXT.test(name)) {
                const t = await api().files.readText(folder, path).catch(() => null);
                if (!alive) return;
                if (t === null) setMissing(true);
                setText(t);
                return;
            }
            const bytes = await api().files.readBytes(folder, path).catch(() => null);
            if (!alive) return;
            if (!bytes) return setMissing(true);
            const ext = name.split(".").pop()!.toLowerCase();
            made = bytesUrl(bytes, IMAGE.test(name) ? "image/" + (ext === "jpg" ? "jpeg" : ext) : "audio/" + ext);
            setUrl(made);
        })();
        const onFocus = () => setTick(n => n + 1);
        window.addEventListener("focus", onFocus);
        return () => {
            alive = false;
            window.removeEventListener("focus", onFocus);
            if (made) URL.revokeObjectURL(made);
        };
    }, [folder, path, tick]);
    const reveal = () => { if (folder) api().files.reveal(folder, path).catch(e => api().notify(String(e), "error")); };
    return (
        <div className="page" data-disk-doc={path} style={{ display: "flex", flexDirection: "column", minHeight: 0 }}>
            <div className="pageBar" style={{ paddingRight: 0 }}>
                <span className="dim small" style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", userSelect: "text" }}>{path}</span>
                <div className="barRight">
                    <IconButton name="redo" title={L("Reload")} data="disk-reload" onClick={() => setTick(n => n + 1)} />
                    <IconButton name="folder" title={L("Open in Explorer")} data="disk-reveal" onClick={reveal} />
                </div>
            </div>
            <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
                {missing ? (
                    <div className="centerMessage dim">{L("Not found")}</div>
                ) : !TEXT.test(name) && !IMAGE.test(name) && !AUDIO.test(name) ? (
                    <div className="centerMessage"><IconButton name="folder" title={L("Open in Explorer")} onClick={reveal} size={20} /></div>
                ) : url && IMAGE.test(name) ? (
                    <div style={{ padding: 16 }}>
                        <img src={url} style={{ imageRendering: "pixelated", minWidth: 128, maxWidth: "100%" }} />
                    </div>
                ) : url ? (
                    <div style={{ padding: 16 }}><audio src={url} controls /></div>
                ) : (
                    <pre data-disk-text style={{ margin: 0, padding: "8px 12px", fontSize: 12, fontFamily: "Consolas, monospace", userSelect: "text", whiteSpace: "pre", tabSize: 4 }}>{text ?? ""}</pre>
                )}
            </div>
        </div>
    );
}
