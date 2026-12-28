# ディレクトリと責務

PCブラウザ専用のアプリをビルド不要のJavaScriptモジュールで構成する。入口は [index.html](index.html)。[main.js](src/main.js) が初期設定、世界の生成または復元、固定刻みの更新、描画、自動保存を接続する。

## 文書の読み方

- [README](README.md) は起動、保存管理、試験の入口。[観察ガイド](docs/guide.md)は実際に庭を見ながら各機能を探すときに使う。
- [現行仕様](SPECIFICATION.md)は開始条件、更新順序、保存と検証の基準をまとめる。詳細は[暮らしと群れ](docs/life/)、[自然と資源](docs/nature/)、[観察と記録](docs/observation/)に分ける。
- [素材仕様](ASSET_SPECIFICATION.md)はモデルの形状や配置、記録の挿絵をまとめる。[開発手順](AGENTS.md)は変更時の確認とGitの運用を定める。

## ゲーム本体と開発サーバー

| パス | 担当 | 最初に読むファイル |
|---|---|---|
| [src/core/](src/core/) | 版・寸法・設定値、固定刻みと乱数 | [設定](src/core/config.js)・[時計](src/core/clock.js)・[乱数](src/core/random.js) |
| [src/simulation/](src/simulation/) | 庭の生成と更新、住人・自然・資源の状態 | [世界](src/simulation/world.js)・[個体と共有世界](src/simulation/actors.js) |
| [src/character/](src/character/) | 記憶や体調に基づく行動の選択、作業の進行と中断 | [行動](src/character/behavior.js)・[個性と夢](src/character/personality.js) |
| [src/progression/](src/progression/) | 操作の受付と実行、進行中の状態の検証、花の系統 | [操作](src/progression/operations.js)・[進行](src/progression/garden.js)・[系統](src/progression/lineage.js) |
| [src/records/](src/records/) | 世界の出来事を記録し、家系や季節の記録を読み出す | [日記](src/records/journal.js)・[続柄](src/records/kin.js) |
| [src/rendering/three/](src/rendering/three/) | 庭の描画、投影とクリック判定、全景の撮影 | [庭の描画](src/rendering/three/garden.js)・[カメラ](src/rendering/three/camera.js) |
| [src/rendering/](src/rendering/) | 住人の配置・補間、地図や記録の挿絵 | [配置](src/rendering/scene-layout.js)・[木の脇の足場](src/rendering/tree-stance.js)・[補間](src/rendering/motion.js)・[肖像](src/rendering/pikarin.js) |
| [src/audio/](src/audio/) | 観察先に応じた環境音と行動音の選択、Web Audio での再生 | [音量の計算](src/audio/ambience.js)・[行動音の判定](src/audio/actions.js)・[再生と休止](src/audio/player.js)・[音量の操作](src/ui/ambience.js) |
| [src/vendor/](src/vendor/) | 同梱の描画ライブラリ | [Three.js](src/vendor/three.module.js)・[MITライセンス](src/vendor/THREE-LICENSE.txt) |
| [src/ui/](src/ui/) | 初期設定、画面操作、観察、字幕、写真と保存管理 | [画面](src/ui/game.js)・[字幕](src/ui/narrative.js)・[スタイル](src/ui/styles.css) |
| [src/persistence/](src/persistence/) | 保存内容の検証、主保存・予備・写真の読み書き | [セッション](src/persistence/session.js)・[検証](src/persistence/storage.js) |
| [assets/references/](assets/references/) | タイトルと追従ボタンに使う[立体原画](assets/references/pikarin_volume.jpg) | [外見の基準](ASSET_SPECIFICATION.md#外見の基準) |
| [assets/audio/](assets/audio/) | 観察と自動観察で使う音 | [自然音の出典と加工](ASSET_SPECIFICATION.md#観察中の環境音)・[行動音の区間](ASSET_SPECIFICATION.md#ぴかりんの行動音) |
| [scripts/](scripts/) | 入口・ソース・素材を配信する開発用HTTPサーバー | [起動処理](scripts/serve.mjs) |

## 立体の庭

[main.js](src/main.js) はWebGL 2で[庭](src/rendering/three/garden.js)を描く。初期化に失敗した場合は開始を止める。描画中にコンテキストを失った場合は進行を止め、書き込み可能な庭を保存する。いずれの場合も再読み込みと保存管理を案内する。

同梱する [three.module.js](src/vendor/three.module.js) は npm の `three@0.169.0` に含まれる `build/three.module.min.js` を改名したもの。更新時は[ライセンス](src/vendor/THREE-LICENSE.txt)も合わせて確認する。

| 担当 | 実装 |
|---|---|
| 画面と写真 | [カメラ](src/rendering/three/camera.js)が追従・自由視点・全景の座標変換を行う。[レンズ](src/rendering/three/lens.js)で奥行きに応じてぼかしと陰影を加える。[季節写真](src/ui/backup.js)には専用の描画領域で撮った全景を渡す。 |
| 住人 | [モデル](src/rendering/three/pikarin-model.js)で体・手足・表情を組み立て、[姿勢](src/rendering/three/residents.js)と[持ち物](src/rendering/three/pikarin-props.js)を行動に合わせる。 |
| 庭の生き物 | [小動物の配置と補間](src/rendering/three/wildlife.js)に合わせ、[リス・カエル・カタツムリ](src/rendering/three/visitors.js)、[小鳥・シラサギ・小魚](src/rendering/three/birds-and-fish.js)、[蝶・小虫・蛍](src/rendering/three/insects.js)の姿を組み立てる。 |
| 地面・水・草原 | [地形と水面](src/rendering/three/ground.js)は起伏、水位と反射を計算する。[草房と細葉](src/rendering/three/meadow-grass.js)は風に合わせてしなり、[地表の細部](src/rendering/three/meadow-details.js)は穂、足跡、浮き葉などを配置する。 |
| 質感と木漏れ日 | [植物の表面](src/rendering/three/plant-surfaces.js)は樹皮、果皮、花弁や葉の模様を作る。[木漏れ日](src/rendering/three/canopy.js)はレンズで復元した位置に日光と月光を投影する。 |
| 草木・建物 | [枝葉と木材の形状](src/rendering/three/botany.js)を[果樹・花・資源](src/rendering/three/grove.js)と[寝床・集落](src/rendering/three/homes.js)で共有する。[小動物](src/rendering/three/wildlife.js)の足場には同じ枝先や花の芯を使う。 |
| 天候・光・画面上の絵 | [空と照明](src/rendering/three/sky.js)で日照や雨雪、[遠景](src/rendering/three/horizon.js)で庭の外の森、[光の描画](src/rendering/three/light.js)で蛍や夜道の光を扱う。レンズで奥行きに応じた[虹](src/rendering/three/rainbow.js)を描き、[前景](src/rendering/three/overlay.js)に夢と選択枠を重ねる。 |

## 保存と再開

1. [セッション](src/persistence/session.js)が[IndexedDBと更新権](src/persistence/database.js)を管理し、保存・再開・リセットの処理を順番に実行する。
2. [主保存と予備の選択](src/persistence/snapshots.js)では、世代番号と保存時刻を確かめてから[世界の検証](src/persistence/storage.js)を呼ぶ。版、地図の寸法、[種の一意性](src/persistence/flower-seeds.js)、各住人の参照などを照合する。
3. [管理画面](src/ui/backup.js)からの書き出しと復元では、[バックアップ処理](src/persistence/backup.js)が庭と写真を一つのファイルにまとめ、読み込み時に両方を検証する。

## 機能別の実装

| 機能 | 世界・行動・記録 | 描画・画面 |
|---|---|---|
| 家族と群れ | [誕生と定住](src/simulation/population.js)・[外見の遺伝](src/simulation/appearance.js)・[独立と合流](src/simulation/groups.js) | [仲間と家系図](src/ui/companions.js)・[群れの印](src/rendering/group-map.js)・[背くらべ](src/ui/family-height.js) |
| 食事と寝床 | [採食](src/simulation/foraging.js)・[睡眠](src/character/sleep.js)・[移転](src/simulation/homes.js)・[材料の組み込み](src/character/nest-work.js) | [寝床と土地の調査](src/ui/inspection.js)・[おかえりの灯り](src/rendering/home-lights.js) |
| 焚火 | [燃焼時間](src/simulation/campfire.js)・[小枝集め、点火と合流](src/character/campfire.js) | [炎と火の粉](src/rendering/three/campfire.js) |
| 親子の行動 | [出産と見守り](src/character/birth.js)・[親のそばへ](src/character/parent-approach.js)・[ひなたぼっこ](src/character/family-sunbath.js)・[手を振る](src/character/greeting.js) | [誕生の光](src/rendering/three/light.js)・[しぐさ](src/rendering/three/residents.js) |
| 癖の継承 | [親の模倣](src/character/family-habits.js)・[覚えた日の記録](src/character/habit-moments.js)・[継承の照合](src/records/habit-relay.js) | [しぐさの再生](src/rendering/habit-portraits.js)・[親を見た日](src/ui/family-habits.js)・[伝わった日](src/ui/habit-relay.js) |
| 植生 | [池からの距離と土の水持ち、初めの木立](src/simulation/vegetation.js)・[地面と小花](src/simulation/ecology.js)・[茂み](src/simulation/bushes.js) | [全景の色分けと凡例](src/rendering/vegetation-map.js)・[土地の調査](src/ui/inspection.js) |
| 花と種 | [花色](src/core/color.js)・[花弁](src/simulation/petals.js)・[散布](src/simulation/dispersal.js)・[花あかり](src/simulation/flower-glow.js) | [株元と花の形](src/rendering/wildflowers.js)・[旅した種](src/ui/seed-journey.js)・[花粉の届け先](src/ui/pollen.js) |
| 花の記憶 | [再会](src/character/flower-memory.js)・[屋根に残る花色](src/records/roof-flowers.js)・[訪問記録](src/records/flower-map.js) | [同じ花を眺めた日](src/ui/flower-album.js)・[花の地図](src/ui/flower-map.js)・[地図の印](src/rendering/flower-map.js) |
| 果樹 | [枝と葉の構造](src/simulation/tree-structure.js) | [樹形と季節色](src/rendering/tree-appearance.js)・[幹と枝先と実](src/rendering/three/orchard.js)・[小枝と葉の形](src/rendering/three/leaf-sprays.js)・[果樹の親子](src/ui/tree-family.js) |
| 夢と宝物 | [夢の進行](src/character/dreams.js)・[宝物の持ち帰り](src/character/treasures.js) | [夢の場面](src/rendering/dreams.js)・[雲と星空](src/rendering/dream-cloud.js)・[題材と舞い降りるもの](src/rendering/dream-subjects.js)・[吹き出しの配置](src/rendering/dream-pair.js)・[宝物の記録](src/ui/treasure-album.js) |

## 観察と記録

[行動音](src/audio/actions.js)は[描画したコマ](src/ui/game.js)ごとに見守る子の歩幅の残りを比べ、着地した足元や手元の動きから音を選ぶ。食事は[かじる時刻](src/character/meal-pose.js)を表情と共有する。観察先の変更や消音時には前の動作を引き継がない。[再生側](src/audio/player.js)は効果音をまとめて復号し、動作に合う区間だけを一度鳴らす。

[環境音](src/audio/ambience.js)は見守る子の表示位置と自動観察の注目地点を参照する。[炎の勢い](src/rendering/campfire.js)は焚火の描画と共有する。観察先や天候に合わせて必要な音を読み込み、[再生側](src/audio/player.js)で音量をなめらかに変える。[設定](src/ui/ambience.js)は同一オリジンの localStorage の `pikarin-garden.ambience-volume` に音量と消音状態を保持する。世界・乱数・バックアップには含めない。

[自動観察](src/ui/highlights.js)と[休息中の景色](src/ui/rest-scenery.js)の選択履歴はカメラにだけ持たせる。[観察中の出会い](src/ui/visit.js)と[夜の蛍](src/ui/night-watch.js)から注目する相手を選び、[カメラ](src/rendering/three/camera.js)が画角と立ち位置から構図を決める。[親子の出来事](src/ui/family-story.js)は自動観察と[家族の物語](src/ui/story-album.js)で共有する。[前年との比較](src/ui/year-photos.js)は保存した季節写真と現在の全景から同じ場所を切り出す。

[小窓](src/ui/story-picture.js)は、[散歩の経路](src/rendering/stroll-map.js)、[建築や増築](src/rendering/settlements.js)、[ふたりの花飾り](src/ui/garland.js)や親子のしぐさを字幕の空きに表示する。[挿絵の共通処理](src/rendering/illustration.js)と[体色](src/rendering/coat.js)は仲間一覧や思い出帳でも使う。

## 行動と環境の連携

[世界の更新](src/simulation/world.js)では、環境更新の前に土地と地面の光を、更新後に地区の生き物を計算する。歩いた時点で広場への到着や夜道の草を記録し、住人と群れの入れ替わりを終えてから建物の用途や手順の継承を確定する。

| 対象 | 状態の更新と表示 |
|---|---|
| [新しい手順](docs/life/invention.md) | [記憶との比較・手順の組み合わせと学習](src/character/invention-learning.js)を[試行と伝承](src/character/invention.js)に使う。[行動選択](src/character/behavior.js)から各工程を進め、[字幕](src/ui/narrative.js)と[自動観察](src/ui/highlights.js)は同じ試行を参照する。[仲間たち](src/ui/companions.js)に個性と最近の手順を表示する。 |
| [再会と建物](docs/life/gatherings.md) | [仲間の行動](src/simulation/friends.js)から[待ち合わせ、広場、建物の用途と混雑](src/simulation/gatherings.js)を参照する。[実の貯蔵](src/character/food-cache.js)に運搬先と鮮度への効果を反映し、[建物の描画](src/rendering/three/homes.js)に現在の用途を使う。 |
| 先代の花色と夜道 | [土と草に残る光](src/simulation/living-light.js)は[光に還るとき](src/simulation/population.js)や夜の歩行で変わり、[種の花色](src/progression/lineage.js)に影響する。[夜道の光](src/rendering/living-light.js)は草のつながりをたどる。 |
| [道と森](docs/nature/landscape.md) | [浸食、養分、保水草とキノコ](src/simulation/landscape.js)の状態を[経路探索](src/simulation/spatial.js)、[果樹](src/simulation/environment.js)、[小花](src/simulation/ecology.js)、[茂み](src/simulation/bushes.js)、[種の飛行と発芽](src/simulation/dispersal.js)に反映する。[リスの運搬と回収](src/simulation/squirrels.js)は[来訪中の移動](src/simulation/outings.js)と環境更新に合わせ、[来訪者の姿](src/rendering/three/wildlife.js)に反映する。 |
| [花と生き物](docs/nature/coevolution.md) | [地区ごとの蝶の好み、小虫と水辺の食物連鎖](src/simulation/coevolution.js)を[蝶の訪花と受粉](src/simulation/pollinators.js)やカエルの来訪に使う。群れの花色の好みは観察、注光、[手で運ぶ種の選択](src/character/social-plans.js)に反映する。[蝶や水辺の動物](src/rendering/three/wildlife.js)は庭の状態から位置を求める。 |

[土地の調査](src/ui/inspection.js)は地点ごとの記録を読み、広場の由来や建物の使い道、草木や生き物の変化を表示する。[保存の検証](src/persistence/storage.js)は各処理の検証関数を呼び、途中の作業と参照先を照合する。

## テスト

[実行手順](README.md#テスト)と[変更対象ごとの確認項目](AGENTS.md#確認の選び方)を参照する。コマンドは [package.json](package.json) で定義する。

| パス | 担当 |
|---|---|
| [tests/unit/](tests/unit/) | 行動選択・生態・描画計算・保存など、個別の処理を検証 |
| [tests/integration/](tests/integration/) | 作業途中の保存・再開、破損からの復旧、交流や自然の開花と記録の連携を検証 |
| [tests/longrun/](tests/longrun/) | 複数の気候・シードで生活の継続、[群れの規模と世代交代](tests/longrun/flocks.test.js)、植物の世代交代、余暇の変化、[発明と生態の一年](tests/longrun/living-garden.test.js)、[蝶の行き先と受粉](tests/longrun/pond-and-pollen.test.js)を検証 |
| [tests/visual/](tests/visual/) | PC版Chromeで[庭の操作・描画・撮影](tests/visual/three-check.mjs)、[保存管理](tests/visual/reset.mjs)と[セッション](tests/visual/session.mjs)を検証 |
| [tests/support/](tests/support/) | 試験用の庭や[主保存と予備のJSONを比較する保存先](tests/support/memory-storage.js)、[投影とクリック位置の確認](tests/support/projection.js)など、試験間で共有する処理 |

立体表示の単体試験は[カメラとクリック](tests/unit/three-camera.test.js)、[地面・積雪・水際](tests/unit/three-ground.test.js)、[来訪者の周りの草や穂](tests/unit/three-plumes.test.js)、[遠景・草木・寝床](tests/unit/three-landscape.test.js)、[住人の姿勢](tests/unit/three-residents.test.js)、[手元と持ち物](tests/unit/three-props.test.js)、[生き物と綿毛の動き](tests/unit/three-wildlife.test.js)に分ける。[セッションの試験](tests/unit/session.test.js)ではIndexedDBの取引を模擬し、書き込み・削除の失敗や予備からの復旧を確認する。

試験用の依存パッケージと生成物はGit管理外の `test-results/` にまとめる。Playwrightは `browser/`、ブラウザ試験の画像は `three-visual/` に置く。
