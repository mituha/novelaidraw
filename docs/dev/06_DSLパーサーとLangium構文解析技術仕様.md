# 技術仕様 ― DSL パーサーと Langium 構文解析アーキテクチャ

[← 開発仕様書一覧に戻る](./index.md) ｜ [ドキュメントトップ](../index.md)

本書では、`novelaidraw`（`v0.6.0` 以降）においてユーザーが記述した **テキスト形式の DSL（Domain Specific Language：ドメイン固有言語）** が、前処理・Langium による字句解析／構文解析を経て、レイアウトエンジンが扱えるプログラムデータ構造（**AST** → **Graph IR**）へ変換されるまでの仕組みと実装仕様を解説します。

> [!NOTE]
> DSL やコンパイラの専門知識がない方でも全体像を追えるよう、各工程の役割を図解とともに順番に説明しています。

---

## 1. はじめに ― テキストが図のデータ構造に変わるまで

`novelaidraw` のパーサー部は、単なる正規表現の行分割ではなく、**前処理 ＋ Langium（字句・構文解析） ＋ 中間表現（Graph IR）変換** という多層パイプラインで構成されています。

```mermaid
flowchart TD
    IN["入力テキスト (YAML Frontmatter ＋ DSL本文)"]
    S1["Stage 1: Frontmatter 分離<br/>(frontmatter.ts / yaml)"]
    S2["Stage 2: 行末 ';' 自動補完前処理<br/>(preprocess.ts / preprocessDsl)"]
    S3["Stage 3: 字句解析・構文解析<br/>(Langium / novelaidraw.langium)"]
    AST["AST: 抽象構文木<br/>(generated/ast.ts の型付きツリー)"]
    S4["Stage 4: 2パス名寄せ・属性推論<br/>(ast-to-ir.ts / novel-text.ts)"]
    IR["Graph IR: 中間表現<br/>(nodes, edges, rooms, notes 等)"]
    S5["Stage 5: エラー整形・診断生成<br/>(error-formatter.ts)"]

    IN --> S1
    S1 -->|"メタデータ ＋ DSL本体 ＋ 行オフセット"| S2
    S2 -->|"1行1文を明示した DSL"| S3
    S3 -->|"構文エラーなし"| AST
    S3 -->|"lexerErrors / parserErrors"| S5
    S1 -.->|"YAML構文・値エラー"| S5
    AST --> S4
    S4 --> IR
    S5 -->|"NovelaidrawDiagnostic[]"| ERR["日本語エラー・エラー表示SVG"]
```

### なぜ「正規表現だけ」ではなく Langium ＋ 中間表現を使うのか？

1. **ネスト構造と複合文の正確な解析**:
   - `group hero { ... }` や `room 書斎 [2x2] { ... }` のような入れ子構造、あるいは `alfred === elizabeth -> edward, mary` のような複合演算子を含む構文は、単純な1行ごとの正規表現では破綻しやすくなります。
2. **文法の仕様書（`.langium`）＝ 型定義の単一情報源（SSOT）**:
   - Langium は文法ファイル `novelaidraw.langium` を書くだけで、TypeScript の AST（抽象構文木）の型定義とパーサー実行コードを自動生成してくれます。
3. **「小説家の書きやすさ」と「後段レイアウトの厳密さ」の分離**:
   - ユーザー入力側では「ID省略」「引用符省略」「空白／カンマ両用のエイリアス」「日本語の省略属性」「カクヨム式ルビ」など多様な表記ゆれを受け入れつつ、Stage 4 で完全に正規化された **Graph IR（中間表現）** へ落とし込むことで、レイアウトエンジン（ELKjs・`floor-layout`）やレンダラーをシンプルに保てます。

### 関連ソースファイル一覧

| ファイルパス | 工程 | 主な役割 |
| :--- | :--- | :--- |
| `novelaidraw/langium-config.json` | ビルド設定 | Langium コード生成の入出力パス定義 |
| `novelaidraw/src/parser/novelaidraw.langium` | 文法定義 | 言語のトークン（単語）と構文ルールを定義 |
| `novelaidraw/src/parser/generated/` | 自動生成物 | `ast.ts`（AST 型）/ `grammar.ts` / `module.ts`（編集禁止） |
| `novelaidraw/src/parser/frontmatter.ts` | Stage 1 | YAML フロントマターの分離と行番号オフセット計算 |
| `novelaidraw/src/parser/preprocess.ts` | Stage 2 | 行末 `;` の自動補完（行番号・列番号を完全保持） |
| `novelaidraw/src/parser/ast-to-ir.ts` | Stage 3〜4 | Langium 呼び出し、名前解決、2パス名寄せ、属性推論、IR 生成 |
| `novelaidraw/src/utils/novel-text.ts` | 補助処理 | カクヨム式ルビ・傍点の解析／除去、`/n` 改行分割 |
| `novelaidraw/src/parser/error-formatter.ts` | Stage 5 | 英語パーサーエラーの日本語翻訳・ヒント付与 |

---

## 2. Langium の役割とアーキテクチャ（ビルド時と実行時）

Langium は TypeScript 製の言語ワークベンチ（DSL・プログラミング言語構築フレームワーク）であり、内部では高速な LL(k) パーサージェネレータである **Chevrotain** が動作しています。Langium の働きは「**ビルド時の自動生成**」と「**実行時のパース処理**」の2つのタイミングに分かれます。

```mermaid
flowchart LR
    subgraph BUILD["ビルド時 (npm run langium:generate)"]
        G["novelaidraw.langium<br/>(開発者が記述する文法書)"]
        CFG["langium-config.json"]
        GEN["langium-cli"]
        OUT1["generated/ast.ts<br/>(Diagram, RoomDecl 等の型 & 型ガード)"]
        OUT2["generated/grammar.ts<br/>(コンパイル済み文法モデル)"]
        OUT3["generated/module.ts<br/>(DI コンテナ設定)"]
        G --> GEN
        CFG --> GEN
        GEN --> OUT1
        GEN --> OUT2
        GEN --> OUT3
    end

    subgraph RUNTIME["実行時 (Node.js / ブラウザ共通)"]
        DI["EmptyFileSystem +<br/>NovelaidrawGeneratedModule"]
        SV["LangiumParser<br/>(シングルトン: getParserServices)"]
        DI --> SV
    end

    OUT2 -.->|"実行時にロード"| DI
    OUT3 -.->|"実行時にロード"| DI
```

### 2.1 ビルド時：`langium generate` による自動生成

`novelaidraw/package.json` のビルドスクリプト（`"langium:generate": "langium generate"`）を実行すると、[langium-config.json](../../novelaidraw/langium-config.json) に基づき [novelaidraw.langium](../../novelaidraw/src/parser/novelaidraw.langium) が解析されます。

* **`src/parser/generated/ast.ts`**: 文法内の各ルールに対応する TypeScript の `interface`（`RelationDiagram`, `RelationEntityStatement`, `RoomDecl`, `NoteDecl` 等）と型ガード関数（`isRelationDiagram()`, `isGroupDecl()` 等）が自動生成されます。
* **`src/parser/generated/grammar.ts`・`module.ts`**: 実行時に Chevrotain パーサーを組み立てるための文法定義 JSON と DI（依存性注入）モジュールが生成されます。
* **文法の健全性検証**: このタイミングで構文の曖昧さ（LL(k) 競合）や到達不能ルールがあるとビルド時エラーとして即座に検出されます。

### 2.2 実行時：ブラウザ互換モードとシングルトン初期化

[ast-to-ir.ts](../../novelaidraw/src/parser/ast-to-ir.ts) の `getParserServices()` では、Langium を Web ブラウザや React 上でも動作させるため、ローカルファイルシステムに依存しない `EmptyFileSystem` を注入して初期化しています。

```typescript
const shared = inject(
  createDefaultSharedCoreModule(EmptyFileSystem),
  NovelaidrawGeneratedSharedModule
);
const services = inject(
  createDefaultCoreModule({ shared }),
  NovelaidrawGeneratedModule
);
```

生成した `LangiumCoreServices` は `cachedServices` にシングルトンとしてキャッシュし、2回目以降の `parse()` / `validate()` 呼び出しではパーサー構築コストをゼロに抑えています。実際に文字列を解析する際は次のように呼び出すだけです。

```typescript
const parseResult = services.parser.LangiumParser.parse<Diagram>(preprocessedBody);
// parseResult.value        -> 生成された AST ルート (Diagram)
// parseResult.lexerErrors  -> 字句解析エラー配列
// parseResult.parserErrors -> 構文解析エラー配列
```

---

## 3. Stage 1 & 2：前処理パイプラインの仕組み

Langium に文字列を渡す直前に、2つの軽量な前処理（`frontmatter.ts` → `preprocess.ts`）を通して整形します。

### 3.1 Stage 1：YAML フロントマター分離（`frontmatter.ts`）

[frontmatter.ts](../../novelaidraw/src/parser/frontmatter.ts) の `extractFrontmatter(input)` は、入力全体から先頭の `--- ... ---` ブロックを `yaml` ライブラリで抽出します。

1. **改行正規化**: `\r\n` を `\n` に統一します。
2. **日英キー正規化**: `title` / `タイトル`、`type` / `kind` / `図種` / `タイプ`、`theme` / `テーマ`、`direction` / `向き`、`layout` / `レイアウト` などの双方を受け付け、各列挙値で検証します。
   - `type` は全図種（`relation` / `family` / `floor` / `plot` / `map` / `panel`）および日本語エイリアス（`人物相関図` / `相関図` / `家系図` / `間取り図` / `プロット` / `地図` / `パネル` 等）を受け付け、不正値には日本語の `NovelaidrawDiagnostic` エラーを返します。
3. **`bodyStartLine` の保持**: フロントマターを取り除いた後の DSL 本体が**元テキストの何行目から始まるか**（`bodyStartLine`）を返します。後段のエラー報告時に `(errLine + bodyStartLine - 1)` を計算することで、ユーザーが見ているエディター行番号と完全に一致するエラー位置を報告できます。

#### 図種（`type`）の3経路解決と優先順位（`v0.19.0`）

図種（`DiagramKind`）は以下の3経路から指定でき、優先順位に従って解決されます。これにより、外部ホスト（Markdown レンダラーの ```` ```radar ```` 等のコードブロック）やフロントマター経由で図種を指定した場合、**DSL 本文先頭の図種キーワード行を省略可能**です。

1. **上位呼び出し元オプション（最優先）**: `parse(code, { type })` / `validate(code, { type })` / `render(code, { type })` / `renderResult(code, { type })` / `<NovelaidrawDiagram type="..." />` / CLI `--type <kind>`
2. **YAML フロントマター（第2優先）**: `type:`（エイリアス: `kind`, `図種`, `タイプ`）
3. **DSL 本文先頭の図種キーワード行（第3優先・従来仕様）**: `relation` / `family` / `floor` / `plot` / `map` / `panel`

**不整合時の挙動と行番号保持**:
* **ユーザー記述同士の不整合はエラー**: 上位オプション `options.type` が未指定で、かつフロントマター `type:` と本文先頭キーワード行の両方が記述されていて図種が一致しない場合は、書き間違いを早期検出するため日本語の `NovelaidrawDiagnostic`（`phase: 'parser'`）エラーを返します。
* **上位オプションによる上書き**: `options.type` が明示された場合は、フロントマターや本文先頭キーワード行より優先して上書きします（本文先頭に別図種キーワードがある場合は当該1行のみを置換し、行番号をずらしません）。
* **先頭キーワード省略時の行番号保持**: Langium 対象図種で本文先頭キーワード行が省略されている場合は、内部的に `${effectiveKind};\n` を1行だけ先頭補完してパースし、字句・構文エラー報告時に `rawLine - 1 + bodyStartLine - 1` へ補正することで元テキストの行番号を厳密に保持します。`plot` 図では `parsePlotBody(..., allowImplicitHeader = true)` により先頭 `plot` 行なしで解析します。

### 3.2 Stage 2：行末 `;` 自動補完前処理（`preprocess.ts`）

Langium をはじめとする多くのパーサーでは、空白・タブ・改行をすべて同じ「無視する空白（`hidden terminal WS: /\s+/`）」として扱います。そのため、改行を挟んで次の行に書かれた単語も、文法的には前の行と地続きのトークン列に見えてしまいます。

たとえば Phase 4 で空白区切りのエイリアス（`wanta "猫乃《ねこの》わん太" わん太`）を許すと、改行区切りを知らないパーサーは次の行の先頭にある別人物名までエイリアスとして飲み込んでしまう恐れがありました。

そこで `novelaidraw` では **「1行＝1文を基本とし、複数行のラベルは `/n` で書く」** という言語設計に基づき、[preprocess.ts](../../novelaidraw/src/parser/preprocess.ts) の `preprocessDsl(body)` で各行の文末に `;` を自動補完します。

```mermaid
flowchart TD
    ROW["1行を読み込む (line)"] --> SCAN["1文字ずつ走査し<br/>引用符内 (inQuote) ・コメント開始位置 (//) ・'[' ']' 深さ (bracketDepth) を追跡"]
    SCAN --> SKIP{"スキップ条件のいずれかに該当するか？<br/>1. 空行・コメントのみの行<br/>2. 引用符が閉じていない行 (inQuote !== null)<br/>3. 複数行属性の途中 (bracketDepth > 0)<br/>4. relation / family / floor 単独行<br/>5. コード末尾が '{' '[' '}' ',' ';' のいずれか"}
    SKIP -->|"はい"| KEEP["そのまま元の行を出力<br/>(未閉鎖エラーやブロック継続を維持)"]
    SKIP -->|"いいえ (例: '...' や '... ]' 終わり)"| ADD["コード末尾空白の手前・コメントの直前に ';' を挿入"]
```

#### `preprocessDsl` の設計上の重要ポイント

* **行内の文字座標（行番号・列番号）を100%保持**:
  - 挿入するのは各行の「実質コード末尾（末尾コメント `//` がある場合はその手前）」への `;` 1文字だけです。文の先頭や途中の位置を一切変えないため、エラー表示時の赤色 `^` ポインタが1文字もズレません。
* **引用符未閉鎖時は補完しない**:
  - 行末で引用符が開きっぱなし（`alice "アリス`）の場合に `;` を足すと `";` と文字列内に閉じ込められて余計なパースが続くため、意図的にスキップして Phase 1 の字句エラー（引用符閉じ忘れ）を正確に発火させます。
* **閉じ括弧 `]` で終わる行には `;` を補完する**:
  - 複数行 `[` ～ `]` 属性ブロックの途中行（`bracketDepth > 0`）では `;` を入れませんが、属性を閉じ終えて `bracketDepth === 0` になった `]` 終端行（および `alice "アリス" [名探偵]` のような1行文）には、文の終わりとして必ず `;` を挿入します。

---

## 4. Stage 3：Langium 文法定義（`novelaidraw.langium`）の仕組み

[novelaidraw.langium](../../novelaidraw/src/parser/novelaidraw.langium) は大きく分けて **① 単語の切り出しルール（terminal / 字句規則）** と **② 文の組み立てルール（Parser Rule / 構文規則）** の2つで構成されています。

### 4.1 字句解析（Lexer / Terminal ルール）

パーサーが文を解釈する前に、まず文字列を「意味のある最小の単語カード（トークン）」へ分解するのが字句解析（Lexer）です。

| トークン種別 | 定義（抜粋・概要） | 役割とマッチ対象の例 |
| :--- | :--- | :--- |
| `WS` (`hidden`) | `/\s+/` | スペース・タブ・改行（構文解析時は読み飛ばす） |
| `SL_COMMENT` (`hidden`) | `/\/\/[^\n\r]*/` | `//` から行末までのコメントを読み飛ばす（v0.11.0 以降、`#イベント` 記法との衝突防止のため `#` 行コメントは廃止し `//` に統一） |
| `DIM_LIT` | `/[0-9]+x[0-9]+/` | 部屋のグリッドサイズ（`2x2`, `4x1` 等）※`ID` や `NUMBER_LIT` より優先 |
| `ID` | 英字・`_`・日本語・`\|｜《》` 等（数字始まり日本語も可） | `alice`, `wanta`, `猫乃《ねこの》わん太`, `2階廊下` 等 |
| `NUMBER_LIT` | `/-?[0-9]+(\.[0-9]+)?/` | 数値リテラル |
| `STRING` | `/"(\\.|[^"\\])*"\|'(\\.|[^'\\])*'/` | `"..."` または `'...'` で囲まれた文字列（空白や記号 `#` 等も安全に内包） |
| キーワード（暗黙トークン） | 文法中で `'relation'`, `'group'`, `'-->'`, `';'` 等と書かれた固定語句 | 予約語・演算子・区切り記号 |

* **定義順の工夫**:
  - `DIM_LIT`（`2x2`）を `ID` や `NUMBER_LIT` より先に定義することで、`2x2` が `NUMBER_LIT` (`2`) と `ID` (`x2`) に誤分割されるのを防いでいます。一方で `2階廊下` は先頭の `2` の直後に日本語が続くため `DIM_LIT` に一致せず `ID` として1トークンになります。
  - 全角の `：［］｛｝「」→` 等をあえて `ID` の文字集合から除外しているため、全角記号の誤入力は `lexerErrors` として検出され、分かりやすい日本語ヒントを出せます。

### 4.2 構文解析（Parser ルール）の基本記法

Langium の構文規則では、正規表現に似た記号を使って AST（プログラム構造）の設計図を直感的に書けます。

| 文法記法 | 意味 | 生成される AST プロパティ（TypeScript） |
| :--- | :--- | :--- |
| `prop=Rule` | ルールに一致した要素を 1 つだけ `prop` に格納 | `prop: Rule` |
| `prop+=Rule` | 一致するたびに配列 `prop` へ要素を追加（複数個） | `prop: Array<Rule>` |
| `( ... )?` | 括弧内は「0回または1回」（省略可能） | 該当プロパティは `undefined` になり得る（`prop?: ...`） |
| `( ... )*` | 括弧内は「0回以上の繰り返し」 | 配列が 0 要素でもよい |
| `( ... )+` | 括弧内は「1回以上の繰り返し」 | 少なくとも 1 回以上必要 |
| `A \| B` | `A` または `B` のいずれか | Union 型（`A \| B`） |
| `returns string:` | AST ノードを作らず文字列値だけを返すデータ型ルール | `NodeRef`, `LabelValue` 等 |

実際の `novelaidraw.langium` では次のように記述されています。

```langium
entry Diagram:
    RelationDiagram | FamilyDiagram | FloorDiagram;

RelationDiagram:
    'relation' ';'*
    statements+=RelationStatement*;

RelationEntityStatement:
    names+=NodeRef (
        (arrow=RelationArrow target=NodeRef (':' edgeLabel=LabelValue)? (edgeAttrs=AttributeBlock)?)
        | ((','? names+=NodeRef)* (attrs=AttributeBlock)?)
    ) ';'+;
```

### 4.3 具体例トレース：1行のテキストが AST になるまで

例えばユーザーが `wanta "猫乃《ねこの》わん太" わん太 [|相棒《バディ》]` と書いたとき、Stage 2〜3 を経て AST が組み上がる流れは次のようになります。

```mermaid
flowchart TB
    SRC["原文: wanta '猫乃《ねこの》わん太' わん太 [|相棒《バディ》]"]
    PRE["Stage 2 前処理後: wanta '猫乃《ねこの》わん太' わん太 [|相棒《バディ》];"]

    subgraph LEX["Lexer: トークン分割"]
        T1["ID: wanta"]
        T2["STRING: '猫乃《ねこの》わん太'"]
        T3["ID: わん太"]
        T4["KW: '['"]
        T5["ID: |相棒《バディ》"]
        T6["KW: ']'"]
        T7["KW: ';'"]
    end

    subgraph ASTN["Langium Parser: RelationEntityStatement AST"]
        ROOT["RelationEntityStatement"]
        NAMES["names: ['wanta', '猫乃《ねこの》わん太', 'わん太']"]
        ATTR["attrs: AttributeBlock<br/>└ entries[0]: AttributeEntry (key: undefined, value: '|相棒《バディ》')"]
        ARROW["arrow / target: undefined"]
        ROOT --> NAMES
        ROOT --> ATTR
        ROOT --> ARROW
    end

    SRC --> PRE --> LEX --> ASTN
```

### 4.4 LL(1) 競合（構文の曖昧さ）と `;` による統一設計

Chevrotain / Langium のような LL(1) 系パーサーは、「今見ている次の 1〜k トークンだけ」でどの分岐に進むかを即決する必要があります。

* **導入前の課題**:
  - 以前は行末区切りがなかったため、`RelationEntityStatement` の中で `(','? names+=NodeRef)*` のように空白区切りで複数要素を受け取ろうとすると、次の行の先頭にある別の宣言文まで飲み込んで曖昧になっていました。
  - そのため `ID` 始まりと `STRING` 始まりを別ルールに分けたり、引用符始まりの単独宣言を制限したりする必要がありました。
* **導入後の解決（現在）**:
  - Stage 2 によってすべての単文末尾に `;` が来ることが保証されたため、`RelationEntityStatement`・`FamilyEntityStatement`・`FloorEntityStatement` のすべてを1本化できました。
  - `names+=NodeRef` を1つ読んだ直後の次トークンを見るだけで、LL(1) で迷いなく分岐できます：
    1. 矢印 (`-->`, `===`, `->`, `--`) なら **関係・接続文ブランチ**
    2. `,` / `ID` / `STRING` / `[` / `;` なら **宣言・エイリアス・属性文ブランチ**（`;` に到達したら確実に文が終了）

---

## 5. Stage 4：AST から Graph IR（中間表現）への変換

Langium が返した AST（`Diagram`）は「書かれた文法そのままの木」です。例えば、引用符 `"` がまだ付いていたり、`"wanta"` と `"わん太"` が別々の文として登場したり、`[名探偵]` のように属性キーが省かれていたりします。

[ast-to-ir.ts](../../novelaidraw/src/parser/ast-to-ir.ts) の責務は、こうした記述の多様性を吸収して、レイアウトエンジンが迷わず描画できる統一データ構造 **`GraphIR`**（[types.ts](../../novelaidraw/src/types.ts)）へ変換することです。

> [!IMPORTANT]
> **Langium データ型ルールのクォート解除（`normalizeAttrValue`）**
> Langium の標準変換機能（`DefaultValueConverter`）は、ルール名が `STRING` 直接参照のときだけ外側の `"` を外しますが、`NodeRef returns string: ID | STRING;` のようなデータ型ルール経由では外側の `"` が残ります。そのため `ast-to-ir.ts` では、`NodeRef`・`LabelValue`・`AttrValue` 由来の値を必ず `normalizeAttrValue()` に通して外側の引用符と `\"` 等を解除しています。

### 5.1 `(ID) 表示名 (エイリアス...)` と `表示名 (エイリアス...)` の判別

`resolveDeclaredNames(rawNames)` は、宣言行の先頭要素の形と個数から次のように意味を決定します。

| 先頭トークンの条件 | 項目数 | `explicitId` | `displayName` | `aliases` |
| :--- | :--- | :--- | :--- | :--- |
| 引用符なし・半角英数字/アンダースコアのみ（`/^[0-9]*[A-Za-z_][A-Za-z0-9_]*$/`） | 2個以上 | `raw[0]` | `raw[1]` | `raw[2..]` |
| 引用符付き（`"..."` 等）、または日本語・ルビを含む文字列、または1項目のみ | 1個以上 | なし（自動設定） | `raw[0]` | `raw[1..]` |

### 5.2 カクヨム記法のルビ除去と 2パス名寄せ（`NodeRegistry`）

`novelaidraw` では `relation`・`family`・`floor` すべての図種で **2パス処理** を行っています。

```mermaid
flowchart LR
    AST["Langium AST (statements[])"]

    subgraph P1["Pass 1: 宣言と台帳登録 (宣言順非依存)"]
        R1["Group / Room / Person / Item / Window の<br/>resolveDeclaredNames() を実行"]
        R2["stripNovelSyntax() でルビ・傍点記号を除去<br/>(例: '猫乃《ねこの》わん太' → '猫乃わん太')"]
        R3["NodeRegistry / roomByCanonical / itemByCanonical へ<br/>ID・表示名・ルビ除去名・全エイリアスを登録"]
        R1 --> R2 --> R3
    end

    subgraph P2["Pass 2: 関係・注釈の解決"]
        E1["関係矢印 (-->), 婚姻 (===),<br/>部屋接続 (--), 吹き出し (note for)"]
        E2["resolveId() / resolveFloorTargetId() で<br/>別呼称・ルビ省略表記を単一 ID に統一"]
        E3["未宣言の参照先のみ新規ノードとして補完<br/>(floor の note は対象の所属部屋 roomId も継承)"]
        E1 --> E2 --> E3
    end

    AST --> P1 --> P2 --> IR["GraphIR 完成"]
```

* **表示名の保護・昇格ルール**:
  - 既出のノードへ `わん太 [color: "#f59e0b"]` や `wanta [故人]` のように1項目だけで後から属性を追記した場合、`decl.isSingleToken && this.has(...)` により元の正式表示名（`"猫乃《ねこの》わん太"`）を上書きせず属性だけをマージします。
  - 一方で `"猫乃わん太" --> alice` のようにルビなしで仮登録された人物へ後から `"猫乃《ねこの》わん太"` が現れた場合は、基底名が同じであればルビ付き表記へ自動昇格します。

### 5.3 文脈別・属性キー省略時の自動推論（`AttrContext`）

`extractAttributes(block, context)` は、`key:` が省略された属性値を受け取った際、値の特徴と宣言元要素の文脈（`AttrContext`: `'person' | 'edge' | 'group' | 'room' | 'window' | 'item' | 'connection' | 'note'`）から意味を推論し、さらに日本語キーワードを英語正規値へ変換します。

```mermaid
flowchart TD
    VAL["キー省略の属性値 (val)"]
    VAL -->|"数字x数字 (例: 2x2)"| K1["size (部屋グリッドサイズ)"]
    VAL -->|"N..C / 北..中央 (COMPASS_ALIAS_MAP)"| K2{"context が connection か?"}
    K2 -->|"はい"| K2A["dir (接続方角)"]
    K2 -->|"いいえ"| K2B["at (室内配置方位)"]
    VAL -->|"in-left / 内左開き 等 (OPEN_DIR_MAP)"| K3["open (ドア開閉向き)"]
    VAL -->|"deceased / 故人 / 施錠 / 破損 / 開放"| K4["status (英語正規値)"]
    VAL -->|"circle / 階段 等 (item コンテキスト)"| K5["shape (家具図形)"]
    VAL -->|"ally / love 等 (edge コンテキスト)"| K6["type (エッジプリセット)"]
    VAL -->|"'#xxxxxx' 色コード"| K7["color"]
    VAL -->|"いずれにも該当しない語句"| K8{"context 別フォールバック"}
    K8 -->|"person"| K8A["role (肩書・役割)"]
    K8 -->|"connection"| K8B["DOOR_KIND_MAP なら kind / 他は label"]
    K8 -->|"edge"| K8C["初回は type / 2回目以降は label"]
    K8 -->|"その他"| K8D["label"]
```

---

## 6. Stage 5：エラー検出と小説執筆者向け日本語診断

YAML フロントマター解析エラー・Langium 字句エラー（`lexerErrors`）・Langium 構文エラー（`parserErrors`）のすべては、[error-formatter.ts](../../novelaidraw/src/parser/error-formatter.ts) を通じて統一構造 **`NovelaidrawDiagnostic`** へ正規化されます。

```mermaid
flowchart LR
    E_FM["YAML Frontmatter エラー"] --> NORM["診断生成・重複位置排除<br/>(analyzeNovelaidraw / createDiagnostic)"]
    E_LEX["Langium lexerErrors<br/>(全角記号・未閉鎖引用符 等)"] --> TL["translateLexerError()"] --> NORM
    E_PAR["Langium parserErrors<br/>(図種抜け・括弧漏れ・途中切れ ';' 等)"] --> TP["translateParserError()"] --> NORM

    NORM --> OUT["NovelaidrawDiagnostic[]<br/>(line, column, lineText 原文, 日本語 message, hint)"]
    OUT --> API1["validate() / renderResult()"]
    OUT --> API2["renderErrorSvg()<br/>(行番号抜粋 ＋ 赤色 '^' ＋ ヒント枠SVG)"]
```

### 日本語診断における重要な工夫

1. **原文テキストの維持（`;` を隠す）**:
   - Langium へ渡す文字列は前処理済み（`;` あり）ですが、診断オブジェクトの `lineText` 生成やメッセージ判定には**前処理前の元入力文字列 `input`** を渡します。これにより、ユーザーが書いていない `;` がエラーコード抜粋に表示されることはありません。
2. **補完された `;` による途中切れエラーの日本語化**:
   - `alice -->` のように行の途中で書きかけの文がある場合、前処理が付与した行末 `;` の位置で構文エラー（`tokenImage === ';'`）が発生します。`translateParserError()` ではこれを「矢印や接続記号の後ろに対象が不足している途中切れエラー」と判定し、内部の `;` を見せず分かりやすい案内メッセージを返します。
3. **1文字1位置の重複抑制（`seenPos`）**:
   - 1つの書き間違いが字句エラーと後続の連鎖的な構文エラーを同時に引き起こした場合は、同一位置・原因の上位エラーを優先して報告し、ユーザーが混乱しないよう整理します。

---

## 7. 関連ドキュメント

* [01_novelaidraw基本設計仕様.md](./01_novelaidraw基本設計仕様.md)
* [05_小説執筆者向けDSL改善計画とエラー表示仕様.md](./05_小説執筆者向けDSL改善計画とエラー表示仕様.md)
* [01_DSL記法マニュアル.md](../manual/01_DSL記法マニュアル.md)
