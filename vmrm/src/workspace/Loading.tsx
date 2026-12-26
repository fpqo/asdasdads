import { createStore, useStore } from "../system/store";

export type LoadStage = "settings" | "icons" | "plugins" | "read" | "compact" | "send" | "decode" | "open";

const STAGES: { id: LoadStage, label: string, weight: number }[] = [
    { id: "settings", label: "Settings", weight: 1 },
    { id: "icons", label: "Icons", weight: 1 },
    { id: "plugins", label: "Plugins", weight: 4 },
    { id: "read", label: "Reading", weight: 50 },
    { id: "compact", label: "Compacting", weight: 14 },
    { id: "send", label: "Receiving", weight: 10 },
    { id: "decode", label: "Decoding", weight: 10 },
    { id: "open", label: "Opening", weight: 10 }
];
const TOTAL = STAGES.reduce((a, s) => a + s.weight, 0);

export type LoadState = { stage: LoadStage, done?: number, total?: number, name?: string };

export const loadState = createStore<LoadState | null>(null);

export function setLoad(stage: LoadStage, done?: number, total?: number) {
    loadState.set(prev => ({ name: prev?.name, stage, done, total }));
}

export function setLoadName(name: string) {
    loadState.set(prev => prev ? { ...prev, name } : prev);
}

export function finishLoad() {
    requestAnimationFrame(() => requestAnimationFrame(() => loadState.set(null)));
}

export function whenSettled(quiet: number, cap: number) {
    return new Promise<void>(resolve => {
        const root = document.getElementById("root");
        const start = performance.now();
        let last = start;
        const watch = root ? new MutationObserver(() => { last = performance.now(); }) : null;
        watch?.observe(root!, { subtree: true, childList: true, attributes: true, characterData: true });
        const tick = () => {
            const now = performance.now();
            if (now - last < quiet && now - start < cap) {
                requestAnimationFrame(tick);
                return;
            }
            watch?.disconnect();
            resolve();
        };
        requestAnimationFrame(tick);
    });
}

export function finishWhenSettled() {
    whenSettled(250, 3000).then(() => loadState.set(null));
}

function mb(n: number) {
    return (n / 1048576).toFixed(n < 10485760 ? 1 : 0);
}

export function Loading() {
    const s = useStore(loadState);
    if (!s) return null;
    const i = STAGES.findIndex(x => x.id === s.stage);
    const part = s.total ? Math.min(1, (s.done ?? 0) / s.total) : 0;
    const before = STAGES.slice(0, i).reduce((a, x) => a + x.weight, 0);
    const overall = (before + STAGES[i].weight * part) / TOTAL;
    return (
        <div data-loading={s.stage} style={{
            position: "fixed", left: 0, right: 0, top: 30, bottom: 0, zIndex: 2000, display: "flex", alignItems: "center", justifyContent: "center",
            backgroundColor: "var(--primaryBackground)"
        }}>
            <div style={{ width: 300, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 16, fontWeight: 100, color: "var(--stressText)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name ?? ""}</div>
                <style>{"@keyframes vmrmLoadPulse { from { opacity: 1 } to { opacity: .35 } }"}</style>
                <div style={{ height: 2, backgroundColor: "var(--subBorder)" }}>
                    <div data-loading-bar style={{
                        height: "100%", width: (overall * 100).toFixed(1) + "%", backgroundColor: "var(--accent)", transition: "width .15s",
                        animation: s.total ? undefined : "vmrmLoadPulse .6s ease-in-out infinite alternate"
                    }} />
                </div>
                <div style={{ display: "flex", fontSize: 11, color: "var(--darkText)" }}>
                    <span style={{ flex: 1 }}>{STAGES[i].label}</span>
                    {s.total ? <span>{mb(s.done ?? 0)} / {mb(s.total)} MB</span> : null}
                    <span style={{ width: 40, textAlign: "right" }}>{Math.floor(overall * 100)}%</span>
                </div>
            </div>
        </div>
    );
}
