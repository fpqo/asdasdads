export const CLI = [
    ["npx vmrm-plugin new <フォルダ> [id]", "ひな形を作る。manifest.json・package.json・tsconfig.json・.gitignore・README.md・src/index.tsx ができる"],
    ["npx vmrm-plugin build [フォルダ]", "src/index.tsx（無ければ src/index.ts・index.tsx・index.ts・src/index.js・index.js）を 1 個の JS にまとめて dist/ に置く。manifest.json と icon・page・locales も dist/ に写す"],
    ["npx vmrm-plugin install [フォルダ]", "build して、dist/ を VMRM のプラグインのフォルダに写す。次に VMRM を起動したときに読み込まれる"],
    ["npx vmrm-plugin pack [フォルダ]", "build して、dist/ を &lt;id&gt;-&lt;version&gt;.vmrmplugin にまとめる。VMRM の Plugins ページに落とすと入る"],
    ["npx vmrm-plugin dev [フォルダ]", "ファイルが変わるたびに install する"],
    ["npx vmrm-plugin where", "プラグインのフォルダの場所を出す。環境変数 VMRM_PLUGINS_DIR で変えられる"]
];

export const MANIFEST = {
    id: "プラグインの名前。英小文字・数字・<code>.</code> <code>_</code> <code>-</code> の 2〜64 文字で、頭は英小文字か数字。登録したものの名前の頭に付く",
    name: "表示する名前",
    version: "版。中身は自由（例 <code>\"0.1.0\"</code>）",
    sdk: "SDK の版。今は <code>1</code> だけ",
    main: "読み込む JS（ビルドしたもの）。manifest.json からの相対パス",
    icon: "Plugins ページに出す画像。相対パス",
    description: "説明。500 文字まで",
    author: "作者の名前。100 文字まで",
    authors: "作者の一覧。名前だけか、<code>{ name, url }</code>（url は http か https）",
    homepage: "サイトの URL",
    source: "ソースの URL",
    issues: "不具合の報告先の URL",
    license: "ライセンスの名前",
    page: "Plugins ページに出す説明の .md。相対パス",
    locales: "言語コード → 訳の .json（相対パス）。訳は <code>{ \"英語\": \"訳\" }</code> の形で、コマンドやパネルの名前、<code>i18n.t</code> に効く",
    permissions: "使う権限。入れるときにユーザーに見せる。下の表のどれか"
};

export const PERMISSIONS_DOC = {
    registerThemes: ["テーマと、パネルの効果を足す", "<code>addThemes</code> <code>addPanelEffects</code>"],
    registerProjectTypes: ["プロジェクトの種類と、その編集画面を足す", "<code>addProjectTypes</code>"],
    readProjects: ["プロジェクトを開いた・閉じたを知る", "<code>projectOpened</code> <code>projectClosed</code>"],
    storage: ["自分だけの設定やデータを VMRM の中に残す", "<code>api.storage</code>"],
    exportFiles: ["ユーザーが選んだファイルやフォルダを読み書きする", "<code>api.files</code>"],
    registerPixelTools: ["ペイントの道具を足す", "<code>addPixelTools</code>"],
    registerBrushes: ["ブラシを足す", "<code>addBrushes</code>"],
    readMinecraft: ["入っている Minecraft や Mod の jar を読む", "<code>api.minecraft</code>"],
    modrinth: ["modrinth.com とやりとりする", "<code>api.modrinth</code>"],
    registerNewItems: ["New のページに項目を足す", "<code>addNewItems</code>"],
    registerAiTools: ["AI（MCP）にプロジェクトを触る道具を渡す", "<code>addAiTools</code>"],
    customizeUi: ["VMRM のアイコンを差し替える", "<code>api.icons.write</code> <code>api.icons.remove</code>"],
    registerAssets: ["Assets のページに一覧を足す", "<code>addAssets</code>"],
    runGradle: ["リンクした Mod のフォルダで Gradle のタスクを走らせる（Mod のビルドファイルのコードが動く）", "<code>api.gradle</code>"],
    buildVmrm: ["選んだ VMRM のソースで、インストーラーを作るスクリプトを走らせる", "<code>api.build</code>"]
};

export const EVENTS_DOC = {
    addThemes: "窓が開くときに 1 回。<code>context.register</code> でテーマを登録する",
    addProjectTypes: "窓が開くときに 1 回。プロジェクトの種類を登録する",
    addPixelTools: "窓が開くときに 1 回。ペイントの道具を登録する",
    addBrushes: "窓が開くときに 1 回。ブラシを登録する",
    addNewItems: "窓が開くときに 1 回。New のページの項目を登録する",
    addAiTools: "窓が開くときに 1 回。AI の道具を登録する（<code>id</code> を省くと <code>name</code> が id になる）",
    addAssets: "窓が開くときに 1 回。Assets のページの一覧を登録する",
    addPanelEffects: "窓が開くときに 1 回。テーマのパネルごとの見た目で選べる効果を登録する",
    projectOpened: "プロジェクトの窓が開いたとき",
    projectClosed: "プロジェクトの窓が閉じたとき",
    themeChanged: "テーマが変わったとき。<code>theme</code> は <code>\"&lt;プラグイン&gt;:&lt;id&gt;\"</code> か <code>\"custom:&lt;id&gt;\"</code>"
};

export const TYPES = {
    VMRMPlugin: {
        registerEvents: "読み込んだときに 1 回呼ばれる。<code>bus.on</code> でイベントを受け、<code>api</code> で VMRM を触る"
    },
    EventBus: {
        on: "イベントを受ける。権限が足りないイベントは登録されず、Plugins ページにエラーが出る"
    },
    RegisterContext: {
        register: "1 個登録する。<code>id</code> が無い・同じ id が 2 回・形が違うものは登録されず、Plugins ページにエラーが出る"
    },
    PluginApi: {
        manifest: "自分の manifest.json の写し",
        i18n: "訳",
        storage: "自分だけの保存場所（<code>storage</code>）",
        icons: "アイコン",
        keys: "キー操作",
        exports: "ほかのプラグインと値を渡しあう",
        files: "ファイルとフォルダ（<code>exportFiles</code>）",
        minecraft: "Minecraft の jar（<code>readMinecraft</code>）",
        modrinth: "Modrinth（<code>modrinth</code>）",
        gradle: "Gradle（<code>runGradle</code>）",
        build: "VMRM のインストーラー（<code>buildVmrm</code>）",
        theme: "テーマの見た目を自分の画面に使う",
        pixelTools: "登録されているペイントの道具（全プラグインぶん）。<code>key</code> は <code>\"&lt;プラグイン&gt;:&lt;id&gt;\"</code>",
        brushes: "登録されているブラシ（全プラグインぶん）",
        newItems: "登録されている New の項目（全プラグインぶん）",
        aiTools: "登録されている AI の道具（全プラグインぶん）",
        notify: "画面に短い知らせを出す。<code>\"error\"</code> なら赤",
        log: "開発者ツールのコンソールに、頭に <code>[id]</code> を付けて出す"
    },
    PluginI18n: {
        lang: "今の言語コード（小文字、例 <code>\"ja\"</code>）",
        t: "自分の locales で訳す。訳が無ければそのまま。<code>{name}</code> は vars の値に置き換わる",
        useT: "React の部品の中で使う <code>t</code>。言語が変わると描き直す",
        subscribe: "言語か訳が変わったら呼ばれる。返り値を呼ぶと止まる"
    },
    PluginStorage: {
        get: "保存した値を読む。無ければ <code>fallback</code>",
        set: "値を保存する。JSON にできる値だけ。中身は VMRM のデータの plugindata/&lt;id&gt;.json"
    },
    PluginIcons: {
        register: "アイコンの SVG を名前つきで登録する。名前は <code>\"&lt;id&gt;.&lt;名前&gt;\"</code> になり、UI Icons でドット絵に差し替えられる",
        get: "差し替えたドット絵。名前は register のときの名前。差し替えていなければ <code>null</code>",
        subscribe: "差し替えが変わったら呼ばれる。返り値を呼ぶと止まる",
        list: "登録されている全部のアイコン（本体と全プラグイン）と、差し替えたかどうか",
        read: "差し替えた PNG。名前は list の <code>name</code>（頭まで全部）",
        layers: "起動画面の絵のレイヤー。ほかのアイコンは <code>null</code>",
        write: "PNG で差し替える（<code>customizeUi</code>）",
        remove: "差し替えをやめる（<code>customizeUi</code>）"
    },
    IconOverride: {
        url: "画像の URL（blob:）",
        w: "幅（px）",
        h: "高さ（px）"
    },
    PluginKeys: {
        register: "キー操作を登録する。id は <code>\"&lt;プラグイン&gt;.&lt;id&gt;\"</code> になり、設定の Keys で変えられる",
        get: "今のキー（例 <code>[\"Ctrl+Shift+N\"]</code>）",
        matches: "そのキーが押されたか",
        mode: "押されたキーが切り替え（<code>\"toggle\"</code>）か押している間（<code>\"hold\"</code>）か。違うキーなら <code>null</code>",
        handle: "キーが押されたら <code>run</code> を呼ぶ。<code>enabled</code> が false を返す間は呼ばない。返り値を呼ぶと止まる",
        subscribe: "キーの割り当てが変わったら呼ばれる。返り値を呼ぶと止まる"
    },
    KeyAction: {
        id: "プラグインの中での名前",
        title: "Keys の設定に出す名前",
        context: "効く場所の名前。省くと <code>\"Project\"</code>（プロジェクトの窓のどこでも）。ほかの名前にすると、同じ名前と <code>\"Project\"</code> の中だけでキーのぶつかりを調べる",
        keys: "初めのキー。例 <code>\"Ctrl+Shift+N\"</code>、マウスは <code>\"Left\"</code> <code>\"Middle\"</code> <code>\"Right\"</code> <code>\"Wheel\"</code>",
        fixed: "ユーザーが変えられないキー",
        group: "同じプラグインの同じ group どうしは、同じキーでもぶつかり扱いにしない",
        section: "Keys の設定での見出し",
        modes: "押している間だけ効く（hold）にも切り替えられる",
        hold: "初めから hold で効くキー"
    },
    PluginExports: {
        provide: "名前つきで値を出す",
        get: "ほかのプラグイン（id）が出した値。無ければ <code>undefined</code>"
    },
    FileFilter: {
        name: "ダイアログに出す名前",
        extensions: "拡張子（点なし、例 <code>\"png\"</code>）"
    },
    TreeFile: {
        path: "フォルダからの相対パス",
        data: "中身。文字列は UTF-8 で書く"
    },
    PluginFiles: {
        saveFile: "保存先をユーザーに選ばせて書く。選んだパス（やめたら <code>null</code>）",
        pickFolder: "フォルダを選ばせる。そのフォルダはこのあと読み書きできる",
        writeFiles: "フォルダの中にまとめて書く。<code>overwrite: false</code> なら今あるファイルは飛ばす",
        removeFiles: "フォルダの中のファイルを消す。消した数",
        readText: "フォルダの中のテキストを読む。無ければ <code>null</code>",
        reveal: "エクスプローラーで見せる",
        workFolder: "VMRM のデータの中の作業用フォルダ（名前は英数字・<code>_</code> <code>-</code> の 64 文字まで）。<code>reset</code> で空にする",
        readBytes: "フォルダの中のファイルをバイト列で読む。無ければ <code>null</code>",
        gradleRootProperties: "上にある Gradle のルート（settings.gradle のあるフォルダ）の gradle.properties。フォルダ自身がルートなら <code>null</code>",
        modRoot: "Mod のフォルダの元（META-INF/mods.toml などのある所）を探す",
        installedPacks: ".minecraft の resourcepacks にあるパック。返したものは読み書きできる",
        list: "フォルダの中の一覧。無ければ <code>null</code>",
        remember: "選んだフォルダを、次に起動したときも使えるようにする",
        openText: "テキストファイルを選ばせて読む",
        pickFile: "ファイルを選ばせる。そのファイルは readPicked・writePicked で使える",
        readPicked: "選んだファイルを読む（512 MB まで）。読めなければ <code>null</code>",
        writePicked: "選んだファイルに書く。<code>backup: true</code> なら前の中身を VMRM のデータに残し、その場所を返す",
        rememberPicked: "選んだファイルを、次に起動したときも使えるようにする",
        clipboardFiles: "コピーされているファイルのうち、その拡張子のもの。返したものは読める",
        pickedExists: "選んだファイルが今もあるか"
    },
    PluginMinecraft: {
        jars: "入っている Minecraft の jar（.minecraft/versions と、VMRM が落としたもの）",
        pickJar: "jar をユーザーに選ばせる",
        textures: "jar の中のテクスチャのパスと、そのうちアニメーションするもの",
        read: "jar の中のファイルを読む",
        model: "モデルの JSON（id は <code>\"minecraft:block/stone\"</code> の形）。無ければ <code>null</code>",
        packIcon: "jar の pack.png。無ければ <code>null</code>",
        download: "その版の jar を Mojang から落とす",
        bedrockSamples: "GitHub の Mojang/bedrock-samples の API を GET する。<code>path</code> は <code>https://api.github.com/repos/Mojang/bedrock-samples/</code> の続き。返すのは本文",
        bedrockFile: "bedrock-samples の tag の resource_pack/ にある png・json・tga を読む",
        bedrockDevPack: "統合版の開発用のパックのフォルダを作る（<code>reset</code> で空にする）",
        javaDevPack: "Java 版の resourcepacks にフォルダを作る。名前は <code>VMRM_</code> で始める。<code>root</code> で .minecraft を選べる",
        particles: "jar のパーティクルの定義（名前 → テクスチャ）",
        meta: "jar の版と、アトラスの定義"
    },
    MinecraftJar: {
        version: "版（例 <code>\"1.21.4\"</code>）",
        path: "jar のパス",
        mod: "Mod の jar なら <code>true</code>"
    },
    PluginModrinth: {
        get: "Modrinth の API を GET する。<code>path</code> は <code>https://api.modrinth.com/v2/</code> の続き。JSON を読んで返す",
        download: "Mod の jar を落として sha512 を確かめ、VMRM のデータに置く",
        mods: "落とした Mod の一覧",
        remove: "落とした Mod を消す"
    },
    ModrinthFile: {
        url: "落とす URL",
        sha512: "ファイルの sha512",
        file: "ファイル名",
        project: "Modrinth のプロジェクトの id",
        title: "Mod の名前",
        version: "Mod の版"
    },
    ModJar: {
        path: "jar のパス",
        project: "Modrinth のプロジェクトの id",
        title: "Mod の名前",
        version: "Mod の版",
        file: "ファイル名"
    },
    PluginGradle: {
        run: "フォルダの gradlew でタスクを走らせる。出力は 1 行ずつ <code>onEvent</code> に来る。<code>java</code> で JDK を選べる",
        javas: "見つかった JDK の一覧"
    },
    GradleRun: {
        id: "走らせた番号",
        root: "Gradle のルート",
        args: "gradlew に渡した引数",
        java: "使った JDK。既定なら <code>null</code>",
        stop: "止める。止めたら <code>true</code>",
        done: "終わったら終了コード"
    },
    JavaHome: {
        path: "JDK のフォルダ",
        version: "主な版（例 <code>21</code>）",
        name: "表示する名前"
    },
    PluginBuild: {
        installer: "VMRM のソースのフォルダ（vmrm_all か vmrm）で、描いたアイコンを写してインストーラーを作るスクリプトを別の窓で走らせる"
    },
    ProjectInfo: {
        id: "プロジェクトの id",
        name: "プロジェクトの名前",
        type: "種類。<code>\"&lt;プラグイン&gt;:&lt;id&gt;\"</code>",
        created: "作った時刻（ミリ秒）",
        modified: "最後に変えた時刻（ミリ秒）"
    },
    FileDropDetail: {
        paths: "落としたもののパス。ファイル（フォルダは除く）は <code>files.readPicked</code> で読める",
        x: "落とした位置（画面の px）",
        y: "〃"
    },
    TreeDropDetail: {
        id: "木の行の id",
        doc: "その行の doc"
    },
    ProjectType: {
        id: "プラグインの中での名前。プロジェクトの <code>type</code> は <code>\"&lt;プラグイン&gt;:&lt;id&gt;\"</code>",
        name: "New Project に出す名前",
        group: "New Project での見出し",
        description: "New Project に出す説明",
        icon: "アイコンの SVG",
        iconName: "UI Icons で差し替えるときの名前（<code>icons.register</code> の名前）",
        options: "New Project で聞く項目",
        single: "1 個しか作れない。2 個目を作ろうとすると今あるものを開く",
        noExplorer: "左の木を出さない",
        create: "新しいプロジェクトのデータを作る。options で聞いた値が来る",
        explorer: "左の木",
        watchExplorer: "データの外のもので木が変わるとき、<code>refresh</code> を呼ぶ。返り値は止めるときに呼ばれる",
        describe: "タブの名前とアイコン。無い docId なら <code>null</code>（そのタブは出なくなる）",
        Document: "タブの中身の React の部品",
        commands: "コマンド",
        panels: "パネル",
        surfaces: "パネルのほかに、テーマの Each Panel で見た目を変えられる部品（ツールバーなど）",
        panes: "左の木の横に開くペイン",
        settings: "プロジェクトの設定のページに足す項目",
        initialDocs: "初めて開いたときに開くタブ",
        thumbnail: "Projects の一覧の絵（data URL）。保存された絵が無いときに使う",
        projectIcon: "プロジェクトのアイコン（窓の左上と Projects の一覧）。データで変えたいとき",
        treeMenu: "木の右クリックのメニュー。<code>node</code> は右クリックした所（空いた所なら <code>null</code>）",
        renameNode: "木で名前を変えたとき。文字列を返すとエラーとして出す",
        moveNode: "木でドラッグしたとき。<code>target</code> が <code>null</code> なら一番上。文字列を返すとエラーとして出す",
        aiTools: "このプロジェクトでだけ使える AI の道具",
        services: "ほかのプラグイン（New の項目や AI の道具）に渡すもの"
    },
    ProjectOption: {
        id: "値の名前。<code>create</code> に <code>{ [id]: 値 }</code> で来る",
        label: "出す名前。省くと id",
        kind: "<code>\"text\"</code>（省いたとき）・<code>\"folder\"</code>・<code>\"file\"</code>・<code>\"image\"</code>（PNG を選ぶか作る）",
        step: "同じ step の項目を 1 ページにまとめる",
        required: "空だと進めない",
        choices: "選択肢",
        choicesFrom: "選択肢をあとから読む",
        default: "初めの値",
        pattern: "正規表現。合わないと進めない",
        extensions: "<code>\"file\"</code> のときの拡張子",
        when: "ほかの値を見て、出すかどうかを決める",
        fill: "選んだ値から、名前やほかの項目を埋める。文字列を返すとエラーとして出して値を消す",
        generate: "<code>\"image\"</code> のとき、絵を作るボタンを出す。data URL を返す"
    },
    ProjectFill: {
        name: "プロジェクトの名前（空のときだけ入る）",
        values: "ほかの項目の値"
    },
    WorkspaceContext: {
        project: "開いているプロジェクト",
        data: "プロジェクトのデータ",
        setData: "データを変える。少し後で保存される",
        open: "タブを開く",
        openBeside: "横（<code>\"row\"</code>）か下（<code>\"column\"</code>）に分けて開く",
        close: "タブを閉じる",
        activeDoc: "今のタブ",
        shared: "このプロジェクトの窓で共有する値（別窓のパネルとも同じ）",
        save: "すぐ保存する",
        services: "<code>ProjectType.services</code> が返したもの"
    },
    DocumentProps: {
        docId: "このタブの doc",
        memory: "このタブだけの値。タブを閉じても窓を閉じるまで残る",
        focused: "画面を分けたとき、このタブの組が選ばれているか",
        barSlot: "タブの下の帯にある、doc の上のバーの置き場。<code>createPortal</code> でここに描くと、バーが横幅いっぱいに伸びて、サイドウィンドウがその下から始まる。ないときは <code>null</code>"
    },
    Shared: {
        get: "値を読む",
        set: "値を変える",
        use: "React の <code>useState</code> のように使う。値が変わると描き直す"
    },
    ProjectServices: {
        namespace: "Mod やパックの名前空間",
        modFolder: "Mod のフォルダ",
        textures: "テクスチャのパスの一覧",
        createTextures: "テクスチャを作る。作ったものの doc の id",
        createModel: "モデルを作る。作ったモデルの doc の id（作れなければ <code>null</code>）"
    },
    TreeNode: {
        id: "木の中での名前",
        name: "出す名前",
        icon: "アイコンの SVG",
        doc: "押すと開く doc",
        children: "子。あるとフォルダになる",
        renameValue: "名前を変えるときの初めの文字",
        tone: "<code>\"danger\"</code> で赤く"
    },
    DocumentInfo: {
        title: "タブの名前",
        icon: "タブのアイコンの SVG"
    },
    TreeActions: {
        rename: "その行の名前の変更を始める"
    },
    Command: {
        id: "プラグインの中での名前",
        title: "メニューと、ボタンにかざしたときの名前",
        icon: "アイコンの SVG。あるとコマンドの列にボタンが出る",
        menu: "入れるメニュー（<code>\"File\"</code> <code>\"Edit\"</code> <code>\"View\"</code> など）",
        shortcut: "初めのキー。Keys の設定で変えられる",
        context: "キーの効く場所（<code>KeyAction.context</code> と同じ）",
        enabled: "<code>false</code> の間は押せない",
        checked: "メニューにチェックを付ける。あると切り替えのコマンドになる",
        label: "ボタンにアイコンと並べて出す文字",
        place: "<code>\"status\"</code> で下の帯に出す",
        attention: "<code>true</code> の間、ボタンに点を付ける",
        run: "押したとき"
    },
    Panel: {
        id: "プラグインの中での名前",
        title: "パネルの名前",
        icon: "アイコンの SVG",
        dock: "初めの置き場所",
        popOut: "別窓にできる。<code>{ width, height }</code> で窓の大きさ",
        when: "出すかどうか",
        Component: "中身の React の部品",
        Settings: "パネルの頭の歯車で開く設定"
    },
    PanelProps: {
        dock: "今の置き場所。別窓なら <code>\"window\"</code>",
        popOut: "別窓にする"
    },
    SidePane: {
        id: "プラグインの中での名前",
        title: "ペインの名前",
        icon: "コマンドの列のボタンのアイコン",
        when: "出すかどうか",
        Component: "中身の React の部品。<code>close</code> で閉じる"
    },
    SettingsSection: {
        id: "プラグインの中での名前",
        title: "設定のページの見出し",
        Component: "中身の React の部品"
    },
    AiTool: {
        name: "道具の名前（英数字・<code>_</code> <code>-</code> の 64 文字まで）",
        description: "AI に見せる説明",
        properties: "引数の JSON Schema の properties",
        required: "省けない引数",
        run: "呼ばれたとき。文字列か <code>AiContent</code> の配列を返す"
    },
    PluginAiTool: {
        projectTypes: "使えるプロジェクトの種類（<code>\"&lt;プラグイン&gt;:&lt;id&gt;\"</code>）。省くと全部"
    },
    Theme: {
        id: "プラグインの中での名前",
        name: "Theme の一覧に出す名前",
        properties: "下の色と塗りのキー → CSS の値"
    },
    NewItem: {
        id: "プラグインの中での名前",
        title: "New のページに出す名前",
        icon: "アイコンの SVG",
        projectTypes: "出すプロジェクトの種類（<code>\"&lt;プラグイン&gt;:&lt;id&gt;\"</code>）。省くと全部",
        Form: "選んだときに出すフォームの React の部品"
    },
    NewItemProps: {
        project: "開いているプロジェクト",
        namespace: "名前空間",
        modFolder: "Mod のフォルダ",
        folder: "木で選んでいたフォルダ",
        textures: "テクスチャのパスの一覧",
        createTextures: "テクスチャを作る。作ったものの doc の id",
        createModel: "モデルを作る",
        open: "タブを開く",
        done: "終わったら呼ぶ。New のタブを閉じる",
        shared: "このプロジェクトの窓で共有する値",
        memory: "New のタブだけの値"
    },
    NewTextureSpec: {
        path: "テクスチャのパス（例 <code>\"block/ore\"</code>）",
        w: "幅",
        h: "高さ",
        px: "ピクセル（0xRRGGBBAA を左上から w×h 個）。省くと透明",
        group: "木で入れるグループ"
    },
    NewModelSpec: {
        name: "モデルの名前",
        format: "<code>\"java\"</code>（Java 版のモデルの JSON）か <code>\"obj\"</code>",
        source: "モデルの中身。読めなければ作らない",
        bind: "モデルの中のテクスチャの名前 → テクスチャのパス",
        slot: "初めに選ぶテクスチャの名前。省くと bind の最初",
        tree: "木の中の場所。あると Mod のフォルダには書き出さない",
        blend: "透かして描く部品の名前",
        group: "木で入れるグループ",
        ext: "そのほかのデータ（そのまま残す）"
    },
    PanelEffect: {
        id: "プラグインの中での名前。テーマには <code>\"&lt;プラグイン&gt;:&lt;id&gt;\"</code> で残る",
        name: "選ぶボタンの文字",
        title: "ボタンにホバーしたときの説明",
        backdrop: "（省略可。backdrop か mount のどちらかは要る）パネルの後ろにかける <code>backdrop-filter</code> の値。<code>url(#id)</code> で自分の SVG フィルタを指せる。テーマのぼかし・明るさ・彩度はこの後ろにつながる",
        round: "丸い部品（<code>round: true</code> で useLook したもの）に使う値。省くと backdrop",
        shine: "塗りの上・中身の下に重ねる層のクラス名。縁の光や影は、自分で足した CSS でこのクラスに書く",
        mount: "部品ごとに 1 回呼ばれる。<code>layer</code> は塗りの下に敷いた空の <code>div</code>（部品と同じ大きさ）で、ここに SVG や子要素を足したり <code>backdrop-filter</code> を付けたりできる。片付ける関数を返すと、外すときに呼ばれる（その後 layer は空に戻る）。大きさが変わるたびの重い作り直しは自分で間引く"
    },
    PanelEffectInfo: {
        round: "丸い部品（<code>round: true</code> で useLook したもの）なら true",
        motion: "テーマで Motion が入っているか。動きを付ける効果はこれを見る",
        float: "メニューや radial のような浮いている部品なら true。パネルやツールバーは false",
        glass: "効果の層をまとめた要素（塗りや光沢も入っている）",
        surface: "見た目を付けた部品そのもの。動かすときは <code>scale</code> と <code>translate</code> のプロパティを使い、<code>transform</code> と <code>opacity</code> は触らない（中の位置やガラスが崩れる）"
    },
    LookSurface: {
        id: "テーマに残る名前。パネルの id と同じにしない",
        title: "Each Panel の行の文字",
        icon: "行のアイコンの SVG",
        shape: "テーマの編集画面のプレビューの形。<code>\"strip\"</code> は細長い帯、<code>\"round\"</code> は丸、省くとパネル",
        float: "浮いている部品なら true。Each Panel に Motion の切り替えが出る"
    },
    PluginTheme: {
        useLook: "部品の見た目を読むフック。テーマで何も変えていなければ <code>null</code>"
    },
    SurfaceLookOptions: {
        round: "丸い部品のとき true（効果の round を使う）",
        fill: "塗りの色（CSS の値）。省くと <code>var(--subBackground)</code>",
        float: "メニューのように浮いている部品なら true。Motion のときに出てくる動きが付く"
    },
    SurfaceLook: {
        className: "部品に付けるクラス。線の色や中の帯を透明度に合わせる",
        style: "部品に付ける style（CSS 変数）",
        layers: "部品の最初の子に置く層（ぼかしと塗り）"
    },
    AssetSource: {
        id: "プラグインの中での名前",
        title: "Assets のページの見出し",
        icon: "アイコンの SVG",
        list: "並べるもの",
        remove: "消すボタンを押したとき",
        import: "取り込むボタンを押したとき。取り込んだ数を返すと知らせに出る",
        exportFormats: "書き出しの形式（右クリックのメニューに並ぶ）",
        export: "書き出すとき。<code>format</code> は exportFormats の id"
    },
    AssetItem: {
        id: "一覧の中での名前",
        name: "出す名前",
        preview: "絵の URL",
        info: "名前の下に出す一言",
        group: "見出し",
        view: "開いたときに出す絵と文"
    },
    AssetView: {
        preview: "絵の URL",
        text: "文"
    }
};

export const THEME_KEYS_DOC = {
    primaryBackground: "窓の地",
    subBackground: "サイドメニュー・左の木・パネル・タブの列",
    subSubBackground: "入力欄・パネルの頭・バー",
    decorationBackground: "タイトルバー・メニューバー・下の帯",
    chosenWindowButtonBackground: "選んだ行・ボタンにかざしたとき",
    accent: "目立たせる色",
    danger: "エラーと消す操作",
    primaryBorder: "太めの区切り線",
    subBorder: "細い区切り線",
    primaryText: "文字",
    subText: "少し薄い文字",
    darkText: "薄い文字",
    stressText: "明るい文字",
    windowButtonIcon: "窓の最小化・最大化・閉じる"
};

export const PAINT_KEYS_DOC = {
    "paint-window": ["窓全体（body）", "primaryBackground"],
    "paint-side": ["サイドメニューと左の木", "subBackground"],
    "paint-frame": ["タイトルバー・メニューバー・下の帯", "decorationBackground"],
    "paint-tabs": ["タブの列", "subBackground"],
    "paint-panels": ["パネルの並ぶ所と、別窓のパネル", "subBackground"],
    "ui-font": ["文字のフォント（CSS の font-family）", "VMRM の文字"],
    "glass": ["塗りがあるときの、塗っていない範囲やパネルの見出し・選んだ行などの不透明度（例 <code>\"40%\"</code>）。塗りが無いテーマでは効かない", "<code>60%</code>"]
};

export const GLASS_DOC = {
    "glass-primary": "primaryBackground",
    "glass-sub": "subBackground",
    "glass-subsub": "subSubBackground",
    "glass-deco": "decorationBackground",
    "glass-chosen": "chosenWindowButtonBackground",
    "veil-sub": "subBackground",
    "veil-subsub": "subSubBackground"
};

export const API_MANIFEST = {
    id: "example.notes",
    name: "Notes",
    version: "0.1.0",
    sdk: 1,
    main: "main.js",
    page: "README.md",
    locales: { ja: "locales/ja.json" },
    permissions: ["registerProjectTypes", "registerThemes", "readProjects", "storage"]
};

export const API_LOCALE = {
    "Notes": "メモ",
    "Add Note": "メモを足す",
    "Opened {name} ({count})": "{name} を開きました（{count} 回目）"
};

export const API_WALK = [
    ["import { definePlugin, type DocumentProps, type ProjectType } from \"vmrm-sdk\";", "<code>definePlugin</code> と、編集画面とプロジェクトの種類の型を読み込みます。"],
    ["type Note = { id: string, title: string, text: string };", "メモ 1 枚の形。<code>id</code> はタブの doc の id にも使います。"],
    ["type Notes = { notes: Note[] };", "プロジェクトのデータの形。VMRM はこれを JSON にして保存します。"],
    ["const ICON = ", "アイコンの SVG。VMRM が塗りの色を付け替えるので、塗りの形で描きます。"],
    ["function NoteEditor({ data, setData, docId }: DocumentProps<Notes>) {", "タブの中身。<code>DocumentProps&lt;Notes&gt;</code> から、データ・データを変える関数・このタブの <code>docId</code> を受け取ります。"],
    ["const note = data.notes.find(n => n.id === docId);", "このタブのメモを探します。"],
    ["if (!note) return null;", "消されたメモのタブなら何も描きません。"],
    ["return (", "入力欄を 1 つ返します。タブの中身は React の部品なので、JSX で書けます。"],
    ["<textarea value={note.text} style={{ width: \"100%\", height: \"100%\", padding: 12 }}", "メモの本文をそのまま入力欄に出します。"],
    ["onChange={e => {", "書き換えたとき。"],
    ["const text = e.target.value;", "入力欄の今の文字。"],
    ["setData(d => ({ notes: d.notes.map(n => n.id === docId ? { ...n, text } : n) }));", "このメモだけ本文を差し替えた新しいデータを渡します。保存は VMRM が少し後でします。"],
    ["}} />", "入力欄はここまでです。"],
    ["export const notes: ProjectType<Notes> = {", "プロジェクトの種類。<code>ProjectType&lt;Notes&gt;</code> にしておくと、各関数の <code>data</code> が <code>Notes</code> になります。"],
    ["id: \"notes\",", "プラグインの中での名前。プロジェクトの <code>type</code> は <code>\"example.notes:notes\"</code> になります。"],
    ["name: \"Notes\",", "New Project に出す名前。locales の訳が効きます。"],
    ["icon: ICON,", "New Project と Projects の一覧のアイコン。"],
    ["create: () => ({ notes: [{ id: \"first\", title: \"First\", text: \"\" }] }),", "作ったときのデータ。メモ 1 枚から始めます。"],
    ["explorer: data => data.notes.map(n => ({ id: n.id, name: n.title, doc: n.id, icon: ICON })),", "左の木。<code>doc</code> を付けた行は、押すとその doc のタブが開きます。"],
    ["describe: (data, docId) => {", "タブの名前とアイコンを決めます。"],
    ["return note ? { title: note.title, icon: ICON } : null;", "メモが無い doc は <code>null</code> にします（そのタブは出なくなります）。"],
    ["Document: NoteEditor,", "タブの中身に、上の部品を使います。"],
    ["initialDocs: data => data.notes.slice(0, 1).map(n => n.id),", "初めて開いたときは、最初のメモのタブを開きます。"],
    ["commands: [{", "コマンド。"],
    ["id: \"add\",", "コマンドの名前。"],
    ["title: \"Add Note\",", "メニューとボタンの名前。"],
    ["menu: \"File\",", "File メニューに入れます。"],
    ["shortcut: \"Ctrl+Alt+N\",", "初めのキー。Keys の設定で変えられます。"],
    ["run: ({ setData, open }) => {", "押したとき。<code>WorkspaceContext</code> から、データを変える関数とタブを開く関数を受け取ります。"],
    ["const id = Date.now().toString(36);", "新しいメモの id。"],
    ["setData(d => ({ notes: [...d.notes, { id, title: \"Note \" + (d.notes.length + 1), text: \"\" }] }));", "メモを 1 枚足します。"],
    ["open(id);", "足したメモのタブを開きます。"],
    ["export default definePlugin({", "プラグインの本体。<code>main.js</code> の default にします。"],
    ["registerEvents(bus, api) {", "読み込んだときに 1 回呼ばれます。<code>bus</code> でイベントを受け、<code>api</code> で VMRM を触ります。"],
    ["bus.on(\"addProjectTypes\", ({ context }) => context.register(notes));", "プロジェクトの種類を登録します。権限 <code>registerProjectTypes</code> が要ります。"],
    ["bus.on(\"addThemes\", ({ context }) => context.register({", "テーマを登録します。権限 <code>registerThemes</code> が要ります。"],
    ["id: \"dusk\",", "テーマの名前（中での名前）。"],
    ["name: \"Dusk\",", "Theme の一覧に出す名前。"],
    ["properties: {", "色と塗り。書かなかったキーは本体の初めの色になります。"],
    ["primaryBackground: \"#2a2238\",", "窓の地の色。"],
    ["accent: \"#f0a860\",", "目立たせる色。"],
    ["\"paint-window\": \"linear-gradient(160deg, #2a2238, #523044) fixed, var(--primaryBackground)\"", "窓全体の塗り。CSS の <code>background</code> の書き方で、グラデーションの下に地の色を置いています。"],
    ["bus.on(\"projectOpened\", async ({ project }) => {", "プロジェクトの窓が開いたとき。権限 <code>readProjects</code> が要ります。"],
    ["if (project.type !== api.manifest.id + \":notes\") return;", "このプラグインのメモのプロジェクトだけを見ます。"],
    ["const count = (await api.storage.get<number>(\"opened\", 0) ?? 0) + 1;", "開いた回数を読んで 1 足します。<code>api.storage.get</code> は権限 <code>storage</code> が要ります。"],
    ["await api.storage.set(\"opened\", count);", "回数を保存します。"],
    ["api.notify(api.i18n.t(\"Opened {name} ({count})\", { name: project.name, count }));", "知らせを出します。<code>api.i18n.t</code> が locales/ja.json で訳し、<code>{name}</code> と <code>{count}</code> を置き換えます。"]
];

export const UNIONS = {
    OptionValue: "<code>ProjectOption</code> の値",
    Dock: "パネルの置き場所",
    KeyMode: "キーの効き方。切り替えか、押している間か",
    TranslateVars: "訳の中の <code>{名前}</code> に入れる値",
    TreeKey: "木の右クリックの項目に付ける印。設定の Keys の <code>vmrm.tree.&lt;印&gt;</code> のキーを押すと、同じ印の項目が動く",
    TreeMenuItem: "木の右クリックのメニューの 1 行。<code>{ separator: true }</code> は区切り線",
    AiContent: "AI の道具が返すもの。画像の <code>data</code> は base64",
    GradleEvent: "Gradle の出力 1 行（<code>err</code> は標準エラー）か、終わり（<code>code</code> は終了コード）"
};
