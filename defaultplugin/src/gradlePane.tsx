import { memo, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { GradleRun, JavaHome, WorkspaceContext } from "vmrm-sdk";
import { api } from "./runtime";
import { Icon, IconButton } from "./icons";
import { useStored } from "./brushes";
import type { Loader } from "./modProject";
import type { PackData } from "./pack";
import { rescanDisk } from "./modDisk";
import { refreshGuessIndex } from "./modelGuess";
import { L } from "./i18n";

type Line = { text: string, err: boolean };
type RunState = { chunks: Line[][], run: GradleRun | null, starting: boolean, code: number | null | undefined, cmd: string, stopping: boolean, java: string, first: string };
type Saved = { picked: string[] | null, extra: string, java?: string };

const SYSTEM = "system";
let javaList: Promise<JavaHome[]> | null = null;

function loadJavas(fresh = false) {
    if (!javaList || fresh) javaList = api().gradle.javas().catch(() => []);
    return javaList;
}

export function mcJava(minecraft: string) {
    const m = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(minecraft.trim());
    if (!m) return null;
    const major = +m[1], minor = +m[2], patch = +(m[3] ?? 0);
    if (major !== 1) return 25;
    if (minor <= 16) return 8;
    if (minor < 20 || (minor === 20 && patch <= 4)) return 17;
    return 21;
}

function autoJava(list: JavaHome[], minecraft: string) {
    const want = mcJava(minecraft);
    return want === null ? null : list.find(j => j.version === want) ?? null;
}

const MAX_LINES = 5000;
const CHUNK = 200;
const ANSI = new RegExp(String.fromCharCode(27) + "\\[[0-9;?]*[A-Za-z]", "g");

const LINE = 15;

const LogChunk = memo(function LogChunk({ lines, n }: { lines: Line[], n: number }) {
    return (
        <div style={{ contentVisibility: "auto", containIntrinsicSize: `auto 1px auto ${n * LINE}px`, width: "max-content", minWidth: "100%" }}>
            {lines.map((l, i) => <div key={i} style={l.err ? { color: "var(--danger)" } : undefined}>{l.text || " "}</div>)}
        </div>
    );
});
const states = new Map<string, RunState>();
const subs = new Set<() => void>();
const watchers = new Map<string, number>();
let version = 0;
let frame = 0;

function emit() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
        frame = 0;
        version++;
        subs.forEach(s => s());
    });
}

const chunkIds = new WeakMap<Line[], number>();
let chunkSeq = 0;

function chunkId(c: Line[]) {
    let id = chunkIds.get(c);
    if (id === undefined) chunkIds.set(c, id = ++chunkSeq);
    return id;
}

function stateOf(key: string): RunState {
    let s = states.get(key);
    if (!s) states.set(key, s = { chunks: [], run: null, starting: false, code: undefined, cmd: "", stopping: false, java: "", first: "" });
    return s;
}

function push(s: RunState, line: Line) {
    line.text = line.text.replace(ANSI, "");
    const last = s.chunks[s.chunks.length - 1];
    if (last && last.length < CHUNK) last.push(line);
    else s.chunks.push([line]);
    if (s.chunks.length > MAX_LINES / CHUNK) s.chunks.shift();
}

export function stagesOf(tasks: string[]) {
    const opts = tasks.filter(t => t.startsWith("-"));
    const named = tasks.filter(t => !t.startsWith("-"));
    const data = named.filter(t => /data/i.test(t.slice(t.lastIndexOf(":") + 1)));
    const rest = named.filter(t => !data.includes(t));
    return data.length && rest.length ? [[...data, ...opts], [...rest, ...opts]] : [tasks];
}

async function start(key: string, folder: string, stages: string[][], java: JavaHome | null, after: () => void) {
    const s = stateOf(key);
    if (s.run || s.starting) return;
    s.code = undefined;
    s.stopping = false;
    s.chunks = [];
    s.first = "";
    s.java = java ? `Java ${java.version}` : "";
    for (let i = 0; i < stages.length; i++) {
        const tasks = stages[i];
        s.starting = true;
        s.cmd = tasks.join(" ");
        emit();
        try {
            const run = await api().gradle.run(folder, tasks, e => {
                if (e.kind === "line") push(s, { text: e.text, err: e.err });
                emit();
            }, { java: java?.path ?? null });
            s.run = run;
            s.cmd = run.args.filter(a => a !== "--console=plain").join(" ");
            if (i === 0) s.first = s.cmd;
            else push(s, { text: "> gradlew " + s.cmd, err: false });
            s.starting = false;
            emit();
            const code = await run.done;
            s.run = null;
            s.code = s.stopping ? null : code;
            emit();
            after();
            if (code === 0 && !s.stopping && i < stages.length - 1) continue;
            if (!watchers.get(key)) api().notify(code === 0 ? `Gradle ✓ ${s.cmd}` : `Gradle ✗ ${s.cmd}`, code === 0 || s.stopping ? "info" : "error");
            return;
        } catch (e) {
            s.starting = false;
            s.run = null;
            s.code = -1;
            push(s, { text: e instanceof Error ? e.message : String(e), err: true });
            emit();
            return;
        }
    }
}

async function stop(key: string) {
    const s = stateOf(key);
    if (!s.run) return;
    s.stopping = true;
    emit();
    await s.run.stop().catch(() => false);
}

function useRunState(key: string) {
    useSyncExternalStore(cb => { subs.add(cb); return () => { subs.delete(cb); }; }, () => version);
    return stateOf(key);
}

function code(text: string) {
    return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*$/gm, "$1");
}

const SKIP = new Set(["configureEach", "all", "each", "matching", "named", "configure", "withType", "register", "create", "getByName", "maybeCreate"]);

export function runNames(build: string) {
    const src = code(build);
    const out: string[] = [];
    const re = /\bruns\s*\{/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
        let depth = 1, i = m.index + m[0].length, seg = "";
        for (; i < src.length && depth > 0; i++) {
            const c = src[i];
            if (c === "{") {
                if (depth === 1) {
                    const named = /(?:create|register|maybeCreate|getByName)\s*\(\s*["'](\w+)["']\s*\)\s*$/.exec(seg);
                    const plain = /(\w+)\s*$/.exec(seg);
                    const name = named?.[1] ?? (plain && !SKIP.has(plain[1]) ? plain[1] : null);
                    if (name) out.push(name);
                }
                depth++;
                seg = "";
            } else if (c === "}") {
                depth--;
                seg = "";
            } else if (depth === 1) {
                seg += c;
                if (c === "\n" || c === ";") {
                    const named = /(?:create|register)\s*\(\s*["'](\w+)["']\s*\)\s*$/.exec(seg.trim());
                    if (named) out.push(named[1]);
                    seg = "";
                }
            }
        }
    }
    return [...new Set(out)].map(n => "run" + n[0].toUpperCase() + n.slice(1));
}

const FALLBACK: Record<Loader, string[]> = {
    forge: ["runData", "runClient", "runServer"],
    neoforge: ["runData", "runClient", "runServer"],
    fabric: ["runClient", "runServer"],
    unknown: ["runClient"]
};

function rank(t: string) {
    if (/data|datagen/i.test(t)) return 0;
    if (/client/i.test(t)) return 1;
    if (/server/i.test(t)) return 2;
    return 3;
}

export async function detectTasks(folder: string, loader: Loader, active?: string) {
    const read = (p: string) => api().files.readText(folder, p).catch(() => null);
    const names = ["build.gradle", "build.gradle.kts", ...(active ? [`build.${active}.gradle.kts`, `build.${active}.gradle`, `build.${loader}.gradle.kts`, `build.${loader}.gradle`] : [])];
    const builds = await Promise.all(names.map(read));
    const build = builds.filter(Boolean).join(String.fromCharCode(10));
    const found = runNames(build);
    if (loader === "fabric" || /fabric-loom|net\.fabricmc/.test(build)) {
        found.push("runClient", "runServer");
        if (/configureDataGeneration|datagen/i.test(build)) found.push("runDatagen");
    }
    const list = [...new Set(found.length ? found : FALLBACK[loader])];
    list.sort((a, b) => rank(a) - rank(b));
    return [...list, "build"];
}

type PaneProps = WorkspaceContext<PackData> & { close: () => void, saveMod: () => void };

export function GradlePane(props: PaneProps) {
    const folder = props.data.mod?.folder ?? "";
    const loader = props.data.mod?.loader ?? "unknown";
    const key = props.project.id;
    const s = useRunState(key);
    const [tasks, setTasks] = useState<string[] | null>(null);
    const [javas, setJavas] = useState<JavaHome[]>([]);
    const active = props.data.mod?.active;
    const minecraft = props.data.mod?.minecraft || props.data.version || "";
    const latest = useRef(props.data);
    latest.current = props.data;
    const [saved, setSaved] = useStored<Saved>(props.shared, "gradle.saved", "gradle:" + key, { picked: null, extra: "" });
    const [extra, setExtra] = useState(saved.extra);
    useEffect(() => setExtra(saved.extra), [saved.extra]);
    const logRef = useRef<HTMLDivElement>(null);
    const stick = useRef(true);

    useEffect(() => {
        watchers.set(key, (watchers.get(key) ?? 0) + 1);
        return () => { watchers.set(key, (watchers.get(key) ?? 1) - 1); };
    }, [key]);

    function reload(fresh = false) {
        loadJavas(fresh).then(setJavas);
        if (!folder) return;
        detectTasks(folder, loader, active).then(setTasks, () => setTasks(FALLBACK[loader].concat("build")));
    }
    useEffect(() => reload(), [folder, loader, active]);

    const size = s.chunks.reduce((n, c) => n + c.length, 0);
    const head = s.chunks.length ? chunkId(s.chunks[0]) : 0;
    useLayoutEffect(() => {
        const el = logRef.current;
        if (el && stick.current) el.scrollTop = el.scrollHeight;
    }, [size, head, s.cmd]);

    const list = tasks ?? [];
    const picked = (saved.picked ?? list.filter(t => t === "runClient")).filter(t => list.includes(t));
    const extraTasks = extra.split(/\s+/).filter(Boolean);
    const busy = !!s.run || s.starting;
    const auto = autoJava(javas, minecraft);
    const choice = saved.java ?? "";
    const java = choice === SYSTEM ? null : choice ? javas.find(j => j.path === choice) ?? auto : auto;
    const toggle = (t: string) => setSaved({ ...saved, picked: picked.includes(t) ? picked.filter(x => x !== t) : list.filter(x => x === t || picked.includes(x)) });
    const go = (only?: string) => {
        if (busy) return;
        const run = only ? [only] : [...picked, ...extraTasks];
        if (!run.some(t => !t.startsWith("--"))) return;
        stick.current = true;
        const qualified = active ? run.map(t => t.startsWith("-") || t.startsWith(":") ? t : `:${active}:${t}`) : run;
        start(key, folder, stagesOf(qualified), java, () => {
            rescanDisk();
            refreshGuessIndex(latest.current, true);
        });
    };
    const status = s.starting ? L("Starting…") : s.run ? (s.stopping ? L("Stopping…") : L("Running")) : s.code === undefined ? "" : s.code === 0 ? L("Done") : s.code === null ? L("Stopped") : L("Failed ({code})", { code: s.code });
    const statusColor = s.code === 0 ? "var(--stressText)" : s.code === undefined || s.code === null || busy ? "var(--darkText)" : "var(--danger)";
    const canRun = !busy && (picked.length > 0 || extraTasks.some(t => !t.startsWith("--")));

    return (
        <div data-gradle-pane style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, fontSize: 12 }}>
            {props.data.unsaved ? (
                <div data-gradle-unsaved style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 8px", borderBottom: "1px solid var(--subBorder)" }}>
                    <Icon name="warning" size={11} color="var(--darkText)" />
                    <span className="dim small" style={{ flex: 1 }}>{L("Not saved to the mod folder")}</span>
                    <IconButton name="save" title={L("Save to Mod Project")} data="gradle-save" size={12} onClick={props.saveMod} />
                </div>
            ) : null}
            <div style={{ display: "flex", alignItems: "center", padding: "4px 4px 2px 8px" }}>
                <span className="dim small" style={{ flex: 1 }}>{L("Tasks")}</span>
                <IconButton name="redo" title={L("Reload Tasks")} data="gradle-reload" size={11} onClick={() => reload(true)} />
            </div>
            <div data-gradle-tasks style={{ display: "flex", flexDirection: "column", flexShrink: 0 }}>
                {tasks === null && <span className="dim small" style={{ padding: "2px 8px" }}>…</span>}
                {list.map(t => {
                    const on = picked.includes(t);
                    return (
                        <div key={t} className="gradleTask" data-gradle-task={t} title={t} onClick={() => toggle(t)}
                            style={{ display: "flex", alignItems: "center", gap: 6, height: 24, padding: "0 4px 0 8px", cursor: "pointer", backgroundColor: on ? "var(--glass-subsub)" : "transparent" }}>
                            <span style={{ width: 12, height: 12, flexShrink: 0, boxSizing: "border-box", border: "1px solid var(--primaryBorder)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                                {on && <Icon name="check" size={9} color="var(--stressText)" />}
                            </span>
                            <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: on ? "var(--stressText)" : "var(--primaryText)", fontFamily: "monospace" }}>{t}</span>
                            <span onClick={e => e.stopPropagation()}>
                                <IconButton name="play" title={L("Run {task}", { task: t })} data={"gradle-run-" + t} size={10} disabled={busy} onClick={() => go(t)} />
                            </span>
                        </div>
                    );
                })}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 8px 0" }}>
                <span className="dim small" style={{ flexShrink: 0 }}>{L("Java")}</span>
                <select className="textInput" data-field="gradle-java" value={choice} title={java ? java.path : "JAVA_HOME"}
                    onChange={e => setSaved({ ...saved, picked, extra, java: e.target.value })}
                    style={{ flex: 1, minWidth: 0, height: 24, fontSize: 11 }}>
                    <option value="">{L("Auto") + (auto ? ` · ${auto.version}` : mcJava(minecraft) ? ` · ${mcJava(minecraft)} ?` : "")}</option>
                    <option value={SYSTEM}>JAVA_HOME</option>
                    {javas.map(j => <option key={j.path} value={j.path}>{`${j.version} · ${j.name}`}</option>)}
                </select>
            </div>
            <div style={{ padding: "4px 8px" }}>
                <input className="textInput" data-field="gradle-extra" value={extra} placeholder="tasks / --options" title={L("More Tasks")}
                    onChange={e => setExtra(e.target.value)}
                    onBlur={() => { if (extra !== saved.extra) setSaved({ ...saved, picked, extra }); }}
                    onKeyDown={e => {
                        e.stopPropagation();
                        if (e.key === "Enter") {
                            if (extra !== saved.extra) setSaved({ ...saved, picked, extra });
                            go();
                        }
                    }}
                    style={{ width: "100%", boxSizing: "border-box", height: 24, fontSize: 11, fontFamily: "monospace" }} />
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "0 8px 6px" }}>
                {busy ? (
                    <div className="squareButton" data-action="gradle-stop" title={L("Stop")} onClick={() => { if (!s.stopping) stop(key); }}
                        style={{ width: "auto", height: 24, gap: 6, padding: "0 10px", cursor: "pointer", opacity: s.stopping ? .4 : 1 }}>
                        <Icon name="stop" size={10} /><span>{L("Stop")}</span>
                    </div>
                ) : (
                    <div className="squareButton" data-action="gradle-run" title={L("Run {task}", { task: [...picked, ...extraTasks].join(" ") })} onClick={() => go()}
                        style={{ width: "auto", height: 24, gap: 6, padding: "0 10px", cursor: "pointer", opacity: canRun ? 1 : .4, pointerEvents: canRun ? "auto" : "none" }}>
                        <Icon name="play" size={10} /><span>{L("Run")}</span>
                    </div>
                )}
                <span data-gradle-status style={{ flex: 1, fontSize: 11, color: statusColor, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={s.cmd}>{status}</span>
                <IconButton name="copy" title={L("Copy Log")} data="gradle-copy" size={11} disabled={!s.chunks.length} onClick={() => navigator.clipboard.writeText(s.chunks.flat().map(l => l.text).join(String.fromCharCode(10))).catch(() => { })} />
                <IconButton name="trash" title={L("Clear Log")} data="gradle-clear" size={11} disabled={!s.chunks.length || busy} onClick={() => { s.chunks = []; s.code = undefined; emit(); }} />
            </div>
            <div ref={logRef} data-gradle-log
                onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}
                style={{ flex: 1, minHeight: 60, overflow: "auto", borderTop: "1px solid var(--subBorder)", backgroundColor: "var(--glass-subsub)", padding: "4px 6px", fontFamily: "monospace", fontSize: 11, lineHeight: LINE + "px", whiteSpace: "pre", userSelect: "text" }}>
                {s.cmd && <div className="dim">{"> gradlew " + (s.first || s.cmd) + (s.java ? `  (${s.java})` : "")}</div>}
                {s.chunks.map(c => <LogChunk key={chunkId(c)} lines={c} n={c.length} />)}
            </div>
        </div>
    );
}
