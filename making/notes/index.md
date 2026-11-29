# `novelaidraw` メイキング連載記事 目次

小説執筆エディター `novelaide` 向けの人物相関図・家系図描画ライブラリ **`novelaidraw`** の設計・開発プロセスを記録した連載記事の一覧です。

## 連載一覧

* [第1回：小説向けの人物相関図・家系図ライブラリ `novelaidraw` の構想と技術選定](./01_novelaidraw構想と基本設計.md)
  - 既存の Mermaid / D2 の課題整理、Langium + ELKjs 採用理由、npm workspaces によるリポジトリ設計と DSL 仕様策定。
* [第2回：Langium × ELKjs で人物相関図・家系図を描画するコアエンジンと Web エディターの最小構築](./02_LangiumとELKjsによるコア実装とWebエディター構築.md)
  - LL(1) 衝突を避ける Langium 文法設計、家系図の世代推論と婚姻二重線レンダリング、スプライン曲線化、`novelaidraw-react`・`novelaidraw-editor`・`novelaidraw-cli` の構築。
* [第3回：GitHub Pages での Web エディターとドキュメントの統合公開](./03_GitHubPagesでのWebエディターとドキュメント統合公開.md)
  - パターン A-2（`/` に Web エディター直結、`/docs/` にドキュメント併設）の採用、Jekyll 動的マージと Vite SPA 統合ワークフローの構築。
* [第4回：npm パッケージ公開準備と各パッケージ README の整備](./04_npmパッケージ公開準備と各パッケージREADMEの整備.md)
  - 公開 3 パッケージの `package.json` メタデータ規格、`README.md` 整備、`npm publish --dry-run` による警告解消と登録手順。
* [第5回：ミステリー小説向けの間取り図（`floor`）と人物配置・共通吹き出し（`note`）の実装](./05_ミステリー小説向け間取り図と人物配置機能の実装.md)
  - ASCII アートを使わない直交グリッド＆9方位自動配置、ドアの開閉アーク・施錠記号、外積による描画向き判定、共通 `note` 吹き出しとスクリーンショット視覚検証によるレイアウト改善。
* [第6回：小説執筆者向けの DSL 改善ロードマップと、一目でわかる文法エラー表示の実装](./06_小説執筆者向けDSL改善と分かりやすい文法エラー表示.md)
  - 執筆者向け改善 Phase 1〜6 ロードマップの策定、日本語エラー＆ヒント整形、行番号・`^` ポインタ付きエラー表示用 SVG と診断 API（`validate` / `renderResult`）の実装。

## 関連ドキュメント

* [基本設計仕様書](../../docs/dev/01_novelaidraw基本設計仕様.md)
* [GitHub Pages 公開仕様書（パターン A-2）](../../docs/dev/02_GitHubPages公開仕様.md)
* [npm パッケージ公開・運用仕様書](../../docs/dev/03_npmパッケージ公開・運用仕様.md)
* [間取り図および人物配置機能仕様書](../../docs/dev/04_間取り図および人物配置機能仕様.md)
* [小説執筆者向け DSL 改善計画・エラー表示仕様書](../../docs/dev/05_小説執筆者向けDSL改善計画とエラー表示仕様.md)
* [DSL 記法マニュアル](../../docs/manual/01_DSL記法マニュアル.md)
