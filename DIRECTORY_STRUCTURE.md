# ディレクトリ構成

更新日: 2026-11-04 / 状態: 採食分散・植物更新・シミュレーション版2への移行を実装、Git管理中

pikarin-garden-design/ をルートとする。元の仕様と画像5点を保持し、依存ライブラリなしのJavaScriptとNode.jsの配信・検証を追加した。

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
| index.html | 日本語の初期設定と観察画面 |
| package.json | 起動とNode標準テストのコマンド。依存追加なし |
| .gitignore | node_modules/、test-results/、coverage/、キャッシュ・ログ等のGit管理除外 |
| scripts/serve.mjs | 127.0.0.1での静的配信 |
| src/main.js | 素材読み込み後の起動、固定tick、可視状態、描画・UI・保存の接続 |
| src/core/config.js | 地図サイズ、時間、上限、保存/シミュレーション版、設定の正規化 |
| src/core/random.js | シードのハッシュ、状態を保持する世界用乱数 |
| src/core/clock.js | 描画間隔から固定tickへの変換。中断時間は進めない |
| src/simulation/world.js | 世界生成、固定順序の更新、観察用集計 |
| src/simulation/environment.js | 水分・草・道・種・木・実・木陰・天候。光/水/土/競合と代謝消耗による健全さ・枯死・残存実の落下種、4セル間隔の発芽 |
| src/simulation/spatial.js | 座標、到達可能性、道を考慮した経路探索 |
| src/simulation/time.js | 日・時刻・日照条件 |
| src/simulation/events.js | 上限付きの事実の日記 |
| src/character/behavior.js | 欲求、近隣観測・記憶、行動選択、移動・食事・回復。巣/採集地周辺への食事分散、木陰変化に応じた日光浴、失われた食物の近隣観測 |
| src/rendering/renderer.js | 地面・水・道・植物・寝床・天候と重なりの描画 |
| src/rendering/pikarin.js | 指定の基本三面PNGを実測範囲で切り出し、44×44pxのCanvasに本体高さ40px・アンカー(22,42)で顔差分をキャッシュ。左向きは右向きの反転 |
| src/ui/observation.js | 時刻・行動・状態・日記・保存結果の表示 |
| src/ui/styles.css | 画面構成と画面幅への対応 |
| src/persistence/storage.js | JSON v1の検証、シミュレーション版1から2への決定的移行、主保存・予備、読込と失敗処理 |
| tests/unit/ | 固定時計、局所循環、植物の衰弱/回復/更新、採食分散・記憶、保存移行・境界・失敗テスト |
| tests/integration/ | 保存再開・固定tick再現性と検証用メモリ保存領域 |
| tests/longrun/ | 20シード×3気候×30日の状態範囲・生活継続と、代表3条件×240日の植物更新確認。renewal.test.jsはPIKARIN_LONG_DAYSで960日等へ延長可能 |

ローカル保存はリポジトリ内に書かず、ブラウザの同一オリジンのlocalStorageに置く。test-results/、ログ、キャッシュは .gitignore 対象。配布ビルド・公開・クラウド同期は未実装。

## 将来用のパス

次のパスには現在ファイルがない。Gitは空ディレクトリを追跡しないため、作業コピーに存在するとは限らない。必要なファイルを追加する段階で作成する。

| パス | 予定する用途と現在の状態 |
|---|---|
| tests/visual/ | 視覚確認用テストの保存先。これまでのブラウザ目視確認は仕様書に記録済みだが、自動画像比較は未実装 |
| assets/prepared/ | 整備済み派生画像の保存先。現在の描画用Canvasはブラウザ内だけに保持し、派生PNGは出力しない |

## 読む順序

[README.md](README.md) → [SPECIFICATION.md](SPECIFICATION.md) → [ASSET_SPECIFICATION.md](ASSET_SPECIFICATION.md)。開発前には [AGENTS.md](AGENTS.md) も読む。
