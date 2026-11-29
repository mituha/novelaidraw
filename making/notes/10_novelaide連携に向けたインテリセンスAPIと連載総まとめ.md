# 第10回：novelaide 連携に向けたインテリセンス API と連載総まとめ

こんにちは！ 小説執筆用エディター `novelaide` 向けに開発しているテキストベース作図ライブラリ **`novelaidraw`** の開発＆ガイド連載・第10回（最終回）です。

第1回〜第9回まで、人物相関図・家系図・間取り図という小説向け 3 図種の書き方から、カクヨム式ルビ・傍点・簡略記法・エイリアス・日本語エラーカード SVG・常時表示チートシート、そして Langium パーサーの舞台裏や GitHub Pages / npm 公開基盤までを辿ってきました。

最終回となる今回は、改善ロードマップの完結編である **Phase 6（`v0.8.0`）：上位エディター `novelaide`（Monaco Editor）と連携するためのインテリセンス・補完支援 API** と、本連載・全 6 フェーズの振り返りをまとめてご紹介します！

---

## 1. Phase 6 の課題と「Monaco 非依存」という設計方針

そもそも `novelaidraw` プロジェクト立ち上げ当初から、開発者の頭の中には次の連携先が見据えられていました（[作業ログ 2026-11-29](../logs/2026-11-29.md) より）。

> **入力プロンプト抜粋（ロードマップ検討時・方針より）**
>
> * 上位の `novelaide` のマークダウンエディター部分でのインテリセンス対応用の補助機能？
> * 将来的に機能自体は `novelaid-markdown` 経由で、`novelaide` に組み込みます。

小説執筆者が実際に長編の設定メモやプロットを書くメインの場所は、`novelaide` 本体の **Markdown エディター（Monaco Editor 搭載）** です。ここで ` ```novelaidraw ` コードブロックを書いているとき、次の支援が効けば執筆体験は格段に上がります。

* 今まで定義した人物やエイリアス、部屋名が **入力補完候補（オートコンプリート）** に出てくる。
* 愛称や記号にマウスを重ねると、**「正式名・役職・全エイリアス」がホバー表示** される。
* 全角コロンやスペルミスがあると、**赤波線＋日本語の💡ヒント** がその行に付く。
* 図種キーワードやルビ・矢印に **シンタックスハイライト** が付く。

ただし、ここで1つ重要なアーキテクチャ判断を行いました。それは **「`novelaidraw` コアパッケージ自体は `monaco-editor` に一切依存させない」** という選択です。もしコアが Monaco を直接 import してしまうと、CLI ツール（`novelaidraw-cli`）や軽量プレビュー（`novelaid-markdown`）にまで数 MB 規模のエディター依存が混入してしまいます。

そこで Phase 6 では、**Monaco に一切依存せず、純粋な TypeScript のデータ（候補リスト・マーカー情報・テキストハイライト定義）だけを返すインテリセンスエンジン** を `novelaidraw` コアへ実装しました。

```mermaid
flowchart LR
    subgraph MD["novelaide の Markdown エディター（Monaco）"]
        CUR["カーソル行・列 ＋<br/>Markdown 全文"]
    end

    subgraph CORE["novelaidraw コア（v0.8.0 / Monaco非依存）"]
        F["findNovelaidrawBlockAtLine()<br/>novelaidraw ブロック切り出し＋行番号計算"]
        S["extractSymbols()<br/>入力途中エラーに強い登場人物・部屋抽出"]
        C["getMarkdownCompletions()<br/>文脈別 入力補完"]
        H["getMarkdownHoverInfo()<br/>エイリアス・記号ホバー解説"]
        V["validateMarkdown() ＋<br/>diagnosticsToMonacoMarkers()"]
        M["NOVELAIDRAW_MONARCH_LANGUAGE<br/>シンタックスハイライト"]
    end

    CUR --> F --> C
    F --> H
    S --> C
    S --> H
    CUR --> V
    CORE -->|"そのまま Monaco API へ渡すだけ"| MD
```

---

## 2. 実装した 4 つのインテリセンス補助機能

### ① Markdown 内コードブロック抽出＆絶対行番号オフセット変換

1つの Markdown ファイルには、地の文章や他言語ブロック（`mermaid` など）と並んで `novelaidraw` や `ndraw` のコードブロックが何箇所も登場します。

* **`findNovelaidrawBlocksInMarkdown` / `findNovelaidrawBlockAtLine`**:
  フェンス（バッククォート 3 つ以上またはチルダ 3 つ以上）を追跡し、まだ閉じフェンスを書き終えていない入力途中のブロック（`closed: false`）も含めて正確に切り出します。
* **`validateMarkdown` / `diagnosticsToMonacoMarkers`**:
  切り出した各ブロックを `validateNovelaidraw()` で構文診断し、ブロック内の相対行番号へ開始位置を加算することで、Markdown ファイル全体の正しい絶対行番号を持った Monaco 用赤波線データ（`MonacoMarkerData`）へ一発変換します。

### ② 「書きかけのエラー状態」でも候補が出る 3 段階シンボル抽出（`extractSymbols`）

補完が最も必要になるのは、ユーザーが `アリス --> ` と **文の途中まで打って止まった瞬間** です。しかし、この瞬間は文が未完成なため通常のパーサー `parse()` だけを呼ぶとエラーになってしまい、人物リストが取れなくなってしまいます。

そこで `extractSymbols(code, excludeLine1Based)` では次の **3 段階フォールバック** を組みました。

1. まずそのまま通常のパースを試みる。
2. 失敗したら、**カーソルのある入力中の行（および他エラー行）だけを空行に差し替えて再パース** する。
3. それでも解析できない場合は軽量な行ベーススキャンで宣言を拾う。

この工夫により、`アリス --> ` と打って止まっている最中でも、すでに前の行までに書いた `wanta "猫乃《ねこの》わん太" わん太` や `room 書斎` がすべて補完候補に表示されます！

### ③ カーソル位置の「文脈」を読み取る入力補完（`getCompletions` / `getMarkdownCompletions`）

カーソル手前のトークン・括弧 `[` の中かどうか・図種（`detectDiagramKind`）を見て、その場に適した候補だけを絞り込んで返します。

* **フロントマター内**：`title:` / `theme:` / `direction:`、コロンの後ろでは `dark / light / sepia`・`RIGHT / DOWN / LEFT / UP`。
* **図種未宣言時**：`relation`, `family`, `floor`。
* **矢印や `note for` の後ろ**：定義済みの人物・エイリアス・部屋・家具（`filterText` に ID・表示名・ルビ除去名・全エイリアスを含めているため、`wanta` でも `わん太` でも `猫乃` でも素早く絞り込めます）。
* **間取り図 `--` の後ろ**：接続先 `room` 名、`:` の後ろではドア種別（`door`, `sliding`, `secret` 等＋日本語説明）。
* **属性 `[` の内側**：対象の種類に応じて `locked`, `deceased`, `in-left`, `circle`, `stairs`, `N`〜`C`, `role:`, `at:` 等を提案（英字定数を挿入しつつ、日本語キーワードで検索でき `detail` に日本語説明を表示）。

### ④ エイリアス正引きホバー情報（`getHoverInfo`）＆ Monarch ハイライト（`monarch.ts`）

文中で別名（例：`わん太`）にマウスカーソルを重ねたときは、登録済みの本体定義を引いて **「正式表示名（ルビ付き）・内部 ID・全エイリアス・肩書・状態・所属部屋」** を Markdown 形式でホバー表示します。また `.ndraw` ファイルやエディター向けに、そのまま Monaco へ登録できるシンタックスハイライト定義 `NOVELAIDRAW_MONARCH_LANGUAGE` と括弧自動閉じ設定 `NOVELAIDRAW_LANGUAGE_CONFIGURATION` も用意しました。

---

## 3. 連載＆全 6 フェーズの振り返りと総まとめ（`v0.1.0` → `v0.8.0`）

ここまで、小説執筆者のための新しい作図表現から編集 UX・裏側の構文解析技術・公開基盤までを一通り構築してきました。

### 開発ロードマップ全 6 フェーズの到達点

| Phase | バージョン | 実現したこと | 主なモジュール |
| :--- | :--- | :--- | :--- |
| **基盤構築** | `v0.1.0`〜`v0.2.0` | 相関図・家系図・間取り図・共通 `note`、スプライン曲線・T 字家系図・Web エディター・GitHub Pages / npm 基盤 | `novelaidraw.langium`, `spline.ts`, `family-layout.ts`, `floor-layout.ts` |
| **Phase 1** | `v0.3.0` | 日本語エラー表示 SVG、`errorMode: 'svg'`、構造化診断 `validate()` / `renderResult()` | `error-formatter.ts`, `error-renderer.ts` |
| **Phase 2** | `v0.4.0` | カクヨム式ルビ `\|漢字《よみ》`・`漢字《よみ》`・傍点 `《《...》》`、ルビ除去での文法的識別・名寄せ | `novel-text.ts`, `rich-text.ts` |
| **Phase 3** | `v0.5.0` | ID 未定義の日本語・数字始まり識別、引用符省略、属性キー省略＆値正規化（`AttrContext`） | `novelaidraw.langium`, `ast-to-ir.ts` |
| **Phase 4** | `v0.6.0` | 省略可能 `;` 前処理（1行1文）、`/n` 複数行表示、カンマ・空白両用エイリアス定義と2パス名寄せ | `preprocess.ts`, `text-measure.ts` |
| **Phase 5** | `v0.7.0` | Web エディター常時表示チートシート（図種自動追従＆クリック挿入）＋ `<textarea>` `Tab` インデント | `cheatsheet.ts`, `Cheatsheet.tsx`, `useIndentKeys.ts` |
| **Phase 6** | `v0.8.0` | `novelaide`（Monaco）向けインテリセンス・Markdown ブロック診断・ホバー・Monarch 定義 | `intellisense.ts`, `monarch.ts` |
| **表現・操作磨上げ** | `v0.9.0`〜`v0.10.0` | 360° 全方位相関図（`organic`）、英字定数統一＋日本語ツールチップ、ズーム／パン・2x PNG 保存 | `relation-organic-layout.ts`, `export-png.ts`, `useZoomPan.ts` |

全 4 パッケージ（`novelaidraw`, `novelaidraw-react`, `novelaidraw-cli`, `novelaidraw-editor`）は `v0.10.0` に同期され、コア側 49 件＋React 側 7 件（**合計 56 件のユニットテスト**）およびビルド・CLI チェック・Playwright E2E 検証にすべて合格しています。

### これから小説を書いてみたい方・使ってみたい方へ

1. まずはインストール不要の **Web ライブエディター（https://mituha.github.io/novelaidraw/ ）** を開き、右上の「人物相関図」「家系図」「間取り図（現場）」ボタンを押してみてください。
2. 人物の名前や肩書、関係線を日本語のまま少しずつ書き換えてみると、図がリアルタイムでどう変わるかすぐ体感できます。
3. 詳しいリファレンスは **[DSL 記法マニュアル](../../docs/manual/01_DSL記法マニュアル.md)** を、各図の設計意図や使いこなしのコツは本連載の各回（[目次](./index.md)）をご活用ください。

次のステップとしては、いよいよ上位の **`novelaid-markdown` への `novelaidraw-react` 統合** や **`novelaide` 本体エディター側での補完連携** へとバトンを渡していきます。

全10回の連載をここまでお読みいただき、本当にありがとうございました！ あなたの物語づくりに `novelaidraw` がお役に立てれば幸いです。

---
* **関連資料**:
  * [← 第9回：GitHub Pages 統合公開と npm パッケージ公開準備](./09_GitHubPages統合公開とnpmパッケージ公開準備.md)
  * [📚 メイキング＆活用ガイド連載 目次へ戻る](./index.md)
  * [技術仕様書：novelaide 向けインテリセンス連携仕様（Phase 6）](../../docs/dev/07_novelaide向けインテリセンス連携仕様.md)
  * [技術仕様書：DSL パーサーと Langium 構文解析技術仕様](../../docs/dev/06_DSLパーサーとLangium構文解析技術仕様.md)
  * [DSL 記法マニュアル](../../docs/manual/01_DSL記法マニュアル.md)
  * [作業ログ（2026-11-29）](../logs/2026-11-29.md)
