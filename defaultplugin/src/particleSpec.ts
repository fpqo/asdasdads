import { emit as emitExpr, constant, parse, check, type Lang, usesMth } from "./molang";
import { runtimeFiles, type FxGen } from "./fxExport";
import type { CodeTarget } from "./codeTarget";
import { atLeast } from "./versions";
import { classMap, renameClasses } from "./javaTemplate";
import { toYarn, yarnFileClass, yarnTable } from "./yarnNames";
import { legacyGenerate, legacyHooks } from "./legacySpec";

export type Ex = string;
export type V3x = [Ex, Ex, Ex];
export type SpecShape = "point" | "sphere" | "box" | "disc";
export type SpecAxis = "x" | "y" | "z";
export type Stop = { t: number, color: string, alpha: number };

export type SpecEntry = {
    kind: "spec", id: string, name: string,
    rateMode: "instant" | "steady", rate: Ex, lifetime: Ex, loop: boolean,
    shape: SpecShape, offset: V3x, radius: Ex, box: V3x, axis: SpecAxis, surface: boolean,
    direction: "outwards" | "inwards" | "custom", dir: V3x, speed: Ex,
    life: Ex, accel: V3x, drag: Ex, rotation: Ex, spin: Ex, size: Ex,
    colorMode: "constant" | "gradient" | "expression", color: string, alpha: number, gradient: Stop[], rgba: [Ex, Ex, Ex, Ex],
    textures: string[], frames: "random" | "age",
    collide: boolean, expire: boolean, translucent: boolean, glow: boolean
};

export const EMITTER_VARS = ["emitter_age", "emitter_lifetime", "emitter_random_1", "emitter_random_2", "emitter_random_3", "emitter_random_4"];
export const PARTICLE_VARS = ["particle_age", "particle_lifetime", "particle_random_1", "particle_random_2", "particle_random_3", "particle_random_4"];
export const SPEC_SHAPES: SpecShape[] = ["point", "sphere", "box", "disc"];

export function newSpec(id: string, name: string, texture: string | null): SpecEntry {
    return {
        kind: "spec", id, name,
        rateMode: "steady", rate: "20", lifetime: "2", loop: true,
        shape: "sphere", offset: ["0", "0", "0"], radius: "0.3", box: ["0.5", "0.5", "0.5"], axis: "y", surface: false,
        direction: "outwards", dir: ["0", "1", "0"], speed: "1.5",
        life: "math.random(0.8, 1.4)", accel: ["0", "2", "0"], drag: "1", rotation: "math.random(0, 360)", spin: "90",
        size: "0.2 * (1 - v.particle_age / v.particle_lifetime)",
        colorMode: "gradient", color: "#ffd27a", alpha: 1,
        gradient: [{ t: 0, color: "#fff3b0", alpha: 1 }, { t: .5, color: "#ff8a2a", alpha: 1 }, { t: 1, color: "#7a1a10", alpha: 0 }],
        rgba: ["1", "1", "1", "1"],
        textures: texture ? [texture] : [], frames: "random",
        collide: false, expire: false, translucent: true, glow: true
    };
}

export type SpecField = { key: string, src: Ex, scope: "emitter" | "particle" };

export function specFields(s: SpecEntry): SpecField[] {
    const e = (key: string, src: Ex): SpecField => ({ key, src, scope: "emitter" });
    const p = (key: string, src: Ex): SpecField => ({ key, src, scope: "particle" });
    const out = [e("rate", s.rate), e("lifetime", s.lifetime), e("speed", s.speed), ...s.offset.map((v, i) => e("offset-" + i, v))];
    if (s.shape === "sphere" || s.shape === "disc") out.push(e("radius", s.radius));
    if (s.shape === "box") out.push(...s.box.map((v, i) => e("box-" + i, v)));
    if (s.direction === "custom") out.push(...s.dir.map((v, i) => e("dir-" + i, v)));
    out.push(p("life", s.life), ...s.accel.map((v, i) => p("accel-" + i, v)), p("drag", s.drag), p("rotation", s.rotation), p("spin", s.spin), p("size", s.size));
    if (s.colorMode === "expression") out.push(...s.rgba.map((v, i) => p("rgba-" + i, v)));
    return out;
}

export function specErrors(s: SpecEntry) {
    const out = new Map<string, string>();
    for (const f of specFields(s)) {
        const err = check(f.src, f.scope === "emitter" ? EMITTER_VARS : PARTICLE_VARS);
        if (err) out.set(f.key, err);
    }
    return out;
}

export function pascal(name: string) {
    const p = name.split(/[^a-zA-Z0-9]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join("");
    return /^[0-9]/.test(p) ? "P" + p : p || "Particle";
}

export function constName(name: string) {
    const c = name.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
    return /^[0-9]/.test(c) ? "P_" + c : c || "PARTICLE";
}

export function hexRgb(hex: string): [number, number, number] {
    const h = hex.replace("#", "");
    return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

export function sortedStops(stops: Stop[]) {
    return [...stops].sort((a, b) => a.t - b.t);
}

export type GenOptions = { lang: Lang, pkg: string, modid: string, target: CodeTarget, split?: boolean };
export type GenFile = { path: string, text: string };
export type HookLine = { path: string, text: string };

export const fmt = (v: number) => {
    const r = Math.round(v * 10000) / 10000;
    const s = String(Object.is(r, -0) ? 0 : r);
    return s.includes(".") ? s : s + ".0";
};

export class Code {
    lines: string[] = [];
    depth = 0;
    line(s = "") {
        this.lines.push(s ? "    ".repeat(this.depth) + s : "");
        return this;
    }
    open(s: string) { this.line(s + " {"); this.depth++; return this; }
    close(s = "}") { this.depth--; this.line(s); return this; }
    text() { return this.lines.join("\n") + "\n"; }
}

type G = GenOptions & { kt: boolean, at: (v: string) => boolean, fabric: boolean, neo: boolean, forge: boolean, quad: boolean };

function gen(o: GenOptions): G {
    const at = (v: string) => atLeast(o.target.mc, v);
    const api = o.target.api;
    return { ...o, kt: o.lang === "kotlin", at, fabric: api === "fabric", neo: api === "neoforge", forge: api === "forge", quad: at("1.21.9") };
}

function typeRef(g: G, k: string) {
    return g.fabric ? `ModParticles.${k}` : `ModParticles.${k}.get()`;
}

function lightName(g: G) {
    return g.at("26.1") ? "getLightCoords" : "getLightColor";
}

function providerParams(g: G) {
    const base = g.kt
        ? "type: SimpleParticleType, level: ClientLevel, x: Double, y: Double, z: Double, xd: Double, yd: Double, zd: Double"
        : "SimpleParticleType type, ClientLevel level, double x, double y, double z, double xd, double yd, double zd";
    if (!g.quad) return base;
    return base + (g.kt ? ", random: RandomSource" : ", RandomSource random");
}

function identifier(g: G) {
    return g.at("1.21.11") ? "Identifier" : "ResourceLocation";
}

function idCall(g: G, ns: string, path: string) {
    if (g.at("1.21")) return `${identifier(g)}.fromNamespaceAndPath(${ns}, ${path})`;
    return g.kt ? `ResourceLocation(${ns}, ${path})` : `new ResourceLocation(${ns}, ${path})`;
}

function lerpHelper(g: G, body: Code) {
    body.line();
    if (g.kt) {
        body.line("private fun lerp(t: Double, a: Double, b: Double): Double = a + (b - a) * t");
        return;
    }
    body.open("private static double lerp(double t, double a, double b)");
    body.line("return a + (b - a) * t;");
    body.close();
}

function exprCode(src: Ex, lang: Lang, ref: (n: string) => string) {
    const n = parse(src);
    const c = constant(n);
    if (c !== null) return { code: fmt(c), node: n };
    return { code: emitExpr(n, lang, ref), node: n };
}

function particleRef() {
    return (n: string) => {
        if (n === "particle_age") return "(age / 20.0)";
        if (n === "particle_lifetime") return "(lifetime / 20.0)";
        const m = n.match(/^particle_random_(\d)$/);
        return m ? "r" + m[1] : "0.0";
    };
}

function emitterRef() {
    return (n: string) => {
        if (n === "emitter_age") return "(age / 20.0)";
        if (n === "emitter_lifetime") return "(lifetime / 20.0)";
        const m = n.match(/^emitter_random_(\d)$/);
        return m ? "r" + m[1] : "0.0";
    };
}

function f(lang: Lang, e: string) {
    if (/^-?\d+(\.\d+)?$/.test(e)) return lang === "kotlin" ? e + "f" : e + "F";
    return lang === "kotlin" ? `(${e}).toFloat()` : `(float) (${e})`;
}

function decl(lang: Lang, name: string, e: string, mutable = false) {
    return lang === "kotlin" ? `${mutable ? "var" : "val"} ${name} = ${e}` : `double ${name} = ${e};`;
}

function stmt(lang: Lang, s: string) {
    return lang === "kotlin" ? s : s + ";";
}

function imports(lang: Lang, list: string[]) {
    return [...new Set(list)].sort().map(i => lang === "kotlin" ? `import ${i}` : `import ${i};`);
}

function header(c: Code, g: G, imp: string[]) {
    c.line(stmt(g.lang, `package ${g.pkg}`));
    c.line();
    imports(g.lang, imp).forEach(l => c.line(l));
    c.line();
}

function particleClass(s: SpecEntry, g: G): string {
    const { lang, kt } = g;
    const cls = pascal(s.name) + "Particle";
    const ref = particleRef();
    const mth = { used: false };
    const ex = (src: Ex) => {
        const r = exprCode(src, lang, ref);
        if (usesMth(r.node)) mth.used = true;
        return r.code;
    };
    const imp = [
        "net.minecraft.client.multiplayer.ClientLevel", "net.minecraft.client.particle.Particle", "net.minecraft.client.particle.ParticleProvider",
        "net.minecraft.client.particle.SpriteSet", "net.minecraft.core.particles.SimpleParticleType"
    ];
    if (g.quad) imp.push("net.minecraft.client.particle.SingleQuadParticle", "net.minecraft.util.RandomSource");
    else imp.push("net.minecraft.client.particle.ParticleRenderType", "net.minecraft.client.particle.TextureSheetParticle");
    const body = new Code();
    body.depth = 1;
    const st = (x: string) => body.line(stmt(lang, x));
    const tint = (r: string, gg: string, b: string, a: string) => {
        st(`rCol = ${f(lang, r)}`);
        st(`gCol = ${f(lang, gg)}`);
        st(`bCol = ${f(lang, b)}`);
        st(`alpha = ${f(lang, a)}`);
    };

    if (kt) {
        ["r1", "r2", "r3", "r4"].forEach(r => body.line(`private val ${r} = random.nextDouble()`));
        body.line();
        body.open("init");
    } else {
        body.line("private final SpriteSet sprites;");
        ["r1", "r2", "r3", "r4"].forEach(r => body.line(`private final double ${r} = random.nextDouble();`));
        body.line();
        body.open(`public ${cls}(ClientLevel level, double x, double y, double z, double xd, double yd, double zd, SpriteSet sprites)`);
        st(g.quad ? "super(level, x, y, z, sprites.first())" : "super(level, x, y, z)");
        st("this.sprites = sprites");
    }
    st("this.xd = xd");
    st("this.yd = yd");
    st("this.zd = zd");
    st("lifetime = 0");
    st(kt ? `lifetime = Math.max(1, Math.round(${ex(s.life)} * 20.0).toInt())` : `lifetime = Math.max(1, (int) Math.round(${ex(s.life)} * 20.0))`);
    st(`hasPhysics = ${s.collide}`);
    st(`roll = ${f(lang, `Math.toRadians(${ex(s.rotation)})`)}`);
    st("oRoll = roll");
    if (s.colorMode === "constant") {
        const [r, gg, b] = hexRgb(s.color);
        tint(fmt(r), fmt(gg), fmt(b), fmt(s.alpha));
    }
    st(s.frames === "age" ? "setSpriteFromAge(sprites)" : g.quad ? "setSprite(sprites.get(random))" : "pickSprite(sprites)");
    st("update()");
    body.close();
    body.line();

    body.line(kt ? "override fun tick() {" : "@Override");
    if (!kt) body.line("public void tick() {");
    body.depth++;
    st("xo = x");
    st("yo = y");
    st("zo = z");
    st("oRoll = roll");
    body.open("if (age++ >= lifetime)");
    st("remove()");
    st("return");
    body.close();
    body.line(decl(lang, "drag", ex(s.drag)));
    st(`xd += ${ex(s.accel[0])} / 400.0 - xd * drag / 20.0`);
    st(`yd += ${ex(s.accel[1])} / 400.0 - yd * drag / 20.0`);
    st(`zd += ${ex(s.accel[2])} / 400.0 - zd * drag / 20.0`);
    if (s.collide && s.expire) {
        body.line(decl(lang, "dx", "xd"));
        body.line(decl(lang, "dy", "yd"));
        body.line(decl(lang, "dz", "zd"));
        st("move(xd, yd, zd)");
        body.open("if (Math.abs(x - xo - dx) > 1.0E-5 || Math.abs(y - yo - dy) > 1.0E-5 || Math.abs(z - zo - dz) > 1.0E-5)");
        st("remove()");
        st("return");
        body.close();
    } else {
        st("move(xd, yd, zd)");
    }
    st(`roll += ${f(lang, `Math.toRadians(${ex(s.spin)} / 20.0)`)}`);
    if (s.frames === "age") st("setSpriteFromAge(sprites)");
    st("update()");
    body.close();
    body.line();

    body.open(kt ? "private fun update()" : "private void update()");
    st(`quadSize = ${f(lang, `${ex(s.size)} / 2.0`)}`);
    if (s.colorMode === "expression") {
        tint(ex(s.rgba[0]), ex(s.rgba[1]), ex(s.rgba[2]), ex(s.rgba[3]));
    } else if (s.colorMode === "gradient") {
        const stops = sortedStops(s.gradient.length ? s.gradient : [{ t: 0, color: "#ffffff", alpha: 1 }]);
        const col = (x: Stop) => [...hexRgb(x.color), x.alpha].map(fmt);
        body.line(decl(lang, "t", kt ? "age.toDouble() / lifetime" : "(double) age / lifetime"));
        if (stops.length === 1) {
            const [r, gg, b, a] = col(stops[0]);
            tint(r, gg, b, a);
        } else {
            for (let i = 0; i <= stops.length; i++) {
                const head = i === 0 ? `if (t <= ${fmt(stops[0].t)})` : i === stops.length ? "else" : `else if (t <= ${fmt(stops[i].t)})`;
                if (i === 0) body.open(head); else { body.depth--; body.line(`} ${head} {`); body.depth++; }
                if (i === 0 || i === stops.length) {
                    const [r, gg, b, a] = col(stops[i === 0 ? 0 : stops.length - 1]);
                    tint(r, gg, b, a);
                } else {
                    const A = stops[i - 1], B = stops[i];
                    const ca = col(A), cb = col(B);
                    const span = B.t - A.t;
                    body.line(decl(lang, "k", span > 0 ? `(t - ${fmt(A.t)}) / ${fmt(span)}` : "1.0"));
                    const lerp = (j: number) => ca[j] === cb[j] ? ca[j] : `${ca[j]} + ${fmt(+cb[j] - +ca[j])} * k`;
                    tint(lerp(0), lerp(1), lerp(2), lerp(3));
                }
            }
            body.close();
        }
    }
    body.close();
    body.line();

    const light = lightName(g);
    if (g.quad) {
        const layer = s.translucent ? "TRANSLUCENT" : "OPAQUE";
        if (kt) body.line(`override fun getLayer(): SingleQuadParticle.Layer = SingleQuadParticle.Layer.${layer}`);
        else {
            body.line("@Override");
            body.open("protected SingleQuadParticle.Layer getLayer()");
            st(`return SingleQuadParticle.Layer.${layer}`);
            body.close();
        }
    } else {
        const render = s.translucent ? "PARTICLE_SHEET_TRANSLUCENT" : "PARTICLE_SHEET_OPAQUE";
        if (kt) body.line(`override fun getRenderType(): ParticleRenderType = ParticleRenderType.${render}`);
        else {
            body.line("@Override");
            body.open("public ParticleRenderType getRenderType()");
            st(`return ParticleRenderType.${render}`);
            body.close();
        }
    }
    if (s.glow) {
        body.line();
        if (kt) body.line(`override fun ${light}(partialTick: Float): Int = 15728880`);
        else {
            body.line("@Override");
            body.open(`protected int ${light}(float partialTick)`);
            st("return 15728880");
            body.close();
        }
    }
    if (mth.used) lerpHelper(g, body);
    body.line();
    if (kt) {
        body.open("class Provider(private val sprites: SpriteSet) : ParticleProvider<SimpleParticleType>");
        body.line(`override fun createParticle(${providerParams(g)}): Particle =`);
        body.line(`    ${cls}(level, x, y, z, xd, yd, zd, sprites)`);
        body.close();
    } else {
        body.open("public static class Provider implements ParticleProvider<SimpleParticleType>");
        body.line("private final SpriteSet sprites;");
        body.line();
        body.open("public Provider(SpriteSet sprites)");
        st("this.sprites = sprites");
        body.close();
        body.line();
        body.line("@Override");
        body.open(`public Particle createParticle(${providerParams(g)})`);
        st(`return new ${cls}(level, x, y, z, xd, yd, zd, sprites)`);
        body.close();
        body.close();
    }

    const c = new Code();
    header(c, g, imp);
    const base = g.quad ? "SingleQuadParticle(level, x, y, z, sprites.first())" : "TextureSheetParticle(level, x, y, z)";
    if (kt) c.line(`class ${cls}(level: ClientLevel, x: Double, y: Double, z: Double, xd: Double, yd: Double, zd: Double, private val sprites: SpriteSet) : ${base} {`);
    else c.line(`public class ${cls} extends ${g.quad ? "SingleQuadParticle" : "TextureSheetParticle"} {`);
    c.lines.push(...body.lines);
    c.line("}");
    return c.text();
}

function emitterClass(s: SpecEntry, g: G): string {
    const { lang, kt } = g;
    const cls = pascal(s.name) + "Emitter";
    const mth = { used: false };
    const ref = emitterRef();
    const ex = (src: Ex) => {
        const r = exprCode(src, lang, ref);
        if (usesMth(r.node)) mth.used = true;
        return r.code;
    };
    const body = new Code();
    body.depth = 1;
    const st = (x: string) => body.line(stmt(lang, x));
    const v = (name: string, e: string, mutable = false) => body.line(decl(lang, name, e, mutable));

    if (kt) {
        ["r1", "r2", "r3", "r4"].forEach(r => body.line(`private val ${r} = random.nextDouble()`));
        if (s.rateMode === "steady") body.line("private var pending = 0.0");
        body.line();
        body.open("init");
    } else {
        ["r1", "r2", "r3", "r4"].forEach(r => body.line(`private final double ${r} = random.nextDouble();`));
        if (s.rateMode === "steady") body.line("private double pending;");
        body.line();
        body.open(`public ${cls}(ClientLevel level, double x, double y, double z)`);
        st("super(level, x, y, z)");
    }
    st("lifetime = 0");
    st(kt ? `lifetime = Math.max(1, Math.round(${ex(s.lifetime)} * 20.0).toInt())` : `lifetime = Math.max(1, (int) Math.round(${ex(s.lifetime)} * 20.0))`);
    body.close();
    body.line();

    body.line(kt ? "override fun tick() {" : "@Override");
    if (!kt) body.line("public void tick() {");
    body.depth++;
    if (s.rateMode === "instant") {
        body.open("if (age == 0)");
        v("count", ex(s.rate));
        body.open(kt ? "for (i in 0 until Math.round(count).toInt())" : "for (int i = 0; i < Math.round(count); i++)");
        st("spawn()");
        body.close();
        body.close();
    } else {
        st(`pending += ${ex(s.rate)} / 20.0`);
        body.open("while (pending >= 1.0)");
        st("pending -= 1.0");
        st("spawn()");
        body.close();
    }
    body.open("if (++age >= lifetime)");
    if (s.loop) st("age = 0");
    else st("remove()");
    body.close();
    body.close();
    body.line();

    body.open(kt ? "private fun spawn()" : "private void spawn()");
    v("px", "0.0", true);
    v("py", "0.0", true);
    v("pz", "0.0", true);
    const randomDir = () => {
        v("u", "random.nextDouble() * 2.0 - 1.0");
        v("a", "random.nextDouble() * Math.PI * 2.0");
        v("w", "Math.sqrt(1.0 - u * u)");
    };
    if (s.shape === "sphere") {
        randomDir();
        v("d", s.surface ? ex(s.radius) : `${ex(s.radius)} * Math.cbrt(random.nextDouble())`);
        st("px = w * Math.cos(a) * d");
        st("py = u * d");
        st("pz = w * Math.sin(a) * d");
    } else if (s.shape === "box") {
        v("hx", ex(s.box[0]));
        v("hy", ex(s.box[1]));
        v("hz", ex(s.box[2]));
        st("px = (random.nextDouble() * 2.0 - 1.0) * hx");
        st("py = (random.nextDouble() * 2.0 - 1.0) * hy");
        st("pz = (random.nextDouble() * 2.0 - 1.0) * hz");
        if (s.surface) {
            v("face", "random.nextInt(6)");
            v("sign", kt ? "if (face % 2 == 0) 1.0 else -1.0" : "face % 2 == 0 ? 1.0 : -1.0");
            if (kt) {
                body.open("when (face / 2)");
                body.line("0 -> px = sign * hx");
                body.line("1 -> py = sign * hy");
                body.line("else -> pz = sign * hz");
                body.close();
            } else {
                body.open("if (face / 2 == 0)");
                st("px = sign * hx");
                body.depth--; body.line("} else if (face / 2 == 1) {"); body.depth++;
                st("py = sign * hy");
                body.depth--; body.line("} else {"); body.depth++;
                st("pz = sign * hz");
                body.close();
            }
        }
    } else if (s.shape === "disc") {
        v("a", "random.nextDouble() * Math.PI * 2.0");
        v("d", s.surface ? ex(s.radius) : `${ex(s.radius)} * Math.sqrt(random.nextDouble())`);
        const [p, q] = s.axis === "x" ? ["py", "pz"] : s.axis === "z" ? ["px", "py"] : ["px", "pz"];
        st(`${p} = Math.cos(a) * d`);
        st(`${q} = Math.sin(a) * d`);
    }
    const custom = s.direction === "custom";
    v("dx", custom ? ex(s.dir[0]) : "px", true);
    v("dy", custom ? ex(s.dir[1]) : "py", true);
    v("dz", custom ? ex(s.dir[2]) : "pz", true);
    v("len", "Math.sqrt(dx * dx + dy * dy + dz * dz)");
    if (custom) {
        body.open("if (len > 1.0E-9)");
        st("dx /= len");
        st("dy /= len");
        st("dz /= len");
        body.close();
    } else {
        body.open("if (len > 1.0E-9)");
        st("dx /= len");
        st("dy /= len");
        st("dz /= len");
        body.depth--; body.line("} else {"); body.depth++;
        v("ru", "random.nextDouble() * 2.0 - 1.0");
        v("ra", "random.nextDouble() * Math.PI * 2.0");
        v("rw", "Math.sqrt(1.0 - ru * ru)");
        st("dx = rw * Math.cos(ra)");
        st("dy = ru");
        st("dz = rw * Math.sin(ra)");
        body.close();
    }
    v("speed", `${s.direction === "inwards" ? "-" : ""}${ex(s.speed)} / 20.0`);
    const at = (axis: string, i: number) => {
        const o = ex(s.offset[i]);
        return o === "0.0" ? `${axis} + p${axis}` : `${axis} + ${o} + p${axis}`;
    };
    st(`level.addParticle(${typeRef(g, constName(s.name))}, ${at("x", 0)}, ${at("y", 1)}, ${at("z", 2)}, dx * speed, dy * speed, dz * speed)`);
    body.close();
    if (mth.used) lerpHelper(g, body);
    body.line();

    if (kt) {
        body.open("class Provider : ParticleProvider<SimpleParticleType>");
        body.line(`override fun createParticle(${providerParams(g)}): Particle =`);
        body.line(`    ${cls}(level, x, y, z)`);
        body.close();
    } else {
        body.open("public static class Provider implements ParticleProvider<SimpleParticleType>");
        body.line("@Override");
        body.open(`public Particle createParticle(${providerParams(g)})`);
        st(`return new ${cls}(level, x, y, z)`);
        body.close();
        body.close();
    }

    const imp = ["net.minecraft.client.multiplayer.ClientLevel", "net.minecraft.client.particle.NoRenderParticle", "net.minecraft.client.particle.Particle",
        "net.minecraft.client.particle.ParticleProvider", "net.minecraft.core.particles.SimpleParticleType"];
    if (g.quad) imp.push("net.minecraft.util.RandomSource");
    const c = new Code();
    header(c, g, imp);
    c.line(kt ? `class ${cls}(level: ClientLevel, x: Double, y: Double, z: Double) : NoRenderParticle(level, x, y, z) {` : `public class ${cls} extends NoRenderParticle {`);
    c.lines.push(...body.lines);
    c.line("}");
    return c.text();
}

type Reg = { k: string, name: string, always: boolean };

function regs(specs: SpecEntry[], fx: FxGen[]): Reg[] {
    const out: Reg[] = [];
    for (const s of specs) {
        out.push({ k: constName(s.name), name: s.name, always: false });
        out.push({ k: constName(s.name) + "_EMITTER", name: s.name + "_emitter", always: true });
    }
    for (const f of fx) out.push({ k: constName(f.name), name: f.name, always: true });
    return out;
}

function fabricRegistry(list: Reg[], g: G): string {
    const { kt } = g;
    const c = new Code();
    const reg = g.at("1.19.3") ? "BuiltInRegistries.PARTICLE_TYPE" : "Registry.PARTICLE_TYPE";
    const imp = ["net.fabricmc.fabric.api.particle.v1.FabricParticleTypes", "net.minecraft.core.Registry", "net.minecraft.core.particles.SimpleParticleType",
        "net.minecraft.resources." + identifier(g)];
    if (g.at("1.19.3")) imp.push("net.minecraft.core.registries.BuiltInRegistries");
    header(c, g, imp);
    if (kt) {
        c.open("object ModParticles");
        c.line(`const val MODID = "${g.modid}"`);
        for (const r of list) {
            c.line();
            c.line("@JvmField");
            c.line(`val ${r.k}: SimpleParticleType = FabricParticleTypes.simple(${r.always})`);
        }
        c.line();
        c.line("@JvmStatic");
        c.open("fun register()");
        for (const r of list) c.line(`add("${r.name}", ${r.k})`);
        c.close();
        c.line();
        c.open("private fun add(name: String, type: SimpleParticleType)");
        c.line(`Registry.register(${reg}, ${idCall(g, "MODID", "name")}, type)`);
        c.close();
        c.close();
    } else {
        c.open("public final class ModParticles");
        c.line(`public static final String MODID = "${g.modid}";`);
        for (const r of list) c.line(`public static final SimpleParticleType ${r.k} = FabricParticleTypes.simple(${r.always});`);
        c.line();
        c.open("private ModParticles()");
        c.close();
        c.line();
        c.open("public static void register()");
        for (const r of list) c.line(`add("${r.name}", ${r.k});`);
        c.close();
        c.line();
        c.open("private static void add(String name, SimpleParticleType type)");
        c.line(`Registry.register(${reg}, ${idCall(g, "MODID", "name")}, type);`);
        c.close();
        c.close();
    }
    return c.text();
}

function busType(g: G) {
    return g.forge && g.at("1.21.6") ? "BusGroup" : "IEventBus";
}

function busImport(g: G) {
    if (g.neo) return "net.neoforged.bus.api.IEventBus";
    return g.at("1.21.6") ? "net.minecraftforge.eventbus.api.bus.BusGroup" : "net.minecraftforge.eventbus.api.IEventBus";
}

function forgeRegistry(list: Reg[], g: G): string {
    const { kt } = g;
    const c = new Code();
    const neo = g.neo;
    const holder = neo ? (kt ? "DeferredHolder<ParticleType<*>, SimpleParticleType>" : "DeferredHolder<ParticleType<?>, SimpleParticleType>") : "RegistryObject<SimpleParticleType>";
    const create = neo ? "DeferredRegister.create(Registries.PARTICLE_TYPE, MODID)" : "DeferredRegister.create(ForgeRegistries.PARTICLE_TYPES, MODID)";
    const imp = neo
        ? ["net.minecraft.core.particles.ParticleType", "net.minecraft.core.particles.SimpleParticleType", "net.minecraft.core.registries.Registries",
            "net.neoforged.api.distmarker.Dist", "net.neoforged.bus.api.IEventBus", "net.neoforged.fml.loading.FMLEnvironment",
            "net.neoforged.neoforge.registries.DeferredHolder", "net.neoforged.neoforge.registries.DeferredRegister", ...(kt ? ["java.util.function.Supplier"] : [])]
        : ["net.minecraft.core.particles.ParticleType", "net.minecraft.core.particles.SimpleParticleType", "net.minecraftforge.api.distmarker.Dist",
            busImport(g), "net.minecraftforge.fml.loading.FMLEnvironment", "net.minecraftforge.registries.DeferredRegister",
            "net.minecraftforge.registries.ForgeRegistries", g.at("1.17") ? "net.minecraftforge.registries.RegistryObject" : "net.minecraftforge.fml.RegistryObject"];
    const client = neo && g.at("1.21.9") ? "FMLEnvironment.getDist() == Dist.CLIENT" : "FMLEnvironment.dist == Dist.CLIENT";
    const bus = busType(g);
    header(c, g, imp);
    if (kt) {
        c.open("object ModParticles");
        c.line(`const val MODID = "${g.modid}"`);
        c.line();
        c.line("@JvmField");
        c.line(`val PARTICLE_TYPES: DeferredRegister<ParticleType<*>> = ${create}`);
        for (const r of list) {
            c.line();
            c.line("@JvmField");
            c.line(neo
                ? `val ${r.k}: ${holder} = PARTICLE_TYPES.register("${r.name}", Supplier { SimpleParticleType(${r.always}) })`
                : `val ${r.k}: ${holder} = PARTICLE_TYPES.register("${r.name}") { SimpleParticleType(${r.always}) }`);
        }
        c.line();
        c.line("@JvmStatic");
        c.open(`fun register(modBus: ${bus})`);
        c.line("PARTICLE_TYPES.register(modBus)");
        c.line(`if (${client}) ModParticleProviders.register(modBus)`);
        c.close();
        c.close();
    } else {
        c.open("public final class ModParticles");
        c.line(`public static final String MODID = "${g.modid}";`);
        c.line(`public static final DeferredRegister<ParticleType<?>> PARTICLE_TYPES = ${create};`);
        for (const r of list) c.line(`public static final ${holder} ${r.k} = PARTICLE_TYPES.register("${r.name}", () -> new SimpleParticleType(${r.always}));`);
        c.line();
        c.open("private ModParticles()");
        c.close();
        c.line();
        c.open(`public static void register(${bus} modBus)`);
        c.line("PARTICLE_TYPES.register(modBus);");
        c.line(`if (${client}) ModParticleProviders.register(modBus);`);
        c.close();
        c.close();
    }
    return c.text();
}

type Prov = { type: string, sprite: string | null, special: string | null };

function provs(specs: SpecEntry[], fx: FxGen[], g: G): Prov[] {
    const out: Prov[] = [];
    for (const s of specs) {
        const n = pascal(s.name), k = constName(s.name);
        out.push({ type: typeRef(g, k), sprite: g.kt ? `${n}Particle.Provider(sprites)` : `${n}Particle.Provider::new`, special: null });
        out.push({ type: typeRef(g, k + "_EMITTER"), sprite: null, special: g.kt ? `${n}Emitter.Provider()` : `new ${n}Emitter.Provider()` });
    }
    for (const f of fx) out.push({ type: typeRef(g, constName(f.name)), sprite: `FxRuntime.provider("${g.modid}:${f.name}", sprites)`, special: null });
    return out;
}

function spriteArg(g: G, p: Prov, sam: string) {
    const e = p.sprite!;
    if (g.kt) return `${sam} { sprites -> ${e} }`;
    return e.endsWith("::new") ? e : `sprites -> ${e}`;
}

function fabricProviders(list: Prov[], fx: boolean, g: G): string {
    const { kt } = g;
    const v26 = g.at("26.1");
    const regCls = v26 ? "ParticleProviderRegistry" : "ParticleFactoryRegistry";
    const sam = v26 ? "ParticleProviderRegistry.PendingParticleProvider" : "ParticleFactoryRegistry.PendingParticleFactory";
    const groupReg = v26 ? "ParticleGroupRegistry" : "ParticleRendererRegistry";
    const imp = ["net.fabricmc.fabric.api.client.particle.v1." + regCls];
    if (fx) {
        imp.push("net.minecraft.server.packs.PackType", "net.minecraft.resources." + identifier(g));
        if (g.quad) imp.push("net.fabricmc.fabric.api.client.particle.v1." + groupReg);
        if (v26) imp.push("net.fabricmc.fabric.api.resource.v1.ResourceLoader", "net.minecraft.server.packs.resources.ResourceManagerReloadListener");
        else imp.push("net.fabricmc.fabric.api.resource.ResourceManagerHelper", "net.fabricmc.fabric.api.resource.SimpleSynchronousResourceReloadListener",
            "net.minecraft.server.packs.resources.ResourceManager");
    }
    const c = new Code();
    header(c, g, imp);
    const id = idCall(g, "ModParticles.MODID", "\"particle_effects\"");
    const ident = identifier(g);
    if (kt) {
        c.open("object ModParticleProviders");
        c.line("@JvmStatic");
        c.open("fun register()");
        c.line(`val registry = ${regCls}.getInstance()`);
        for (const p of list) c.line(p.sprite ? `registry.register(${p.type}, ${spriteArg(g, p, sam)})` : `registry.register(${p.type}, ${p.special})`);
        if (fx && g.quad) c.line(`${groupReg}.register(FxRenderTypes.GROUP) { FxRenderTypes.group(it) }`);
        if (fx && v26) c.line(`ResourceLoader.get(PackType.CLIENT_RESOURCES).registerReloadListener(${id}, ResourceManagerReloadListener { FxRuntime.clear() })`);
        else if (fx) {
            c.open("ResourceManagerHelper.get(PackType.CLIENT_RESOURCES).registerReloadListener(object : SimpleSynchronousResourceReloadListener");
            c.line(`override fun getFabricId(): ${ident} = ${id}`);
            c.line();
            c.open("override fun onResourceManagerReload(manager: ResourceManager)");
            c.line("FxRuntime.clear()");
            c.close();
            c.close("})");
        }
        c.close();
        c.close();
    } else {
        c.open("public final class ModParticleProviders");
        c.open("private ModParticleProviders()");
        c.close();
        c.line();
        c.open("public static void register()");
        c.line(`${regCls} registry = ${regCls}.getInstance();`);
        for (const p of list) c.line(p.sprite ? `registry.register(${p.type}, ${spriteArg(g, p, sam)});` : `registry.register(${p.type}, ${p.special});`);
        if (fx && g.quad) c.line(`${groupReg}.register(FxRenderTypes.GROUP, FxRenderTypes::group);`);
        if (fx && v26) c.line(`ResourceLoader.get(PackType.CLIENT_RESOURCES).registerReloadListener(${id}, (ResourceManagerReloadListener) manager -> FxRuntime.clear());`);
        else if (fx) {
            c.open("ResourceManagerHelper.get(PackType.CLIENT_RESOURCES).registerReloadListener(new SimpleSynchronousResourceReloadListener()");
            c.line("@Override");
            c.open(`public ${ident} getFabricId()`);
            c.line(`return ${id};`);
            c.close();
            c.line();
            c.line("@Override");
            c.open("public void onResourceManagerReload(ResourceManager manager)");
            c.line("FxRuntime.clear();");
            c.close();
            c.close("});");
        }
        c.close();
        c.close();
    }
    return c.text();
}

function forgeProviders(list: Prov[], fx: boolean, g: G): string {
    const { kt } = g;
    const neo = g.neo;
    const legacy = !g.at("1.19");
    const mid = !legacy && !g.at("1.19.3");
    const ev = neo ? "net.neoforged.neoforge.client.event." : "net.minecraftforge.client.event.";
    const regEvent = legacy ? "ParticleFactoryRegisterEvent" : "RegisterParticleProvidersEvent";
    const bus7 = g.forge && g.at("1.21.6");
    const bus = busType(g);
    const imp = [ev + regEvent, busImport(g)];
    if (!neo && !bus7) imp.push("net.minecraftforge.eventbus.api.EventPriority");
    if (legacy) imp.push("net.minecraft.client.Minecraft");
    if ((legacy || mid) && kt) imp.push("net.minecraft.client.particle.ParticleEngine");
    const addReload = neo && g.at("1.21.9");
    const reloadEvent = addReload ? "AddClientReloadListenersEvent" : g.at("1.18") ? "RegisterClientReloadListenersEvent" : null;
    const groups = fx && g.quad;
    if (groups) imp.push(neo ? ev + "RegisterParticleGroupsEvent" : "net.minecraft.client.particle.ParticleEngine");
    if (fx) {
        imp.push("net.minecraft.server.packs.resources.ResourceManagerReloadListener");
        if (reloadEvent) imp.push(ev + reloadEvent);
        else imp.push("net.minecraft.client.Minecraft", "net.minecraft.server.packs.resources.ReloadableResourceManager");
        if (addReload) imp.push("net.minecraft.resources." + identifier(g));
    }
    const listen = (cls: string, fn: string) => bus7
        ? (kt ? `${cls}.BUS.addListener { ${fn}(it) }` : `${cls}.BUS.addListener(ModParticleProviders::${fn});`)
        : neo
            ? (kt ? `modBus.addListener(${cls}::class.java) { ${fn}(it) }` : `modBus.addListener(${cls}.class, ModParticleProviders::${fn});`)
            : (kt ? `modBus.addListener(EventPriority.NORMAL, false, ${cls}::class.java) { ${fn}(it) }` : `modBus.addListener(EventPriority.NORMAL, false, ${cls}.class, ModParticleProviders::${fn});`);
    const target = legacy ? "Minecraft.getInstance().particleEngine" : "event";
    const spriteCall = legacy || mid ? "register" : "registerSpriteSet";
    const specialCall = legacy || mid ? "register" : "registerSpecial";
    const sam = legacy || mid ? "ParticleEngine.SpriteParticleRegistration" : "";
    const c = new Code();
    header(c, g, imp);
    const end = kt ? "" : ";";
    const reloadId = idCall(g, "ModParticles.MODID", "\"particle_effects\"");
    const reloadBody = addReload
        ? (kt ? `event.addListener(${reloadId}, ResourceManagerReloadListener { FxRuntime.clear() })` : `event.addListener(${reloadId}, (ResourceManagerReloadListener) manager -> FxRuntime.clear());`)
        : (kt ? "event.registerReloadListener(ResourceManagerReloadListener { FxRuntime.clear() })" : "event.registerReloadListener((ResourceManagerReloadListener) manager -> FxRuntime.clear());");
    const legacyReload = kt
        ? "Minecraft.getInstance()?.let { (it.resourceManager as ReloadableResourceManager).registerReloadListener(ResourceManagerReloadListener { FxRuntime.clear() }) }"
        : "if (Minecraft.getInstance() != null) ((ReloadableResourceManager) Minecraft.getInstance().getResourceManager()).registerReloadListener((ResourceManagerReloadListener) manager -> FxRuntime.clear());";
    if (kt) {
        c.open("object ModParticleProviders");
        c.line("@JvmStatic");
        c.open(`fun register(modBus: ${bus})`);
    } else {
        c.open("public final class ModParticleProviders");
        c.open("private ModParticleProviders()");
        c.close();
        c.line();
        c.open(`public static void register(${bus} modBus)`);
    }
    c.line(listen(regEvent, "onRegister"));
    if (fx && reloadEvent) c.line(listen(reloadEvent, "onReload"));
    if (fx && !reloadEvent) c.line(legacyReload);
    if (groups && neo) c.line(listen("RegisterParticleGroupsEvent", "onGroups"));
    if (groups && !neo) c.line(kt ? "ParticleEngine.registerParticleGroup(FxRenderTypes.GROUP) { FxRenderTypes.group(it) }" : "ParticleEngine.registerParticleGroup(FxRenderTypes.GROUP, FxRenderTypes::group);");
    c.close();
    c.line();
    c.open(kt ? `private fun onRegister(event: ${regEvent})` : `private static void onRegister(${regEvent} event)`);
    for (const p of list) {
        if (p.sprite) {
            const arg = kt && !sam ? null : spriteArg(g, p, sam);
            if (arg === null) c.line(`${target}.${spriteCall}(${p.type}) { sprites -> ${p.sprite} }`);
            else c.line(`${target}.${spriteCall}(${p.type}, ${arg})${end}`);
        } else c.line(`${target}.${specialCall}(${p.type}, ${p.special})${end}`);
    }
    c.close();
    if (fx && reloadEvent) {
        c.line();
        c.open(kt ? `private fun onReload(event: ${reloadEvent})` : `private static void onReload(${reloadEvent} event)`);
        c.line(reloadBody);
        c.close();
    }
    if (groups && neo) {
        c.line();
        c.open(kt ? "private fun onGroups(event: RegisterParticleGroupsEvent)" : "private static void onGroups(RegisterParticleGroupsEvent event)");
        c.line(kt ? "event.register(FxRenderTypes.GROUP) { FxRenderTypes.group(it) }" : "event.register(FxRenderTypes.GROUP, FxRenderTypes::group);");
        c.close();
    }
    c.close();
    return c.text();
}

export function specJson(s: SpecEntry, texturePath: (id: string) => string | null, modid: string) {
    const textures = s.textures.map(texturePath).filter((p): p is string => !!p && p.startsWith("particle/")).map(p => modid + ":" + p.slice("particle/".length));
    return JSON.stringify({ textures }, null, 2) + "\n";
}

export function generate(specs: SpecEntry[], o: GenOptions, texturePath: (id: string) => string | null, fx: FxGen[] = []): GenFile[] {
    if (o.target.legacyFolders) return legacyGenerate(specs, o, texturePath, fx);
    const g = gen(o);
    const pkgDir = o.pkg.replaceAll(".", "/") + "/";
    const main = `src/main/${o.lang}/${pkgDir}`;
    const client = o.split ? `src/client/${o.lang}/${pkgDir}` : main;
    const ext = o.lang === "kotlin" ? ".kt" : ".java";
    const out: GenFile[] = [];
    for (const s of specs) {
        out.push({ path: client + pascal(s.name) + "Particle" + ext, text: particleClass(s, g) });
        out.push({ path: client + pascal(s.name) + "Emitter" + ext, text: emitterClass(s, g) });
    }
    const list = regs(specs, fx);
    const pv = provs(specs, fx, g);
    out.push({ path: main + "ModParticles" + ext, text: g.fabric ? fabricRegistry(list, g) : forgeRegistry(list, g) });
    out.push({ path: client + "ModParticleProviders" + ext, text: g.fabric ? fabricProviders(pv, fx.length > 0, g) : forgeProviders(pv, fx.length > 0, g) });
    for (const s of specs) {
        out.push({ path: `src/main/resources/assets/${o.modid}/particles/${s.name}.json`, text: specJson(s, texturePath, o.modid) });
        out.push({ path: `src/main/resources/assets/${o.modid}/particles/${s.name}_emitter.json`, text: "{}\n" });
    }
    if (fx.length) {
        out.push(...runtimeFiles(o.pkg, o.modid, o.target, o.split ? "src/client/java/" : "src/main/java/"));
        const atlas: string[] = [];
        for (const f of fx) {
            out.push({ path: `src/main/resources/assets/${o.modid}/particle_effects/${f.name}.json`, text: f.json });
            const sprite = f.texture ? f.texture.startsWith("particle/") ? `${o.modid}:${f.texture.slice("particle/".length)}` : `${o.modid}:${f.texture}` : null;
            if (f.texture && !f.texture.startsWith("particle/")) atlas.push(`${o.modid}:${f.texture}`);
            out.push({ path: `src/main/resources/assets/${o.modid}/particles/${f.name}.json`, text: JSON.stringify({ textures: sprite ? [sprite] : [] }, null, 2) + "\n" });
        }
        if (atlas.length) out.push({ path: "src/main/resources/assets/minecraft/atlases/particles.json", text: JSON.stringify({ sources: [...new Set(atlas)].map(resource => ({ type: "single", resource })) }, null, 2) + "\n" });
    }
    const names = classMap(o.target);
    const renamed = names ? out.map(f => /\.(java|kt)$/.test(f.path) ? { ...f, text: renameClasses(f.text, names) } : f) : out;
    const yarn = o.target.mappings === "yarn" ? yarnTable(o.target.mc) : null;
    return yarn ? renamed.map(f => /\.(java|kt)$/.test(f.path) ? { ...f, text: toYarn(f.text, yarn, yarnFileClass(f.path)) } : f) : renamed;
}

export function hookLines(o: GenOptions): HookLine[] {
    if (o.target.legacyFolders) return legacyHooks(o);
    const kt = o.lang === "kotlin";
    const end = kt ? "" : ";";
    if (o.target.api === "fabric") return [
        { path: "onInitialize", text: `${o.pkg}.ModParticles.register()${end}` },
        { path: "onInitializeClient", text: `${o.pkg}.ModParticleProviders.register()${end}` }
    ];
    if (o.target.api === "forge" && atLeast(o.target.mc, "1.21.6")) return [{ path: "register", text: kt ? `${o.pkg}.ModParticles.register(context.modBusGroup)` : `${o.pkg}.ModParticles.register(context.getModBusGroup());` }];
    return [{ path: "register", text: kt ? `${o.pkg}.ModParticles.register(MOD_BUS)` : `${o.pkg}.ModParticles.register(modEventBus);` }];
}
