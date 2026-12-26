import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export type ShiftMode = "move" | "brush";

const MOVE: Record<string, [number, number, number]> = {
    KeyW: [0, 0, 1], KeyS: [0, 0, -1], KeyA: [-1, 0, 0], KeyD: [1, 0, 0], Space: [0, 1, 0]
};
const SINK: [number, number, number] = [0, -1, 0];

function typing(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
}

export function flyControls(el: HTMLElement, camera: THREE.PerspectiveCamera, controls: OrbitControls, wake: () => void, shiftMode: () => ShiftMode) {
    const held = new Map<string, [number, number, number]>();
    let over = false;
    let last = 0;
    const forward = new THREE.Vector3(), right = new THREE.Vector3(), step = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);

    const advance = (now: number) => {
        if (!held.size) {
            last = 0;
            return false;
        }
        const dt = last ? Math.min(.1, (now - last) / 1000) : 1 / 60;
        last = now;
        let x = 0, y = 0, z = 0;
        for (const m of held.values()) { x += m[0]; y += m[1]; z += m[2]; }
        if (x || y || z) {
            camera.getWorldDirection(forward);
            right.crossVectors(forward, up).normalize();
            step.set(0, 0, 0).addScaledVector(forward, z).addScaledVector(right, x).addScaledVector(up, y);
            const speed = Math.max(.5, camera.position.distanceTo(controls.target)) * .5;
            step.normalize().multiplyScalar(speed * dt);
            camera.position.add(step);
            controls.target.add(step);
            controls.update();
        }
        return true;
    };
    const down = (e: KeyboardEvent) => {
        if (!over || typing(e) || e.ctrlKey || e.altKey || e.metaKey) return;
        if (e.key === "Shift") {
            if (shiftMode() !== "move" || held.has(e.code)) return;
            held.set(e.code, SINK);
            wake();
            return;
        }
        const m = MOVE[e.code];
        if (!m) return;
        e.preventDefault();
        e.stopPropagation();
        if (held.has(e.code)) return;
        held.set(e.code, m);
        wake();
    };
    const release = (e: KeyboardEvent) => {
        if (!held.delete(e.code)) return;
        if (e.key !== "Shift") e.stopPropagation();
    };
    const clear = () => { held.clear(); };
    const enter = () => { over = true; };
    const leave = () => { over = false; };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", release, true);
    window.addEventListener("blur", clear);
    el.addEventListener("pointerenter", enter);
    el.addEventListener("pointerleave", leave);
    return {
        advance,
        dropShift: () => { held.delete("ShiftLeft"); held.delete("ShiftRight"); },
        dispose: () => {
            window.removeEventListener("keydown", down, true);
            window.removeEventListener("keyup", release, true);
            window.removeEventListener("blur", clear);
            el.removeEventListener("pointerenter", enter);
            el.removeEventListener("pointerleave", leave);
        }
    };
}
