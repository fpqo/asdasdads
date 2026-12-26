import { useSyncExternalStore } from "react";
import type { Geometry } from "./models";

const selections = new Map<string, number[]>();
const listeners = new Set<() => void>();
let version = 0;
const EMPTY: number[] = [];

export const modelSelection = {
    get(id: string) {
        return selections.get(id) ?? EMPTY;
    },
    set(id: string, list: number[]) {
        selections.set(id, list);
        version++;
        listeners.forEach(l => l());
    },
    subscribe(fn: () => void) {
        listeners.add(fn);
        return () => { listeners.delete(fn); };
    }
};

export function useModelSelection(id: string): [number[], (list: number[]) => void] {
    useSyncExternalStore(modelSelection.subscribe, () => version);
    return [modelSelection.get(id), list => modelSelection.set(id, list)];
}

export type ViewCommand = "center" | "front" | "back" | "right" | "left" | "top" | "bottom" | "reset";
const viewListeners = new Set<(cmd: ViewCommand) => void>();

export function emitView(cmd: ViewCommand) {
    viewListeners.forEach(l => l(cmd));
}

export function onView(fn: (cmd: ViewCommand) => void) {
    viewListeners.add(fn);
    return () => { viewListeners.delete(fn); };
}

const revealListeners = new Set<(id: string, part: number) => void>();

export function revealPart(id: string, part: number) {
    revealListeners.forEach(l => l(id, part));
}

export function onRevealPart(fn: (id: string, part: number) => void) {
    revealListeners.add(fn);
    return () => { revealListeners.delete(fn); };
}

export function hiddenParts(geo: Geometry, hidden: string[] | undefined) {
    const out = new Uint8Array(geo.parts.length);
    if (!hidden?.length) return out;
    const set = new Set(hidden);
    geo.parts.forEach((_, i) => {
        let k = i, guard = 0;
        while (k >= 0 && guard++ < 64) {
            if (set.has(geo.parts[k].id)) { out[i] = 1; break; }
            k = geo.parts[k].parent;
        }
    });
    return out;
}

const faceIndexes = new WeakMap<Geometry, number[][]>();

export function partFaceIndex(geo: Geometry) {
    let index = faceIndexes.get(geo);
    if (!index) {
        const out: number[][] = geo.parts.map(() => []);
        geo.faces.forEach((f, i) => {
            let k = f.part, guard = 0;
            while (k >= 0 && guard++ < 64) {
                const list = out[k];
                if (!list) break;
                if (list[list.length - 1] !== i) list.push(i);
                k = geo.parts[k].parent;
            }
        });
        index = out;
        faceIndexes.set(geo, index);
    }
    return index;
}

export function partFaces(geo: Geometry, part: number): readonly number[] {
    return partFaceIndex(geo)[part] ?? [];
}
