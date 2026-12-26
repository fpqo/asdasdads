import type { CSSProperties, ReactNode } from "react";

export function Svg({ svg, size = 12, color }: { svg: string, size?: number, color?: string }) {
    const html = svg.replace("<svg ", `<svg width="${size}" height="${size}" style="display:block;fill:${color ?? "currentColor"}" `);
    return <span style={{ display: "flex" }} dangerouslySetInnerHTML={{ __html: html }} />;
}

const compact: CSSProperties = { height: 22, lineHeight: "22px", padding: "0 8px" };

export function Choice<T extends string | number | null>({ value, options, onChange, data, small }: { value: T, options: [string, T][], onChange: (v: T) => void, data: string, small?: boolean }) {
    return (
        <div className="choice" data-rb-choice={data} style={{ flexShrink: 0 }}>
            {options.map(([label, v]) => (
                <div key={String(v)} className={"choiceItem" + (v === value ? " chosen" : "")} data-value={String(v)} style={small ? compact : undefined} onClick={() => onChange(v)}>{label}</div>
            ))}
        </div>
    );
}

export function Toggle({ on, label, onChange, data }: { on: boolean, label: string, onChange: (v: boolean) => void, data: string }) {
    return (
        <div className="choice" data-rb-toggle={data}>
            <div className={"choiceItem" + (on ? " chosen" : "")} onClick={() => onChange(!on)}>{label}</div>
        </div>
    );
}

export function Row({ label, children, width = 70 }: { label: string, children: ReactNode, width?: number }) {
    return (
        <div className="formRow" style={{ paddingTop: 4, paddingBottom: 4 }}>
            <span className="dim small" style={{ width, flexShrink: 0 }}>{label}</span>
            {children}
        </div>
    );
}

export function copyText(text: string, done: () => void, fail: (e: unknown) => void) {
    navigator.clipboard.writeText(text).then(done).catch(fail);
}
