import { useEffect, useState } from "react";
import { checkForUpdate } from "../system/update";
import "../Variables.css";
import "./StartWindow.css";
import "./Pages.css";
import NewProject from "./newproject/NewProject";
import Projects from "./projects/Projects";
import Settings, { SETTINGS_TABS, ThemeEditMark, type SettingsTab } from "../settings/Settings";
import Plugins from "./plugins/Plugins";
import Assets from "./assets/Assets";
import { notice, useStore } from "../system/store";
import { projectTypes } from "../system/plugin/loader";
import { TypeIcon, typeIconName } from "../ui/common";
import { useTr } from "../system/i18n";
import { closeStartWhenDone, EVENTS, onEvent } from "../system/windows";

type ViewType =
  | "newproject"
  | "projects"
  | "settings"
  | "plugins"
  | "assets";

const PAGE_KEY = "vmrm.startPage";

type Props = {
  children: React.ReactNode;
  viewType: ViewType;
};

function App({ version }: { version: string }) {
  const [page, setPageState] = useState<ViewType>(() => (sessionStorage.getItem(PAGE_KEY) as ViewType | null) ?? "projects");
  const setPage = (v: ViewType) => {
    sessionStorage.setItem(PAGE_KEY, v);
    setPageState(v);
  };
  useEffect(() => { checkForUpdate(); }, []);
  useEffect(() => {
    const off = onEvent(EVENTS.appExit, () => { closeStartWhenDone(); });
    return () => { off.then(f => f()); };
  }, []);
  const message = useStore(notice);
  const [tab, setTab] = useState<SettingsTab>("theme");
  const types = useStore(projectTypes);
  const tr = useTr();
  const [newType, setNewType] = useState<string | null>(null);
  const chosenType = types.find(t => t.key === newType)?.key ?? types[0]?.key ?? null;

  const sideBarButton = ({ children, viewType }: Props) => (
    <div key={viewType} className={"sideMenuElement" + (page == viewType ? " chosen" : "")} data-view={viewType} onClick={() => setPage(viewType)}>
      {children}
    </div>
  );

  return (
    <div id="container">
      <div id="sideMenu">
        <div className="sideMenuAppInfo">
          VMRM v{version}
        </div>
        {sideBarButton({ viewType: "newproject", children: "New Project" })}
        {sideBarButton({ viewType: "projects", children: "Projects" })}
        {sideBarButton({ viewType: "assets", children: "Assets" })}
        {sideBarButton({ viewType: "plugins", children: "Plugins" })}
        {sideBarButton({ viewType: "settings", children: "Settings" })}
      </div>
      <div id="content">
        {page === "newproject" ? (
          <div className="withSubSide">
            <div className="subSideMenu">
              {[...new Set(types.map(t => t.group ?? ""))].map(g => (
                <div key={g}>
                  {g && <div className="subSideGroup">{tr(types.find(t => (t.group ?? "") === g)?.plugin, g)}</div>}
                  {types.filter(t => (t.group ?? "") === g).map(t => (
                    <div key={t.key} className={"subSideItem" + (chosenType === t.key ? " chosen" : "")} data-new-type={t.key} title={tr(t.plugin, t.name)} onClick={() => setNewType(t.key)}>
                      <TypeIcon icon={t.icon} name={typeIconName(t)} size={20} big={32} />
                      <span>{tr(t.plugin, t.name)}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <div className="subSideContent">
              <NewProject key={chosenType ?? ""} typeKey={chosenType} onCreated={() => setPage("projects")} />
            </div>
          </div>
        )
            : page === "projects" ? <Projects />
              : page === "plugins" ? <Plugins />
              : page === "assets" ? <Assets />
                : (
                  <div className="withSubSide">
                    <div className="subSideMenu">
                      {SETTINGS_TABS.map(t => (
                        <div key={t.id} className={"subSideItem" + (tab === t.id ? " chosen" : "")} data-settings-nav={t.id} onClick={() => setTab(t.id)}>
                          <span>{t.title}</span>
                          {t.id === "theme" && <ThemeEditMark />}
                        </div>
                      ))}
                    </div>
                    <div className="subSideContent">
                      <Settings version={version} tab={tab} />
                    </div>
                  </div>
                )}
      </div>
      {message && <div className={"notice " + message.kind} onClick={() => notice.set(null)}>{message.text}</div>}
    </div>
  );
}

export default App;
