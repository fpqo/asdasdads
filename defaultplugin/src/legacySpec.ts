import { emit as emitExpr, constant, parse, usesMth } from "./molang";
import { legacySpriteFile, runtimeFiles, type FxGen } from "./fxExport";
import { Code, constName, fmt, hexRgb, pascal, sortedStops, type Ex, type GenFile, type GenOptions, type HookLine, type SpecEntry, type Stop } from "./particleSpec";

type L = GenOptions & { v12: boolean };

const RND = "rand.nextDouble()";

function expr(src: Ex, ref: (n: string) => string) {
    const n = parse(src);
    const c = constant(n);
    return { code: c !== null ? fmt(c) : emitExpr(n, "java", ref, RND), node: n };
}

function ageRef(prefix: "particle" | "emitter") {
    return (n: string) => {
        if (n === prefix + "_age") return "(particleAge / 20.0)";
        if (n === prefix + "_lifetime") return "(particleMaxAge / 20.0)";
        const m = n.match(new RegExp(`^${prefix}_random_(\\d)$`));
        return m ? "r" + m[1] : "0.0";
    };
}

function flt(e: string) {
    return /^-?\d+(\.\d+)?$/.test(e) ? e + "F" : `(float) (${e})`;
}

function lerpHelper(body: Code) {
    body.line();
    body.open("private static double lerp(double t, double a, double b)");
    body.line("return a + (b - a) * t;");
    body.close();
}

function base(l: L) {
    return l.v12 ? "Particle" : "EntityFX";
}

function level(l: L) {
    return l.v12 ? "world" : "worldObj";
}

function expire(l: L) {
    return l.v12 ? "setExpired()" : "setDead()";
}

function head(c: Code, l: L, imp: string[]) {
    c.line(`package ${l.pkg};`);
    c.line();
    [...new Set(imp)].sort().forEach(i => c.line(`import ${i};`));
    c.line();
}

function particleClass(s: SpecEntry, l: L): string {
    const cls = pascal(s.name) + "Particle";
    const mth = { used: false };
    const ex = (src: Ex) => {
        const r = expr(src, ageRef("particle"));
        if (usesMth(r.node)) mth.used = true;
        return r.code;
    };
    const body = new Code();
    body.depth = 1;
    const st = (x: string) => body.line(x + ";");
    const tint = (r: string, g: string, b: string, a: string) => {
        st(`particleRed = ${flt(r)}`);
        st(`particleGreen = ${flt(g)}`);
        st(`particleBlue = ${flt(b)}`);
        st(`particleAlpha = ${flt(a)}`);
    };
    ["r1", "r2", "r3", "r4"].forEach(r => body.line(`private final double ${r} = rand.nextDouble();`));
    body.line("private float roll;");
    body.line("private float oRoll;");
    body.line();
    body.open(`public ${cls}(World world, double x, double y, double z, double xd, double yd, double zd)`);
    st("super(world, x, y, z)");
    st("motionX = xd");
    st("motionY = yd");
    st("motionZ = zd");
    st("particleGravity = 0");
    st("particleMaxAge = 0");
    st(`particleMaxAge = Math.max(1, (int) Math.round(${ex(s.life)} * 20.0))`);
    st(l.v12 ? `canCollide = ${s.collide}` : `noClip = ${!s.collide}`);
    st(`roll = ${flt(`Math.toRadians(${ex(s.rotation)})`)}`);
    st("oRoll = roll");
    if (s.colorMode === "constant") {
        const [r, g, b] = hexRgb(s.color);
        tint(fmt(r), fmt(g), fmt(b), fmt(s.alpha));
    }
    st("sprite()");
    st("update()");
    body.close();
    body.line();

    body.line("@Override");
    body.open("public int getFXLayer()");
    st("return 1");
    body.close();
    body.line();

    body.line("@Override");
    body.open("public void onUpdate()");
    st("prevPosX = posX");
    st("prevPosY = posY");
    st("prevPosZ = posZ");
    st("oRoll = roll");
    body.open("if (particleAge++ >= particleMaxAge)");
    st(expire(l));
    st("return");
    body.close();
    body.line(`double drag = ${ex(s.drag)};`);
    st(`motionX += ${ex(s.accel[0])} / 400.0 - motionX * drag / 20.0`);
    st(`motionY += ${ex(s.accel[1])} / 400.0 - motionY * drag / 20.0`);
    st(`motionZ += ${ex(s.accel[2])} / 400.0 - motionZ * drag / 20.0`);
    const move = l.v12 ? "move(motionX, motionY, motionZ)" : "moveEntity(motionX, motionY, motionZ)";
    if (s.collide && s.expire) {
        body.line("double dx = motionX;");
        body.line("double dy = motionY;");
        body.line("double dz = motionZ;");
        st(move);
        body.open("if (Math.abs(posX - prevPosX - dx) > 1.0E-5 || Math.abs(posY - prevPosY - dy) > 1.0E-5 || Math.abs(posZ - prevPosZ - dz) > 1.0E-5)");
        st(expire(l));
        st("return");
        body.close();
    } else st(move);
    st(`roll += ${flt(`Math.toRadians(${ex(s.spin)} / 20.0)`)}`);
    if (s.frames === "age") st("sprite()");
    st("update()");
    body.close();
    body.line();

    body.open("private void update()");
    st(`particleScale = ${flt(`${ex(s.size)} * 5.0`)}`);
    if (s.colorMode === "expression") {
        tint(ex(s.rgba[0]), ex(s.rgba[1]), ex(s.rgba[2]), ex(s.rgba[3]));
    } else if (s.colorMode === "gradient") {
        const stops = sortedStops(s.gradient.length ? s.gradient : [{ t: 0, color: "#ffffff", alpha: 1 }]);
        const col = (x: Stop) => [...hexRgb(x.color), x.alpha].map(fmt);
        body.line("double t = (double) particleAge / particleMaxAge;");
        if (stops.length === 1) {
            const [r, g, b, a] = col(stops[0]);
            tint(r, g, b, a);
        } else {
            for (let i = 0; i <= stops.length; i++) {
                const cond = i === 0 ? `if (t <= ${fmt(stops[0].t)})` : i === stops.length ? "else" : `else if (t <= ${fmt(stops[i].t)})`;
                if (i === 0) body.open(cond); else { body.depth--; body.line(`} ${cond} {`); body.depth++; }
                if (i === 0 || i === stops.length) {
                    const [r, g, b, a] = col(stops[i === 0 ? 0 : stops.length - 1]);
                    tint(r, g, b, a);
                } else {
                    const A = stops[i - 1], B = stops[i];
                    const ca = col(A), cb = col(B);
                    const span = B.t - A.t;
                    body.line(`double k = ${span > 0 ? `(t - ${fmt(A.t)}) / ${fmt(span)}` : "1.0"};`);
                    const mix = (j: number) => ca[j] === cb[j] ? ca[j] : `${ca[j]} + ${fmt(+cb[j] - +ca[j])} * k`;
                    tint(mix(0), mix(1), mix(2), mix(3));
                }
            }
            body.close();
        }
    }
    body.close();
    body.line();

    body.open("private void sprite()");
    body.line(`TextureAtlasSprite[] list = ModParticles.${constName(s.name)};`);
    body.line("if (list.length == 0) return;");
    body.line(s.frames === "age"
        ? "TextureAtlasSprite next = list[Math.min(list.length - 1, particleAge * (list.length - 1) / Math.max(1, particleMaxAge))];"
        : "TextureAtlasSprite next = list[rand.nextInt(list.length)];");
    body.line(l.v12 ? "if (next != null) setParticleTexture(next);" : "if (next != null) setParticleIcon(next);");
    body.close();
    body.line();

    if (s.glow) {
        body.line("@Override");
        body.open("public int getBrightnessForRender(float partialTick)");
        st("return 15728880");
        body.close();
        body.line();
    }

    body.line("@Override");
    if (l.v12) body.open("public void renderParticle(BufferBuilder buffer, Entity view, float pt, float rx, float rz, float ryz, float rxy, float rxz)");
    else body.open("public void renderParticle(Tessellator buffer, float pt, float rx, float rxz, float rz, float ryz, float rxy)");
    const icon = l.v12 ? "particleTexture" : "particleIcon";
    body.line(`float u0 = ${icon} != null ? ${icon}.getMinU() : 0, u1 = ${icon} != null ? ${icon}.getMaxU() : 1;`);
    body.line(`float v0 = ${icon} != null ? ${icon}.getMinV() : 0, v1 = ${icon} != null ? ${icon}.getMaxV() : 1;`);
    body.line("float s = 0.1F * particleScale;");
    body.line("float a = oRoll + (roll - oRoll) * pt;");
    body.line("float c = MathHelper.cos(a), n = MathHelper.sin(a);");
    if (l.v12) {
        body.line("float ax = (rx * c + rxy * n) * s, ay = rz * n * s, az = (ryz * c + rxz * n) * s;");
        body.line("float bx = (rxy * c - rx * n) * s, by = rz * c * s, bz = (rxz * c - ryz * n) * s;");
    } else {
        body.line("float ax = (rx * c + ryz * n) * s, ay = rxz * n * s, az = (rz * c + rxy * n) * s;");
        body.line("float bx = (ryz * c - rx * n) * s, by = rxz * c * s, bz = (rxy * c - rz * n) * s;");
    }
    body.line("float x = (float) (prevPosX + (posX - prevPosX) * pt - interpPosX);");
    body.line("float y = (float) (prevPosY + (posY - prevPosY) * pt - interpPosY);");
    body.line("float z = (float) (prevPosZ + (posZ - prevPosZ) * pt - interpPosZ);");
    const corners: [string, string, string, string][] = [["-", "-", "u1", "v1"], ["-", "+", "u1", "v0"], ["+", "+", "u0", "v0"], ["+", "-", "u0", "v1"]];
    if (l.v12) {
        body.line("int light = getBrightnessForRender(pt);");
        body.line("int sky = light >> 16 & 65535, block = light & 65535;");
        for (const [p, q, u, v] of corners) body.line(`buffer.pos(x ${p} ax ${q} bx, y ${p} ay ${q} by, z ${p} az ${q} bz).tex(${u}, ${v}).color(particleRed, particleGreen, particleBlue, particleAlpha).lightmap(sky, block).endVertex();`);
    } else {
        body.line("buffer.setColorRGBA_F(particleRed, particleGreen, particleBlue, particleAlpha);");
        for (const [p, q, u, v] of corners) body.line(`buffer.addVertexWithUV(x ${p} ax ${q} bx, y ${p} ay ${q} by, z ${p} az ${q} bz, ${u}, ${v});`);
    }
    body.close();
    if (mth.used) lerpHelper(body);

    const imp = ["net.minecraft.client.renderer.texture.TextureAtlasSprite", "net.minecraft.world.World"];
    if (l.v12) imp.push("net.minecraft.client.particle.Particle", "net.minecraft.client.renderer.BufferBuilder", "net.minecraft.entity.Entity", "net.minecraft.util.math.MathHelper");
    else imp.push("net.minecraft.client.particle.EntityFX", "net.minecraft.client.renderer.Tessellator", "net.minecraft.util.MathHelper");
    const c = new Code();
    head(c, l, imp);
    c.line(`public class ${cls} extends ${base(l)} {`);
    c.lines.push(...body.lines);
    c.line("}");
    return c.text();
}

function emitterClass(s: SpecEntry, l: L): string {
    const cls = pascal(s.name) + "Emitter";
    const mth = { used: false };
    const ex = (src: Ex) => {
        const r = expr(src, ageRef("emitter"));
        if (usesMth(r.node)) mth.used = true;
        return r.code;
    };
    const body = new Code();
    body.depth = 1;
    const st = (x: string) => body.line(x + ";");
    const v = (name: string, e: string) => body.line(`double ${name} = ${e};`);
    ["r1", "r2", "r3", "r4"].forEach(r => body.line(`private final double ${r} = rand.nextDouble();`));
    if (s.rateMode === "steady") body.line("private double pending;");
    body.line();
    body.open(`public ${cls}(World world, double x, double y, double z)`);
    st("super(world, x, y, z)");
    st(l.v12 ? "canCollide = false" : "noClip = true");
    st("particleMaxAge = 0");
    st(`particleMaxAge = Math.max(1, (int) Math.round(${ex(s.lifetime)} * 20.0))`);
    body.close();
    body.line();

    body.line("@Override");
    body.open("public void onUpdate()");
    if (s.rateMode === "instant") {
        body.open("if (particleAge == 0)");
        v("count", ex(s.rate));
        body.open("for (int i = 0; i < Math.round(count); i++)");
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
    body.open("if (++particleAge >= particleMaxAge)");
    st(s.loop ? "particleAge = 0" : expire(l));
    body.close();
    body.close();
    body.line();

    body.line("@Override");
    if (l.v12) body.open("public void renderParticle(BufferBuilder buffer, Entity view, float pt, float rx, float rz, float ryz, float rxy, float rxz)");
    else body.open("public void renderParticle(Tessellator buffer, float pt, float rx, float rxz, float rz, float ryz, float rxy)");
    body.close();
    body.line();

    body.open("private void spawn()");
    v("px", "0.0");
    v("py", "0.0");
    v("pz", "0.0");
    const randomDir = () => {
        v("u", "rand.nextDouble() * 2.0 - 1.0");
        v("a", "rand.nextDouble() * Math.PI * 2.0");
        v("w", "Math.sqrt(1.0 - u * u)");
    };
    if (s.shape === "sphere") {
        randomDir();
        v("d", s.surface ? ex(s.radius) : `${ex(s.radius)} * Math.cbrt(rand.nextDouble())`);
        st("px = w * Math.cos(a) * d");
        st("py = u * d");
        st("pz = w * Math.sin(a) * d");
    } else if (s.shape === "box") {
        v("hx", ex(s.box[0]));
        v("hy", ex(s.box[1]));
        v("hz", ex(s.box[2]));
        st("px = (rand.nextDouble() * 2.0 - 1.0) * hx");
        st("py = (rand.nextDouble() * 2.0 - 1.0) * hy");
        st("pz = (rand.nextDouble() * 2.0 - 1.0) * hz");
        if (s.surface) {
            body.line("int face = rand.nextInt(6);");
            v("sign", "face % 2 == 0 ? 1.0 : -1.0");
            body.open("if (face / 2 == 0)");
            st("px = sign * hx");
            body.depth--; body.line("} else if (face / 2 == 1) {"); body.depth++;
            st("py = sign * hy");
            body.depth--; body.line("} else {"); body.depth++;
            st("pz = sign * hz");
            body.close();
        }
    } else if (s.shape === "disc") {
        v("a", "rand.nextDouble() * Math.PI * 2.0");
        v("d", s.surface ? ex(s.radius) : `${ex(s.radius)} * Math.sqrt(rand.nextDouble())`);
        const [p, q] = s.axis === "x" ? ["py", "pz"] : s.axis === "z" ? ["px", "py"] : ["px", "pz"];
        st(`${p} = Math.cos(a) * d`);
        st(`${q} = Math.sin(a) * d`);
    }
    const custom = s.direction === "custom";
    v("dx", custom ? ex(s.dir[0]) : "px");
    v("dy", custom ? ex(s.dir[1]) : "py");
    v("dz", custom ? ex(s.dir[2]) : "pz");
    v("len", "Math.sqrt(dx * dx + dy * dy + dz * dz)");
    body.open("if (len > 1.0E-9)");
    st("dx /= len");
    st("dy /= len");
    st("dz /= len");
    if (!custom) {
        body.depth--; body.line("} else {"); body.depth++;
        v("ru", "rand.nextDouble() * 2.0 - 1.0");
        v("ra", "rand.nextDouble() * Math.PI * 2.0");
        v("rw", "Math.sqrt(1.0 - ru * ru)");
        st("dx = rw * Math.cos(ra)");
        st("dy = ru");
        st("dz = rw * Math.sin(ra)");
    }
    body.close();
    v("speed", `${s.direction === "inwards" ? "-" : ""}${ex(s.speed)} / 20.0`);
    const at = (axis: string, i: number) => {
        const o = ex(s.offset[i]);
        const pos = "pos" + axis.toUpperCase();
        return o === "0.0" ? `${pos} + p${axis}` : `${pos} + ${o} + p${axis}`;
    };
    st(`Minecraft.getMinecraft().effectRenderer.addEffect(new ${pascal(s.name)}Particle(${level(l)}, ${at("x", 0)}, ${at("y", 1)}, ${at("z", 2)}, dx * speed, dy * speed, dz * speed))`);
    body.close();
    if (mth.used) lerpHelper(body);

    const imp = ["net.minecraft.client.Minecraft", "net.minecraft.world.World"];
    if (l.v12) imp.push("net.minecraft.client.particle.Particle", "net.minecraft.client.renderer.BufferBuilder", "net.minecraft.entity.Entity");
    else imp.push("net.minecraft.client.particle.EntityFX", "net.minecraft.client.renderer.Tessellator");
    const c = new Code();
    head(c, l, imp);
    c.line(`public class ${cls} extends ${base(l)} {`);
    c.lines.push(...body.lines);
    c.line("}");
    return c.text();
}

function registry(specs: SpecEntry[], fx: FxGen[], l: L, texture: (s: SpecEntry) => string[]): string {
    const c = new Code();
    const imp = ["net.minecraft.client.Minecraft", "net.minecraft.client.renderer.texture.TextureAtlasSprite", "net.minecraft.client.renderer.texture.TextureMap",
        "net.minecraft.world.World", "net.minecraftforge.client.event.TextureStitchEvent", "net.minecraftforge.common.MinecraftForge",
        l.v12 ? "net.minecraftforge.fml.common.eventhandler.SubscribeEvent" : "cpw.mods.fml.common.eventhandler.SubscribeEvent",
        "net.minecraft.client.particle." + base(l)];
    if (fx.length) imp.push("net.minecraft.client.resources.IReloadableResourceManager", "net.minecraft.client.resources.IResourceManagerReloadListener");
    head(c, l, imp);
    c.open("public final class ModParticles");
    c.line(`public static final String MODID = "${l.modid}";`);
    for (const s of specs) c.line(`static TextureAtlasSprite[] ${constName(s.name)} = new TextureAtlasSprite[0];`);
    c.line();
    c.open("private ModParticles()");
    c.close();
    c.line();
    c.open("public static void register()");
    c.line("MinecraftForge.EVENT_BUS.register(new ModParticles());");
    for (const f of fx) c.line(`FxRuntime.effect(MODID + ":${f.name}", ${f.texture ? `"${l.modid}:${f.texture}"` : "null"});`);
    if (fx.length) c.line("((IReloadableResourceManager) Minecraft.getMinecraft().getResourceManager()).registerReloadListener((IResourceManagerReloadListener) manager -> FxRuntime.clear());");
    c.close();
    c.line();
    c.line("@SubscribeEvent");
    c.open("public void onStitch(TextureStitchEvent.Pre event)");
    c.line(`TextureMap map = ${l.v12 ? "event.getMap()" : "event.map"};`);
    c.line("if (!FxSprites.blocks(map)) return;");
    for (const s of specs) {
        const list = texture(s);
        c.line(`${constName(s.name)} = FxSprites.registerAll(map${list.map(t => `, "${t}"`).join("")});`);
    }
    if (fx.length) c.line("FxRuntime.stitch(map);");
    c.close();
    c.line();
    c.open("public static void spawn(World world, String name, double x, double y, double z, double xd, double yd, double zd)");
    c.line(`${base(l)} particle;`);
    c.open("switch (name)");
    for (const s of specs) {
        const n = pascal(s.name);
        c.line(`case "${s.name}":`);
        c.line(`    particle = new ${n}Particle(world, x, y, z, xd, yd, zd);`);
        c.line("    break;");
        c.line(`case "${s.name}_emitter":`);
        c.line(`    particle = new ${n}Emitter(world, x, y, z);`);
        c.line("    break;");
    }
    c.line("default:");
    if (fx.length) c.line("    FxRuntime.spawn(world, name.indexOf(':') < 0 ? MODID + \":\" + name : name, x, y, z);");
    c.line("    return;");
    c.close();
    c.line("Minecraft.getMinecraft().effectRenderer.addEffect(particle);");
    c.close();
    c.close();
    return c.text();
}

export function legacyGenerate(specs: SpecEntry[], o: GenOptions, texturePath: (id: string) => string | null, fx: FxGen[]): GenFile[] {
    const l: L = { ...o, v12: o.target.mc !== "1.7.10" };
    const dir = `src/main/java/${o.pkg.replaceAll(".", "/")}/`;
    const out: GenFile[] = [];
    for (const s of specs) {
        out.push({ path: dir + pascal(s.name) + "Particle.java", text: particleClass(s, l) });
        out.push({ path: dir + pascal(s.name) + "Emitter.java", text: emitterClass(s, l) });
    }
    const textures = (s: SpecEntry) => s.textures.map(texturePath).filter((p): p is string => !!p).map(p => `${o.modid}:${p}`);
    out.push({ path: dir + "ModParticles.java", text: registry(specs, fx, l, textures) });
    if (fx.length) out.push(...runtimeFiles(o.pkg, o.modid, o.target));
    else out.push(legacySpriteFile(o.pkg, o.target));
    for (const f of fx) out.push({ path: `src/main/resources/assets/${o.modid}/particle_effects/${f.name}.json`, text: f.json });
    return out;
}

export function legacyHooks(o: GenOptions): HookLine[] {
    const kt = o.lang === "kotlin";
    return [{ path: "preInit", text: kt ? `if (event.side.isClient) ${o.pkg}.ModParticles.register()` : `if (event.getSide().isClient()) ${o.pkg}.ModParticles.register();` }];
}
