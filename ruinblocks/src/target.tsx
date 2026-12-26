import { useEffect, useId, useState, type CSSProperties } from "react";
import folderSvg from "./icons/folder-open.svg";
import copySvg from "./icons/copy.svg";
import { copyText, Svg } from "./ui";
import { errText, notifyError, runtime } from "./runtime";
import { addImports, BEGIN, CONFIG, cleanRel, codeId, END, findRegion, GROUP_KEY, missingImports, parseConfig, registeredIn, relativeTo, upsert, withFile } from "./modwrite";
import { groupCode, type GroupDef } from "./spec";
import { groupsIn, mergeGroups } from "./groups";

export type Target =
    | { state: "nomod" }
    | { state: "noconfig" }
    | { state: "error", message: string, file?: string }
    | { state: "nomarkers", file: string }
    | { state: "ready", file: string };

export const baseName = (p: string) => p.slice(p.lastIndexOf("/") + 1);

function files() {
    if (!runtime.api) throw new Error("Ruin Blocks is not loaded.");
    return runtime.api.files;
}

const subs = new Set<() => void>();
const touch = () => subs.forEach(f => f());

export async function readConfig(folder: string) {
    return parseConfig(await files().readText(folder, CONFIG));
}

export async function readTarget(folder?: string): Promise<Target> {
    if (!folder) return { state: "nomod" };
    try {
        const c = await readConfig(folder);
        if (c.error) return { state: "error", message: c.error };
        if (!c.file) return { state: "noconfig" };
        const text = await files().readText(folder, c.file);
        if (text === null) return { state: "error", file: c.file, message: "Not found" };
        return typeof findRegion(text) === "string" ? { state: "nomarkers", file: c.file } : { state: "ready", file: c.file };
    } catch (e) {
        return { state: "error", message: errText(e) };
    }
}

export async function pickTarget(folder: string) {
    const abs = await files().pickFile({ filters: [{ name: "Java", extensions: ["java"] }] });
    if (!abs) return false;
    const rel = relativeTo(folder, abs);
    if (!rel) throw new Error("Choose a file inside the mod folder.");
    const c = await readConfig(folder);
    if (c.error && !c.raw) throw new Error(c.error);
    await files().writeFiles(folder, [{ path: CONFIG, data: withFile(c.raw, rel) }]);
    touch();
    return true;
}

export class TakenError extends Error {}

const dirOf = (file: string) => file.includes("/") ? file.slice(0, file.lastIndexOf("/")) : "";

export async function javaTexts(folder: string, dir: string) {
    const names = ((await files().list(folder, dir)) ?? []).filter(e => !e.dir && e.name.endsWith(".java")).map(e => e.name);
    return Promise.all(names.map(async name => {
        const path = dir ? dir + "/" + name : name;
        return { name, path, text: (await files().readText(folder, path)) ?? "" };
    }));
}

export async function writeBlock(folder: string, ids: string[], code: string, group?: GroupDef | null, file?: string) {
    let target = file ? cleanRel(file) : null;
    if (!target) {
        const c = await readConfig(folder);
        if (c.error) throw new Error(c.error);
        if (!c.file) throw new Error(`${CONFIG}: set ruinblocks.file`);
        target = c.file;
    }
    const text = await files().readText(folder, target);
    if (text === null) throw new Error(`${target}: not found`);
    const own = codeId(code);
    if (own) for (const other of await javaTexts(folder, dirOf(target))) {
        if (other.path !== target && registeredIn(other.text, own)) throw new TakenError(`${other.name}: "${own}" is already registered there`);
    }
    let base = text, added: string | null = null;
    if (group?.id && !((await readModGroups(folder)) ?? []).includes(group.id)) {
        const g = upsert(text, [GROUP_KEY + group.id], groupCode(group));
        if (!("error" in g)) { base = g.text; added = group.id; }
    }
    const r = upsert(base, ids.filter(Boolean), code);
    if ("error" in r && r.error === "dup") throw new TakenError(`${baseName(target)}: "${r.id}" is already registered outside the markers`);
    if ("error" in r) throw new Error(r.error === "parse"
            ? `${baseName(target)}: can't read ${r.id ? `"${r.id}" ` : ""}between the markers`
            : `${baseName(target)}: add the two marker lines`);
    const imported = missingImports(text, code);
    const out = addImports(r.text, imported);
    if (out !== text) await files().writeFiles(folder, [{ path: target, data: out }]);
    touch();
    return { file: target, imported, missing: missingImports(out, code), group: added };
}

export function importNotice(r: { file: string, missing: string[], imported?: string[], group?: string | null }) {
    if (r.group) runtime.api?.notify(`${baseName(r.file)}: + creativeGroup "${r.group}"`, "info");
    if (r.imported?.length) runtime.api?.notify(`${baseName(r.file)}: + import ${r.imported.join(", ")}`, "info");
    if (r.missing.length) runtime.api?.notify(`${baseName(r.file)}: import ${r.missing.join(", ")}`, "error");
}

export async function readModGroups(folder?: string): Promise<string[] | null> {
    if (!folder) return null;
    try {
        const c = await readConfig(folder);
        if (c.error || !c.file) return null;
        return groupsIn(await javaTexts(folder, dirOf(c.file)));
    } catch {
        return null;
    }
}

function useTick() {
    const [tick, setTick] = useState(0);
    useEffect(() => {
        const bump = () => setTick(n => n + 1);
        subs.add(bump);
        window.addEventListener("focus", bump);
        return () => {
            subs.delete(bump);
            window.removeEventListener("focus", bump);
        };
    }, []);
    return tick;
}

export function useTarget(folder?: string) {
    const [target, setTarget] = useState<Target | null>(null);
    const tick = useTick();
    useEffect(() => {
        let live = true;
        readTarget(folder).then(t => { if (live) setTarget(t); });
        return () => { live = false; };
    }, [folder, tick]);
    return target;
}

export function useModGroups(folder?: string) {
    const [groups, setGroups] = useState<string[] | null>(null);
    const tick = useTick();
    useEffect(() => {
        let live = true;
        readModGroups(folder).then(g => { if (live) setGroups(g); });
        return () => { live = false; };
    }, [folder, tick]);
    return groups;
}

export function GroupInput({ value, onChange, groups, style, field }: { value: string, onChange: (v: string) => void, groups: (string | undefined)[], style?: CSSProperties, field: string }) {
    const id = useId();
    const list = mergeGroups(groups);
    return (
        <>
            <input className="textInput" value={value} placeholder="group" spellCheck={false} list={id} data-field={field} style={style}
                onChange={e => onChange(e.target.value)} />
            <datalist id={id} data-rb-groups>{list.map(g => <option key={g} value={g} />)}</datalist>
        </>
    );
}

const ellipsis = { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

export function TargetRow({ folder, target }: { folder?: string, target: Target | null }) {
    const [copied, setCopied] = useState(false);
    if (!target) return null;
    if (!folder || target.state === "nomod") return <span className="dim small" data-rb-target="nomod">No mod folder</span>;
    const file = "file" in target ? target.file : undefined;
    const markers = BEGIN + "\n" + END + "\n";
    return (
        <div data-rb-target={target.state} style={{ display: "flex", flexDirection: "column", gap: 4, flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                <div className="squareButton" title="Choose File" data-action="rb-target" style={{ width: 24, height: 24, flexShrink: 0 }}
                    onClick={() => pickTarget(folder).catch(notifyError)}>
                    <Svg svg={folderSvg} />
                </div>
                {file ? <span title={file} data-rb-target-file style={ellipsis}>{baseName(file)}</span> : <span className="dim">Not set</span>}
                {target.state === "nomarkers" && <span className="dangerText small" style={{ flexShrink: 0 }}>No markers</span>}
                {target.state === "error" && <span className="dangerText small" title={target.message} style={ellipsis}>{target.message}</span>}
            </div>
            {target.state === "nomarkers" && (
                <div style={{ position: "relative" }}>
                    <pre data-rb-markers style={{
                        margin: 0, padding: "6px 34px 6px 8px", fontSize: 11, fontFamily: "Consolas, monospace", userSelect: "text", whiteSpace: "pre", overflowX: "auto",
                        border: "1px solid var(--subBorder)", backgroundColor: "var(--subSubBackground)"
                    }}>{markers}</pre>
                    <div className="squareButton" title="Copy" data-action="rb-copy-markers" style={{ position: "absolute", top: 3, right: 3, width: 24, height: 24, backgroundColor: "var(--subSubBackground)" }}
                        onClick={() => copyText(markers, () => { setCopied(true); setTimeout(() => setCopied(false), 1200); }, notifyError)}>
                        <Svg svg={copySvg} color={copied ? "var(--accent)" : undefined} />
                    </div>
                </div>
            )}
        </div>
    );
}
