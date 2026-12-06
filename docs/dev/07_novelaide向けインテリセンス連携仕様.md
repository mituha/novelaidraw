# 技術仕様 ― 上位 `novelaide` エディター向けインテリセンス連携（Phase 6）

[← 開発仕様書一覧に戻る](./index.md) ｜ [ドキュメントトップ](../index.md)

本書では、小説執筆エディター **`novelaide`**（Monaco Editor 搭載）およびマークダウン表示ライブラリ **`novelaid-markdown`** へ `novelaidraw`（`v0.8.0`）の入力支援・構文チェック・シンタックスハイライトを最小限のグルーコードで組み込むための **Monaco 非依存インテリセンス補助 API** の設計仕様を定義します。

---

## 1. 基本方針：Monaco 本体に依存しない疎結合インターフェース

`novelaidraw` コアパッケージは DOM・React・`monaco-editor` のいずれにもランタイム依存せず、純粋な TypeScript 関数および定数オブジェクトとしてインテリセンス情報を提供します。これにより、`novelaide` 側の `@monaco-editor/react`（`EditorSupport.ts` 等）のバージョンやローカル配信方式に左右されずに組み込めます。

```mermaid
flowchart LR
    subgraph IDE["上位 novelaide (Monaco Editor)"]
        MD_ED["Markdown / .ndraw エディター<br/>(コード・カーソル行列)"]
        SUP["EditorSupport.ts<br/>(補完・ホバー・波線マーカー・色付け登録)"]
    end

    subgraph ND["novelaidraw コア (v0.8.0 / Monaco非依存)"]
        BLK["findNovelaidrawBlocksInMarkdown()<br/>findNovelaidrawBlockAtLine()"]
        CMP["getMarkdownCompletions() / getCompletions()"]
        HOV["getMarkdownHoverInfo() / getHoverInfo()"]
        VAL["validateMarkdown() / diagnosticsToMonacoMarkers()"]
        MON["NOVELAIDRAW_MONARCH_LANGUAGE &amp;<br/>NOVELAIDRAW_LANGUAGE_CONFIGURATION"]
    end

    MD_ED -->|"テキスト・カーソル行/列"| SUP
    SUP --> BLK
    SUP -->|"入力補完 (CompletionItemProvider)"| CMP
    SUP -->|"ホバー解説 (HoverProvider)"| HOV
    SUP -->|"リアルタイム赤波線 (setModelMarkers)"| VAL
    SUP -->|"言語登録 (.ndraw)"| MON
    ND -->|"純粋 JSON データ / マーカー"| SUP
```

---

## 2. 公開 API とデータ構造（`intellisense.ts` & `monarch.ts`）

### 2.1 Markdown コードブロック抽出（`novelaid` / `novel` / `novelaidraw` / `ndraw`）

小説設定ノートなどの Markdown ファイル内では、1 ファイル中に通常の文章・他言語の図（`mermaid` 等）・複数の `novelaidraw` コードブロックが混在します。

| API / 型 | 役割・戻り値 |
| :--- | :--- |
| `NOVELAIDRAW_CODE_BLOCK_LANGUAGES` | インテリセンス対象の Markdown コードブロック言語名一覧（`['novelaid', 'novel', 'novelaidraw', 'ndraw']`） |
| `MarkdownCodeBlock` | `{ language, code, fenceStartLine, contentStartLine, contentEndLine, closed }` |
| `findNovelaidrawBlocksInMarkdown(markdown)` | ```` ```novelaid ```` / ```` ```novel ```` / ```` ```novelaidraw ```` / ```` ```ndraw ````（`~~~` フェンスや後ろに属性メタ文字列が付くケースも可）のブロックをすべて抽出。入力途中の未閉鎖ブロックも `closed: false` として扱う |
| `findNovelaidrawBlockAtLine(markdown, line1Based)` | 指定された 1 始まり行番号が `contentStartLine` 〜 `contentEndLine` 内にあるブロックを返す（範囲外なら `undefined`） |

### 2.2 エラー耐性付きシンボル抽出（`extractSymbols`）

執筆者が `アリス --> ` のように**文の途中まで打って補完を呼び出した瞬間**は、DSL 全体としては構文エラー状態になります。そのまま `parse()` に失敗して候補がゼロになるのを防ぐため、`extractSymbols(code, excludeLine1Based?)` は次の 3 段階で登場人物・グループ・部屋・家具・窓の定義を回収します。

1. まず `parseNovelaidraw(code)` による完全解析を試行し、`GraphIR` から `NovelaidrawSymbol[]` を構築します。
2. 失敗した場合、`excludeLine1Based`（現在入力中のカーソル行）を空行に差し替えて再パースを試み、さらに `validateNovelaidraw()` でエラーが検出された行を差し替えてリトライします（最大 2 回）。
3. それでも解析できない場合は行単位の軽量フォールバック走査を行い、宣言済みの人物・エイリアス・グループ・部屋・家具を補完候補として返します。

* **`NovelaidrawSymbol` 構造**:
  - `kind`: `'person' | 'group' | 'room' | 'item' | 'window'`
  - `id`, `displayName`, `canonicalName`, `aliases`, `role?`, `status?`, `roomId?`

### 2.3 コンテキスト対応の入力補完（`getCompletions` / `getMarkdownCompletions`）

カーソル直前の文字列（`linePrefix`）、現在の図種（`detectDiagramKind(code)`）、および抽出済みシンボルから文脈を判定し、優先順位（`sortText`）と検索用エイリアス（`filterText`）付きの `NovelaidrawCompletionItem[]` を返します。

| カーソル位置の文脈 | 提案される主な補完候補 |
| :--- | :--- |
| 先頭 YAML フロントマター内 | 英字キー（`title:`, `theme:`, `layout:`, `direction:` / `filterText` に日本語別名保持）、`theme:` 後は `dark / light / sepia`、`layout:` 後は `organic / layered`、`direction:` 後は `RIGHT / DOWN / LEFT / UP` |
| 図種未宣言（先頭付近） | `relation`（人物相関図）, `family`（家系図）, `floor`（間取り図） |
| 属性ブロック `[` 内部（`key:` の直後） | `at:`/`dir:`/`wall:` → 方位（`N`〜`C`）、`status:` → 状態（`deceased`, `locked`, `open`, `broken`）、`open:` → 開き方（`in`, `out`, `in-left` 等）、`shape:` → 図形（`rect`, `rounded`, `circle`, `diamond`, `mark`, `stairs`）、`kind:` → ドア種別（`door`, `sliding`, `double`, `secret`, `opening`, `wall`）、`type:` → 関係タイプ、`in:` → 定義済み部屋名、`color:` → カラーコード例 |
| 属性ブロック `[` 内部（キー省略位置） | 行の要素に応じた**英字定数候補＋`detail` に日本語説明**（`filterText` に日本語検索語を含め、挿入文字は常に英字定数に統一）と属性キー候補 |
| `note for ` の直後 | 定義済みの全人物・部屋・家具シンボル（`filterText` に ID・表示名・基底名・エイリアスをすべて含む） |
| `-- ` または `-- 部屋 : ` の直後（`floor`） | 接続先 `room` シンボル、またはドア種別（`door`, `sliding`, `double`, `secret`, `opening`, `wall` ＋ 日本語 `detail` / `filterText`） |
| 矢印・関係記号（`-->`, `===`, `->` 等）の直後 | 定義済み人物シンボル（`floor` では `room` / `item` も含む） |
| 行頭・人物名の後ろの空白位置 | 記述可能な演算子（`-->`, `===`, `--` 等）＋ `[属性]`、および図種別スニペット（`group`, `room`, `window`, `item`, `person`, `note for`） |

### 2.4 ホバー情報・Markdown 診断・Monaco マーカー変換

* **`getHoverInfo(code, line1Based, column1Based)` / `getMarkdownHoverInfo(markdown, line, column)`**:
  - カーソル下のトークンを抽出し、人物エイリアス（例: `わん太`）であれば本体の「表示名・ID・肩書・状態・全エイリアス」を、演算子やキーワードであれば意味と記述例を `{ title, contents }` として返します。
* **`validateMarkdown(markdown)`**:
  - Markdown 内の全 `novelaidraw` / `ndraw` ブロックを検証し、各診断の行番号を Markdown ファイル全体の 1 始まり行番号（`diag.line + block.contentStartLine - 1`）へ補正して返します。
* **`diagnosticsToMonacoMarkers(diagnostics)`**:
  - `NovelaidrawDiagnostic[]` を Monaco の `editor.IMarkerData` 互換形式（`severity: 8`, `startLineNumber`, `startColumn`, `endLineNumber`, `endColumn`, `message`（ヒント付き）, `source: 'novelaidraw'`）に変換します。

### 2.5 Monarch シンタックスハイライト＆言語設定（`monarch.ts`）

`.ndraw` / `.novelaidraw` ファイルおよび将来の言語埋め込み向けに以下を提供します。

* `NOVELAIDRAW_LANGUAGE_ID = 'novelaidraw'`
* `NOVELAIDRAW_FILE_EXTENSIONS = ['.ndraw', '.novelaidraw']`
* `NOVELAIDRAW_MONARCH_LANGUAGE`: フロントマター `---`、コメント（`//`）、矢印・婚姻・接続演算子、文字列（`""` / `''`）、カクヨム記法（`|漢字《よみ》`, `漢字《よみ》`, `《《傍点》》`）、サイズ `2x2`、キーワード群（`plot` 向け `@場所`・`#イベント` 含む）のトークナイズ規則。
* `NOVELAIDRAW_LANGUAGE_CONFIGURATION`: コメントトグル `//`、括弧マッチ（`{}`, `[]`, `《》`）、自動閉じペア設定。

---

## 3. 上位 `novelaide`（`EditorSupport.ts`）での組み込みイメージ

`novelaide` 側の Monaco 設定コードからは次のように接続するだけで利用できます。

```typescript
import {
  NOVELAIDRAW_LANGUAGE_ID,
  NOVELAIDRAW_LANGUAGE_CONFIGURATION,
  NOVELAIDRAW_MONARCH_LANGUAGE,
  getMarkdownCompletions,
  getMarkdownHoverInfo,
  validateMarkdown,
  diagnosticsToMonacoMarkers,
} from 'novelaidraw';

// 1. .ndraw 用 Monarch 言語登録
monaco.languages.register({ id: NOVELAIDRAW_LANGUAGE_ID, extensions: ['.ndraw', '.novelaidraw'] });
monaco.languages.setMonarchTokensProvider(NOVELAIDRAW_LANGUAGE_ID, NOVELAIDRAW_MONARCH_LANGUAGE as any);
monaco.languages.setLanguageConfiguration(NOVELAIDRAW_LANGUAGE_ID, NOVELAIDRAW_LANGUAGE_CONFIGURATION as any);

// 2. Markdown 内の novelaidraw コードブロック向け補完
monaco.languages.registerCompletionItemProvider('markdown', {
  triggerCharacters: [' ', '[', ':', '-', '=', '>', '《'],
  provideCompletionItems: (model, position) => {
    const items = getMarkdownCompletions(model.getValue(), position.lineNumber, position.column);
    // items を monaco.languages.CompletionItem[] へマップして返却
    return { suggestions: /* ... */ };
  },
});

// 3. リアルタイム赤波線エラー表示
const markers = diagnosticsToMonacoMarkers(validateMarkdown(model.getValue()));
monaco.editor.setModelMarkers(model, 'novelaidraw', markers);
```

---

## 4. 関連ドキュメント

* [05_小説執筆者向けDSL改善計画とエラー表示仕様.md](./05_小説執筆者向けDSL改善計画とエラー表示仕様.md)
* [06_DSLパーサーとLangium構文解析技術仕様.md](./06_DSLパーサーとLangium構文解析技術仕様.md)
* [01_DSL記法マニュアル.md](../manual/01_DSL記法マニュアル.md)
