import { actionHint } from "./actions";

const DATA_KEYS: Record<string, string> = {
    "layer-add": "layers.new", "layer-dup": "layers.duplicate", "layer-up": "layers.up", "layer-down": "layers.down", "layer-delete": "layers.delete",
    "layer-collapse": "layers.collapse", "layer-visible": "layers.visible", "layer-clip": "layers.clip", "tune-clip": "layers.clip",
    "mask-edit": "layers.maskEdit", "mask-invert": "layers.maskInvert", "mask-remove": "layers.maskDelete", "mask-add": "layers.maskAdd", "filter-add": "layers.filterAdd",
    "frame-add": "frames.new", "frame-dup": "frames.duplicate", "frame-left": "frames.left", "frame-right": "frames.right", "frame-delete": "frames.delete",
    "frame-play": "frames.play", "frame-onion": "frames.onion", "frame-interpolate": "frames.interpolate",
    "brush-overlap": "brushes.overlap", "brush-edit-overlap": "brushes.overlap", "tool-overlap": "brushes.overlap",
    "pixel-perfect": "brushes.perfect", "tool-perfect": "brushes.perfect", "shape-fill": "brushes.shapeFill", "tool-fill": "brushes.shapeFill",
    "brush-from-layer": "brushes.fromLayer", "brush-import": "brushes.import", "brush-export": "brushes.export", "brush-delete": "brushes.delete", "brush-duplicate": "brushes.duplicate",
    "palette-new": "palette.new", "palette-from-image": "palette.fromImage", "palette-import": "palette.import", "palette-export": "palette.export",
    "palette-delete": "palette.delete", "palette-cols-minus": "palette.larger", "palette-cols-plus": "palette.smaller",
    "sel-grow": "sel.grow", "sel-shrink": "sel.shrink", "sel-flip-h": "sel.flipH", "sel-flip-v": "sel.flipV", "sel-rotate": "sel.rotate",
    "sel-fill": "sel.fill", "sel-outline": "sel.outline", "sel-clear": "sel.clear", "sel-adjust": "sel.adjust", "sel-texture": "sel.texture",
    "sel-layer": "sel.toLayer", "sel-mask": "sel.toMask", "tex-color": "sel.sourceColor", "tex-pixels": "sel.sourcePixels", "tex-seed": "sel.shuffle",
    "sel-panel-carry": "sel.carry", "sel-panel-cancel": "sel.cancel", "sel-panel-apply": "sel.apply",
    "gradient-add": "gradient.addColor", "gradient-reverse": "gradient.reverse", "gradient-shape": "gradient.shape",
    "gradient-cancel": "gradient.cancel", "gradient-apply": "gradient.apply",
    "delete": "texture.delete", "texture-model-import": "texture.modelImport", "texture-model-close": "texture.modelClose",
    "uv-toggle": "model.uvEditor", "model-shader": "model.shader", "model-night": "model.night", "model-pivot": "model.pivot", "delete-model": "model.remove",
    "uv-rotate": "uv.rotate", "uv-flip": "uv.flip", "uv-template": "uv.template",
    "part-fold": "parts.fold", "part-visible": "parts.visible", "parts-fold-all": "parts.foldAll", "parts-show-all": "parts.showAll",
    "particle-restart": "particle.restart", "particle-copy": "particle.copy", "particle-save": "particle.save", "particle-delete": "particle.delete",
    "emitter-add": "emitters.add", "emitter-dup": "emitters.duplicate", "emitter-delete": "emitters.delete", "emitter-visible": "emitters.visible",
    "loop": "spec.loop", "surface": "spec.surface", "collide": "spec.collide", "expire": "spec.expire", "translucent": "spec.translucent", "glow": "spec.glow",
    "code-copy": "spec.copyCode", "look-vanilla": "look.vanilla", "look-add": "look.newSprite",
    "fx-play": "fx.play", "fx-move": "fx.move", "fx-box": "fx.box", "fx-repeat": "fx.repeat", "fx-template": "fx.template", "fx-import": "fx.import", "fx-export": "fx.export"
};

const done = new WeakSet<Document>();

export function installKeyTips(doc: Document = document) {
    if (done.has(doc)) return;
    done.add(doc);
    (doc.defaultView ?? window).addEventListener("pointerover", e => {
        const el = (e.target as Element | null)?.closest?.("[data-key-action], [data-action]") as HTMLElement | null;
        if (!el) return;
        const id = el.dataset.keyAction ?? DATA_KEYS[el.dataset.action ?? ""];
        const title = el.getAttribute("title");
        if (!id || title == null) return;
        const old = el.dataset.keyTip ?? "";
        const base = old && title.endsWith(old) ? title.slice(0, -old.length) : title;
        const hint = actionHint(id);
        const tip = hint ? ` (${hint})` : "";
        if (tip) el.dataset.keyTip = tip;
        else delete el.dataset.keyTip;
        if (base + tip !== title) el.setAttribute("title", base + tip);
    }, true);
}
