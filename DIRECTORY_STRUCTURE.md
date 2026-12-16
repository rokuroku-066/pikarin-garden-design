# ディレクトリ構成

2026-12-16 — 現行の保存検証は src/persistence/、保存・復元の試験は tests/unit/ と tests/integration/ に置く。以下の旧版移行・試験ファイルの記載は各版の開発記録である。

Ver1.7.0 / 2026-11-08: 雪の計算・表示・保存項目を廃止し、通常・長期・保存・両寸法の描画を確認。保存v1/計算43、原画像5点を維持。以下の前版記載は導入時の履歴。

`src/simulation/hydrology.js`は池水位・浅瀬と地面の水分を担当し、雪の生成/融雪/成長補正/踏雪の関数は持たない。生態・食品・経路からも雪の効果を除く。`src/rendering/emergence.js`・`renderer.js`は地表/寝床/降水の雪描画を廃止し、`src/ui/narrative.js`は雨の文言を使う。`src/persistence/emergence.js`は旧40〜42だけ雪を旧規則で検証し、`storage.js`が移行時に削除する。43では残存する雪項目を拒否する。旧仕様を動かす雪シミュレーションは残さない。

`tests/integration/snow-removal-save.test.js`が旧1〜42の移行と旧42の非雪状態/原文保持・破損/未来版保護・途中再開を確認する。`tests/support/snow-fixtures.js`は旧版を組み立てる試験だけに雪項目を補い、非雪状態の比較を助ける。製品の保存を試験用に修復しない。`tests/unit/hydrology.test.js`などの既存試験と`tests/visual/emergence.mjs`を雨と雪廃止の契約へ同期し、証跡はGit対象外の`test-results/remove-snow/`へ置く。

`src/simulation/fireflies.js`が夜/環境条件、有限個体の発生・移動・消灯を固定tickで更新し、`world.js`が蝶の後へ接続する。`src/rendering/fireflies.js`が実位置と保存時間から明滅する整数ドットを描き、`renderer.js`の深度順へ接続する。`src/persistence/fireflies.js`が範囲・寿命・ID・段階の整合性を検証し、`storage.js`が旧1〜41の既存状態を保って蛍だけを中立補完する。専用確認は`tests/unit/fireflies.test.js`、`tests/integration/fireflies-save.test.js`、`tests/visual/fireflies.mjs`。証跡はGit対象外の`test-results/fireflies/`と`test-results/visual/`へ保存する。

`tests/visual/fireflies-check.mjs`は専用Chromeで蛍の描画検査を実行する入口。共通`browser-check.mjs`にも同じcaseを登録する。自然経過の監査用runnerと保存JSONは製品コードへ含めず、Git対象外の証跡に置く。

`src/simulation/pollinators.js`が出現待ち・移動目標・有限滞在・実訪花・退出を固定tickで更新し、`src/rendering/emergence.js`は移動段階を描く。`src/persistence/emergence.js`が41の交通/段階/範囲を検証し、`storage.js`は旧40の全既存状態を保持して蝶の期限だけ補う。専用試験は`tests/unit/butterfly-visitors.test.js`、`tests/integration/butterfly-visitors-save.test.js`、`tests/visual/butterfly-visitors.mjs`。従来の40の単体契約も保持する。確認ログはGit対象外の`test-results/butterfly-visitors/`と`test-results/visual/`へ置く。

新しい責務は`src/simulation/hydrology.js`が水位/浅瀬/雪/融雪、`dispersal.js`が有限花種と風/定着、`pollinators.js`が蝶の実移動/受粉、`src/character/food-cache.js`が有限の食料在庫と作業候補、`src/persistence/emergence.js`が新状態の検証、`src/rendering/emergence.js`がその状態を描く処理を担う。`world.js`が初期化と固定更新順、既存environment/ecology/bushesが水と生育、behavior/homesが暮らしへ接続する。`storage.js`で旧1〜39を検証後に中立補完し、旧39の採葉計画を保持する。

専用確認は`tests/unit/hydrology.test.js`、`wind-seeds.test.js`、`pollinators.test.js`、`food-cache.test.js`、`tests/integration/emergence-save.test.js`、`food-cache-save.test.js`へ分ける。旧項目投影と中立補完の期待は`tests/support/emergence-fixtures.js`に置き、製品の保存を試験用に修復しない。`tests/visual/emergence.mjs`は実更新を使った両寸法の描画/保存/世界不変と3気候24日の自然発生を確認し、`browser-check.mjs`から呼ぶ。観測結果/ログはGit対象外の`test-results/emergent-garden/`、`test-results/emergence/`、`test-results/visual/`へ置く。確認結果は仕様書第13節へ記録する。

更新日: 2026-11-08 / 状態: Ver1.4.0の木立の余白・輪郭・地上葉廃止と植物採葉を実装。局所/保存/専用画像/UIを確認、最終回帰は仕様書へ記録。世界40×30・保存v1/計算39、原画像5点・本体と表示範囲を維持。Git管理中

pikarin-garden-design/ をルートとする。元の仕様と画像5点を保持し、製品の依存ライブラリを追加せずJavaScriptとNode.jsで配信・計算する。ブラウザ検証用のPlaywrightだけは、Git対象外の `test-results/browser/` に別途導入する。

`/reset` と `/reset/` は `scripts/serve.mjs` が既存の `index.html` を配信し、`src/main.js` が通常の復元より先に `src/persistence/storage.js` の `resetWorld` を呼ぶ。保存2キーの削除が成功した場合だけURLを `/` にして初期設定を表示する。削除失敗とbfcache復帰もmainが扱う。`tests/unit/persistence.test.js` と `tests/visual/reset.mjs`（browser-checkから実行）が削除範囲・失敗・初期設定/再開を確認する。新しい原画像・製品モジュール・保存項目は追加しない。

Ver1.4.0は `src/simulation/tree-spacing.js` が成長/保存枝/健全さから局所占有を導き、environmentが今後の伸長と発芽へ反映する。`src/character/plant-leaves.js` が木/茂みの有限葉量と隣接足場・実採取を扱い、behaviorが実歩行/12tick採葉/運搬を進める。heritage/ecology/bushes/homesは葉を地上在庫にせず土へ戻す。renderer/pikarin/narrativeは輪郭差・葉のない地面・採葉姿勢と事実を表示する。storageは `gatherTarget` と計算39の `litter=0` を検証し、旧1〜38の地上葉/廃止計画だけを移行する。旧1〜3の未定義葉は生成も肥料化もしない。屋根38と原画像5点を維持する。新規の単体・保存・描画/UI検証は以下の表、結果は仕様書第13節、証跡はGit対象外の `test-results/garden-clearings/` に置く。

旧落葉の統合試験7本（bush-litter-save、flower-leaf-cover-save、leaf-cover-save、leaf-drift-save、leaf-piles-save、leaf-trampling-save、tree-litter-save）は `tests/integration/retired-leaves-save.test.js` へ統合した。旧版の移行・原文・破損拒否・再開を確認し、現行で廃止した葉の継続は要求しない。旧葉の専用visualファイルは履歴として残し、browser-checkの現行呼出しをgardenClearingsへ置換する。以下のv0.xの落葉記述は導入時の履歴として保持する。

Ver1.3.0は既存のnest-furnishingへ屋根の内訳と防雨、homes/behaviorへ寝床の利用と濡れ、storageへ計算38の検証/移行を追加する。rendererは実材料から開いた葉屋根を描く。専用の `tests/unit/nest-roof.test.js`、`tests/integration/nest-roof-save.test.js`、`tests/visual/nest-roof.mjs` で局所/保存/描画を確認する。自然試走と実行結果はGit対象外の `test-results/nest-roof/` に置く。

Ver1.2.0の `src/simulation/nest-furnishing.js` が寝床の実材料の内訳、部位の作成、ふくらみ/並び、異なる風化、回収を担当する。`src/character/nest-care.js` が生活の余裕・距離・実経路と作業間隔を判定し、behaviorが実歩行と24tick作業・中断、睡眠によるふくらみ低下を進める。homes/ecologyは快適さ・移転・旧居・風化を接続する。storage/worldは計算37の中立補完と保存検証を担い、renderer/pikarin/narrativeは実状態と工程の表示だけを行う。専用の単体・保存・描画検査をtestsへ追加し、自然試走と実行ログはGit対象外の `test-results/nest-furnishing/` に置く。既存の原画像とプレイヤー操作は増やさない。

Ver1.1.0の `src/simulation/heritage.js` は出生時の系統/形質継承・中立移行・材料の混合平均を担当する。worldが初期化し、environment/ecology/bushes/tree-structureが生育・散種・形と日陰へ、deadwood/leaf-driftが実材の供給/移送へ接続する。behavior/woodcuttingは採集時の特徴を一束や実へ保持し、返却・補修・食事の種へ渡す。homesは四辺の濡れと補修配置・次の寝床/旧居の形、storageは旧1〜35の検証と中立補完・現行の値域を担当する。rendererが状態に対応する形だけを描く。世代専用の単体/保存/画像確認と旧保存の既存項目比較用helperをtestsへ追加する。自然試走・比較画像・実行ログはGit対象外の `test-results/generations/` に置く。

Ver1.0.0は `package.json` の製品版と文書を揃え、`index.html` の開始ボタンを初期状態で無効にし、`src/main.js` の全初期化完了後にだけ解除する。`tests/visual/browser-check.mjs` で通常の起動・再開に加え、入口の読込保留/失敗を検査する。`RELEASE_NOTES.md` にリリースの範囲と確認結果をまとめる。検証の記録はGit対象外の `test-results/release-1.0.0/`、コミットから作るZIPとSHA-256はGit対象外の `dist/` へ置く。以下のv0.x記載は変更時点の履歴として保持する。

起動待機の調査で見つかった検査の不備を、製品sourceと分けて修正する。`tests/support/wait-until.js` が未完の判定APIを含む全体期限・逐次poll・後着rejectを扱い、`tests/support/close-failed-context.js` が初期化に失敗したcontextの終了を1回だけ期限付きで試みる。`tests/visual/browser-check.mjs` は準備失敗を保持し、終了失敗は別の検査結果へ記録する。`tests/unit/wait-until.test.js` がNodeで待機と終了の境界を確認する。起動候補D1/R1と初回記録、有限待機の隔離確認はGit対象外の `test-results/sprite-bootstrap-audit/` に保持する。製品の37src・5原画像・保存v1/計算35は変更しない。

v0.79はbehaviorの新規critical日光浴の選択に既存の空腹83境界を適用する。configは35、storageは旧34を版だけ移行する。新しいモジュール/永続項目/描画/素材はない。`tests/support/sunbath-hunger-fixtures.js`、`tests/unit/sunbath-hunger.test.js`、`tests/integration/sunbath-hunger-save.test.js` が身体更新境界・実採食と受光・途中再開/旧34原文を確認し、既存leaf-drift-saveの移行先と未来版は現行定数へ同期する。独立QA・自然旧新・画像/正式確認はGit対象外の `test-results/rain-shelter-audit/` に分ける。

v0.78は新しい `src/simulation/leaf-drift.js` が更新前の全セルから内部/地図外の流量を計画して一括反映する。ecologyは木の供給後・花/茂みの前に計算34以上だけ呼ぶ。configを34とし、storageは旧33を版以外保持して移行する。監査observer・新永続項目・描画/画像は加えず、他33srcと原画像5点を保持する。新単体6件・移行/再開3件と共通fixture、旧局所比較8testの目的を保った同期を加える。候補と正式同等性/自然/長期/画像/初回失敗はGit対象外の `test-results/leaf-drift-open-audit/` に残す。正式通常523件・長期9件/2,520世界日・Chrome49項目（旧前提1件同期後当該再確認）と実UI5分が成功した。初回失敗・追加確認と限界は仕様書第13節へ記録する。

v0.77は `src/rendering/renderer.js` の足跡の色指定1行だけを、既存2色の連続混色Bへ置き換える。他35src・原画像5点・状態/保存/発生/減衰・形/位置/順序・可視地表の範囲を保ち、新しい製品module・state・画像・正式testは追加しない。正式Chrome49項目が成功し、Git対象外の `test-results/long-pattern33-audit/footprints/` に自然3工程24保存・旧/A/B・境界/重なり/保存再開/全景と可視範囲の確認を保持する。初回の読取履歴差と追加確認は分けて保持し、色調整のために世界計算を再走した日数へ加算しない。

v0.76は `src/rendering/scene-layout.js` が同frameの世界寸法・補間位置・外縁・カメラ配置と可視範囲を純粋に求め、mainとrendererで丸めを共有する。mainは描画後に配置し、resize時も直前の時刻/poseで同期再描画する。rendererは任意のvisibleBoundsで地表/外縁だけを省き、全wet更新・他地物・遮蔽と未指定fullを保つ。既存35srcはmain/renderer以外の33ファイルを保持し、保存・計算版を変えない。新unit8件と `tests/visual/visible-ground.mjs` の36制御状態を追加しbrowser-checkへ接続する。rain-inspection/flower-viewの実UI比較もDOMから逆変換した部分画素を含む可視全RGBAへ同期し、直接fullの制御回帰とUI再読込の全Canvas一致を保つ。通常514件・Chrome49項目（初回47成功、旧全景比較2件同期後再確認）が成功した。旧/候補の凍結source、画素・実mainのresize/再開、独立RAF/countersと自然実UIの短時間比較、初回失敗/元testと正式確認はGit対象外の `test-results/visible-ground-p4-audit/` へ分離する。

v0.75はenvironmentの生存した満実成木だけから有限な1個を落とし、1回だけ選んだ近隣の陸地へ既存の種を残す。configは33、storageは旧32の版以外の全状態/原文を保持する。新しい永続項目・描画・画像は加えない。`tests/support/fruit-fall-fixtures.js`、`tests/unit/fruit-fall.test.js`（10件）、`tests/integration/fruit-fall-save.test.js`（4件）で有限収支/境界/実採取と食事/旧32の進行中工程と再開を確認する。既存の木/種を対象IDと参照で確認するためlifecycle/worldの2テストも同期する。F1/F2・自然由来/再走/正式案と画像/長期はGit対象外の `test-results/fruit-return33-audit/`、`fruit-return33-visual/`、`fruit-return33-f2-longrun/` に保持し、停止したF1長期を成功として扱わない。

v0.74はbehaviorの実moveで地表葉の有限な踏砕き/同セル還元、新規地上葉採取で到着後の一束の見積りを行い、leaf-pilesも新規rake候補の下限を同じ一歩分で確認する。configは計算32、storageは旧31を版だけ変えて既存状態/原文を保持する。新しい状態・モジュール・素材・描画は追加しない。温度A/踏砕きB/B2の凍結試作、自然旧新、局所/保存・正式確認・長期/同一性と画像はGit対象外の `test-results/leaf-temperature32-audit/`、`leaf-trampling32-audit/`、`leaf-trampling32-longrun/`、`litter-rules32-visual/` に分け、試作Aの32を正式32と混同しない。

`tests/support/leaf-trampling-fixtures.js` は局所の実歩行/採取を組み立て、`tests/unit/leaf-trampling.test.js` が有限量・旧31/葉0・待機/参照不変と採取境界を、当時のleaf-trampling-save試験が旧31の4工程/光/原文・32の再開/保護を確認した（現行はtests/integration/retired-leaves-save.test.jsへ統合）。`tests/visual/leaf-trampling.mjs` は実5歩と離脱後の地表、旧31との差・葉0・再開を両寸法で検査し、browser-checkへ接続する。

v0.73はrendererの実の描画だけを整数分と端数に分け、新しい状態/モジュール/素材は追加しない。`tests/visual/tree-fruit.mjs` をbrowser-checkへ1項目として接続し、量境界・固定位置・弱い構造木・遮蔽と保存再開を確認する。自然な旧/A/B画像・数値・正式確認はGit対象外の `test-results/fruit-readability-audit/` に分ける。renderer以外の34srcと保存v1/計算31を維持する。

v0.72は `behavior.js` で既存の旧居回収の往復見積りを計算31の新規地上材にも使い、configの計算版を31へ更新する。storageは旧30の正式な光状態も保持して版だけ移行する。新しい状態/描画/製品依存はない。`tests/support/material-trip-fixtures.js`、`tests/unit/material-trip.test.js`、`tests/integration/material-trip-save.test.js` が実工程・空腹境界・旧30計画と光状態の保持/再開/保護を確認する。隔離旧新・自然保存・画像・正式結果はGit対象外の `test-results/material-planning-audit/` に分けて保持する。

v0.71は `src/rendering/renderer.js` の岸草で既存 `grassClump` を共有し、草量の表示下限を加える。新モジュール・状態・依存はなく、他34srcと原画像を保持する。`tests/visual/shore-grass.mjs` が陸地対照との差から量・色・根元・復元と世界不変を検査し、browser-checkへ接続する。自然旧新と実保存復元、正式関連確認はGit対象外の `test-results/shore-grass-audit/` に分けて保持する。

v0.70は `src/rendering/renderer.js` の光粒だけを5画素のひし形と終端1画素へ変更し、`tests/visual/flower-light.mjs` に終端縮小・消灯・本体保持の確認を加える。他34src・原画像5点・index、世界計算30・保存v1は維持する。自然72世界日の追跡、庭と同株の画像、旧/A/B/Cの隔離比較・実UI、正式関連回帰をGit対象外の `test-results/flower-light-followup/` に分けて保持する。新しいモジュールや製品依存は増やさない。

v0.69は `src/character/flower-light.js` に開始/継続条件・実経路・有限な移転・表示用姿勢をまとめ、behaviorへ選択と実32tickを接続する。ecologyは受取光の減衰と、適地の芽/つぼみの進行へ使う量を計算し、新株を0で初期化する。world/storageは計算30の3項目と旧1〜29の移行を扱う。rendererは本体から独立した小粒、narrativeは同じ実対象に応じた移動/作業文を描く。採用時の正式35srcは凍結候補と一致する。候補・局所/保存・通常/長期・自然旧新・画像/実UIと正式確認をGit対象外の test-results/flower-light-audit/ に分けて保持する。

v0.68は `src/ui/narrative.js` だけで、実在する対象IDのつぼみへ到着した時の字幕を区別する。既存の `observation.js` が同じ文を字幕とariaへ渡す。`tests/unit/narrative.test.js` に到着・段階・対象消失・再開の確認を加え、`tests/visual/flower-view.mjs` のつぼみ観察文の期待を同期する。新モジュール・素材・描画・世界状態は追加しない。自然工程と未採用の透過切替2案、正式の確認はGit対象外の `test-results/flower-inspection-audit/` に保持し、結果と限界は仕様書第13節へ記録する。

v0.67は `src/character/meal-pose.js` が実食事の状態と固定地形から横顔を純粋に導き、`renderer.js` が補間終了後だけ本体と遮蔽マスクへ同じ向きを渡す。正式34srcは候補Aと一致し、既存srcはrenderer以外の32ファイルを維持。世界計算・保存・sprite・motion・原画像5点を変更しない。単体5件とChrome回帰1項目を追加し、正式関連14件（新単体5・motion4・narrative5）と、追加項目の再確認後のChrome全44項目が成功、ブラウザエラーは0だった。実UI20秒・14画面と終端81tickの再計算一致も確認した。自然18世界日の30食と5工程30保存、旧/A/Bの240条件・42PNG、隔離sourceと関連診断はGit対象外の `test-results/meal-readability-audit/` に分けて保持する。画像検査の初回差の切分けは仕様書第13節を参照。世界計算が同一のため通常全件と長期は今回再実行していない。

前版v0.66は `src/simulation/tree-structure.js` が枝の地面上の葉中心から落葉係数を純粋に求め、`ecology.js` が木の葉の供給だけへ適用する。configは計算29、storageは旧28の版以外の全状態と原文を保持し、次の更新から新規則を使う。新モジュール・保存項目・描画・画像は加えず、単体5件と保存3件を2ファイルへ追加する。自然旧新各36世界日・画像36条件と局所/保存診断、正式の確認記録はGit対象外の `test-results/mature-cycle-audit/` に分ける。通常453件は通過し、固定候補の長期9件（2520世界日）も通過、正式srcとの一致も確認済みである。正式Chrome43項目も成功し、ブラウザエラーは0だった。

v0.65は `src/character/shelter-pose.js` の種類内の対象選択だけを変更し、描画と行動文で共有する。既存の単体とbrowser-checkの雨宿り項目へ優先側/代替/世界不変の確認を加える。新モジュール・状態・素材はなく、自然/実UIの観測、隔離した旧/A/B比較、正式の関連確認をGit対象外の `test-results/rain-wait-audit/` に分けて保持する。

v0.63は `src/rendering/renderer.js` の樹冠形をrender一回のMapで共有する。実時刻の葉/影と時刻0の粗い遮蔽範囲を分け、世界やフレームをまたぐキャッシュは作らない。既存の枝画像確認へ同じオブジェクトの入力変更と復帰を追加する。新モジュール・依存・Canvas・保存状態は追加せず、旧新画像・回数診断・同期描画費用・正式回帰はGit対象外の `test-results/tree-frame-audit/` に保持する。

v0.62は `src/simulation/tree-structure.js` を追加し、有限の枝の初期化・端点・葉の分配・木陰・伸長をまとめる。world/environment/deadwood/storageで生成・更新・継承・計算27移行を接続する。rendererは枝履歴から旧4色の葉面と倒木を描く。通常テストの手動fixtureは生成時に中立枝を含め、新しい枝/保存/遮蔽の回帰を加える。v0.61の未採用描画と凍結計算の証跡は `test-results/tree-branch-audit/`、v0.62の比較・採用・回帰は `test-results/tree-crown-audit/` に分ける（ともにGit対象外）。

v0.60はrendererの地上葉山の量段階と中間形を更新し、小枝の既存非表示境界を独立して保つ。既存leaf-piles画像確認で一束ごとの面積減少を検査し、新しい製品モジュール・保存状態・画像は加えない。旧描画と隔離した3案の自然画像、制御画素診断、採用後の回帰はGit対象外の test-results/leaf-quantity-audit/ に分けて保持する。

v0.59はmotionが区間の方向を返し、rendererが歩行中の本体/遮蔽へ共有する。mainは1回のsampleをobservation/narrativeと描画へ渡し、tickが不変でも補間終了で字幕/ariaを更新する。既存motion/narrative単体とwoodcutting画像確認を拡張し、新しい製品モジュール・保存状態・画像は加えない。変更前の自然/実時間/画像評価、修正の旧新実UIと回帰はGit対象外の test-results/garden-readability-audit/ に分けて保持する。

v0.58は `src/simulation/ecology.js` の小花の土地適性へ厚い落葉の倍率を加える。configは計算26、storageは旧25の全状態と原文を保持し、次の環境更新から新規則を使う。単体6・保存4項目を追加し、新しい製品モジュール・状態・描画・画像は加えない。自然旧新・多雨の後退回復・同地点画像・正式移行一致・回帰の証跡をGit対象外の `test-results/flower-leaf-cover-audit/` の `natural-compare/`・`wet-long/`・`visual/`・`formal-match/`・`checks/` に分ける。凍結した比較用計算25と正式26の検証を混同しない。

v0.57は `src/rendering/renderer.js` の小花に低い葉を追加し、観察用の粗い重複判定範囲を合わせる。新しい製品モジュール・状態・画像はない。自然時間列・凍結した旧新src・制御/自然/実UI比較・回帰と、採否から除外した初回画像はGit対象外の test-results/flower-rosette-audit/ に分けて保持する。

v0.56は `src/simulation/ecology.js` が既存shadeから雨流入と日射蒸発を調整する。configは計算25、storageは旧24の全状態保持移行を扱う。専用の水分/保存テストを追加し、既存の木なし地面fixtureと移行後の現行版期待値を同期する。自然旧新・局所・画像・正式一致・回帰の証跡はGit対象外の `test-results/canopy-rain-audit/` へ保持する。新しい製品モジュール・状態・画像は追加しない。

v0.55は `src/rendering/pikarin.js` の実所持する葉/枝の束だけを描き分ける。本体と作業の下端・世界/保存24は保ち、新モジュール・画像・Canvasを追加しない。自然3工程の保存、凍結した旧新src、単体/自然/実UIの比較画像と関連確認はGit対象外の `test-results/material-carry-audit/` へ分けて保持する。

v0.54は自然18〜72日の観察と、通い道の葉を縁へ寄せる案の比較記録だけを追加する。未採用の試作コード・テスト・差分はGit対象外の `test-results/garden-cycle-audit/` に保管し、正式srcとテストはv0.53の内容を維持する。同ディレクトリ内で現行の自然保存/実時間観察、初案、最終試作のsource/自然保存/画像、検証ログを分ける。初期画像差の追加調査は `test-results/render-stability-audit/` に、反復画素読出しと途中読出しなしの比較を分けて保持する。RGB最大2の検査依存差であることを仕様書へ補足し、製品の構成や画像5点を変えない。

v0.53はwoodcuttingが新規3セルの足場と間の陸地を確認し、旧1セルの作業も続ける。rendererは実対象へ到着した時だけ描画距離をpikarinへ渡し、道具の柄と刃を回す。storageは旧23の計画・伐採数を保って24へ移す。既存の伐採単体・保存・画像テストを拡張し、配置診断・隔離試作・自然比較はGit対象外の `test-results/felling-stance-audit/` に置く。新しい製品モジュールや画像は加えない。

v0.52は `src/character/woodcutting.js` が枝不足・食料・実経路から伐採を計画し、behaviorが実歩行と作業を進める。deadwoodは取り出した一束を残量から引き、既存の運搬と寝床補修へ渡す。world/storageは対象ID・座標と伐採数を保持し、旧1〜22の状態を保って23へ移行する。pikarinは作業中の斧と体の動きを描き、narrativeは実行中の事実を表示する。自然試走・制御画像・途中保存の証跡はGit対象外の `test-results/woodcutting-audit/` に置く。

v0.51はrendererの地上小枝に量で現れる固定片を加える。compactでは厚い葉の下に追加片を隠す。既存ブラウザ落材検査に量による形の増加を加え、自然画像・単セル診断と関連回帰はGit対象外の `test-results/ground-twigs-audit/` に置く。世界・保存22、原画像、新規モジュールの追加はない。

v0.50はbehaviorが近隣の旧居材を地上材と別在庫で採集し、既知の往復と作業時間から出発時の空腹余裕を確かめる。worldは採取元を初期化し、storageは旧1〜21の計画と実状態を保って地上材の採取元を補う。narrativeは旧居へ向かう/取り出す事実を表示する。描画と原画像は維持し、自然比較・途中再開・画像はGit対象外の `test-results/nest-salvage-audit/` に置く。

v0.49は `src/rendering/pikarin.js` の曇雨の2粒だけを暖色のひし形・水平移動・終端縮小へ変更する。既存sunbath-expressionの画素契約を更新し、自然/位相/実UIの旧新比較はGit対象外の `test-results/sunlight-particles-audit/` に置く。新しいモジュール・素材・Canvas・世界状態は加えない。

v0.48は `src/character/sunlight.js` で現在条件の正味回復を計算し、behaviorの無回復時の再選択とsunbath-poseの表示判定で共有する。身体更新・描画の形は保ち、storageは旧20を全状態保持で21へ移行する。局所/保存テストを追加し、自然18日・旧新比較と制御画像はGit対象外の `test-results/observation-rhythm-audit/` に置く。

v0.47は `src/rendering/renderer.js` の道内部だけで踏圧に応じた土色を計算する。道の形と草地/素材の色・世界/保存20を保ち、新モジュール・素材・Canvas・持続キャッシュを増やさない。比較診断はGit対象外の `test-results/path-appearance-audit/` に置く。

v0.46は `src/rendering/renderer.js` の小花の頭部だけを既存のphase/progressへ対応させる。生育・散種・世界/保存20を変更せず、新モジュール・素材・Canvasを増やさない。庭全体の監査と小花の比較診断はGit対象外の `test-results/garden-pattern-audit/` に置く。

v0.45は `src/character/nest-view.js` が北2/左右5の位置関係を共有し、behaviorが認知/足場/実経路から選択、rendererが到着中だけ既存の寝床透過を保つ。storageは旧19の全状態を保って20へ移行する。専用の単体・保存テストを加え、比較診断はGit対象外の `test-results/nest-view-audit/` に置く。

v0.44は `src/rendering/renderer.js` が現役寝床の根元の実水量から配色を一度だけ作り、本描画と遮蔽マスクで共有する。形・世界計算・保存19を保ち、新モジュール・画像・Canvas・永続キャッシュ・常設テストは増やさない。専用の自然経過/画像/制御診断はGit対象外の `test-results/nest-damp-view-audit/` に置く。

v0.42は `src/rendering/renderer.js` の地色に草の現量を反映し、外縁・落材・旧居/倒木の基準色もそろえる。草の計算・道の芯・池/岸・水面形状・世界/保存19は保つ。新モジュール・素材・Canvas・持続的キャッシュ・常設テストは加えず、比較診断はGit対象外の `test-results/grass-appearance-audit/` へ置く。

v0.40は `src/rendering/pikarin.js` だけで寝床用gather/buildの姿勢を実進捗へ合わせ、束を実所持時だけ描く。移転先を整える手ぶらbuildと落ち葉寄せは維持し、世界計算・保存19・原画像・寝床の形を変えない。

v0.39はrendererが全地物を共通原点(24,44)へ描き、本体だけの位置補正を廃止する。左24/上44/右24/下6pxの外縁を含むCanvasは528×410/368×290px、実地図40×30とタイル12/8px・表示基準384×288/256×192は維持する。外縁は最も近い実セル由来の地色・疎らな草・水だけで、資源や通行セルを増やさない。地色模様を外側座標へ続け、負座標だけ補間を補正する。世界内の雨周期を保ち、外縁の雨だけを別に描く。遮蔽用Canvasは面積を広げた2枚を再利用し、世界計算・保存19・原画像5点は変えない。

v0.38は configで寝床の材料上限2.4を定め、homes/ecologyが風化・旧居の再利用・土への還元を保持し、behaviorが不足率から実採取と組み込みを行う。rendererは実材料から敷面・縁・編み込みを描き、storageは旧18の全状態を保って19へ移行する。

v0.37は `src/rendering/pikarin.js` が保存済みactionTicksから採取の往復・葉束の下降を描く。rendererは本体と遮蔽マスクへ同じ進捗を渡す。素材・世界計算・保存版18は維持する。

v0.36は environment が既存litterから草の目標量だけを抑え、既存の緩和速度で薄まり/回復を計算する。rendererと素材は変更しない。storageは旧17の草・葉・成功件数・作業途中を保持して18へ移行する。

v0.35はrendererの小山の形を変更する。葉量0.30未満の画素を保ち、4段階の量を同じ裾から厚くなる葉の重なりで表す。固定形は読込時に同色の横区間へ変換する。自然3例の再診断では木・茂みとの重なりがなく、完成直後や離脱途中の主役による遮蔽だったため、小山への局所透過は加えない。この3例以外の植物遮蔽まで否定せず、世界・保存と既存の前後関係を維持する。

v0.34は `src/character/leaf-piles.js` が身体・葉量・近い足場から採取/集積候補を導き、behaviorが実採取・運搬・集積を進める。山は既存litterのまま環境更新と寝床材料採集へ渡し、rendererが量から低い重なりを描く。保存版17では旧16の状態を保持し成功件数だけ0で補う。

v0.33は `src/rendering/renderer.js` が到着済みの小花観察を読み、実花画素の上に描かれる植物だけを既存2Canvasで薄くする。後描きの他株・種、主役と寝床を優先し、世界・行動・保存は変更しない。

v0.32の小花観察は `src/character/behavior.js` で北1/左右3セルの候補を選び、`inspectFlowerId` で同じ対象を追う。新規初期化はworld、旧計画へのID補完と形式検査はstorageが担当し、描画規則は維持する。

v0.31の雨中観察は `src/character/behavior.js` に収める。雨宿り後の身体余裕と実在対象から、木陰と水量の条件を満たす4歩以内の経路を探索する。既存inspectと保存項目を再利用し、描画・原画像・地図・表示範囲は維持する。

v0.64は `src/character/nest-work.js` が北1セル/中心の実足場と帰路を共有し、behaviorとwoodcuttingが作業・旧居回収・伐採の見積りへ使う。storageは計算28へ移行し、旧27の枝と中心作業を保持する。描画・原画像を変更せず、専用単体/保存と既存nest-work画像確認を加える。変更前の自然18世界日・実UI120秒、立ち位置の制御比較、新計算の自然継続と画像はGit対象外の `test-results/lived-garden-audit/` に分ける。

## 文書・原素材

| パス（ルートからの相対パス） | 内容 |
|---|---|
| AGENTS.md | 作業指針、仕様を更新する手順、Git・コミットの運用規約 |
| README.md | 起動・検証・保存・現在の制約 |
| RELEASE_NOTES.md | Ver1.0.0の変更点・互換性・最終確認・残る制約 |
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

v0.30の木の衰弱表現は `src/rendering/renderer.js` に収める。健全さ0.55以上の画素を保ち、弱った木の葉塊と影の縮小・固定枝の露出・回復時の復元を既存状態から描く。実の数と位置、健康な冬木、原画像・格子・描画範囲を保ち、世界計算・保存項目・Canvas・持続的キャッシュは増やさない。

| パス | 現在の責務・用途 |
|---|---|
| index.html | 開始季節を含む日本語の初期設定と観察画面 |
| package.json | 起動、Node標準テスト、長期試験、ブラウザ確認のコマンド。製品の依存追加なし |
| .gitignore | node_modules/、test-results/、coverage/、キャッシュ・ログ等のGit管理除外 |
| scripts/serve.mjs | 127.0.0.1での静的配信 |
| src/main.js | 素材読み込み後の起動、固定tick、可視状態、位置補間・UI・保存の接続。開始クリックでの全画面要求、表示サイズと主役の描画位置に応じたカメラ配置、動き低減設定への対応 |
| src/core/config.js | 地図サイズ、日・季節の時間、木64本・倒木16本・花96株・茂み8株・旧居4か所を含む件数上限、寝床の葉/枝各2.4の容量、歩行の草/踏圧変化、開始季節等の設定の正規化 |
| src/core/random.js | シードのハッシュ、状態を保持する世界用乱数 |
| src/core/clock.js | 描画間隔から固定tickへの変換。中断時間は進めない |
| src/simulation/world.js | 旧32×24の世界生成・庭状態の初期化後に40×30へ拡張、新規世界の空の倒木配列と材料採取元の初期化、固定順序の更新、観察用集計。legacySizeは旧保存の検証専用で版6の形を保ち、UI/configには含めない |
| src/simulation/heritage.js | 出生時の系統と少量変異、形質の生育への作用、植物と在庫を区別した材料の特徴、有限量の加重混合、新規生成と旧保存の中立補完 |
| src/simulation/expansion.js | 旧セル・植物・位置・経路・乱数を保持して右8列/下6行を追加。固定hashの草地・新セルだけの岸判定、接続不能時の原状保持、二重拡張防止 |
| src/simulation/environment.js | 水分・草・道・種・木・実・木陰・天候、衰弱/回復/累積消耗と枯死。計算39はtree-spacingの局所占有を今後の成長・枝伸長・発芽へ適用し、旧落葉被覆を無効化。既存成木を縮めず、結実と自然落果・有限種・倒木を維持 |
| src/simulation/tree-structure.js | 保存される有限の主枝/子枝、根元相対の端点、葉分配と日陰、他木の光・空間を使う伸長。枝の葉中心の地面xyへ双線形に分配する純粋な落葉係数。旧十字の名目総量3.4を保ち、中立/子枝長0では旧係数と順序を維持。乱数・描画・保存I/Oへ依存しない |
| src/simulation/deadwood.js | 元の木ID・位置・shape・成長量・枝構造と残存割合を持つ最大16本の倒木。湿り/暖かさによる有限の風化、実減少分と上限整理時の小枝を同じセルへ一度だけ還元し、余剰は同じ土へ戻す。新規乱数・遮光・通行障害・発芽競合は加えない |
| src/simulation/ecology.js | 小花の生育/休眠/散種/蓄え/枯死、雨水・樹冠の遮雨/蒸発・足跡、寝床風化。39は地上葉0・被覆/移送なし、植物の葉を同地点の土へ直接還元。小枝在庫と旧版検証用の葉規則は維持 |
| src/simulation/leaf-drift.js | 旧34〜38の決定的な一段葉移送と境界流出。39では空の移送計画を返し世界を変えない。旧版検証用に保持 |
| src/simulation/homes.js | 保存版に対応する材料容量、寝床周辺だけで更新する濡れ経験、視界内の移転候補、実際の到着後の切替、最大4か所の旧居・同じ場所での材料再利用・風化と局所還元、居心地、新状態の初期化 |
| src/simulation/nest-furnishing.js | 枕/入口/骨組み/飾りの実配分量、作業の材料条件、ふくらみ/並び、部位ごとの風化と回収、旧保存への中立補完 |
| src/simulation/bushes.js | 茂みの決定的な初期配置と形、成長・健全さ・蓄え・5段階の生育と散種、成長と健全さから導く葉量の実減少・枯死残量を固定された株の南縁へ還元。最大8株と次ID、開花/散種/枯死の集計、木・株間の空間競合と下草の被覆量を管理 |
| src/character/shelter-pose.js | 到着済みの雨宿りから休息・近傍対象への注視・見回し・濡れた時の身震いを純粋に導出。種類内では本体の前/横を優先し、代替なしなら旧最寄り。描画と行動文で共有し、世界・乱数・記録を変更しない |
| src/character/meal-pose.js | 実所持の到着済み背面食事0〜23tickだけ、左右2セルの連続陸地と中央側の同点規則から横顔を純粋に導出。未対象はnull。世界の向き・経路・所持物・乱数を変更しない |
| src/simulation/spatial.js | 座標、到達可能性、草と道を考慮した経路探索。現在地から6セル（好奇心旺盛は7）の陸地の最小水量を観測し、基準max(0.2, 最小水量)を超す分だけ、その範囲内の一歩の費用へ倍率を掛ける。視界外・一様な濡れは従来費用を保ち、深い水も通行可能。計画済み経路は変更しない |
| src/simulation/time.js | 日・時刻・日照条件。seasonInfoによる開始季節・経過tickからの季節と年、季節内で連続的に変わる気温・日長・生育・雨・落葉の係数 |
| src/simulation/events.js | 上限付きの事実の日記 |
| src/character/behavior.js | 欲求・近隣観測/記憶・生活行動、実歩行、果実/植物葉/地上小枝/旧居材の採取・運搬/中断、伐採、寝床の補修/手入れ/移転。39は葉寄せ/踏み砕きなし、中断葉は土へ直接還元。植物ID/座標を再確認し、12tick完了時だけ有限採葉する |
| src/character/flower-light.js | 芽/つぼみへの実経路、本人の余裕と中断、同じID/座標への有限な光の移転、到着済みの表示姿勢。新項目の中立初期化をworld/storageで共有 |
| tests/support/flower-light-fixtures.js | 適地の単株と到着済み作業を、構築時だけ明示する局所確認用fixture。実歩行の試験では行動選択から進める |
| tests/unit/flower-light.test.js | 開始/継続境界、実選択と32tickの一度移転、有限な収支、中断、環境吸収と段階上限、新株0、表示姿勢と世界不変 |
| tests/integration/flower-light-save.test.js | 旧1〜29への中立補完、旧29の全既存状態/枝/原文保持、新必須項目の破損拒否、実歩行/移転/吸収と対象失効の再開、未来版の保護 |
| tests/unit/flower-light-narrative.test.js | 光を分ける実対象・歩行補間と到着・中断/完了・保存再開で、字幕とariaを同じ事実へ切り替える |
| tests/visual/flower-light.mjs | 左右/両寸法の小粒、本体44pxと前景遮蔽、最後の一歩の補間、無効対象/完了、保存再開・描画復元・世界不変をbrowser-checkから確認 |
| src/character/woodcutting.js | 枝不足・既存材との実経路比較・近隣食料からの伐採計画、対象ID/座標と中断条件の確認、実完了時の有限な材料・倒木・木陰・事実記録 |
| tests/unit/woodcutting.test.js | 木と足場・既存材/食料/空腹の境界、実48tickと材料収支、生活/対象変化での中断・返却・往復不能・自然枯死との分離 |
| tests/integration/woodcutting-save.test.js | 旧22/23の主/予備・全既存状態/原文保持、旧1セルと新3セルの移動/作業/運搬/組み込み途中と中断の再開、足場の版境界・破損/未来版の保護 |
| tests/visual/woodcutting.mjs | 左右の実伐採と運搬・組み込みを通常/compactで描き、全作業tick・44px本体/顔・実所持・歩行時の斧非表示・世界/RNG不変・保存再開・Canvas再利用を確認 |
| src/character/nest-view.js | 寝床の新しい観察地点とその位置関係。行動選択と描画で共有し、世界・乱数を変更しない |
| src/character/nest-work.js | 寝床の北1セル/中心の作業足場と実帰路。組み込み・旧居回収・伐採の選択で共有 |
| src/character/nest-care.js | 改装の生活条件・近隣・実経路・空腹見積り・作業間隔と継続可否。材料更新や描画は行わない |
| src/character/leaf-piles.js | 旧17〜38の採取/集積候補。39では葉寄せを選ばない。旧版検証用に保持 |
| src/character/sunbath-pose.js | 日光浴の到着状態と現在地の日照・日陰・光量から、正味回復する表示状態を純粋に導く。世界/乱数/履歴を変更せず、姿勢・光粒・文言で共有 |
| src/character/sunlight.js | 任意の足場の正味受光量を身体更新と同じ丸めで導く。行動の再選択と表示で共有し、世界/乱数を変更しない |
| src/character/experience.js | 実採集・実光回復の地点経験を最大12件に保つ。成功・失敗・非利用による更新と、記録された利用回数の日記 |
| src/rendering/renderer.js | 地面・水・道・植物・寝床・天候と前後関係。草量の群落、踏圧の道、季節の色と葉量、花の生育段階、固定shapeと成長・健全さ・段階から描く幹のない低い茂み、元の根元・shape・成長・残量から描く低い倒木、湿り色と固定模様から描く不規則な水面・足跡、量と固定閾値から描く落葉/小枝。保存された枝の伸長に従う樹冠の傾き・縦横比と、元の幹を保持した倒木の枝。落葉0.30未満は従来の片、以上は固定hashと同じ裾の5段階の山（通常最大8×5px、compact最大6×4px）を描き、固定形の横区間への変換は読込時だけ行う。材料量で変わる寝床と低い旧居の跡、草木の風・水面内の波紋・朝夕夜。補間中は区間方向を保ち、到着済みの背面食事にはmeal-poseの向きを本体と遮蔽マスクで共有。本体・近くの現役寝床・観察中の小花に重なる木と茂みを局所透過し、周囲の画素を保持。花の後描き他株・種と主役・寝床を優先し、対象ごとに遮蔽強度を計算。寝床も接地位置で前後に並べる。実地図480×360/320×240と外縁を共通原点(24,44)へ描き、Canvas全体528×410/368×290と表示基準384×288/256×192を分離する。worldBoundsへ実地図の原点と寸法を返す。遮蔽用Canvas最大2枚は拡大した寸法で再利用し、水面の模様・核の固定順位・形状キャッシュは実地図1枚分のまま。全セルの正規化した元Number水量が同じ間だけ水面マスクと横区間を再利用し、色と波紋は毎回描く |
| src/rendering/pikarin.js | 指定の基本三面PNGを実測範囲で切り出し、44×44pxのCanvasに本体高さ40px・アンカー(22,42)で顔差分をキャッシュ。左反転、歩行・睡眠・寄り道・水滴払い、実進捗による落ち葉の採取/集積と寝床材料の採取/組み込み姿勢、正味回復する日光浴の受光姿勢と曇雨の光粒、実際に持つ材料の表示 |
| src/rendering/motion.js | 実際の前後位置から描画位置を補間し、区間の進行方向を返す。再開・中断時のリセットと動き低減。世界の状態や乱数は変更しない |
| src/rendering/bush-flowers.js | 茂みの既存段階・進行度・成長・健全さ・固定shapeから、花位置ごとのつぼみ/開花/花後/種房の形を純粋に導出。描画時刻や乱数に依存せず、状態・保存を変更しない |
| src/rendering/viewport.js | 表示基準の寸法から画面全体を埋める整数倍率を求め、外縁を含むCanvas寸法内で主役を追うカメラ位置を計算。DOMや世界の更新に依存しない |
| src/rendering/scene-layout.js | 現world/poseから既存と同じ寸法・主役boundsを求め、viewportの配置を端数を保ったCanvas可視範囲へ逆変換する。mainとrendererで共有し、DOM・世界/RNG・保存を変更しない |
| tests/unit/scene-layout.test.js | 寸法/外縁・同frame pose/丸め・四辺/部分画素・resize/旧寸法切替・無効viewportと入力不変を確認する |
| tests/visual/visible-ground.mjs | 両寸法で全景と同じ履歴の可視RGBA、同frame形状、四辺/角・水/岸/道・補間・可視外更新後の再入場・未指定/無効範囲の全景復元と世界/RNG不変を確認する |
| src/ui/observation.js | 観察画面への切り替え、季節・時刻と共有poseに沿った行動の文字、同じ行動文によるCanvasの読み上げ説明、保存失敗など異常時の通知。日記は画面に出さず世界側で記録を継続 |
| src/ui/narrative.js | 行動・目的・現在地の事実と任意の歩行poseから短い観察文を作る。寄り道の対象、旧居材の回収・材料運搬・補修・水滴払い、共有する受光状態から天候に合う日光浴の文言を表示。DOMや生成AIに依存しない |
| src/ui/styles.css | 初期設定と余白なしの観察画面、背景や枠のない薄い文字、画面幅・高さへの対応 |
| src/persistence/storage.js | 保存v1/計算39の構造/値域/経路/版、gatherTargetと全セルlitter=0を検証。旧1〜38を旧規則で検証し、中立補完後に実在した地上葉だけ同地点の土へ還元、廃止計画だけ解除。屋根38・運搬葉・枝/植物・乱数・原文と主/予備保護を維持。旧1〜3の架空葉を補わず、破損/未来版を消去で救済しない。各版の契約は仕様書第8節 |
| src/simulation/tree-spacing.js | 成長・保存枝端・健全さから局所占有を純粋に導出し、若木の今後の上限/伸長率・枝予算・発芽の空間と踏圧を判断。永続状態/乱数なし |
| src/character/plant-leaves.js | 木/茂みの採れる実葉量、6セル内の植物と四隣の足場候補、同ID/座標・隣接/残量の再確認、0.16の有限採取と健全さ下限、特徴継承と対象への向き |
| tests/unit/tree-spacing.test.js | 密集/孤立・空間回復後の再成長・成木/枝保持・枝張り/衰弱・入力不変・発芽/道・旧38と草被覆廃止 |
| tests/unit/plant-leaves.test.js | 地上葉0と直接土還元、木/茂みの実葉量と一束の一致、有限採取・下限・隣接/消失/中断・特徴継承・実採葉/運搬 |
| tests/integration/garden-clearings-save.test.js | 旧38の地上葉還元/葉寄せ解除/運搬葉/屋根保持、植物採葉の途中再開・対象消失・破損/未知版保護 |
| tests/integration/retired-leaves-save.test.js | 旧落葉7試験の統合先。旧9/16/17/25/28/31/33の主/予備・原文・全状態、計画解除と葉/枝/実運搬保持、各工程の再開、地面/花/枝/経路の破損と未来版保護 |
| tests/visual/garden-clearings.mjs | 通常/compactの輪郭差・非対称枝・実/幹/影/遮蔽・地上葉なし・採葉4方向・本体保持・再描画/再開・整数/世界RNG不変 |
| tests/visual/garden-clearings-check.mjs | 専用Chromeと旧新自然保存の描画を実行し、test-results/garden-clearings/visualへ記録 |
| tests/visual/garden-clearings-ui.mjs | 実UI2寸法の新規開始/自動保存/全状態再開と旧38移行/葉0/屋根/原文予備保持 |
| tests/visual/plant-leaf-gathering.mjs | 木/茂み×4方向の実採葉・運搬・寝床への組込み・完了を通常/compactで描き、保存再開と世界不変を確認 |
| tests/unit/tree-structure.test.js | 中立互換、光/水分・他木競合、実伐採後の方向差、有限な伸長と消耗、倒木継承と材料収支を確認 |
| tests/integration/tree-structure-save.test.js | 旧26の状態/原文、厳密な枝検証、破損/未来版保護、分枝/伐採/運搬/風化途中の保存再開を確認 |
| tests/unit/tree-litter.test.js | 中立時の旧全状態、異方向の落葉位置と名目量・小枝不変、微小伸長と有限範囲、水際/端の除外と既存落葉保持、飽和による実保持量の差を確認 |
| tests/visual/tree-branch-visibility.mjs | 微小枝でも本体/寝床/観察花の多重透過を変えない6配置、倒木の微小/満長/風化/保存再開を両寸法で確認。同じ世界/木/枝配列で9状態×両寸法を変えて戻し、前回の形が残らないことを新rendererの安定画素と比較 |
| tests/unit/ | 固定時計、局所循環、植物更新、経験・忘却・日陰変化による通い先変更、保存の境界・移行・失敗テスト、位置補間と観察文 |
| tests/unit/nest-salvage.test.js | 旧居の有限な採取・往復・組込み、採取元分離、生活中断・空腹の見積り、認知範囲・実経路・風化と消失を確認 |
| tests/integration/nest-salvage-save.test.js | 旧21の主/予備・原文と採集計画を保持し、旧居回収の各途中状態と中断前後の保存再開・破損保護を確認 |
| tests/unit/nest-view.test.js | 北2/左右5への実歩行・向き・20tick、認知/寄り道範囲・地図端・迂回、植物のある足場・水面化・生活優先・決定性を確認 |
| tests/unit/nest-work.test.js | 北の縁への実歩行と材料移送、代替・中断・満量・旧中心作業を確認 |
| tests/integration/nest-work-save.test.js | 旧27の枝と全状態/原文保持、中心計画の継続、北側運搬/作業の再開を確認 |
| tests/integration/nest-view-save.test.js | 旧19の主/予備・原文・全状態と旧隣接計画の継続、新計画の6途中状態・中断前後の再開、破損/未来版の保護を確認 |
| tests/unit/leaf-drift.test.js | 四方向の内部/外部の有限収支、一段/満杯受容量、陸水/行端、乾湿/雨/草/影、参照純粋性、旧33を保ち34だけ呼ぶ環境統合を6件確認 |
| tests/unit/garden.test.js | 花の生育条件と休眠・種の上限、季節境界、雨の蓄積と乾燥、材料と寝床の風化 |
| tests/unit/deadwood.test.js | 元の形の保持、乾湿/寒暖と有限消失、微量・材料上限・死亡順の整理、実枯死と残果/RNG順、水分更新との順序、同根の発芽・経路・日陰、旧サイズ互換を確認 |
| tests/unit/flower-leaf-cover.test.js | 薄葉の旧結果と最大30%の適性低下、冬/夜と春の再開、実採取・有限な分解後の条件回復、実在親による定着と件数上限 |
| tests/unit/flower-renewal.test.js | 花の根の蓄え、冬と一時的悪条件からの回復、不適地の消耗・枯死・落葉還元、上限からの再定着と種類別の土地適性、追加状態の決定的補完 |
| tests/unit/bush-observation.test.js | 茂みの認知6セル・生育条件・立ち位置4セル以内・株ごとの乱数、実歩行と20tick観察、生活優先・消失と共有立ち位置での再選択 |
| tests/unit/bushes.test.js | 茂みの決定的初期化・配置不足、条件別成長/開花・小株の成熟待ち、冬/短期踏圧からの回復と長期消耗、散種・上限での同更新内再定着、形固定・無条件補充禁止、落葉・被覆・木との空間競合 |
| tests/unit/bush-litter.test.js | 葉量の減少・回復・一定条件・枯死の収支、固定shapeによる南縁の落下先と水際/地図端、既存根元材料の保持、上限・乱数不変、実分解と土への還元 |
| tests/unit/expansion.test.js | 旧状態/参照/排水特性の保持、固定hash・追加草地・岸・接続、二重拡張と異常時の原状保持、境界を渡る実際の運搬/食事/発芽、花と茂みの自然定着 |
| tests/unit/puddle-paths.test.js | 乾燥・浅い水・混在・一様な水量の経路、局所6/7セルの境界と視界外の不変、唯一の濡れた通路・目的地、実歩行の草/踏圧/足跡、決定性と凍結入力・乱数不変 |
| tests/unit/homes.test.js | 局所的な濡れ経験、視界・候補・自身の一歩の境界、実歩行と定着32tick、生活優先・視界外変化の再観測、旧居の材料収支・上限・再利用・風化と決定性 |
| tests/unit/viewport.test.js | 通常/compact×5画面サイズの倍率と見えるセル数、外縁込みCanvasの四隅の全身表示と画面に空白を出さない配置 |
| tests/visual/world-edge.mjs | 通常/compactの端・方向・作業姿勢・補間を独立した実素材の不透明画素と66条件で照合し、四隅の満材寝床8条件、夜雨、共通原点とworldBounds、世界/RNG不変・再描画・整数・遮蔽Canvas再利用を確認する。配置は制御条件で、自然な端行動の発生とは区別する。実施結果は仕様書第13節参照 |
| tests/unit/shelter-pose.test.js | 雨宿りの時間/濡れ境界、対象の実在・優先側と旧最寄りへの代替・消失、候補なし、歩行や他行動での無効化、保存再開・行動文一致と世界不変 |
| tests/unit/meal-pose.test.js | 食事の適用境界と四方向、連続陸地/岸/端/同点、凍結入力・環境時刻の安定、保存再開と別世界、実24tickの消費・種・全状態不変を5件で確認 |
| tests/visual/meal-pose.mjs | browser-checkの食事回帰1項目。通常/compactの横顔・手元の実・咀嚼・前景マスク、最後の一歩と再開/動き低減、未対象の旧表示と世界不変を確認。正式の実施結果は仕様書第13節参照 |
| tests/unit/sunbath-pose.test.js | 晴曇雨・日陰・上限・丸め境界の受光判定を実際の身体更新と照合。季節の日照、到着・学習後・保存再開・表示参照を挟んだ世界不変と行動文を確認 |
| tests/unit/sunbath-recheck.test.js | 日光浴中の回復停止からの実再選択、暗所/到達不能での計画保持、正味増分と生活条件の境界を確認 |
| tests/integration/sunbath-recheck-save.test.js | 旧20の原文/全状態保持と、再判定前・歩行中・到着後の保存再開を確認 |
| tests/unit/bush-flowers.test.js | 茂みの実段階境界の位置数、花形の単調進行・0/1輪・上限、固定shape・凍結世界不変、途中保存/表示参照の進行一致、寒さ・暗さでの停止と再開を確認 |
| tests/unit/garden-behavior.test.js | 材料の実採集・運搬・補修と生活優先、足元の空き/上限・水隔て・返却3経路と二重還元防止、対象消失時の寄り道終了、仕草途中の保存再開、実通行の足跡、寝床の回復 |
| tests/integration/ | 保存再開・固定tick再現性と検証用メモリ保存領域 |
| tests/integration/deadwood-save.test.js | 旧13主/予備の全状態・原文・初回予備、旧1〜13の未知フィールド初期化、倒木の件数・量・ID/座標と同根の後代、生成/風化/消失途中の再開一致、破損/未来版保護 |
| tests/integration/deadwood-material.test.js | 倒木だけの制御条件で実風化から小枝が蓄積し、実際に採集・運搬・寝床補修へつながることを確認。自然な利用頻度の証拠とは分ける |
| tests/integration/map-expansion-save.test.js | 旧版6の主/予備移行と全状態・原文保持、旧/新の寸法不正と未来版の保護、接続不能・再拡張防止、追加領域を使う途中再開一致 |
| tests/unit/trampled-rain.test.js | 雨の踏圧応答、未通行・無雨・上限・水域・旧領域の水収支と既存経路/乱数の保持 |
| tests/integration/local-material-return-save.test.js | 版12の主/予備移行で運搬中の全状態・原文・初回予備を保持、採取前から返却直後の保存再開一致、破損12/未来版保護 |
| tests/integration/trampled-rain-save.test.js | 版11の主/予備移行で全状態・原文・計画済み経路を保持、過去の雨水非補完、雨/乾燥途中の保存再開と破損/未来版保護 |
| tests/integration/puddle-paths-save.test.js | 版10の主/予備移行で全状態・原文と計画済み経路を保持、実際の旧経路の通行、新しい迂回途中の保存再開と乾燥時の経路維持、水量/経路の破損と未来版の保護 |
| tests/integration/bush-observation-save.test.js | 版8の濡れ経験・旧居・移転を含む全状態と原文保持、bush種別の版境界、歩行/観察/中断途中と移転31→32tickの再開一致、破損/未来版保護 |
| tests/integration/nest-relocation-save.test.js | 版7の主/予備移行と旧状態・原文保持、旧版の未知履歴補完、新状態の破損・上限と未来版保護、移転道中・定着31→32tick・濡れ経験・風化・再利用からの再開一致 |
| tests/integration/legacy-world.js | 移行後の旧座標領域を切り出し、旧フィールド保持を厳密に比較する共通ヘルパー |
| tests/integration/garden-save.test.js | 版3保存の既存状態保持と決定的移行、追加状態の破損拒否、材料運搬・補修・寄り道・水滴払いの途中再開一致 |
| tests/integration/flower-renewal-save.test.js | 版4の花・雨・材料・経路を保持した現行版への移行と旧原文の予備保持、根の蓄え・枯死集計の破損/未来版保護、衰弱・枯死・再定着途中の保存再開一致 |
| tests/integration/bushes-save.test.js | 版5の主/予備移行と旧フィールド・原文保持、茂みの全段階・0/1境界・uint32形・空配列、破損した件数/ID/座標/状態/統計と未来版の保護、成長・開花・散種・衰弱途中の保存再開一致 |
| tests/integration/bush-environment.test.js | 茂みの被覆による下草の抑制、木の発芽との競合と茂み消失後の回復、木陰・地形・通行可能性の保持 |
| tests/longrun/stability.test.js | 20シード×3気候×30日の状態範囲・木/種/花の上限・生活継続確認 |
| tests/longrun/renewal.test.js | 3条件×240日の植物更新・食事継続と後半の発芽・開花を確認。花は新株と残存、または毎環境更新の同じ上限株・正の蓄え・実播種機会の上限占有を区別。観測判定の軽い3試験を含む。期間全体の花の枯死と茂みの存続・上限・開花・散種・子株の残存も確認。PIKARIN_LONG_DAYSで960日等へ延長可能 |
| tests/visual/nest-relocation.mjs | 通常/compactで現役寝床と旧居の高さ、材料量・風化による固定位置の消失、世界/乱数不変・整数座標・再描画一致、移転姿勢と行動文・多重遮蔽を確認。browser-checkから呼ぶ |
| tests/visual/deadwood.mjs | 通常/compactの固定形・成長/残量・消失、同根の新芽・生木/主役重なり、岸/端の描画範囲、整数・世界/RNG不変・再描画/保存再開とCanvas再利用を調べる。browser-checkから呼ぶ |
| tests/unit/leaf-piles.test.js | 葉の有限な採取・実運搬・集積、近い浅い足場、身体優先と局所返却、即逆送の防止を確認 |
| tests/unit/leaf-cover.test.js | 葉の少量域・厚い被覆への遅れた応答、実分解/採取後の回復、局所性と水域除外 |
| tests/unit/nest-enrichment.test.js | 寝床への複数回の実組み込み・新旧容量境界・満杯と生活優先の返却・大きな旧居の再利用と局所還元・睡眠回復上限 |
| tests/unit/nest-furnishing.test.js | 部位の有限配分、睡眠ごとにふくらみが落ちても全種を作る選択順、手入れ/飾りの回収、異なる風化・旧居移転/回収・快適さ上限 |
| tests/unit/nest-care.test.js | 近隣・余裕・到達可能性・間隔、実歩行から24tickの作業、全7工程と文言、生活/雨/夜/材料/足場による中断、寝床での実睡眠 |
| tests/support/nest-furnishing-fixtures.js | 自然発生頻度と区別する、材料と身体に余裕のある改装の制御世界と実作業の共通ヘルパー |
| tests/integration/nest-furnishing-save.test.js | 旧36の全状態/経路/原文/予備を保持する中立移行、新状態の破損拒否、全工程の途中/歩行/完了/完了後の保存再開一致 |
| tests/visual/nest-furnishing.mjs | 通常/compactの部位・仕上がり・実工程・寝姿・旧居・端・遮蔽、原形/世界/RNG保持と保存再開画素を確認する。結果は仕様書第13節 |
| tests/integration/nest-enrichment-save.test.js | 旧18の主/予備と全状態保持・新容量の作業途中と移転再開・旧版の過量拒否・破損/未来版保護 |
| tests/visual/nest-enrichment.mjs | 葉/枝の各量から育つ低い寝床・材料種別の独立性・減量/再建の画素復元・睡眠/作業画像・保存再開を通常/compactで比較 |
| tests/visual/nest-work.mjs | 葉/枝の実採取・運搬・組み込みと中断、全作業tickの本体原形と束の下降・実所持、保存再開、通常/compact・端・植物遮蔽とCanvas再利用を確認する。単独本体の抽出でも所持状態を保つ |
| tests/visual/leaf-piles.mjs | 実採取・運搬・集積と量に応じた小山を通常/compactで描く。四方向の本体単独で作業進捗・原形保持・葉束下降・移動補間・終了と再描画を検査する。葉束・文言・再開・世界不変・端と整数描画に加え、材料0との実画素差から一束ずつ採る量列の面積減少・厚み・固定した裾・外接範囲を検査し、量の増減の往復と0への復元を確認する。制御した葉量/姿勢の列と実経過を区別する |
| tests/unit/flower-view.test.js | 小花の北1/左右3への実歩行・向き・5セル認知・足場・同じIDの継続と対象消失/生活優先を確認 |
| tests/integration/flower-view-save.test.js | 旧15の横/南の計画と原文保持、ID0/無対象/消失ID、晴雨の途中再開、破損/未来版を確認 |
| tests/visual/flower-view.mjs | つぼみ/開花×北/左右への実歩行・観察・完了を通常/compactで描き、対象ID・花の寄与・44pxの本体・保存再開・実UIを確認。配置診断と自然画像を区別し、browser-checkから呼ぶ |
| tests/visual/flower-focus.mjs | 到着した小花の局所透過と実花外の保持、主役/寝床/後描き他株/種の重複優先、無効条件と解除、保存再開・世界不変・整数・2Canvas再利用を確認 |
| tests/unit/rain-inspection.test.js | 雨宿り後の開始条件・実際の短い経路・木陰の迂回・対象変化・身体と濡れによる中断、観察/雨宿り復帰と途中再開を確認 |
| tests/integration/rain-inspection-save.test.js | 旧14主/予備と原文・非ID順の倒木・経路を保持する移行、休息/歩行/到着/観察/中断の再開、破損14/未来版の保護を確認 |
| tests/visual/rain-inspection.mjs | 通常/compactの近場への観察と木陰の迂回を実tickで進め、出発・到着・観察・雨宿り復帰の描画、行動文・再開・世界不変を確認。自然な時系列画像は別証跡として扱い、browser-checkから呼ぶ |
| tests/visual/tree-decline.mjs | 健全さを直接設定した通常/compact×四季の葉・影の縮小と回復、小木と微小境界、実の有無と幹への接続・揺れ、端/岸・多重遮蔽、整数・世界/RNG不変・再描画/保存再開・Canvas2枚再利用を調べる。自然な衰弱の時間列と区別し、browser-checkから呼ぶ |
| tests/visual/bush-observation.mjs | 通常/compactの茂みへの実歩行・向き・20tick完了・保存再開・消失と行動文、株と主役の実画素保持・描画前後の世界不変を確認 |
| tests/visual/bush-growth.mjs | 通常/compact×四季の根元・小葉・枝・葉塊と衰弱、成長境界、保存再開・世界/乱数不変、主役との前後・局所透過とCanvas再利用を実画素で確認。browser-checkから呼ぶ |
| tests/visual/bush-litter.mjs | 木と既存材料を除いた制御条件で、実際の葉量減少から地面の落葉・採集・運搬・補修まで進め、通常/compactの6段階・材料の画素と行動文・世界不変を確認 |
| tests/visual/sunbath-expression.mjs | 通常/compact×晴曇雨×四方向の受光姿勢と本体保持、光粒の暖色・水平収束・終端縮小、文言・実回復条件・補間歩行・植物遮蔽・整数・世界不変・Canvas再利用、実UIの動き低減と保存再開を確認。粒自体の前景重複はnormalで確認し、compactはこの配置の重複なしと実粒表示/本体保持を確認 |
| tests/visual/nest-visibility.mjs | 現役寝床の前後/同値深度、材料0.48/2.4、近接と離脱、北2/左右5の到着中だけの透過と解除・保存再開、主役不在・旧居/候補の非強調、実画素外と本体の保持、多重遮蔽・世界/pose不変・Canvas2枚再利用を画像で確認 |
| tests/visual/puddle-paths.mjs | 水量に応じた経路と実通行を通常/compactで画像確認。実歩行・踏圧、晴れ固定の庭更新による乾燥と新計画、旧計画保持、途中保存再開、世界/乱数不変・再描画一致を調べる。puddlePathsCaseとしてbrowser-checkから呼ぶ |
| tests/visual/puddle-readability.mjs | 水量を直接設定した裸地の水面を実描画から識別し、通常/compactの孤立・縦横列・岸・端角、乾燥時の縮小と消失、波紋の内包、seed/寸法/JSON復元、世界不変を確認する。自然画像と混同せず、puddleReadabilityCaseとしてbrowser-checkから呼ぶ |
| tests/visual/browser-check.mjs | PlaywrightとChromeによる隔離したブラウザ確認。余白なしの縦横画面/全画面解除/再開、主役の追従と文字のみの表示、昼夜雨/成長庭、雨の蓄積から乾燥までの形・反復模様の回帰、描画不変・整数座標・動き低減を調べる。flowerRenewalCaseは初期/24/120/240日の群落、groundMaterialsCaseは通常/compact×四季×材料種類と量の表示・採集地点・蓄積/消失・配置不変、canopyVisibilityCaseは本体外の樹冠保持・多重遮蔽・四方向・四季・仕草・前後/同値奥行き・描画用Canvas再利用、bushesCaseは茂みの成長・健全さ・段階・四季と木との多重遮蔽、rainShelterCaseは雨宿りの時間列・共有姿勢と文言・再開・遮蔽・動き低減、widerMapCaseは拡張前後の倍率・表示範囲・旧領域画素・四隅と描画用Canvasの再利用を確認し、PNGと結果を出力 |

ローカル保存はリポジトリ内に書かず、ブラウザの同一オリジンのlocalStorageに置く。`test-results/browser/` の検証用依存、`test-results/visual/` のスクリーンショット・結果、その他の `test-results/`、ログ、キャッシュは .gitignore 対象。配布ビルド・公開・クラウド同期は未実装。検証コードの存在と検証の通過は区別し、実施結果は[仕様書の開発状況](SPECIFICATION.md#13-開発状況)を参照する。

v0.21の未採用の被覆試案は `test-results/bush-flower-audit/unadopted-candidate/` に計算・保存・テスト・途中文書を保管する。関連する自然比較・制御画像・検証根拠も同audit配下に置き、いずれもGit管理外・製品から未参照とする。その試験専用の版11は、今回の経路規則の版11とは別の試作であり、検証資料を混同しない。v0.22の花の描画では生態・保存版10を維持した。v0.23の自然な生活・経路・保存比較は `test-results/life-pattern-audit/` に置き、採否と最終確認結果は仕様書へ記録する。

v0.27の第一試案は `test-results/path-retention-audit/`、採用した雨加算だけの試案は `test-results/path-retention-rain-only-audit/` に凍結ソース・自然比較・局所/長期結果を置く。後者の `wet-relocation-diagnosis/` は新規多雨240日の移転、`wet-existing-extension/` は既存144日からの継続、`visual-relocation/` は自然な新旧寝床の画像、`product12-verification/` は正式版12への移行と試作との一致確認。いずれもGit管理外で製品から参照しない。試作内の版11と正式保存版12を区別し、採否・検証範囲は仕様書へ記録する。

v0.28の材料返却は `test-results/material-return-audit/` に旧12/正式13の凍結ソース・自然24日比較・制御再現・画像・試験結果を置く。自然発生と制御条件、実画面と主役を外した診断画像を区別し、製品から参照しない。

v0.29の倒木は `test-results/tree-remains-audit/` に旧13の凍結ソース・自然な枯死前後と候補の経過・画像比較を、`test-results/deadwood-save-audit/` に実13保存の主/予備移行・原文保持と途中再開の証跡を置く。自然3気候の24日と、材料採集まで進めた制御条件を分け、自然な材料利用の増加は未立証として扱う。全体の採否・長期/画像確認の進捗と結果は仕様書へ記録し、監査データを製品から参照しない。

## 将来用のパス

次のパスには現在ファイルがない。Gitは空ディレクトリを追跡しないため、作業コピーに存在するとは限らない。必要なファイルを追加する段階で作成する。

| パス | 予定する用途と現在の状態 |
|---|---|
| assets/prepared/ | 整備済み派生画像の保存先。現在の描画用Canvasはブラウザ内だけに保持し、派生PNGは出力しない |

## 読む順序

[README.md](README.md) → [SPECIFICATION.md](SPECIFICATION.md) → [ASSET_SPECIFICATION.md](ASSET_SPECIFICATION.md)。開発前には [AGENTS.md](AGENTS.md) も読む。
