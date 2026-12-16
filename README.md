# ぴかりんの箱庭

初めに庭の条件を決め、ぴかりんが歩き、食べ、植物を育む環境の中で寝床を作って暮らす様子を眺める、ブラウザ用の2Dドット絵の箱庭です。

## 起動

Node.js 24以上を使い、このフォルダーで次を実行します。アプリ本体のパッケージインストールは不要です。

```powershell
node scripts/serve.mjs
```

Chromeで [箱庭を開き](http://127.0.0.1:4173/)、初期設定を選んで「この箱庭をはじめる」を押します。標準速度では箱庭の1日が約10分です。サーバーはターミナルで `Ctrl+C` を押すと終了します。

次回は同じブラウザ・ホスト名・ポートで開くと自動で再開します。保存対象は1世界です。最初からやり直す場合は他の観察タブを閉じてから、同じオリジンの [リセット用URL](http://127.0.0.1:4173/reset) を開いてください。**確認なしで主保存と予備保存の両方を削除します。**

## 開発と検証

| 知りたいこと | 文書 |
|---|---|
| 現行のゲーム仕様、時間、対応する保存版 | [現行仕様](SPECIFICATION.md) |
| キャラクターの外見、素材の切り出しと扱い | [素材仕様](ASSET_SPECIFICATION.md) |
| 実装・試験コードの場所と責務 | [ディレクトリ構成](DIRECTORY_STRUCTURE.md) |
| 変更の進め方、検証とコミット | [開発手順](AGENTS.md) |

```powershell
npm.cmd test              # 単体・統合
npm.cmd run test:longrun  # 複数の庭の長期進行
```

ブラウザ試験にはChromeとPlaywrightを使います。初回は次の1行目でPlaywrightを試験専用フォルダーに導入します。Chromeが標準の場所にない場合は `CHROME_PATH` に実行ファイルの絶対パスを設定してください。

```powershell
npm.cmd install --prefix test-results/browser --no-save playwright
npm.cmd run test:browser
```
