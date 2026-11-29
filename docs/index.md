---
title: novelaidraw ドキュメント
description: 小説執筆向け 人物相関図・家系図・間取り図ダイアグラム描画ライブラリ novelaidraw の公式ドキュメントポータル
---

# novelaidraw 公式ドキュメント

小説執筆エディター `novelaide` / `novelaid-markdown` 向けの、簡易テキスト（DSL）から **人物相関図**・**家系図**・**間取り図** などの SVG ダイアグラムを生成するライブラリ **`novelaidraw`** のドキュメントポータルです。

* 🎨 **[novelaidraw-editor（Web ライブプレビュー）を開く](../)**

![novelaidraw-editor 画面](./manual/images/03_Webエディター_人物相関図.png)

---

## 📚 ドキュメント一覧

### 📖 [記法マニュアル](./manual/)
`novelaidraw` で人物相関図（`relation`）・家系図（`family`）・間取り図（`floor`）・吹き出し注釈（`note`）を記述するための DSL ガイドです。

* [DSL 記法マニュアル](./manual/01_DSL記法マニュアル.md)

### 🛠️ [開発者向け仕様書](./dev/)
Langium × ELKjs を用いたシステム構造、Graph IR、モノレポ構成、公開基盤、執筆者向け DSL 改善仕様、インテリセンス連携 API などの仕様書です。

* [01. novelaidraw 基本設計仕様書](./dev/01_novelaidraw基本設計仕様.md)
* [02. GitHub Pages 公開仕様書（パターン A-2）](./dev/02_GitHubPages公開仕様.md)
* [03. npm パッケージ公開・運用仕様書](./dev/03_npmパッケージ公開・運用仕様.md)
* [04. 間取り図および人物配置機能仕様書（`floor`）](./dev/04_間取り図および人物配置機能仕様.md)
* [05. 小説執筆者向け DSL 改善ロードマップおよび Phase 1〜6 詳細仕様](./dev/05_小説執筆者向けDSL改善計画とエラー表示仕様.md)
* [06. DSL パーサーと Langium 構文解析技術仕様](./dev/06_DSLパーサーとLangium構文解析技術仕様.md)
* [07. novelaide 向けインテリセンス連携仕様](./dev/07_novelaide向けインテリセンス連携仕様.md)

### 📝 [メイキング連載](./notes/)
AI エージェントとともに `novelaidraw` を構想・設計・構築した開発記録の連載記事です。

* [メイキング連載記事 目次](./notes/)

---

## 🔗 関連リンク

* [GitHub リポジトリ (mituha/novelaidraw)](https://github.com/mituha/novelaidraw)
* [Issue / 機能リクエスト](https://github.com/mituha/novelaidraw/issues)
