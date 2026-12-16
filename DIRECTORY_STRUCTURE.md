# ディレクトリと責務

アプリはビルド不要のJavaScriptモジュールで構成する。入口は [index.html](index.html)。[main.js](src/main.js) が初期設定、世界の生成または復元、固定刻みの更新、描画、自動保存を接続する。

| パス | 担当 |
|---|---|
| [src/core/](src/core/) | 共通設定、時計、シード付き乱数 |
| [src/simulation/](src/simulation/) | 世界の生成・更新順序、地形・水・植物・来訪生物・寝床の状態 |
| [src/character/](src/character/) | 身体・記憶に基づく行動選択、移動、採食、採集、寝床での作業、交流と模倣、余暇の集計 |
| [src/progression/](src/progression/) | 手入れの予告・予約・実行、能力と自動化、固定小数点の収支、種箱・交配・継承、追加状態の検証 |
| [src/records/](src/records/) | 世界の出来事を受けて開花・受粉・共同作業の実績を確定し、報酬・希望・季節の記録に反映 |
| [src/rendering/](src/rendering/) | 地面と生物のCanvas描画、スプライト合成、移動補間、カメラと座標変換、季節の光 |
| [src/ui/](src/ui/) | 初期設定・観察・庭の操作、発見と字幕、思い出帳、写真の撮影、保存管理画面、スタイル |
| [src/persistence/](src/persistence/) | 世界の検証、IndexedDBの主保存・予備と写真、旧保存の移行、更新権、不在報酬の支給、書き出し・復元・削除 |
| [assets/](assets/) | ぴかりんの原稿と原参考画像。[素材仕様](ASSET_SPECIFICATION.md)に用途と寸法を記載 |
| [scripts/serve.mjs](scripts/serve.mjs) | 開発用HTTPサーバー。入口・ソース・素材を配信 |
| [tests/](tests/) | 単体（unit）、保存・再開などの統合（integration）、長期進行（longrun）、ブラウザ描画（visual）、共通の試験補助（support） |

ブラウザ試験の依存パッケージ・画像・ログはGit管理外の `test-results/` に置く。
