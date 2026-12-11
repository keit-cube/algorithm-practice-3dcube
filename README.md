# Cube Practice

ブラウザで2×2×2／3×3×3の手順練習を行うWebアプリです。

## 使用ライブラリ

3D表示には公式配布の **cubing.js / TwistyPlayer** を使用し、アルゴリズムの解析と2×2・3×3の完成判定にも同ライブラリの `Alg` と `KPuzzle` を使用します。独自のキューブ回転・状態計算は使用しません。

- 公式サイト: https://js.cubing.net/cubing/
- TwistyPlayer: https://js.cubing.net/cubing/twisty/
- 配布元: https://cdn.cubing.net/v0/js/cubing/twisty
- ライセンス: MPL-2.0 OR GPL-3.0-or-later（cubing.jsをライブラリとして利用）

このアプリは公式CDNからES moduleとして読み込みます。独自のCSS 3Dキューブ描画・回転シミュレーターは使用していません。

## ファイル

- `index.html`: アプリ画面とService Workerの起動処理
- `cube-app.js`: 手順管理、ボタン操作（cubing.jsのアルゴリズム更新）、状態判定（cubing.js KPuzzle）
- `service-worker.js`: アプリ本体とcubing.js CDNリソースのキャッシュ
- `manifest.webmanifest`: PWA設定
- `algorithm_import_template.csv`: CSVインポート見本

## GitHub Pagesへの配置

5ファイルをすべてリポジトリ直下（root）にアップロードしてください。既存ファイルは同名のものを置き換えます。

```text
repository root/
  index.html
  cube-app.js
  service-worker.js
  manifest.webmanifest
  algorithm_import_template.csv
```

GitHub Pagesを `main` / `/ (root)` に設定します。

## オフライン利用

初回はインターネット接続した状態でGitHub Pagesを開いてください。ページ起動時はアプリ本体を先に読み込み、Service Workerの登録は並行して行います。Service Workerの登録・キャッシュに失敗しても、オンライン時のアプリ起動が止まらない構成です。cubing.jsの `twisty`・`alg`・`puzzles` モジュールは公式CDNから読み込みます。CDNから取得したモジュールと関連リソースはService Workerがキャッシュします。

初回表示後、オンラインのまま3D表示・モード切り替えを行い、もう一度再読み込みしてください。その後にオフライン試験してください。CDNの依存モジュールは実際に取得されたものがキャッシュ対象になります。

`file://` でHTMLを直接開く方法には対応していません。GitHub PagesなどHTTPSのURLから利用してください。

## 操作

- 2×2×2 / 3×3×3を切り替え
- 登録済み解法の逆手順で練習開始状態を作成
- U / D / R / L / F / B の通常・逆回転・180度回転ボタン
- 操作履歴、1手戻す、リセット
- 手順追加、JSON / CSVの一括インポート、JSONエクスポート
- 手順はブラウザのlocalStorageに保存

## CSV形式

```csv
name,category,algorithm,puzzle
"OLL Sune",OLL,"R U R' U R U2 R'",3x3x3
"2x2 Sune",OLL,"R U R' U R U2 R'",2x2x2
```

`puzzle` は `3x3x3` または `2x2x2` を指定します。100件以上の読み込みに対応しています。

## 注意

- 手順の登録データは利用中のブラウザ内に保存されます。他の端末とは自動同期されません。
- cubing.jsは公式CDNから提供されます。初回ロードにはインターネット接続が必要です。
- cubing.jsのAPI・ライセンスの最新情報は公式資料を確認してください。
