# 第12回：novelaide 連携に向けたインテリセンス補助 API と全 6 フェーズの総まとめ（Phase 6）

こんにちは！ 小説執筆用エディター `novelaide` 向けに開発しているテキストベース作図ライブラリ **`novelaidraw`** の開発メイキング連載第12回（改善ロードマップ完走回）です。

Phase 1 から進めてきた「小説執筆者向け DSL 改善計画」も、今回の **Phase 6（上位 `novelaide` エディター向けのインテリセンス補助機能）** をもって全 6 フェーズが完成しました！

---

## 1. Phase 6 の課題と設計方針

最初にこの改善ロードマップを立てたときから、次のような将来像を見据えていました。

> **入力プロンプト抜粋（ロードマップ検討時・方針より）**
>
> * 上位の `novelaide` のマークダウンエディター部分でのインテリセンス対応用の補助機能？
> * 将来的に機能自体は `novelaid-markdown` 経由で、`novelaide` に組み込みます。

実際に小説家が日常的に執筆・設定管理を行う場所は、`novelaide` 本体の **Monaco Editor（Markdown エディター）** です。ただし、`novelaidraw` コアパッケージ自体が `monaco-editor` に直接依存してしまうと、CLI ツールやブラウザ描画専用用途（`novelaid-markdown`）にまで巨大な型やランタイム依存を持ち込んでしまいます。

そこで Phase 6 では、**Monaco に一切依存せず、純粋な TypeScript の関数・データだけを返すインテリセンスエンジン** を `novelaidraw` コアに実装しました。

```mermaid
flowchart LR
    subgraph MD["novelaide の Markdown エディター (Monaco)"]
        CUR["カーソル行・列 ＋<br/>Markdown 全文"]
    end

    subgraph CORE["novelaidraw コア (v0.8.0 / Monaco非依存)"]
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

### ① Markdown 内コードブロック抽出＆行番号オフセット変換

1つの Markdown 設定ノートには、地の文章や他言語ブロック（`mermaid` など）と並んで `novelaidraw` や `ndraw` のコードブロックが複数書かれます。

* **`findNovelaidrawBlocksInMarkdown` / `findNovelaidrawBlockAtLine`**:
  - フェンス（バッククォート 3 つ以上またはチルダ 3 つ以上）を追跡し、まだ閉じフェンスを書き終えていない入力途中のブロック（`closed: false`）も含めて正確に切り出します。
* **`validateMarkdown` / `diagnosticsToMonacoMarkers`**:
  - 各ブロックを `validateNovelaidraw()` でチェックしたあと、エラー行番号へブロック開始位置を加算し、Markdown ファイル全体における絶対行番号へ補正します。さらにヒント（💡）付きの Monaco 赤波線マーカー形式（`MonacoMarkerData`）へ一発変換します。

### ② 「書きかけのエラー状態」でも候補が出る 3 段階シンボル抽出（`extractSymbols`）

インテリセンスが最も必要になるのは、ユーザーが `アリス --> ` と**文の途中まで打って止まった瞬間**です。この状態では文が未完成なので通常のパーサー `parse()` はエラーになります。

そこで `extractSymbols(code, excludeLine1Based)` を用意しました。

1. まずそのままパースを試す。
2. 失敗したら、**カーソルのある入力中行（および他エラー行）だけを空行に差し替えて再パース**する。
3. それでも解析できない場合は軽量な行スキャンで宣言を拾う。

これにより、`アリス --> ` の途中で補完を開いても、前の行までに定義した `wanta "猫乃《ねこの》わん太" わん太` や `room 書斎` が欠落せず、きちんと候補に出てきます！

### ③ カーソル位置の「文脈」を読み取る入力補完（`getCompletions` / `getMarkdownCompletions`）

カーソルの手前にある文字列・括弧状態・図種（`detectDiagramKind`）を見て、その場に適した候補だけを返します。

* **フロントマター内**：`title:` / `theme:` / `direction:` や、コロンの後ろで `dark / light / sepia`・`RIGHT / DOWN / LEFT / UP`。
* **図種未宣言時**：`relation`, `family`, `floor`。
* **矢印や `note for` の後ろ**：定義済みの人物・エイリアス・部屋・家具（`filterText` に ID・表示名・ルビ除去名・全エイリアスを入れているため、`wanta` でも `わん太` でも `猫乃` でもヒット！）。
* **間取り図 `--` の後ろ**：接続先 `room` シンボル、`:` の後はドア種別（`開き戸`, `引き戸`, `隠し扉` 等）。
* **属性ブロック `[` 内部**：`room`, `window`, `item`, `--`, 矢印などのコンテキストに応じて、`施錠`, `故人`, `内左開き`, `円`, `階段`, 9方位、`role:`, `at:` 等をピンポイント提案。

### ④ エイリアス正引きホバー情報（`getHoverInfo`）＆ Monarch ハイライト（`monarch.ts`）

作中で別名（例：`わん太`）にマウスカーソルを重ねたときは、元の本体定義を引いて**「正式表示名（ルビ付き）・内部 ID・全エイリアス・肩書・状態・所属部屋」**をホバー表示します。また `.ndraw` ファイル用に Monaco へそのまま渡せるシンタックスハイライト定義 `NOVELAIDRAW_MONARCH_LANGUAGE` と括弧自動閉じ設定 `NOVELAIDRAW_LANGUAGE_CONFIGURATION` も用意しました。

---

## 3. 全 6 フェーズの振り返りと総まとめ（`v0.2.0` → `v0.8.0`）

これまでの全フェーズを通じて、`novelaidraw` はプログラマー向けの厳密なテキスト作図ツールから、**小説執筆者向けの作図・設定プラットフォーム**へと進化しました。

| Phase | バージョン | 実現したこと | 主なモジュール |
| :--- | :--- | :--- | :--- |
| **Phase 1** | `v0.3.0` | 分かりやすい日本語文法エラー、`errorMode: 'svg'`、構造化診断 `validate` / `renderResult` | `error-formatter.ts`, `error-renderer.ts` |
| **Phase 2** | `v0.4.0` | カクヨム式ルビ `\|漢字《よみ》`・`漢字《よみ》`・傍点 `《《...》》`、ルビ除去での文法的識別 | `novel-text.ts`, `rich-text.ts` |
| **Phase 3** | `v0.5.0` | ID 未定義の日本語・数字始まり識別、ラベル引用符省略、属性キー省略＆日本語正規化 | `novelaidraw.langium`, `ast-to-ir.ts` |
| **Phase 4** | `v0.6.0` | 省略可能 `;` 前処理（1行1文）、`/n` 複数行表示、カンマ・空白両用エイリアス定義と2パス名寄せ | `preprocess.ts`, `text-measure.ts` |
| **Phase 5** | `v0.7.0` | Web エディター常時表示チートシート（図種自動追従＆クリック挿入）＋ `<textarea>` Tab インデント | `cheatsheet.ts`, `Cheatsheet.tsx`, `useIndentKeys.ts` |
| **Phase 6** | `v0.8.0` | `novelaide`（Monaco）向けインテリセンス・Markdown ブロック診断・ホバー・Monarch 定義 | `intellisense.ts`, `monarch.ts` |

全 4 パッケージ（`novelaidraw`, `novelaidraw-react`, `novelaidraw-cli`, `novelaidraw-editor`）のバージョンを `v0.8.0` へ同期し、4テストファイル・**全 45 件のユニットテスト**およびビルド・CLI チェックにすべて合格しています。

---

## 4. まとめとこれから

これで、`novelaidraw` 本体のパーサー・レンダラー・Web エディター・上位連携基盤が一通り揃いました！
次のステップとしては、上位の **`novelaid-markdown` への `novelaidraw-react` 統合** や **`novelaide` 本体エディター側での `EditorSupport.ts` 接続** へとバトンを渡していきます。

連載をここまでお読みいただきありがとうございました！ 各機能の技術仕様や実際の利用方法は以下のドキュメントもぜひご活用ください。

---

* [技術仕様書：novelaide 向けインテリセンス連携仕様（Phase 6）](../../docs/dev/07_novelaide向けインテリセンス連携仕様.md)
* [技術仕様書：DSL パーサーと Langium 構文解析技術仕様](../../docs/dev/06_DSLパーサーとLangium構文解析技術仕様.md)
* [DSL 記法マニュアル](../../docs/manual/01_DSL記法マニュアル.md)
* [← メイキング連載 目次へ戻る](./index.md)
* [作業ログ（2026-11-29）](../logs/2026-11-29.md)
