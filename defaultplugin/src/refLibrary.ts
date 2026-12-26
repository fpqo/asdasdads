import { api } from "./runtime";
import { uid } from "./layers";

export type LibItem = { id: string, name: string, added: number, thumb: string, path?: string, file?: string, hash?: string };
export type LibImage = { name: string, type: string, bytes: Uint8Array };

const KEY = "refLibrary";
const FOLDER = "refimages";
const THUMB = 96;
const LIMIT = 300;
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "image/bmp": "bmp" };

let folder: Promise<string> | null = null;
let items: LibItem[] = [];
let seq = 0;
let loaded = false;
let chain: Promise<unknown> = Promise.resolve();
const subs = new Set<() => void>();
const thumbs = new Map<string, Promise<string | null>>();

function dir() {
    if (!folder) {
        folder = api().files.workFolder(FOLDER);
        folder.catch(() => { folder = null; });
    }
    return folder;
}

export const library = {
    subscribe(fn: () => void) {
        subs.add(fn);
        return () => { subs.delete(fn); };
    },
    get: () => items
};

async function read(): Promise<LibItem[]> {
    const v = await api().storage.get<LibItem[]>(KEY);
    return Array.isArray(v) ? v : [];
}

export function ensureLibrary() {
    if (!loaded) refreshLibrary();
}

export async function refreshLibrary() {
    loaded = true;
    const n = ++seq;
    try {
        const all = await read();
        const paths = all.flatMap(i => i.path ? [i.path] : []);
        const ok = paths.length ? await api().files.pickedExists(paths) : [];
        const alive = new Set(paths.filter((_, k) => ok[k]));
        if (n !== seq) return;
        items = all.filter(i => !i.path || alive.has(i.path)).sort((a, b) => b.added - a.added);
        subs.forEach(f => f());
    } catch { }
}

function update(fn: (list: LibItem[]) => LibItem[]) {
    const job = chain.then(async () => {
        const before = await read();
        const after = fn(before);
        await api().storage.set(KEY, after);
        const keep = new Set(after.map(i => i.id));
        const gone = before.filter(i => !keep.has(i.id)).flatMap(i => [i.thumb, ...(i.file ? [i.file] : [])]);
        if (gone.length) await api().files.removeFiles(await dir(), gone).catch(() => 0);
    });
    chain = job.catch(() => { });
    return job.then(refreshLibrary);
}

async function thumbOf(img: LibImage) {
    const bmp = await createImageBitmap(new Blob([img.bytes as BlobPart], { type: img.type }));
    try {
        let k = THUMB / Math.max(bmp.width, bmp.height);
        if (k >= 1) k = Math.floor(k);
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(bmp.width * k));
        c.height = Math.max(1, Math.round(bmp.height * k));
        const g = c.getContext("2d")!;
        g.imageSmoothingEnabled = k < 1;
        g.imageSmoothingQuality = "high";
        g.drawImage(bmp, 0, 0, c.width, c.height);
        const blob = await new Promise<Blob | null>(r => c.toBlob(r, "image/png"));
        if (!blob) throw new Error("thumb");
        return new Uint8Array(await blob.arrayBuffer());
    } finally {
        bmp.close();
    }
}

async function hashOf(bytes: Uint8Array) {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
    return Array.from(d, b => b.toString(16).padStart(2, "0")).join("");
}

function sameFile(a: string, b: string) {
    return a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();
}

export async function rememberImage(img: LibImage, path?: string): Promise<string | null> {
    try {
        const list = await read();
        const hash = path ? undefined : await hashOf(img.bytes);
        const have = list.find(i => path ? !!i.path && sameFile(i.path, path) : i.hash === hash);
        if (have) {
            await update(l => l.map(i => i.id === have.id ? { ...i, added: Date.now() } : i));
            return have.id;
        }
        const id = uid();
        const root = await dir();
        const thumb = `thumbs/${id}.png`;
        const files = [{ path: thumb, data: await thumbOf(img) }];
        let file: string | undefined;
        if (path) await api().files.rememberPicked(path);
        else {
            file = `images/${id}.${EXT[img.type] ?? "png"}`;
            files.push({ path: file, data: img.bytes });
        }
        await api().files.writeFiles(root, files, { overwrite: true });
        const item: LibItem = { id, name: img.name, added: Date.now(), thumb, ...(path ? { path } : { file, hash }) };
        await update(l => [item, ...l.filter(i => i.id !== id)].sort((a, b) => b.added - a.added).slice(0, LIMIT));
        return id;
    } catch {
        return null;
    }
}

export function forgetImage(id: string) {
    thumbs.delete(id);
    return update(l => l.filter(i => i.id !== id));
}

export async function libraryItem(id: string) {
    if (!items.some(i => i.id === id)) await refreshLibrary();
    return items.find(i => i.id === id) ?? null;
}

export async function readLibraryImage(item: LibItem): Promise<LibImage | null> {
    if (item.path) {
        const bytes = await api().files.readPicked(item.path);
        return bytes ? { name: item.name, type: typeOf(item.path), bytes } : null;
    }
    if (!item.file) return null;
    const bytes = await api().files.readBytes(await dir(), item.file);
    return bytes ? { name: item.name, type: typeOf(item.file), bytes } : null;
}

export function thumbUrl(item: LibItem) {
    let p = thumbs.get(item.id);
    if (!p) {
        p = dir().then(d => api().files.readBytes(d, item.thumb)).then(b => b ? URL.createObjectURL(new Blob([b as BlobPart], { type: "image/png" })) : null, () => null);
        thumbs.set(item.id, p);
    }
    return p;
}

function typeOf(path: string) {
    const ext = path.split(".").pop()?.toLowerCase();
    return Object.keys(EXT).find(t => EXT[t] === ext) ?? (ext === "jpeg" ? "image/jpeg" : "image/png");
}
