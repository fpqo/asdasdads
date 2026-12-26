import { useSyncExternalStore } from "react";
import { api } from "./runtime";
import plus from "@fortawesome/fontawesome-free/svgs/solid/plus.svg";
import minus from "@fortawesome/fontawesome-free/svgs/solid/minus.svg";
import zipIcon from "@fortawesome/fontawesome-free/svgs/solid/file-zipper.svg";
import folder from "@fortawesome/fontawesome-free/svgs/solid/folder-open.svg";
import gear from "@fortawesome/fontawesome-free/svgs/solid/gear.svg";
import trash from "@fortawesome/fontawesome-free/svgs/solid/trash.svg";
import pen from "@fortawesome/fontawesome-free/svgs/solid/pen.svg";
import eraser from "@fortawesome/fontawesome-free/svgs/solid/eraser.svg";
import smudge from "@fortawesome/fontawesome-free/svgs/solid/hand-point-up.svg";
import fill from "@fortawesome/fontawesome-free/svgs/solid/fill-drip.svg";
import picker from "@fortawesome/fontawesome-free/svgs/solid/eye-dropper.svg";
import undo from "@fortawesome/fontawesome-free/svgs/solid/rotate-left.svg";
import redo from "@fortawesome/fontawesome-free/svgs/solid/rotate-right.svg";
import check from "@fortawesome/fontawesome-free/svgs/solid/check.svg";
import brush from "@fortawesome/fontawesome-free/svgs/solid/paintbrush.svg";
import layers from "@fortawesome/fontawesome-free/svgs/solid/layer-group.svg";
import sliders from "@fortawesome/fontawesome-free/svgs/solid/sliders.svg";
import eye from "@fortawesome/fontawesome-free/svgs/solid/eye.svg";
import eyeOff from "@fortawesome/fontawesome-free/svgs/solid/eye-slash.svg";
import clone from "@fortawesome/fontawesome-free/svgs/solid/clone.svg";
import up from "@fortawesome/fontawesome-free/svgs/solid/arrow-up.svg";
import down from "@fortawesome/fontawesome-free/svgs/solid/arrow-down.svg";
import mask from "@fortawesome/fontawesome-free/svgs/solid/circle-half-stroke.svg";
import clip from "@fortawesome/fontawesome-free/svgs/solid/arrow-turn-down.svg";
import filter from "@fortawesome/fontawesome-free/svgs/solid/filter.svg";
import palette from "@fortawesome/fontawesome-free/svgs/solid/palette.svg";
import addLayer from "@fortawesome/fontawesome-free/svgs/solid/square-plus.svg";
import magic from "@fortawesome/fontawesome-free/svgs/solid/wand-magic-sparkles.svg";
import ghost from "@fortawesome/fontawesome-free/svgs/solid/ghost.svg";
import play from "@fortawesome/fontawesome-free/svgs/solid/play.svg";
import stop from "@fortawesome/fontawesome-free/svgs/solid/stop.svg";
import left from "@fortawesome/fontawesome-free/svgs/solid/arrow-left.svg";
import right from "@fortawesome/fontawesome-free/svgs/solid/arrow-right.svg";
import chevronLeft from "@fortawesome/fontawesome-free/svgs/solid/chevron-left.svg";
import chevronRight from "@fortawesome/fontawesome-free/svgs/solid/chevron-right.svg";
import chevronDown from "@fortawesome/fontawesome-free/svgs/solid/chevron-down.svg";
import fileImport from "@fortawesome/fontawesome-free/svgs/solid/file-import.svg";
import fileExport from "@fortawesome/fontawesome-free/svgs/solid/file-export.svg";
import save from "@fortawesome/fontawesome-free/svgs/solid/floppy-disk.svg";
import images from "@fortawesome/fontawesome-free/svgs/solid/images.svg";
import shirt from "@fortawesome/fontawesome-free/svgs/solid/shirt.svg";
import file from "@fortawesome/fontawesome-free/svgs/solid/file.svg";
import fileCode from "@fortawesome/fontawesome-free/svgs/solid/file-code.svg";
import fileImage from "@fortawesome/fontawesome-free/svgs/solid/file-image.svg";
import fileAudio from "@fortawesome/fontawesome-free/svgs/solid/file-audio.svg";
import live from "@fortawesome/fontawesome-free/svgs/solid/tower-broadcast.svg";
import wave from "@fortawesome/fontawesome-free/svgs/solid/wave-square.svg";
import sun from "@fortawesome/fontawesome-free/svgs/solid/sun.svg";
import moon from "@fortawesome/fontawesome-free/svgs/solid/moon.svg";
import spray from "@fortawesome/fontawesome-free/svgs/solid/spray-can.svg";
import film from "@fortawesome/fontawesome-free/svgs/solid/film.svg";
import overlap from "@fortawesome/fontawesome-free/svgs/solid/object-group.svg";
import image from "@fortawesome/fontawesome-free/svgs/solid/image.svg";
import cube from "@fortawesome/fontawesome-free/svgs/solid/cube.svg";
import selRect from "@fortawesome/fontawesome-free/svgs/regular/square.svg";
import selEllipse from "@fortawesome/fontawesome-free/svgs/regular/circle.svg";
import lasso from "@fortawesome/fontawesome-free/svgs/solid/draw-polygon.svg";
import invertIcon from "@fortawesome/fontawesome-free/svgs/solid/right-left.svg";
import move from "@fortawesome/fontawesome-free/svgs/solid/up-down-left-right.svg";
import flipH from "@fortawesome/fontawesome-free/svgs/solid/arrows-left-right.svg";
import grid from "@fortawesome/fontawesome-free/svgs/solid/table-cells.svg";
import uvMap from "@fortawesome/fontawesome-free/svgs/solid/map.svg";
import crosshairs from "@fortawesome/fontawesome-free/svgs/solid/crosshairs.svg";
import home from "@fortawesome/fontawesome-free/svgs/solid/house.svg";
import folderClosed from "@fortawesome/fontawesome-free/svgs/solid/folder.svg";
import mesh from "@fortawesome/fontawesome-free/svgs/solid/shapes.svg";
import burst from "@fortawesome/fontawesome-free/svgs/solid/burst.svg";
import terminal from "@fortawesome/fontawesome-free/svgs/solid/terminal.svg";
import clock from "@fortawesome/fontawesome-free/svgs/solid/clock.svg";
import lightbulb from "@fortawesome/fontawesome-free/svgs/solid/lightbulb.svg";
import xmark from "@fortawesome/fontawesome-free/svgs/solid/xmark.svg";
import swap from "@fortawesome/fontawesome-free/svgs/solid/arrow-right-arrow-left.svg";
import outline from "@fortawesome/fontawesome-free/svgs/solid/border-style.svg";
import flipV from "@fortawesome/fontawesome-free/svgs/solid/arrows-up-down.svg";
import copy from "@fortawesome/fontawesome-free/svgs/solid/copy.svg";
import code from "@fortawesome/fontawesome-free/svgs/solid/code.svg";
import atom from "@fortawesome/fontawesome-free/svgs/solid/atom.svg";
import wind from "@fortawesome/fontawesome-free/svgs/solid/wind.svg";
import droplet from "@fortawesome/fontawesome-free/svgs/solid/droplet.svg";
import repeat from "@fortawesome/fontawesome-free/svgs/solid/repeat.svg";
import ruler from "@fortawesome/fontawesome-free/svgs/solid/ruler.svg";
import search from "@fortawesome/fontawesome-free/svgs/solid/magnifying-glass.svg";
import box from "@fortawesome/fontawesome-free/svgs/solid/box.svg";
import dice from "@fortawesome/fontawesome-free/svgs/solid/dice.svg";
import chessBoard from "@fortawesome/fontawesome-free/svgs/solid/chess-board.svg";
import grip from "@fortawesome/fontawesome-free/svgs/solid/grip-vertical.svg";
import thumbtack from "@fortawesome/fontawesome-free/svgs/solid/thumbtack.svg";
import scan from "@fortawesome/fontawesome-free/svgs/solid/magnifying-glass-chart.svg";
import lineIcon from "@fortawesome/fontawesome-free/svgs/solid/slash.svg";
import rectIcon from "@fortawesome/fontawesome-free/svgs/solid/square-full.svg";
import ellipseIcon from "@fortawesome/fontawesome-free/svgs/solid/circle.svg";
import roller from "@fortawesome/fontawesome-free/svgs/solid/paint-roller.svg";
import stairs from "@fortawesome/fontawesome-free/svgs/solid/stairs.svg";
import jump from "@fortawesome/fontawesome-free/svgs/solid/arrow-up-right-from-square.svg";
import pointer from "@fortawesome/fontawesome-free/svgs/solid/arrow-pointer.svg";
import resize from "@fortawesome/fontawesome-free/svgs/solid/up-right-and-down-left-from-center.svg";
import center from "@fortawesome/fontawesome-free/svgs/solid/arrows-to-dot.svg";

import pause from "@fortawesome/fontawesome-free/svgs/solid/pause.svg";
import chart from "@fortawesome/fontawesome-free/svgs/solid/chart-line.svg";
import bolt from "@fortawesome/fontawesome-free/svgs/solid/bolt.svg";
import volume from "@fortawesome/fontawesome-free/svgs/solid/volume-high.svg";
import person from "@fortawesome/fontawesome-free/svgs/solid/person.svg";
import route from "@fortawesome/fontawesome-free/svgs/solid/route.svg";
import orbit from "@fortawesome/fontawesome-free/svgs/solid/arrows-spin.svg";
import list from "@fortawesome/fontawesome-free/svgs/solid/list.svg";
import branch from "@fortawesome/fontawesome-free/svgs/solid/code-branch.svg";
import timeline from "@fortawesome/fontawesome-free/svgs/solid/timeline.svg";
import hourglass from "@fortawesome/fontawesome-free/svgs/solid/hourglass-half.svg";
import shuffle from "@fortawesome/fontawesome-free/svgs/solid/shuffle.svg";
import bezier from "@fortawesome/fontawesome-free/svgs/solid/bezier-curve.svg";
import compass from "@fortawesome/fontawesome-free/svgs/solid/compass.svg";
import ban from "@fortawesome/fontawesome-free/svgs/solid/ban.svg";
import arrow from "@fortawesome/fontawesome-free/svgs/solid/location-arrow.svg";
import fire from "@fortawesome/fontawesome-free/svgs/solid/fire.svg";
import snow from "@fortawesome/fontawesome-free/svgs/solid/snowflake.svg";
import variable from "@fortawesome/fontawesome-free/svgs/solid/square-root-variable.svg";
import message from "@fortawesome/fontawesome-free/svgs/solid/message.svg";
import gauge from "@fortawesome/fontawesome-free/svgs/solid/gauge.svg";
import rotate from "@fortawesome/fontawesome-free/svgs/solid/rotate.svg";
import warning from "@fortawesome/fontawesome-free/svgs/solid/triangle-exclamation.svg";
import vest from "@fortawesome/fontawesome-free/svgs/solid/vest.svg";
import flag from "@fortawesome/fontawesome-free/svgs/solid/flag.svg";
import rainbow from "@fortawesome/fontawesome-free/svgs/solid/rainbow.svg";
import paste from "@fortawesome/fontawesome-free/svgs/solid/paste.svg";
import expand from "@fortawesome/fontawesome-free/svgs/solid/expand.svg";
import pivot from "@fortawesome/fontawesome-free/svgs/solid/circle-dot.svg";
import gradle from "./gradle.svg";
import { L } from "./i18n";

export const svgs = {
    plus, minus, zip: zipIcon, folder, gear, trash, pen, eraser, fill, picker, undo, redo, check,
    brush, layers, sliders, eye, eyeOff, clone, up, down, mask, clip, filter, palette, addLayer,
    ghost, play, stop, left, right, chevronLeft, chevronRight, chevronDown, fileImport, fileExport, save,
    wave, sun, moon, spray, film, overlap, image, cube, selRect, selEllipse, lasso, wand: magic, invert: invertIcon, move, flipH, grid, uvMap, crosshairs, home,
    xmark, swap, outline, flipV, copy, folderClosed, mesh, lightbulb, burst, terminal, clock,
    code, atom, wind, droplet, repeat, ruler, search, box, dice, chessBoard, grip, thumbtack, scan,
    line: lineIcon, rect: rectIcon, ellipse: ellipseIcon, roller, stairs, jump, smudge, pointer, resize, center,
    pause, chart, bolt, volume, person, route, orbit, list, branch, timeline, hourglass, shuffle, bezier, compass, ban, arrow, fire, snow, variable, message, gauge, rotate, warning, vest, flag,
    images, shirt, file, fileCode, fileImage, fileAudio, live, rainbow, gradle, paste, expand, pivot
};

export type IconName = keyof typeof svgs;

const nameBySvg = new Map<string, string>();

function svgKey(svg: string) {
    return svg.trim().replace(/^<svg\s+style="[^"]*"/, "<svg").replace(/style="fill:\s*var\(--[A-Za-z]+\)"/g, 'fill="currentColor"').replace(/\s+/g, " ");
}

function iconName(svg: string) {
    if (!nameBySvg.size) for (const [k, v] of Object.entries(svgs)) if (!nameBySvg.has(svgKey(v))) nameBySvg.set(svgKey(v), k);
    return nameBySvg.get(svgKey(svg)) ?? "";
}

function useOverride(name: string) {
    const icons = api().icons;
    return useSyncExternalStore(icons.subscribe, () => name ? icons.get(name)?.url ?? "" : "") ? icons.get(name) : null;
}

export function SvgIcon({ svg, size = 14, color = "var(--primaryText)" }: { svg: string, size?: number, color?: string }) {
    const o = useOverride(iconName(svg));
    if (o) {
        const s = Math.max(1, Math.round(size / Math.max(o.w, o.h)));
        return <img src={o.url} data-icon-override width={o.w * s} height={o.h * s} draggable={false} style={{ display: "block", imageRendering: "pixelated", flexShrink: 0 }} />;
    }
    const html = svg.trim().startsWith("<svg")
        ? svg.replace("<svg ", `<svg width="${size}" height="${size}" style="display:block;fill:${color}" `)
        : `<img src="${svg.replace(/"/g, "&quot;")}" width="${size}" height="${size}" style="display:block;image-rendering:pixelated" />`;
    return <span style={{ display: "flex" }} dangerouslySetInnerHTML={{ __html: html }} />;
}

const brightCache = new Map<string, Map<string, string>>();

export function bright(svg: string) {
    const color = getComputedStyle(document.documentElement).getPropertyValue("--stressText").trim() || "#fff";
    let byColor = brightCache.get(color);
    if (!byColor) brightCache.set(color, byColor = new Map());
    let hit = byColor.get(svg);
    if (!hit) byColor.set(svg, hit = svg.replace("<svg ", `<svg style="color:${color};fill:${color}" `));
    return hit;
}

export function Icon({ name, size = 14, color = "var(--primaryText)" }: { name: IconName, size?: number, color?: string }) {
    return <SvgIcon svg={svgs[name]} size={size} color={color} />;
}

export function CloseCorner({ onClick, data }: { onClick: () => void, data?: string }) {
    return (
        <div style={{ position: "absolute", top: 0, right: 0, zIndex: 1 }}>
            <IconButton name="xmark" title={L("Close")} size={11} onClick={onClick} data={data} />
        </div>
    );
}

export function IconButton({ name, svg, title, on, disabled, danger, onClick, size = 13, data }: {
    name?: IconName,
    svg?: string,
    title?: string,
    on?: boolean,
    disabled?: boolean,
    danger?: boolean,
    onClick?: () => void,
    size?: number,
    data?: string
}) {
    return (
        <div title={title} data-action={data} onClick={disabled ? undefined : onClick}
            style={{
                width: 28,
                height: 28,
                flexShrink: 0,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                opacity: disabled ? .35 : 1,
                backgroundColor: on ? "var(--glass-subsub)" : "transparent",
                boxShadow: on ? "inset 0 -2px 0 var(--chosenWindowButtonBackground)" : "none",
                transition: "all .15s"
            }}>
            <SvgIcon svg={svg ?? svgs[name ?? "plus"]} size={size} color={danger ? "var(--danger)" : on ? "var(--stressText)" : "var(--darkText)"} />
        </div>
    );
}
