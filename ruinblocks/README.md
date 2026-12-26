# Ruin Blocks

Ruin Blocks API を使う Mod 向けに、**New** に **Ruin Blocks** を 1 つ追加します。開くと左のサイドバーに種類が並びます。Mod Resources プロジェクトでだけ表示されます。

| 種類 | ビルダー | 作られるもの |
| --- | --- | --- |
| Block | `simpleBlock` | 全面で 1 枚、側面・上面・下面の 3 枚、または側面と上下の 2 枚（16 / 32 / 64） |
| Continuous | `continuousCube` | 本体 16×16、`_border` (16−2t)×t、`_corner` / `_outer_corner` / `_flat_corner` t×t、バリエーション 16×16 |
| Flat | `flatBlock` | シート (16w)×(16h)、線パターンは 64×64、アイテム用 16×16 |
| Model | `customModel` | ブロックのモデル `<Model>.json`（箱 1 つから始まる）と、そのテクスチャ 1 枚（16 / 32 / 64） |
| Connected | `connectedModel` | 芯のモデル `_core.json`、北の腕のモデル `_north.json`（箱 1 つずつ）、テクスチャ 1 枚 |
| Stackable | `stackableModel` | 個数ごとのモデル `<Model>.json`・`_2`・`_3`・`_4`（箱を個数ぶん）、テクスチャ 1 枚 |
| Door | `textureDoor` / `door` | Texture: 下半分 `_bottom`・上半分 `_top`（16 / 32 / 64）とアイテム `item/<id>` 16×16。Model: テクスチャ 1 枚（モデルは自分で用意する） |
| Trapdoor | `textureTrapdoor` / `trapdoor` | テクスチャ 1 枚（16 / 32 / 64）。Model ではモデルを自分で用意する |
| Fence | `fence` | `_pole` 32×32、`_face` 32×32 |
| Thin Fence | `thinFence` | `_pole` 32×32、`_face` 16×16 |

## 入れ方

`ruinblocks-<版>.vmrmplugin` を VMRM の **Plugins** 画面に落とすか、**+** から選びます。このフォルダで `npm run pack` を実行すると作れます。3D のプレビューと、New で作ったときの Mod への書き込みには、この機能に対応した次の版の VMRM 本体が必要です。

## 使い方

1. **New** の **Ruin Blocks** を開き、左のサイドバーで種類を選ぶ（最後に選んだ種類を覚えている）。エクスプローラーでテクスチャのフォルダを右クリックして **New Texture** から開くと、**Folder** にそのフォルダが入る
2. id・英語名・日本語名・クリエイティブグループと各設定を入れる
   - **group** は Mod のタブの中で **+** で開け閉めできるアイテムグループ。候補には、Mod で `registry.creativeGroup(...)` 登録済みのものだけが出る（書き込み先と同じフォルダの .java から読む）
   - 候補にない名前を入れると **New Group** の行が出て、グループの英語名・日本語名を入れられる。Mod に書き込むとき、`registry.creativeGroup("<group>", ...).register();` も 2 行の間に一緒に書き込まれる（コピーするコードにも入る）。登録されていないグループを使ったブロックは、API がグループに入れずに並べる
3. **+** で足りないテクスチャを作る（同じパスのものがあればそのまま使う）。書き込み先が決まっていれば、コードも Mod に書き込まれる（下の「Mod に書き込む」）
4. Block・Continuous・Fence・Thin Fence・Connected・Stackable・Door と Trapdoor（Texture）は、そのまま 3D のプレビューが開く。Model は作ったモデルがそのまま開くので、普通のモデルと同じように箱を足して形を作る。エクスプローラーの **ruin blocks** フォルダからいつでも開ける
   - 1 つのブロックで作ったテクスチャは、エクスプローラーでブロックの名前の 1 行にまとまる（3D のプレビューがあるものはキューブのアイコンで、押すとプレビューが開く）
   - まとまった行やプレビューを消すと、そのブロックで作ったテクスチャもまとめて消える。既にあったテクスチャを面に使っただけなら消えない
5. 書き込み先を決めていないときは、右の **Block** パネルか上のコピーボタンでコードをコピーして、Mod の `registry` の登録処理に貼る

その後 `./gradlew :mod:runData` を実行すると、ブロックステート・モデル・翻訳などが生成されます。VMRM の Gradle パネルで runData と runClient を一緒に選ぶと、runData が終わってから runClient を別に起動します（1 回の gradle でまとめて走らせると、生成したものがクライアントに入らないため）。

## Mod に書き込む

1. Mod の登録ファイル（例: `InitBlocks.java`）で、ブロックを登録したい場所に次の 2 行を置く

   ```java
           // VMRM ruinblocks begin
           // VMRM ruinblocks end
   ```

2. New か Block パネルの **Mod** 行にあるフォルダのボタンで、そのファイルを選ぶ。プロジェクトにリンクした Mod フォルダに `vmrm.json` ができる。手で書いてもよい。パスは Mod フォルダからの相対パス

   ```json
   {
     "ruinblocks": {
       "file": "src/main/java/com/example/init/InitBlocks.java"
     }
   }
   ```

3. New の **+** で作ると、2 行の間の最後にコードが足される。同じ id のブロックが既にあれば、その場で置き換える
4. 一度 Mod に書き込んだブロックは、3D プレビューで設定（Shapes・名前・グループなど）を変えると、少し待ってから自動で書き直される。まだ書き込んでいないブロックは、上のバーの書き込みボタン（ファイル名が出ているボタン）を押す。まだ書き込んでいない変更があると色が付く

- 2 行の間は VMRM が書き換える場所です。間にある他のブロックやコメントは残しますが、続いた空行は 1 行に詰めます
- id を変えてから書き込むと、前の id のコードが置き換わります
- プレビューやテクスチャを消しても、ファイルのコードは消えません。手で消してください
- コードに要る import（`BlockBehaviour`・`Blocks`・`BlockTags`・`SimpleBlockBuilder`・`StackableCustomModelBlock`・`RuinDoorBlock`・`RuinTrapdoorBlock`・`BlockSetType` など）がファイルに無ければ、書き込むときに import の行を足します（最後の import の下）
- 2 行が無いか、2 組以上あるときは書き込みません。Mod 行に 2 行の見本とコピーボタンが出ます
- 同じ id が 2 行の外（手で書いた登録）や、同じフォルダの他の .java にあるときは、二重登録になるので書き込みません。New と AI ツールでは、テクスチャもプレビューも作らずに止まります。`quietConcrete(...)` のような自前の関数で作る id は分かりません
- 2 行は複数のファイルに置けます。New で作ったブロックは `vmrm.json` のファイルに、Mod から読み込んだブロックはそれが書かれているファイルに書き戻されます

## Mod のブロックを読み込む

**File** → **Import Ruin Blocks** で、Mod にもう登録してあるブロックを **ruin blocks** フォルダに 3D のプレビューとして並べます。

- 読むのは `vmrm.json` のファイルと同じフォルダの .java（`vmrm.json` が無ければ `src/main/java` の下すべて）
- 対象は `registry.simpleBlock / continuousCube / flatBlock / fence / thinFence / connectedModel / stackableModel / textureDoor / door / textureTrapdoor / trapdoor("<id>", …)…register();` の形で、id が文字列で書かれているもの。`customModel` はモデルそのものがエクスプローラーに出ているので読みません
- `door` と `trapdoor`（自分のモデルを使うもの）は、プロジェクトにある `<モデル>_icon` のモデル（JSON か OBJ）をプレビューにする。無ければ読み込まない
- 2 行の間にあり、プラグインが同じコードを作り直せるブロックは、そのまま設定を変えて書き戻せます。プラグインに無い設定（`.icon(...)`・`.waterloggable()`・当たり判定など）はそのまま残り、`Blocks.X` の写し以外のプロパティは **Like** に **Custom** と出ます
- 2 行の外にあるもの、作り直すと 1 文字でも変わるものは **Read only**（鍵のアイコン）になり、元のコードを表示するだけです。プレビューへの描き込みはできます。パネルの **Import** で読み込み直せます
- このプラグインの古い版で読み込んだ Flat は Read only のままです。**Import**（または File → Import Ruin Blocks）で読み込み直すと編集できるようになります
- もう一度実行すると、読み込んだプレビューを Java の今の内容で更新します。New で作ったブロックは触りません
- そのブロックだけが使うテクスチャは、New で作ったブロックと同じく、エクスプローラーでブロックの名前の 1 行にまとまる。2 つ以上のブロックが使うテクスチャはまとめない
- まとまった行やプレビューを消すと、そのテクスチャもプロジェクトから外れるが、Save しても Mod のファイルは消えない

## 面の指定（Ruin Block）

**Faces** で、どの面に同じテクスチャを貼るかを先に決めます。

| Faces | 使うテクスチャ | 生成されるモデル |
| --- | --- | --- |
| All | 全面に 1 枚 | `cube_all` |
| Side/Top/Bottom | 水平の 4 面に 1 枚、上面・下面に 1 枚ずつ | `cube_bottom_top` |
| Side/End | 水平の 4 面に 1 枚、上下に 1 枚 | `cube_column` と同じ貼り方 |

各面のパスには既にあるテクスチャも指定できます。作ったあとでも右のパネルで Faces を変えられ、増えた面には元の面のテクスチャが複製されます。

## 向きのある模様（Ruin Block）

**Horizontal Axis** をオンにすると `horizontalAxis()` が付き、ブロック・ハーフ・階段が置いた向きで模様を回すようになります。縞やトタンのように、上から見て向きのあるテクスチャに使います。

- 置いたときに見ていた向きが南北なら軸 Z、東西なら軸 X になる。階段は自分の向き（facing）を使う
- 軸 Z はテクスチャをそのまま、軸 X は上面と下面だけを 90° 回して貼る。側面は回らない
- 同じ軸どうしなら、逆向きに置いても模様の位置がずれずにつながる
- **Random Rotate** とは同時に使えない

## Model

- **Model** はモデルのパス（`.json` なし）。空なら `<Folder>/<id>`。`customModel` の 4 つめの引数になり、Mod の `models/` の下に同じパスで書き出される
- 既にあるモデルを使うときは **Existing** をオンにする。モデルもテクスチャも作らず、コードだけを作る（オフのまま同じパスで作ると、同じ名前のモデルがもう 1 つできてしまう）。AI ツールは、同じ名前のモデルがあれば自動でそのまま使う
- **Start** は最初の箱（Cube / Slab / Panel / Post）。Cube 以外は、同じ大きさの `collisionBox` も付く
- **Rotate** は置いたときの向き（None / Horizontal / All）、**Render** は Cutout / Translucent にすると `renderLayer` が付く
- Cube 以外か Solid 以外のときは `noOcclusion()` が付く
- 作るモデルは `"parent": "block/block"` で、テクスチャは `"0": "<名前空間>:<Texture>"` で入る

## Connected

芯と、腕を 4 方向に回したものを重ねたプレビュー（全部つながった形）が開く。

- **Core** / **Arm** はモデルのパス（`.json` なし）。空なら `<Folder>/<id>_core` / `_north`。腕は北向きに作り、API が東・南・西に回す
- 既にあるモデルを使うときは **Existing** をオンにする。モデルを作らず、プレビューはプロジェクトのモデルから作られる
- **Width** / **Height** は当たり判定の太さと高さ。新しく作るモデルの箱もこの大きさになる
- **Link** は連結のグループ。同じグループのブロックどうしがつながる（空なら id）。**Connect to Solid** をオフにすると、普通のブロックにはつながらない
- モデルのテクスチャ `#0` は API が `texture` に差し替えるので、プレビューも同じように描く

## Stackable

1〜4 個を 1 マスに置けるブロック。個数ごとのモデルを横に並べたプレビューが開く。

- **Model** は 1 個のときのモデルのパス。2 個以上は `_2`・`_3`・`_4` が付く
- 新しく作るときは、個数ごとの箱と、その外形に合わせた当たり判定（`collisionBoxWhenAll(...).collisionBox(...).end()`）も付く
- **Existing** をオンにすると、モデルを作らずコードだけを作る（当たり判定も付かない）

## Door

バニラのドアと同じように動く 2 マスのドアです。開く向き、隣に置いたときの両開き、レッドストーン、片方を壊すと両方消えるところまで同じです。ドアに対応した版の Ruin Blocks API（`registry.textureDoor` / `registry.door` があるもの）が要ります。

- **Mode** の **Texture** は `textureDoor`。形はバニラのドアと同じで、下半分 `_bottom`・上半分 `_top` の 2 枚と、手に持ったときの `item/<id>`（16×16。パスは id で決まる）を描く。プレビューは閉じたドアの横に、アイテムの絵（インベントリや手に持ったときの絵）を 1 枚の板として並べたもの。上のバーの **Bottom** / **Top** / **Item Icon** で描く面を選ぶ。バーの **Open** を押すと、ドアが蝶番を軸に開いた形になる（もう一度押すと閉じる）。どちらの端が動くか、取っ手をどこに描くかを確かめるのに使う。開いたままでも描ける。コードには影響しない。透明にした部分（窓など）は抜けて見える
- 取っ手はテクスチャに描く。バニラと同じ位置は、上下の継ぎ目の右寄り（x 11〜12、Top の下 2 行と Bottom の上 1 行）。蝶番が逆向きのドアは、ゲームが左右を反転して貼るので、1 か所に描けばよい。New の **Start** の **Handle**（初めからオン）で、灰色の下地にその位置の取っ手が入った状態から描き始められる
- **Model** は `door`。自分で作ったモデルを使う。**Model** のパスの後ろに `_empty`・`_icon`・`_lower_left_closed` … `_upper_right_open` を付けた 10 個が要る（北向きに置いたときの形で、蝶番が西側、閉じた板は z 13〜16）。**OBJ** をオンにすると `.useObj()` が付く。New ではコードと、無ければテクスチャだけを作る。プレビューは **Import Ruin Blocks** のときに `_icon` のモデルから作られる
- **Sound** は開け閉めの音（Iron / Wood）。**Open by Hand** をオフにすると手では開かず、レッドストーンだけで開く。どちらかを変えると `.customSupplier(RuinDoorBlock.supplier(BlockSetType.X, true か false))` が付く
- **Like** は Iron Door / Oak Door。Oak Door にすると Sound が Wood、Tool が Axe に変わる（あとから変えられる）
- id を変えたら、アイテムのテクスチャも `item/<新しい id>` に変える（右のパネルに出る）

## Trapdoor

バニラのトラップドアと同じように動きます。置いた場所で上下どちらの半分に付くかが決まり、手とレッドストーンで開き、水を入れられ、はしごの真上で開くと登れます。トラップドアに対応した版の Ruin Blocks API（`registry.textureTrapdoor` / `registry.trapdoor` があるもの）が要ります。

- **Mode** の **Texture** は `textureTrapdoor`。形はバニラのトラップドアと同じで、テクスチャは 1 枚。バニラと同じく全体が上と下の面に、外側の 3px が縁に貼られる。アイテムも閉じた形で表示される。プレビューは閉じた形の横に開いた形を並べたもの。透明にした部分は抜けて見える
- **Model** は `trapdoor`。自分で作ったモデルを使う。**Model** のパスの後ろに `_empty`・`_icon`・`_bottom`・`_top`・`_open_bottom`・`_open_top` を付けた 6 個が要る（facing=north のときの形で、蝶番は南の端、開いた板は z 13〜16）。閉じた形も向きに合わせて回るので、取っ手などを付けられる。**OBJ**、New で作るもの、プレビューは Door と同じ
- **Sound** と **Open by Hand** は Door と同じ。どちらかを変えると `.customSupplier(RuinTrapdoorBlock.supplier(BlockSetType.X, true か false))` が付く
- **Like** は Iron Trapdoor / Oak Trapdoor。Oak Trapdoor にすると Sound が Wood、Tool が Axe に変わる（あとから変えられる）

## Flat

床・天井・壁に貼り付く薄いブロック（`flatBlock`）。プレビューはシートを地面に並べたもので、右に Item Icon と、生えもの（`sprout`）のテクスチャを 1 枚ずつ立てて並べます。

- 右の **Block** パネルで、API の Flat の設定をすべて変えられる
  - **Sheet** / **Lines**（`sheet(…)` / `lines(…)`）、シートの大きさ、シートの数（2 枚目からは場所ごとに使い分けられる。Lines では破線の位相ごとに 1 枚）
  - **Family** と **Level**、**Oriented**、**Emissive**
  - **Edge**: Soft（既定のマスク）/ Sharp（`noEdgeMask()`）/ Mask（自分のマスクのパス）
  - **Join**: Ground / Ceiling / Wall（`connectTo`）
  - **Icon**: アイテム用のテクスチャ（`itemTexture`）
  - **Sprouts**: 生えもののテクスチャ・1 面あたりの数・大きさ（最小〜最大）・傾き。**+** で増やし、× で消す
- 生えものは、ゲームと同じ計算で 1 ブロックごとに散らして表示する（並び方は見本で、ゲームではシートの透明なところには生えない）
- 上のバーの芽のアイコンの横で、生えものを **All**（全部）/ **Selected**（バーで選んでいるテクスチャだけ）/ **Hidden**（隠す）に切り替えられる。シートを描くときは Hidden にすると塗りやすい。この切り替えはコードには入らない
- 右に立てた見本の板にも描ける。生えもののテクスチャはこの板で描くのが楽

## 他の設定（More）

右のパネルの **More** に、プラグインの欄に無い呼び出し（`.waterloggable()`・`.translate("de_de", "…")`・`.collisionBox(…)` など）を 1 行に 1 つ書けます。欄から出たとき（または Ctrl+Enter）に、どの行も `.` で始まり括弧と引用符が閉じていれば、コードに入って書き込まれます。閉じていないあいだは赤い枠になり、書き込みません。

## Fence / Thin Fence

API の `fence_pole` と `fence_face_*`（Thin Fence は `fence_light_face_*`）と同じ形のプレビューが開く。上のバーの **Pole** / **Face** で描く面を選ぶ。右の **Block** パネルの **Kind** で、あとから Fence と Thin を切り替えられる。

## 3D で描く

プレビューは普通のモデルと同じようにペイントできます。上のバーの面（Side / Top / Base / Border など）を選ぶと、その面のテクスチャに描かれます。

Ruin Continuous のプレビューは、API の描画をそのまま再現したつながったブロックです。

- **Wall**（3×3 の壁から 1 つ抜いたもの）、**Cube**（3×3×3 から角を 1 つ抜いたもの）、**Single**（1 つだけ）で並べ方を切り替えられる
- 縁・角は本体の上に重ねて表示される。Border や Corner を選んでいるときは、その部分だけに描ける
- New の **Outline** をオンにすると、灰色の本体と 1px の暗い縁から描き始められる

テクスチャの境目を見たいときは、3D のバーの **テクスチャの境目**（Texture Borders）をオンにします。描く場所でテクスチャが変わるところ（ドアの上下、Continuous の縁・角、面の端など）に色の付いた線が出ます。Continuous で Border や Corner を選んでいるときは、本体に重ねた縁・角の部品の枠も出ます。オン・オフは保存され、ほかのモデルにも効きます。

ドアの上と下のように、同じ平面で隣り合う別のテクスチャは、**指先（Smudge）** でまたいでこすれます。境目を越えると、こすっていた色をそのまま次のテクスチャへ持っていきます。ペンや大きいブラシの形は境目で切れ、向こう側には描かれません。

## AI から使う

MCP で VMRM に接続した AI は `ruin_block` ツールを使えます。種類・id・各設定を渡すと、登録コードと必要なテクスチャ（パス・サイズ・あるかどうか）を返します。種類は simple / continuous / flat / model / fence / thinfence / connected / stackable / door / trapdoor です。`create: true` で足りないテクスチャを作り、3D のプレビュー（model は作ったモデル）を開きます。書き込み先が決まっていれば、コードも Mod に書き込みます（`write: false` で書き込まない）。

## メモ

- t は縁の太さ（`continuousCube` の size）です。縁と角のテクスチャは描画時にその大きさへ引き伸ばされます。
- 北と南で違うテクスチャのように 6 面をすべて別にしたいときは、Model で作って面ごとに描いてください。
- プレビュー用のモデルは Mod には書き出されません。ブロックのモデルは `runData` が作ります。
- Model・Connected・Stackable で作ったモデルはプレビューではなく本物のモデルなので、**Save** で Mod の `models/` に書き出されます（VMRM 本体のこの修正より前の版では書き出されません）。エクスプローラーのテクスチャのまとまりには入らず、テクスチャを消してもモデルは残ります。
