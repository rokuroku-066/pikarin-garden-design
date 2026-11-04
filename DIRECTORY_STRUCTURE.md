# ディレクトリ構成

作成日: 2026-11-04 / 状態: 実装前

pikarin-garden-design/ をルートとする。実ファイルは仕様文書3点、AGENTS.md、画像5点の合計9点。加えて、将来用の空ディレクトリを収録する。

## 収録済みのファイル

| パス（ルートからの相対パス） | 内容 |
|---|---|
| AGENTS.md | このプロジェクトで作業するエージェント向けの指針。現在は実装しない |
| SPECIFICATION.md | 要件、シミュレーションと描画の設計案、保存、確認シナリオ |
| ASSET_SPECIFICATION.md | 素材一覧、部品の用途、外見基準、今後の整備事項 |
| DIRECTORY_STRUCTURE.md | 本書 |
| assets/pikarin/pikarin_base_views.png | 正面・右向き・背面の生成済み素材原稿 |
| assets/pikarin/pikarin_expression_parts.png | 正面・右向きの顔なし体、目・口の生成済み素材原稿 |
| assets/references/pikarin_outline.png | 輪郭付きの原参考画像 |
| assets/references/pikarin_flat.jpg | 輪郭なしの平面的な原参考画像 |
| assets/references/pikarin_volume.jpg | 体積感を参照する原参考画像 |

## 実在する空ディレクトリ

以下のフォルダにはファイルを置いていない。ZIPには空ディレクトリのエントリを含める。プレースホルダー、実行用の設定、テストコードは入れない。

| パス | 将来の責務・用途 |
|---|---|
| assets/prepared/ | 今後整備する切り出し・減色済み素材。原画像を上書きしない |
| src/core/ | 時間、乱数、識別子、共通設定 |
| src/simulation/ | 地形、植物、資源、環境の相互作用 |
| src/character/ | ぴかりんの身体状態、記憶、行動選択、移動目標 |
| src/rendering/ | 手続き的なドット描画、素材合成、演出 |
| src/ui/ | 初期設定と観察表示 |
| src/persistence/ | 保存、再開、保存形式の版管理 |
| tests/unit/ | 将来の局所ルール・境界条件の確認 |
| tests/integration/ | 将来の相互作用・保存再開の確認 |
| tests/visual/ | 将来の素材合成・描画の確認 |
| tests/longrun/ | 将来の長期挙動・停滞・増殖・再現性の確認 |

src/ と tests/ は用途の予約であり、実装を意味しない。技術選定後に必要な範囲で構成を調整できる。

## 読む順序

[AGENTS.md](AGENTS.md) → [SPECIFICATION.md](SPECIFICATION.md) → [ASSET_SPECIFICATION.md](ASSET_SPECIFICATION.md)。実装を開始する場合は、その時点のユーザー指示と暫定項目を確認する。
