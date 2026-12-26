import { appDataDir, join } from "@tauri-apps/api/path";
import { exists, readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { createStore } from "./store";
import { projects } from "./projects";

export const openedAt = createStore<Record<string, number>>({});

async function file() {
    return join(await appDataDir(), "opened.json");
}

async function readOpened(): Promise<Record<string, number>> {
    try {
        const f = await file();
        if (!(await exists(f))) return {};
        const raw = JSON.parse(await readTextFile(f));
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
        return Object.fromEntries(Object.entries(raw).filter(([k, v]) => /^[A-Za-z0-9-]+$/.test(k) && typeof v === "number" && Number.isFinite(v))) as Record<string, number>;
    } catch {
        return {};
    }
}

export async function loadOpened() {
    openedAt.set({ ...(await readOpened()), ...openedAt.get() });
}

let writing = Promise.resolve();
const pending = new Map<string, number>();

export function showOpened(id: string) {
    const at = pending.get(id);
    if (at === undefined) return;
    pending.delete(id);
    openedAt.set({ ...openedAt.get(), [id]: at });
}

export function markOpened(id: string) {
    const now = Date.now();
    pending.set(id, now);
    writing = writing.then(async () => {
        const known = new Set(projects.get().map(p => p.id));
        const merged = { ...(await readOpened()), ...openedAt.get(), ...Object.fromEntries(pending), [id]: now };
        const next = known.size ? Object.fromEntries(Object.entries(merged).filter(([k]) => k === id || known.has(k))) : merged;
        await writeTextFile(await file(), JSON.stringify(next));
    }).catch(() => { });
}
