import type { ComponentType, CSSProperties, SVGProps } from "react";
import Plus from "@fortawesome/fontawesome-free/svgs/solid/plus.svg?react";
import FolderOpen from "@fortawesome/fontawesome-free/svgs/solid/folder-open.svg?react";
import Folder from "@fortawesome/fontawesome-free/svgs/solid/folder.svg?react";
import PuzzlePiece from "@fortawesome/fontawesome-free/svgs/solid/puzzle-piece.svg?react";
import Gear from "@fortawesome/fontawesome-free/svgs/solid/gear.svg?react";
import RotateRight from "@fortawesome/fontawesome-free/svgs/solid/rotate-right.svg?react";
import Trash from "@fortawesome/fontawesome-free/svgs/solid/trash.svg?react";
import Warning from "@fortawesome/fontawesome-free/svgs/solid/triangle-exclamation.svg?react";
import Lock from "@fortawesome/fontawesome-free/svgs/solid/lock.svg?react";
import Check from "@fortawesome/fontawesome-free/svgs/solid/check.svg?react";
import ArrowLeft from "@fortawesome/fontawesome-free/svgs/solid/arrow-left.svg?react";
import FileImport from "@fortawesome/fontawesome-free/svgs/solid/file-import.svg?react";
import Palette from "@fortawesome/fontawesome-free/svgs/solid/palette.svg?react";
import ChevronRight from "@fortawesome/fontawesome-free/svgs/solid/chevron-right.svg?react";
import ChevronDown from "@fortawesome/fontawesome-free/svgs/solid/chevron-down.svg?react";
import Xmark from "@fortawesome/fontawesome-free/svgs/solid/xmark.svg?react";
import File from "@fortawesome/fontawesome-free/svgs/solid/file.svg?react";
import FolderClosed from "@fortawesome/fontawesome-free/svgs/solid/folder-closed.svg?react";
import PopOut from "@fortawesome/fontawesome-free/svgs/solid/up-right-from-square.svg?react";
import FontAwesome from "@fortawesome/fontawesome-free/svgs/brands/font-awesome.svg?react";
import Copy from "@fortawesome/fontawesome-free/svgs/solid/copy.svg?react";
import Search from "@fortawesome/fontawesome-free/svgs/solid/magnifying-glass.svg?react";
import Eye from "@fortawesome/fontawesome-free/svgs/solid/eye.svg?react";
import ToggleOn from "@fortawesome/fontawesome-free/svgs/solid/toggle-on.svg?react";
import HandFist from "@fortawesome/fontawesome-free/svgs/solid/hand-back-fist.svg?react";
import ToggleOnRaw from "@fortawesome/fontawesome-free/svgs/solid/toggle-on.svg?raw";
import HandFistRaw from "@fortawesome/fontawesome-free/svgs/solid/hand-back-fist.svg?raw";
import CircleArrowDown from "@fortawesome/fontawesome-free/svgs/solid/circle-arrow-down.svg?react";
import CircleArrowDownRaw from "@fortawesome/fontawesome-free/svgs/solid/circle-arrow-down.svg?raw";
import SearchRaw from "@fortawesome/fontawesome-free/svgs/solid/magnifying-glass.svg?raw";
import EyeRaw from "@fortawesome/fontawesome-free/svgs/solid/eye.svg?raw";
import CopyRaw from "@fortawesome/fontawesome-free/svgs/solid/copy.svg?raw";
import Pen from "@fortawesome/fontawesome-free/svgs/solid/pen.svg?react";
import FileExport from "@fortawesome/fontawesome-free/svgs/solid/file-export.svg?react";
import FileExportRaw from "@fortawesome/fontawesome-free/svgs/solid/file-export.svg?raw";
import SortDown from "@fortawesome/fontawesome-free/svgs/solid/arrow-down-wide-short.svg?react";
import SortDownRaw from "@fortawesome/fontawesome-free/svgs/solid/arrow-down-wide-short.svg?raw";
import SortUp from "@fortawesome/fontawesome-free/svgs/solid/arrow-up-wide-short.svg?react";
import SortUpRaw from "@fortawesome/fontawesome-free/svgs/solid/arrow-up-wide-short.svg?raw";
import PenRaw from "@fortawesome/fontawesome-free/svgs/solid/pen.svg?raw";
import FloppyDisk from "@fortawesome/fontawesome-free/svgs/solid/floppy-disk.svg?react";
import FloppyDiskRaw from "@fortawesome/fontawesome-free/svgs/solid/floppy-disk.svg?raw";

import PlusRaw from "@fortawesome/fontawesome-free/svgs/solid/plus.svg?raw";
import FolderOpenRaw from "@fortawesome/fontawesome-free/svgs/solid/folder-open.svg?raw";
import FolderRaw from "@fortawesome/fontawesome-free/svgs/solid/folder.svg?raw";
import PuzzlePieceRaw from "@fortawesome/fontawesome-free/svgs/solid/puzzle-piece.svg?raw";
import GearRaw from "@fortawesome/fontawesome-free/svgs/solid/gear.svg?raw";
import RotateRightRaw from "@fortawesome/fontawesome-free/svgs/solid/rotate-right.svg?raw";
import TrashRaw from "@fortawesome/fontawesome-free/svgs/solid/trash.svg?raw";
import WarningRaw from "@fortawesome/fontawesome-free/svgs/solid/triangle-exclamation.svg?raw";
import LockRaw from "@fortawesome/fontawesome-free/svgs/solid/lock.svg?raw";
import CheckRaw from "@fortawesome/fontawesome-free/svgs/solid/check.svg?raw";
import ArrowLeftRaw from "@fortawesome/fontawesome-free/svgs/solid/arrow-left.svg?raw";
import FileImportRaw from "@fortawesome/fontawesome-free/svgs/solid/file-import.svg?raw";
import PaletteRaw from "@fortawesome/fontawesome-free/svgs/solid/palette.svg?raw";
import ChevronRightRaw from "@fortawesome/fontawesome-free/svgs/solid/chevron-right.svg?raw";
import ChevronDownRaw from "@fortawesome/fontawesome-free/svgs/solid/chevron-down.svg?raw";
import XmarkRaw from "@fortawesome/fontawesome-free/svgs/solid/xmark.svg?raw";
import FileRaw from "@fortawesome/fontawesome-free/svgs/solid/file.svg?raw";
import FolderClosedRaw from "@fortawesome/fontawesome-free/svgs/solid/folder-closed.svg?raw";
import PopOutRaw from "@fortawesome/fontawesome-free/svgs/solid/up-right-from-square.svg?raw";
import Ellipsis from "@fortawesome/fontawesome-free/svgs/solid/ellipsis.svg?react";
import EllipsisRaw from "@fortawesome/fontawesome-free/svgs/solid/ellipsis.svg?raw";
import TableColumns from "@fortawesome/fontawesome-free/svgs/solid/table-columns.svg?react";
import TableColumnsRaw from "@fortawesome/fontawesome-free/svgs/solid/table-columns.svg?raw";
import ImageIcon from "@fortawesome/fontawesome-free/svgs/solid/image.svg?react";
import ImageIconRaw from "@fortawesome/fontawesome-free/svgs/solid/image.svg?raw";
import ArrowUp from "@fortawesome/fontawesome-free/svgs/solid/arrow-up.svg?react";
import ArrowUpRaw from "@fortawesome/fontawesome-free/svgs/solid/arrow-up.svg?raw";
import ArrowDown from "@fortawesome/fontawesome-free/svgs/solid/arrow-down.svg?react";
import ArrowDownRaw from "@fortawesome/fontawesome-free/svgs/solid/arrow-down.svg?raw";
import EyeSlash from "@fortawesome/fontawesome-free/svgs/solid/eye-slash.svg?react";
import EyeSlashRaw from "@fortawesome/fontawesome-free/svgs/solid/eye-slash.svg?raw";
import FontIcon from "@fortawesome/fontawesome-free/svgs/solid/font.svg?react";
import FontIconRaw from "@fortawesome/fontawesome-free/svgs/solid/font.svg?raw";
import CodeIcon from "@fortawesome/fontawesome-free/svgs/solid/code.svg?react";
import CodeIconRaw from "@fortawesome/fontawesome-free/svgs/solid/code.svg?raw";
import FillDrip from "@fortawesome/fontawesome-free/svgs/solid/fill-drip.svg?react";
import FillDripRaw from "@fortawesome/fontawesome-free/svgs/solid/fill-drip.svg?raw";
import Thumbtack from "@fortawesome/fontawesome-free/svgs/solid/thumbtack.svg?react";
import ThumbtackRaw from "@fortawesome/fontawesome-free/svgs/solid/thumbtack.svg?raw";
import { useStore } from "../system/store";
import { iconOverrides, overrideSize } from "../system/icons";

type SvgComponent = ComponentType<SVGProps<SVGSVGElement>>;
type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function make(Svg: SvgComponent, name?: string) {
    return function Icon({ size = 16, style, ...rest }: IconProps) {
        const o = useStore(iconOverrides)[name ?? ""];
        if (o) return <img src={o.url} data-icon-override {...overrideSize(o, size)} draggable={false} aria-hidden style={{ display: "block", flexShrink: 0, imageRendering: "pixelated", ...(style as CSSProperties) }} />;
        return <Svg width={size} height={size} style={{ display: "block", flexShrink: 0, ...style }} aria-hidden {...rest} />;
    };
}

export const Icons = {
    plus: make(Plus, "plus"),
    folderOpen: make(FolderOpen, "folder"),
    folder: make(Folder, "folderFill"),
    plugin: make(PuzzlePiece, "plugin"),
    gear: make(Gear, "gear"),
    reload: make(RotateRight, "reload"),
    trash: make(Trash, "trash"),
    warning: make(Warning, "warning"),
    lock: make(Lock, "lock"),
    check: make(Check, "check"),
    back: make(ArrowLeft, "back"),
    import: make(FileImport, "fileImport"),
    palette: make(Palette, "palette"),
    chevronRight: make(ChevronRight, "chevronRight"),
    chevronDown: make(ChevronDown, "chevronDown"),
    close: make(Xmark, "xmark"),
    file: make(File, "file"),
    folderClosed: make(FolderClosed, "folderClosed"),
    popOut: make(PopOut, "popOut"),
    copy: make(Copy, "copy"),
    search: make(Search, "search"),
    eye: make(Eye, "eye"),
    toggle: make(ToggleOn, "keyToggle"),
    hold: make(HandFist, "keyHold"),
    update: make(CircleArrowDown, "update"),
    pen: make(Pen, "pen"),
    export: make(FileExport, "fileExport"),
    save: make(FloppyDisk, "save"),
    ellipsis: make(Ellipsis, "ellipsis"),
    columns: make(TableColumns, "split"),
    image: make(ImageIcon, "themeImage"),
    up: make(ArrowUp, "moveUp"),
    down: make(ArrowDown, "moveDown"),
    eyeSlash: make(EyeSlash, "eyeSlash"),
    font: make(FontIcon, "font"),
    code: make(CodeIcon, "code"),
    fill: make(FillDrip, "fill"),
    pin: make(Thumbtack, "pin"),
    sortDown: make(SortDown, "sortDown"),
    sortUp: make(SortUp, "sortUp"),
    fontAwesome: make(FontAwesome)
};

export const hostIconSvgs: Record<string, string> = {
    plus: PlusRaw,
    folder: FolderOpenRaw,
    folderFill: FolderRaw,
    plugin: PuzzlePieceRaw,
    gear: GearRaw,
    reload: RotateRightRaw,
    trash: TrashRaw,
    warning: WarningRaw,
    lock: LockRaw,
    check: CheckRaw,
    back: ArrowLeftRaw,
    fileImport: FileImportRaw,
    palette: PaletteRaw,
    chevronRight: ChevronRightRaw,
    chevronDown: ChevronDownRaw,
    xmark: XmarkRaw,
    file: FileRaw,
    folderClosed: FolderClosedRaw,
    popOut: PopOutRaw,
    copy: CopyRaw,
    search: SearchRaw,
    eye: EyeRaw,
    keyToggle: ToggleOnRaw,
    keyHold: HandFistRaw,
    update: CircleArrowDownRaw,
    pen: PenRaw,
    fileExport: FileExportRaw,
    save: FloppyDiskRaw,
    ellipsis: EllipsisRaw,
    split: TableColumnsRaw,
    sortDown: SortDownRaw,
    sortUp: SortUpRaw,
    themeImage: ImageIconRaw,
    moveUp: ArrowUpRaw,
    moveDown: ArrowDownRaw,
    eyeSlash: EyeSlashRaw,
    font: FontIconRaw,
    code: CodeIconRaw,
    fill: FillDripRaw,
    pin: ThumbtackRaw
};
