package vmrm.fx;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.function.DoubleSupplier;

public class FxCore {
    public static final double DT = 1.0 / 20;
    public static final int CAP = 10000;
    public static final int MAX_EMITTERS = 256;
    private static final double RAD = Math.PI / 180;
    private static final double BOX_W = 0.6, BOX_H = 1.8, BOX_BELOW = 0;
    static final Random RANDOM = new Random();
    static final DoubleSupplier R = RANDOM::nextDouble;
    static int total;
    static int emitters;

    public interface Host {
        double[] collide(double x0, double y0, double z0, double x1, double y1, double z1, double dx, double dy, double dz);

        String block(double x, double y, double z);

        int light(double x, double y, double z);

        void sound(FxDef def, String name, double[] pos);

        FxDef def(String id, String from);

        FxCore child(FxDef def, double[] pos, FxCore parent, JsonElement pre, boolean single, double yaw);

        void log(String id, String message);
    }

    public interface Bound {
        boolean alive();

        double x();

        double y();

        double z();

        double yaw();

        double[] box();
    }

    public interface Sink {
        void vertex(double x, double y, double z, float u, float v, float r, float g, float b, float a, int light);
    }

    static final class P {
        FxMolang.Scope scope;
        double x, y, z, px, py, pz, vx, vy, vz, age, life, rot, prot, rate;
        double dx, dy, dz;
        double sx, sy, u0, v0, u1 = 1, v1 = 1, r = 1, g = 1, b = 1, a = 1;
        double sign;
        boolean dead, ground;
    }

    final FxDef def;
    final Host host;
    final FxMolang.Scope scope;
    final List<P> list = new ArrayList<>();
    final double[] loops;
    public double x, y, z, xo, yo, zo;
    double yaw, oyaw, vx, vy, vz, emAge, activeTime, sleepTime, pending, travel;
    boolean expired, started, single, removed;
    FxCore parentEm;
    Bound bound;

    public FxCore(Host host, FxDef def, double x, double y, double z, FxCore parent, boolean single, double yaw) {
        this.host = host;
        this.def = def;
        this.x = this.xo = x;
        this.y = this.yo = y;
        this.z = this.zo = z;
        this.parentEm = parent;
        this.single = single;
        this.yaw = yaw;
        this.oyaw = yaw;
        this.loops = new double[def.emLooping.length];
        scope = new FxMolang.Scope(null, R, def.curves);
        for (int i = 1; i <= 4; i++) scope.set("emitter_random_" + i, R.getAsDouble());
        scope.set("entity_scale", 1);
        emitters++;
    }

    public static int live() {
        return total;
    }

    public static boolean full() {
        return emitters >= MAX_EMITTERS;
    }

    public void bind(Bound bound) {
        this.bound = bound;
    }

    public void stop() {
        if (!expired) {
            expired = true;
            fire(def.emExpiration, null);
        }
    }

    public String material() {
        return def.material;
    }

    void start(JsonElement pre) {
        if (pre != null) FxMolang.prog(pre).run(scope);
        if (def.emCreate != null) def.emCreate.run(scope);
        startLoop();
        fire(def.emCreation, null);
        if (single) {
            emit();
            expired = true;
        }
    }

    public void remove() {
        if (!removed) {
            removed = true;
            emitters--;
            total -= list.size();
            list.clear();
        }
    }

    public boolean alive() {
        return !removed;
    }

    private static double[] rotY(double yaw, double x, double y, double z) {
        double c = Math.cos(yaw * RAD), s = Math.sin(yaw * RAD);
        return new double[]{x * c + z * s, y, -x * s + z * c};
    }

    private static double[] norm(double x, double y, double z) {
        double l = Math.sqrt(x * x + y * y + z * z);
        return l > 1e-9 ? new double[]{x / l, y / l, z / l} : new double[]{0, 0, 0};
    }

    private static double[] randomUnit() {
        double u = R.getAsDouble() * 2 - 1, a = R.getAsDouble() * Math.PI * 2, w = Math.sqrt(1 - u * u);
        return new double[]{w * Math.cos(a), u, w * Math.sin(a)};
    }

    private static double[][] basis(double[] n) {
        double[] ref = Math.abs(n[1]) < 0.99 ? new double[]{0, 1, 0} : new double[]{1, 0, 0};
        double[] a = norm(ref[1] * n[2] - ref[2] * n[1], ref[2] * n[0] - ref[0] * n[2], ref[0] * n[1] - ref[1] * n[0]);
        double[] b = {n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]};
        return new double[][]{a, b};
    }

    private double[][] sample(FxMolang.Scope s) {
        FxDef d = def;
        double[] off = {d.shapeOffset[0].run(s), d.shapeOffset[1].run(s), d.shapeOffset[2].run(s)};
        double[] local = {0, 0, 0};
        double[] center = {0, 0, 0};
        switch (d.shapeType) {
            case "emitter_shape_sphere": {
                double[] u = randomUnit();
                double rad = d.shapeRadius.run(s);
                double k = d.shapeSurface ? rad : rad * Math.cbrt(R.getAsDouble());
                local = new double[]{u[0] * k, u[1] * k, u[2] * k};
                break;
            }
            case "emitter_shape_box": {
                double[] h = {d.shapeHalf[0].run(s), d.shapeHalf[1].run(s), d.shapeHalf[2].run(s)};
                local = new double[]{(R.getAsDouble() * 2 - 1) * h[0], (R.getAsDouble() * 2 - 1) * h[1], (R.getAsDouble() * 2 - 1) * h[2]};
                if (d.shapeSurface) {
                    int face = (int) Math.floor(R.getAsDouble() * 6), axis = face >> 1;
                    local[axis] = (face % 2 == 1 ? -1 : 1) * h[axis];
                }
                break;
            }
            case "emitter_shape_disc": {
                double[] n = norm(d.shapeNormal[0].run(s), d.shapeNormal[1].run(s), d.shapeNormal[2].run(s));
                double[][] ab = basis(n[0] != 0 || n[1] != 0 || n[2] != 0 ? n : new double[]{0, 1, 0});
                double t = R.getAsDouble() * Math.PI * 2, rad = d.shapeRadius.run(s);
                double k = d.shapeSurface ? rad : rad * Math.sqrt(R.getAsDouble());
                double c = Math.cos(t) * k, si = Math.sin(t) * k;
                double[] a = ab[0], b = ab[1];
                local = new double[]{a[0] * c + b[0] * si, a[1] * c + b[1] * si, a[2] * c + b[2] * si};
                break;
            }
            case "emitter_shape_entity_aabb": {
                double[] lo, hi;
                double[] bb = bound != null ? bound.box() : null;
                if (bb != null) {
                    lo = new double[]{bb[0] - bound.x(), bb[1] - bound.y(), bb[2] - bound.z()};
                    hi = new double[]{bb[3] - bound.x(), bb[4] - bound.y(), bb[5] - bound.z()};
                } else {
                    double hw = BOX_W / 2;
                    lo = new double[]{-hw, -BOX_BELOW, -hw};
                    hi = new double[]{hw, BOX_H - BOX_BELOW, hw};
                }
                local = new double[]{lo[0] + R.getAsDouble() * (hi[0] - lo[0]), lo[1] + R.getAsDouble() * (hi[1] - lo[1]), lo[2] + R.getAsDouble() * (hi[2] - lo[2])};
                if (d.shapeSurface) {
                    int face = (int) Math.floor(R.getAsDouble() * 6), axis = face >> 1;
                    local[axis] = face % 2 == 1 ? lo[axis] : hi[axis];
                }
                center = new double[]{(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2};
                break;
            }
            default: {
            }
        }
        double[] dir;
        if (d.shapeDirMode == 0 || d.shapeDirMode == 1) {
            dir = norm(local[0] - center[0], local[1] - center[1], local[2] - center[2]);
            if (d.shapeDirMode == 1) dir = new double[]{-dir[0], -dir[1], -dir[2]};
        } else dir = norm(d.shapeDir[0].run(s), d.shapeDir[1].run(s), d.shapeDir[2].run(s));
        return new double[][]{{off[0] + local[0], off[1] + local[1], off[2] + local[2]}, dir};
    }

    private double[] worldPos(P p) {
        if (!def.localPosition) return new double[]{p.x, p.y, p.z};
        double[] l = def.localRotation ? rotY(yaw, p.x, p.y, p.z) : new double[]{p.x, p.y, p.z};
        return new double[]{x + l[0], y + l[1], z + l[2]};
    }

    P emit() {
        if (total >= CAP) return null;
        FxDef d = def;
        FxMolang.Scope s = new FxMolang.Scope(scope, R, d.curves);
        for (int i = 1; i <= 4; i++) s.set("particle_random_" + i, R.getAsDouble());
        s.set("particle_age", 0);
        s.set("particle_lifetime", 0);
        double[][] pd = sample(s);
        double[] pos = pd[0], dir = pd[1];
        double life = d.maxLife != null ? d.maxLife.run(s) : Double.POSITIVE_INFINITY;
        s.set("particle_lifetime", life);
        double[] v = {0, 0, 0};
        if (d.speedVec != null) v = new double[]{d.speedVec[0].run(s), d.speedVec[1].run(s), d.speedVec[2].run(s)};
        else if (d.speed != null) {
            double k = d.speed.run(s);
            v = new double[]{dir[0] * k, dir[1] * k, dir[2] * k};
        }
        double[] lp = pos;
        if (d.localRotation) {
            lp = rotY(yaw, pos[0], pos[1], pos[2]);
            v = rotY(yaw, v[0], v[1], v[2]);
        }
        double[] wp = d.localPosition ? pos : new double[]{x + lp[0], y + lp[1], z + lp[2]};
        if (d.localVelocity) {
            v[0] += vx;
            v[1] += vy;
            v[2] += vz;
        }
        P p = new P();
        p.scope = s;
        p.x = p.px = wp[0];
        p.y = p.py = wp[1];
        p.z = p.pz = wp[2];
        p.vx = v[0];
        p.vy = v[1];
        p.vz = v[2];
        p.life = life;
        p.rot = d.hasSpin ? d.spinRot.run(s) : 0;
        p.rate = d.hasSpin ? d.spinRate.run(s) : 0;
        p.prot = p.rot;
        double[] nd = norm(v[0], v[1], v[2]);
        p.dx = nd[0];
        p.dy = nd[1];
        p.dz = nd[2];
        if (d.killPlane != null) p.sign = Math.signum(plane(p));
        list.add(p);
        total++;
        fire(d.pCreation, p);
        appearance(p);
        return p;
    }

    private double plane(P p) {
        double[] k = def.killPlane, w = worldPos(p);
        return k[0] * (w[0] - x) + k[1] * (w[1] - y) + k[2] * (w[2] - z) + k[3];
    }

    private void setEmitterVars() {
        scope.set("emitter_age", emAge);
        scope.set("emitter_lifetime", activeTime);
    }

    private void startLoop() {
        setEmitterVars();
        activeTime = def.lifeType.equals("emitter_lifetime_expression") ? Double.POSITIVE_INFINITY : Math.max(0, def.lifeActive.run(scope));
        sleepTime = def.lifeType.equals("emitter_lifetime_looping") ? Math.max(0, def.lifeSleep.run(scope)) : 0;
        emAge = 0;
        started = false;
    }

    void fire(String[] names, P p) {
        for (String n : names) runEvent(def.events.get(n), p, 0);
    }

    private void runEvent(JsonElement el, P p, int depth) {
        if (el == null || !el.isJsonObject() || depth > 8) return;
        JsonObject ev = el.getAsJsonObject();
        FxMolang.Scope s = p != null ? p.scope : scope;
        JsonElement seq = ev.get("sequence");
        if (seq != null && seq.isJsonArray()) for (JsonElement x : seq.getAsJsonArray()) runEvent(x, p, depth + 1);
        JsonElement rnd = ev.get("randomize");
        if (rnd != null && rnd.isJsonArray() && rnd.getAsJsonArray().size() > 0) {
            JsonArray arr = rnd.getAsJsonArray();
            double total = 0;
            for (JsonElement x : arr) total += Math.max(0, FxDef.num(FxDef.get(x, "weight"), 1));
            double k = R.getAsDouble() * total;
            for (JsonElement x : arr) {
                k -= Math.max(0, FxDef.num(FxDef.get(x, "weight"), 1));
                if (k <= 0) {
                    runEvent(x, p, depth + 1);
                    break;
                }
            }
        }
        JsonElement expr = ev.get("expression");
        if (expr != null && expr.isJsonPrimitive() && expr.getAsJsonPrimitive().isString()) FxMolang.prog(expr.getAsString()).run(s);
        JsonElement log = ev.get("log");
        if (log != null && log.isJsonPrimitive() && log.getAsJsonPrimitive().isString()) host.log(def.id, log.getAsString());
        double[] pos = p != null ? worldPos(p) : new double[]{x, y, z};
        JsonElement snd = FxDef.get(ev.get("sound_effect"), "event_name");
        if (snd != null && snd.isJsonPrimitive() && snd.getAsJsonPrimitive().isString()) host.sound(def, snd.getAsString(), pos);
        JsonElement pe = ev.get("particle_effect");
        JsonElement eff = FxDef.get(pe, "effect");
        if (eff != null && eff.isJsonPrimitive() && eff.getAsJsonPrimitive().isString()) {
            FxDef child = host.def(eff.getAsString(), def.id);
            if (child == null) return;
            JsonElement te = FxDef.get(pe, "type");
            String type = te != null && te.isJsonPrimitive() ? te.getAsString() : "emitter";
            JsonElement pre = FxDef.get(pe, "pre_effect_expression");
            if (type.equals("particle") || type.equals("particle_with_velocity")) {
                FxCore em = host.child(child, pos, null, pre, true, yaw);
                if (em != null && type.equals("particle_with_velocity") && p != null && !em.list.isEmpty()) {
                    P last = em.list.get(em.list.size() - 1);
                    last.vx += p.vx;
                    last.vy += p.vy;
                    last.vz += p.vz;
                }
                return;
            }
            host.child(child, pos, type.equals("emitter_bound") ? this : null, pre, false, yaw);
        }
    }

    private void appearance(P p) {
        FxDef d = def;
        FxMolang.Scope s = p.scope;
        s.set("particle_age", p.age);
        s.set("particle_lifetime", p.life);
        if (d.pRender != null) d.pRender.run(s);
        if (d.bill) {
            p.sx = d.size[0].run(s);
            p.sy = d.size[1].run(s);
            if (d.customDir) {
                double[] n = norm(d.custom[0].run(s), d.custom[1].run(s), d.custom[2].run(s));
                p.dx = n[0];
                p.dy = n[1];
                p.dz = n[2];
            } else if (!(d.parametric && d.parDir != null)) {
                double sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy + p.vz * p.vz);
                if (sp > d.minSpeed) {
                    p.dx = p.vx / sp;
                    p.dy = p.vy / sp;
                    p.dz = p.vz / sp;
                }
            }
            if (d.flip) {
                int max = (int) Math.max(1, Math.floor(d.flipMax.run(s)));
                double fps = d.flipStretch && Double.isFinite(p.life) && p.life > 0 ? max / p.life : d.flipFps;
                long frame = (long) Math.floor(p.age * fps);
                frame = d.flipLoop ? frame % max : Math.min(frame, max - 1);
                double bu = d.flipBase[0].run(s) + d.flipStep[0] * frame, bv = d.flipBase[1].run(s) + d.flipStep[1] * frame;
                p.u0 = bu / d.texW;
                p.v0 = bv / d.texH;
                p.u1 = (bu + d.flipSize[0]) / d.texW;
                p.v1 = (bv + d.flipSize[1]) / d.texH;
            } else if (d.uv != null) {
                double u = d.uv[0].run(s), v = d.uv[1].run(s);
                double su = d.uvSize != null ? d.uvSize[0].run(s) : d.texW, sv = d.uvSize != null ? d.uvSize[1].run(s) : d.texH;
                p.u0 = u / d.texW;
                p.v0 = v / d.texH;
                p.u1 = (u + su) / d.texW;
                p.v1 = (v + sv) / d.texH;
            } else {
                p.u0 = 0;
                p.v0 = 0;
                p.u1 = 1;
                p.v1 = 1;
            }
        } else {
            p.sx = 0;
            p.sy = 0;
        }
        if (d.tintMode == 1) {
            p.r = d.tintColor[0].run(s);
            p.g = d.tintColor[1].run(s);
            p.b = d.tintColor[2].run(s);
            p.a = d.tintColor[3].run(s);
        } else if (d.tintMode == 2 && d.stops.length > 0) {
            double t = d.interp.run(s);
            FxDef.Stop[] st = d.stops;
            FxDef.Stop a = st[0], b = st[0];
            double k = 0;
            if (t <= st[0].t()) {
                a = b = st[0];
            } else if (t >= st[st.length - 1].t()) {
                a = b = st[st.length - 1];
            } else {
                for (int i = 1; i < st.length; i++) {
                    if (t <= st[i].t()) {
                        a = st[i - 1];
                        b = st[i];
                        double span = b.t() - a.t();
                        k = (t - a.t()) / (span == 0 ? 1 : span);
                        break;
                    }
                }
            }
            double[] ca = new double[4], cb = new double[4];
            for (int i = 0; i < 4; i++) ca[i] = a.color()[i].run(s);
            if (b == a) cb = ca;
            else for (int i = 0; i < 4; i++) cb[i] = b.color()[i].run(s);
            p.r = ca[0] + (cb[0] - ca[0]) * k;
            p.g = ca[1] + (cb[1] - ca[1]) * k;
            p.b = ca[2] + (cb[2] - ca[2]) * k;
            p.a = ca[3] + (cb[3] - ca[3]) * k;
        } else {
            p.r = p.g = p.b = p.a = 1;
        }
    }

    private void kill(P p) {
        if (p.dead) return;
        p.dead = true;
        fire(def.pExpiration, p);
    }

    private static String blockName(String s) {
        return s.indexOf(':') < 0 ? "minecraft:" + s : s;
    }

    private void stepParticle(P p) {
        FxDef d = def;
        FxMolang.Scope s = p.scope;
        p.px = p.x;
        p.py = p.y;
        p.pz = p.z;
        p.prot = p.rot;
        s.set("particle_age", p.age);
        s.set("particle_lifetime", p.life);
        if (d.pUpdate != null) d.pUpdate.run(s);
        if (p.age >= p.life || (d.expire != null && d.expire.run(s) != 0)) {
            kill(p);
            return;
        }
        if (d.parametric) {
            if (d.parPos != null) {
                double[] l = {d.parPos[0].run(s), d.parPos[1].run(s), d.parPos[2].run(s)};
                if (d.localRotation) l = rotY(yaw, l[0], l[1], l[2]);
                if (d.localPosition) {
                    p.x = l[0];
                    p.y = l[1];
                    p.z = l[2];
                } else {
                    p.x = x + l[0];
                    p.y = y + l[1];
                    p.z = z + l[2];
                }
                p.vx = (p.x - p.px) / DT;
                p.vy = (p.y - p.py) / DT;
                p.vz = (p.z - p.pz) / DT;
            }
            if (d.parDir != null) {
                double[] n = norm(d.parDir[0].run(s), d.parDir[1].run(s), d.parDir[2].run(s));
                p.dx = n[0];
                p.dy = n[1];
                p.dz = n[2];
            }
            if (d.parRot != null) p.rot = d.parRot.run(s);
        } else if (d.dynamic) {
            double drag = d.drag.run(s);
            double ax = d.acc[0].run(s) - drag * p.vx, ay = d.acc[1].run(s) - drag * p.vy, az = d.acc[2].run(s) - drag * p.vz;
            p.vx += ax * DT;
            p.vy += ay * DT;
            p.vz += az * DT;
            double racc = d.racc.run(s) - d.rdrag.run(s) * p.rate;
            p.rate += racc * DT;
            move(p);
            p.rot += p.rate * DT;
        } else {
            p.rot += p.rate * DT;
        }
        if (p.dead) return;
        if (d.killPlane != null) {
            double v = Math.signum(plane(p));
            if (p.sign == 0) p.sign = v;
            else if (v != 0 && v != p.sign) {
                kill(p);
                return;
            }
        }
        if (d.inBlocks != null || d.notInBlocks != null) {
            double[] w = worldPos(p);
            String block = host.block(w[0], w[1], w[2]);
            if (d.inBlocks != null) for (String b : d.inBlocks) {
                if (blockName(b).equals(block)) {
                    kill(p);
                    return;
                }
            }
            if (d.notInBlocks != null) {
                boolean found = false;
                for (String b : d.notInBlocks) if (blockName(b).equals(block)) found = true;
                if (!found) {
                    kill(p);
                    return;
                }
            }
        }
        double next = p.age + DT;
        for (FxDef.Timed t : d.pTimeline) if (t.t() >= p.age && t.t() < next) fire(t.events(), p);
        p.age = next;
        appearance(p);
    }

    private void move(P p) {
        FxDef d = def;
        double dx = p.vx * DT, dy = p.vy * DT, dz = p.vz * DT;
        if (d.collision && !d.localPosition && d.colEnabled.run(p.scope) != 0) {
            double r = d.colRadius;
            double[] got = host.collide(p.x - r, p.y - r, p.z - r, p.x + r, p.y + r, p.z + r, dx, dy, dz);
            boolean hx = got[0] != dx, hy = got[1] != dy, hz = got[2] != dz;
            if (hx || hy || hz) {
                double impact = Math.sqrt((hx ? p.vx * p.vx : 0) + (hy ? p.vy * p.vy : 0) + (hz ? p.vz * p.vz : 0));
                for (FxDef.CollisionEvent e : d.colEvents) if (impact >= e.min()) fire(new String[]{e.event()}, p);
                if (d.colExpire) {
                    p.x += got[0];
                    p.y += got[1];
                    p.z += got[2];
                    kill(p);
                    return;
                }
                if (hx) {
                    p.vx = -p.vx * d.colRest;
                    if (Math.abs(p.vx) < 0.01) p.vx = 0;
                }
                if (hy) {
                    p.vy = -p.vy * d.colRest;
                    if (Math.abs(p.vy) < 0.01) p.vy = 0;
                }
                if (hz) {
                    p.vz = -p.vz * d.colRest;
                    if (Math.abs(p.vz) < 0.01) p.vz = 0;
                }
            }
            if (hy && dy < 0) p.ground = true;
            else if (dy > 0 || (!hy && dy < 0)) p.ground = false;
            dx = got[0];
            dy = got[1];
            dz = got[2];
            if (p.ground && d.colDrag > 0) {
                double h = Math.sqrt(p.vx * p.vx + p.vz * p.vz);
                if (h > 0) {
                    double k = Math.max(0, h - d.colDrag * DT) / h;
                    p.vx *= k;
                    p.vz *= k;
                    dx *= k;
                    dz *= k;
                }
            }
        }
        p.x += dx;
        p.y += dy;
        p.z += dz;
    }

    public void tick() {
        xo = x;
        yo = y;
        zo = z;
        oyaw = yaw;
        FxDef d = def;
        if (bound != null) {
            if (!bound.alive()) {
                bound = null;
                if (!expired) {
                    expired = true;
                    fire(d.emExpiration, null);
                }
            } else {
                vx = (bound.x() - x) / DT;
                vy = (bound.y() - y) / DT;
                vz = (bound.z() - z) / DT;
                x = bound.x();
                y = bound.y();
                z = bound.z();
                yaw = -bound.yaw();
            }
        } else if (parentEm != null) {
            if (!parentEm.alive()) parentEm = null;
            else {
                vx = (parentEm.x - x) / DT;
                vy = (parentEm.y - y) / DT;
                vz = (parentEm.z - z) / DT;
                x = parentEm.x;
                y = parentEm.y;
                z = parentEm.z;
                yaw = parentEm.yaw;
            }
        }
        setEmitterVars();
        if (!expired) {
            if (d.emUpdate != null) d.emUpdate.run(scope);
            boolean active = true, end = false;
            if (d.lifeType.equals("emitter_lifetime_expression")) {
                active = d.lifeActivation.run(scope) != 0;
                end = d.lifeExpiration.run(scope) != 0;
            } else if (emAge >= activeTime) {
                if (d.lifeType.equals("emitter_lifetime_looping")) {
                    active = false;
                    if (emAge >= activeTime + sleepTime) {
                        startLoop();
                        setEmitterVars();
                        active = true;
                    }
                } else {
                    active = !started;
                    end = true;
                }
            }
            if (active) {
                if ("emitter_rate_instant".equals(d.rateType)) {
                    if (!started) {
                        long n = (long) Math.max(0, Math.floor(d.rateNum.run(scope) + 0.5));
                        for (long i = 0; i < n; i++) emit();
                    }
                } else if ("emitter_rate_steady".equals(d.rateType)) {
                    pending += Math.max(0, d.rateNum.run(scope)) * DT;
                    double max = d.rateMax.run(scope);
                    while (pending >= 1) {
                        pending -= 1;
                        if (list.size() < max) emit();
                    }
                } else if ("emitter_rate_manual".equals(d.rateType)) {
                    if (!started) emit();
                }
                started = true;
                double next = emAge + DT;
                for (FxDef.Timed t : d.emTimeline) if (t.t() >= emAge && t.t() < next) fire(t.events(), null);
            }
            if (end) {
                expired = true;
                fire(d.emExpiration, null);
            }
        }
        double moved = Math.sqrt(vx * vx + vy * vy + vz * vz) * DT;
        if (moved > 0) {
            double before = travel;
            travel += moved;
            for (FxDef.Timed t : d.emTravel) if (t.t() > before && t.t() <= travel) fire(t.events(), null);
            for (int i = 0; i < d.emLooping.length; i++) {
                loops[i] += moved;
                while (loops[i] >= d.emLooping[i].distance()) {
                    loops[i] -= d.emLooping[i].distance();
                    fire(d.emLooping[i].events(), null);
                }
            }
        }
        int n = 0;
        for (int i = 0; i < list.size(); i++) {
            P p = list.get(i);
            stepParticle(p);
            if (!p.dead) list.set(n++, p);
            else total--;
        }
        while (list.size() > n) list.remove(list.size() - 1);
        emAge += DT;
        if (expired && list.isEmpty()) remove();
    }

    static void axes(String facing, double px, double py, double pz, double dx, double dy, double dz, double cx, double cy, double cz,
                     double[] camR, double[] camU, double yaw, double[] right, double[] up) {
        double[] dir = norm(dx, dy, dz);
        boolean hasDir = dir[0] != 0 || dir[1] != 0 || dir[2] != 0;
        switch (facing) {
            case "rotate_y": {
                double[] r = norm(camR[0], 0, camR[2]);
                if (r[0] == 0 && r[2] == 0) r = new double[]{1, 0, 0};
                set(right, r);
                set(up, new double[]{0, 1, 0});
                return;
            }
            case "lookat_xyz":
            case "lookat_direction": {
                double[] n = norm(cx - px, cy - py, cz - pz);
                if (facing.equals("lookat_direction") && hasDir) {
                    double[] u = norm(n[1] * dir[2] - n[2] * dir[1], n[2] * dir[0] - n[0] * dir[2], n[0] * dir[1] - n[1] * dir[0]);
                    if (u[0] != 0 || u[1] != 0 || u[2] != 0) {
                        set(right, dir);
                        set(up, u);
                        return;
                    }
                }
                double[] r = norm(n[2], 0, -n[0]);
                if (r[0] == 0 && r[2] == 0) {
                    set(right, camR);
                    set(up, camU);
                    return;
                }
                set(right, r);
                set(up, new double[]{n[1] * r[2] - n[2] * r[1], n[2] * r[0] - n[0] * r[2], n[0] * r[1] - n[1] * r[0]});
                return;
            }
            case "lookat_y": {
                double[] n = norm(cx - px, 0, cz - pz);
                double[] r = norm(n[2], 0, -n[0]);
                if (r[0] == 0 && r[2] == 0) r = norm(camR[0], 0, camR[2]);
                if (r[0] == 0 && r[2] == 0) r = new double[]{1, 0, 0};
                set(right, r);
                set(up, new double[]{0, 1, 0});
                return;
            }
            case "direction_x":
            case "direction_y":
            case "direction_z": {
                if (!hasDir) break;
                double[] a = norm(-dir[2], 0, dir[0]);
                if (a[0] == 0 && a[2] == 0) a = norm(0, dir[2], -dir[1]);
                double[] b = {a[1] * dir[2] - a[2] * dir[1], a[2] * dir[0] - a[0] * dir[2], a[0] * dir[1] - a[1] * dir[0]};
                if (facing.equals("direction_x")) {
                    set(right, dir);
                    set(up, b);
                } else if (facing.equals("direction_y")) {
                    set(right, a);
                    set(up, dir);
                } else {
                    set(right, new double[]{b[1] * dir[2] - b[2] * dir[1], b[2] * dir[0] - b[0] * dir[2], b[0] * dir[1] - b[1] * dir[0]});
                    set(up, b);
                }
                return;
            }
            case "emitter_transform_xy": {
                set(right, rotY(yaw, 1, 0, 0));
                set(up, new double[]{0, 1, 0});
                return;
            }
            case "emitter_transform_xz": {
                set(right, rotY(yaw, 1, 0, 0));
                set(up, rotY(yaw, 0, 0, 1));
                return;
            }
            case "emitter_transform_yz": {
                set(right, rotY(yaw, 0, 0, 1));
                set(up, new double[]{0, 1, 0});
                return;
            }
            default: {
            }
        }
        set(right, camR);
        set(up, camU);
    }

    private static void set(double[] dst, double[] src) {
        dst[0] = src[0];
        dst[1] = src[1];
        dst[2] = src[2];
    }

    public void render(Sink sink, double cx, double cy, double cz, double[] camR, double[] camU, float su0, float su1, float sv0, float sv1, float pt) {
        if (list.isEmpty()) return;
        double ex = xo + (x - xo) * pt, ey = yo + (y - yo) * pt, ez = zo + (z - zo) * pt;
        double ew = oyaw + wrap180(yaw - oyaw) * pt;
        boolean opaque = def.material.equals("particles_opaque");
        double[] right = new double[3], up = new double[3];
        for (P p : list) {
            if (p.sx == 0 && p.sy == 0) continue;
            double px = p.px + (p.x - p.px) * pt, py = p.py + (p.y - p.py) * pt, pz = p.pz + (p.z - p.pz) * pt;
            if (def.localPosition) {
                double[] r = def.localRotation ? rotY(ew, px, py, pz) : new double[]{px, py, pz};
                px = ex + r[0];
                py = ey + r[1];
                pz = ez + r[2];
            }
            axes(def.facing, px, py, pz, p.dx, p.dy, p.dz, cx, cy, cz, camR, camU, ew, right, up);
            double rot = (p.prot + (p.rot - p.prot) * pt) * RAD;
            if (rot != 0) {
                double c = Math.cos(rot), s = Math.sin(rot);
                double r0 = right[0] * c + up[0] * s, r1 = right[1] * c + up[1] * s, r2 = right[2] * c + up[2] * s;
                double u0 = up[0] * c - right[0] * s, u1 = up[1] * c - right[1] * s, u2 = up[2] * c - right[2] * s;
                right[0] = r0;
                right[1] = r1;
                right[2] = r2;
                up[0] = u0;
                up[1] = u1;
                up[2] = u2;
            }
            float ua = (float) (su0 + (su1 - su0) * p.u0), ub = (float) (su0 + (su1 - su0) * p.u1);
            float va = (float) (sv0 + (sv1 - sv0) * p.v0), vb = (float) (sv0 + (sv1 - sv0) * p.v1);
            float cr = clamp(p.r), cg = clamp(p.g), cb = clamp(p.b), ca = opaque ? 1 : clamp(p.a);
            int light = def.lighting ? host.light(px, py, pz) : 0xF000F0;
            double ox = px - cx, oy = py - cy, oz = pz - cz;
            double rx = right[0] * p.sx, ry = right[1] * p.sx, rz = right[2] * p.sx;
            double ux = up[0] * p.sy, uy = up[1] * p.sy, uz = up[2] * p.sy;
            sink.vertex(ox + rx - ux, oy + ry - uy, oz + rz - uz, ub, vb, cr, cg, cb, ca, light);
            sink.vertex(ox + rx + ux, oy + ry + uy, oz + rz + uz, ub, va, cr, cg, cb, ca, light);
            sink.vertex(ox - rx + ux, oy - ry + uy, oz - rz + uz, ua, va, cr, cg, cb, ca, light);
            sink.vertex(ox - rx - ux, oy - ry - uy, oz - rz - uz, ua, vb, cr, cg, cb, ca, light);
        }
    }

    private static double wrap180(double a) {
        return ((a + 180) % 360 + 360) % 360 - 180;
    }

    private static float clamp(double v) {
        return (float) (Double.isNaN(v) ? 0 : v < 0 ? 0 : v > 1 ? 1 : v);
    }
}
