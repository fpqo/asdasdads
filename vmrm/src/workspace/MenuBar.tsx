import { useEffect, useRef, useState } from "react";
import { Icons } from "../ui/icons";
import { useSurfaceLook } from "./Docks";

export type MenuItem =
    | { separator: true }
    | { separator?: false, label: string, shortcut?: string, checked?: boolean, disabled?: boolean, run: () => void };

export type Menu = { name: string, label?: string, items: MenuItem[] };

function fitDrop(el: HTMLDivElement | null) {
    if (el) el.style.maxHeight = Math.max(80, window.innerHeight - (el.parentElement ?? el).getBoundingClientRect().bottom - 4) + "px";
}

export function MenuBar({ build }: { build: () => Menu[] }) {
    const [open, setOpen] = useState<string | null>(null);
    const look = useSurfaceLook("menu", { float: true, fill: "var(--subSubBackground)" });
    const menus = build();
    const root = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        function down(e: PointerEvent) {
            if (!root.current?.contains(e.target as Node)) setOpen(null);
        }
        function key(e: KeyboardEvent) {
            if (e.key === "Escape") setOpen(null);
        }
        window.addEventListener("pointerdown", down);
        window.addEventListener("keydown", key);
        return () => {
            window.removeEventListener("pointerdown", down);
            window.removeEventListener("keydown", key);
        };
    }, [open]);

    return (
        <div className="menuBar" ref={root}>
            {menus.map(m => (
                <div key={m.name} className={"menuTop" + (open === m.name ? " open" : "")} data-menu={m.name}
                    onPointerDown={() => setOpen(o => o === m.name ? null : m.name)}
                    onPointerEnter={() => open && setOpen(m.name)}>
                    <span>{m.label ?? m.name}</span>
                    {open === m.name && (
                        <div className={"menuDrop" + (look ? " " + look.className : "")} style={look?.style} ref={fitDrop} onPointerDown={e => e.stopPropagation()}>
                            {look?.layers}
                            {m.items.map((item, i) => item.separator ? (
                                <div key={i} className="menuSeparator" />
                            ) : (
                                <div key={i} className={"menuItem" + (item.disabled ? " disabled" : "")} data-menu-item={item.label}
                                    onClick={() => {
                                        if (item.disabled) return;
                                        setOpen(null);
                                        item.run();
                                    }}>
                                    <span className="menuCheck">{item.checked && <Icons.check size={10} />}</span>
                                    <span className="menuLabel">{item.label}</span>
                                    {item.shortcut && <span className="menuShortcut">{item.shortcut}</span>}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            ))}
        </div>
    );
}

export function ContextMenu({ x, y, items, onClose }: { x: number, y: number, items: MenuItem[], onClose: () => void }) {
    const root = useRef<HTMLDivElement>(null);
    const [pos, setPos] = useState({ x, y });
    const look = useSurfaceLook("menu", { float: true, fill: "var(--subSubBackground)" });

    useEffect(() => {
        const el = root.current;
        if (el) {
            setPos({ x: Math.max(0, Math.min(x, window.innerWidth - el.offsetWidth - 2)), y: Math.max(0, Math.min(y, window.innerHeight - el.offsetHeight - 2)) });
        }
        function down(e: PointerEvent) {
            if (!root.current?.contains(e.target as Node)) onClose();
        }
        function key(e: KeyboardEvent) {
            if (e.key === "Escape") onClose();
        }
        window.addEventListener("pointerdown", down, true);
        window.addEventListener("keydown", key);
        window.addEventListener("blur", onClose);
        return () => {
            window.removeEventListener("pointerdown", down, true);
            window.removeEventListener("keydown", key);
            window.removeEventListener("blur", onClose);
        };
    }, [x, y]);

    return (
        <div ref={root} className={"menuDrop contextMenu" + (look ? " " + look.className : "")} data-context-menu style={{ position: "fixed", left: pos.x, top: pos.y, ...look?.style }}>
            {look?.layers}
            {items.map((item, i) => item.separator ? (
                <div key={i} className="menuSeparator" />
            ) : (
                <div key={i} className={"menuItem" + (item.disabled ? " disabled" : "")} data-menu-item={item.label}
                    onClick={() => {
                        if (item.disabled) return;
                        onClose();
                        item.run();
                    }}>
                    <span className="menuCheck">{item.checked && <Icons.check size={10} />}</span>
                    <span className="menuLabel">{item.label}</span>
                    {item.shortcut && <span className="menuShortcut">{item.shortcut}</span>}
                </div>
            ))}
        </div>
    );
}
