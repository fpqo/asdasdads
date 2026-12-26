declare module "*.svg" {
    const text: string;
    export default text;
}

declare module "*.vmbrush" {
    const brush: import("./vmrm").BrushFile;
    export default brush;
}

declare module "*.vmbrushpack" {
    const bundle: import("./vmrm").BrushBundle;
    export default bundle;
}

declare module "*.png" {
    const dataUrl: string;
    export default dataUrl;
}

declare module "*.java" {
    const source: string;
    export default source;
}
