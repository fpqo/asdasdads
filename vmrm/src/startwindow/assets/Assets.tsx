import { useEffect, useState, type MouseEvent } from "react";
import type { AssetItem, AssetView } from "vmrm-sdk";
import { assetSources, type Owned } from "../../system/plugin/loader";
import type { AssetSource } from "vmrm-sdk";
import { errorText, showNotice, useStore } from "../../system/store";
import { Icons } from "../../ui/icons";
import { BarButton, PluginIcon, TypeIcon } from "../../ui/common";
import { useTr } from "../../system/i18n";
import { ContextMenu } from "../../workspace/MenuBar";

function useExport(source: Owned<AssetSource>) {
    const tr = useTr();
    const [menu, setMenu] = useState<{ id: string, x: number, y: number } | null>(null);
    async function run(id: string, format?: string) {
        try {
            await source.export!(id, format);
        } catch (e) {
            showNotice(errorText(e));
        }
    }
    function open(id: string, e: MouseEvent<HTMLDivElement>) {
        e.stopPropagation();
        const formats = source.exportFormats ?? [];
        if (formats.length < 2) return void run(id, formats[0]?.id);
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        setMenu({ id, x: r.left, y: r.bottom });
    }
    const element = menu && (
        <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}
            items={(source.exportFormats ?? []).map(f => ({ label: tr(source.plugin, f.name), run: () => run(menu.id, f.id) }))} />
    );
    return { open, element, on: !!menu };
}

function Row({ item, source, onView, onRemoved }: { item: AssetItem, source: Owned<AssetSource>, onView: () => void, onRemoved: () => void }) {
    const [armed, setArmed] = useState(false);
    const exporter = useExport(source);

    async function remove() {
        if (!armed) return setArmed(true);
        try {
            await source.remove!(item.id);
            onRemoved();
        } catch (e) {
            setArmed(false);
            showNotice(errorText(e));
        }
    }

    return (
        <div className="pluginRow" data-asset={item.id} onMouseLeave={() => setArmed(false)}
            onClick={e => { if (!(e.target as HTMLElement).closest(".pluginActions")) onView(); }}>
            <div className="pluginIcon">{item.preview ? <TypeIcon icon={item.preview} size={32} /> : <Icons.file size={22} />}</div>
            <div className="pluginMain">
                <div>{item.name}</div>
                {item.info && <div className="dim small">{item.info}</div>}
            </div>
            <div className="pluginActions">
                {exporter.element}
                {source.export && <BarButton onClick={e => exporter.open(item.id, e)} chosen={exporter.on} title="Export" data-action="asset-export"><Icons.export size={13} /></BarButton>}
                {source.remove && (
                    <BarButton onClick={remove} armed={armed} title="Delete">
                        {armed ? <Icons.check size={13} /> : <Icons.trash size={13} />}
                    </BarButton>
                )}
            </div>
        </div>
    );
}

function GroupHead({ name, items, source, open, onToggle, onRemoved }: { name: string, items: AssetItem[], source: Owned<AssetSource>, open: boolean, onToggle: () => void, onRemoved: () => void }) {
    const [armed, setArmed] = useState(false);

    async function removeAll() {
        if (!armed) return setArmed(true);
        try {
            for (const i of items) await source.remove!(i.id);
        } catch (e) {
            showNotice(errorText(e));
        }
        setArmed(false);
        onRemoved();
    }

    return (
        <div className="assetGroup" data-asset-group={name} onClick={onToggle} onMouseLeave={() => setArmed(false)}>
            {open ? <Icons.chevronDown size={9} /> : <Icons.chevronRight size={9} />}
            <span className="assetGroupName">{name || "No Pack"}</span>
            <span className="dim small">{items.length}</span>
            {source.remove && (
                <span className="assetGroupActions" onClick={e => e.stopPropagation()}>
                    <BarButton onClick={removeAll} armed={armed} title="Delete All">
                        {armed ? <Icons.check size={12} /> : <Icons.trash size={12} />}
                    </BarButton>
                </span>
            )}
        </div>
    );
}

function Viewer({ item, source, onBack }: { item: AssetItem, source: Owned<AssetSource>, onBack: () => void }) {
    const exporter = useExport(source);
    const [view, setView] = useState<AssetView | null>(null);
    useEffect(() => {
        let live = true;
        Promise.resolve(item.view?.() ?? { preview: item.preview }).then(v => { if (live) setView(v); }).catch(e => showNotice(errorText(e)));
        return () => { live = false; };
    }, [item]);
    const preview = view?.preview ?? item.preview;
    return (
        <div className="page" data-asset-view={item.id}>
            <div className="pageBar" style={{ paddingLeft: 0 }}>
                <BarButton onClick={onBack} title="Back"><Icons.back size={14} /></BarButton>
                <span style={{ color: "var(--stressText)" }}>{item.name}</span>
                {item.info && <span className="dim small">{item.info}</span>}
                {source.export && (
                    <div className="barRight">
                        {exporter.element}
                        <BarButton onClick={e => exporter.open(item.id, e)} chosen={exporter.on} title="Export"><Icons.export size={14} /></BarButton>
                    </div>
                )}
            </div>
            {preview && (
                <div style={{ padding: 16, display: "flex", justifyContent: "center", borderBottom: "1px solid var(--subBorder)" }}>
                    <TypeIcon icon={preview} size={160} />
                </div>
            )}
            {view?.text && <pre className="small" data-asset-text style={{ margin: 0, padding: "12px 16px", whiteSpace: "pre-wrap", wordBreak: "break-all", userSelect: "text" }}>{view.text}</pre>}
        </div>
    );
}

function groupsOf(items: AssetItem[]) {
    const m = new Map<string, AssetItem[]>();
    for (const i of items) {
        const g = i.group ?? "";
        const list = m.get(g) ?? [];
        list.push(i);
        m.set(g, list);
    }
    return [...m].sort(([a], [b]) => Number(!a) - Number(!b));
}

export default function Assets() {
    const sources = useStore(assetSources);
    const tr = useTr();
    const [chosen, setChosen] = useState<string | null>(null);
    const source = sources.find(s => s.key === chosen) ?? sources[0];
    const [items, setItems] = useState<AssetItem[] | null>(null);
    const [viewing, setViewing] = useState<string | null>(null);
    const [tick, setTick] = useState(0);
    const [closed, setClosed] = useState<Set<string>>(new Set());

    useEffect(() => {
        if (!source) return;
        let live = true;
        setItems(null);
        Promise.resolve(source.list()).then(list => { if (live) setItems(list); }).catch(e => { if (live) setItems([]); showNotice(errorText(e)); });
        return () => { live = false; };
    }, [source?.key, tick]);

    async function importFiles() {
        try {
            const n = await source!.import!();
            if (n !== 0) setTick(t => t + 1);
        } catch (e) {
            showNotice(errorText(e));
        }
    }

    const opened = viewing ? items?.find(i => i.id === viewing) : undefined;

    return (
        <div className="withSubSide">
            <div className="subSideMenu">
                {sources.map(s => (
                    <div key={s.key} className={"subSideItem" + (source?.key === s.key ? " chosen" : "")} data-asset-source={s.key}
                        onClick={() => { setChosen(s.key); setViewing(null); }}>
                        {s.icon && <PluginIcon icon={s.icon} size={16} />}
                        <span>{tr(s.plugin, s.title)}</span>
                    </div>
                ))}
            </div>
            <div className="subSideContent">
                {!source ? <div className="centerMessage dim">0</div>
                    : opened ? <Viewer item={opened} source={source} onBack={() => setViewing(null)} />
                        : (
                            <div className="page">
                                <div className="pageBar">
                                    <span className="dim">{items?.length ?? ""}</span>
                                    <div className="barRight">
                                        <BarButton onClick={() => setTick(t => t + 1)} title="Reload"><Icons.reload size={14} /></BarButton>
                                        {source.import && <BarButton onClick={importFiles} title="Import"><Icons.import size={14} /></BarButton>}
                                    </div>
                                </div>
                                {items && items.some(i => i.group !== undefined)
                                    ? groupsOf(items).map(([g, list]) => (
                                        <div key={g} data-asset-group-body={g}>
                                            <GroupHead name={g} items={list} source={source} open={!closed.has(g)} onRemoved={() => setTick(t => t + 1)}
                                                onToggle={() => setClosed(c => { const n = new Set(c); if (n.has(g)) n.delete(g); else n.add(g); return n; })} />
                                            {!closed.has(g) && list.map(i => <Row key={i.id} item={i} source={source} onView={() => setViewing(i.id)} onRemoved={() => setTick(t => t + 1)} />)}
                                        </div>
                                    ))
                                    : items?.map(i => <Row key={i.id} item={i} source={source} onView={() => setViewing(i.id)} onRemoved={() => setTick(t => t + 1)} />)}
                            </div>
                        )}
            </div>
        </div>
    );
}
