# システム設計 - 小説執筆者向け DSL 改善ロードマップおよび Phase 1 エラー表示仕様

[← 開発仕様書一覧に戻る](./index.md) ｜ [ドキュメントトップ](../index.md)

## 1. 基本方針

`novelaidraw` の主な対象ユーザーはプログラマーではなく**小説の執筆者**です。そのため、以下の2つを基本方針として DSL およびエコシステムを段階的に改善します。

1. **文法は厳密でなく、簡易で許容範囲が広いこと**:
   - 引用符 `"` の省略可能な場面の拡大や、属性の省略許容、ID 未定義での直感的な記述など、記述のハードルを下げます。
2. **小説本文の執筆書式と地続きであること**:
   - カクヨム互換のルビ・傍点記法（`|漢字《よみ》`, `漢字《よみ》`, `《《傍点》》`）の直接記述や、別呼称をまとめるエイリアス機能により、執筆中の本文・設定メモから違和感なく図表を作成できるようにします。

---

## 2. 段階的改善ロードマップ（Phase 1〜6）

各改善項目は独立して検証・リリースできるよう、以下の 6 つのフェーズに分割して段階的に進めます。

```mermaid
flowchart TD
    P1["Phase 1: 文法エラーの日本語化・エラー表示SVG・構造化診断API"]
    P2["Phase 2: カクヨム式ルビ・傍点記法とルビ除去識別"]
    P3["Phase 3: ID未定義・引用符省略での直接関連記述"]
    P4["Phase 4: 別呼称を同一人物に束ねるエイリアス機能"]
    P5["Phase 5: Webエディターへの文法チートシート表示"]
    P6["Phase 6: 上位 novelaide エディター向けのインテリセンス補助機能"]
    P1 --> P2 --> P3 --> P4 --> P5 --> P6
```

---

## 3. Phase 1 仕様：文法エラー発生時の可視化と上位判別 API

### 3.1 ハイブリッド設計の採用理由

ダイアグラムライブラリのエラー処理には「例外スロー（CLI 向け）」「エラー表示用 SVG 返却（プレビュー埋め込み向け）」「構造化診断オブジェクト（エディター波線・補完連携向け）」の3通りの需要があります。`novelaidraw` ではこれらを統合した**ハイブリッド方式**を採用します。

| API / オプション | 振る舞い | 主な用途 |
| :--- | :--- | :--- |
| `render(code, { errorMode: 'throw' })`（既定） | `diagnostics` 付き `NovelaidrawError` をスロー | CLI (`novelaidraw-cli`)、単体テスト、従来互換 |
| `render(code, { errorMode: 'svg' })` | 例外を投げず**エラー表示用 SVG** を返却 | `<img />` 埋め込みや簡易プレビュー、Markdown 連携 |
| `renderResult(code, options)` | `{ svg, hasError, diagnostics }` を返却（例外なし） | React コンポーネント・エディター・上位アプリ推奨 API |
| `validate(code)` | レイアウトせず高速に `NovelaidrawDiagnostic[]` を返却 | リアルタイム構文チェック、将来のインテリセンス連携 |
| `isErrorSvg(svg)` | SVG 文字列がエラー表示用 SVG かどうかを判定 | 戻り値の SVG 文字列のみを受け取る上位での判別用 |

### 3.2 構造化診断情報（`NovelaidrawDiagnostic`）と日本語エラー整形

`novelaidraw/src/parser/error-formatter.ts` にて、フロントマター解析エラー・Langium の `lexerErrors` / `parserErrors` を以下の構造へ統一します。

* **`NovelaidrawDiagnostic` の主要フィールド**:
  - `kind`: `'frontmatter' | 'lexer' | 'parser' | 'semantic'`
  - `line` / `column` / `endColumn`: フロントマター行オフセットを含む1始まりの入力全体位置
  - `lineText`: エラー発生行の原文テキスト
  - `message`: 小説執筆者向けの日本語エラーメッセージ
  - `hint`: 具体的な修正例を示すヒント文字列
  - `rawMessage`: パーサー内部の元の英語メッセージ（デバッグ用）
* **代表的なエラー変換パターン**:
  - **図種宣言忘れ**: 先頭に `relation` / `family` / `floor` が無い場合、図種の追記方法を案内。
  - **引用符（`"` / `'`）の閉じ忘れ**: 対になる引用符の補足を案内。
  - **属性 `[...]` の記述ミス**: `[role: "探偵", color: "#38bdf8"]` 形式の記入例を案内。
  - **波括弧 `{ }` の不整合**: `group` や `room` ブロックの開始・終了確認を案内。
  - **矢印・接続記号の誤り**: 図種ごとの矢印・接続演算子一覧を案内。

### 3.3 エラー表示用 SVG（`error-renderer.ts`）

エラー時専用の SVG は以下の仕様で出力され、`light` / `dark` / `sepia` の各テーマ配色へ自動追従します。

* ルート要素に `class="novelaidraw-svg nd-error-svg nd-theme-<theme>"` および `data-error="true"` を付与し、SVG 保存対象かエラー通知かの上位判別を容易にします。
* カード内に以下を描画します：
  1. エラー見出し（例：`⚠ 構文解析エラー（5行目・7列目）`）
  2. 日本語のエラー原因メッセージ
  3. 発生行前後の行番号付きソースコード抜粋と、エラー列を示す赤色の `^` ポインタ
  4. `💡 ヒント:` ボックスによる修正ガイド

### 3.4 React ラッパー（`novelaidraw-react`）での動作

`NovelaidrawDiagram` は内部で `renderResult()` を呼び出します。

* 既定（`errorDisplay: 'svg'`）では、エラー時にもプレビュー領域にエラー表示用 SVG を描画し、`onError` および新設の `onDiagnostics` コールバックへ詳細を通知します。
* 正常描画時のみ `onRender(svg)` を呼び出すため、Web エディターの「SVGコピー」「SVG保存」ボタンにエラー画面の SVG が誤って送られるのを防ぎます。
* `errorDisplay: 'text'` を指定すれば従来の `<pre className="novelaidraw-error">` 表示も選択可能です。

---

## 4. 関連ドキュメント

* [01_novelaidraw基本設計仕様.md](./01_novelaidraw基本設計仕様.md)
* [01_DSL記法マニュアル.md](../manual/01_DSL記法マニュアル.md)
