import { useMemo, useRef, useState } from "react";
import type { DocumentProps } from "vmrm-sdk";
import type { Texture } from "./layers";
import { blankTexture } from "./models";
import { Icon, IconButton, type IconName } from "./icons";
import { small } from "./section";
import { docQuery, KeyActions } from "./actions";
import { Popover } from "./panels";
import { api } from "./runtime";
import type { Sprite } from "./ParticlePreview";
import { Bar, Deleter, rememberParticle, setParticle, SpriteThumb, textureSprite } from "./ParticleDoc";
import { codeOptions, hookFiles, ParticlePackage, specFiles } from "./SpecDoc";
import { FxPreview, type FxMove, type FxStats, type FxView } from "./FxPreview";
import { TEMPLATES, templateSprite, type FxTemplate } from "./fxTemplates";
import { edit, exportFile, fileText, identifier, MATERIALS, MATERIAL_NAMES, NAME, parseFxFile, renameEffectRefs, soundNames, type FxEntry, type FxFile } from "./fxModel";
import { fxClashes } from "./fxExport";
import { FxContext, Group, Input, Pick, Row, type FxCtx, type PE } from "./fxFields";
import { EmitterGroups } from "./fxEmitter";
import { ParticleGroups } from "./fxParticle";
import { ColorGroup } from "./fxColor";
import { EventsGroup } from "./fxEvents";
import { CurvesGroup } from "./fxCurves";
import { uid } from "./particles";
import { atLeast } from "./versions";
import type { PackData } from "./pack";
import { L } from "./i18n";

type P = DocumentProps<PackData>;

let lastView: FxView = { play: true, restart: 0, move: "none", box: true, repeat: true };
const shutState = new Map<string, Record<string, boolean>>();
const MOVES: FxMove[] = ["none", "circle", "line"];
const MOVE_ICON: Record<FxMove, IconName> = { none: "crosshairs", circle: "orbit", line: "route" };
const MOVE_NAME: Record<FxMove, string> = { none: "Static", circle: "Move: Circle", line: "Move: Line" };
const RUNTIME = /\/Fx(Molang|Def|Effect|RenderTypes|Runtime|Sprites)\.java$/;

export function FxDoc({ props, entry }: { props: P, entry: FxEntry }) {
    const { project, data, setData, open, close, docId } = props;
    const ref = useRef(entry);
    ref.current = entry;
    const [view, setViewState] = useState<FxView>(lastView);
    const setView = (patch: Partial<FxView>) => setViewState(v => (lastView = { ...v, ...patch }));
    const [stats, setStats] = useState<FxStats>({ particles: 0, emitters: 0, log: [] });
    const [shut, setShut] = useState<Record<string, boolean>>(() => shutState.get(entry.id) ?? { curves: true, events: true, sounds: false });
    const [tab, setTab] = useState(0);
    const [copied, setCopied] = useState(false);
    const [jsonText, setJsonText] = useState<string | null>(null);
    const [jsonErr, setJsonErr] = useState<string | null>(null);
    const [tplAt, setTplAt] = useState<DOMRect | null>(null);
    const [texAt, setTexAt] = useState<DOMRect | null>(null);
    const [texQ, setTexQ] = useState("");
    const nameAt = useRef<string | null>(null);

    const mod = data.kind === "forge-mod";
    const ns = data.namespace;
    const fxs = useMemo(() => (data.particles ?? []).filter((p): p is FxEntry => p.kind === "fx"), [data.particles]);
    const clash = useMemo(() => fxClashes(data.particles ?? []), [data.particles]);
    const nameOk = NAME.test(entry.name) && !clash.has(entry.name);
    const tex = entry.texture ? data.textures.find(t => t.id === entry.texture) ?? null : null;
    const texIds = fxs.map(e => e.texture ?? "").join(",");
    const sprites = useMemo(() => {
        const m = new Map<string, Sprite>();
        for (const e of fxs) {
            if (!e.texture || m.has(e.texture)) continue;
            const t = data.textures.find(x => x.id === e.texture);
            if (t) m.set(t.id, textureSprite(t));
        }
        return m;
    }, [data.textures, texIds]);

    const json = fileText(exportFile(entry, ns, tex ? "textures/" + tex.path : null));
    const target = mod ? codeOptions(data).target : null;
    const outsideAtlas = !!tex && !!target && !target.legacyFolders && !atLeast(target.mc, "1.19.3") && !tex.path.startsWith("particle/");
    const modFiles = useMemo(() => {
        if (!mod || !nameOk) return [];
        const o = codeOptions(data);
        const own = (f: { path: string }) => {
            const base = f.path.split("/").pop()!;
            if (RUNTIME.test(f.path) || /(Particle|Emitter)\.(java|kt)$/.test(base)) return false;
            if (/\/(particle_effects|particles)\/[^/]+\.json$/.test(f.path)) return base === entry.name + ".json";
            return true;
        };
        return [...hookFiles(o), ...specFiles(data).filter(own)];
    }, [mod, nameOk, entry, data.particles, data.textures, data.code, data.particlePkg, data.namespace]);
    const files = [{ path: entry.name + ".json", text: json }, ...modFiles];
    const cur = Math.min(tab, files.length - 1);

    function patch(p: Partial<FxEntry>, key = "") {
        rememberParticle(project.id, ref.current, key);
        setParticle(setData, { ...ref.current, ...p });
    }

    const ctx: FxCtx = {
        json: entry.json,
        update: (fn: (pe: PE) => void, key = "") => {
            rememberParticle(project.id, ref.current, key);
            const next = edit(ref.current, j => fn(j.particle_effect));
            ref.current = next;
            setParticle(setData, next);
        },
        shut,
        toggle: id => setShut(s => {
            const n = { ...s, [id]: !s[id] };
            shutState.set(entry.id, n);
            return n;
        }),
        tex: tex ? { w: tex.w, h: tex.h } : null,
        effects: fxs.map(e => identifier(ns, e.name))
    };

    function newTexture(kind: FxTemplate["sprite"] = "dot") {
        const t = spriteTexture(data, entry.name, kind);
        rememberParticle(project.id, entry);
        setData(d => ({ ...d, textures: [...d.textures, t], particles: (d.particles ?? []).map(p => p.id === entry.id ? { ...entry, texture: t.id } : p) }));
    }

    function applyTemplate(t: FxTemplate) {
        const made = t.make(n => identifier(ns, n), entry.name);
        rememberParticle(project.id, entry);
        const added: Texture[] = [];
        let texture = tex ? tex.id : null;
        if (!texture) {
            const nt = spriteTexture(data, entry.name, t.sprite);
            added.push(nt);
            texture = nt.id;
        }
        const extras: FxEntry[] = (made.extra ?? []).filter(x => !fxs.some(e => e.name === entry.name + x.suffix))
            .map(x => ({ kind: "fx", id: uid(), name: entry.name + x.suffix, texture, json: x.file }));
        const next: FxEntry = { ...entry, json: made.main, texture, javaSounds: { ...made.javaSounds, ...entry.javaSounds } };
        setData(d => ({ ...d, textures: [...d.textures, ...added], particles: [...(d.particles ?? []).map(p => p.id === entry.id ? next : p), ...extras] }));
        setTplAt(null);
        setView({ restart: view.restart + 1 });
    }

    async function importJson() {
        const f = await api().files.openText({ filters: [{ name: "Particle", extensions: ["json"] }] });
        if (!f) return;
        let parsed: FxFile;
        try {
            parsed = parseFxFile(f.text);
        } catch (e) {
            api().notify((e as Error).message, "error");
            return;
        }
        const tp = parsed.particle_effect.description.basic_render_parameters.texture.replace(/^textures\//, "").replace(/\.(png|tga)$/, "");
        const found = data.textures.find(t => t.path === tp);
        patch({ json: parsed, texture: found?.id ?? entry.texture });
        if (!found && tp) api().notify(tp + ".png ?", "error");
    }

    async function exportJson() {
        await api().files.saveFile({ defaultName: entry.name + ".json", filters: [{ name: "Particle", extensions: ["json"] }], data: json });
    }

    function copy() {
        const f = files[cur];
        if (!f) return;
        navigator.clipboard.writeText(f.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1200); });
    }

    function editJson(text: string) {
        setJsonText(text);
        try {
            const parsed = parseFxFile(text);
            setJsonErr(null);
            patch({ json: parsed }, "json");
        } catch (e) {
            setJsonErr((e as Error).message);
        }
    }

    function deleteEntry() {
        close(docId);
        setData(d => ({ ...d, particles: (d.particles ?? []).filter(p => p.id !== entry.id) }));
    }

    const sounds = soundNames(entry.json);
    const texList = data.textures.filter(t => t.path.toLowerCase().includes(texQ.toLowerCase()))
        .sort((a, b) => Number(b.path.startsWith("particle/")) - Number(a.path.startsWith("particle/")) || a.path.localeCompare(b.path));
    const moveNext = MOVES[(MOVES.indexOf(view.move) + 1) % MOVES.length];
    const material = entry.json.particle_effect.description.basic_render_parameters.material;

    return (
        <FxContext.Provider value={ctx}>
            <div style={{ height: "100%", display: "flex", flexDirection: "column" }} data-particle-doc="fx">
                <KeyActions map={{
                    "particle.restart": () => setView({ restart: view.restart + 1 }),
                    "fx.play": () => setView({ play: !view.play }),
                    "fx.move": () => setView({ move: moveNext }),
                    "fx.box": () => setView({ box: !view.box }),
                    "fx.repeat": () => setView({ repeat: !view.repeat }),
                    "fx.template": () => setTplAt(tplAt ? null : docQuery('[data-action="fx-template"]')?.getBoundingClientRect() ?? null),
                    "fx.import": importJson,
                    "fx.export": exportJson,
                    "spec.tabPrev": { run: () => setTab((cur - 1 + files.length) % files.length), enabled: () => files.length > 1 },
                    "spec.tabNext": { run: () => setTab((cur + 1) % files.length), enabled: () => files.length > 1 },
                    "spec.copyCode": copy
                }} />
                <Bar>
                    <Icon name="wand" size={12} color="var(--darkText)" />
                    <span className="dim small" style={{ padding: "0 2px 0 6px" }}>{ns}:</span>
                    <input className={"textInput" + (nameOk ? "" : " invalid")} value={entry.name} spellCheck={false} data-field="fx-name" title={L("Name")} style={{ width: 150, height: 24 }}
                        onFocus={() => { nameAt.current = entry.name; }}
                        onBlur={() => {
                            const from = nameAt.current;
                            nameAt.current = null;
                            const to = ref.current.name;
                            if (from === null || from === to || !NAME.test(to) || fxs.some(e => e.id !== entry.id && (e.name === to || e.name === from))) return;
                            setData(d => ({ ...d, particles: renameEffectRefs(d.particles ?? [], identifier(ns, from), identifier(ns, to)) }));
                        }}
                        onChange={e => patch({ name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_") }, "name")} />
                    <span style={{ display: "flex", marginLeft: 6 }} onClick={e => setTplAt(tplAt ? null : e.currentTarget.getBoundingClientRect())}>
                        <IconButton name="wand" title={L("Templates")} data="fx-template" />
                    </span>
                    <IconButton name="fileImport" title={L("Import JSON")} data="fx-import" onClick={importJson} />
                    <IconButton name="fileExport" title={L("Export JSON")} data="fx-export" onClick={exportJson} />
                    <div style={{ flex: 1 }} />
                    <IconButton name={view.play ? "pause" : "play"} title={view.play ? L("Pause") : L("Play")} data="fx-play" onClick={() => setView({ play: !view.play })} />
                    <IconButton name="undo" title={L("Restart")} data="particle-restart" onClick={() => setView({ restart: view.restart + 1 })} />
                    <IconButton name="repeat" title={L("Auto Repeat")} on={view.repeat} data="fx-repeat" onClick={() => setView({ repeat: !view.repeat })} />
                    <IconButton name={MOVE_ICON[view.move]} title={L(MOVE_NAME[view.move])} on={view.move !== "none"} data="fx-move" onClick={() => setView({ move: moveNext })} />
                    <IconButton name="person" title={L("Entity Box")} on={view.box} data="fx-box" onClick={() => setView({ box: !view.box })} />
                    <Deleter onDelete={deleteEntry} />
                </Bar>
                {tplAt && (
                    <Popover anchor={tplAt} onClose={() => setTplAt(null)} width={200}>
                        {TEMPLATES.map(t => (
                            <div key={t.id} className="listElement" data-template={t.id} title={L(t.title)} onClick={() => applyTemplate(t)}
                                style={{ display: "flex", alignItems: "center", gap: 8, height: 28, padding: "0 10px", cursor: "pointer" }}>
                                <Icon name={t.icon} size={12} color="var(--stressText)" />
                                <span style={{ fontSize: 12, fontWeight: 100 }}>{L(t.title)}</span>
                            </div>
                        ))}
                    </Popover>
                )}
                {mod && <div style={{ padding: "4px 8px", borderBottom: "1px solid var(--subBorder)" }}><ParticlePackage data={data} setData={setData} /></div>}
                <div style={{ flex: 1, minHeight: 0, display: "flex" }}>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
                        <div style={{ flex: 1, minHeight: 0, position: "relative", overflow: "hidden" }}>
                            <FxPreview source={{ entries: fxs, rootId: entry.id, ns, sprites, vars: entry.previewVars ?? "", strict: !mod }} view={view} onStats={setStats} />
                            <div data-fx-stats style={{ position: "absolute", left: 8, top: 6, fontSize: 11, color: "var(--subText)", pointerEvents: "none", display: "flex", gap: 10 }}>
                                <span title={L("Particles")} style={{ display: "flex", alignItems: "center", gap: 4 }}><Icon name="burst" size={10} color="var(--darkText)" />{stats.particles}</span>
                                <span title={L("Emitters")} style={{ display: "flex", alignItems: "center", gap: 4 }}><Icon name="wand" size={10} color="var(--darkText)" />{stats.emitters}</span>
                            </div>
                            {stats.log.length > 0 && (
                                <div data-fx-log style={{ position: "absolute", left: 8, bottom: 6, fontSize: 11, fontFamily: "Consolas, monospace", color: "var(--subText)", pointerEvents: "none" }}>
                                    {stats.log.map((l, i) => <div key={i}>{l}</div>)}
                                </div>
                            )}
                        </div>
                        <div style={{ height: 220, flexShrink: 0, borderTop: "1px solid var(--subBorder)", display: "flex", flexDirection: "column" }} data-spec-code>
                            <div style={{ display: "flex", alignItems: "center", height: 26, flexShrink: 0, borderBottom: "1px solid var(--subBorder)", backgroundColor: "var(--glass-subsub)", overflowX: "auto" }}>
                                <div style={{ padding: "0 6px", display: "flex" }}><Icon name="code" size={11} color="var(--darkText)" /></div>
                                {files.map((f, i) => {
                                    const on = i === cur;
                                    return (
                                        <div key={f.path} data-code-tab={f.path.split("/").pop()} title={f.path} onClick={() => setTab(i)} style={{
                                            height: 26, display: "flex", alignItems: "center", gap: 4, padding: "0 8px", cursor: "pointer", fontSize: 11, whiteSpace: "nowrap",
                                            color: on ? "var(--stressText)" : "var(--subText)", backgroundColor: on ? "var(--glass-chosen)" : "transparent"
                                        }}>{i === 0 && <Icon name="pen" size={9} color={on ? "var(--stressText)" : "var(--darkText)"} />}{i > 0 && f.path.endsWith(".json") ? f.path.split("/").slice(-2).join("/") : f.path.split("/").pop()}</div>
                                    );
                                })}
                                <div style={{ flex: 1 }} />
                                {small(copied ? "check" : "copy", L("Copy"), copy, { data: "code-copy" })}
                            </div>
                            {cur === 0 ? (
                                <textarea data-code data-fx-json className={jsonErr ? "invalid" : ""} spellCheck={false} title={jsonErr ?? entry.name + ".json"}
                                    value={jsonText ?? json}
                                    onFocus={() => { setJsonText(json); setJsonErr(null); }}
                                    onBlur={() => { setJsonText(null); setJsonErr(null); }}
                                    onChange={e => editJson(e.target.value)}
                                    style={{
                                        flex: 1, margin: 0, padding: "4px 8px", resize: "none", border: "none", outline: jsonErr ? "1px solid var(--danger)" : "none",
                                        backgroundColor: "transparent", color: "inherit", fontSize: 11, fontFamily: "Consolas, monospace", whiteSpace: "pre", overflow: "auto"
                                    }} />
                            ) : (
                                <pre data-code style={{ flex: 1, margin: 0, padding: "4px 8px", overflow: "auto", fontSize: 11, fontFamily: "Consolas, monospace", userSelect: "text", whiteSpace: "pre" }}>{files[cur].text}</pre>
                            )}
                        </div>
                    </div>
                    <div style={{ width: 330, flexShrink: 0, borderLeft: "1px solid var(--subBorder)", overflow: "auto" }} data-fx-props>
                        <Group id="effect" title={L("Effect")} icon="wand">
                            <Row label={L("Material")}>
                                <Pick value={material} options={MATERIALS} names={MATERIAL_NAMES} title={L("Material")} data="material"
                                    onChange={v => ctx.update(pe => { pe.description.basic_render_parameters.material = v; }, "material")} />
                            </Row>
                            <Row label={L("Texture")}>
                                <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 6 }} data-fx-texture={tex?.path ?? ""}>
                                    {tex ? <SpriteThumb t={tex} /> : <Icon name="image" size={14} color="var(--darkText)" />}
                                    <span title={tex?.path ?? ""} style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 100, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: tex ? undefined : "var(--darkText)" }}>
                                        {tex ? tex.path : entry.texture ? "?" : "-"}
                                    </span>
                                </div>
                                <span style={{ display: "flex" }} onClick={e => data.textures.length && setTexAt(texAt ? null : e.currentTarget.getBoundingClientRect())}>
                                    {small("image", L("Choose Texture"), () => { }, { data: "fx-texture-pick", disabled: !data.textures.length })}
                                </span>
                                {small("plus", L("New Texture"), () => newTexture(), { data: "fx-texture-new" })}
                                {outsideAtlas && <span title={L("Not in the particle atlas before 1.19.3. Move it to particle/.")} style={{ display: "flex" }} data-fx-texture-warning><Icon name="warning" size={12} color="var(--danger)" /></span>}
                                {tex && small("pen", L("Open"), () => open(tex.id), { data: "fx-texture-open" })}
                                {entry.texture && small("xmark", L("Remove"), () => patch({ texture: null }), { data: "fx-texture-remove" })}
                            </Row>
                            <Row label={L("Variables")} title={L("Preview Variables")}>
                                <Input value={entry.previewVars ?? ""} kind="script" title={L("Preview Variables")} placeholder="v.size = 1;" data="preview-vars"
                                    onChange={v => patch({ previewVars: v === undefined ? undefined : String(v) }, "previewVars")} />
                            </Row>
                        </Group>
                        {texAt && (
                            <Popover anchor={texAt} onClose={() => { setTexAt(null); setTexQ(""); }} width={260}>
                                <input className="textInput" autoFocus value={texQ} spellCheck={false} title={L("Search")} data-field="fx-texture-search" onChange={e => setTexQ(e.target.value)}
                                    style={{ width: "100%", height: 24, boxSizing: "border-box" }} />
                                {texList.map(t => (
                                    <div key={t.id} data-texture-choice={t.path} title={t.path} className="listElement"
                                        onClick={() => { patch({ texture: t.id }); setTexAt(null); setTexQ(""); }}
                                        style={{ display: "flex", alignItems: "center", gap: 6, height: 28, padding: "0 8px", cursor: "pointer" }}>
                                        <SpriteThumb t={t} />
                                        <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 100, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.path}</span>
                                    </div>
                                ))}
                            </Popover>
                        )}
                        <CurvesGroup />
                        <EmitterGroups />
                        <ParticleGroups />
                        <ColorGroup />
                        <EventsGroup />
                        {mod && (
                            <Group id="sounds" title={L("Java Sounds")} icon="volume">
                                {sounds.map(s => (
                                    <Row key={s} label={s} title={s}>
                                        <Input value={entry.javaSounds?.[s] ?? ""} kind="text" title={s + " → Java"} placeholder={s.includes(":") ? s : "minecraft:" + s} data={"java-sound-" + s}
                                            onChange={v => patch({ javaSounds: { ...entry.javaSounds, [s]: v === undefined ? "" : String(v).trim() } }, "sound" + s)} />
                                    </Row>
                                ))}
                                {!sounds.length && <div className="dim" style={{ padding: "2px 8px", fontSize: 11 }}>-</div>}
                            </Group>
                        )}
                    </div>
                </div>
            </div>
        </FxContext.Provider>
    );
}

function spriteTexture(data: PackData, name: string, kind: FxTemplate["sprite"]): Texture {
    let path = "particle/" + name, n = 1;
    while (data.textures.some(t => t.path === path)) path = `particle/${name}_${++n}`;
    const s = templateSprite(kind);
    const t = blankTexture(path, s.w, s.h);
    t.layers[0].px = s.px.slice();
    return t;
}

export function newFxEntry(data: PackData, templateId: string): { entries: FxEntry[], textures: Texture[] } {
    const tpl = TEMPLATES.find(t => t.id === templateId) ?? TEMPLATES[0];
    const taken = new Set((data.particles ?? []).flatMap(p => [p.name, p.name + "_emitter"]));
    const base = tpl.id;
    let name = base, n = 1;
    const free = (x: string) => !taken.has(x) && !(tpl.make(() => "", x).extra ?? []).some(e => taken.has(x + e.suffix));
    while (!free(name)) name = `${base}_${++n}`;
    const texture = spriteTexture(data, name, tpl.sprite);
    const made = tpl.make(x => identifier(data.namespace, x), name);
    const main: FxEntry = { kind: "fx", id: uid(), name, texture: texture.id, json: made.main, ...(made.javaSounds ? { javaSounds: made.javaSounds } : {}) };
    const extra: FxEntry[] = (made.extra ?? []).map(x => ({ kind: "fx", id: uid(), name: name + x.suffix, texture: texture.id, json: x.file }));
    return { entries: [main, ...extra], textures: [texture] };
}
