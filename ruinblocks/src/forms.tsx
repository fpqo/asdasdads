import { useState, type ComponentType, type ReactNode } from "react";
import type { NewItemProps, NewTextureSpec } from "vmrm-sdk";
import copySvg from "./icons/copy.svg";
import plusSvg from "./icons/plus.svg";
import checkSvg from "./icons/check.svg";
import { Choice, copyText, Row, Svg, Toggle } from "./ui";
import { notifyError } from "./runtime";
import { GroupInput, importNotice, TakenError, TargetRow, useModGroups, useTarget, writeBlock } from "./target";
import { connectedPaths, doorPaths, fencePaths, modelPaths, planFlat, planConnected, planContinuous, planDoor, planFence, planModel, planSimple, planStackable, planTrapdoor, slotPaths, stackablePaths, trapdoorPaths, type Plan } from "./plan";
import { DOOR_MODELS, DOOR_MODES, DOOR_PROPERTIES, DOOR_SOUNDS, groupOf, TRAPDOOR_MODELS, TRAPDOOR_PROPERTIES, withGroup, type GroupDef } from "./spec";
import { FACE_PRESETS, FENCE_LABEL, FENCE_SLOTS, fenceSize, FOLDER, ID, LAYERS, LAYOUTS, PATH, PROPERTIES, ROTATES, SHAPES, SLOT_LABEL, SLOTS, STARTS, TAGS, titleOf, type Common, type Faces, type Layer, type Layout, type Rotate, type Start } from "./spec";
import cubeSvg from "./icons/cube.svg";
import continuousSvg from "./icons/border-all.svg";
import flatSvg from "./icons/note-sticky.svg";
import modelSvg from "./icons/shapes.svg";
import fenceSvg from "./icons/grip-lines-vertical.svg";
import thinSvg from "./icons/grip-lines.svg";
import linkSvg from "./icons/link.svg";
import stackSvg from "./icons/boxes-stacked.svg";
import doorSvg from "./icons/door-closed.svg";
import trapdoorSvg from "./icons/door-open.svg";

function useCommon(): [Common, (patch: Partial<Common>) => void] {
    const [c, set] = useState<Common>({ id: "", en: "", ja: "", group: "" });
    return [c, patch => set(v => ({ ...v, ...patch }))];
}

export const cleanId = (v: string) => v.toLowerCase().replace(/[\s-]+/g, "_");
export const cleanGroup = (v: string) => v.toLowerCase().replace(/[^a-z0-9_]/g, "");

function CommonRows({ c, set, modFolder }: { c: Common, set: (patch: Partial<Common>) => void, modFolder?: string }) {
    const groups = useModGroups(modFolder);
    const bad = !!c.id && !ID.test(c.id);
    const fresh = !!c.group && groups !== null && !groups.includes(c.group);
    return (
        <>
        <div className="formRow">
            <input className={"textInput" + (bad ? " invalid" : "")} value={c.id} placeholder="id" spellCheck={false} data-field="rb-id"
                onChange={e => set({ id: cleanId(e.target.value) })} style={{ width: 200 }} />
            <input className="textInput" value={c.en} placeholder={titleOf(c.id) || "English"} spellCheck={false} data-field="rb-en"
                onChange={e => set({ en: e.target.value })} style={{ width: 180 }} />
            <input className="textInput" value={c.ja} placeholder="日本語" spellCheck={false} data-field="rb-ja"
                onChange={e => set({ ja: e.target.value })} style={{ width: 160 }} />
            <GroupInput value={c.group} groups={groups ?? []} field="rb-group" onChange={v => set({ group: cleanGroup(v) })} style={{ width: 160 }} />
        </div>
        {fresh && (
            <Row label="New Group">
                <input className="textInput" value={c.groupEn ?? ""} placeholder={titleOf(c.group)} spellCheck={false} data-field="rb-group-en" title="Group English"
                    onChange={e => set({ groupEn: e.target.value })} style={{ width: 180 }} />
                <input className="textInput" value={c.groupJa ?? ""} placeholder="日本語" spellCheck={false} data-field="rb-group-ja" title="Group 日本語"
                    onChange={e => set({ groupJa: e.target.value })} style={{ width: 160 }} />
            </Row>
        )}
        </>
    );
}

function PathRow({ label, value, auto, set, field, textures, size }: { label: string, value: string, auto: string, set: (v: string) => void, field: string, textures: string[], size?: string }) {
    return (
        <Row label={label}>
            <input className={"textInput" + (!value || PATH.test(value) ? "" : " invalid")} value={value} placeholder={auto} spellCheck={false} list="rb-textures"
                data-field={field} onChange={e => set(e.target.value.toLowerCase().replace(/\\/g, "/"))} style={{ width: 320 }} />
            {size && <span className="dim small">{size}</span>}
            {textures.includes(value || auto) && <span className="dim small">Existing</span>}
        </Row>
    );
}

function folderInput(value: string, set: (v: string) => void) {
    return (
        <input className={"textInput" + (FOLDER.test(value) ? "" : " invalid")} value={value} spellCheck={false} data-field="rb-folder"
            onChange={e => set(e.target.value.toLowerCase().replace(/\\/g, "/"))} style={{ width: 260 }} />
    );
}

function Output({ p, id, plan, paint, group }: { p: NewItemProps, id: string, plan: { files: NewTextureSpec[], code: string, ok: boolean, model?: Plan["model"], models?: Plan["models"] }, paint?: boolean, group: GroupDef | null }) {
    const [copied, setCopied] = useState(false);
    const [busy, setBusy] = useState(false);
    const target = useTarget(p.modFolder);
    const known = useModGroups(p.modFolder);
    const { files, code: blockCode, ok, model } = plan;
    const code = withGroup(blockCode, group, known);
    const exists = (f: NewTextureSpec) => p.textures.includes(f.path);
    const fresh = files.filter(f => !exists(f));

    async function create() {
        if (!ok || busy) return;
        setBusy(true);
        let wrote: { synced: string, wrote: string } | null = null;
        if (p.modFolder && target?.state === "ready") {
            try {
                const r = await writeBlock(p.modFolder, [id], blockCode, group);
                wrote = { synced: blockCode, wrote: id };
                importNotice(r);
            } catch (e) {
                notifyError(e);
                if (e instanceof TakenError) { setBusy(false); return; }
            }
        }
        const ids = p.createTextures(fresh.map(f => ({ ...f, group: id })));
        for (const m of plan.models ?? []) p.createModel?.(m);
        const spec = paint && model ? { ...model, group: id, ...(wrote && model.ext?.ruin ? { ext: { ...model.ext, ruin: { ...(model.ext?.ruin as object), ...wrote } } } : {}) } : null;
        const doc = spec && p.createModel ? p.createModel(spec) : null;
        if (doc) p.open(doc);
        else if (ids.length) p.open(ids[0]);
        p.done();
    }

    return (
        <>
            <div style={{ padding: "4px 10px 0" }} data-rb-files>
                {files.map(f => (
                    <div key={f.path} className="small" data-rb-file={f.path} style={{ display: "flex", gap: 10, height: 20, alignItems: "center", opacity: exists(f) ? .5 : 1 }}>
                        <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.namespace}:{f.path}.png</span>
                        <span className="dim">{f.w}×{f.h}</span>
                        <span className="dim" style={{ width: 14 }} title={exists(f) ? "Exists" : undefined}>{exists(f) && <Svg svg={checkSvg} size={10} />}</span>
                    </div>
                ))}
            </div>
            <div style={{ position: "relative", margin: "8px 10px" }}>
                <pre data-rb-code style={{
                    margin: 0, padding: "8px 10px", fontSize: 12, fontFamily: "Consolas, monospace", userSelect: "text", whiteSpace: "pre", overflowX: "auto",
                    border: "1px solid var(--subBorder)", backgroundColor: "var(--subSubBackground)", opacity: ok ? 1 : .5
                }}>{code}</pre>
                <div className="squareButton" title="Copy" data-action="rb-copy" onClick={() => copyText(code, () => { setCopied(true); setTimeout(() => setCopied(false), 1200); }, notifyError)}
                    style={{ position: "absolute", top: 4, right: 4, width: 26, height: 26, color: copied ? "var(--accent)" : undefined }}>
                    <Svg svg={copySvg} />
                </div>
            </div>
            {p.modFolder && <Row label="Mod">
                <TargetRow folder={p.modFolder} target={target} />
            </Row>}
            <div className="formRow">
                <div className={"squareButton" + (ok && !busy ? "" : " disabled")} title={target?.state === "ready" ? "Create & Write" : "Create"} data-action="create" onClick={create}>
                    <Svg svg={plusSvg} size={13} />
                </div>
            </div>
        </>
    );
}

const likeOptions = PROPERTIES.map(x => [titleOf(x.toLowerCase()), x] as [string, string]);

export function SimpleForm(p: NewItemProps) {
    const [c, set] = useCommon();
    const [folder, setFolder] = useState(p.folder || "block");
    const [faces, setFaces] = useState<Faces>("all");
    const [paths, setPaths] = useState<Partial<Record<string, string>>>({});
    const [size, setSize] = useState(16);
    const [shapes, setShapes] = useState<string[]>([]);
    const [random, setRandom] = useState(false);
    const [axis, setAxis] = useState(false);
    const [prop, setProp] = useState("STONE");
    const [tag, setTag] = useState<string | null>("MINEABLE_WITH_PICKAXE");
    const plan = planSimple({ ...c, folder, faces, paths, size, shapes, random, axis, prop, tag });
    const auto = slotPaths({ id: c.id, folder, faces, paths: {} });
    return (
        <div data-rb-form="simple">
            <datalist id="rb-textures">{p.textures.map(t => <option key={t} value={t} />)}</datalist>
            <CommonRows c={c} set={set} modFolder={p.modFolder} />
            <Row label="Folder">{folderInput(folder, setFolder)}</Row>
            <Row label="Faces"><Choice value={faces} options={FACE_PRESETS} onChange={setFaces} data="faces" /></Row>
            {SLOTS[faces].map(k => {
                const value = paths[k] ?? "";
                const shown = value || auto[k];
                return (
                    <Row key={k} label={SLOT_LABEL[k]}>
                        <input className={"textInput" + (!value || PATH.test(value) ? "" : " invalid")} value={value} placeholder={auto[k]} spellCheck={false} list="rb-textures"
                            data-field={"rb-path-" + k.slice(1)} onChange={e => setPaths(v => ({ ...v, [k]: e.target.value.toLowerCase().replace(/\\/g, "/") }))} style={{ width: 320 }} />
                        {p.textures.includes(shown) && <span className="dim small">Existing</span>}
                    </Row>
                );
            })}
            <Row label="Size"><Choice value={size} options={[16, 32, 64].map(n => [String(n), n] as [string, number])} onChange={setSize} data="size" /></Row>
            <Row label="Shapes">
                <div className="choice" data-rb-choice="shapes">
                    {SHAPES.map(([label, s]) => (
                        <div key={s} className={"choiceItem" + (shapes.includes(s) ? " chosen" : "")} data-value={s}
                            onClick={() => setShapes(v => v.includes(s) ? v.filter(x => x !== s) : [...v, s])}>{label}</div>
                    ))}
                </div>
                <Toggle on={random} label="Random Rotate" onChange={v => { setRandom(v); if (v) setAxis(false); }} data="random" />
                <Toggle on={axis} label="Horizontal Axis" onChange={v => { setAxis(v); if (v) setRandom(false); }} data="axis" />
            </Row>
            <Row label="Like"><Choice value={prop} options={likeOptions} onChange={setProp} data="props" /></Row>
            <Row label="Tool"><Choice value={tag} options={TAGS} onChange={setTag} data="tag" /></Row>
            <Output p={p} id={c.id} plan={plan} group={groupOf(c)} paint />
        </div>
    );
}

export function ContinuousForm(p: NewItemProps) {
    const [c, set] = useCommon();
    const [folder, setFolder] = useState(p.folder || "block");
    const [size, setSize] = useState(4);
    const [variants, setVariants] = useState(0);
    const [prop, setProp] = useState("STONE");
    const [tag, setTag] = useState<string | null>("MINEABLE_WITH_PICKAXE");
    const [outline, setOutline] = useState(true);
    const [layout, setLayout] = useState<Layout>("wall");
    const plan = planContinuous({ ...c, folder, size, variants, prop, tag, outline, layout });
    return (
        <div data-rb-form="continuous">
            <CommonRows c={c} set={set} modFolder={p.modFolder} />
            <Row label="Folder">{folderInput(folder, setFolder)}</Row>
            <Row label="Border"><Choice value={size} options={[2, 3, 4, 5, 6].map(n => [n + "px", n] as [string, number])} onChange={setSize} data="size" /></Row>
            <Row label="Variants"><Choice value={variants} options={[0, 1, 2, 3, 4].map(n => [String(n), n] as [string, number])} onChange={setVariants} data="variants" /></Row>
            <Row label="Preview"><Choice value={layout} options={LAYOUTS} onChange={setLayout} data="layout" /></Row>
            <Row label="Start"><Toggle on={outline} label="Outline" onChange={setOutline} data="outline" /></Row>
            <Row label="Like"><Choice value={prop} options={likeOptions} onChange={setProp} data="props" /></Row>
            <Row label="Tool"><Choice value={tag} options={TAGS} onChange={setTag} data="tag" /></Row>
            <Output p={p} id={c.id} plan={plan} group={groupOf(c)} paint />
        </div>
    );
}

export function FlatForm(p: NewItemProps) {
    const [c, set] = useCommon();
    const [folder, setFolder] = useState(p.folder || "block/flat");
    const [mode, setMode] = useState<"sheet" | "lines">("sheet");
    const [w, setW] = useState(4);
    const [h, setH] = useState(4);
    const [count, setCount] = useState(2);
    const [family, setFamily] = useState("");
    const [level, setLevel] = useState(1);
    const [oriented, setOriented] = useState(false);
    const [noMask, setNoMask] = useState(false);
    const [emissive, setEmissive] = useState(false);
    const [item, setItem] = useState(true);
    const [sprouts, setSprouts] = useState(0);
    const spec = planFlat({ ...c, folder, mode, w, h, count, family, level, oriented, noMask, emissive, item, sprouts });
    const sizes = [1, 2, 3, 4].map(n => [String(n), n] as [string, number]);
    return (
        <div data-rb-form="flat">
            <CommonRows c={c} set={set} modFolder={p.modFolder} />
            <Row label="Folder">{folderInput(folder, setFolder)}</Row>
            <Row label="Mode"><Choice value={mode} options={[["Sheet", "sheet"], ["Lines", "lines"]]} onChange={setMode} data="mode" /></Row>
            {mode === "sheet" && (
                <Row label="Blocks">
                    <Choice value={w} options={sizes} onChange={setW} data="w" />
                    <span className="dim">×</span>
                    <Choice value={h} options={sizes} onChange={setH} data="h" />
                </Row>
            )}
            <Row label={mode === "lines" ? "Phases" : "Sheets"}><Choice value={count} options={sizes} onChange={setCount} data="count" /></Row>
            <Row label="Family">
                <input className="textInput" value={family} placeholder="family" spellCheck={false} data-field="rb-family"
                    onChange={e => setFamily(e.target.value.toLowerCase().replace(/[^a-z0-9_:]/g, ""))} style={{ width: 140 }} />
                {family && <Choice value={level} options={[1, 2, 3].map(n => [String(n), n] as [string, number])} onChange={setLevel} data="level" />}
            </Row>
            <Row label="Options">
                <Toggle on={oriented} label="Oriented" onChange={setOriented} data="oriented" />
                {mode === "sheet" && <Toggle on={noMask} label="Sharp Edges" onChange={setNoMask} data="nomask" />}
                <Toggle on={emissive} label="Emissive" onChange={setEmissive} data="emissive" />
                <Toggle on={item} label="Item Icon" onChange={setItem} data="item" />
            </Row>
            <Row label="Sprouts"><Choice value={sprouts} options={[0, 1, 2, 3, 4].map(n => [String(n), n] as [string, number])} onChange={setSprouts} data="sprouts" /></Row>
            <Output p={p} id={c.id} plan={spec} group={groupOf(c)} paint />
        </div>
    );
}

export function ModelForm(p: NewItemProps) {
    const [c, set] = useCommon();
    const [folder, setFolder] = useState(p.folder || "block");
    const [model, setModel] = useState("");
    const [existing, setExisting] = useState(false);
    const [texture, setTexture] = useState("");
    const [size, setSize] = useState(32);
    const [start, setStart] = useState<Start>("cube");
    const [rotate, setRotate] = useState<Rotate>("HORIZONTAL");
    const [layer, setLayer] = useState<Layer>("SOLID");
    const [prop, setProp] = useState("STONE");
    const [tag, setTag] = useState<string | null>("MINEABLE_WITH_PICKAXE");
    const plan = planModel({ ...c, existing, namespace: p.namespace, folder, model, texture, size, start, rotate, layer, prop, tag });
    const auto = modelPaths({ id: c.id, folder, model: "", texture: "" });
    return (
        <div data-rb-form="model">
            <datalist id="rb-textures">{p.textures.map(t => <option key={t} value={t} />)}</datalist>
            <CommonRows c={c} set={set} modFolder={p.modFolder} />
            <Row label="Folder">{folderInput(folder, setFolder)}</Row>
            <Row label="Model">
                <input className={"textInput" + (!model || PATH.test(model) ? "" : " invalid")} value={model} placeholder={auto.model} spellCheck={false} data-field="rb-model"
                    onChange={e => setModel(e.target.value.toLowerCase().replace(/\\/g, "/"))} style={{ width: 320 }} />
                <span className="dim small">.json</span>
                <Toggle on={existing} label="Existing" onChange={setExisting} data="existing" />
            </Row>
            {!existing && <>
                <PathRow label="Texture" value={texture} auto={auto.texture} set={setTexture} field="rb-path-texture" textures={p.textures} />
                <Row label="Size"><Choice value={size} options={[16, 32, 64].map(n => [String(n), n] as [string, number])} onChange={setSize} data="size" /></Row>
                <Row label="Start"><Choice value={start} options={STARTS} onChange={setStart} data="start" /></Row>
            </>}
            <Row label="Rotate"><Choice value={rotate} options={ROTATES} onChange={setRotate} data="rotate" /></Row>
            <Row label="Render"><Choice value={layer} options={LAYERS} onChange={setLayer} data="layer" /></Row>
            <Row label="Like"><Choice value={prop} options={likeOptions} onChange={setProp} data="props" /></Row>
            <Row label="Tool"><Choice value={tag} options={TAGS} onChange={setTag} data="tag" /></Row>
            <Output p={p} id={c.id} plan={plan} group={groupOf(c)} paint={!existing} />
        </div>
    );
}

function FenceForm({ p, thin }: { p: NewItemProps, thin: boolean }) {
    const [c, set] = useCommon();
    const [folder, setFolder] = useState(p.folder || "block");
    const [paths, setPaths] = useState({ pole: "", face: "" });
    const [prop, setProp] = useState("IRON_BLOCK");
    const [tag, setTag] = useState<string | null>("MINEABLE_WITH_PICKAXE");
    const plan = planFence({ ...c, folder, thin, ...paths, prop, tag });
    const auto = fencePaths({ id: c.id, folder, pole: "", face: "" });
    return (
        <div data-rb-form={thin ? "thinfence" : "fence"}>
            <datalist id="rb-textures">{p.textures.map(t => <option key={t} value={t} />)}</datalist>
            <CommonRows c={c} set={set} modFolder={p.modFolder} />
            <Row label="Folder">{folderInput(folder, setFolder)}</Row>
            {FENCE_SLOTS.map(k => {
                const key = k.slice(1) as "pole" | "face";
                const [w, h] = fenceSize(thin, k);
                return <PathRow key={k} label={FENCE_LABEL[k]} value={paths[key]} auto={auto[k as keyof typeof auto]} set={v => setPaths(x => ({ ...x, [key]: v }))} field={"rb-path-" + key} textures={p.textures} size={`${w}×${h}`} />;
            })}
            <Row label="Like"><Choice value={prop} options={likeOptions} onChange={setProp} data="props" /></Row>
            <Row label="Tool"><Choice value={tag} options={TAGS} onChange={setTag} data="tag" /></Row>
            <Output p={p} id={c.id} plan={plan} group={groupOf(c)} paint />
        </div>
    );
}

function ModelRow({ label, value, auto, set, field, children }: { label: string, value: string, auto: string, set: (v: string) => void, field: string, children?: ReactNode }) {
    return (
        <Row label={label}>
            <input className={"textInput" + (!value || PATH.test(value) ? "" : " invalid")} value={value} placeholder={auto} spellCheck={false} data-field={field}
                onChange={e => set(e.target.value.toLowerCase().replace(/\\/g, "/"))} style={{ width: 320 }} />
            <span className="dim small">.json</span>
            {children}
        </Row>
    );
}

const px = (list: number[]) => list.map(n => [n + "px", n] as [string, number]);

export function ConnectedForm(p: NewItemProps) {
    const [c, set] = useCommon();
    const [folder, setFolder] = useState(p.folder || "block");
    const [paths, setPaths] = useState({ texture: "", core: "", north: "" });
    const [existing, setExisting] = useState(false);
    const [size, setSize] = useState(32);
    const [width, setWidth] = useState(4);
    const [height, setHeight] = useState(16);
    const [link, setLink] = useState("");
    const [solid, setSolid] = useState(true);
    const [prop, setProp] = useState("STONE");
    const [tag, setTag] = useState<string | null>("MINEABLE_WITH_PICKAXE");
    const plan = planConnected({ ...c, namespace: p.namespace, folder, ...paths, existing, size, width, height, link, solid, prop, tag });
    const auto = connectedPaths({ id: c.id, folder, texture: "", core: "", north: "" });
    const path = (k: keyof typeof paths) => (v: string) => setPaths(x => ({ ...x, [k]: v }));
    return (
        <div data-rb-form="connected">
            <datalist id="rb-textures">{p.textures.map(t => <option key={t} value={t} />)}</datalist>
            <CommonRows c={c} set={set} modFolder={p.modFolder} />
            <Row label="Folder">{folderInput(folder, setFolder)}</Row>
            <PathRow label="Texture" value={paths.texture} auto={auto.texture} set={path("texture")} field="rb-path-texture" textures={p.textures} />
            <Row label="Size"><Choice value={size} options={[16, 32, 64].map(n => [String(n), n] as [string, number])} onChange={setSize} data="size" /></Row>
            <ModelRow label="Core" value={paths.core} auto={auto.core} set={path("core")} field="rb-model-core" />
            <ModelRow label="Arm" value={paths.north} auto={auto.north} set={path("north")} field="rb-model-north">
                <Toggle on={existing} label="Existing" onChange={setExisting} data="existing" />
            </ModelRow>
            {!existing && <>
                <Row label="Width"><Choice value={width} options={px([2, 4, 6, 8, 12, 16])} onChange={setWidth} data="width" /></Row>
                <Row label="Height"><Choice value={height} options={px([8, 12, 16, 24])} onChange={setHeight} data="height" /></Row>
            </>}
            <Row label="Link">
                <input className="textInput" value={link} placeholder={c.id || "link"} spellCheck={false} data-field="rb-link" title="Connect Group"
                    onChange={e => setLink(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} style={{ width: 160 }} />
                <Toggle on={solid} label="Connect to Solid" onChange={setSolid} data="solid" />
            </Row>
            <Row label="Like"><Choice value={prop} options={likeOptions} onChange={setProp} data="props" /></Row>
            <Row label="Tool"><Choice value={tag} options={TAGS} onChange={setTag} data="tag" /></Row>
            <Output p={p} id={c.id} plan={plan} group={groupOf(c)} paint />
        </div>
    );
}

export function StackableForm(p: NewItemProps) {
    const [c, set] = useCommon();
    const [folder, setFolder] = useState(p.folder || "block");
    const [texture, setTexture] = useState("");
    const [model, setModel] = useState("");
    const [existing, setExisting] = useState(false);
    const [size, setSize] = useState(32);
    const [count, setCount] = useState(4);
    const [prop, setProp] = useState("IRON_BLOCK");
    const [tag, setTag] = useState<string | null>("MINEABLE_WITH_PICKAXE");
    const plan = planStackable({ ...c, namespace: p.namespace, folder, texture, model, existing, size, count, prop, tag });
    const auto = stackablePaths({ id: c.id, folder, texture: "", model: "", count });
    const shown = stackablePaths({ id: c.id, folder, texture, model, count });
    return (
        <div data-rb-form="stackable">
            <datalist id="rb-textures">{p.textures.map(t => <option key={t} value={t} />)}</datalist>
            <CommonRows c={c} set={set} modFolder={p.modFolder} />
            <Row label="Folder">{folderInput(folder, setFolder)}</Row>
            <PathRow label="Texture" value={texture} auto={auto.texture} set={setTexture} field="rb-path-texture" textures={p.textures} />
            <Row label="Size"><Choice value={size} options={[16, 32, 64].map(n => [String(n), n] as [string, number])} onChange={setSize} data="size" /></Row>
            <Row label="Count"><Choice value={count} options={[1, 2, 3, 4].map(n => [String(n), n] as [string, number])} onChange={setCount} data="count" /></Row>
            <ModelRow label="Model" value={model} auto={auto.model} set={setModel} field="rb-model">
                <Toggle on={existing} label="Existing" onChange={setExisting} data="existing" />
            </ModelRow>
            <Row label="">
                <span className="dim small" data-rb-models>{shown.models.map(m => m.slice(m.lastIndexOf("/") + 1)).join(", ")}</span>
            </Row>
            <Row label="Like"><Choice value={prop} options={likeOptions} onChange={setProp} data="props" /></Row>
            <Row label="Tool"><Choice value={tag} options={TAGS} onChange={setTag} data="tag" /></Row>
            <Output p={p} id={c.id} plan={plan} group={groupOf(c)} paint />
        </div>
    );
}

export const doorLikeOptions = DOOR_PROPERTIES.map(x => [titleOf(x.toLowerCase()), x] as [string, string]);
export const trapdoorLikeOptions = TRAPDOOR_PROPERTIES.map(x => [titleOf(x.toLowerCase()), x] as [string, string]);

export function DoorForm({ p, trap }: { p: NewItemProps, trap: boolean }) {
    const [c, set] = useCommon();
    const [folder, setFolder] = useState(p.folder || "block");
    const [mode, setMode] = useState<"texture" | "model">("texture");
    const [paths, setPaths] = useState({ bottom: "", top: "", model: "", texture: "" });
    const [size, setSize] = useState(16);
    const [obj, setObj] = useState(false);
    const [sound, setSound] = useState("IRON");
    const [hand, setHand] = useState(true);
    const [handle, setHandle] = useState(true);
    const [prop, setProp] = useState(trap ? "IRON_TRAPDOOR" : "IRON_DOOR");
    const [tag, setTag] = useState<string | null>("MINEABLE_WITH_PICKAXE");
    const plan = trap ? planTrapdoor({ ...c, folder, mode, model: paths.model, texture: paths.texture, size, obj, sound, hand, prop, tag }) : planDoor({ ...c, folder, mode, ...paths, size, obj, sound, hand, prop, tag, handle });
    const auto = { ...doorPaths({ id: c.id, folder, bottom: "", top: "", model: "", texture: "" }), ...(trap ? trapdoorPaths({ id: c.id, folder, model: "", texture: "" }) : {}) };
    const path = (k: keyof typeof paths) => (v: string) => setPaths(x => ({ ...x, [k]: v }));
    const textureRow = <PathRow label="Texture" value={paths.texture} auto={auto.texture} set={path("texture")} field="rb-path-texture" textures={p.textures} />;
    const like = (v: string) => {
        const wood = v === "OAK_DOOR" || v === "OAK_TRAPDOOR";
        setProp(v);
        setSound(wood ? "OAK" : "IRON");
        setTag(wood ? "MINEABLE_WITH_AXE" : "MINEABLE_WITH_PICKAXE");
    };
    return (
        <div data-rb-form={trap ? "trapdoor" : "door"}>
            <datalist id="rb-textures">{p.textures.map(t => <option key={t} value={t} />)}</datalist>
            <CommonRows c={c} set={set} modFolder={p.modFolder} />
            <Row label="Folder">{folderInput(folder, setFolder)}</Row>
            <Row label="Mode"><Choice value={mode} options={DOOR_MODES} onChange={setMode} data="door-mode" /></Row>
            {mode === "texture" ? trap ? textureRow : <>
                <PathRow label="Bottom" value={paths.bottom} auto={auto.bottom} set={path("bottom")} field="rb-path-bottom" textures={p.textures} />
                <PathRow label="Top" value={paths.top} auto={auto.top} set={path("top")} field="rb-path-top" textures={p.textures} />
                <Row label="Start">
                    <Toggle on={handle} label="Handle" onChange={setHandle} data="door-handle" />
                    <span className="dim small">Top ↓ · Bottom ↑ · x 11–12</span>
                </Row>
                <Row label="Item Icon">
                    <span className="dim small" data-rb-door-item>{auto.item}</span>
                    {p.textures.includes(auto.item) && <span className="dim small">Existing</span>}
                </Row>
            </> : <>
                <Row label="Model">
                    <input className={"textInput" + (!paths.model || PATH.test(paths.model) ? "" : " invalid")} value={paths.model} placeholder={auto.model} spellCheck={false} data-field="rb-model"
                        onChange={e => path("model")(e.target.value.toLowerCase().replace(/\\/g, "/"))} style={{ width: 320 }} />
                    <Toggle on={obj} label="OBJ" onChange={setObj} data="obj" />
                </Row>
                <Row label="">
                    <span className="dim small" data-rb-models style={{ maxWidth: 520 }}>{(trap ? TRAPDOOR_MODELS : DOOR_MODELS).map(m => "_" + m).join(", ")}</span>
                </Row>
                {textureRow}
            </>}
            <Row label="Size"><Choice value={size} options={[16, 32, 64].map(n => [String(n), n] as [string, number])} onChange={setSize} data="size" /></Row>
            <Row label="Sound">
                <Choice value={sound} options={DOOR_SOUNDS} onChange={setSound} data="sound" />
                <Toggle on={hand} label="Open by Hand" onChange={setHand} data="hand" />
            </Row>
            <Row label="Like"><Choice value={prop} options={trap ? trapdoorLikeOptions : doorLikeOptions} onChange={like} data="props" /></Row>
            <Row label="Tool"><Choice value={tag} options={TAGS} onChange={setTag} data="tag" /></Row>
            <Output p={p} id={c.id} plan={plan} group={groupOf(c)} paint={mode === "texture"} />
        </div>
    );
}

export const KINDS: { key: string, label: string, icon: string, Form: ComponentType<NewItemProps> }[] = [
    { key: "simple", label: "Block", icon: cubeSvg, Form: SimpleForm },
    { key: "continuous", label: "Continuous", icon: continuousSvg, Form: ContinuousForm },
    { key: "flat", label: "Flat", icon: flatSvg, Form: FlatForm },
    { key: "model", label: "Model", icon: modelSvg, Form: ModelForm },
    { key: "connected", label: "Connected", icon: linkSvg, Form: ConnectedForm },
    { key: "stackable", label: "Stackable", icon: stackSvg, Form: StackableForm },
    { key: "door", label: "Door", icon: doorSvg, Form: p => <DoorForm p={p} trap={false} /> },
    { key: "trapdoor", label: "Trapdoor", icon: trapdoorSvg, Form: p => <DoorForm p={p} trap /> },
    { key: "fence", label: "Fence", icon: fenceSvg, Form: p => <FenceForm p={p} thin={false} /> },
    { key: "thinfence", label: "Thin Fence", icon: thinSvg, Form: p => <FenceForm p={p} thin /> }
];

let lastKind = "simple";

export function RuinForm(p: NewItemProps) {
    const [kind, setKind] = useState(lastKind);
    const current = KINDS.find(k => k.key === kind) ?? KINDS[0];
    const choose = (k: string) => { lastKind = k; setKind(k); };
    return (
        <div data-rb-new style={{ display: "flex", minHeight: "100%", alignItems: "stretch" }}>
            <div data-rb-kinds style={{ width: 150, flexShrink: 0, overflowX: "hidden", backgroundColor: "var(--subSubBackground)", borderRight: "1px solid var(--primaryBorder)" }}>
                {KINDS.map(k => (
                    <div key={k.key} className={"subSideItem" + (k.key === current.key ? " chosen" : "")} title={k.label} data-rb-kind={k.key} onClick={() => choose(k.key)}
                        style={{ cursor: "default" }}>
                        <Svg svg={k.icon} size={13} />
                        <span>{k.label}</span>
                    </div>
                ))}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
                <current.Form key={current.key} {...p} />
            </div>
        </div>
    );
}
