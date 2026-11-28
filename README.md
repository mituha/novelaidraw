# novelaidraw

小説執筆エディター `novelaide` / `novelaid-markdown` 向けの、簡易テキスト（DSL）から **人物相関図** や **家系図** などの SVG ダイアグラムを生成するライブラリ群です。

## パッケージ構成（モノレポ）

* [`novelaidraw/`](./novelaidraw/package.json) : コアライブラリ（Langium DSLパーサー + ELKjs レイアウト + Pure TS SVG出力）
* [`novelaidraw-react/`](./novelaidraw-react/package.json) : React 用コンポーネントラッパー
* [`novelaidraw-editor/`](./novelaidraw-editor/package.json) : GitHub Pages 対応の Web ライブプレビューエディター
* [`novelaidraw-cli/`](./novelaidraw-cli/package.json) : CLI 変換ラッパー

## ドキュメント

* [基本設計仕様書](./docs/dev/01_novelaidraw基本設計仕様.md)
* [DSL 記法マニュアル](./docs/manual/01_DSL記法マニュアル.md)
* [メイキング連載記事目次](./making/notes/index.md)
