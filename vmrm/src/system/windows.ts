import { getAllWebviewWindows, WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { emit, listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { markOpened, showOpened } from "./recent";

export const EVENTS = {
    projectsChanged: "vmrm:projects-changed",
    projectDeleted: "vmrm:project-deleted",
    settingsChanged: "vmrm:settings-changed",
    panelClosed: "vmrm:panel-closed",
    keyForward: "vmrm:key-forward",
    appExit: "vmrm:app-exit"
} as const;

const START = "main";
let exiting = false;

export function isExiting() {
    return exiting;
}

export function markExiting() {
    exiting = true;
}

export async function exitApp() {
    exiting = true;
    await emit(EVENTS.appExit, {});
}

async function projectWindows(except?: string) {
    return (await getAllWebviewWindows()).filter(w => w.label.startsWith("project-") && w.label !== except);
}

export async function showStartWindow(except?: string) {
    if (exiting || (await projectWindows(except)).length) return;
    const start = await WebviewWindow.getByLabel(START);
    if (!start) return;
    await start.show();
    await start.unminimize();
    await start.setFocus();
}

export async function hideStartWindow() {
    const me = getCurrentWindow();
    if (me.label === START) await me.hide();
}

export async function closeStartWhenDone() {
    for (let i = 0; i < 100; i++) {
        if (!(await projectWindows()).length) break;
        await new Promise(r => setTimeout(r, 100));
    }
    await getCurrentWindow().destroy();
}

export function windowLabel(projectId: string) {
    return "project-" + projectId;
}

export function parseLocation() {
    const params = new URLSearchParams(location.hash.slice(1));
    const project = params.get("project");
    return {
        project: project && /^[A-Za-z0-9-]+$/.test(project) ? project : null,
        panel: params.get("panel")
    };
}

export function panelLabel(projectId: string, panelId: string) {
    return "panel-" + projectId + "-" + panelId.replace(/[^A-Za-z0-9_-]/g, "_");
}

function windowBackground() {
    const c = getComputedStyle(document.documentElement).getPropertyValue("--primaryBackground").trim();
    return /^#[0-9a-f]{6}$/i.test(c) ? { backgroundColor: c } : {};
}

export async function openPanelWindow(projectId: string, panelId: string, title: string, size?: { width: number, height: number }) {
    const label = panelLabel(projectId, panelId);
    const existing = await WebviewWindow.getByLabel(label);
    if (existing) {
        await existing.setFocus();
        return;
    }
    const win = new WebviewWindow(label, {
        url: "index.html#project=" + projectId + "&panel=" + encodeURIComponent(panelId),
        title,
        width: size?.width ?? 260,
        height: size?.height ?? 460,
        minWidth: 120,
        minHeight: 160,
        decorations: false,
        resizable: true,
        alwaysOnTop: true,
        visible: false,
        ...windowBackground()
    });
    const shown = revealed(label);
    await created(win);
    await invoke("cloak_window", { label }).catch(() => { });
    await shown;
}

function created(win: WebviewWindow) {
    return new Promise<void>((resolve, reject) => {
        win.once("tauri://created", () => resolve());
        win.once("tauri://error", e => reject(new Error(String(e.payload))));
    });
}

function revealed(label: string) {
    return new Promise<void>(resolve => {
        let done = false;
        let stop: (() => void) | null = null;
        const finish = () => {
            if (done) return;
            done = true;
            stop?.();
            resolve();
        };
        listen<string>("vmrm://revealed", e => { if (e.payload === label) finish(); }).then(u => {
            if (done) u();
            else stop = u;
        }).catch(finish);
        setTimeout(finish, 12000);
    });
}

export async function destroyPanelWindow(projectId: string, panelId: string) {
    const existing = await WebviewWindow.getByLabel(panelLabel(projectId, panelId));
    if (existing) await existing.destroy();
}

const opening = new Map<string, Promise<void>>();

export function openProjectWindow(project: { id: string, name: string }) {
    markOpened(project.id);
    const label = windowLabel(project.id);
    const job = opening.get(label) ?? openProjectWindowNow(project, label).finally(() => opening.delete(label));
    opening.set(label, job);
    return job;
}

async function openProjectWindowNow(project: { id: string, name: string }, label: string) {
    const existing = await WebviewWindow.getByLabel(label);
    if (existing) {
        existing.once("tauri://destroyed", () => showOpened(project.id)).catch(() => { });
        await existing.unminimize();
        await existing.setFocus();
        return;
    }
    const win = new WebviewWindow(label, {
        url: "index.html#project=" + project.id,
        title: project.name + " - VMRM",
        width: 1200,
        height: 800,
        minWidth: 800,
        minHeight: 600,
        decorations: false,
        resizable: true,
        visible: false,
        ...windowBackground()
    });
    win.once("tauri://destroyed", () => showOpened(project.id)).catch(() => { });
    const shown = revealed(label);
    await created(win);
    await invoke("cloak_window", { label }).catch(() => { });
    await shown;
    await hideStartWindow();
    if (getCurrentWindow().label === START) showOpened(project.id);
}

export async function closeProjectWindow(projectId: string) {
    const existing = await WebviewWindow.getByLabel(windowLabel(projectId));
    if (!existing) return;
    await emit(EVENTS.projectDeleted, { id: projectId });
    for (let i = 0; i < 20; i++) {
        await new Promise(r => setTimeout(r, 100));
        if (!(await WebviewWindow.getByLabel(windowLabel(projectId)))) return;
    }
}

export function notifyProjectsChanged(id: string) {
    emit(EVENTS.projectsChanged, { id }).catch(() => { });
}

export function notifySettingsChanged() {
    emit(EVENTS.settingsChanged, {}).catch(() => { });
}

export function onEvent<T>(name: string, handler: (payload: T) => void) {
    return listen<T>(name, e => handler(e.payload));
}
