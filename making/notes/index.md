# `novelaidraw` メイキング連載記事 目次

小説執筆エディター `novelaide` 向けの人物相関図・家系図描画ライブラリ **`novelaidraw`** の設計・開発プロセスを記録した連載記事の一覧です。

## 連載一覧

* [第1回：小説向けの人物相関図・家系図ライブラリ `novelaidraw` の構想と技術選定](./01_novelaidraw構想と基本設計.md)
  - 既存の Mermaid / D2 の課題整理、Langium + ELKjs 採用理由、npm workspaces によるリポジトリ設計と DSL 仕様策定。
* [第2回：Langium × ELKjs で人物相関図・家系図を描画するコアエンジンと Web エディターの最小構築](./02_LangiumとELKjsによるコア実装とWebエディター構築.md)
  - LL(1) 衝突を避ける Langium 文法設計、家系図の世代推論と婚姻二重線レンダリング、`novelaidraw-react`・`novelaidraw-editor`（GitHub Pages 対応）・`novelaidraw-cli` の構築。

## 関連ドキュメント

* [基本設計仕様書](../../docs/dev/01_novelaidraw基本設計仕様.md)
* [DSL 記法マニュアル](../../docs/manual/01_DSL記法マニュアル.md)
