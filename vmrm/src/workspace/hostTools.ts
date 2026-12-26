import type { AiContent, TreeMenuItem, TreeNode } from "vmrm-sdk";

export type HostAction = { id: string, title: string, context: string, section?: string, keys: string[], kind: "command" | "host" | "panel" | "pane" | "action", ready: boolean, on?: boolean };

export type HostApi = {
    actions: () => HostAction[],
    run: (id: string) => Promise<string | null>,
    tree: () => TreeNode[],
    describe: (doc: string) => string | null,
    open: (doc: string) => void,
    close: (doc: string) => void,
    state: () => Record<string, unknown>,
    menu: (node: string | null) => TreeMenuItem[] | string,
    rename: (node: string, name: string) => string | null,
    move: (node: string, target: string | null) => string | null
};

const str = (description: string) => ({ type: "string", description });

export const HOST_TOOLS = [
    {
        name: "list_actions",
        description: "List every operation VMRM can run in this project window (menu commands, tabs, panels, layers, frames, selection, brushes, palette, model, particle...). The same operations can be bound to keys. ready=false means it cannot run now (for example the wrong document is active).",
        properties: { query: str("Only actions whose id, title or section contains these words."), ready: { type: "boolean", description: "Only actions that can run now." } }
    },
    {
        name: "run_action",
        description: "Run an operation from list_actions by id, as if its key was pressed. Most act on the active document, layer, frame or selection, so open the document first.",
        properties: { id: str("Action id from list_actions.") },
        required: ["id"]
    },
    {
        name: "get_workspace",
        description: "What the project window shows: open tabs, the active document, panels, the side pane and whether there are unsaved changes.",
        properties: {}
    },
    {
        name: "list_tree",
        description: "The project's explorer tree. Each line is a node id; nodes with doc= can be opened with open_doc.",
        properties: { under: str("Only this node and its children."), depth: { type: "integer", description: "How many levels to show, default all." } }
    },
    {
        name: "open_doc",
        description: "Open a document (from list_tree or get_workspace) in a tab and make it active.",
        properties: { doc: str("Document id.") },
        required: ["doc"]
    },
    {
        name: "close_doc",
        description: "Close a document's tab.",
        properties: { doc: str("Document id.") },
        required: ["doc"]
    },
    {
        name: "tree_menu",
        description: "List the explorer's right-click menu for a node (or the empty area when node is omitted), or run one of its items with run. Items that open a file dialog wait for the user.",
        properties: { node: str("Node id or path from list_tree. Leave out for the empty-space menu."), run: str("Label of the item to run, as listed.") }
    },
    {
        name: "rename_node",
        description: "Rename an explorer node (texture, folder, model...).",
        properties: { node: str("Node id or path from list_tree."), name: str("New name.") },
        required: ["node", "name"]
    },
    {
        name: "move_node",
        description: "Move an explorer node into another node (a folder), or to the top when target is omitted.",
        properties: { node: str("Node id or path from list_tree."), target: str("Target node id or path. Leave out for the top level.") },
        required: ["node"]
    }
];

export const HOST_TOOL_NAMES = new Set(HOST_TOOLS.map(t => t.name));

function words(s: unknown) {
    return String(s ?? "").toLowerCase().split(/\s+/).filter(Boolean);
}

function treeText(nodes: TreeNode[], depth: number, d = 0): string[] {
    return nodes.flatMap(n => [
        "  ".repeat(d) + n.id + (n.name && n.name !== n.id ? ` "${n.name}"` : "") + (n.doc ? ` doc=${n.doc}` : "") + (n.children?.length ? ` (${n.children.length})` : ""),
        ...(n.children && d + 1 < depth ? treeText(n.children, depth, d + 1) : [])
    ]);
}

function findNode(nodes: TreeNode[], ref: string): TreeNode | null {
    const flat: [TreeNode, string][] = [];
    const walk = (list: TreeNode[], at: string) => {
        for (const n of list) {
            const path = at + (n.name ?? n.id);
            flat.push([n, path]);
            if (n.children) walk(n.children, path + "/");
        }
    };
    walk(nodes, "");
    const r = ref.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, "");
    const low = r.toLowerCase();
    const byName = flat.filter(([n]) => (n.name ?? n.id).toLowerCase() === low);
    return flat.find(([n]) => n.id === ref)?.[0]
        ?? flat.find(([n]) => n.doc === ref)?.[0]
        ?? flat.find(([, p]) => p.toLowerCase() === low)?.[0]
        ?? flat.find(([, p]) => p.toLowerCase().endsWith("/" + low))?.[0]
        ?? (byName.length === 1 ? byName[0][0] : null);
}

function nodeId(get: () => HostApi, ref: unknown): string | null {
    const r = String(ref ?? "").trim();
    if (!r) return null;
    return findNode(get().tree(), r)?.id ?? r;
}

const text = (t: string): AiContent[] => [{ type: "text", text: t }];

export async function callHostTool(get: () => HostApi, name: string, a: Record<string, unknown>): Promise<{ content: AiContent[], isError?: boolean }> {
    const api = new Proxy({} as HostApi, { get: (_, k: keyof HostApi) => get()[k] });
    const fail = (t: string) => ({ content: text(t), isError: true });
    if (name === "list_actions") {
        const w = words(a.query);
        const list = api.actions().filter(x => (!a.ready || x.ready) && w.every(k => (x.id + " " + x.title + " " + (x.section ?? "") + " " + x.context).toLowerCase().includes(k)));
        if (!list.length) return { content: text("No actions.") };
        return { content: text(list.map(x => `${x.id} | ${x.title} | ${x.section ? x.section + " / " : ""}${x.context} | ${x.kind}${x.keys.length ? " | keys " + x.keys.join(" / ") : ""}${x.on !== undefined ? " | " + (x.on ? "on" : "off") : ""}${x.ready ? "" : " | not ready"}`).join("\n")) };
    }
    if (name === "run_action") {
        const id = String(a.id ?? "").trim();
        const err = await api.run(id);
        if (err) return fail(err);
        await new Promise(r => setTimeout(r, 60));
        const after = api.actions().find(x => x.id === id);
        return { content: text(`Ran ${id}.${after?.on !== undefined ? " Now " + (after.on ? "on" : "off") + "." : ""}`) };
    }
    if (name === "get_workspace") return { content: text(JSON.stringify(api.state(), null, 2)) };
    if (name === "list_tree") {
        const all = api.tree();
        const under = a.under ? findNode(all, String(a.under)) : null;
        if (a.under && !under) return fail("No node " + a.under);
        const depth = Number(a.depth) > 0 ? Number(a.depth) : 99;
        const lines = treeText(under ? [under] : all, depth);
        return { content: text(lines.length ? lines.join("\n") : "The tree is empty.") };
    }
    if (name === "open_doc" || name === "close_doc") {
        const doc = String(a.doc ?? "");
        if (!api.describe(doc)) return fail("No document " + doc);
        if (name === "open_doc") api.open(doc);
        else api.close(doc);
        await new Promise(r => setTimeout(r, 120));
        return { content: text((name === "open_doc" ? "Opened " : "Closed ") + api.describe(doc)) };
    }
    if (name === "tree_menu") {
        const items = api.menu(nodeId(get, a.node));
        if (typeof items === "string") return fail(items);
        const runnable = items.filter((i): i is Exclude<TreeMenuItem, { separator: true }> => !i.separator);
        if (!a.run) return { content: text(runnable.length ? runnable.map(i => i.label + (i.disabled ? " (disabled)" : "") + (i.checked ? " (on)" : "")).join("\n") : "No menu items.") };
        const want = String(a.run).trim().toLowerCase();
        const item = runnable.find(i => i.label.toLowerCase() === want) ?? runnable.find(i => i.label.toLowerCase().includes(want));
        if (!item) return fail("No item " + a.run + ". Items: " + runnable.map(i => i.label).join(", "));
        if (item.disabled) return fail(item.label + " is disabled.");
        if (item.key === "rename") return fail("Use rename_node.");
        item.run();
        await new Promise(r => setTimeout(r, 120));
        return { content: text("Ran " + item.label + ".") };
    }
    if (name === "rename_node") {
        const err = api.rename(nodeId(get, a.node) ?? "", String(a.name ?? ""));
        return err ? fail(err) : { content: text("Renamed.") };
    }
    if (name === "move_node") {
        const err = api.move(nodeId(get, a.node) ?? "", nodeId(get, a.target));
        return err ? fail(err) : { content: text("Moved.") };
    }
    return fail("Unknown tool " + name);
}
