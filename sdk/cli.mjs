#!/usr/bin/env node
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync, cpSync, rmSync, readdirSync, statSync } from "node:fs";
import { deflateRawSync } from "node:zlib";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { validateManifest, validateLocale, SDK_VERSION, PERMISSIONS } from "./shared.mjs";

const SDK_DIR = dirname(fileURLToPath(import.meta.url));
const APP_ID = "VMRM";

const REACT_EXPORTS = [
    "Children", "Component", "Fragment", "Profiler", "PureComponent", "StrictMode", "Suspense",
    "cloneElement", "createContext", "createElement", "createRef", "forwardRef", "isValidElement",
    "lazy", "memo", "startTransition", "use", "useActionState", "useCallback", "useContext",
    "useDebugValue", "useDeferredValue", "useEffect", "useId", "useImperativeHandle",
    "useInsertionEffect", "useLayoutEffect", "useMemo", "useOptimistic", "useReducer", "useRef",
    "useState", "useSyncExternalStore", "useTransition", "version"
];

const VIRTUAL = {
    "react": `const R = globalThis.__VMRM__.React; export default R; export const { ${REACT_EXPORTS.join(", ")} } = R;`,
    "react/jsx-runtime": `const J = globalThis.__VMRM__.jsxRuntime; export const jsx = J.jsx, jsxs = J.jsxs, Fragment = J.Fragment;`,
    "react/jsx-dev-runtime": `const J = globalThis.__VMRM__.jsxRuntime; export const jsxDEV = (t, p, k) => J.jsx(t, p, k), Fragment = J.Fragment;`,
    "react-dom": `const D = globalThis.__VMRM__.ReactDOM; export default D; export const { createPortal, flushSync } = D;`,
    "vmrm-sdk": `export const SDK_VERSION = ${SDK_VERSION}; export const definePlugin = p => p;`
};

function fail(message) {
    console.error("vmrm-plugin: " + message);
    process.exit(1);
}

function loadEsbuild(dir) {
    for (const base of [dir, process.cwd(), SDK_DIR]) {
        try {
            return createRequire(join(base, "package.json"))("esbuild");
        } catch { }
    }
    fail("esbuild not found. Run: npm i -D esbuild");
}

function readManifest(dir) {
    const file = join(dir, "manifest.json");
    if (!existsSync(file)) fail("manifest.json not found in " + dir);
    let manifest;
    try {
        manifest = JSON.parse(readFileSync(file, "utf8"));
    } catch (e) {
        fail("manifest.json: " + e.message);
    }
    const errors = validateManifest(manifest);
    if (errors.length) fail("manifest.json:\n  " + errors.join("\n  "));
    return manifest;
}

function findEntry(dir) {
    const pkgFile = join(dir, "package.json");
    if (existsSync(pkgFile)) {
        const pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
        if (pkg.vmrm?.entry) return join(dir, pkg.vmrm.entry);
    }
    for (const name of ["src/index.tsx", "src/index.ts", "index.tsx", "index.ts", "src/index.js", "index.js"]) {
        if (existsSync(join(dir, name))) return join(dir, name);
    }
    fail("entry not found (src/index.tsx)");
}

const virtualPlugin = {
    name: "vmrm-virtual",
    setup(build) {
        build.onResolve({ filter: /^(react|react\/jsx-runtime|react\/jsx-dev-runtime|react-dom|vmrm-sdk)$/ }, args => ({ path: args.path, namespace: "vmrm" }));
        build.onLoad({ filter: /.*/, namespace: "vmrm" }, args => ({ contents: VIRTUAL[args.path], loader: "js" }));
    }
};

function options(dir, manifest) {
    return {
        entryPoints: [findEntry(dir)],
        outfile: join(dir, "dist", manifest.main),
        bundle: true,
        format: "esm",
        platform: "browser",
        target: "es2022",
        jsx: "automatic",
        loader: { ".svg": "text", ".png": "dataurl", ".vmbrush": "json", ".vmbrushpack": "json", ".java": "text" },
        logLevel: "warning",
        plugins: [virtualPlugin]
    };
}

function copyStatic(dir, manifest) {
    const out = join(dir, "dist");
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "manifest.json"), JSON.stringify(manifest, null, 2));
    if (manifest.icon) {
        const icon = join(dir, manifest.icon);
        if (!existsSync(icon)) fail("icon not found: " + manifest.icon);
        mkdirSync(dirname(join(out, manifest.icon)), { recursive: true });
        cpSync(icon, join(out, manifest.icon));
    }
    if (manifest.page) {
        const page = join(dir, manifest.page);
        if (!existsSync(page)) fail("page not found: " + manifest.page);
        mkdirSync(dirname(join(out, manifest.page)), { recursive: true });
        cpSync(page, join(out, manifest.page));
    }
    for (const [lang, rel] of Object.entries(manifest.locales ?? {})) {
        const file = join(dir, rel);
        if (!existsSync(file)) fail("locale not found: " + rel);
        let parsed;
        try {
            parsed = JSON.parse(readFileSync(file, "utf8"));
        } catch (e) {
            fail("locale " + lang + ": " + e.message);
        }
        const bad = validateLocale(parsed);
        if (bad) fail("locale " + lang + " " + bad);
        mkdirSync(dirname(join(out, rel)), { recursive: true });
        writeFileSync(join(out, rel), JSON.stringify(parsed, null, 2));
    }
}

function pluginsDir() {
    if (process.env.VMRM_PLUGINS_DIR) return process.env.VMRM_PLUGINS_DIR;
    if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), APP_ID, "plugins");
    if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", APP_ID, "plugins");
    return join(process.env.XDG_DATA_HOME ?? join(homedir(), ".local", "share"), APP_ID, "plugins");
}

function install(dir, manifest) {
    const target = join(pluginsDir(), manifest.id);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(target, { recursive: true });
    cpSync(join(dir, "dist"), target, { recursive: true });
    console.log("installed " + manifest.id + " -> " + target);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

function crc32(buf) {
    let c = 0xffffffff;
    for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

function listFiles(root, sub = "") {
    return readdirSync(join(root, sub)).flatMap(name => {
        const rel = sub ? sub + "/" + name : name;
        return statSync(join(root, rel)).isDirectory() ? listFiles(root, rel) : [rel];
    });
}

function zipFiles(root) {
    const locals = [], centrals = [];
    let offset = 0;
    for (const rel of listFiles(root).sort()) {
        const data = readFileSync(join(root, rel));
        const packed = deflateRawSync(data, { level: 9 });
        const name = Buffer.from(rel, "utf8");
        const crc = crc32(data);
        const head = Buffer.alloc(30);
        head.writeUInt32LE(0x04034b50, 0);
        head.writeUInt16LE(20, 4);
        head.writeUInt16LE(0x0800, 6);
        head.writeUInt16LE(8, 8);
        head.writeUInt16LE(0, 10);
        head.writeUInt16LE(0x21, 12);
        head.writeUInt32LE(crc, 14);
        head.writeUInt32LE(packed.length, 18);
        head.writeUInt32LE(data.length, 22);
        head.writeUInt16LE(name.length, 26);
        head.writeUInt16LE(0, 28);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0);
        central.writeUInt16LE(20, 4);
        central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0x0800, 8);
        central.writeUInt16LE(8, 10);
        central.writeUInt16LE(0, 12);
        central.writeUInt16LE(0x21, 14);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(packed.length, 20);
        central.writeUInt32LE(data.length, 24);
        central.writeUInt16LE(name.length, 28);
        central.writeUInt32LE(offset, 42);
        locals.push(head, name, packed);
        centrals.push(central, name);
        offset += head.length + name.length + packed.length;
    }
    const dirSize = centrals.reduce((n, b) => n + b.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(centrals.length / 2, 8);
    end.writeUInt16LE(centrals.length / 2, 10);
    end.writeUInt32LE(dirSize, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, ...centrals, end]);
}

function pack(dir, manifest) {
    const file = join(dir, manifest.id + "-" + manifest.version + ".vmrmplugin");
    writeFileSync(file, zipFiles(join(dir, "dist")));
    console.log("packed " + file);
}

async function build(dir) {
    const manifest = readManifest(dir);
    const esbuild = loadEsbuild(dir);
    rmSync(join(dir, "dist"), { recursive: true, force: true });
    await esbuild.build(options(dir, manifest));
    copyStatic(dir, manifest);
    console.log("built " + manifest.id + "@" + manifest.version);
    return manifest;
}

async function dev(dir) {
    const manifest = readManifest(dir);
    const esbuild = loadEsbuild(dir);
    const opts = options(dir, manifest);
    opts.plugins = [...opts.plugins, {
        name: "vmrm-install",
        setup(b) {
            b.onEnd(r => {
                if (r.errors.length) return;
                copyStatic(dir, manifest);
                install(dir, manifest);
            });
        }
    }];
    const ctx = await esbuild.context(opts);
    await ctx.watch();
    console.log("watching " + manifest.id + " (reload plugins in VMRM after each build)");
}

function scaffold(dir, id) {
    if (existsSync(join(dir, "manifest.json"))) fail("manifest.json already exists in " + dir);
    id = id ?? dir.split(/[\\/]/).filter(Boolean).pop().toLowerCase().replace(/[^a-z0-9._-]/g, "-");
    const manifest = {
        id,
        name: id,
        version: "0.1.0",
        sdk: SDK_VERSION,
        main: "main.js",
        page: "README.md",
        permissions: ["registerThemes"]
    };
    const errors = validateManifest(manifest);
    if (errors.length) fail("id: " + errors.join(", "));
    const sdkRel = relative(dir, SDK_DIR).replaceAll("\\", "/") || ".";
    const files = {
        "manifest.json": JSON.stringify(manifest, null, 2) + "\n",
        "package.json": JSON.stringify({
            name: id,
            version: "0.1.0",
            private: true,
            type: "module",
            scripts: {
                build: "vmrm-plugin build",
                deploy: "vmrm-plugin install",
                pack: "vmrm-plugin pack",
                dev: "vmrm-plugin dev"
            },
            devDependencies: {
                "vmrm-sdk": "file:" + sdkRel,
                "esbuild": "^0.27.0",
                "@types/react": "^19.1.8",
                "typescript": "~5.8.3"
            }
        }, null, 2) + "\n",
        "tsconfig.json": JSON.stringify({
            compilerOptions: {
                target: "ES2022",
                module: "ESNext",
                moduleResolution: "bundler",
                jsx: "react-jsx",
                strict: true,
                noEmit: true,
                skipLibCheck: true
            },
            include: ["src"]
        }, null, 2) + "\n",
        ".gitignore": "node_modules\ndist\n*.vmrmplugin\n",
        "README.md": "# " + id + "\n",
        "src/index.tsx": [
            `import { definePlugin } from "vmrm-sdk";`,
            ``,
            `export default definePlugin({`,
            `    registerEvents(bus) {`,
            `        bus.on("addThemes", ({ context }) => {`,
            `            context.register({`,
            `                id: "main",`,
            `                name: "${id}",`,
            `                properties: {`,
            `                    primaryBackground: "#1e1e24",`,
            `                    accent: "#e0a030"`,
            `                }`,
            `            });`,
            `        });`,
            `    }`,
            `});`,
            ``
        ].join("\n")
    };
    for (const [name, content] of Object.entries(files)) {
        const file = join(dir, name);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, content);
    }
    console.log("created " + id + " in " + dir + "\nnext: cd " + dir + " && npm install && npm run deploy");
}

const USAGE = `vmrm-plugin <command> [dir]

  new <dir> [id]   create a plugin project
  build [dir]      build into dir/dist
  install [dir]    build and copy into the VMRM plugins folder
  pack [dir]       build into dir/<id>-<version>.vmrmplugin (drop it on VMRM's Plugins page)
  dev [dir]        rebuild and install on every change
  where            print the VMRM plugins folder

permissions: ${PERMISSIONS.join(", ")}`;

const [command, arg, arg2] = process.argv.slice(2);
const dir = resolve(arg ?? ".");

switch (command) {
    case "new": scaffold(dir, arg2); break;
    case "build": await build(dir); break;
    case "install": install(dir, await build(dir)); break;
    case "pack": pack(dir, await build(dir)); break;
    case "dev": await dev(dir); break;
    case "where": console.log(pluginsDir()); break;
    default: console.log(USAGE); process.exit(command ? 1 : 0);
}
