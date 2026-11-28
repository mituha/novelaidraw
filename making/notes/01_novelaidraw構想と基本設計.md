# 第1回：小説向けの人物相関図・家系図ライブラリ `novelaidraw` の構想と技術選定 —— Langium × ELKjs で物語の人間関係を描く

こんにちは！ 小説執筆用エディター `novelaide` 向けの新規ダイアグラム描画ライブラリ **`novelaidraw`** の開発メイキング連載第1回です。

これまでのシリーズでは、`novelaid-markdown` を通じて Mermaid.js や D2、マップ表示など、小説執筆を視覚的に支援する仕組みを整えてきました。しかし、実際の創作現場で特に出番が多い **「人物相関図」** や **「家系図」** を既存の汎用ツールで描こうとすると、キャラクターのルビや肩書、夫婦の横並び固定、婚姻からの T 字型分岐といった小説・物語特有の表現が書きにくいという課題がありました。

本連載では、簡易的なテキスト（DSL）から美しい SVG の人物相関図・家系図を生成する新ライブラリ **`novelaidraw`** を、設計から実装・公開まで段階的に構築していく過程をお届けします。

---

## 1. 今回の課題と入力したプロンプト

最初のステップとして、プロジェクトの目的・将来作るラッパー群（React / CLI / Web エディター）の構想・検討したい技術スタックを AI エージェントに伝え、設計と計画の策定を依頼しました（[作業ログ](../logs/2026-11-28.md) より）。

> /plan 小説執筆エディター、`novelaide`のマークダウン表示として、
> `novelaid-markdown`ライブラリを使用しています。
> また、マークダウン表示部分で、mermaid.jsなどでテキストからダイアグラムを表示しています。
> 小説執筆に必要そうな図の表示として、
>
> * 人物相関図
> * 家系図
>
> などをmermaid.jsのように簡易的なテキストから表示できるライブラリの作成を計画してください。
> ライブラリの名称は`novelaidraw`とします。
> また、将来的には、
> * novelaidraw-react
> 	+ Reactで利用するためのラッパー
> * novelaidraw-cli
> 	+ cliでの利用用のラッパー
> * novelaidraw-editor
> 	+ WEBでの表示
> などを`novelaidraw`ライブラリを利用して作成する予定です。
>
> 技術スタック的には、
> * vite
> * Langium
> * ELKjs
> などを利用して、SVGとして出力を検討。
> なお、まずは最小限の利用として、検討してください。
> 別なライブラリや技術で適切なものがないかも検討します。

さらに、リポジトリ構成についても対話を重ね、1つのリポジトリ直下にコアと各ラッパーを並べる **npm workspaces 構成** と、`novelaidraw-editor` を **GitHub Pages で静的動作させる方針** を決定しました。

> まず、仕様の記載、コミットをしてから実装を進めてください。なるべくこまめにコミット、確認しながら進めてください

---

## 2. AIによる設計・アーキテクチャ選定

いきなりコードを書き始めるのではなく、まずは土台となる仕様書（[基本設計仕様書](../../docs/dev/01_novelaidraw基本設計仕様.md) および [DSL記法マニュアル](../../docs/manual/01_DSL記法マニュアル.md)）を固めました。

### ポイント1：Pure TypeScript コアによるマルチターゲット対応

将来的に React コンポーネント、Node.js CLI、Web エディター（GitHub Pages）のすべてで共通の図を描画できるよう、コアライブラリ `novelaidraw` はブラウザの DOM API（`document.createElementNS` や `getBBox()` など）に一切依存しない **Pure TypeScript 実装** としました。

```mermaid
graph TD
    subgraph Core["コア層"]
        ND["novelaidraw<br/>(DSL解析 + レイアウト + SVG文字列出力)"]
    end

    subgraph Wrappers["ラッパー・アプリ層"]
        NDR["novelaidraw-react<br/>(Reactコンポーネント)"]
        NDC["novelaidraw-cli<br/>(Node.js CLI出力)"]
        NDE["novelaidraw-editor<br/>(GitHub Pages 静的Webアプリ)"]
    end

    ND --> NDR
    ND --> NDC
    ND --> NDE
```

### ポイント2：YAML Frontmatter × Langium × ELKjs のパイプライン

パーサーとレイアウトエンジンの選定では、代替技術（Chevrotain、Peggy、Dagre、Graphviz WASM 等）とも比較した上で、次のパイプラインを採用しました。

1. **YAML フロントマター抽出（`yaml`）**: 先頭の `--- ... ---` でタイトルやテーマ（`light` / `dark` / `sepia`）を指定でき、`novelaid-markdown` の他記法と統一感を持たせます。
2. **構文解析（`Langium`）**: `.langium` ファイルから TypeScript の AST 型定義を自動生成でき、将来 `novelaidraw-editor` や `novelaide`（Monaco Editor）で入力補完（LSP）を提供できる拡張性を重視しました。
3. **中間表現（`Graph IR`）とレイアウト（`ELKjs`）**:
   - 人物相関図（`relation`）はグループ枠を複合ノードとして自然に配置します。
   - 家系図（`family`）では、`alfred === elizabeth -> edward, mary` のような 1 行の記述から、内部的に **「婚姻結合ノード（Union Node）」** と **「世代レイヤー制約」** を自動生成して ELKjs に渡す設計にしています。これにより、書き手はダミーノードを意識せずに T 字型の家系図を書けます。

### ポイント3：リポジトリ直下へのモノレポ配置

ルートの `.gitignore` にある `packages/` と競合しないよう、`packages/` サブフォルダを挟まずリポジトリ直下に `novelaidraw/`、`novelaidraw-react/`、`novelaidraw-editor/`、`novelaidraw-cli/` を並べる npm workspaces 構成を採用しました。

---

## 3. 今回策定した DSL 記法イメージ

[DSL 記法マニュアル](../../docs/manual/01_DSL記法マニュアル.md) で定義した、最小構成の記述例です。

**人物相関図（`relation`）**:
```text
---
title: 勇者一行と魔王軍の相関図
theme: dark
direction: RIGHT
---
relation

group hero_party "勇者一行" {
  alice "アリス" [ruby: "ありす", role: "勇者"]
  bob "ボブ" [role: "魔法使い"]
}

carol "キャロル" [role: "魔王", color: "#ef4444"]

alice --> bob : "信頼"
bob ==> alice : "片想い" [type: love]
alice <--> carol : "宿敵" [type: rival]
```

**家系図（`family`）**:
```text
---
title: アルフレッド王家 家系図
theme: sepia
---
family

alfred "アルフレッド王" [role: "初代国王", status: deceased]
elizabeth "エリザベス王妃" [role: "正室"]

alfred === elizabeth -> edward, mary
```

---

## 4. まとめと次回予告

今回は実装に先立ち、`novelaidraw` の全体アーキテクチャ、技術比較、モノレポ構成、および DSL 記法仕様をドキュメントとして明文化し、最初の区切りとして整理しました。

次回（第2回）は、いよいよ npm workspaces によるモノレポ基盤の構築と、**Langium を用いた DSL パーサー（`.langium` 文法定義と AST → Graph IR 変換）** の実装・テストに進みます！
