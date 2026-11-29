# novelaidraw

小説執筆向けの **人物相関図（`relation`）**・**家系図（`family`）**・**間取り図（`floor`）** および共通吹き出し注釈（`note`）を、簡易テキスト（DSL）から自己完結した SVG 文字列として生成する Pure TypeScript コアライブラリです。カクヨム式ルビ・傍点、エイリアス名寄せ、日本語エラー表示 SVG、上位エディター向けインテリセンス補助 API も備えています。

* 🎨 **[Web ライブエディター (GitHub Pages)](https://mituha.github.io/novelaidraw/)**
* 📚 **[公式ドキュメントポータル](https://mituha.github.io/novelaidraw/docs/)**
* 📖 **[DSL 記法マニュアル](https://mituha.github.io/novelaidraw/docs/manual/01_DSL記法マニュアル.html)**
* 🔗 **[GitHub リポジトリ](https://github.com/mituha/novelaidraw)**

---

## インストール

```bash
npm install novelaidraw
```

---

## 使用方法

```typescript
import { render } from 'novelaidraw';

const dsl = `---
title: 勇者一行と魔王軍の相関図
theme: dark
---
relation

group hero_party "勇者一行" 勇者チーム {
  alice "有栖川《ありすがわ》アリス" アリス [role: "|勇者《ブレイブ》", color: "#38bdf8"]
  bob "ボブ" [role: "魔法使い"]
}

group demon_army "魔王軍" ["#ef4444"] {
  carol "キャロル" [role: "魔王", color: "#ef4444"]
  garnet "ガーネット" [role: "黒騎士", color: "#f97316"]
}

wanta "猫乃《ねこの》わん太","わん太" [role: "|相棒《バディ》", color: "#22c55e"]
rei "神崎《かんざき》レイ" レイ [role: "情報屋"]

アリス --> bob : "信頼" [type: ally]
bob ==> アリス : "片想い" [type: love]
アリス <--> carol : "《《宿敵》》" [type: rival]
bob -.-> carol : "かつての師弟"
アリス --> わん太 : "協力" [ally]
レイ -.-> アリス : "裏取引"
レイ -.-> garnet : "内通" [rival]
carol --> garnet : "勅命"
note for わん太 : "魚に目がない/n《《特にマグロ》》が大好物"
`;

const svgString = await render(dsl);
```

※ ID・引用符・属性キーを省略した簡略記述（例：`有栖川《ありすがわ》アリス [勇者, "#38bdf8"]`）や、`layout: layered`（階層固定）指定も可能です。詳細は [DSL 記法マニュアル](https://mituha.github.io/novelaidraw/docs/manual/01_DSL記法マニュアル.html) をご覧ください。

![人物相関図の出力例](../docs/manual/images/01_人物相関図_プレビュー.png)

### 家系図（`family`）の例

```text
---
title: アルフレッド王家 家系図
theme: sepia
---
family

alfred "アルフレッド王" [role: "初代国王", status: deceased]
elizabeth "エリザベス王妃" [role: "正室", status: deceased]
edward "エドワード" [role: "第一王子"]
mary "メアリー" [role: "第一王女"]

alfred === elizabeth -> edward, mary
```

![家系図の出力例](../docs/manual/images/02_家系図_プレビュー.png)

### 間取り図（`floor`）の例

```text
---
title: 紅蓮館 2階犯行現場（見取り図）
theme: sepia
---
floor

room study "書斎（密室）" [size: 2x2] {
  window "北窓" [at: N, status: locked]
  item desk "執務机" [at: N, shape: rect]
  item weapon "燭台" [at: C, shape: mark, color: "#ef4444"]
  person lord "館の主人" [at: C, status: deceased, role: "被害者"]
  note for lord "後頭部に打撲痕"
}
room hall "2階廊下" [size: 4x1] {
  person alice "アリス" [at: W, role: "探偵", color: "#38bdf8"]
}
hall -- study : door [dir: N, open: in-left, status: locked, label: "内側から施錠"]
```

![間取り図の出力例](../docs/manual/images/06_間取り図_プレビュー.png)

### 公開 API

#### 描画・解析・エラー診断 API

| 関数 / クラス | 説明 |
| :--- | :--- |
| `render(code, options?)` | DSL を解析・レイアウトし、SVG 文字列（`Promise<string>`）を返します（`errorMode: 'svg'` でエラー SVG 返却）。 |
| `renderResult(code, options?)` | 例外を投げず `{ svg, hasError, diagnostics }` を返却します（エディター／UI 統合推奨 API）。 |
| `validate(code)` | レイアウト計算を行わず高速に `NovelaidrawDiagnostic[]`（日本語エラー＆ヒント）を返します。 |
| `parse(code)` | DSL を構文解析し、中間表現 `GraphIR` を返します。 |
| `layout(ir, options?)` | `GraphIR` をレイアウトし、`PositionedGraph` を返します。 |
| `renderSvgFromLayout(graph)` | 座標確定済み `PositionedGraph` から SVG 文字列を生成します。 |
| `isErrorSvg(svg)` / `renderErrorSvg(...)` | エラー表示用 SVG かどうかの判定、および診断情報配列からのエラー SVG 生成を行います。 |
| `NovelaidrawError` | `diagnostics` 配列を保持した例外クラス（`errorMode: 'throw'` 時に送出）。 |

#### テキスト処理・チートシート・Monaco 非依存インテリセンス API

| 公開シンボル | 説明 |
| :--- | :--- |
| `SYNTAX_CHEATSHEET` / `detectDiagramKind(code)` | 共通＋図種別の文法チートシート定義、および先頭宣言からの図種自動判定。 |
| `preprocessDsl(body)` | 1行1文ルールに基づく行末 `;` 自動補完前処理。 |
| `parseNovelRichText` / `stripNovelSyntax` / `splitDisplayLines` | カクヨム式ルビ・傍点のセグメント分解、ルビ除去正規化、`/n` 改行分割。 |
| `getCompletions` / `getMarkdownCompletions` | DSL 本文および Markdown 内コードブロック向けの文脈別補完候補生成。 |
| `getHoverInfo` / `getMarkdownHoverInfo` | 人物・エイリアス・部屋・記号のホバー解説情報生成。 |
| `validateMarkdown` / `diagnosticsToMonacoMarkers` | Markdown 内ブロックの位置オフセット付き診断および Monaco マーカーデータ変換。 |
| `extractSymbols` / `findNovelaidrawBlocksInMarkdown` / `findNovelaidrawBlockAtLine` | 入力途中の構文エラーに強い 3 段階シンボル抽出と Markdown ブロック切り出し。 |
| `NOVELAIDRAW_MONARCH_LANGUAGE` / `NOVELAIDRAW_LANGUAGE_CONFIGURATION` | Monaco Editor 向けシンタックスハイライト定義と括弧設定オブジェクト。 |

#### `RenderOptions`

| オプション | 型 | 説明 |
| :--- | :--- | :--- |
| `theme` | `'light' \| 'dark' \| 'sepia'` | カラーテーマを上書きします（既定: `'dark'`）。 |
| `layout` | `'organic' \| 'layered'` | 人物相関図の配置方式（既定: `'organic'`［360° 全方位配置］）。 |
| `direction` | `'DOWN' \| 'RIGHT' \| 'UP' \| 'LEFT'` | 階層レイアウト（`layered`）および家系図での展開方向（階層相関図既定: `RIGHT` / 家系図既定: `DOWN`）。 |
| `title` | `string` | タイトル文字列を上書きします。 |
| `padding` | `number` | キャンバス外周余白 (px)（既定: `24`）。 |
| `errorMode` | `'throw' \| 'svg'` | エラー時の挙動（既定: `'throw'`。`'svg'` 指定時はエラー表示用 SVG を返却）。 |

---

## 開発用のコンパイル・テスト方法

本パッケージはリポジトリルートの npm workspaces 配下で管理されています。

```bash
# ルートディレクトリで依存インストール後
# Langium 文法から AST・パーサーコード生成
npm run langium:generate -w novelaidraw

# 型チェックおよびビルド (dist/index.js, dist/index.cjs, dist/index.d.ts)
npm run build -w novelaidraw

# 単体・統合テストの実行 (Vitest)
npm test -w novelaidraw
```
