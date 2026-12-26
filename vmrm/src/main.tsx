import React, { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { motion } from "motion/react";
import App from "./startwindow/StartWindow";
import Close from "./assets/close.svg?react";
import ToggleFull from "./assets/toggleFull.svg?react";
import ToggleLess from "./assets/toggleLess.svg?react";
import Minimize from "./assets/minimize.svg?react";
import { loadSettings, reloadSettings } from "./system/settings";
import { loadPlugins } from "./system/plugin/loader";
import { foldLegacyModes } from "./system/keys";
import { loadOpened } from "./system/recent";
import { loadProjects, openProject, readProject, reloadProject } from "./system/projects";
import { EVENTS, onEvent, parseLocation } from "./system/windows";
import PanelWindow from "./workspace/PanelWindow";
import Workspace from "./workspace/Workspace";
import { finishLoad, Loading, loadState, setLoad, setLoadName, whenSettled, type LoadStage } from "./workspace/Loading";
import { invoke } from "@tauri-apps/api/core";
import { watchTheme } from "./system/theme";
import { errorText, showNotice } from "./system/store";
import { iconOverrides, loadIcons, registerIcons, watchIcons } from "./system/icons";
import { useStore } from "./system/store";
import { hostIconSvgs, Icons } from "./ui/icons";
import { installUpdate, pendingUpdate } from "./system/update";
import { startWindowMcp } from "./system/mcp";
import "./Variables.css";
import "./Default.css";
import { installTooltips } from "./ui/tooltip";
import { MARK } from "./ui/mark";
import { SPLASH, SPLASH_SVG, watchSplash } from "./system/splash";

const appWindow = getCurrentWindow();

const MARK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${MARK.w + 1} 6">` + MARK.cells.map(c => `<rect x="${c.x}" y="${c.y}" width="1" height="1" fill="currentColor"/>`).join("") + "</svg>";
const LINES_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><rect x="3" width="1" height="1" fill="currentColor"/><rect x="2" y="1" width="1" height="1" fill="currentColor"/><rect x="1" y="2" width="1" height="1" fill="currentColor"/><rect y="3" width="1" height="1" fill="currentColor"/></svg>`;

function PixelMark() {
  const custom = useStore(iconOverrides).titlebarMark;
  if (custom) {
    const scale = custom.h <= 12 ? 2 : 1;
    return <img src={custom.url} width={custom.w * scale} height={custom.h * scale} draggable={false} data-tauri-drag-region
      style={{ display: "block", flexShrink: 0, position: "relative", imageRendering: "pixelated" }} />;
  }
  const px = 2;
  const w = MARK.w * px, h = MARK.h * px;
  return (
    <svg width={w + 2} height={h + 2} viewBox={`-1 -1 ${w + 2} ${h + 2}`} style={{ display: "block", flexShrink: 0, position: "relative" }} data-tauri-drag-region>
      {MARK.cells.map((c, i) => <rect key={"s" + i} x={c.x * px + 1} y={c.y * px + 1} width={px} height={px} fill="#000" fillOpacity={.35} />)}
      {MARK.cells.map((c, i) => (
        <rect key={i} x={c.x * px} y={c.y * px} width={px} height={px}
          fill={c.y < 2 ? "var(--stressText)" : "var(--primaryText)"} fillOpacity={c.y < 2 ? 1 : .8} />
      ))}
    </svg>
  );
}

const DOTS = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='8'%3E%3Crect x='6' width='2' height='2'/%3E%3Crect x='4' y='2' width='2' height='2'/%3E%3Crect x='2' y='4' width='2' height='2'/%3E%3Crect y='6' width='2' height='2'/%3E%3C/svg%3E\")";
const FADE = "linear-gradient(to right, #000, rgba(0, 0, 0, .55) 17.5%, transparent 50%)";

function DotBand() {
  const custom = useStore(iconOverrides).titlebarLines;
  if (custom) {
    return (
      <div style={{
        position: "absolute", inset: 0, pointerEvents: "none",
        backgroundImage: `url("${custom.url}")`, backgroundSize: `${custom.w * 2}px ${custom.h * 2}px`, imageRendering: "pixelated",
        maskImage: FADE, WebkitMaskImage: FADE
      }} />
    );
  }
  const mask = `${DOTS}, ${FADE}`;
  return (
    <div style={{
      position: "absolute", inset: 0, pointerEvents: "none", opacity: .26, backgroundColor: "var(--primaryText)",
      maskImage: mask, WebkitMaskImage: mask, maskComposite: "intersect", WebkitMaskComposite: "source-in",
      maskRepeat: "repeat, no-repeat", WebkitMaskRepeat: "repeat, no-repeat", imageRendering: "pixelated"
    }} />
  );
}

function TitleBar({ title }: { title: string }) {
  const [maximized, setMaximized] = useState(false);
  const update = useStore(pendingUpdate);

  useEffect(() => {
    async function init() {
      setMaximized(await appWindow.isMaximized());
    }

    init();

    const unlisten = appWindow.onResized(async () => {
      setMaximized(await appWindow.isMaximized());
    });

    return () => {
      unlisten.then((f) => f());
    };
  }, []);
  return (
    <div style={{
      background: "var(--paint-frame, var(--glass-deco))",
      height: "30px",
      width: "100%",
      userSelect: "none",
      color: "var(--primaryText)",
      paddingLeft: "10px",
      boxSizing: "border-box",
      fontSize: "13px",
      display: "flex",
      alignItems: "center",
      gap: "10px",
      borderBottom: "1px solid rgba(0, 0, 0, .25)",
      boxShadow: "inset 0 1px 0 rgba(255, 255, 255, .06)",
      position: "relative"
    }} data-tauri-drag-region>
      <DotBand />
      <PixelMark />
      <p style={{
        lineHeight: "30px",
        whiteSpace: "nowrap",
        position: "relative"
      }} data-tauri-drag-region>{title === "VMRM" ? "" : title.replace(/ - VMRM$/, "")}</p>
      <div style={{
        display: "flex",
        marginLeft: "auto",
        position: "relative",
        justifyContent: "center",
        alignItems: "center"
      }}>
        {update && (
          <motion.div whileHover={{
            backgroundColor: "var(--chosenWindowButtonBackground)"
          }} transition={{
            duration: 0.1
          }} title={"Update " + update.version} className="window-button" data-action="update" onClick={installUpdate}
            style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--accent)" }}>
            <Icons.update size={14} />
            {update.progress != null && (
              <span style={{ position: "absolute", left: 0, bottom: 0, height: 2, width: (update.progress * 100) + "%", backgroundColor: "var(--accent)" }} />
            )}
          </motion.div>
        )}
        <motion.div whileHover={{
          backgroundColor: "var(--chosenWindowButtonBackground)"
        }} transition={{
          duration: 0.1
        }} title="Minimize" className="window-button" onClick={() =>
          getCurrentWindow().minimize()
        }>
          <Minimize height={17} width={17} style={{
            transform: "translateY(5px)"
          }}></Minimize>
        </motion.div>

        <motion.div whileHover={{
          backgroundColor: "var(--chosenWindowButtonBackground)"
        }} transition={{
          duration: 0.1
        }} title={maximized ? "Restore" : "Maximize"} className="window-button" onClick={() =>
          getCurrentWindow().toggleMaximize()
        }>{!maximized ? (<ToggleFull height={17} width={17} style={{
          transform: "translateY(5px)"
        }}>C</ToggleFull>) : (<ToggleLess height={17} width={17} style={{
          transform: "translateY(5px)"
        }}>C</ToggleLess>)}</motion.div>

        <motion.div whileHover={{
          backgroundColor: "#c92d2d"
        }} transition={{
          duration: 0.1
        }} title="Close" className="window-button" onClick={() =>
          getCurrentWindow().close()
        }>
          <Close height={17} width={17} style={{
            transform: "translateY(5px)"
          }}>C</Close>
        </motion.div>
      </div>
    </div>
  );
}

function LoadingTitle() {
  const s = useStore(loadState);
  return <TitleBar title={s?.name ? s.name + " - VMRM" : "VMRM"} />;
}

function Ready({ wait }: { wait?: boolean }) {
  useEffect(() => {
    if (!wait) {
      finishLoad();
      return;
    }
    const t = setTimeout(finishLoad, 8000);
    return () => clearTimeout(t);
  }, []);
  return null;
}

let revealed = false;

function Reveal({ settle }: { settle?: boolean }) {
  useEffect(() => {
    if (revealed) return;
    revealed = true;
    const painted = () => new Promise<void>(r => { requestAnimationFrame(() => requestAnimationFrame(() => r())); setTimeout(r, 500); });
    (settle ? Promise.race([whenSettled(150, 1500).then(painted), new Promise<void>(r => setTimeout(r, 1700))]) : painted())
      .then(() => invoke("reveal_window"))
      .catch(() => { });
  }, []);
  return null;
}

function sideWheel(e: WheelEvent) {
  if (e.defaultPrevented || e.ctrlKey || e.shiftKey || e.altKey || e.metaKey) return;
  const d = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
  if (!d || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  let el = e.target instanceof Element ? e.target as HTMLElement : null;
  if (el?.closest("input, select, textarea")) return;
  for (; el && el !== document.body; el = el.parentElement) {
    const s = getComputedStyle(el);
    if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1) return;
    if (/(auto|scroll)/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1) {
      e.preventDefault();
      el.scrollLeft += d;
      return;
    }
  }
}

async function boot() {
  window.addEventListener("contextmenu", e => e.preventDefault());
  window.addEventListener("wheel", sideWheel, { passive: false });
  installTooltips();
  const version = await getVersion().catch(() => "");
  const { project: projectId, panel: panelId } = parseLocation();
  registerIcons("vmrm", { ...hostIconSvgs, titlebarMark: MARK_SVG, titlebarLines: LINES_SVG, [SPLASH]: SPLASH_SVG });
  watchIcons();
  const steps: [string, () => Promise<void>, LoadStage][] = [
    ["Settings", loadSettings, "settings"],
    ["Icons", loadIcons, "icons"],
    ["Plugins", loadPlugins, "plugins"]
  ];
  if (!projectId) steps.push(["Projects", async () => { await loadProjects(); await loadOpened(); }, "plugins"]);
  const root = ReactDOM.createRoot(document.getElementById("root")!);
  const loading = !!projectId && !panelId;
  if (loading) {
    setLoad("settings");
    invoke<{ name: string } | null>("project_header", { id: projectId }).then(h => { if (h) setLoadName(h.name); }).catch(() => { });
    root.render(
      <React.StrictMode>
        <LoadingTitle />
        <Loading />
        <Reveal />
      </React.StrictMode>
    );
  }
  for (const [name, step, stage] of steps) {
    if (loading) setLoad(stage);
    try {
      await step();
    } catch (e) {
      showNotice(`${name} could not be loaded: ${errorText(e)}`);
    }
  }
  await foldLegacyModes().catch(() => { });
  watchTheme();
  onEvent(EVENTS.settingsChanged, () => { reloadSettings(); });
  if (projectId && panelId) {
    const project = await readProject(projectId) ?? undefined;
    root.render(
      <React.StrictMode>
        <PanelWindow project={project} panelId={panelId} TitleBar={TitleBar} />
        <Reveal settle />
      </React.StrictMode>
    );
    return;
  }
  if (projectId) {
    setLoad("read");
    const project = await openProject(projectId, true, (stage, done, total) => setLoad(stage, done, total));
    setLoad("open");
    await new Promise(r => setTimeout(r, 30));
    root.render(
      <React.StrictMode>
        <TitleBar title={project ? project.name + " - VMRM" : "VMRM"} />
        {project ? <Workspace project={project} /> : <div className="centerMessage">Project not found.</div>}
        <Loading />
        <Ready wait={!!project} />
      </React.StrictMode>
    );
    return;
  }
  onEvent<{ id?: string }>(EVENTS.projectsChanged, p => { (p?.id ? reloadProject(p.id) : loadProjects()).catch(() => { }); });
  startWindowMcp();
  watchSplash();
  root.render(
    <React.StrictMode>
      <TitleBar title="VMRM" />
      <App version={version} />
      <Reveal />
    </React.StrictMode>
  );
}

boot();
