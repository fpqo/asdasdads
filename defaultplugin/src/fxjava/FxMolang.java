package vmrm.fx;

import com.google.gson.JsonElement;
import com.google.gson.JsonPrimitive;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.DoubleSupplier;

public final class FxMolang {
    public interface Prog {
        double run(Scope s);
    }

    public interface Query {
        double get(String name, double[] args);
    }

    interface X {
        double ev(Scope s, Frame f);
    }

    static final class Frame {
        int flow;
        double ret;
    }

    public static final class ChainKey {
        double t, left, right, ls, rs;
    }

    public static final class Curve {
        String type;
        Prog input;
        Prog range;
        double[] nodes = new double[0];
        ChainKey[] keys = new ChainKey[0];
    }

    public static final class Scope {
        public final Map<String, Double> vars = new HashMap<>();
        public final Scope parent;
        final Map<String, Double> temps = new HashMap<>();
        final Map<String, Double> ctx = new HashMap<>();
        public final Map<String, Curve> curves;
        public final DoubleSupplier rand;
        public Query query;

        public Scope(Scope parent, DoubleSupplier rand, Map<String, Curve> curves) {
            this.parent = parent;
            this.rand = rand;
            this.curves = curves;
            this.query = parent != null ? parent.query : (n, a) -> 0;
        }

        public void set(String key, double value) {
            vars.put(key, value);
        }
    }

    private static final Prog ZERO = s -> 0;
    private static final double RAD = Math.PI / 180;
    private static final String[] OPS = {"??", "<=", ">=", "==", "!=", "&&", "||", "->"};
    private static final String SINGLE = "+-*/()<>!?:,;={}[]";
    private static final Map<String, Prog> CACHE = new ConcurrentHashMap<>();
    private static final Map<String, Integer> ARITY = new HashMap<>();
    private static final String[] EASE_KINDS = {"quad", "cubic", "quart", "quint", "sine", "expo", "circ", "back", "elastic", "bounce"};

    static {
        String[] one = {"abs", "acos", "asin", "atan", "ceil", "cos", "exp", "floor", "hermite_blend", "ln", "min_angle", "round", "sin", "sqrt", "trunc", "sign"};
        String[] two = {"atan2", "max", "min", "mod", "pow", "random", "random_integer", "copy_sign"};
        String[] three = {"clamp", "die_roll", "die_roll_integer", "lerp", "lerprotate", "inverse_lerp"};
        for (String n : one) ARITY.put(n, 1);
        for (String n : two) ARITY.put(n, 2);
        for (String n : three) ARITY.put(n, 3);
        for (String k : EASE_KINDS) for (String m : new String[]{"in", "out", "in_out"}) ARITY.put("ease_" + m + "_" + k, 3);
    }

    private FxMolang() {
    }

    private enum K {NUM, ID, OP, STR}

    private static final class Tok {
        final K k;
        final String v;
        final double n;

        Tok(K k, String v, double n) {
            this.k = k;
            this.v = v;
            this.n = n;
        }
    }

    private static boolean idStart(char c) {
        return c == '_' || (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');
    }

    private static boolean idPart(char c) {
        return idStart(c) || (c >= '0' && c <= '9');
    }

    private static boolean digit(char c) {
        return c >= '0' && c <= '9';
    }

    private static List<Tok> lex(String src) {
        List<Tok> out = new ArrayList<>();
        int i = 0, n = src.length();
        while (i < n) {
            char c = src.charAt(i);
            if (Character.isWhitespace(c)) {
                i++;
                continue;
            }
            if (digit(c) || (c == '.' && i + 1 < n && digit(src.charAt(i + 1)))) {
                int j = i;
                if (c == '.') {
                    j++;
                    while (j < n && digit(src.charAt(j))) j++;
                } else {
                    while (j < n && digit(src.charAt(j))) j++;
                    if (j < n && src.charAt(j) == '.') {
                        j++;
                        while (j < n && digit(src.charAt(j))) j++;
                    }
                }
                if (j < n && (src.charAt(j) == 'e' || src.charAt(j) == 'E')) {
                    int k = j + 1;
                    if (k < n && (src.charAt(k) == '+' || src.charAt(k) == '-')) k++;
                    if (k < n && digit(src.charAt(k))) {
                        while (k < n && digit(src.charAt(k))) k++;
                        j = k;
                    }
                }
                String text = src.substring(i, j);
                if (j < n && (src.charAt(j) == 'f' || src.charAt(j) == 'F')) j++;
                out.add(new Tok(K.NUM, src.substring(i, j), Double.parseDouble(text)));
                i = j;
                continue;
            }
            if (idStart(c)) {
                int j = i;
                while (true) {
                    while (j < n && idPart(src.charAt(j))) j++;
                    if (j + 1 < n && src.charAt(j) == '.' && idStart(src.charAt(j + 1))) {
                        j++;
                        continue;
                    }
                    break;
                }
                out.add(new Tok(K.ID, src.substring(i, j).toLowerCase(Locale.ROOT), 0));
                i = j;
                continue;
            }
            if (c == '\'') {
                int end = src.indexOf('\'', i + 1);
                if (end < 0) throw new IllegalArgumentException("Unclosed string");
                out.add(new Tok(K.STR, src.substring(i + 1, end), 0));
                i = end + 1;
                continue;
            }
            if (i + 1 < n) {
                String two = src.substring(i, i + 2);
                boolean found = false;
                for (String op : OPS) if (op.equals(two)) found = true;
                if (found) {
                    out.add(new Tok(K.OP, two, 0));
                    i += 2;
                    continue;
                }
            }
            if (SINGLE.indexOf(c) >= 0) {
                out.add(new Tok(K.OP, String.valueOf(c), 0));
                i++;
                continue;
            }
            throw new IllegalArgumentException("Unexpected " + c);
        }
        return out;
    }

    private static double easeOutBounce(double t) {
        double n = 7.5625, d = 2.75;
        if (t < 1 / d) return n * t * t;
        if (t < 2 / d) {
            t -= 1.5 / d;
            return n * t * t + .75;
        }
        if (t < 2.5 / d) {
            t -= 2.25 / d;
            return n * t * t + .9375;
        }
        t -= 2.625 / d;
        return n * t * t + .984375;
    }

    private static double easeIn(String kind, double t) {
        switch (kind) {
            case "quad": return t * t;
            case "cubic": return t * t * t;
            case "quart": return t * t * t * t;
            case "quint": return t * t * t * t * t;
            case "sine": return 1 - Math.cos(t * Math.PI / 2);
            case "expo": return t == 0 ? 0 : Math.pow(2, 10 * t - 10);
            case "circ": return 1 - Math.sqrt(1 - t * t);
            case "back": return 2.70158 * t * t * t - 1.70158 * t * t;
            case "elastic": return t == 0 ? 0 : t == 1 ? 1 : -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 10.75) * (2 * Math.PI / 3));
            case "bounce": return 1 - easeOutBounce(1 - t);
            default: return t;
        }
    }

    static double ease(String name, double t) {
        String mode, kind;
        if (name.startsWith("ease_in_out_")) {
            mode = "in_out";
            kind = name.substring(12);
        } else if (name.startsWith("ease_in_")) {
            mode = "in";
            kind = name.substring(8);
        } else if (name.startsWith("ease_out_")) {
            mode = "out";
            kind = name.substring(9);
        } else return t;
        if (mode.equals("in")) return easeIn(kind, t);
        if (mode.equals("out")) return 1 - easeIn(kind, 1 - t);
        return t < .5 ? easeIn(kind, 2 * t) / 2 : 1 - easeIn(kind, 2 - 2 * t) / 2;
    }

    private static double minAngle(double a) {
        return ((a + 180) % 360 + 360) % 360 - 180;
    }

    private static double round(double x) {
        return Math.floor(x + 0.5);
    }

    private static double trunc(double x) {
        return x < 0 ? Math.ceil(x) : Math.floor(x);
    }

    private static double mathCall(String name, X[] a, Scope s, Frame f) {
        switch (name) {
            case "abs": return Math.abs(a[0].ev(s, f));
            case "acos": return Math.acos(a[0].ev(s, f)) / RAD;
            case "asin": return Math.asin(a[0].ev(s, f)) / RAD;
            case "atan": return Math.atan(a[0].ev(s, f)) / RAD;
            case "atan2": {
                double y = a[0].ev(s, f), x = a[1].ev(s, f);
                return Math.atan2(y, x) / RAD;
            }
            case "ceil": return Math.ceil(a[0].ev(s, f));
            case "clamp": {
                double v = a[0].ev(s, f), lo = a[1].ev(s, f), hi = a[2].ev(s, f);
                return Math.min(Math.max(v, lo), hi);
            }
            case "cos": return Math.cos(a[0].ev(s, f) * RAD);
            case "die_roll": {
                double n = a[0].ev(s, f), lo = a[1].ev(s, f), hi = a[2].ev(s, f), t = 0;
                for (int i = 0; i < n; i++) t += lo + s.rand.getAsDouble() * (hi - lo);
                return t;
            }
            case "die_roll_integer": {
                double n = a[0].ev(s, f), lo = round(a[1].ev(s, f)), hi = round(a[2].ev(s, f)), t = 0;
                for (int i = 0; i < n; i++) t += lo + Math.floor(s.rand.getAsDouble() * (hi - lo + 1));
                return t;
            }
            case "exp": return Math.exp(a[0].ev(s, f));
            case "floor": return Math.floor(a[0].ev(s, f));
            case "hermite_blend": {
                double t = a[0].ev(s, f);
                return 3 * t * t - 2 * t * t * t;
            }
            case "lerp": {
                double x = a[0].ev(s, f), y = a[1].ev(s, f), t = a[2].ev(s, f);
                return x + (y - x) * t;
            }
            case "lerprotate": {
                double x = a[0].ev(s, f), y = a[1].ev(s, f), t = a[2].ev(s, f);
                return x + minAngle(y - x) * t;
            }
            case "ln": return Math.log(a[0].ev(s, f));
            case "max": {
                double x = a[0].ev(s, f), y = a[1].ev(s, f);
                return Math.max(x, y);
            }
            case "min": {
                double x = a[0].ev(s, f), y = a[1].ev(s, f);
                return Math.min(x, y);
            }
            case "min_angle": return minAngle(a[0].ev(s, f));
            case "mod": {
                double x = a[0].ev(s, f), y = a[1].ev(s, f);
                return x % y;
            }
            case "pow": {
                double x = a[0].ev(s, f), y = a[1].ev(s, f);
                return Math.pow(x, y);
            }
            case "random": {
                double x = a[0].ev(s, f), y = a[1].ev(s, f);
                return x + s.rand.getAsDouble() * (y - x);
            }
            case "random_integer": {
                double x = round(a[0].ev(s, f)), y = round(a[1].ev(s, f));
                return x + Math.floor(s.rand.getAsDouble() * (y - x + 1));
            }
            case "round": return round(a[0].ev(s, f));
            case "sin": return Math.sin(a[0].ev(s, f) * RAD);
            case "sqrt": return Math.sqrt(a[0].ev(s, f));
            case "trunc": return trunc(a[0].ev(s, f));
            case "sign": {
                double x = a[0].ev(s, f);
                return x > 0 ? 1 : x < 0 ? -1 : 0;
            }
            case "copy_sign": {
                double x = Math.abs(a[0].ev(s, f)), y = a[1].ev(s, f);
                return y < 0 || (y == 0 && 1 / y < 0) ? -x : x;
            }
            case "inverse_lerp": {
                double x = a[0].ev(s, f), y = a[1].ev(s, f), t = a[2].ev(s, f);
                return y == x ? 0 : (t - x) / (y - x);
            }
            default: {
                double x = a[0].ev(s, f), y = a[1].ev(s, f), t = a[2].ev(s, f);
                return x + (y - x) * ease(name, t);
            }
        }
    }

    private static final class Ref {
        final char space;
        final String key;

        Ref(char space, String key) {
            this.space = space;
            this.key = key;
        }
    }

    private static Ref refOf(String id) {
        String[][] prefixes = {{"variable.", "v"}, {"v.", "v"}, {"temp.", "t"}, {"t.", "t"}, {"context.", "c"}, {"c.", "c"}};
        for (String[] p : prefixes) {
            if (id.startsWith(p[0]) && id.length() > p[0].length()) return new Ref(p[1].charAt(0), id.substring(p[0].length()));
        }
        return null;
    }

    private static boolean has(Map<String, Double> map, String key) {
        if (map.containsKey(key)) return true;
        String p = key + ".";
        for (String k : map.keySet()) if (k.startsWith(p)) return true;
        return false;
    }

    public static double readVar(Scope s, String key) {
        if (s.curves != null) {
            Curve c = s.curves.get(key);
            if (c != null) return evalCurve(c, s);
        }
        for (Scope x = s; x != null; x = x.parent) {
            Double v = x.vars.get(key);
            if (v != null) return v;
        }
        return 0;
    }

    private static boolean defined(Scope s, Ref r) {
        if (r.space == 't') return has(s.temps, r.key);
        if (r.space == 'c') return has(s.ctx, r.key);
        if (s.curves != null && s.curves.containsKey(r.key)) return true;
        for (Scope x = s; x != null; x = x.parent) if (has(x.vars, r.key)) return true;
        return false;
    }

    private static X read(Ref r) {
        String k = r.key;
        if (r.space == 't') return (s, f) -> s.temps.getOrDefault(k, 0.0);
        if (r.space == 'c') return (s, f) -> s.ctx.getOrDefault(k, 0.0);
        return (s, f) -> readVar(s, k);
    }

    private static X write(Ref r, X val) {
        String k = r.key;
        if (r.space == 't') return (s, f) -> {
            double v = val.ev(s, f);
            s.temps.put(k, v);
            return v;
        };
        if (r.space == 'c') return (s, f) -> {
            double v = val.ev(s, f);
            s.ctx.put(k, v);
            return v;
        };
        return (s, f) -> {
            double v = val.ev(s, f);
            s.vars.put(k, v);
            return v;
        };
    }

    private static boolean truthy(double v) {
        return v != 0 && !Double.isNaN(v);
    }

    private static final class Parser {
        final List<Tok> toks;
        int p;
        boolean simple;

        Parser(List<Tok> toks) {
            this.toks = toks;
        }

        Tok peek() {
            return p < toks.size() ? toks.get(p) : null;
        }

        Tok at(int i) {
            return i < toks.size() ? toks.get(i) : null;
        }

        boolean is(String v) {
            Tok t = peek();
            return t != null && t.k == K.OP && t.v.equals(v);
        }

        void eat(String v) {
            if (!is(v)) throw new IllegalArgumentException("Expected " + v);
            p++;
        }

        List<X> statements(String end) {
            List<X> list = new ArrayList<>();
            int semis = 0;
            while (peek() != null && !(end != null && is(end))) {
                if (is(";")) {
                    p++;
                    semis++;
                    continue;
                }
                list.add(statement());
                if (peek() != null && !(end != null && is(end))) {
                    eat(";");
                    semis++;
                }
            }
            simple = semis == 0 && list.size() == 1;
            return list;
        }

        X statement() {
            Tok t = peek();
            if (t.k == K.ID) {
                if (t.v.equals("return")) {
                    p++;
                    X e = expr();
                    return (s, f) -> {
                        double v = e.ev(s, f);
                        if (f.flow == 0) {
                            f.flow = 3;
                            f.ret = v;
                        }
                        return v;
                    };
                }
                if (t.v.equals("break")) {
                    p++;
                    return (s, f) -> {
                        f.flow = 1;
                        return 0;
                    };
                }
                if (t.v.equals("continue")) {
                    p++;
                    return (s, f) -> {
                        f.flow = 2;
                        return 0;
                    };
                }
                Tok next = at(p + 1);
                if (t.v.equals("loop") && next != null && next.v.equals("(")) {
                    p += 2;
                    X n = expr();
                    eat(",");
                    X body = expr();
                    eat(")");
                    return (s, f) -> {
                        long count = (long) Math.min(1024, Math.max(0, round(n.ev(s, f))));
                        for (long i = 0; i < count; i++) {
                            body.ev(s, f);
                            if (f.flow == 1) {
                                f.flow = 0;
                                break;
                            }
                            if (f.flow == 2) {
                                f.flow = 0;
                                continue;
                            }
                            if (f.flow == 3) break;
                        }
                        return 0;
                    };
                }
                Ref r = refOf(t.v);
                if (r != null && next != null && next.k == K.OP && next.v.equals("=")) {
                    p += 2;
                    return write(r, expr());
                }
            }
            return expr();
        }

        X block() {
            eat("{");
            List<X> list = statements("}");
            eat("}");
            X[] arr = list.toArray(new X[0]);
            return (s, f) -> {
                for (X x : arr) {
                    x.ev(s, f);
                    if (f.flow != 0) break;
                }
                return 0;
            };
        }

        X expr() {
            return coalesce();
        }

        X coalesce() {
            int start = p;
            Tok first = peek();
            X a = ternary();
            if (!is("??")) return a;
            Ref r = first != null && first.k == K.ID && p == start + 1 ? refOf(first.v) : null;
            p++;
            X b = coalesce();
            if (r == null) return a;
            return (s, f) -> defined(s, r) ? a.ev(s, f) : b.ev(s, f);
        }

        X ternary() {
            X c = or();
            if (!is("?")) return c;
            p++;
            X a = ternary();
            if (!is(":")) return (s, f) -> truthy(c.ev(s, f)) ? a.ev(s, f) : 0;
            p++;
            X b = ternary();
            return (s, f) -> truthy(c.ev(s, f)) ? a.ev(s, f) : b.ev(s, f);
        }

        X or() {
            X a = and();
            while (is("||")) {
                p++;
                X l = a, r = and();
                a = (s, f) -> truthy(l.ev(s, f)) || truthy(r.ev(s, f)) ? 1 : 0;
            }
            return a;
        }

        X and() {
            X a = eq();
            while (is("&&")) {
                p++;
                X l = a, r = eq();
                a = (s, f) -> truthy(l.ev(s, f)) && truthy(r.ev(s, f)) ? 1 : 0;
            }
            return a;
        }

        X eq() {
            X a = cmp();
            while (is("==") || is("!=")) {
                boolean e = is("==");
                p++;
                X l = a, r = cmp();
                a = e ? (s, f) -> l.ev(s, f) == r.ev(s, f) ? 1 : 0 : (s, f) -> l.ev(s, f) != r.ev(s, f) ? 1 : 0;
            }
            return a;
        }

        X cmp() {
            X a = add();
            while (is("<") || is("<=") || is(">") || is(">=")) {
                String o = peek().v;
                p++;
                X l = a, r = add();
                if (o.equals("<")) a = (s, f) -> l.ev(s, f) < r.ev(s, f) ? 1 : 0;
                else if (o.equals("<=")) a = (s, f) -> l.ev(s, f) <= r.ev(s, f) ? 1 : 0;
                else if (o.equals(">")) a = (s, f) -> l.ev(s, f) > r.ev(s, f) ? 1 : 0;
                else a = (s, f) -> l.ev(s, f) >= r.ev(s, f) ? 1 : 0;
            }
            return a;
        }

        X add() {
            X a = mul();
            while (is("+") || is("-")) {
                boolean plus = is("+");
                p++;
                X l = a, r = mul();
                a = plus ? (s, f) -> l.ev(s, f) + r.ev(s, f) : (s, f) -> l.ev(s, f) - r.ev(s, f);
            }
            return a;
        }

        X mul() {
            X a = unary();
            while (is("*") || is("/")) {
                boolean times = is("*");
                p++;
                X l = a, r = unary();
                a = times ? (s, f) -> l.ev(s, f) * r.ev(s, f) : (s, f) -> l.ev(s, f) / r.ev(s, f);
            }
            return a;
        }

        X unary() {
            if (is("-")) {
                p++;
                X a = unary();
                return (s, f) -> -a.ev(s, f);
            }
            if (is("!")) {
                p++;
                X a = unary();
                return (s, f) -> truthy(a.ev(s, f)) ? 0 : 1;
            }
            if (is("+")) {
                p++;
                return unary();
            }
            return primary();
        }

        X[] args() {
            List<X> out = new ArrayList<>();
            if (!is("(")) return new X[0];
            p++;
            if (!is(")")) {
                out.add(expr());
                while (is(",")) {
                    p++;
                    out.add(expr());
                }
            }
            eat(")");
            return out.toArray(new X[0]);
        }

        X primary() {
            Tok t = peek();
            if (t == null) throw new IllegalArgumentException("Unexpected end");
            if (t.k == K.NUM) {
                p++;
                double v = t.n;
                return (s, f) -> v;
            }
            if (t.k == K.STR) {
                p++;
                return (s, f) -> 0;
            }
            if (t.k == K.OP && t.v.equals("(")) {
                p++;
                X e = expr();
                eat(")");
                return e;
            }
            if (t.k == K.OP && t.v.equals("{")) return block();
            if (t.k != K.ID) throw new IllegalArgumentException("Unexpected " + t.v);
            p++;
            String id = t.v;
            switch (id) {
                case "break":
                    return (s, f) -> {
                        f.flow = 1;
                        return 0;
                    };
                case "continue":
                    return (s, f) -> {
                        f.flow = 2;
                        return 0;
                    };
                case "true":
                    return (s, f) -> 1;
                case "false":
                    return (s, f) -> 0;
                default:
                    break;
            }
            if (id.startsWith("math.")) {
                String name = id.substring(5);
                if (name.equals("pi")) return (s, f) -> Math.PI;
                Integer arity = ARITY.get(name);
                if (arity == null) throw new IllegalArgumentException("Unknown function math." + name);
                X[] a = args();
                if (a.length != arity) throw new IllegalArgumentException("math." + name + " takes " + arity);
                return (s, f) -> mathCall(name, a, s, f);
            }
            String q = id.startsWith("query.") ? id.substring(6) : id.startsWith("q.") ? id.substring(2) : null;
            if (q != null && !q.isEmpty()) {
                X[] a = args();
                return (s, f) -> {
                    double[] v = new double[a.length];
                    for (int i = 0; i < a.length; i++) v[i] = a[i].ev(s, f);
                    return s.query.get(q, v);
                };
            }
            Ref r = refOf(id);
            if (r != null) return read(r);
            throw new IllegalArgumentException("Unknown " + id);
        }
    }

    static Prog build(String src) {
        String text = src.trim();
        if (text.isEmpty()) return ZERO;
        Parser p = new Parser(lex(text));
        List<X> list = p.statements(null);
        if (p.peek() != null) throw new IllegalArgumentException("Unexpected " + p.peek().v);
        if (p.simple) {
            X x = list.get(0);
            return s -> {
                s.temps.clear();
                Frame f = new Frame();
                double v = x.ev(s, f);
                return f.flow == 3 ? f.ret : v;
            };
        }
        X[] arr = list.toArray(new X[0]);
        return s -> {
            s.temps.clear();
            Frame f = new Frame();
            for (X x : arr) {
                x.ev(s, f);
                if (f.flow == 3) return f.ret;
                if (f.flow != 0) break;
            }
            return 0;
        };
    }

    public static Prog prog(String src) {
        Prog p = CACHE.get(src);
        if (p == null) {
            try {
                p = build(src);
            } catch (RuntimeException e) {
                p = ZERO;
            }
            if (CACHE.size() > 4000) CACHE.clear();
            CACHE.put(src, p);
        }
        return p;
    }

    public static Prog prog(JsonElement e) {
        if (e == null || !e.isJsonPrimitive()) return ZERO;
        JsonPrimitive v = e.getAsJsonPrimitive();
        if (v.isNumber()) {
            double d = v.getAsDouble();
            return s -> d;
        }
        if (v.isBoolean()) return v.getAsBoolean() ? s -> 1 : ZERO;
        return prog(v.getAsString());
    }

    private static double clamp01(double t) {
        return Double.isNaN(t) ? 0 : t < 0 ? 0 : t > 1 ? 1 : t;
    }

    public static double evalCurve(Curve c, Scope s) {
        double range = c.range.run(s);
        double t = clamp01(range == 0 ? 0 : c.input.run(s) / range);
        if ("bezier_chain".equals(c.type)) {
            ChainKey[] keys = c.keys;
            if (keys.length == 0) return 0;
            if (t <= keys[0].t) return keys[0].left;
            for (int i = 1; i < keys.length; i++) {
                ChainKey a = keys[i - 1], b = keys[i];
                if (t <= b.t) {
                    double span = b.t - a.t;
                    if (span <= 0) return b.left;
                    double u = (t - a.t) / span;
                    double p0 = a.right, p3 = b.left;
                    double p1 = p0 + a.rs * span / 3, p2 = p3 - b.ls * span / 3;
                    double w = 1 - u;
                    return w * w * w * p0 + 3 * w * w * u * p1 + 3 * w * u * u * p2 + u * u * u * p3;
                }
            }
            return keys[keys.length - 1].right;
        }
        double[] n = c.nodes;
        if (n.length == 0) return 0;
        if ("bezier".equals(c.type)) {
            double p0 = n[0], p1 = n.length > 1 ? n[1] : p0, p2 = n.length > 2 ? n[2] : p1, p3 = n.length > 3 ? n[3] : p2;
            double w = 1 - t;
            return w * w * w * p0 + 3 * w * w * t * p1 + 3 * w * t * t * p2 + t * t * t * p3;
        }
        if ("catmull_rom".equals(c.type)) {
            if (n.length < 4) return n[Math.min(n.length - 1, 1)];
            int segs = n.length - 3;
            double x = t * segs;
            int i = (int) Math.min(segs - 1, Math.floor(x));
            double u = x - i;
            double p0 = n[i], p1 = n[i + 1], p2 = n[i + 2], p3 = n[i + 3];
            return .5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);
        }
        if (n.length == 1) return n[0];
        double x = t * (n.length - 1);
        int i = (int) Math.min(n.length - 2, Math.floor(x));
        return n[i] + (n[i + 1] - n[i]) * (x - i);
    }
}
