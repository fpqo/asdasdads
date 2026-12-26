import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import { fileURLToPath } from "url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const dry = args.includes("--dry");
const from = args.find(a => !a.startsWith("--")) ?? process.env.VMRM_ICONS ?? path.join(process.env.APPDATA ?? "", "VMRM", "icons");
const to = path.join(root, "src", "assets", "pixel-icons");
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function pngs(dir) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir, { withFileTypes: true })
        .filter(e => e.isFile() && /^[A-Za-z0-9_.-]+\.png$/.test(e.name))
        .map(e => e.name);
}

function valid(bytes) {
    return bytes.length <= 256 * 1024 && SIGNATURE.every((v, i) => bytes[i] === v);
}

console.log(`icons: ${from}`);
console.log(`into:  ${to}`);
const names = pngs(from);
if (!names.length) console.log("No drawn icons found. Building with the bundled icons only.");
let added = 0, changed = 0, same = 0, bad = 0;
for (const name of names) {
    const bytes = fs.readFileSync(path.join(from, name));
    if (!valid(bytes)) {
        bad++;
        console.log(`  skip ${name} (not a PNG or over 256KB)`);
        continue;
    }
    const target = path.join(to, name);
    const old = fs.existsSync(target) ? fs.readFileSync(target) : null;
    if (old && old.equals(bytes)) {
        same++;
        continue;
    }
    if (old) changed++;
    else added++;
    console.log(`  ${old ? "update" : "add   "} ${name}`);
    if (!dry) fs.writeFileSync(target, bytes);
}
console.log(`added ${added}, updated ${changed}, unchanged ${same}${bad ? `, skipped ${bad}` : ""}${dry ? " (dry run)" : ""}`);
if (dry) process.exit(0);

console.log("\nnpx tauri build\n");
const run = spawnSync("npx tauri build", { cwd: root, stdio: "inherit", shell: true });
if (run.status !== 0) {
    console.log(`\nBuild failed (exit ${run.status}).`);
    process.exit(run.status ?? 1);
}
const bundle = path.join(root, "src-tauri", "target", "release", "bundle", "nsis");
const exe = fs.existsSync(bundle)
    ? fs.readdirSync(bundle).filter(n => n.endsWith("-setup.exe")).map(n => path.join(bundle, n)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
    : null;
console.log(exe ? `\nInstaller: ${exe}` : "\nThe installer was not found.");
if (exe && process.platform === "win32") spawnSync("explorer", [`/select,${exe}`]);
