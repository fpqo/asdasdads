package vmrm.fx;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class FxDef {
    static final String C = "minecraft:";
    static final String[] RATES = {"emitter_rate_instant", "emitter_rate_steady", "emitter_rate_manual"};
    static final String[] LIFETIMES = {"emitter_lifetime_looping", "emitter_lifetime_once", "emitter_lifetime_expression"};
    static final String[] SHAPES = {"emitter_shape_point", "emitter_shape_sphere", "emitter_shape_box", "emitter_shape_disc", "emitter_shape_entity_aabb", "emitter_shape_custom"};
    static final FxMolang.Prog ZERO = s -> 0;
    static final FxMolang.Prog ONE = s -> 1;
    private static final Pattern LEAD = Pattern.compile("^\\s*[+-]?(\\d+\\.?\\d*|\\.\\d+)([eE][+-]?\\d+)?");

    public static final class Timed {
        final double t;
        final String[] events;

        Timed(double t, String[] events) {
            this.t = t;
            this.events = events;
        }

        public double t() {
            return t;
        }

        public String[] events() {
            return events;
        }
    }

    public static final class Looping {
        final double distance;
        final String[] events;

        Looping(double distance, String[] events) {
            this.distance = distance;
            this.events = events;
        }

        public double distance() {
            return distance;
        }

        public String[] events() {
            return events;
        }
    }

    public static final class Stop {
        final double t;
        final FxMolang.Prog[] color;

        Stop(double t, FxMolang.Prog[] color) {
            this.t = t;
            this.color = color;
        }

        public double t() {
            return t;
        }

        public FxMolang.Prog[] color() {
            return color;
        }
    }

    public static final class CollisionEvent {
        final String event;
        final double min;

        CollisionEvent(String event, double min) {
            this.event = event;
            this.min = min;
        }

        public String event() {
            return event;
        }

        public double min() {
            return min;
        }
    }

    final String id;
    String material;
    final Map<String, FxMolang.Curve> curves = new HashMap<>();
    JsonObject events = new JsonObject();
    final Map<String, String> sounds = new HashMap<>();
    FxMolang.Prog emCreate, emUpdate;

    String rateType;
    FxMolang.Prog rateNum, rateMax;

    String lifeType;
    FxMolang.Prog lifeActive, lifeSleep, lifeActivation, lifeExpiration;

    String[] emCreation, emExpiration;
    Timed[] emTimeline, emTravel;
    Looping[] emLooping;

    String shapeType;
    FxMolang.Prog[] shapeOffset, shapeHalf, shapeNormal, shapeDir;
    FxMolang.Prog shapeRadius;
    boolean shapeSurface;
    int shapeDirMode;

    boolean localPosition, localRotation, localVelocity;

    FxMolang.Prog pUpdate, pRender;
    FxMolang.Prog speed;
    FxMolang.Prog[] speedVec;
    FxMolang.Prog spinRot, spinRate;
    boolean hasSpin;

    boolean dynamic;
    FxMolang.Prog[] acc;
    FxMolang.Prog drag, racc, rdrag;

    boolean parametric;
    FxMolang.Prog[] parPos, parDir;
    FxMolang.Prog parRot;

    boolean collision;
    FxMolang.Prog colEnabled;
    double colDrag, colRest, colRadius;
    boolean colExpire;
    CollisionEvent[] colEvents;

    FxMolang.Prog maxLife, expire;
    double[] killPlane;
    String[] inBlocks, notInBlocks;

    String[] pCreation, pExpiration;
    Timed[] pTimeline;

    boolean bill;
    FxMolang.Prog[] size;
    String facing;
    boolean customDir;
    double minSpeed;
    FxMolang.Prog[] custom;
    double texW, texH;
    FxMolang.Prog[] uv, uvSize;
    boolean flip;
    FxMolang.Prog[] flipBase;
    double[] flipSize, flipStep;
    double flipFps;
    FxMolang.Prog flipMax;
    boolean flipStretch, flipLoop;

    int tintMode;
    FxMolang.Prog[] tintColor;
    Stop[] stops;
    FxMolang.Prog interp;
    boolean lighting;

    static double parseLead(String s) {
        Matcher m = LEAD.matcher(s);
        if (!m.find()) return Double.NaN;
        try {
            return Double.parseDouble(m.group().trim());
        } catch (NumberFormatException e) {
            return Double.NaN;
        }
    }

    static boolean defined(JsonElement e) {
        return e != null && !e.isJsonNull();
    }

    static JsonObject obj(JsonElement e) {
        return e != null && e.isJsonObject() ? e.getAsJsonObject() : new JsonObject();
    }

    static JsonElement get(JsonElement o, String key) {
        return o != null && o.isJsonObject() ? o.getAsJsonObject().get(key) : null;
    }

    static boolean truthy(JsonElement e) {
        if (!defined(e)) return false;
        if (!e.isJsonPrimitive()) return true;
        JsonPrimitive p = e.getAsJsonPrimitive();
        if (p.isBoolean()) return p.getAsBoolean();
        if (p.isNumber()) {
            double d = p.getAsDouble();
            return d != 0 && !Double.isNaN(d);
        }
        return !p.getAsString().isEmpty();
    }

    static FxMolang.Prog p(JsonElement v, FxMolang.Prog d) {
        return defined(v) ? FxMolang.prog(v) : d;
    }

    static FxMolang.Prog p(JsonElement v) {
        return p(v, ZERO);
    }

    static FxMolang.Prog[] pv(JsonElement v, int n, double... d) {
        FxMolang.Prog[] out = new FxMolang.Prog[n];
        for (int i = 0; i < n; i++) {
            JsonElement x;
            if (v != null && v.isJsonArray()) {
                JsonArray a = v.getAsJsonArray();
                x = i < a.size() ? a.get(i) : null;
            } else x = defined(v) ? v : null;
            double di = d[i];
            out[i] = defined(x) ? FxMolang.prog(x) : s -> di;
        }
        return out;
    }

    static double num(JsonElement v, double d) {
        if (v == null || !v.isJsonPrimitive()) return d;
        JsonPrimitive p = v.getAsJsonPrimitive();
        if (p.isNumber()) {
            double x = p.getAsDouble();
            return Double.isFinite(x) ? x : d;
        }
        if (p.isString()) {
            String s = p.getAsString().trim();
            if (s.isEmpty()) return d;
            try {
                double x = Double.parseDouble(s);
                return Double.isFinite(x) ? x : d;
            } catch (NumberFormatException e) {
                return d;
            }
        }
        return d;
    }

    static String[] names(JsonElement v) {
        if (v == null) return new String[0];
        if (v.isJsonPrimitive() && v.getAsJsonPrimitive().isString()) return new String[]{v.getAsString()};
        if (v.isJsonArray()) {
            List<String> out = new ArrayList<>();
            for (JsonElement e : v.getAsJsonArray()) if (e.isJsonPrimitive() && e.getAsJsonPrimitive().isString()) out.add(e.getAsString());
            return out.toArray(new String[0]);
        }
        return new String[0];
    }

    static Timed[] timeline(JsonElement v) {
        List<Timed> out = new ArrayList<>();
        if (v != null && v.isJsonObject()) {
            for (Map.Entry<String, JsonElement> e : v.getAsJsonObject().entrySet()) {
                double t = parseLead(e.getKey());
                if (Double.isFinite(t)) out.add(new Timed(t, names(e.getValue())));
            }
        }
        out.sort((a, b) -> Double.compare(a.t, b.t));
        return out.toArray(new Timed[0]);
    }

    static double[] parseHex(String s) {
        String h = s.startsWith("#") ? s.substring(1) : s;
        if (h.isEmpty()) return null;
        for (char c : h.toCharArray()) if (Character.digit(c, 16) < 0) return null;
        if (h.length() == 6) return new double[]{hex(h, 0), hex(h, 2), hex(h, 4), 1};
        if (h.length() == 8) return new double[]{hex(h, 2), hex(h, 4), hex(h, 6), hex(h, 0)};
        return null;
    }

    private static double hex(String h, int i) {
        return Integer.parseInt(h.substring(i, i + 2), 16) / 255.0;
    }

    static FxMolang.Prog[] colorProgs(JsonElement v) {
        if (v != null && v.isJsonPrimitive() && v.getAsJsonPrimitive().isString()) {
            double[] c = parseHex(v.getAsString());
            if (c != null) {
                FxMolang.Prog[] out = new FxMolang.Prog[4];
                for (int i = 0; i < 4; i++) {
                    double x = c[i];
                    out[i] = s -> x;
                }
                return out;
            }
            return new FxMolang.Prog[]{ONE, ONE, ONE, ONE};
        }
        if (v != null && v.isJsonArray()) {
            JsonArray a = v.getAsJsonArray();
            FxMolang.Prog[] out = new FxMolang.Prog[4];
            for (int i = 0; i < 4; i++) out[i] = p(i < a.size() ? a.get(i) : null, ONE);
            return out;
        }
        return new FxMolang.Prog[]{ONE, ONE, ONE, ONE};
    }

    static Stop[] gradient(JsonElement g) {
        List<Stop> out = new ArrayList<>();
        if (g != null && g.isJsonArray()) {
            JsonArray a = g.getAsJsonArray();
            for (int i = 0; i < a.size(); i++) out.add(new Stop(a.size() > 1 ? (double) i / (a.size() - 1) : 0, colorProgs(a.get(i))));
        } else if (g != null && g.isJsonObject()) {
            for (Map.Entry<String, JsonElement> e : g.getAsJsonObject().entrySet()) {
                double t = parseLead(e.getKey());
                if (Double.isFinite(t)) out.add(new Stop(t, colorProgs(e.getValue())));
            }
            out.sort((a, b) -> Double.compare(a.t, b.t));
        }
        return out.toArray(new Stop[0]);
    }

    private final JsonObject components;

    private JsonElement g(String key) {
        return components.get(C + key);
    }

    private String firstOf(String[] keys) {
        for (String k : keys) if (components.has(C + k)) return k;
        return null;
    }

    public FxDef(String id, JsonObject root) {
        this.id = id;
        JsonObject pe = obj(root.get("particle_effect"));
        components = obj(pe.get("components"));
        JsonObject desc = obj(pe.get("description"));
        JsonElement mat = get(desc.get("basic_render_parameters"), "material");
        material = mat != null && mat.isJsonPrimitive() ? mat.getAsString() : "particles_alpha";
        if (pe.get("events") != null && pe.get("events").isJsonObject()) events = pe.getAsJsonObject("events");
        JsonObject vm = obj(root.get("vmrm"));
        for (Map.Entry<String, JsonElement> e : obj(vm.get("sounds")).entrySet()) {
            if (e.getValue().isJsonPrimitive()) sounds.put(e.getKey(), e.getValue().getAsString());
        }
        readCurves(obj(pe.get("curves")));

        JsonObject ei = obj(g("emitter_initialization"));
        emCreate = defined(ei.get("creation_expression")) ? p(ei.get("creation_expression")) : null;
        emUpdate = defined(ei.get("per_update_expression")) ? p(ei.get("per_update_expression")) : null;

        rateType = firstOf(RATES);
        if (rateType != null) {
            JsonObject r = obj(g(rateType));
            JsonElement n = defined(r.get("num_particles")) ? r.get("num_particles") : r.get("spawn_rate");
            double def = rateType.equals("emitter_rate_instant") ? 10 : 1;
            rateNum = p(n, s -> def);
            rateMax = p(r.get("max_particles"), s -> 50);
        }

        lifeType = firstOf(LIFETIMES);
        if (lifeType == null) lifeType = "emitter_lifetime_once";
        JsonObject life = obj(g(lifeType));
        lifeActive = p(life.get("active_time"), s -> 10);
        lifeSleep = p(life.get("sleep_time"));
        lifeActivation = p(life.get("activation_expression"), ONE);
        lifeExpiration = p(life.get("expiration_expression"));

        JsonObject le = obj(g("emitter_lifetime_events"));
        emCreation = names(le.get("creation_event"));
        emExpiration = names(le.get("expiration_event"));
        emTimeline = timeline(le.get("timeline"));
        emTravel = timeline(le.get("travel_distance_events"));
        List<Looping> loops = new ArrayList<>();
        JsonElement lt = le.get("looping_travel_distance_events");
        if (lt != null && lt.isJsonArray()) {
            for (JsonElement x : lt.getAsJsonArray()) {
                double d = num(get(x, "distance"), 1);
                JsonElement ev = defined(get(x, "effects")) ? get(x, "effects") : get(x, "events");
                if (d > 0) loops.add(new Looping(d, names(ev)));
            }
        }
        emLooping = loops.toArray(new Looping[0]);

        shapeType = firstOf(SHAPES);
        if (shapeType == null) shapeType = "emitter_shape_point";
        JsonObject sh = obj(g(shapeType));
        JsonElement pn = sh.get("plane_normal");
        JsonElement normal;
        if (pn == null || pn.isJsonNull()) normal = vec(0, 1, 0);
        else if (pn.isJsonPrimitive() && pn.getAsString().equals("x")) normal = vec(1, 0, 0);
        else if (pn.isJsonPrimitive() && pn.getAsString().equals("z")) normal = vec(0, 0, 1);
        else if (pn.isJsonPrimitive() && pn.getAsString().equals("y")) normal = vec(0, 1, 0);
        else normal = pn;
        shapeOffset = pv(sh.get("offset"), 3, 0, 0, 0);
        shapeRadius = p(sh.get("radius"), ONE);
        shapeHalf = pv(sh.get("half_dimensions"), 3, 0, 0, 0);
        shapeNormal = pv(normal, 3, 0, 1, 0);
        shapeSurface = truthy(sh.get("surface_only"));
        JsonElement dir = sh.get("direction");
        if (dir != null && dir.isJsonPrimitive() && dir.getAsString().equals("inwards")) shapeDirMode = 1;
        else if (dir != null && dir.isJsonArray()) {
            shapeDirMode = 2;
            shapeDir = pv(dir, 3, 0, 0, 0);
        } else if (shapeType.equals("emitter_shape_point") || shapeType.equals("emitter_shape_custom")) {
            shapeDirMode = 2;
            shapeDir = pv(null, 3, 0, 0, 0);
        } else shapeDirMode = 0;

        JsonObject ls = obj(g("emitter_local_space"));
        localPosition = truthy(ls.get("position"));
        localRotation = truthy(ls.get("rotation")) && localPosition;
        localVelocity = truthy(ls.get("velocity"));

        JsonObject pi = obj(g("particle_initialization"));
        pUpdate = defined(pi.get("per_update_expression")) ? p(pi.get("per_update_expression")) : null;
        pRender = defined(pi.get("per_render_expression")) ? p(pi.get("per_render_expression")) : null;

        JsonElement sp = g("particle_initial_speed");
        if (sp != null && sp.isJsonArray()) speedVec = pv(sp, 3, 0, 0, 0);
        else if (sp != null) speed = p(sp);

        JsonElement spin = g("particle_initial_spin");
        if (spin != null) {
            hasSpin = true;
            spinRot = p(get(spin, "rotation"));
            spinRate = p(get(spin, "rotation_rate"));
        }

        JsonElement dyn = g("particle_motion_dynamic");
        JsonElement par = g("particle_motion_parametric");
        if (par != null) {
            parametric = true;
            parPos = defined(get(par, "relative_position")) ? pv(get(par, "relative_position"), 3, 0, 0, 0) : null;
            parDir = defined(get(par, "direction")) ? pv(get(par, "direction"), 3, 0, 0, 0) : null;
            parRot = defined(get(par, "rotation")) ? p(get(par, "rotation")) : null;
        }
        if (dyn != null) {
            dynamic = true;
            acc = pv(get(dyn, "linear_acceleration"), 3, 0, 0, 0);
            drag = p(get(dyn, "linear_drag_coefficient"));
            racc = p(get(dyn, "rotation_acceleration"));
            rdrag = p(get(dyn, "rotation_drag_coefficient"));
        }

        JsonElement col = g("particle_motion_collision");
        if (col != null) {
            collision = true;
            colEnabled = p(get(col, "enabled"), ONE);
            colDrag = num(get(col, "collision_drag"), 0);
            colRest = num(get(col, "coefficient_of_restitution"), 0);
            colRadius = Math.max(0.001, num(get(col, "collision_radius"), 0.1));
            colExpire = truthy(get(col, "expire_on_contact"));
            List<CollisionEvent> evs = new ArrayList<>();
            JsonElement ce = get(col, "events");
            List<JsonElement> list = new ArrayList<>();
            if (ce != null && ce.isJsonArray()) ce.getAsJsonArray().forEach(list::add);
            else if (truthy(ce)) list.add(ce);
            for (JsonElement e : list) {
                JsonElement name = get(e, "event");
                String n = name != null && name.isJsonPrimitive() ? name.getAsString() : "";
                if (!n.isEmpty()) evs.add(new CollisionEvent(n, num(get(e, "min_speed"), 2)));
            }
            colEvents = evs.toArray(new CollisionEvent[0]);
        }

        JsonObject lte = obj(g("particle_lifetime_expression"));
        maxLife = defined(lte.get("max_lifetime")) ? p(lte.get("max_lifetime")) : null;
        expire = defined(lte.get("expiration_expression")) ? p(lte.get("expiration_expression")) : null;

        JsonElement kp = g("particle_kill_plane");
        if (kp != null && kp.isJsonArray() && kp.getAsJsonArray().size() >= 4) {
            killPlane = new double[4];
            for (int i = 0; i < 4; i++) killPlane[i] = num(kp.getAsJsonArray().get(i), 0);
        }
        inBlocks = blocks(g("particle_expire_if_in_blocks"));
        notInBlocks = blocks(g("particle_expire_if_not_in_blocks"));

        JsonObject pev = obj(g("particle_lifetime_events"));
        pCreation = names(pev.get("creation_event"));
        pExpiration = names(pev.get("expiration_event"));
        pTimeline = timeline(pev.get("timeline"));

        JsonElement bb = g("particle_appearance_billboard");
        if (bb != null) {
            bill = true;
            size = pv(get(bb, "size"), 2, 0.1, 0.1);
            JsonElement fm = defined(get(bb, "facing_camera_mode")) ? get(bb, "facing_camera_mode") : get(bb, "face_camera_mode");
            facing = fm != null && fm.isJsonPrimitive() ? fm.getAsString() : "rotate_xyz";
            JsonElement dm = get(get(bb, "direction"), "mode");
            String mode = dm != null && dm.isJsonPrimitive() ? dm.getAsString() : "";
            customDir = mode.equals("custom") || mode.equals("custom_direction");
            minSpeed = num(get(get(bb, "direction"), "min_speed_threshold"), 0.01);
            custom = pv(get(get(bb, "direction"), "custom_direction"), 3, 0, 0, 0);
            JsonObject uvo = obj(get(bb, "uv"));
            texW = Math.max(1e-6, num(uvo.get("texture_width"), 1));
            texH = Math.max(1e-6, num(uvo.get("texture_height"), 1));
            uv = defined(uvo.get("uv")) ? pv(uvo.get("uv"), 2, 0, 0) : null;
            uvSize = defined(uvo.get("uv_size")) ? pv(uvo.get("uv_size"), 2, 1, 1) : null;
            JsonElement fb = uvo.get("flipbook");
            if (fb != null && fb.isJsonObject()) {
                flip = true;
                flipBase = pv(get(fb, "base_UV"), 2, 0, 0);
                flipSize = new double[]{num(at(get(fb, "size_UV"), 0), 1), num(at(get(fb, "size_UV"), 1), 1)};
                flipStep = new double[]{num(at(get(fb, "step_UV"), 0), 0), num(at(get(fb, "step_UV"), 1), 0)};
                flipFps = num(get(fb, "frames_per_second"), 8);
                flipMax = p(get(fb, "max_frame"), ONE);
                flipStretch = truthy(get(fb, "stretch_to_lifetime"));
                flipLoop = truthy(get(fb, "loop"));
            }
        }

        JsonElement tint = g("particle_appearance_tinting");
        JsonElement color = get(tint, "color");
        if (color == null) {
            tintMode = 0;
        } else if (color.isJsonObject() && color.getAsJsonObject().has("gradient")) {
            tintMode = 2;
            stops = gradient(color.getAsJsonObject().get("gradient"));
            interp = p(color.getAsJsonObject().get("interpolant"));
        } else {
            tintMode = 1;
            tintColor = colorProgs(color);
        }
        lighting = g("particle_appearance_lighting") != null;
    }

    private static JsonElement at(JsonElement a, int i) {
        return a != null && a.isJsonArray() && i < a.getAsJsonArray().size() ? a.getAsJsonArray().get(i) : null;
    }

    private static JsonArray vec(double x, double y, double z) {
        JsonArray a = new JsonArray();
        a.add(new JsonPrimitive(x));
        a.add(new JsonPrimitive(y));
        a.add(new JsonPrimitive(z));
        return a;
    }

    private static String[] blocks(JsonElement v) {
        if (v == null || !v.isJsonArray()) return null;
        List<String> out = new ArrayList<>();
        for (JsonElement e : v.getAsJsonArray()) out.add(e.isJsonPrimitive() ? e.getAsString() : e.toString());
        return out.toArray(new String[0]);
    }

    private void readCurves(JsonObject src) {
        for (Map.Entry<String, JsonElement> e : src.entrySet()) {
            JsonElement c = e.getValue();
            if (c == null || !c.isJsonObject()) continue;
            String key = e.getKey().toLowerCase(Locale.ROOT);
            if (key.startsWith("variable.")) key = key.substring(9);
            else if (key.startsWith("v.")) key = key.substring(2);
            FxMolang.Curve curve = new FxMolang.Curve();
            JsonElement type = get(c, "type");
            curve.type = type != null && type.isJsonPrimitive() ? type.getAsString() : "linear";
            curve.input = p(get(c, "input"));
            curve.range = p(get(c, "horizontal_range"), ONE);
            JsonElement nodes = get(c, "nodes");
            if (curve.type.equals("bezier_chain")) {
                List<FxMolang.ChainKey> keys = new ArrayList<>();
                if (nodes != null && nodes.isJsonObject()) {
                    for (Map.Entry<String, JsonElement> n : nodes.getAsJsonObject().entrySet()) {
                        double t = parseLead(n.getKey());
                        if (!Double.isFinite(t)) continue;
                        JsonElement o = n.getValue();
                        double v = num(get(o, "value"), 0), sl = num(get(o, "slope"), 0);
                        FxMolang.ChainKey k = new FxMolang.ChainKey();
                        k.t = t;
                        k.left = num(get(o, "left_value"), v);
                        k.right = num(get(o, "right_value"), v);
                        k.ls = num(get(o, "left_slope"), sl);
                        k.rs = num(get(o, "right_slope"), sl);
                        keys.add(k);
                    }
                }
                keys.sort((a, b) -> Double.compare(a.t, b.t));
                curve.keys = keys.toArray(new FxMolang.ChainKey[0]);
            } else if (nodes != null && nodes.isJsonArray()) {
                JsonArray a = nodes.getAsJsonArray();
                curve.nodes = new double[a.size()];
                for (int i = 0; i < a.size(); i++) curve.nodes[i] = num(a.get(i), 0);
            }
            curves.put(key, curve);
        }
    }
}
