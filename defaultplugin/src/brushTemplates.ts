import type { BrushFile } from "vmrm-sdk";
import type { IconName } from "./icons";

export type Param = { key: string, label: string, min: number, max: number, step: number, value: number };
export type Template = { id: string, name: string, icon: IconName, params: Param[], make: (p: Record<string, number>) => string };

const IN = "v.d <= v.r + 0.5";

export const TEMPLATES: Template[] = [
    { id: "soft", name: "Soft", icon: "spray", params: [{ key: "h", label: "Hardness", min: 0, max: 1, step: .05, value: .5 }],
        make: p => `${IN} ? math.clamp((v.r + 0.5 - v.d) / math.max((v.r + 0.5) * ${(1 - p.h).toFixed(2)}, 0.5), 0, 1) : 0` },
    { id: "scatter", name: "Scatter", icon: "dice", params: [{ key: "p", label: "Density", min: .05, max: 1, step: .05, value: .3 }],
        make: p => `${IN} && v.rand < ${p.p}` },
    { id: "ring", name: "Ring", icon: "selEllipse", params: [{ key: "t", label: "Width", min: 1, max: 8, step: 1, value: 1 }],
        make: p => `${IN} && v.d > v.r + 0.5 - ${p.t}` },
    { id: "dither", name: "Dither", icon: "chessBoard", params: [{ key: "s", label: "Step", min: 2, max: 6, step: 1, value: 2 }],
        make: p => `${IN} && math.mod(math.abs(v.px + v.py), ${p.s}) == 0` },
    { id: "stripes", name: "Stripes", icon: "stairs", params: [{ key: "s", label: "Spacing", min: 2, max: 8, step: 1, value: 2 }, { key: "a", label: "Angle", min: 0, max: 2, step: 1, value: 0 }],
        make: p => `${IN} && math.mod(math.abs(${["v.py", "v.px", "v.px + v.py"][p.a]}), ${p.s}) == 0` },
    { id: "noise", name: "Noise", icon: "wave", params: [{ key: "f", label: "Falloff", min: 0, max: 1, step: .05, value: .6 }, { key: "p", label: "Density", min: .05, max: 1, step: .05, value: 1 }],
        make: p => `${IN} && v.rand < ${p.p ?? 1} ? v.rand / ${p.p ?? 1} * (1 - ${p.f} * v.d / (v.r + 1)) : 0` }
];

export function paramsOf(t: Template) {
    return Object.fromEntries(t.params.map(p => [p.key, p.value]));
}

export function templateOf(f: BrushFile) {
    const t = f.template && TEMPLATES.find(x => x.id === f.template!.id);
    return t ? { t, params: { ...paramsOf(t), ...f.template!.params } } : null;
}
