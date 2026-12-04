---
title: novelaidraw 開発仕様書一覧
description: novelaidraw のアーキテクチャおよび設計仕様書一覧
---

# novelaidraw 開発仕様書一覧

[← ドキュメントトップに戻る](../) ｜ [🎨 Web エディターへ](../../)

---

## 目次

* [01. novelaidraw 基本設計仕様書](./01_novelaidraw基本設計仕様.md)
  - プロジェクト目的、npm workspaces モノレポ構成、Langium × ELKjs 技術選定、公開 API 仕様
* [02. GitHub Pages 公開仕様書（パターン A-2）](./02_GitHubPages公開仕様.md)
  - ルート（Web エディター）と `/docs/`（Jekyll ドキュメント）のハイブリッド統合ビルド構成
* [03. npm パッケージ公開・運用仕様書](./03_npmパッケージ公開・運用仕様.md)
  - `novelaidraw` / `novelaidraw-react` / `novelaidraw-cli` の npm 公開メタデータ規約と登録手順
* [04. 間取り図および人物配置機能仕様書（`floor`）](./04_間取り図および人物配置機能仕様.md)
  - ミステリー現場・人物配置の間取り図、ドア開閉アーク、9方位パッキング、共通吹き出し `note` 仕様
* [05. 小説執筆者向け DSL 改善ロードマップおよび Phase 1〜6 詳細仕様](./05_小説執筆者向けDSL改善計画とエラー表示仕様.md)
  - DSL 簡易化・カクヨムルビ・エイリアス・チートシート・Monaco インテリセンスの段階的ロードマップと、日本語エラー表示 SVG・診断 API などの詳細仕様
* [06. DSL パーサーと Langium 構文解析技術仕様](./06_DSLパーサーとLangium構文解析技術仕様.md)
  - Frontmatter 抽出、行末 `;` 自動補完前処理、`novelaidraw.langium` 文法定義、AST から Graph IR への 2パス名寄せ・属性推論、日本語エラー変換の全体構造
* [07. novelaide 向けインテリセンス連携仕様](./07_novelaide向けインテリセンス連携仕様.md)
  - 上位 `novelaide`（Monaco Editor）および Markdown ブロック向けの入力補完・ホバー情報・エラーマーカー変換・Monarch シンタックスハイライト補助 API 仕様
* [08. プロット図機能仕様書（`plot`）](./08_プロット図機能仕様.md)
  - 視点別断片の `#イベント` 統合、緩い `when` 解析と実日付の曜日自動追記、アリバイ矛盾検出、横／縦スイムレーン描画仕様
