import { useEffect, useState } from "react";
import { openedAt } from "../../system/recent";
import "../../Variables.css";
import "../StartWindow.css";
import { projectTypes } from "../../system/plugin/loader";
import { deleteProject, projects, readProject, type ProjectEntry } from "../../system/projects";
import { openProjectWindow } from "../../system/windows";
import { errorText, showNotice, useStore } from "../../system/store";
import { Icons } from "../../ui/icons";
import { BarButton, TypeIcon, typeIconName } from "../../ui/common";

function Thumb({ project }: { project: ProjectEntry }) {
  const types = useStore(projectTypes);
  const type = types.find(t => t.key === project.type);
  const [legacy, setLegacy] = useState<string | undefined>(undefined);
  const stale = !project.thumb && !project.blobs && !!type?.thumbnail;

  useEffect(() => {
    if (!stale) return;
    let live = true;
    readProject(project.id).then(p => {
      if (!live || !p) return;
      try {
        setLegacy(type!.thumbnail!(p.data));
      } catch { }
    });
    return () => { live = false; };
  }, [stale, project.id, project.modified]);

  const src = project.thumb ?? legacy;
  if (!type) return <div className="projectThumb" title={project.type}><Icons.warning size={16} /></div>;
  return (
    <div className="projectThumb">
      {src ? <img src={src} draggable={false} /> : <TypeIcon icon={type.icon} name={typeIconName(type)} size={24} big={32} />}
    </div>
  );
}

function date(ms: number) {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type SortBy = "opened" | "created";
type Sort = { by: SortBy, desc: boolean };
const SORT_KEY = "vmrm.projectSort";

function savedSort(): Sort {
  try {
    const v = JSON.parse(localStorage.getItem(SORT_KEY) || "null");
    if (v && (v.by === "opened" || v.by === "created")) return { by: v.by, desc: v.desc !== false };
  } catch { }
  return { by: "opened", desc: true };
}

function Projects() {
  const list = useStore(projects);
  const types = useStore(projectTypes);
  const opened = useStore(openedAt);
  const [armed, setArmed] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sort, setSortState] = useState(savedSort);

  function setSort(next: Sort) {
    setSortState(next);
    try {
      localStorage.setItem(SORT_KEY, JSON.stringify(next));
    } catch { }
  }

  if (!list.length) {
    return (
      <div id="container" style={{
          position: "relative"
      }}>
          <div style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              WebkitTransform: "translateX(-50%) translateY(-50%)",
              transform : "translateX(-50%) translateY(-50%)",
              textAlign: "center",
              color: "var(--darkText)"
          }}>No projects.</div>
      </div>
    );
  }

  async function remove(id: string) {
    if (armed !== id) {
      setArmed(id);
      return;
    }
    setArmed(null);
    try {
      await deleteProject(id);
    } catch (e) {
      showNotice("Project could not be deleted: " + errorText(e));
    }
  }

  const when = (p: ProjectEntry) => sort.by === "created" ? p.created || p.modified : opened[p.id] ?? p.modified;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = list.filter(p => {
    if (!words.length) return true;
    const type = types.find(t => t.key === p.type);
    const text = [p.name, type?.group, type?.name, p.type].filter(Boolean).join(" ").toLowerCase();
    return words.every(w => text.includes(w));
  }).sort((a, b) => sort.desc ? when(b) - when(a) : when(a) - when(b));

  function open(p: ProjectEntry) {
    if (!types.some(t => t.key === p.type)) return;
    openProjectWindow(p).catch(e => showNotice("Project could not be opened: " + errorText(e)));
  }

  return (
    <div className="page" style={{ display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <div className="pageBar" style={{ flexShrink: 0, paddingRight: 0 }}>
        <span title="Search" style={{ display: "flex" }}><Icons.search size={12} style={{ fill: "var(--darkText)" }} /></span>
        <input className="textInput" value={query} placeholder="Search" title="Search" spellCheck={false} data-field="project-search"
          style={{ flex: 1, minWidth: 60, width: "auto" }}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (e.key === "Escape") setQuery("");
            if (e.key === "Enter" && shown[0]) open(shown[0]);
          }} />
        {words.length > 0 && <span className="dim small" data-count>{shown.length}</span>}
        <div className="choice" data-project-sort={sort.by}>
          {(["opened", "created"] as const).map(by => (
            <div key={by} className={"choiceItem" + (sort.by === by ? " chosen" : "")} data-sort={by}
              onClick={() => setSort({ ...sort, by })}>{by === "opened" ? "Opened" : "Created"}</div>
          ))}
        </div>
        <BarButton title={sort.desc ? "Newest First" : "Oldest First"} data-action="project-sort-order" onClick={() => setSort({ ...sort, desc: !sort.desc })}>
          {sort.desc ? <Icons.sortDown size={14} /> : <Icons.sortUp size={14} />}
        </BarButton>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", overflowX: "hidden" }}>
      {!shown.length && <div className="centerMessage dim" data-no-match>No match</div>}
      {shown.map(p => {
        const type = types.find(t => t.key === p.type);
        return (
          <div key={p.id} className={"projectRow" + (type ? "" : " missing")} data-project={p.id}
            onClick={() => open(p)} onMouseLeave={() => armed === p.id && setArmed(null)}>
            <Thumb project={p} />
            <div className="projectText">
              <span className="projectName">{p.name}</span>
              <span className="dim small">{type ? [type.group, type.name].filter(Boolean).join(" · ") : p.type}</span>
            </div>
            <span className="dim small" title={sort.by === "opened" ? "Opened" : "Created"}>{date(when(p))}</span>
            <div className={"barButton" + (armed === p.id ? " armed" : "")} title="Delete"
              onClick={e => { e.stopPropagation(); remove(p.id); }}>
              {armed === p.id ? <Icons.check size={12} /> : <Icons.trash size={12} />}
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
}

export default Projects;
