# ディレクトリ構成

更新日: 2026-11-05 / 状態: v0.28で中断した材料を足元へ返却。保存版13・旧12の移行、通常246件・長期2,520世界日・Chrome32項目と自然/制御画像を確認。Git管理中

pikarin-garden-design/ をルートとする。元の仕様と画像5点を保持し、製品の依存ライブラリを追加せずJavaScriptとNode.jsで配信・計算する。ブラウザ検証用のPlaywrightだけは、Git対象外の `test-results/browser/` に別途導入する。

## 文書・原素材

| パス（ルートからの相対パス） | 内容 |
|---|---|
| AGENTS.md | 作業指針、仕様を更新する手順、Git・コミットの運用規約 |
| README.md | 起動・検証・保存・現在の制約 |
| SPECIFICATION.md | 要件、シミュレーションと描画の設計案、保存、確認シナリオ |
| ASSET_SPECIFICATION.md | 素材一覧、部品の用途、外見基準、今後の整備事項 |
| DIRECTORY_STRUCTURE.md | 本書 |
| assets/pikarin/pikarin_base_views.png | 正面・右向き・背面の生成済み素材原稿。現行のぴかりん描画に使用 |
| assets/pikarin/pikarin_expression_parts.png | 正面・右向きの顔なし体、目・口の生成済み素材原稿。現行描画では未使用 |
| assets/references/pikarin_outline.png | 輪郭付きの原参考画像 |
| assets/references/pikarin_flat.jpg | 輪郭なしの平面的な原参考画像 |
| assets/references/pikarin_volume.jpg | 体積感を参照する原参考画像 |

## 実装の構成

世界の計算と行動はDOM・Canvas・localStorageに依存しない。描画は世界を読み取るだけで、世界用乱数を消費しない。main.jsが実時間と保存タイミングを管理し、テストは固定tickを直接進める。

| パス | 現在の責務・用途 |
|---|---|
| index.html | 開始季節を含む日本語の初期設定と観察画面 |
| package.json | 起動、Node標準テスト、長期試験、ブラウザ確認のコマンド。製品の依存追加なし |
| .gitignore | node_modules/、test-results/、coverage/、キャッシュ・ログ等のGit管理除外 |
| scripts/serve.mjs | 127.0.0.1での静的配信 |
| src/main.js | 素材読み込み後の起動、固定tick、可視状態、位置補間・UI・保存の接続。開始クリックでの全画面要求、表示サイズと主役の描画位置に応じたカメラ配置、動き低減設定への対応 |
| src/core/config.js | 地図サイズ、日・季節の時間、花96株・茂み8株・旧居4か所を含む件数上限、歩行の草/踏圧変化、開始季節等の設定の正規化 |
| src/core/random.js | シードのハッシュ、状態を保持する世界用乱数 |
| src/core/clock.js | 描画間隔から固定tickへの変換。中断時間は進めない |
| src/simulation/world.js | 旧32×24の世界生成・庭状態の初期化後に40×30へ拡張、固定順序の更新、観察用集計。legacySizeは旧保存の検証専用でUI/configには含めない |
| src/simulation/expansion.js | 旧セル・植物・位置・経路・乱数を保持して右8列/下6行を追加。固定hashの草地・新セルだけの岸判定、接続不能時の原状保持、二重拡張防止 |
| src/simulation/environment.js | 水分・草・道・種・木・実・木陰・天候。季節を反映した条件、競合・健全さ・累積消耗、枯死と残存果実からの落下種、茂みとの空間競合と間隔を保った発芽 |
| src/simulation/ecology.js | 花の段階・種の拡散・休眠、土地適性と根の蓄えreserve・枯死・空いた適地への再定着、枯死数flowersWitheredと事実の記録。旧領域の排水特性を保つ座標規則、踏圧に応じた雨水の加算と従来の排水、足跡の減衰、落葉・小枝の供給と分解、寝床材料の風化と居心地。旧保存にも使う追加状態の決定的な初期化 |
| src/simulation/homes.js | 寝床周辺だけで更新する濡れ経験、視界内の移転候補、実際の到着後の切替、最大4か所の旧居・同じ場所での材料再利用・風化と局所還元、居心地、新状態の初期化 |
| src/simulation/bushes.js | 茂みの決定的な初期配置と形、成長・健全さ・蓄え・5段階の生育と散種、成長と健全さから導く葉量の実減少・枯死残量を固定された株の南縁へ還元。最大8株と次ID、開花/散種/枯死の集計、木・株間の空間競合と下草の被覆量を管理 |
| src/character/shelter-pose.js | 到着済みの雨宿りから休息・近傍対象への注視・見回し・濡れた時の身震いを純粋に導出。描画と行動文で共有し、世界・乱数・記録を変更しない |
| src/simulation/spatial.js | 座標、到達可能性、草と道を考慮した経路探索。現在地から6セル（好奇心旺盛は7）の陸地の最小水量を観測し、基準max(0.2, 最小水量)を超す分だけ、その範囲内の一歩の費用へ倍率を掛ける。視界外・一様な濡れは従来費用を保ち、深い水も通行可能。計画済み経路は変更しない |
| src/simulation/time.js | 日・時刻・日照条件。seasonInfoによる開始季節・経過tickからの季節と年、季節内で連続的に変わる気温・日長・生育・雨・落葉の係数 |
| src/simulation/events.js | 上限付きの事実の日記 |
| src/character/behavior.js | 欲求、近隣観測・記憶、行動選択、移動・食事・回復。食事場所の分散、日光浴先の選択、生活を優先する寄り道と水滴払い、茂みの生育条件・立ち位置選択・再観測、材料の採集・運搬・寝床補修と足元への返却・余剰の局所還元、生活を優先する移転の実歩行と定着、実通行の足跡 |
| src/character/sunbath-pose.js | 日光浴の到着状態と現在地の日照・日陰・光量から、正味回復する表示状態を純粋に導く。世界/乱数/履歴を変更せず、姿勢・光粒・文言で共有 |
| src/character/experience.js | 実採集・実光回復の地点経験を最大12件に保つ。成功・失敗・非利用による更新と、記録された利用回数の日記 |
| src/rendering/renderer.js | 地面・水・道・植物・寝床・天候と前後関係。草量の群落、踏圧の道、季節の色と葉量、花の生育段階、固定shapeと成長・健全さ・段階から描く幹のない低い茂み、湿り色と固定模様から描く不規則な水面・足跡、量と固定閾値から描く少数の落葉/小枝、材料量で変わる寝床と低い旧居の跡、草木の風・水面内の波紋・朝夕夜。本体と近くの現役寝床に重なる前方の木・茂みだけを薄くし、周囲の葉・花・実を保持。寝床も接地位置で前後に並べ、主役と寝床の遮蔽強度を別々に計算。世界Canvasを固定タイル12/8pxで480×360/320×240へ広げ、表示基準384×288/256×192と分離。遮蔽用Canvas最大2枚は寸法も同期して再利用、水面の模様・核の固定順位・形状キャッシュは現在の地図1枚分。全セルの正規化した元Number水量が同じ間だけ水面マスクと横区間を再利用し、色と波紋は毎回描く |
| src/rendering/pikarin.js | 指定の基本三面PNGを実測範囲で切り出し、44×44pxのCanvasに本体高さ40px・アンカー(22,42)で顔差分をキャッシュ。左反転、歩行・睡眠・寄り道・材料採集と補修・水滴払い、正味回復する日光浴の受光姿勢と曇雨の光粒、実際に持つ材料の表示 |
| src/rendering/motion.js | 実際の前後位置から描画位置だけを補間。再開・中断時のリセットと動き低減。世界の状態や乱数は変更しない |
| src/rendering/bush-flowers.js | 茂みの既存段階・進行度・成長・健全さ・固定shapeから、花位置ごとのつぼみ/開花/花後/種房の形を純粋に導出。描画時刻や乱数に依存せず、状態・保存を変更しない |
| src/rendering/viewport.js | 表示基準の寸法から画面全体を埋める整数倍率を求め、実世界の寸法内で主役を追うカメラ位置を計算。DOMや世界の更新に依存しない |
| src/ui/observation.js | 観察画面への切り替え、季節・時刻と現在行動の文字、Canvasの読み上げ説明、保存失敗など異常時の通知。日記は画面に出さず世界側で記録を継続 |
| src/ui/narrative.js | 行動・目的・現在地の事実から短い観察文を作る。寄り道の対象、材料運搬・補修・水滴払い、共有する受光状態から天候に合う日光浴の文言を表示。DOMや生成AIに依存しない |
| src/ui/styles.css | 初期設定と余白なしの観察画面、背景や枠のない薄い文字、画面幅・高さへの対応 |
| src/persistence/storage.js | 保存形式v1・シミュレーション版13の40×30検証。版12は運搬中の材料・地面・経路を含む全状態を保ち、過去の返却を補正しない。版11は版以外の全状態・経路・原文を保持し、過去の雨水を追加しない。版10の全状態・乱数・計画済み経路は版だけ変えて引き継ぎ、初回保存で旧原文を予備保持。版9からは過去落葉を補完せず全状態と原文を保持。版8の全状態も保持し、茂みの観察種別bushは版9から受け入れる。旧版1〜7に濡れ経験・移転回数0と空の旧居を補い、版7の寸法は維持。旧居の陸地・座標一意性・材料範囲、移転中の経路・持ち物・行動の整合を検証。旧版1〜6を32×24として検証し、旧版1〜5には茂み配列bushes・nextBushIdと開花/散種/枯死集計を補完し、既存tick・乱数・経路・経験・木・花・地面を保持。版1〜4への従来補完も旧サイズで継続してから拡張し、旧原文を予備保持。茂みの件数・陸地・ID/座標の一意性・shapeと状態範囲、主保存・予備、読込・失敗・対応外の版を保護 |
| tests/unit/ | 固定時計、局所循環、植物更新、経験・忘却・日陰変化による通い先変更、保存の境界・移行・失敗テスト、位置補間と観察文 |
| tests/unit/garden.test.js | 花の生育条件と休眠・種の上限、季節境界、雨の蓄積と乾燥、材料と寝床の風化 |
| tests/unit/flower-renewal.test.js | 花の根の蓄え、冬と一時的悪条件からの回復、不適地の消耗・枯死・落葉還元、上限からの再定着と種類別の土地適性、追加状態の決定的補完 |
| tests/unit/bush-observation.test.js | 茂みの認知6セル・生育条件・立ち位置4セル以内・株ごとの乱数、実歩行と20tick観察、生活優先・消失と共有立ち位置での再選択 |
| tests/unit/bushes.test.js | 茂みの決定的初期化・配置不足、条件別成長/開花・小株の成熟待ち、冬/短期踏圧からの回復と長期消耗、散種・上限での同更新内再定着、形固定・無条件補充禁止、落葉・被覆・木との空間競合 |
| tests/unit/bush-litter.test.js | 葉量の減少・回復・一定条件・枯死の収支、固定shapeによる南縁の落下先と水際/地図端、既存根元材料の保持、上限・乱数不変、実分解と土への還元 |
| tests/unit/expansion.test.js | 旧状態/参照/排水特性の保持、固定hash・追加草地・岸・接続、二重拡張と異常時の原状保持、境界を渡る実際の運搬/食事/発芽、花と茂みの自然定着 |
| tests/unit/puddle-paths.test.js | 乾燥・浅い水・混在・一様な水量の経路、局所6/7セルの境界と視界外の不変、唯一の濡れた通路・目的地、実歩行の草/踏圧/足跡、決定性と凍結入力・乱数不変 |
| tests/unit/homes.test.js | 局所的な濡れ経験、視界・候補・自身の一歩の境界、実歩行と定着32tick、生活優先・視界外変化の再観測、旧居の材料収支・上限・再利用・風化と決定性 |
| tests/unit/viewport.test.js | 通常/compact×5画面サイズの倍率と見えるセル数、拡張後の四隅の全身表示と余白なし |
| tests/unit/shelter-pose.test.js | 雨宿りの時間/濡れ境界、対象の実在と消失、候補なし、歩行や他行動での無効化、保存再開・行動文一致と世界不変 |
| tests/unit/sunbath-pose.test.js | 晴曇雨・日陰・上限・丸め境界の受光判定を実際の身体更新と照合。季節の日照、到着・学習後・保存再開・表示参照を挟んだ世界不変と行動文を確認 |
| tests/unit/bush-flowers.test.js | 茂みの実段階境界の位置数、花形の単調進行・0/1輪・上限、固定shape・凍結世界不変、途中保存/表示参照の進行一致、寒さ・暗さでの停止と再開を確認 |
| tests/unit/garden-behavior.test.js | 材料の実採集・運搬・補修と生活優先、足元の空き/上限・水隔て・返却3経路と二重還元防止、対象消失時の寄り道終了、仕草途中の保存再開、実通行の足跡、寝床の回復 |
| tests/integration/ | 保存再開・固定tick再現性と検証用メモリ保存領域 |
| tests/integration/map-expansion-save.test.js | 旧版6の主/予備移行と全状態・原文保持、旧/新の寸法不正と未来版の保護、接続不能・再拡張防止、追加領域を使う途中再開一致 |
| tests/unit/trampled-rain.test.js | 雨の踏圧応答、未通行・無雨・上限・水域・旧領域の水収支と既存経路/乱数の保持 |
| tests/integration/local-material-return-save.test.js | 版12の主/予備移行で運搬中の全状態・原文・初回予備を保持、採取前から返却直後の保存再開一致、破損12/未来版保護 |
| tests/integration/trampled-rain-save.test.js | 版11の主/予備移行で全状態・原文・計画済み経路を保持、過去の雨水非補完、雨/乾燥途中の保存再開と破損/未来版保護 |
| tests/integration/puddle-paths-save.test.js | 版10の主/予備移行で全状態・原文と計画済み経路を保持、実際の旧経路の通行、新しい迂回途中の保存再開と乾燥時の経路維持、水量/経路の破損と未来版の保護 |
| tests/integration/bush-observation-save.test.js | 版8の濡れ経験・旧居・移転を含む全状態と原文保持、bush種別の版境界、歩行/観察/中断途中と移転31→32tickの再開一致、破損/未来版保護 |
| tests/integration/bush-litter-save.test.js | 版9の主/予備移行と全状態・原文保持、破損/未来版の保護、衰弱・回復・枯死の途中再開、木も既存材料もない条件で実落葉→採集→運搬→寝床補修の収支と4時点の再開一致 |
| tests/integration/nest-relocation-save.test.js | 版7の主/予備移行と旧状態・原文保持、旧版の未知履歴補完、新状態の破損・上限と未来版保護、移転道中・定着31→32tick・濡れ経験・風化・再利用からの再開一致 |
| tests/integration/legacy-world.js | 移行後の旧座標領域を切り出し、旧フィールド保持を厳密に比較する共通ヘルパー |
| tests/integration/garden-save.test.js | 版3保存の既存状態保持と決定的移行、追加状態の破損拒否、材料運搬・補修・寄り道・水滴払いの途中再開一致 |
| tests/integration/flower-renewal-save.test.js | 版4の花・雨・材料・経路を保持した現行版への移行と旧原文の予備保持、根の蓄え・枯死集計の破損/未来版保護、衰弱・枯死・再定着途中の保存再開一致 |
| tests/integration/bushes-save.test.js | 版5の主/予備移行と旧フィールド・原文保持、茂みの全段階・0/1境界・uint32形・空配列、破損した件数/ID/座標/状態/統計と未来版の保護、成長・開花・散種・衰弱途中の保存再開一致 |
| tests/integration/bush-environment.test.js | 茂みの被覆による下草の抑制、木の発芽との競合と茂み消失後の回復、木陰・地形・通行可能性の保持 |
| tests/longrun/stability.test.js | 20シード×3気候×30日の状態範囲・木/種/花の上限・生活継続確認 |
| tests/longrun/renewal.test.js | 3条件×240日の植物更新・食事継続と後半の発芽・開花・花の新株とその残存、期間全体の花の枯死を確認。茂みの存続・上限・開花・散種と子株の残存も確認。PIKARIN_LONG_DAYSで960日等へ延長可能 |
| tests/visual/nest-relocation.mjs | 通常/compactで現役寝床と旧居の高さ、材料量・風化による固定位置の消失、世界/乱数不変・整数座標・再描画一致、移転姿勢と行動文・多重遮蔽を確認。browser-checkから呼ぶ |
| tests/visual/bush-observation.mjs | 通常/compactの茂みへの実歩行・向き・20tick完了・保存再開・消失と行動文、株と主役の実画素保持・描画前後の世界不変を確認 |
| tests/visual/bush-growth.mjs | 通常/compact×四季の根元・小葉・枝・葉塊と衰弱、成長境界、保存再開・世界/乱数不変、主役との前後・局所透過とCanvas再利用を実画素で確認。browser-checkから呼ぶ |
| tests/visual/bush-litter.mjs | 木と既存材料を除いた制御条件で、実際の葉量減少から地面の落葉・採集・運搬・補修まで進め、通常/compactの6段階・材料の画素と行動文・世界不変を確認 |
| tests/visual/sunbath-expression.mjs | 通常/compact×晴曇雨×四方向の受光姿勢と本体保持、光粒・文言・実回復条件・補間歩行・植物遮蔽・整数・世界不変・Canvas再利用、実UIの動き低減と保存再開を確認 |
| tests/visual/nest-visibility.mjs | 現役寝床の前後/同値深度、材料0/1、近接と離脱の均一な遮蔽強度、主役不在・旧居/候補の非強調、実画素外の保持、多重遮蔽・世界/pose不変・Canvas2枚再利用を画像で確認 |
| tests/visual/puddle-paths.mjs | 水量に応じた経路と実通行を通常/compactで画像確認。実歩行・踏圧、晴れ固定の庭更新による乾燥と新計画、旧計画保持、途中保存再開、世界/乱数不変・再描画一致を調べる。puddlePathsCaseとしてbrowser-checkから呼ぶ |
| tests/visual/puddle-readability.mjs | 水量を直接設定した裸地の水面を実描画から識別し、通常/compactの孤立・縦横列・岸・端角、乾燥時の縮小と消失、波紋の内包、seed/寸法/JSON復元、世界不変を確認する。自然画像と混同せず、puddleReadabilityCaseとしてbrowser-checkから呼ぶ |
| tests/visual/browser-check.mjs | PlaywrightとChromeによる隔離したブラウザ確認。余白なしの縦横画面/全画面解除/再開、主役の追従と文字のみの表示、昼夜雨/成長庭、雨の蓄積から乾燥までの形・反復模様の回帰、描画不変・整数座標・動き低減を調べる。flowerRenewalCaseは初期/24/120/240日の群落、groundMaterialsCaseは通常/compact×四季×材料種類と量の表示・採集地点・蓄積/消失・配置不変、canopyVisibilityCaseは本体外の樹冠保持・多重遮蔽・四方向・四季・仕草・前後/同値奥行き・描画用Canvas再利用、bushesCaseは茂みの成長・健全さ・段階・四季と木との多重遮蔽、rainShelterCaseは雨宿りの時間列・共有姿勢と文言・再開・遮蔽・動き低減、widerMapCaseは拡張前後の倍率・表示範囲・旧領域画素・四隅と描画用Canvasの再利用を確認し、PNGと結果を出力 |

ローカル保存はリポジトリ内に書かず、ブラウザの同一オリジンのlocalStorageに置く。`test-results/browser/` の検証用依存、`test-results/visual/` のスクリーンショット・結果、その他の `test-results/`、ログ、キャッシュは .gitignore 対象。配布ビルド・公開・クラウド同期は未実装。検証コードの存在と検証の通過は区別し、実施結果は[仕様書の開発状況](SPECIFICATION.md#13-開発状況)を参照する。

v0.21の未採用の被覆試案は `test-results/bush-flower-audit/unadopted-candidate/` に計算・保存・テスト・途中文書を保管する。関連する自然比較・制御画像・検証根拠も同audit配下に置き、いずれもGit管理外・製品から未参照とする。その試験専用の版11は、今回の経路規則の版11とは別の試作であり、検証資料を混同しない。v0.22の花の描画では生態・保存版10を維持した。v0.23の自然な生活・経路・保存比較は `test-results/life-pattern-audit/` に置き、採否と最終確認結果は仕様書へ記録する。

v0.27の第一試案は `test-results/path-retention-audit/`、採用した雨加算だけの試案は `test-results/path-retention-rain-only-audit/` に凍結ソース・自然比較・局所/長期結果を置く。後者の `wet-relocation-diagnosis/` は新規多雨240日の移転、`wet-existing-extension/` は既存144日からの継続、`visual-relocation/` は自然な新旧寝床の画像、`product12-verification/` は正式版12への移行と試作との一致確認。いずれもGit管理外で製品から参照しない。試作内の版11と正式保存版12を区別し、採否・検証範囲は仕様書へ記録する。

v0.28の材料返却は `test-results/material-return-audit/` に旧12/正式13の凍結ソース・自然24日比較・制御再現・画像・試験結果を置く。自然発生と制御条件、実画面と主役を外した診断画像を区別し、製品から参照しない。

## 将来用のパス

次のパスには現在ファイルがない。Gitは空ディレクトリを追跡しないため、作業コピーに存在するとは限らない。必要なファイルを追加する段階で作成する。

| パス | 予定する用途と現在の状態 |
|---|---|
| assets/prepared/ | 整備済み派生画像の保存先。現在の描画用Canvasはブラウザ内だけに保持し、派生PNGは出力しない |

## 読む順序

[README.md](README.md) → [SPECIFICATION.md](SPECIFICATION.md) → [ASSET_SPECIFICATION.md](ASSET_SPECIFICATION.md)。開発前には [AGENTS.md](AGENTS.md) も読む。
