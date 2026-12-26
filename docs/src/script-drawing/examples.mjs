export const MOLANG = [
    {
        id: "soft",
        name: "やわらかい丸",
        color: "#79c05a",
        sizes: [5, 9, 15],
        path: "wave",
        file: { shape: "circle", size: 9, opacity: 100, spacing: 25, overlap: false },
        script: "v.d <= v.r + 0.5 ? math.clamp((v.r + 0.5 - v.d) / math.max(v.r * 0.6, 0.5), 0, 1) : 0",
        walk: [
            ["v.d <= v.r + 0.5 ?", "このマスが丸の中かを比べます。<code>v.d</code> は小数なので、ちょうど同じかではなく <code>&lt;=</code> で比べます。9px なら <code>v.r</code> は {{v.r @ 9, 0, 0}} なので、中心から {{v.r + 0.5 @ 9, 0, 0}} 以内が中。中なら <code>?</code> の後ろ、外なら <code>:</code> の後ろの値になります。"],
            ["v.r + 0.5 - v.d", "ふちまでの残りの距離。9px の中心のマスで {{v.r + 0.5 - v.d @ 9, 0, 0}}、中心から右へ 4 マスのマスで {{v.r + 0.5 - v.d @ 9, 4, 0}}。"],
            ["math.max(v.r * 0.6, 0.5)", "ぼかす幅。半径の 0.6 倍で、9px なら {{math.max(v.r * 0.6, 0.5) @ 9, 0, 0}}。1px と 2px では <code>v.r * 0.6</code> が 0.5 より小さく、1px では 0 になるので、0 で割らないように 0.5 を下限にしています。"],
            ["(v.r + 0.5 - v.d) / math.max(v.r * 0.6, 0.5)", "残りの距離 ÷ ぼかす幅。ふちから幅のぶん内側で 1 になり、中心では 1 を超えます（9px の中心で {{(v.r + 0.5 - v.d) / math.max(v.r * 0.6, 0.5) @ 9, 0, 0}}）。"],
            ["math.clamp((v.r + 0.5 - v.d) / math.max(v.r * 0.6, 0.5), 0, 1)", "<code>math.clamp</code> で 0〜1 に収めたものが丸の中の濃さ。9px の中心は {{math.clamp((v.r + 0.5 - v.d) / math.max(v.r * 0.6, 0.5), 0, 1) @ 9, 0, 0}}、右へ 4 マスのマスは {{math.clamp((v.r + 0.5 - v.d) / math.max(v.r * 0.6, 0.5), 0, 1) @ 9, 4, 0}} です。"],
            [": 0", "丸の外は 0。0 以下のマスは描かれません。"]
        ],
        notes: [
            "[[spacing]] 25% なので、サイズの 4 分の 1 ごとにスタンプを押します。[[overlap]]がオフなので、何回押しても一番濃い値が残るだけで、線の真ん中が濃くなりすぎません。"
        ]
    },
    {
        id: "brick",
        name: "レンガの目地",
        color: "#d9c39a",
        sizes: [8, 12],
        path: "fill",
        base: "#9c5a3c",
        file: { shape: "square", size: 8, opacity: 100, overlap: false },
        script: "math.mod(v.py, 4) == 0 || math.mod(v.px + (math.mod(math.floor(v.py / 4), 2) == 1 ? 4 : 0), 8) == 0",
        walk: [
            ["math.mod(v.py, 4) == 0", "テクスチャの 4 行に 1 行（<code>v.py</code> が 0・4・8 …）を横の目地にします。<code>v.py</code> は整数なので、<code>==</code> でちょうど 0 かを見られます。"],
            ["||", "左右のどちらかが真なら 1、どちらも偽なら 0。比べた結果は 1 か 0 の数なので、そのまま濃さとして返せます。"],
            ["math.floor(v.py / 4)", "何段目か。<code>v.py</code> が 0〜3 なら 0、4〜7 なら 1。"],
            ["math.mod(math.floor(v.py / 4), 2) == 1 ? 4 : 0", "奇数段なら 4、偶数段なら 0。"],
            ["math.mod(v.px + (math.mod(math.floor(v.py / 4), 2) == 1 ? 4 : 0), 8) == 0", "8 列に 1 列を縦の目地にします。奇数段だけ 4 列ずらすので、上下の段で縦の目地が互い違いになります。"]
        ],
        notes: [
            "<code>v.px</code> <code>v.py</code> はテクスチャの位置なので、スタンプをどこに押しても目地は同じ所に出ます。下のなぞった跡は、レンガ色のレイヤーの上を往復して塗ったものです。",
            "テクスチャの左の外では <code>v.px</code> が負になり、<code>math.mod</code> も負の数を返します（math.mod(-7, 3) は -1）。ここでは 0 かどうかだけを見ているので、負の所でも目地は 8 列ごとのままです。"
        ]
    },
    {
        id: "petal",
        name: "花びら",
        color: "#e88aa8",
        sizes: [7, 11, 15],
        path: "wave",
        file: { shape: "circle", size: 11, opacity: 100, spacing: 150, overlap: false, angleJitter: 36, sizeJitter: 30 },
        script: "v.d <= v.r * (0.3 + 0.7 * math.abs(math.cos(math.atan2(v.y, v.x) * 2.5))) + 0.5",
        walk: [
            ["math.atan2(v.y, v.x)", "中心から見たこのマスの向き。Molang では<strong>度</strong>で、右が 0、下が {{math.atan2(v.y, v.x) @ 11, 0, 3}}、左が {{math.atan2(v.y, v.x) @ 11, -3, 0}}、上が {{math.atan2(v.y, v.x) @ 11, 0, -3}} です（<code>v.y</code> は下向きが +）。"],
            ["math.atan2(v.y, v.x) * 2.5", "向きを 2.5 倍します。向きが 72° 進むと、ここは 180° 進みます。"],
            ["math.abs(math.cos(math.atan2(v.y, v.x) * 2.5))", "<code>math.cos</code> も度で受け取ります。絶対値をとると、向きが 0°・72°・144° … で 1、36°・108° … で 0 になり、山が 5 つ（花びら 5 枚）できます。"],
            ["0.3 + 0.7 *", "山で 1、谷で 0.3 になる倍率。谷を 0 にしないので、花びらの根元がつながります。"],
            ["v.r * (", "半径 × 倍率が、その向きの花びらの長さです。"],
            [") + 0.5", "0.5 を足すのは、ふちのマスまで入れるためです（やわらかい丸と同じ）。"],
            ["v.d <=", "中心からの距離が長さ以下なら 1、それより外は 0。"]
        ],
        notes: [
            "[[angleJitter]] 36° で、押すたびに −36°〜+36° 回します。花びらは 72° ごとに同じ形になるので、この幅でどの向きも出ます。",
            "[[sizeJitter]] 30% で、サイズも押すたびに変わります。スクリプトは変わった後のサイズで呼ばれるので、<code>v.r</code> もそのサイズの半径です。"
        ]
    },
    {
        id: "sparkle",
        name: "きらめき",
        color: "#f4d03f",
        sizes: [7, 9, 13],
        path: "wave",
        file: { shape: "circle", size: 9, opacity: 100, spacing: 300, overlap: true, scatter: 100 },
        script: "v.d > v.r + 0.5 ? 0 : (v.x == 0 || v.y == 0 ? math.exp(-v.d / math.max(v.size / 4, 1)) : (math.abs(v.x) == math.abs(v.y) && v.d < v.r * 0.5 ? 0.5 : 0))",
        walk: [
            ["v.d > v.r + 0.5 ? 0 :", "先に丸の外を 0 にします。やわらかい丸とは逆向きの比べ方です。"],
            ["v.x == 0 || v.y == 0 ?", "中心を通る縦の列か横の行（十字）か。<code>v.x</code> <code>v.y</code> は整数なので <code>==</code> で比べられます。"],
            ["math.max(v.size / 4, 1)", "十字が薄くなる速さ。9px なら {{math.max(v.size / 4, 1) @ 9, 0, 0}}。3px 以下では 1 です。"],
            ["math.exp(-v.d / math.max(v.size / 4, 1)) :", "十字のマスの濃さ。e の −(距離 ÷ 速さ) 乗で、9px なら中心で {{math.exp(-v.d / math.max(v.size / 4, 1)) @ 9, 0, 0}}、2 マス先で {{math.exp(-v.d / math.max(v.size / 4, 1)) @ 9, 2, 0}}、4 マス先で {{math.exp(-v.d / math.max(v.size / 4, 1)) @ 9, 4, 0}}。<code>:</code> の後ろは十字でないマスです。"],
            ["math.abs(v.x) == math.abs(v.y) && v.d < v.r * 0.5", "斜めの線の上で、中心から半径の半分より近いマス。9px なら斜めに 1 マス目だけです（2 マス目は {{v.d @ 9, 2, 2}} 離れています）。"],
            ["? 0.5 : 0", "斜めの短い線は 0.5、それ以外は 0。"]
        ],
        notes: [
            "[[spacing]] 300% でサイズの 3 倍ごとに押し、[[scatter]] 100% で押す位置をサイズぶんまで上下左右にずらすので、なぞった跡の周りに散らばります。[[overlap]]がオンなので、重なった所は濃くなります。"
        ]
    },
    {
        id: "dry",
        name: "かすれ",
        color: "#6b4421",
        sizes: [7, 11],
        path: "band",
        file: { shape: "circle", size: 11, opacity: 100, overlap: false },
        script: "v.d <= v.r + .5 && !(math.mod(v.py, 3) == 0) && math.random_integer(0, 9) >= 1 ? math.lerp(0.45, 1, v.rand) * math.sqrt(1 - math.min(math.abs(v.x) / (variable.r + 1), 1)) : 0;",
        walk: [
            ["v.d <= v.r + .5", "丸の中。<code>.5</code> は 0.5 と同じです。"],
            ["&&", "3 つの条件が全部真のときだけ <code>?</code> の後ろへ進みます。"],
            ["!(math.mod(v.py, 3) == 0)", "テクスチャの 3 行に 1 行（<code>v.py</code> が 3 の倍数）を抜きます。<code>!</code> は否定。抜く行がテクスチャに固定なので、なぞると横の筋になります。"],
            ["math.random_integer(0, 9) >= 1 ?", "0〜9 の整数（両端を含む）が 0 だったマス、つまり 1 割くらいのマスを抜きます。描くたびに変わります。"],
            ["math.lerp(0.45, 1, v.rand) *", "<code>v.rand</code>（0〜1 の小数）を 0.45〜1 に広げた濃さ。マスごとにばらつきます。"],
            ["math.abs(v.x) / (variable.r + 1)", "横の中心からの離れ具合。11px なら真ん中の列で 0、端の列で {{math.abs(v.x) / (variable.r + 1) @ 11, 5, 0}}。<code>variable.r</code> は <code>v.r</code> と同じです。"],
            ["math.min(math.abs(v.x) / (variable.r + 1), 1)", "1 を超えないようにしています。<code>v.x</code> は半径より外へ出ないので、この式では念のためです。"],
            ["math.sqrt(1 - math.min(math.abs(v.x) / (variable.r + 1), 1))", "1 から引いて平方根。11px なら真ん中の列で {{math.sqrt(1 - math.min(math.abs(v.x) / (variable.r + 1), 1)) @ 11, 0, 0}}、端の列で {{math.sqrt(1 - math.min(math.abs(v.x) / (variable.r + 1), 1)) @ 11, 5, 0}}。左右の端ほど薄くなります。"],
            [": 0;", "条件に合わないマスは 0。最後の <code>;</code> は 1 つなら書けます。"]
        ],
        notes: [
            "描くたびに変わるのは、抜ける 1 割のマスと濃さだけです。横の筋は <code>v.py</code> で決めているので、何度なぞっても同じ行に出ます。"
        ]
    }
];

export const MOLANG_TABLE = {
    functions: [
        ["math.pi", "円周率"],
        ["math.sin(30)", "度で受け取る"],
        ["math.cos(60)", "度で受け取る"],
        ["math.asin(1)", "度で返す"],
        ["math.acos(0)", "度で返す"],
        ["math.atan(1)", "度で返す"],
        ["math.atan2(1, -1)", "atan2(y, x)。度で返す"],
        ["math.abs(-3)", ""],
        ["math.sqrt(16)", ""],
        ["math.pow(2, 10)", ""],
        ["math.exp(1)", ""],
        ["math.ln(math.exp(2))", "自然対数"],
        ["math.floor(-1.5)", "下へ"],
        ["math.ceil(-1.5)", "上へ"],
        ["math.round(-1.5)", "floor(x + 0.5)。-1.5 は -1"],
        ["math.round(2.5)", ""],
        ["math.trunc(-1.5)", "0 の方へ"],
        ["math.clamp(5, 0, 1)", "clamp(値, 下限, 上限)"],
        ["math.lerp(10, 20, 0.25)", "lerp(a, b, t)"],
        ["math.min(3, 7)", ""],
        ["math.max(3, 7)", ""],
        ["math.mod(7, 3)", ""],
        ["math.mod(-7, 3)", "符号は左の数のまま"],
        ["math.random(2, 4)", "2〜4 の小数。毎回変わる"],
        ["math.random_integer(1, 3)", "1・2・3 のどれか"]
    ],
    operators: [
        ["1 + 2 * 3", "* / が先"],
        ["(1 + 2) * 3", ""],
        ["7 / 2", ""],
        ["-(2 - 5)", "符号の -"],
        ["+4", "符号の +"],
        ["3 < 5", "真は 1、偽は 0"],
        ["3 <= 3", ""],
        ["3 > 5", ""],
        ["3 >= 5", ""],
        ["2 == 2", ""],
        ["2 != 2", ""],
        ["1 && 0", ""],
        ["1 || 0", ""],
        ["!0", ""],
        ["!3", "0 以外は真"],
        ["2 > 1 ? 5 : 6", "条件 ? 真のとき : 偽のとき"],
        ["1.5f", "末尾の f は無視"],
        [".25", ""],
        ["1e-3", ""],
        ["Math.Sin(90)", "大文字小文字は区別しない"],
        ["math.max(v.x, variable.x)", "v. と variable. は同じ", { x: 3 }]
    ],
    errors: [
        "5 % 2",
        "v.seed",
        "math.sin(1, 2)",
        "math.foo(1)",
        "t = 1; t",
        "(v.d"
    ]
};

export const TEMPLATE_WALK = {
    soft: [
        ["v.d <= v.r + 0.5 ?", "丸の中だけを描きます。ほかのひな形も、全部この条件から始まります。"],
        ["math.clamp((v.r + 0.5 - v.d) / math.max((v.r + 0.5) * 0.50, 0.5), 0, 1)", "ふちまでの残りの距離を、ぼかす幅で割って 0〜1 に収めます（やわらかい丸の例と同じ考え方）。"],
        ["0.50", "ぼかす幅の割合で、1 − [[ja:Hardness]]。[[ja:Hardness]]を上げると幅が狭くなり、ふちがくっきりします。"],
        [": 0", "丸の外は 0。"]
    ],
    scatter: [
        ["v.d <= v.r + 0.5 &&", "丸の中で、"],
        ["v.rand < 0.3", "マスごとの乱数が [[ja:Density]]（0.3）より小さいマスだけ 1。3 割くらいのマスが点になり、押すたびに変わります。"]
    ],
    ring: [
        ["v.d <= v.r + 0.5 &&", "丸の中で、"],
        ["v.d > v.r + 0.5 - 1", "ふちから [[ja:Width]]（1）マスぶんの内側だけ。"]
    ],
    dither: [
        ["v.d <= v.r + 0.5 &&", "丸の中で、"],
        ["math.abs(v.px + v.py)", "斜めに数えた通し番号。<code>math.mod</code> が負の数をそのまま返すので、<code>math.abs</code> で負にならないようにしています。"],
        ["math.mod(math.abs(v.px + v.py), 2) == 0", "通し番号が [[ja:Step]]（2）の倍数のマスだけ。2 なら市松模様です。テクスチャの位置で決めているので、重ねても市松の位置はずれません。"]
    ],
    stripes: [
        ["v.d <= v.r + 0.5 &&", "丸の中で、"],
        ["math.abs(v.py)", "[[ja:Angle]]（0）で入るものが変わります。0 は <code>v.py</code>（横じま）、1 は v.px（縦じま）、2 は v.px + v.py（斜め）。"],
        ["math.mod(math.abs(v.py), 2) == 0", "[[ja:Spacing]]（2）行に 1 行。"]
    ],
    noise: [
        ["v.d <= v.r + 0.5 && v.rand < 1 ?", "丸の中で、乱数が [[ja:Density]]（1）より小さいマス。1 なら全部のマスです。"],
        ["v.rand / 1 *", "乱数を [[ja:Density]]で割って 0〜1 に戻したものが濃さ。"],
        ["(1 - 0.6 * v.d / (v.r + 1))", "[[ja:Falloff]]（0.6）。外ほど薄くします。0 なら外も薄くなりません。"],
        [": 0", "それ以外は 0。"]
    ]
};

export const JS = [
    {
        id: "cloud",
        name: "雲",
        lang: "js",
        color: "#ececf6",
        sizes: [9, 13, 17],
        path: "wave",
        file: { shape: "circle", size: 13, opacity: 100, spacing: 35, overlap: false },
        script: `export const variants = 97;

export function tip(v) {
    const a = Math.atan2(v.y, v.x);
    const lump = noise(Math.cos(a) * 1.8 + (v.seed % 97), Math.sin(a) * 1.8, 1);
    const edge = v.r * lerp(0.7, 1.05, lump);
    if (v.d > edge + 0.5) return 0;
    return smoothstep(0, 2, edge + 0.5 - v.d);
}

export function texture(px, py) {
    return 0.75 + 0.25 * fbm(px / 4, py / 4, 3);
}

export default (v) => tip(v) * texture(v.px, v.py);
`,
        walk: [
            ["export const variants = 97;", "先端を 97 種類だけ作って使い回す、という指定（<code>number</code>）。<code>tip</code> には <code>v.seed</code> の代わりに 1〜97 の数が渡ります（「速く描く書き方」）。"],
            ["export function tip(v) {", "先端。スタンプの中の位置だけで決まる濃さを返します。サイズと種類ごとに 1 回だけ呼ばれて、結果は覚えておかれます。"],
            ["const a = Math.atan2(v.y, v.x);", "中心から見た向き。JS なのでラジアン（−π〜π）です。13px の真下のマスなら {{Math.atan2(v.y, v.x) @ 13, 0, 3}}。"],
            ["noise(Math.cos(a) * 1.8 + (v.seed % 97), Math.sin(a) * 1.8, 1)", "向きを半径 1.8 の円の上の点にして、そこのノイズ（0〜1）を <code>lump</code> にします。円を一周すると同じ点に戻るので、輪郭が切れ目なくつながります。3 つ目の 1 はノイズの種類で、変えると別のノイズになります。"],
            ["v.seed % 97", "<code>v.seed</code> を 97 で割った余り（0〜96）を足して、ノイズを読む所をスタンプごとにずらします。これで押すたびに輪郭が変わります。<code>variants</code> を同じ 97 にしてあるので、1〜97 に置き換えられた <code>v.seed</code> でも余りは変わりません。"],
            ["const edge = v.r * lerp(0.7, 1.05, lump);", "<code>lump</code> を半径の 0.7〜1.05 倍にして、その向きの雲のふちにします。13px（<code>v.r</code> = {{v.r @ 13, 0, 0}}）なら {{v.r * 0.7 @ 13, 0, 0}}〜{{v.r * 1.05 @ 13, 0, 0}}。"],
            ["if (v.d > edge + 0.5) return 0;", "ふちより外は 0。"],
            ["return smoothstep(0, 2, edge + 0.5 - v.d);", "ふちまでの残りが 0〜2 のあいだを、なめらかに 0〜1 にします。ふちの 2 マスぶんだけ薄くなり、その内側は 1 です。"],
            ["export function texture(px, py) {", "テクスチャ。テクスチャ上の位置 <code>px</code> <code>py</code>（どちらも整数の <code>number</code>）だけで決まる値を返します。16×16 マスずつ呼ばれて、結果は覚えておかれます。"],
            ["return 0.75 + 0.25 * fbm(px / 4, py / 4, 3);", "<code>fbm</code>（3 回重ね、0〜1）で 0.75〜1 のむらを作ります。<code>px</code> を 4 で割っているので、4 マスくらいの大きさのむらになります。位置だけで決まるので、重ねても同じ所は同じ濃さです。"],
            ["export default (v) => tip(v) * texture(v.px, v.py);", "いつもの本体。<code>tip</code> と <code>texture</code> をかけたものです。合わせ方を書いていないので、VMRM も先端とテクスチャをかけて描きます。古い VMRM はこの関数をマスごとに呼びます。"]
        ],
        notes: []
    },
    {
        id: "bayer",
        name: "ベイヤーのぼかし",
        lang: "ts",
        color: "#3b8fd9",
        sizes: [7, 11, 15],
        path: "wave",
        file: { shape: "circle", size: 11, opacity: 100, spacing: 25, overlap: false },
        script: `type Cell = { x: number, y: number, px: number, py: number, size: number, r: number, d: number, rand: number, seed: number };

const BAYER: number[] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

export function bayer(x: number, y: number): number {
    return (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16;
}

export const combine = "threshold";

export function tip(v: Cell): number {
    return clamp(1 - v.d / (v.r + 0.5));
}

export const texture = bayer;

export default function (v: Cell): number {
    return tip(v) > texture(v.px, v.py) ? 1 : 0;
}
`,
        walk: [
            ["type Cell =", "<code>v</code> の型。VMRM の TS のひな形と同じものです。TS の型は動かす前に消すだけで検査はしないので、書かなくても動きます。"],
            ["const BAYER: number[] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];", "4×4 のベイヤー配列。0〜15 を、近い値が隣り合わないように並べたものです。"],
            ["export function bayer(x: number, y: number): number {", "補助の関数。名前が「速く描く書き方」の 4 つでなければ、補助に付けた <code>export</code> は外されるだけで、付けても付けなくても同じです。"],
            ["(y & 3) * 4 + (x & 3)", "<code>&amp; 3</code> で 4 で割った余り（0〜3）を出して、表の何番目かを決めます。4 マスごとに同じ並びがくり返します。<code>&amp;</code> は負の数にも 0〜3 を返すので、<code>v.px</code> が負の所でも並びは崩れません。"],
            ["(BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16", "0〜15 を、{{(0 + 0.5) / 16 @ 11, 0, 0}}〜{{(15 + 0.5) / 16 @ 11, 0, 0}} のしきい値にします。"],
            ["export const combine = \"threshold\";", "先端とテクスチャの合わせ方（<code>string</code>）。<code>\"threshold\"</code> は、先端の値がテクスチャの値より大きいマスを 1、それ以外を 0 にします。"],
            ["export function tip(v: Cell): number {", "先端。"],
            ["return clamp(1 - v.d / (v.r + 0.5));", "中心で 1、ふちで 0 に近くなる濃さ。<code>clamp</code> は範囲を省くと 0〜1 に収めます。11px の中心なら {{clamp(1 - v.d / (v.r + 0.5)) @ 11, 0, 0}}、中心から右に 4 マスなら {{clamp(1 - v.d / (v.r + 0.5)) @ 11, 4, 0}}。"],
            ["export const texture = bayer;", "テクスチャは <code>bayer</code> そのもの。<code>(px, py) =&gt; number</code> の形の関数ならなんでも渡せます。"],
            ["export default function (v: Cell): number {", "いつもの本体。<code>export default function</code> の形でも書けます。"],
            ["return tip(v) > texture(v.px, v.py) ? 1 : 0;", "先端の濃さがそのマスのしきい値より大きければ 1、でなければ 0。<code>combine</code> の <code>\"threshold\"</code> と同じ計算です。中心ほど 1 のマスが多くなり、点の多さで濃淡が出ます。しきい値は <code>v.px</code> <code>v.py</code> で決まるので、重ねても点の位置がそろいます。"]
        ],
        notes: []
    },
    {
        id: "alternate",
        name: "交互スタンプ",
        lang: "js",
        color: "#c86ad9",
        sizes: [7, 9],
        stamps: 2,
        path: "line",
        file: { shape: "circle", size: 9, opacity: 100, spacing: 120, overlap: false },
        script: `let last = -1;
let count = 0;

function brush(v) {
    if (v.seed !== last) {
        last = v.seed;
        count++;
    }
    const ring = Math.abs(v.d - v.r) < 0.8;
    const dot = v.d <= v.r * (v.size >= 9 ? 0.45 : 0.3);
    const dust = hash(v.px, v.py, count) < 0.12 && v.rand < 0.5;
    return count % 2 ? (ring ? 1 : 0) : (dot || dust ? 0.8 : 0);
}
`,
        walk: [
            ["let last = -1;", "前のマスの <code>v.seed</code> を覚えておく変数。トップレベルの変数は、スタンプをまたいで残ります。"],
            ["let count = 0;", "何回目のスタンプか。"],
            ["function brush(v) {", "<code>export default</code> が無いので、VMRM はこの名前の関数を探して呼びます。"],
            ["if (v.seed !== last) {", "<code>v.seed</code> はスタンプの間ずっと同じなので、前のマスと違えば新しいスタンプです。"],
            ["last = v.seed;", "今のスタンプの <code>v.seed</code> を覚えます。"],
            ["count++;", "スタンプの数を 1 増やします。"],
            ["const ring = Math.abs(v.d - v.r) < 0.8;", "中心からの距離と半径の差が 0.8 未満のマス（輪）。<code>ring</code> は <code>boolean</code> です。"],
            ["const dot = v.d <= v.r * (v.size >= 9 ? 0.45 : 0.3);", "真ん中の点。<code>v.size</code> が 9 以上なら半径の 0.45 倍、それより小さいと 0.3 倍の大きさです。"],
            ["const dust = hash(v.px, v.py, count) < 0.12 && v.rand < 0.5;", "点の周りのちり。<code>hash</code> はテクスチャの位置と <code>count</code> で決まる 0〜1、<code>v.rand</code> はマスごとに変わる 0〜1 で、両方の条件に合う 6% くらいのマスが残ります。"],
            ["return count % 2 ? (ring ? 1 : 0) : (dot || dust ? 0.8 : 0);", "奇数回目のスタンプは輪を濃さ 1 で、偶数回目は点とちりを 0.8 で描きます。"]
        ],
        notes: [
            "プレビューを描くときもスタンプは押されます。それと、スクリプトが 48 個より多く使われると古いものから作り直されて、<code>last</code> と <code>count</code> は最初の値に戻ります。数え方に頼りすぎないでください。"
        ]
    }
];

export const SHAPES = [
    {
        id: "diamond",
        name: "ひし形",
        script: `export default (a, b, { line, poly, fill, filled, cx, cy }) => {
    poly([[cx, a.y], [b.x, cy], [cx, b.y], [a.x, cy]]);
    if (filled) fill();
};
`,
        walk: [
            ["export default (a, b, { line, poly, fill, filled, cx, cy }) => {", "<code>a</code> はドラッグを始めたマス、<code>b</code> は今のマスで、どちらも整数の <code>{ x, y }</code> です。3 つ目の引数からは、使うものだけを取り出します。<code>line</code> は取り出していますが、使っていません。"],
            ["poly([[cx, a.y], [b.x, cy], [cx, b.y], [a.x, cy]]);", "上・右・下・左の 4 点を <code>[x, y]</code> で渡します。<code>cx</code> <code>cy</code> は <code>a</code> と <code>b</code> の真ん中で、例では ({{cx}}, {{cy}}) と .5 になりますが、点は四捨五入されるのでそのまま渡せます。<code>poly</code> は最後の点から最初の点にも線を引くので、ひし形が閉じます。"],
            ["if (filled) fill();", "<code>filled</code> はツールパネルの「塗りつぶし」がオンなら true になる <code>boolean</code>。<code>fill</code> を引数なしで呼ぶと、線で囲まれた所を全部塗ります。"]
        ],
        notes: [
            "「新しいスクリプト図形」を押したときに入っているひな形です。"
        ]
    },
    {
        id: "heart",
        name: "ハート",
        script: `export default (a, b, { poly, fill, filled, cx, w }) => {
    const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
    const r = (w - 1) / 4;
    const mid = top + r;
    const points = [{ x: cx, y: bottom }];
    for (let deg = 200; deg >= 0; deg -= 10) {
        const t = deg * Math.PI / 180;
        points.push({ x: cx - r + Math.cos(t) * r, y: mid - Math.sin(t) * r });
    }
    for (let deg = 180; deg >= -20; deg -= 10) {
        const t = deg * Math.PI / 180;
        points.push({ x: cx + r + Math.cos(t) * r, y: mid - Math.sin(t) * r });
    }
    poly(points);
    if (filled) fill(cx, mid + r);
};
`,
        walk: [
            ["export default (a, b, { poly, fill, filled, cx, w }) => {", "高さは <code>a.y</code> と <code>b.y</code> から自分で出すので、幅の <code>w</code> だけを取り出しています。"],
            ["const top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);", "上と下の行。上へドラッグすると <code>a.y</code> の方が大きくなるので、小さい方を上にします。"],
            ["const r = (w - 1) / 4;", "左右の丸の半径。<code>w</code> はドラッグした幅のマス数（整数）で、例では {{w}} なので、<code>r</code> は {{(w - 1) / 4}}。"],
            ["const mid = top + r;", "丸の中心の行（例では {{Math.min(a.y, b.y) + (w - 1) / 4}}）。"],
            ["const points = [{ x: cx, y: bottom }];", "最初の点はハートの下の先。点は <code>{ x, y }</code> でも渡せます。"],
            ["for (let deg = 200; deg >= 0; deg -= 10) {", "左の丸。200° から 0° まで 10° ずつ、左下から上を通って真ん中まで回ります。"],
            ["const t = deg * Math.PI / 180;", "<code>Math.cos</code> はラジアンで受け取るので、度を直します（2 つのループで同じ）。"],
            ["points.push({ x: cx - r + Math.cos(t) * r, y: mid - Math.sin(t) * r });", "中心が (<code>cx</code> − <code>r</code>, <code>mid</code>) の円の上の点。y は下向きが + なので、sin を引いて上へ回します。"],
            ["for (let deg = 180; deg >= -20; deg -= 10) {", "右の丸。180°（真ん中）から −20° まで、上を通って右下へ回り込みます。"],
            ["points.push({ x: cx + r + Math.cos(t) * r, y: mid - Math.sin(t) * r });", "中心が (<code>cx</code> + <code>r</code>, <code>mid</code>) の円の上の点。"],
            ["poly(points);", "点を順につなぎます。最初の点から 200° の点への線が V の左、最後の点から最初の点へ戻る線が V の右になります。"],
            ["if (filled) fill(cx, mid + r);", "塗りつぶしがオンなら、真ん中で丸の中心から <code>r</code> 下の点から塗ります。その点が線の上なら、上下左右の隣から試します。"]
        ],
        notes: [
            "点は <code>{ x, y }</code> でも <code>[x, y]</code> でもよく、小数は四捨五入されます。"
        ]
    },
    {
        id: "window",
        name: "格子窓",
        script: `export default (a, b, { rect, line, plot, fill, filled }) => {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
    const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
    const mx = Math.round((x0 + x1) / 2), my = Math.round((y0 + y1) / 2);
    rect(x0, y0, x1, y1);
    line(mx, y0, mx, y1);
    line(x0, my, x1, my);
    if (filled) {
        fill(x0 + 1, y0 + 1);
        fill(x1 - 1, y1 - 1);
    } else {
        plot(x0 + 2, y0 + 2);
        plot(mx + 2, my + 2);
    }
};
`,
        walk: [
            ["export default (a, b, { rect, line, plot, fill, filled }) => {", "<code>a</code> と <code>b</code> の座標だけで描くので、真ん中や幅は取り出していません。"],
            ["const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);", "左右の端。左へドラッグすると <code>a</code> が右になるので、並べ直します。"],
            ["const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);", "上下の端。"],
            ["const mx = Math.round((x0 + x1) / 2), my = Math.round((y0 + y1) / 2);", "真ん中の列と行。端どうしを足して 2 で割ると .5 になることがあるので（例では {{(Math.min(a.x, b.x) + Math.max(a.x, b.x)) / 2}}）、<code>Math.round</code> で整数にして、桟と光の点の位置をマスにそろえます。"],
            ["rect(x0, y0, x1, y1);", "外の枠。"],
            ["line(mx, y0, mx, y1);", "縦の桟。"],
            ["line(x0, my, x1, my);", "横の桟。"],
            ["if (filled) {", "塗りつぶしがオンのとき。"],
            ["fill(x0 + 1, y0 + 1);", "左上のガラスを、枠のすぐ内側の点から塗ります。"],
            ["fill(x1 - 1, y1 - 1);", "右下のガラス。残りの 2 枚は塗らずに残ります。"],
            ["} else {", "塗りつぶしがオフのとき。"],
            ["plot(x0 + 2, y0 + 2);", "左上のガラスに 1 マスの光。"],
            ["plot(mx + 2, my + 2);", "右下のガラスにも 1 マス。"]
        ],
        notes: []
    },
    {
        id: "spiral",
        name: "うずまき",
        script: `export default (a, b, { poly, cx, cy, w, h }) => {
    const points = [];
    for (let i = 0; i <= 160; i++) {
        const t = i / 160;
        const angle = t * 3 * Math.PI * 2;
        points.push([cx + Math.cos(angle) * t * (w - 1) / 2, cy + Math.sin(angle) * t * (h - 1) / 2]);
    }
    poly(points, false);
};
`,
        walk: [
            ["export default (a, b, { poly, cx, cy, w, h }) => {", "真ん中（<code>cx</code> <code>cy</code>）と幅・高さ（<code>w</code> <code>h</code>）だけで描くので、<code>a</code> と <code>b</code> は使いません。"],
            ["const points = [];", "点を入れる配列。"],
            ["for (let i = 0; i <= 160; i++) {", "161 個の点を作ります。"],
            ["const t = i / 160;", "0 から 1 まで進む割合。"],
            ["const angle = t * 3 * Math.PI * 2;", "3 周ぶんの角度（ラジアンで 3 × 2π）。"],
            ["points.push([cx + Math.cos(angle) * t * (w - 1) / 2, cy + Math.sin(angle) * t * (h - 1) / 2]);", "半径は <code>t</code> と一緒に、0 から幅・高さの半分まで広がります。例では横 {{(w - 1) / 2}}、縦 {{(h - 1) / 2}} まで。"],
            ["poly(points, false);", "2 つ目が <code>false</code> なので、最後の点から最初の点へは戻りません（開いた線）。"]
        ],
        notes: [
            "塗りつぶしを見ていないので、オンにしても同じ形です。Shift を押しながらドラッグすると、<code>b</code> が縦横同じ長さに直されて、丸いうずまきになります。"
        ]
    },
    {
        id: "rock",
        name: "でこぼこ岩",
        script: `export default (a, b, { poly, fill, filled, cx, cy, w, h }) => {
    const points = [];
    const seed = a.x * 31 + a.y * 17;
    for (let i = 0; i < 18; i++) {
        const t = i / 18 * Math.PI * 2;
        const k = 0.55 + 0.45 * noise(Math.cos(t) * 3, Math.sin(t) * 3, seed);
        points.push([cx + Math.cos(t) * k * (w - 1) / 2, cy + Math.sin(t) * k * (h - 1) / 2]);
    }
    poly(points);
    if (filled) fill();
};
`,
        walk: [
            ["export default (a, b, { poly, fill, filled, cx, cy, w, h }) => {", "<code>a</code> は形の種に、<code>cx</code> などは大きさに使います。"],
            ["const points = [];", "点を入れる配列。"],
            ["const seed = a.x * 31 + a.y * 17;", "始点のマスから決まる整数（例では {{a.x * 31 + a.y * 17}}）。同じ所から描けば同じ形になり、<code>b</code> が動いても変わらないので、ドラッグ中に形が震えません。"],
            ["for (let i = 0; i < 18; i++) {", "18 個の点。"],
            ["const t = i / 18 * Math.PI * 2;", "一周を 18 等分した角度（ラジアン）。"],
            ["const k = 0.55 + 0.45 * noise(Math.cos(t) * 3, Math.sin(t) * 3, seed);", "半径の倍率で、0.55〜1。半径 3 の円の上でノイズを読むので、一周すると元に戻ってつながります。3 つ目の <code>seed</code> でノイズの種類を変えます。"],
            ["points.push([cx + Math.cos(t) * k * (w - 1) / 2, cy + Math.sin(t) * k * (h - 1) / 2]);", "幅・高さの半分に倍率をかけた所に点を置きます。"],
            ["poly(points);", "最後と最初もつないで閉じます。"],
            ["if (filled) fill();", "塗りつぶしがオンなら、中を全部塗ります。"]
        ],
        notes: [
            "ブラシと同じ補助関数（<code>noise</code> など）が図形でも使えます。"
        ]
    }
];

export const PLUGIN_WALK = [
    ["import { definePlugin, type BrushStampInput, type PixelToolInput } from \"vmrm-sdk\";", "SDK から、プラグインを作る <code>definePlugin</code> と、関数の引数の型を読み込みます。"],
    ["const HATCH = ", "道具のアイコンの SVG。VMRM が塗り（fill）の色を付け替えるので、線ではなく塗りの形で描きます。"],
    ["export function cross({ size, random }: BrushStampInput): [number, number, number][] {", "スタンプの関数。<code>BrushStampInput</code> のうち <code>size</code> と <code>random</code> を使い、<code>[dx, dy, 濃さ]</code> の配列を返します。"],
    ["const r = Math.floor(size / 2);", "腕の長さ。7px なら 3。"],
    ["const cells: [number, number, number][] = [[0, 0, 1]];", "真ん中のマスを濃さ 1 で入れておきます。"],
    ["for (let i = 1; i <= r; i++) {", "中心から 1 マスずつ外へ。"],
    ["const s = 1 - (i - 1) / (r + 1);", "外ほど薄く。7px なら 1・0.75・0.5。"],
    ["cells.push([i, 0, s], [-i, 0, s], [0, i, s], [0, -i, s]);", "上下左右に 1 マスずつ足します。"],
    ["if (random() < 0.5) cells.push([r, -r, 0.7]);", "半分の確率で、右上に 1 点足します。<code>random</code> は VMRM から渡る乱数（0〜1）です。"],
    ["return cells;", "マスの配列を返します。"],
    ["export function hatch(value: number, { x, y, color, strength }: PixelToolInput): number {", "1 ピクセルの関数。<code>value</code> は今の色、返すのは新しい色で、どちらも 0xRRGGBBAA の数です。"],
    ["if ((x + y) % 3 !== 0) return value;", "斜めに 3 本に 1 本だけ塗り、それ以外のピクセルは今の色のまま返します。"],
    ["const k = (color & 255) / 255 * strength;", "混ぜる割合。ブラシの色の不透明度（下の 8bit）に <code>strength</code> をかけます。"],
    ["const mix = (shift: number) =>", "赤・緑・青の 1 つを取り出し、今の色とブラシの色を <code>k</code> の割合で混ぜます。<code>shift</code> が 24 なら赤、16 なら緑、8 なら青。"],
    ["const alpha = Math.max(value & 255, Math.round(255 * k));", "不透明度は濃い方を残します。"],
    ["return ((mix(24) << 24) | (mix(16) << 16) | (mix(8) << 8) | alpha) >>> 0;", "4 つを 1 つの数に戻します。<code>&lt;&lt;</code> の結果は負になることがあるので、<code>&gt;&gt;&gt; 0</code> で符号なしに直します。"],
    ["export default definePlugin({", "プラグイン本体。"],
    ["registerEvents(bus) {", "イベントを受け取る所。"],
    ["bus.on(\"addBrushes\", ({ context }) => {", "ブラシを足すイベント。"],
    ["context.register({ id: \"cross\", name: \"Cross\", stamp: cross, size: 7, opacity: 100, spacing: 200, overlap: false });", "上の <code>cross</code> を <code>stamp</code> に渡して登録します。"],
    ["context.register({ id: \"plus\", name: \"Plus\", shape: { w: 3, h: 3, data: [0, 255, 0, 255, 255, 255, 0, 255, 0] }, size: 6 });", "関数の代わりに、3×3 のマスク（0〜255）を <code>shape</code> に渡して登録します。"],
    ["bus.on(\"addPixelTools\", ({ context }) => {", "道具を足すイベント。"],
    ["context.register({ id: \"hatch\", name: \"Hatch\", icon: HATCH, pixel: hatch });", "上の <code>hatch</code> を <code>pixel</code> に渡して登録します。"]
];

export const PACK = {
    name: "Script Examples",
    author: "VMRM",
    group: "Examples"
};
