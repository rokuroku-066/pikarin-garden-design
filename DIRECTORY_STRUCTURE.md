# ディレクトリと責務

アプリはビルド不要のJavaScriptモジュールで構成する。入口は [index.html](index.html)。[main.js](src/main.js) が初期設定、世界の生成または復元、固定刻みの更新、描画、自動保存を接続する。

| パス | 担当 |
|---|---|
| [src/core/](src/core/) | 共通設定、時計、シード付き乱数 |
| [src/simulation/](src/simulation/) | 世界の生成・更新順序、地形・水・植物・来訪生物・寝床の状態 |
| [src/character/](src/character/) | 身体・記憶に基づく行動選択、移動、採食、採集、寝床での作業 |
| [src/rendering/](src/rendering/) | 地面と生物のCanvas描画、スプライト合成、移動補間、追従カメラ |
| [src/ui/](src/ui/) | 初期設定・観察画面の表示、時刻・行動の字幕、スタイル |
| [src/persistence/](src/persistence/) | 保存状態の検証、主保存・予備の読み書き、リセット |
| [assets/](assets/) | ぴかりんの原稿と原参考画像。[素材仕様](ASSET_SPECIFICATION.md)に用途と寸法を記載 |
| [scripts/serve.mjs](scripts/serve.mjs) | 開発用HTTPサーバー。入口・ソース・素材を配信 |
| [tests/](tests/) | 単体（unit）、保存・再開などの統合（integration）、長期進行（longrun）、ブラウザ描画（visual）、共通の試験補助（support） |

ブラウザ試験の依存パッケージ・画像・ログはGit管理外の `test-results/` に置く。
