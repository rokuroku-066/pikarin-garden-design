# ディレクトリと責務

アプリはビルド不要のJavaScriptモジュールで構成する。入口は [index.html](index.html)。[main.js](src/main.js) が初期設定、世界の生成または復元、固定刻みの更新、描画、自動保存を接続する。

## ゲーム本体と開発サーバー

| パス | 担当 |
|---|---|
| [src/core/](src/core/) | [共通設定とバージョン](src/core/config.js)、時計、シード付き乱数、[花色と混色](src/core/color.js) |
| [src/simulation/](src/simulation/) | [世界の生成と更新順序](src/simulation/world.js)、[個体と共有世界の参照](src/simulation/actors.js)、[寿命・繁殖・遺伝・定住](src/simulation/population.js)、[頬の色と体格の継承と突然変異](src/simulation/appearance.js)、[寝床ごとの実り・同居の余地と子育ての期間](src/simulation/habitat.js)、[群れの記憶・独立・合流](src/simulation/groups.js)、[独立や引っ越しで変わる採食の競合](src/simulation/foraging.js)、地形・水・植物・[草の切れ目を飛ぶ種・ぴかりんが運ぶ種と根の競合](src/simulation/dispersal.js)・[花弁の開き方](src/simulation/petals.js)、[蝶の行き先と受粉](src/simulation/pollinators.js)・来訪生物・[寝床の状態と移転](src/simulation/homes.js)、[地面に残る花あかり](src/simulation/flower-glow.js) |
| [src/character/](src/character/) | 身体・記憶に基づく行動選択、移動、採食、採集、寝床での作業、交流と模倣、[なでた時の反応](src/character/petting.js)、[親のそばに向かう幼体](src/character/parent-approach.js)、[親子のひなたぼっこ](src/character/family-sunbath.js)、[手を振る相手とタイミング](src/character/greeting.js)、余暇の集計、[癖・感情・夢の記憶](src/character/personality.js)、[体内光と覚えた日の記録](src/character/habit-moments.js)、[親を見て覚える癖](src/character/family-habits.js)、[花の記憶と再会](src/character/flower-memory.js)、[宝物の発見・持ち帰り・観賞](src/character/treasures.js) |
| [src/progression/](src/progression/) | [交流と記録編集の受付・実行](src/progression/operations.js)、[花の系統と形質の遺伝](src/progression/lineage.js)、操作と記録の検証 |
| [src/records/](src/records/) | 開花・受粉の事実を系譜や季節の記録に反映。[群れの屋根に残る花色](src/records/roof-flowers.js)、[続柄と同じ花を眺めた仲間](src/records/kin.js)、[花の地図の株と訪問記録の照合](src/records/flower-map.js)、[しぐさを受け継いだ親子の抽出](src/records/habit-relay.js) |
| [src/rendering/](src/rendering/) | 地面と生物のCanvas描画、[群れと寝床の印](src/rendering/group-map.js)、[池に映る姿と浅瀬](src/rendering/pond.js)・[雨粒の波紋](src/rendering/rain-ripples.js)・[浮き葉](src/rendering/lily-pads.js)・[蛍の明滅](src/rendering/fireflies.js)、[綿毛の動き](src/rendering/emergence.js)、[果樹の枝と葉色](src/rendering/fruit-tree.js)と[葉の房](src/rendering/foliage.js)、[草原を渡る風](src/rendering/meadow-wind.js)と[道のシロツメクサ](src/rendering/path-clover.js)、[ドット絵の描画](src/rendering/pixels.js)、[ぴかりんのスプライト合成](src/rendering/pikarin.js)、[体の黄色の濃淡と頬の色](src/rendering/coat.js)・[表情](src/rendering/expressions.js)・[頬に寄せる手](src/rendering/petting.js)・[寝姿](src/rendering/sleep-pose.js)・[親子の背丈](src/rendering/family-height.js)・[親子のハート](src/rendering/family-hearts.js)・[しぐさの再生](src/rendering/habit-portraits.js)・[当時の空模様](src/rendering/habit-landscape.js)・[旅と訪問の挿絵の背景](src/rendering/memory-landscape.js)・[宝物](src/rendering/treasures.js)・[夢](src/rendering/dreams.js)の描画、[一緒に眠る子](src/character/dreams.js)の[夢の配置と動き](src/rendering/dream-pair.js)、移動補間、カメラと座標変換 |
| [src/ui/](src/ui/) | 初期設定・観察・[土地と植物や寝床の調査](src/ui/inspection.js)、[仲間たちと家系図](src/ui/companions.js)、[親子の背くらべ](src/ui/family-height.js)、[果樹の親子](src/ui/tree-family.js)、[親を見た日と覚えた日の記録](src/ui/family-habits.js)、[宝物を拾った日と眺めた日](src/ui/treasure-album.js)、[同じ花を眺めた日](src/ui/flower-album.js)、[しぐさが伝わった日](src/ui/habit-relay.js)、[花粉の届け先](src/ui/pollen.js)、発見と字幕、思い出帳と[旅した種の記録](src/ui/seed-journey.js)、[花の地図と花色の帯](src/ui/flower-map.js)の操作と[印の描画](src/rendering/flower-map.js)の呼び出し、写真の撮影、保存管理画面、スタイル |
| [src/persistence/](src/persistence/) | 世界・全住人と寝床の検証、[種の一意性と開花の記録の検証](src/persistence/flower-seeds.js)、IndexedDBの主保存・予備と写真、更新権、v4の書き出し・復元・削除 |
| [assets/](assets/) | ぴかりんの原稿と原参考画像。[素材仕様](ASSET_SPECIFICATION.md)に用途と寸法を記載 |
| [scripts/serve.mjs](scripts/serve.mjs) | 開発用HTTPサーバー。入口・ソース・素材を配信 |

## 季節と観察の処理

[季節](src/simulation/seasons.js)、[仲間](src/simulation/friends.js)、[建築](src/simulation/settlements.js)、[来訪者と外出](src/simulation/outings.js)は世界の更新と保存検証を担当する。[探索時の選択](src/character/outings.js)から建築や葉の追跡を始める。描画は同名のファイルを src/rendering/ に分け、[自動観察](src/ui/highlights.js)の選択履歴はカメラにだけ持たせる。

[観察中の出会い](src/ui/visit.js)と[夜の蛍](src/ui/night-watch.js)は、カメラが選んだ対象を追う。[夢の進行](src/character/dreams.js)は睡眠時間に応じた場面を描画と字幕に渡す。[親子の出来事](src/ui/family-story.js)を自動観察と[家族の物語](src/ui/story-album.js)で共有し、[前年との比較](src/ui/year-photos.js)は保存した季節写真と現在の全景から同じ場所を切り出す。

[広場・敷石・花壇の描画](src/rendering/village.js)は現在の建物と踏み跡を読み、[夢のしぐさ](src/rendering/dream-poses.js)は一人と二人の雲で共有する。[建物と親子の小窓](src/ui/story-picture.js)は完成記録や習得時のしぐさと観察対象を照合し、字幕を配置した後の空きに表示する。

## 散歩と日々の変化

[散歩](src/character/walks.js)は前回の終点と景色から次の場所を比べる。[小さな地図](src/rendering/stroll-map.js)と字幕は決まった行き先と実際の経路を読む。[月と水面](src/rendering/moonlight.js)は時刻欄・池・自動観察で満ち欠けを共有する。[花の輪郭](src/rendering/wildflowers.js)は庭の小花と地図・花粉の見本に使う。

[ふたりの記録](src/records/friendships.js)は仲良しの判定と過ごした時間を集め、[仲間一覧](src/ui/friendships.js)と[自動観察の小窓](src/ui/garland.js)から[花飾りの絵](src/rendering/friendship.js)を描く。宝物に結ぶ花色の玉は[観賞時に記録・検証](src/character/treasures.js)し、[思い出帳](src/ui/treasure-album.js)で花のあった場所をたどる。

## 暮らしから生まれる変化

計算版64の[世界の更新](src/simulation/world.js)では、環境更新の前に土地と地面の光を、更新後に地区の生き物を計算する。歩いた時点で広場への到着や夜道の草を記録し、住人と群れの入れ替わりを終えてから建物の用途や手順の継承を確定する。

| 対象 | 状態の更新と表示 |
|---|---|
| [新しい手順](docs/invention.md) | [記憶との比較・手順の組み合わせと学習](src/character/invention-learning.js)を[試行と伝承](src/character/invention.js)に使う。[行動選択](src/character/behavior.js)から各工程を進め、[字幕](src/ui/narrative.js)と[自動観察](src/ui/highlights.js)は同じ試行を参照する。[仲間たち](src/ui/companions.js)に個性と最近の手順を表示する。 |
| [再会と建物](docs/gatherings.md) | [仲間の行動](src/simulation/friends.js)から[待ち合わせ、広場、建物の用途と混雑](src/simulation/gatherings.js)を参照する。[実の貯蔵](src/character/food-cache.js)に運搬先と鮮度への効果を反映し、[建物の描画](src/rendering/settlements.js)に用途の履歴を使う。 |
| 先代の花色と夜道 | [土と草に残る光](src/simulation/living-light.js)は[光に還るとき](src/simulation/population.js)や夜の歩行で変わり、[種の花色](src/progression/lineage.js)に影響する。[地面の光と広場の描画](src/rendering/living-light.js)は小枝の目印や仲間を呼ぶ光も描く。 |
| [道と森](docs/landscape.md) | [浸食、養分、保水草とキノコ](src/simulation/landscape.js)の状態を[経路探索](src/simulation/spatial.js)、[果樹](src/simulation/environment.js)、[小花](src/simulation/ecology.js)、[茂み](src/simulation/bushes.js)、[種の飛行と発芽](src/simulation/dispersal.js)に反映する。[リスの運搬と回収](src/simulation/squirrels.js)は[来訪中の移動](src/simulation/outings.js)と環境更新に合わせ、[手元の実](src/rendering/outings.js)と[隠した土や小川、下草](src/rendering/landscape.js)を描き分ける。 |
| [花と生き物](docs/coevolution.md) | [地区ごとの蝶の好み、小虫と水辺の食物連鎖](src/simulation/coevolution.js)を[蝶の訪花と受粉](src/simulation/pollinators.js)やカエルの来訪に使う。群れの花色の好みは観察、注光、[手で運ぶ種の選択](src/character/social-plans.js)に反映する。[蝶の羽](src/rendering/emergence.js)と[小虫やシラサギ](src/rendering/coevolution.js)は[庭の描画](src/rendering/renderer.js)で奥行き順に重ねる。 |

[土地の調査](src/ui/inspection.js)は地点ごとの記録を読み、広場の由来や建物の使い道、草木や生き物の変化を表示する。[保存の検証](src/persistence/storage.js)は各処理の検証関数を呼び、途中の作業と参照先を照合する。計算版60〜63の書き込み可能な庭では、[庭の設定](src/ui/game.js)から[計算版64への更新](src/persistence/upgrade.js)を選べる。更新前の庭と、新しい記録を初期化した移行先の両方を検証してから反映する。

## テスト

[実行手順](README.md#テスト)と[変更対象ごとの確認項目](AGENTS.md#確認の選び方)を参照する。コマンドは [package.json](package.json) で定義する。

| パス | 担当 |
|---|---|
| [tests/unit/](tests/unit/) | 行動選択・生態・描画計算・保存など、個別の処理を検証 |
| [tests/integration/](tests/integration/) | 作業途中の保存・再開、破損からの復旧、交流や自然の開花と記録の連携を検証 |
| [tests/longrun/](tests/longrun/) | 複数の気候・シードで生活の継続、[群れの規模と世代交代](tests/longrun/flocks.test.js)、植物の世代交代、余暇の変化、[発明と生態の一年](tests/longrun/living-garden.test.js)、[蝶の行き先と受粉](tests/longrun/pond-and-pollen.test.js)を検証 |
| [tests/visual/](tests/visual/) | [ブラウザ試験の入口](tests/visual/browser-check.mjs)からChromeで操作・描画・保存を検証 |
| [tests/support/](tests/support/) | 試験用の庭や[読み書きの失敗を再現できる保存先](tests/support/memory-storage.js)など、試験間で共有する処理 |

試験用の依存パッケージと生成物はGit管理外の `test-results/` にまとめる。Playwrightは `browser/`、ブラウザ試験の結果と画像は `visual/` に置く。
