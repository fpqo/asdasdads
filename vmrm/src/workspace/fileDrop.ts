import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { FileDropDetail } from "vmrm-sdk";

export function listenFileDrops() {
    let over: Element | null = null;
    const mark = (el: Element | null) => {
        if (el === over) return;
        over?.removeAttribute("data-file-over");
        over = el;
        over?.setAttribute("data-file-over", "");
    };
    const at = (p: { x: number, y: number }) => {
        const k = window.devicePixelRatio || 1;
        const x = p.x / k, y = p.y / k;
        return { x, y, el: document.elementFromPoint(x, y) };
    };
    const off = getCurrentWebview().onDragDropEvent(e => {
        const p = e.payload;
        if (p.type === "leave") {
            mark(null);
            return;
        }
        const { x, y, el } = at(p.position);
        if (p.type === "drop") {
            mark(null);
            const detail: FileDropDetail = { paths: p.paths, x, y };
            el?.dispatchEvent(new CustomEvent("vmrm-file-drop", { bubbles: true, detail }));
            return;
        }
        mark(el?.closest("[data-file-drop]") ?? null);
    });
    return () => {
        mark(null);
        off.then(f => f());
    };
}
