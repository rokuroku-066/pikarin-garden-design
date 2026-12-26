# ディレクトリと責務

PCブラウザ専用のアプリをビルド不要のJavaScriptモジュールで構成する。入口は [index.html](index.html)。[main.js](src/main.js) が初期設定、世界の生成または復元、固定刻みの更新、描画、自動保存を接続する。

## 文書の読み方

- [README](README.md) は起動、保存管理、試験の入口。[観察ガイド](docs/guide.md)は実際に庭を見ながら各機能を探すときに使う。
- [現行仕様](SPECIFICATION.md)は開始条件、更新順序、保存と検証の基準をまとめる。詳細は[暮らしと群れ](docs/life/)、[自然と資源](docs/nature/)、[観察と記録](docs/observation/)に分ける。
- [素材仕様](ASSET_SPECIFICATION.md)は原稿の用途、切り出し、描画の寸法と基準点をまとめる。[開発手順](AGENTS.md)は変更時の確認とGitの運用を定める。

## ゲーム本体と開発サーバー

| パス | 担当 | 最初に読むファイル |
|---|---|---|
| [src/core/](src/core/) | 版・寸法・設定値、固定刻みと乱数 | [設定](src/core/config.js)・[時計](src/core/clock.js)・[乱数](src/core/random.js) |
| [src/simulation/](src/simulation/) | 庭の生成と更新、住人・自然・資源の状態 | [世界](src/simulation/world.js)・[個体と共有世界](src/simulation/actors.js) |
| [src/character/](src/character/) | 記憶や体調に基づく行動の選択、作業の進行と中断 | [行動](src/character/behavior.js)・[個性と夢](src/character/personality.js) |
| [src/progression/](src/progression/) | 操作の受付と実行、進行中の状態の検証、花の系統 | [操作](src/progression/operations.js)・[進行](src/progression/garden.js)・[系統](src/progression/lineage.js) |
| [src/records/](src/records/) | 世界の出来事を記録し、家系や季節の記録を読み出す | [日記](src/records/journal.js)・[続柄](src/records/kin.js) |
| [src/rendering/three/](src/rendering/three/) | 標準の立体表示、投影とクリック判定、全景の撮影 | [庭の描画](src/rendering/three/garden.js)・[カメラ](src/rendering/three/camera.js) |
| [src/rendering/](src/rendering/) | 共通の配置・補間、平面表示と挿絵 | [配置](src/rendering/scene-layout.js)・[補間](src/rendering/motion.js)・[平面描画](src/rendering/renderer.js) |
| [src/vendor/](src/vendor/) | 同梱の描画ライブラリ | [Three.js](src/vendor/three.module.js)・[MITライセンス](src/vendor/THREE-LICENSE.txt) |
| [src/ui/](src/ui/) | 初期設定、画面操作、観察、字幕、写真と保存管理 | [画面](src/ui/game.js)・[字幕](src/ui/narrative.js)・[スタイル](src/ui/styles.css) |
| [src/persistence/](src/persistence/) | 保存内容の検証、主保存・予備・写真の読み書き | [セッション](src/persistence/session.js)・[検証](src/persistence/storage.js) |
| [assets/pikarin/](assets/pikarin/) | 平面表示・挿絵用の基本三面の原稿 | [切り出しと描画](ASSET_SPECIFICATION.md#切り出しと描画) |
| [assets/references/](assets/references/) | 輪郭・配色・表情などの参考画像 | [外見の基準](ASSET_SPECIFICATION.md#外見の基準) |
| [scripts/](scripts/) | 入口・ソース・素材を配信する開発用HTTPサーバー | [起動処理](scripts/serve.mjs) |

## 立体の庭

[main.js](src/main.js) はWebGL 2を利用できるときに[立体描画](src/rendering/three/garden.js)を読み込む。初期化に失敗した場合や描画コンテキストを失った場合は[平面描画](src/rendering/renderer.js)に切り替える。世界の更新、行動選択、記録と保存はどちらの表示でも共通。

同梱する [three.module.js](src/vendor/three.module.js) は npm の `three@0.169.0` に含まれる `build/three.module.min.js` を改名したもの。更新時は[ライセンス](src/vendor/THREE-LICENSE.txt)も合わせて確認する。

| 担当 | 実装 |
|---|---|
| 画面と写真 | [カメラ](src/rendering/three/camera.js)が追従・自由視点・全景の座標変換を行う。[レンズ](src/rendering/three/lens.js)で奥行きに応じてぼかしと陰影を加える。[季節写真](src/ui/backup.js)には専用の描画領域で撮った全景を渡す。 |
| 住人 | [モデル](src/rendering/three/pikarin-model.js)で体・手足・表情を組み立て、[姿勢](src/rendering/three/residents.js)と[持ち物](src/rendering/three/pikarin-props.js)を行動に合わせる。 |
| 地面・水・草原 | [地形と水面](src/rendering/three/ground.js)は起伏、水位と反射を計算する。[草房と細葉](src/rendering/three/meadow-grass.js)は風に合わせてしなり、[地表の細部](src/rendering/three/meadow-details.js)は穂、足跡、浮き葉などを配置する。 |
| 質感と木漏れ日 | [植物の表面](src/rendering/three/plant-surfaces.js)は樹皮、果皮、花弁や葉の模様を作る。[木漏れ日](src/rendering/three/canopy.js)はレンズで復元した位置に日光と月光を投影する。 |
| 草木・建物 | [枝葉と木材の形状](src/rendering/three/botany.js)を[果樹・花・資源](src/rendering/three/grove.js)と[寝床・集落](src/rendering/three/homes.js)で共有する。[小動物](src/rendering/three/wildlife.js)の足場には同じ枝先や花の芯を使う。 |
| 天候・光・画面上の絵 | [空と照明](src/rendering/three/sky.js)で日照や雨雪、[遠景](src/rendering/three/horizon.js)で庭の外の森、[光の描画](src/rendering/three/light.js)で蛍や夜道の光を扱う。[前景のCanvas](src/rendering/three/overlay.js)に虹、夢、選択枠を重ねる。 |

## 保存と再開

1. [セッション](src/persistence/session.js)が[IndexedDBと更新権](src/persistence/database.js)を管理し、保存・再開・リセットの処理を順番に実行する。
2. [主保存と予備の選択](src/persistence/snapshots.js)では、世代番号と保存時刻を確かめてから[世界の検証](src/persistence/storage.js)を呼ぶ。版、地図の寸法、[種の一意性](src/persistence/flower-seeds.js)、各住人の参照などを照合する。
3. [管理画面](src/ui/backup.js)からの書き出しと復元では、[バックアップ処理](src/persistence/backup.js)が庭と写真を一つのファイルにまとめ、読み込み時に両方を検証する。

## 機能別の実装

以下では世界の計算と画面との対応を示す。`src/rendering/` 直下の描画処理は平面表示や挿絵を担当し、形や位置を求める処理の一部は[立体の庭](#立体の庭)でも使う。

| 機能 | 世界・行動・記録 | 描画・画面 |
|---|---|---|
| 家族と群れ | [誕生と定住](src/simulation/population.js)・[外見の遺伝](src/simulation/appearance.js)・[独立と合流](src/simulation/groups.js)・[同居条件](src/simulation/habitat.js) | [仲間と家系図](src/ui/companions.js)・[群れの印](src/rendering/group-map.js)・[背くらべ](src/ui/family-height.js) |
| 食事と寝床 | [採食の競合](src/simulation/foraging.js)・[就寝と起床](src/character/sleep.js)・[寝床の移転](src/simulation/homes.js)・[材料の組み込み](src/character/nest-work.js) | [寝姿](src/rendering/sleep-pose.js)・[寝床と土地の調査](src/ui/inspection.js) |
| 焚火 | [火の場所と燃焼時間](src/simulation/campfire.js)・[小枝集め、点火と合流](src/character/campfire.js) | [立体の炎と火の粉](src/rendering/three/campfire.js)・[平面の焚火](src/rendering/campfire.js) |
| 親子の行動 | [出産と見守り](src/character/birth.js)・[親のそばへ](src/character/parent-approach.js)・[ひなたぼっこ](src/character/family-sunbath.js)・[手を振る](src/character/greeting.js) | [誕生の光](src/rendering/birth-light.js)・[立体の光](src/rendering/three/light.js)・[背丈](src/rendering/family-height.js)・[ハート](src/rendering/family-hearts.js) |
| 癖の継承 | [親の模倣](src/character/family-habits.js)・[覚えた日の記録](src/character/habit-moments.js)・[継承の照合](src/records/habit-relay.js) | [しぐさ](src/rendering/habit-portraits.js)・[空模様](src/rendering/habit-landscape.js)・[親を見た日](src/ui/family-habits.js)・[伝わった日](src/ui/habit-relay.js) |
| 表情と反応 | [なでた時の反応](src/character/petting.js) | [ドット絵](src/rendering/pixels.js)・[本体](src/rendering/pikarin.js)・[体色](src/rendering/coat.js)・[表情](src/rendering/expressions.js)・[頬に寄せる手](src/rendering/petting.js) |
| 花と種 | [花色](src/core/color.js)・[花弁の開き方](src/simulation/petals.js)・[散布](src/simulation/dispersal.js)・[花あかり](src/simulation/flower-glow.js) | [綿毛](src/rendering/emergence.js)・[旅した種](src/ui/seed-journey.js)・[花粉の届け先](src/ui/pollen.js) |
| 花の記憶 | [再会](src/character/flower-memory.js)・[屋根に残る花色](src/records/roof-flowers.js)・[訪問記録](src/records/flower-map.js) | [同じ花を眺めた日](src/ui/flower-album.js)・[花の地図](src/ui/flower-map.js)・[地図の印](src/rendering/flower-map.js) |
| 水辺と草原 | [水の動き](src/simulation/hydrology.js)・[蛍](src/simulation/fireflies.js) | [池](src/rendering/pond.js)・[雨の波紋](src/rendering/rain-ripples.js)・[浮き葉](src/rendering/lily-pads.js)・[明滅](src/rendering/fireflies.js)・[風](src/rendering/meadow-wind.js)・[シロツメクサ](src/rendering/path-clover.js) |
| 果樹 | [枝と葉の構造](src/simulation/tree-structure.js) | [果樹](src/rendering/fruit-tree.js)・[葉の房](src/rendering/foliage.js)・[果樹の親子](src/ui/tree-family.js) |
| 夢と宝物 | [夢の進行](src/character/dreams.js)・[宝物の持ち帰り](src/character/treasures.js) | [夢](src/rendering/dreams.js)・[ふたりの雲](src/rendering/dream-pair.js)・[宝物](src/rendering/treasures.js)・[思い出の背景](src/rendering/memory-landscape.js) |

## 季節と観察の処理

[季節](src/simulation/seasons.js)、[仲間](src/simulation/friends.js)、[建築](src/simulation/settlements.js)、[来訪者と外出](src/simulation/outings.js)は世界の更新と保存検証を担当する。[探索時の選択](src/character/outings.js)から建築や葉の追跡を始める。平面表示は同名のファイルを `src/rendering/` に分け、[自動観察](src/ui/highlights.js)と[休息中の景色](src/ui/rest-scenery.js)の選択履歴はカメラにだけ持たせる。

[観察中の出会い](src/ui/visit.js)と[夜の蛍](src/ui/night-watch.js)は、カメラが選んだ対象を追う。[夢の進行](src/character/dreams.js)は睡眠時間に応じた場面を描画と字幕に渡す。[親子の出来事](src/ui/family-story.js)を自動観察と[家族の物語](src/ui/story-album.js)で共有し、[前年との比較](src/ui/year-photos.js)は保存した季節写真と現在の全景から同じ場所を切り出す。

[広場・敷石・花壇の描画](src/rendering/village.js)は現在の建物と踏み跡を読み、[夢のしぐさ](src/rendering/dream-poses.js)は一人と二人の雲で共有する。[建物と親子の小窓](src/ui/story-picture.js)は完成記録や習得時のしぐさと観察対象を照合し、字幕を配置した後の空きに表示する。

## 散歩と日々の変化

[散歩](src/character/walks.js)は前回の終点と景色から次の場所を比べる。[小さな地図](src/rendering/stroll-map.js)と字幕は決まった行き先と実際の経路を読む。[月と水面](src/rendering/moonlight.js)は時刻欄・池・自動観察で満ち欠けを共有する。[花の輪郭](src/rendering/wildflowers.js)は庭の小花と地図・花粉の見本に使う。

[ふたりの記録](src/records/friendships.js)は仲良しの判定と過ごした時間を集め、[仲間一覧](src/ui/friendships.js)と[自動観察の小窓](src/ui/garland.js)から[花飾りの絵](src/rendering/friendship.js)を描く。宝物に結ぶ花色の玉は[観賞時に記録・検証](src/character/treasures.js)し、[思い出帳](src/ui/treasure-album.js)で花のあった場所をたどる。

## 行動と環境の連携

[世界の更新](src/simulation/world.js)では、環境更新の前に土地と地面の光を、更新後に地区の生き物を計算する。歩いた時点で広場への到着や夜道の草を記録し、住人と群れの入れ替わりを終えてから建物の用途や手順の継承を確定する。

| 対象 | 状態の更新と表示 |
|---|---|
| [新しい手順](docs/life/invention.md) | [記憶との比較・手順の組み合わせと学習](src/character/invention-learning.js)を[試行と伝承](src/character/invention.js)に使う。[行動選択](src/character/behavior.js)から各工程を進め、[字幕](src/ui/narrative.js)と[自動観察](src/ui/highlights.js)は同じ試行を参照する。[仲間たち](src/ui/companions.js)に個性と最近の手順を表示する。 |
| [再会と建物](docs/life/gatherings.md) | [仲間の行動](src/simulation/friends.js)から[待ち合わせ、広場、建物の用途と混雑](src/simulation/gatherings.js)を参照する。[実の貯蔵](src/character/food-cache.js)に運搬先と鮮度への効果を反映し、[建物の描画](src/rendering/settlements.js)に用途の履歴を使う。 |
| 先代の花色と夜道 | [土と草に残る光](src/simulation/living-light.js)は[光に還るとき](src/simulation/population.js)や夜の歩行で変わり、[種の花色](src/progression/lineage.js)に影響する。[地面の光と広場の描画](src/rendering/living-light.js)は小枝の目印や仲間を呼ぶ光も描く。 |
| [道と森](docs/nature/landscape.md) | [浸食、養分、保水草とキノコ](src/simulation/landscape.js)の状態を[経路探索](src/simulation/spatial.js)、[果樹](src/simulation/environment.js)、[小花](src/simulation/ecology.js)、[茂み](src/simulation/bushes.js)、[種の飛行と発芽](src/simulation/dispersal.js)に反映する。[リスの運搬と回収](src/simulation/squirrels.js)は[来訪中の移動](src/simulation/outings.js)と環境更新に合わせ、[手元の実](src/rendering/outings.js)と[隠した土や小川、下草](src/rendering/landscape.js)を描き分ける。 |
| [花と生き物](docs/nature/coevolution.md) | [地区ごとの蝶の好み、小虫と水辺の食物連鎖](src/simulation/coevolution.js)を[蝶の訪花と受粉](src/simulation/pollinators.js)やカエルの来訪に使う。群れの花色の好みは観察、注光、[手で運ぶ種の選択](src/character/social-plans.js)に反映する。[蝶の羽](src/rendering/emergence.js)と[小虫やシラサギ](src/rendering/coevolution.js)は[庭の描画](src/rendering/renderer.js)で奥行き順に重ねる。 |

[土地の調査](src/ui/inspection.js)は地点ごとの記録を読み、広場の由来や建物の使い道、草木や生き物の変化を表示する。[保存の検証](src/persistence/storage.js)は各処理の検証関数を呼び、途中の作業と参照先を照合する。

## 庭を見比べる手がかり

- [草原の穂](src/simulation/plumes.js)は環境更新と移動時に変わり、保存検証も担当する。[穂の描画](src/rendering/plumes.js)は地面と風、[果樹の花](src/rendering/orchard-bloom.js)は枝葉と実の状態を使う。[土地の調査](src/ui/inspection.js)に穂の色と生育、実の数と進み具合を表示する。
- [池の小魚](src/rendering/fish.js)は[水面の反射](src/rendering/pond.js)の下に置く。[夜道の光](src/rendering/living-light.js)は描画範囲を絞る前に庭全体でつながりを求める。
- [鼻歌](src/rendering/humming.js)は[住人の配置](src/rendering/scene-layout.js)で相手を決め、表情、音符と字幕に共有する。[住人の灯り](src/rendering/home-lights.js)は[集落の描画](src/rendering/settlements.js)と寝床の説明に同じ並びを渡す。

## テスト

[実行手順](README.md#テスト)と[変更対象ごとの確認項目](AGENTS.md#確認の選び方)を参照する。コマンドは [package.json](package.json) で定義する。

| パス | 担当 |
|---|---|
| [tests/unit/](tests/unit/) | 行動選択・生態・描画計算・保存など、個別の処理を検証 |
| [tests/integration/](tests/integration/) | 作業途中の保存・再開、破損からの復旧、交流や自然の開花と記録の連携を検証 |
| [tests/longrun/](tests/longrun/) | 複数の気候・シードで生活の継続、[群れの規模と世代交代](tests/longrun/flocks.test.js)、植物の世代交代、余暇の変化、[発明と生態の一年](tests/longrun/living-garden.test.js)、[蝶の行き先と受粉](tests/longrun/pond-and-pollen.test.js)を検証 |
| [tests/visual/](tests/visual/) | PC版Chromeで[立体の庭](tests/visual/three-check.mjs)と[平面表示](tests/visual/browser-check.mjs)の操作・描画・保存を検証 |
| [tests/support/](tests/support/) | 試験用の庭や[主保存と予備のJSONを比較する保存先](tests/support/memory-storage.js)など、試験間で共有する処理 |

立体表示の単体試験は[カメラとクリック](tests/unit/three-camera.test.js)、[地形・草木・寝床](tests/unit/three-landscape.test.js)、[姿勢・持ち物](tests/unit/three-residents.test.js)に分ける。[セッションの試験](tests/unit/session.test.js)ではIndexedDBの取引を模擬し、書き込み・削除の失敗や予備からの復旧を確認する。

試験用の依存パッケージと生成物はGit管理外の `test-results/` にまとめる。Playwrightは `browser/`、立体表示の画像は `three-visual/`、平面表示の結果と画像は `visual/` に置く。
