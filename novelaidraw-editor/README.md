# novelaidraw-editor

`novelaidraw` の人物相関図・家系図 DSL をブラウザ上で編集し、リアルタイムで SVG プレビューおよび保存が行える **Web ライブプレビューエディター** です。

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

---

## 主な機能

* 「人物相関図」「家系図」のサンプルプリセット切り替え
* DSL のリアルタイム編集・プレビュー（構文エラー表示付き）
* テーマ切り替え（DSL 指定追従 / `dark` / `light` / `sepia`）
* 生成された SVG のクリップボードコピーおよび `.svg` ファイルダウンロード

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
