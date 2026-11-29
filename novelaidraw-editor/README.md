# novelaidraw-editor

`novelaidraw` の人物相関図・家系図・間取り図 DSL をブラウザ上で編集し、リアルタイムで SVG プレビュー・ズーム／パン確認・SVG／PNG 保存が行える **Web ライブプレビューエディター** です。

* 🎨 **[公開サイトを開く (GitHub Pages)](https://mituha.github.io/novelaidraw/)**
* 📚 **[公式ドキュメントポータル](https://mituha.github.io/novelaidraw/docs/)**
* 📖 **[DSL 記法マニュアル](https://mituha.github.io/novelaidraw/docs/manual/01_DSL記法マニュアル.html)**
* 🔗 **[GitHub リポジトリ](https://github.com/mituha/novelaidraw)**

---

## 画面プレビュー

### 人物相関図モード
![Webエディター（人物相関図）](../docs/manual/images/03_Webエディター_人物相関図.png)

### 家系図モード
![Webエディター（家系図）](../docs/manual/images/04_Webエディター_家系図.png)

### 間取り図モード（常時表示チートシート・ズームバー）
![Webエディター（間取り図とチートシート）](../docs/manual/images/13_Webエディター_文法チートシート.png)

---

## 主な機能

* **3図種サンプル切替**：「人物相関図」「家系図」「間取り図（現場）」のサンプルプリセット切り替え
* **リアルタイム編集と日本語エラー表示 SVG**：入力変更に追従し、文法ミス時は原因・行/列ポインタ・修正ヒントを図示
* **図種自動追従の常時表示文法チートシート**：現在編集中の図種に応じてスニペットや英字定数チップ（日本語ツールチップ付き）を表示し、1 クリックでカーソル位置へ挿入
* **快適インデント補助**：`<textarea>` での `Tab` / `Shift+Tab` / `Enter` 字下げ・`}` 自動戻し（`Ctrl+Z` / IME 変換保護）
* **テーマ切り替え**：DSL 指定追従 / `dark` / `light` / `sepia`
* **プレビューのズーム／パン操作**：マウスホイール・ドラッグ移動・タッチピンチ・ダブルクリック全体表示・プレビュー上部の操作バー（`−` / `100%` リセット / `+` / `全体表示`）
* **SVG・PNG 書き出し**：SVG クリップボードコピー、`.svg` 保存、2x 高解像度 `.png` 保存（文法エラー時は誤保存防止のため自動無効化）

---

## 開発用の起動・コンパイル方法

```bash
# 依存パッケージのビルド（初回またはコア/React更新時）
npm run build -w novelaidraw
npm run build -w novelaidraw-react

# ローカル開発サーバーの起動
npm run dev -w novelaidraw-editor

# 本番ビルド（dist/ へ静的ファイル出力、GitHub Pages 対応）
npm run build -w novelaidraw-editor

# 本番ビルド結果のローカルプレビュー
npm run preview -w novelaidraw-editor
```
