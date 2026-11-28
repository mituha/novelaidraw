# novelaidraw-editor

`novelaidraw` の人物相関図・家系図 DSL をブラウザ上で編集し、リアルタイムで SVG プレビューおよび保存が行える **Web ライブプレビューエディター** です。

* **公開サイト（GitHub Pages）**: https://mituha.github.io/novelaidraw/
* **公式ドキュメント**: https://mituha.github.io/novelaidraw/docs/
* **GitHub リポジトリ**: https://github.com/mituha/novelaidraw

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
