import { IconSettings } from "./IconSettings";
import { AiSettings } from "./AiSettings";
import { KeySettings } from "./KeySettings";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke } from "@tauri-apps/api/core";
import { errorText, showNotice } from "../system/store";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { packBody, toBytes } from "../system/binary";
import { themes } from "../system/plugin/loader";
import { settings, updateSettings, type CustomTheme } from "../system/settings";
import { useStore } from "../system/store";
import { allThemes, CUSTOM, fullTheme, THEME_KEYS, themePreview } from "../system/theme";
import { beginEdit, isDirty, previewEdit, themeEdit, type ThemeEdit } from "./themeEdit";
import { Icons } from "../ui/icons";
import { FillEditor, OtherEditor, lookPreview } from "./ThemeFill";
import { LookLayers, lookVars } from "../workspace/Docks";
import { PluginIcon } from "../ui/common";
import { ALL_PANELS, floatLook, fromBase64, imageBytes, isEmptyStyle, putImage, resolveLook, sanitizeStyle, styleFiles, toBase64, type Layer, type ThemeStyle } from "../system/themeStyle";
import { availableLangs, langName, useTr } from "../system/i18n";

const LABELS: Record<string, string> = {
    primaryBackground: "Background", subBackground: "Panel", subSubBackground: "Bar", decorationBackground: "Frame",
    chosenWindowButtonBackground: "Selection", accent: "Accent", danger: "Danger", primaryBorder: "Border", subBorder: "Line",
    primaryText: "Text", subText: "Sub Text", darkText: "Dim Text", stressText: "Bright Text", windowButtonIcon: "Window Icon"
};

function hex6(c: string) {
    const probe = document.createElement("div");
    probe.style.color = c;
    document.body.appendChild(probe);
    const m = getComputedStyle(probe).color.match(/[\d.]+/g);
    probe.remove();
    if (!m || m.length < 3) return "#000000";
    return "#" + m.slice(0, 3).map(n => Math.round(+n).toString(16).padStart(2, "0")).join("");
}

function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

const THEME_FILTER = [{ name: "VMRM Theme", extensions: ["json"] }];

export function keepThemeImages(extra: string[] = []) {
    const ids = new Set(extra);
    for (const t of settings.get().customThemes) for (const f of styleFiles(t.style)) ids.add(f);
    for (const f of styleFiles(themeEdit.get()?.style)) ids.add(f);
    invoke("theme_images_keep", { ids: [...ids] }).catch(() => { });
}

async function exportTheme(name: string, properties: Record<string, string>, style?: ThemeStyle) {
    try {
        const file = (name.replace(/[\\/:*?"<>|]+/g, "_").trim() || "theme") + ".vmrmtheme.json";
        const path = await invoke<string | null>("pick_save_path", { defaultName: file, filters: THEME_FILTER });
        if (!path) return;
        const keep = isEmptyStyle(style) ? undefined : style;
        const images: Record<string, string> = {};
        for (const id of styleFiles(keep)) images[id] = toBase64(await imageBytes(id));
        const text = JSON.stringify(keep ? { vmrmTheme: 2, name, properties: fullTheme(properties), style: keep, images } : { vmrmTheme: 1, name, properties: fullTheme(properties) }, null, 2) + "\n";
        await invoke("write_file", packBody({ path }, [toBytes(text)]));
        showNotice("✓ " + path);
    } catch (e) {
        showNotice(errorText(e));
    }
}

async function importTheme() {
    try {
        const f = await invoke<{ name: string, text: string } | null>("open_text_file", { filters: THEME_FILTER });
        if (!f) return;
        const raw = JSON.parse(f.text);
        const src = raw && typeof raw === "object" && raw.properties && typeof raw.properties === "object" ? raw.properties : null;
        const properties: Record<string, string> = {};
        for (const k of THEME_KEYS) if (src && typeof src[k] === "string" && src[k].length < 64 && CSS.supports("color", src[k])) properties[k] = src[k];
        if (!Object.keys(properties).length) { showNotice("This file is not a VMRM theme."); return; }
        let style = raw.vmrmTheme === 2 ? sanitizeStyle(raw.style) : undefined;
        if (style) {
            const map = new Map<string, string>();
            const images = raw.images && typeof raw.images === "object" ? raw.images as Record<string, unknown> : {};
            for (const old of styleFiles(style)) {
                const data = images[old];
                if (typeof data === "string") map.set(old, await putImage(fromBase64(data)));
            }
            style = sanitizeStyle({
                ...style,
                regions: Object.fromEntries(Object.entries(style.regions).map(([k, r]) => [k, r && { ...r, layers: r.layers.flatMap((l): Layer[] => l.type !== "image" ? [l] : map.has(l.file) ? [{ ...l, file: map.get(l.file)! }] : []) }]))
            });
        }
        const id = newId();
        const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 40) : f.name.replace(/\.(vmrmtheme\.)?json$/i, "");
        const s = settings.get();
        await updateSettings({ customThemes: [...s.customThemes, { id, name, properties: fullTheme(properties), ...(style ? { style } : {}) }], theme: CUSTOM + id });
    } catch (e) {
        showNotice(errorText(e));
    }
}

export function ThemeList({ onEdit }: { onEdit?: (t: CustomTheme) => void }) {
    const tr = useTr();
    useStore(themes);
    const s = useStore(settings);
    const list = allThemes();
    const current = list.find(t => t.key === s.theme) ?? list[0];

    function duplicate(name: string, properties: Record<string, string>, style?: ThemeStyle) {
        onEdit?.({ id: newId(), name: name + " 2", properties: fullTheme(properties), ...(style ? { style } : {}) });
    }

    async function remove(key: string) {
        const id = key.slice(CUSTOM.length);
        await updateSettings({ customThemes: s.customThemes.filter(t => t.id !== id), ...(s.theme === key ? { theme: list[0]?.key ?? s.theme } : {}) });
        keepThemeImages();
    }

    return (
        <>
            {list.map(t => {
                const p = themePreview(t.properties);
                const custom = t.key.startsWith(CUSTOM);
                return (
                    <div key={t.key} className={"listElement themeRow" + (current?.key === t.key ? " chosen" : "")} title={t.key} data-theme={t.key}
                        onClick={() => updateSettings({ theme: t.key })}>
                        <div className="swatches">
                            {[p.primaryBackground, p.subBackground, p.decorationBackground, p.accent, p.primaryText].map((c, i) => (
                                <span key={i} style={{ backgroundColor: c }} />
                            ))}
                        </div>
                        <span>{custom ? t.name : tr(t.key.split(":")[0], t.name)}</span>
                        {onEdit && <div className="rowButtons" onClick={e => e.stopPropagation()}>
                            {custom && <div className="barButton" title="Edit" data-action="theme-edit" onClick={() => { const c = s.customThemes.find(x => CUSTOM + x.id === t.key); if (c) onEdit({ ...c, properties: fullTheme(c.properties) }); }}><Icons.pen size={13} /></div>}
                            <div className="barButton" title="Duplicate" data-action="theme-copy" onClick={() => duplicate(t.name, t.properties, t.style)}><Icons.copy size={13} /></div>
                            {custom && <div className="barButton" title="Export" data-action="theme-export" onClick={() => exportTheme(t.name, t.properties, t.style)}><Icons.export size={13} /></div>}
                            {custom && <div className="barButton" title="Delete" data-action="theme-delete" onClick={() => remove(t.key)}><Icons.trash size={13} /></div>}
                        </div>}
                    </div>
                );
            })}
        </>
    );
}

export function ThemeEditMark() {
    const edit = useStore(themeEdit);
    return edit ? <span className="editMark" title="Unsaved theme" data-theme-edit-mark><Icons.pen size={9} /></span> : null;
}

function SaveAsk({ name, onSave, onDiscard, onCancel }: { name: string, onSave: () => void, onDiscard: () => void, onCancel: () => void }) {
    useEffect(() => {
        const key = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
        window.addEventListener("keydown", key);
        return () => window.removeEventListener("keydown", key);
    }, [onCancel]);
    return createPortal(
        <div className="installBack" onClick={onCancel}>
            <div className="installDialog" data-theme-save-ask onClick={e => e.stopPropagation()}>
                <div className="installHead">
                    <Icons.pen size={16} />
                    <span style={{ color: "var(--stressText)" }}>{name}</span>
                </div>
                <div className="installBody">Save the changes to this theme?</div>
                <div className="installButtons">
                    <div className="installButton danger" data-action="theme-discard" onClick={onDiscard}>Discard</div>
                    <div className="installButton" data-action="theme-ask-cancel" onClick={onCancel}>Cancel</div>
                    <div className="installButton primary" data-action="theme-ask-save" onClick={onSave}>Save</div>
                </div>
            </div>
        </div>,
        document.body
    );
}

export function ThemeEditor() {
    const edit = useStore(themeEdit);
    const [asking, setAsking] = useState(false);

    useEffect(() => {
        previewEdit();
        return () => keepThemeImages();
    }, []);

    if (!edit) return null;
    const { name, props, text, style } = edit;
    const patch = (f: (e: ThemeEdit) => Partial<ThemeEdit>) => themeEdit.set(e => e && { ...e, ...f(e) });
    const setStyle = (f: (s: ThemeStyle) => ThemeStyle) => patch(e => ({ style: f(e.style) }));

    function set(k: string, v: string) {
        patch(e => ({ text: { ...e.text, [k]: v }, ...(CSS.supports("color", v) ? { props: { ...e.props, [k]: v } } : {}) }));
    }

    function discard() {
        setAsking(false);
        themeEdit.set(null);
        keepThemeImages();
    }

    async function save() {
        const e = themeEdit.get();
        if (!e) return;
        const s = settings.get();
        const clean = sanitizeStyle(e.style);
        const entry = { id: e.id, name: e.name.trim() || "Theme", properties: e.props, ...(clean ? { style: clean } : {}) };
        const exists = s.customThemes.some(t => t.id === e.id);
        const done = updateSettings({ customThemes: exists ? s.customThemes.map(t => t.id === e.id ? entry : t) : [...s.customThemes, entry], theme: CUSTOM + e.id });
        setAsking(false);
        themeEdit.set(null);
        await done;
        keepThemeImages();
    }

    function back() {
        const e = themeEdit.get();
        if (e && isDirty(e)) setAsking(true);
        else discard();
    }

    return (
        <div className="themeEditor" data-theme-editor={edit.id}>
            <div className="themeHead">
                <div className="pageBar">
                    <div className="barButton" title="Back" data-action="theme-back" onClick={back}><Icons.back size={14} /></div>
                    <input className="textInput" value={name} data-field="theme-name" onChange={e => { const v = e.target.value; patch(() => ({ name: v })); }} />
                    <div className="barRight">
                        <div className="barButton" title="Export" data-action="theme-export" onClick={() => exportTheme(name.trim() || "Theme", props, sanitizeStyle(style))}><Icons.export size={14} /></div>
                        <div className="barButton" title="Save" data-action="theme-save" onClick={save}><Icons.check size={14} /></div>
                    </div>
                </div>
                <ThemePreview />
            </div>
            <div className="themeKeys">
                {THEME_KEYS.map(k => (
                    <label key={k} className="themeKey" title={k} data-theme-key={k}>
                        <input type="color" value={hex6(props[k] ?? "")} onChange={e => set(k, e.target.value)} />
                        <input className="textInput" value={text[k] ?? ""} spellCheck={false} onChange={e => set(k, e.target.value)}
                            style={{ borderColor: CSS.supports("color", text[k] ?? "") ? undefined : "var(--danger)" }} />
                        <span>{LABELS[k] ?? k}</span>
                    </label>
                ))}
            </div>
            <FillEditor style={style} setStyle={setStyle} />
            <OtherEditor style={style} setStyle={setStyle} />
            {asking && <SaveAsk name={name.trim() || "Theme"} onSave={save} onDiscard={discard} onCancel={() => setAsking(false)} />}
        </div>
    );
}

function ThemePreview() {
    const [choice, setChoice] = useState(0);
    const [row, setRow] = useState(1);
    const [level, setLevel] = useState(62);
    const [tab, setTab] = useState(0);
    const panels = useStore(themeEdit)?.style?.panels;
    const pick = useStore(lookPreview);
    const surface = pick?.surface ? pick : null;
    const look = resolveLook(panels, surface ? ALL_PANELS : pick?.id ?? ALL_PANELS);
    const sLook = surface ? (surface.float ? floatLook(panels, surface.id) : resolveLook(panels, surface.id)) : undefined;
    const ring = [[0, -50], [43, -25], [43, 25], [0, 50], [-43, 25], [-43, -25]];
    const ringIcons = [Icons.palette, Icons.folder, Icons.font, Icons.columns, Icons.gear, Icons.check];
    return (
        <div className="themePreview" data-theme-preview>
            <div className="tpTitle">
                <span className="tpMark">VMRM</span>
                <span className="tpName">Preview</span>
                <span className="tpWin"><i className="tpMin" /><i className="tpMax" /><Icons.close size={11} /></span>
            </div>
            <div className="tpBody">
                {surface?.id === "menu" && (
                    <div className={"tpMenu" + (sLook ? " lookSurface" : "")} style={lookVars(sLook)} data-preview-surface="menu">
                        {sLook && <LookLayers look={sLook} float fill="var(--subSubBackground)" />}
                        {["Copy", "Paste", "Delete"].map((n, i) => <div key={n} className={"tpMenuItem" + (i === 1 ? " hover" : "")}>{n}</div>)}
                    </div>
                )}
                {surface?.shape === "round" && (
                    <div className="tpRadial" data-preview-surface={surface.id}>
                        <div className={"tpRadialItem center" + (sLook ? " lookSurface" : "")} style={{ left: -26, top: -26, width: 52, height: 52, ...lookVars(sLook) }}>
                            {sLook && <LookLayers look={sLook} round fill="var(--subSubBackground)" />}
                            {surface.icon ? <PluginIcon icon={surface.icon} size={14} /> : <Icons.palette size={14} />}
                        </div>
                        {ring.map(([x, y], i) => {
                            const I = ringIcons[i];
                            return (
                                <div key={i} className={"tpRadialItem" + (sLook ? " lookSurface" : "")} style={{ left: x - 13, top: y - 13, width: 26, height: 26, ...lookVars(sLook) }}>
                                    {sLook && <LookLayers look={sLook} round fill="var(--subSubBackground)" />}
                                    <I size={11} />
                                </div>
                            );
                        })}
                    </div>
                )}
                <div className="tpSide">
                    {["Projects", "Assets", "Plugins"].map((n, i) => (
                        <div key={n} className={"listElement" + (row === i ? " chosen" : "")} onClick={() => setRow(i)}><Icons.folder size={12} /><span>{n}</span></div>
                    ))}
                    <div className="listElement dim"><Icons.lock size={12} /><span>Locked</span></div>
                </div>
                {surface?.shape === "strip" && (
                    <div className={"tpStrip" + (sLook ? " lookSurface" : "")} style={lookVars(sLook)} data-preview-surface={surface.id} title={surface.title}>
                        {sLook && <LookLayers look={sLook} fill="var(--subBackground)" />}
                        {ringIcons.map((I, i) => <div key={i} className={"tpStripButton" + (i === 0 ? " chosen" : "")}><I size={12} /></div>)}
                    </div>
                )}
                <div className="tpMain">
                    <div className={"tpHead" + (surface?.id === "bar" && sLook ? " lookSurface" : "")} style={surface?.id === "bar" ? lookVars(sLook) : undefined} data-preview-surface={surface?.id === "bar" ? "bar" : undefined}>
                        {surface?.id === "bar" && sLook && <LookLayers look={sLook} fill="var(--paint-tabs, var(--glass-sub))" />}
                        <div className="tpTabs">
                            <span className="tpTab chosen">Tab</span>
                            <span className="tpTab">Tab 2</span>
                        </div>
                        <div className="pageBar">Page
                            <div className="barRight">
                                <div className="barButton"><Icons.plus size={13} /></div>
                                <div className="barButton"><Icons.gear size={13} /></div>
                            </div>
                        </div>
                    </div>
                    <div className="formRow">
                        <input className="textInput" defaultValue="Text" style={{ width: 110 }} />
                        <div className="choice">
                            {["A", "B", "C"].map((n, i) => <div key={n} className={"choiceItem" + (choice === i ? " chosen" : "")} onClick={() => setChoice(i)}>{n}</div>)}
                        </div>
                        <div className="squareButton"><Icons.check size={13} /></div>
                    </div>
                    <div className="formRow tpText">
                        <span>Text</span>
                        <span className="tpSub">Sub</span>
                        <span className="dim">Dim</span>
                        <span className="tpStress">Bright</span>
                        <span className="tpAccent">Accent</span>
                        <span className="dangerText">Danger</span>
                    </div>
                </div>
                <div className="tpDock">
                    <div className={"tpPanel" + (look ? " tpLook" : "")} style={lookVars(look)} data-preview-look={surface ? ALL_PANELS : pick?.id ?? ALL_PANELS} title={pick?.id === ALL_PANELS || !pick || surface ? "All Panels" : pick.title}>
                        {look && <LookLayers look={look} />}
                        <div className="tpPanelHead">{pick?.icon && !surface ? <PluginIcon icon={pick.icon} size={12} /> : <Icons.palette size={12} />}<span>{pick && pick.id !== ALL_PANELS && !surface ? pick.title : "Panel"}</span></div>
                        <div className="tpPanelTabs">
                            {["A", "B", "C"].map((n, i) => <span key={n} className={tab === i ? "chosen" : ""} onClick={() => setTab(i)}>{n}</span>)}
                        </div>
                        <div className="tpSlider">
                            <input type="range" min={0} max={100} value={level} onChange={e => setLevel(+e.target.value)} />
                            <span>{level}%</span>
                        </div>
                        <div className="tpSwatches">
                            {["--accent", "--danger", "--stressText", "--chosenWindowButtonBackground", "--primaryText", "--subText", "--darkText", "--primaryBorder", "--decorationBackground", "--accent", "--danger", "--stressText", "--subText", "--darkText", "--primaryText"].flatMap(v => [v, v]).map((v, i) => <i key={i} style={{ backgroundColor: `var(${v})` }} />)}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

function ThemeSection() {
    const editing = useStore(themeEdit);
    if (editing) return <ThemeEditor key={editing.id} />;
    return (
        <>
            <div className="pageBar">Theme
                <div className="barRight">
                    <div className="barButton" title="Import" data-action="theme-import" onClick={importTheme}><Icons.import size={14} /></div>
                    <div className="barButton" title="New Theme" data-action="theme-new" onClick={() => {
                        const s = settings.get();
                        const list = allThemes();
                        const cur = list.find(t => t.key === s.theme) ?? list[0];
                        beginEdit({ id: newId(), name: (cur?.name ?? "Theme") + " 2", properties: fullTheme(cur?.properties ?? {}), ...(cur?.style ? { style: cur.style } : {}) });
                    }}><Icons.plus size={14} /></div>
                </div>
            </div>
            <ThemeList onEdit={beginEdit} />
        </>
    );
}

function LanguageSection() {
    const s = useStore(settings);
    useTr();
    const auto = (navigator.language || "en").toLowerCase();
    const rows = [{ code: "auto", name: "Auto", sub: langName(auto) }, ...availableLangs().map(c => ({ code: c, name: langName(c), sub: c }))];
    return (
        <>
            <div className="pageBar">Language</div>
            {rows.map(r => (
                <div key={r.code} className={"listElement" + (s.language === r.code ? " chosen" : "")} data-language={r.code} title={r.code === "auto" ? auto : r.code}
                    onClick={() => updateSettings({ language: r.code })}>
                    <span>{r.name}</span>
                    <span className="dim small" style={{ marginLeft: 8 }}>{r.sub}</span>
                </div>
            ))}
        </>
    );
}

export type SettingsTab = "theme" | "language" | "keys" | "ai" | "icons";

export const SETTINGS_TABS: { id: SettingsTab, title: string }[] = [
    { id: "theme", title: "Theme" },
    { id: "language", title: "Language" },
    { id: "keys", title: "Keys" },
    { id: "ai", title: "AI" },
    { id: "icons", title: "Icons" }
];

export function SettingsSection({ tab }: { tab: SettingsTab }) {
    return tab === "keys" ? <KeySettings />
        : tab === "ai" ? <AiSettings />
            : tab === "icons" ? <IconSettings />
                : tab === "language" ? <LanguageSection />
                    : <ThemeSection />;
}

export function About({ version }: { version: string }) {
    return (
        <div className="about">
            <span>VMRM v{version}</span>
            <span className="link" onClick={() => openUrl("https://fontawesome.com/license/free")}>
                <Icons.fontAwesome size={12} /> Font Awesome Free · CC BY 4.0
            </span>
            <span className="link" data-action="notices" title="Third-Party Notices" onClick={() => invoke("open_notices").catch(e => showNotice(errorText(e)))}>
                <Icons.file size={12} /> Licenses
            </span>
        </div>
    );
}

export default function Settings({ version, tab }: { version: string, tab: SettingsTab }) {
    return (
        <div className="page" data-settings-tab={tab}>
            <SettingsSection tab={tab} />
            {tab === "theme" && <About version={version} />}
        </div>
    );
}
