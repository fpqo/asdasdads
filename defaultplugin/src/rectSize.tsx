export type Box = { x0: number, y0: number, x1: number, y1: number };

export function boxOf(a: [number, number], b: [number, number], w?: number, h?: number): Box {
    const box = { x0: Math.min(a[0], b[0]), y0: Math.min(a[1], b[1]), x1: Math.max(a[0], b[0]), y1: Math.max(a[1], b[1]) };
    if (w === undefined || h === undefined) return box;
    return { x0: Math.max(0, box.x0), y0: Math.max(0, box.y0), x1: Math.min(w - 1, box.x1), y1: Math.min(h - 1, box.y1) };
}

const LABEL: React.CSSProperties = {
    position: "absolute", pointerEvents: "none", whiteSpace: "nowrap", fontSize: 11, lineHeight: "15px", padding: "0 4px",
    color: "#ffffff", backgroundColor: "rgba(0, 0, 0, .65)", fontVariantNumeric: "tabular-nums", zIndex: 2
};

export function RectSize({ box, w, h }: { box: Box | null, w: number, h: number }) {
    if (!box || box.x1 < box.x0 || box.y1 < box.y0) return null;
    const bw = box.x1 - box.x0 + 1, bh = box.y1 - box.y0 + 1;
    const pct = (v: number, of: number) => `${v / of * 100}%`;
    return (
        <>
            <div data-rect-width style={{ ...LABEL, left: pct(box.x0 + bw / 2, w), top: pct(box.y0, h), transform: "translate(-50%, calc(-100% - 3px))" }}>{bw}</div>
            <div data-rect-height style={{ ...LABEL, left: pct(box.x0, w), top: pct(box.y0 + bh / 2, h), transform: "translate(calc(-100% - 3px), -50%)" }}>{bh}</div>
        </>
    );
}
