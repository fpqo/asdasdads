import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import type { AiContent, OptionValue, ProjectOption } from "vmrm-sdk";
import { errorText } from "./store";
import { createProject, projects, loadProjects } from "./projects";
import { openProjectWindow, windowLabel } from "./windows";
import { projectTypes } from "./plugin/loader";

export type McpResult = { content: AiContent[], isError?: boolean };
type Handler = (name: string, args: Record<string, unknown>) => Promise<McpResult>;
type Call = { id: number, target: string, name: string, args?: Record<string, unknown> };

export type McpStatus = { enabled: boolean, port: number, token: string, running: boolean, error: string | null, exe: string };

let handler: Handler | null = null;
let watching = false;

export function textResult(text: string, isError = false): McpResult {
    return { content: [{ type: "text", text }], isError };
}

export function setMcpHandler(h: Handler | null) {
    handler = h;
}

export function watchMcp() {
    if (watching) return;
    watching = true;
    const label = getCurrentWindow().label;
    listen<Call>("vmrm:mcp-call", async e => {
        const call = e.payload;
        if (call.target !== label) return;
        let result: McpResult;
        try {
            result = handler ? await handler(call.name, call.args ?? {}) : textResult("This window is not ready.", true);
        } catch (err) {
            result = textResult(errorText(err), true);
        }
        invoke("mcp_reply", { id: call.id, result }).catch(() => { });
    }).catch(() => { });
}

export function registerMcpTools(project: string, name: string, tools: unknown[]) {
    return invoke("mcp_register", { project, name, tools }).catch(() => { });
}

export function unregisterMcpTools() {
    return invoke("mcp_unregister").catch(() => { });
}

export function mcpStatus() {
    return invoke<McpStatus>("mcp_status");
}

export function mcpSet(enabled: boolean, port: number) {
    return invoke<McpStatus>("mcp_set", { enabled, port });
}

export function mcpRegenToken() {
    return invoke<McpStatus>("mcp_regen_token");
}

function findProject(key: string) {
    const k = key.trim().toLowerCase();
    const list = projects.get();
    return list.find(p => p.id.toLowerCase() === k) ?? list.find(p => p.name.toLowerCase() === k) ?? null;
}

async function choicesOf(o: ProjectOption) {
    if (!o.choicesFrom) return o.choices;
    try {
        const list = await o.choicesFrom();
        return Array.isArray(list) ? list : o.choices;
    } catch {
        return o.choices;
    }
}

function findType(key: string) {
    const k = key.trim().toLowerCase();
    const list = projectTypes.get();
    return list.find(t => t.key.toLowerCase() === k) ?? list.find(t => t.id.toLowerCase() === k) ?? list.find(t => t.name.toLowerCase() === k) ?? null;
}

async function waitForWindow(id: string) {
    for (let i = 0; i < 50; i++) {
        await new Promise(r => setTimeout(r, 200));
        if (await WebviewWindow.getByLabel(windowLabel(id))) {
            await new Promise(r => setTimeout(r, 1200));
            return;
        }
    }
}

const PICKED = new Set(["folder", "file"]);

export function startWindowMcp() {
    watchMcp();
    setMcpHandler(async (name, args) => {
        if (name === "list_projects") {
            await loadProjects().catch(() => { });
            const types = projectTypes.get();
            const list = await Promise.all(projects.get().map(async p => {
                const t = types.find(x => x.key === p.type);
                return {
                    id: p.id,
                    name: p.name,
                    type: t ? [t.group, t.name].filter(Boolean).join(" · ") : p.type,
                    open: !!(await WebviewWindow.getByLabel(windowLabel(p.id)))
                };
            }));
            return textResult(JSON.stringify(list, null, 2));
        }
        if (name === "open_project") {
            const p = findProject(String(args.project ?? ""));
            if (!p) return textResult("No project with that id or name.", true);
            await openProjectWindow(p);
            await waitForWindow(p.id);
            return textResult(`Opened ${p.name}. Its tools are available now.`);
        }
        if (name === "list_project_types") {
            const list = await Promise.all(projectTypes.get().map(async t => {
                const defaults: Record<string, OptionValue> = {};
                for (const o of t.options ?? []) defaults[o.id] = o.default ?? (await choicesOf(o))?.[0] ?? "";
                const shown = (o: ProjectOption) => {
                    try {
                        return !o.when || o.when(defaults);
                    } catch {
                        return true;
                    }
                };
                return {
                type: t.key,
                name: t.name,
                group: t.group,
                description: t.description,
                single: t.single || undefined,
                options: await Promise.all((t.options ?? []).map(async o => ({
                    id: o.id,
                    label: o.label,
                    kind: o.kind && o.kind !== "text" ? o.kind : undefined,
                    required: o.required || undefined,
                    default: o.default,
                    choices: (await choicesOf(o))?.slice(0, 60),
                    pattern: o.pattern,
                    note: o.kind && PICKED.has(o.kind) ? "Only the user can choose this in VMRM's New Project page." : o.kind === "image" ? "A data:image/png;base64 URL." : undefined,
                    usedByDefault: shown(o) ? undefined : false
                })))
                };
            }));
            return textResult(JSON.stringify(list, null, 2));
        }
        if (name === "create_project") {
            const t = findType(String(args.type ?? ""));
            if (!t) return textResult("No project type " + args.type + ". Call list_project_types.", true);
            const given = (args.options && typeof args.options === "object" ? args.options : {}) as Record<string, unknown>;
            const values: Record<string, OptionValue> = {};
            for (const o of t.options ?? []) {
                const choices = await choicesOf(o);
                const v = given[o.id];
                if (v !== undefined && v !== null && v !== "") {
                    if (o.kind && PICKED.has(o.kind)) return textResult(`${o.id} must be chosen by the user in VMRM's New Project page.`, true);
                    if (o.kind === "image" && !/^data:image\/png;base64,/.test(String(v))) return textResult(`${o.id} must be a data:image/png;base64 URL.`, true);
                    values[o.id] = typeof v === "number" ? v : String(v);
                } else {
                    values[o.id] = o.default === "" && !o.fill && choices?.length ? choices[0] : o.default ?? choices?.[0] ?? "";
                }
            }
            for (const o of t.options ?? []) {
                let shown = true;
                try {
                    shown = !o.when || o.when(values);
                } catch { }
                if (!shown) continue;
                const v = String(values[o.id] ?? "");
                if (o.required && !v.trim()) return textResult(`${o.id} is required.`, true);
                if (o.pattern) {
                    let ok = true;
                    try {
                        ok = new RegExp("^(?:" + o.pattern + ")$").test(v);
                    } catch { }
                    if (!ok) return textResult(`${o.id} must match ${o.pattern}.`, true);
                }
            }
            await loadProjects().catch(() => { });
            const existing = t.single ? projects.get().find(p => p.type === t.key) : undefined;
            const title = String(args.name ?? "").trim() || t.name;
            const p = existing ?? await createProject(title, t.key, values);
            await openProjectWindow(p);
            await waitForWindow(p.id);
            return textResult(JSON.stringify({ id: p.id, name: p.name, opened: true, existing: !!existing }, null, 2));
        }
        return textResult("Unknown tool " + name, true);
    });
}
