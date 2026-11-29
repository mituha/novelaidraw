# `novelaidraw` 基本設計仕様書

## 1. 概要・目的

`novelaidraw` は、小説執筆エディター `novelaide`（および `novelaid-editor`）のマークダウン表示ライブラリ [`novelaid-markdown`](../../../novelaid-markdown/README.md) における図表表現を補完・拡張するために設計された、**小説執筆特化型ダイアグラム描画ライブラリ** です。

Mermaid.js や D2 のような汎用ダイアグラムツールはソフトウェア設計図向けであり、小説執筆で頻出する **人物相関図**・**家系図**・**間取り図** の表現に課題がありました。`novelaidraw` は簡易的なテキスト（DSL）から、小説固有のメタデータ（ルビ、傍点、肩書、故人ステータス、婚姻関係、出生関係、部屋やドアの開閉など）を美しく構造化した SVG 文字列を生成します。

### 対象ダイアグラム
1. **人物相関図（`relation`）**:
   - キャラクターカード（名前、ルビ、傍点、肩書、色）およびグループ（勢力・所属組織）の階層表現。
   - 360° 全方位配置（`organic` 既定）／階層固定配置（`layered`）と、単方向・双方向・破線・強調などの関係矢印および衝突回避ラベル配置。
2. **家系図（`family`）**:
   - 婚姻関係（`===`：婚姻、`=.=`：事実婚・側室・離婚等）と親子分岐（`->`：実子、`-.->`：養子）の記述。
   - 夫婦の同世代横並び固定と、婚姻結合点を介した T 字型の世代別階層レイアウト。
3. **間取り図・フロアプラン（`floor`）**:
   - ミステリー小説の密室検証や舞台構造整理向けの建築見取り図。部屋（`room`）・窓（`window`）・家具（`item`）・人物配置（`person`）・ドア開閉軌跡（`open: in-left` 等）と施錠状態・動線矢印を 2 段階専用レイアウトで描画（詳細は [04_間取り図および人物配置機能仕様.md](./04_間取り図および人物配置機能仕様.md)）。
4. **共通機能：吹き出し注釈（`note`）と日本語エラー表示**:
   - 全 3 図種で利用できる引き出し線付き吹き出し（`note for <target>`）および、執筆者向けの日本語エラー案内用 SVG（`error-renderer.ts`）。

---

## 2. リポジトリ構成（npm workspaces モノレポ）

本リポジトリは `npm workspaces` を採用し、リポジトリ直下にコアライブラリおよび各ラッパー・アプリケーションパッケージを並列配置します（ルートの `.gitignore` にある NuGet 用 `packages/` との競合を回避するため、直下配置を採用）。

```text
novelaidraw/ (リポジトリルート: "novelaidraw-workspace")
├── package.json              # npm workspaces 定義 ("workspaces": ["novelaidraw", "novelaidraw-*"])
├── tsconfig.base.json        # 共通 TypeScript 設定
├── novelaidraw/              # [コアライブラリ] Pure TypeScript (DSL Parse → IR → Layout → SVG)
├── novelaidraw-react/        # [Reactラッパー] React コンポーネント (<NovelaidrawDiagram />)
├── novelaidraw-editor/       # [Webエディター] GitHub Pages で静的動作するライブプレビュー SPA
├── novelaidraw-cli/          # [CLIラッパー] コマンドラインから .ndraw → .svg 出力
├── docs/
│   ├── dev/                  # 開発仕様書・システム設計メモ
│   └── manual/               # ユーザー向け DSL 記法マニュアル
└── making/
    ├── logs/                 # 日次作業ログ
    └── notes/                # メイキング連載記事
```

### 各パッケージの責務境界

```mermaid
graph TD
    subgraph Core["コア層"]
        ND["novelaidraw<br/>(Pure TS: DSL解析 + レイアウト + SVG出力)"]
    end

    subgraph Wrappers["ラッパー・アプリ層"]
        NDR["novelaidraw-react<br/>(Reactコンポーネント)"]
        NDC["novelaidraw-cli<br/>(Node.js CLI出力)"]
        NDE["novelaidraw-editor<br/>(Webライブエディター / GitHub Pages)"]
    end

    subgraph Ecosystem["外部・既存システム"]
        NM["novelaid-markdown<br/>(コードブロック描画プラグイン)"]
        NE["novelaide<br/>(小説執筆エディター本体)"]
    end

    ND --> NDR
    ND --> NDC
    ND --> NDE
    NDR --> NM
    NM --> NE
```

* **`novelaidraw`（コア）**: ブラウザ DOM や React に依存しない Pure TypeScript 実装。Node.js（CLI/テスト）とブラウザ（React/Editor）の双方で同一の SVG 文字列を返します。
* **`novelaidraw-react`**: `novelaidraw` の非同期 `renderResult()` をラップした React コンポーネント（`<NovelaidrawDiagram />`）、ブラウザ標準 Canvas API による高解像度 PNG 変換・書き出し API、および `PointerEvent` / `WheelEvent` による `interactive` ズーム／パン基盤を提供します（追加外部依存ゼロ、React 18 / 19 互換）。将来の `novelaid-markdown` / `novelaide` でもそのまま拡大表示・PNG 出力を再利用できるよう、UI 枠のないロジック層をここに集約しています。
* **`novelaidraw-editor`**: Vite の `base: './'` を設定し、バックエンド不要で GitHub Pages 上でそのまま実行可能な静的 Web アプリ（SPA）。`novelaidraw-react` の PNG 保存およびズーム／パン操作をヘッダー・プレビューバーへ統合しています。
* **`novelaidraw-cli`**: ローカルの `.ndraw` ファイルを読み込み、`.svg` ファイルとして書き出すコマンドラインツール。

---

## 3. 技術スタック選定と代替技術比較

### 3.1 パーサー基盤：`YAML Frontmatter` ＋ `Langium`

| 比較対象 | 長所 | 短所 | 採用判断 |
| :--- | :--- | :--- | :--- |
| **Langium** | ・Mermaid v10/v11（`@mermaid-js/parser`）でも採用実績<br/>・`.langium` 文法から TypeScript AST 型定義を自動生成<br/>・将来的に `novelaidraw-editor` や `novelaide`（Monaco Editor）へ LSP（補完・診断）をそのまま展開可能 | ・文法変更時に `langium generate` が必要 | **採用**（本体 DSL 解析） |
| **Chevrotain** | ・コード生成不要、軽量 | ・AST 型定義や LSP を自前実装する必要がある | 見送り（Langium 内部で利用） |
| **Peggy (PEG)** | ・依存ゼロで軽量 | ・LSP 自動生成がない | 見送り |
| **YAML 単体 / 独自行解析** | ・実装が最速 | ・`A === B -> C, D` 等の複合演算子や構文エラー行特定に限界 | 一部採用（先頭フロントマター部のみ `yaml` を使用） |

* **設計上の決定**:
  - `novelaid-markdown` の `radar` 記法等との親和性を保つため、先頭 `--- ... ---` のメタデータ（`title`, `theme`, `direction`, `layout` 等）は `yaml` で前処理抽出し、ダイアグラム本体を **Langium（`EmptyFileSystem` によるブラウザ互換モード）** でパースするハイブリッド方式とします。

### 3.2 レイアウトエンジン：`ELKjs` ＋ `Graph IR`（中間表現）

| 比較対象 | 相関図適性 | 家系図適性 | 採用判断 |
| :--- | :--- | :--- | :--- |
| **ELKjs (`elkjs`)** | **◎**（2段階 `stress`＋Pure TS 全方位ルーティング／`layered` 階層切替） | **○〜◎**（婚姻結合ノード＋世代レイヤー制約＋直交配線で対応可能） | **採用** |
| **Dagre** | ○（単純有向グラフ向き） | △（夫婦横並び固定やT字分岐に弱い） | 見送り |
| **Graphviz WASM** | ○ | ○（`rank=same` 可） | 見送り（人物カードの独自SVG構築自由度が低い） |

* **設計上の決定**:
  - AST から直接 ELK グラフを構築せず、間に **`Graph IR`（中間表現）** を定義します。
  - **人物相関図（`relation`）**:
    - 既定は **360° 全方位レイアウト（`layout: 'organic'`）** とします。グループ内部（ELK `stress`＋矩形分離）→ ルート層マクロ集約配置（ELK `stress`＋矩形分離）→ グループ内向き最適化（4通り反転からクロスエッジ総距離最小を選択）の 2 段階アルゴリズムで全方位に配置し、Pure TS の 360° 矩形外周クリッピング・ポート分散・障害物カード回避ウェイポイント・衝突回避ラベル配置を適用します。障害物のない単独関係線はすっきりした直線（`L`）、同一ペアの双方向／並列関係線は対称な紡錘ベジェカーブ（`C`）、中間に他カードがある場合は回避スプライン（`C`）として描画します。
    - 一方向の階層フローとして描画したい場合向けに `layout: 'layered'` も維持しており、この場合は `ELKjs` の `layered`（`INCLUDE_CHILDREN` ＋ `POLYLINE`）＋制御点クレンジング・Catmull-Rom スプライン補間で描画します。
  - **家系図（`family`）**: DSL の `A === B -> C, D` を IR から ELK グラフへ変換する際、**婚姻結合ノード（Union Node）** を自動生成します。親の世代から子どもの世代へのトポロジカルソートで世代番号（`elk.partitioning.partition`）を自動計算し、夫婦を同世代に保ったまま婚姻二重線と T字型直交ルーティング（`ORTHOGONAL`）で配置します。
  - ブラウザ・Node.js 双方でのバンドル互換性のため、`elkjs/lib/elk.bundled.js` を利用します。

### 3.3 SVG 出力・テキスト計測・テーマ対応

* **DOM 非依存 SVG 生成**: `document.createElementNS` を使わず文字列テンプレートで組み立てることで、CLI とブラウザで完全同一の出力を保証します。
* **East Asian Width ベースの文字幅推定**: DOM の `getBBox()` に頼らず、全角文字・半角文字の幅比率から人物カード・ラベルサイズを算出します。
* **3テーマ標準対応**: `novelaide` シリーズ設計理念に合わせ、`light` / `dark` / `sepia` の3テーマを `THEME_PALETTES` に基づくインライン属性（`fill` / `stroke` 等）として自己完結出力します（外部 CSS 非依存のため単体 SVG 閲覧およびブラウザ Canvas での PNG 変換でも色崩れしません）。

---

## 4. 処理パイプラインと公開 API

```mermaid
flowchart LR
    DSL["入力テキスト (DSL)"] --> FM["Frontmatter 抽出<br/>(yaml)"]
    FM --> PP["前処理: 行末 ';' 補完<br/>(preprocessDsl)"]
    PP --> LG["構文解析<br/>(Langium Parser)"]
    LG --> IR["Graph IR 構築<br/>(ast-to-ir / 2パス名寄せ)"]
    IR --> ELK["レイアウト計算<br/>(ELKjs)"]
    ELK --> SVG["SVG 文字列生成<br/>(Pure TS Renderer)"]
```

### コアライブラリ公開 API（`novelaidraw`）

```typescript
// 基本レンダリング（SVG文字列を返す。errorMode: 'svg' でエラー表示SVG返却にも対応）
export function render(code: string, options?: RenderOptions): Promise<string>;

// 例外を投げず { svg, hasError, diagnostics } を返す（React / エディター統合推奨）
export function renderResult(code: string, options?: RenderOptions): Promise<RenderResult>;

// レイアウトせず高速に構文診断情報配列を返す
export function validate(code: string): NovelaidrawDiagnostic[];

// 構文解析のみ（AST → Graph IR）
export function parse(code: string): GraphIR;

// レイアウト計算のみ（Graph IR → 座標付きグラフ）
export function layout(ir: GraphIR, options?: RenderOptions): Promise<PositionedGraph>;

// 座標確定済みグラフから SVG 文字列を生成
export function renderSvgFromLayout(graph: PositionedGraph): string;

// エラー表示用 SVG の判定・直接描画
export function isErrorSvg(svg: string): boolean;
export function renderErrorSvg(input: string, diagnostics: NovelaidrawDiagnostic[], options?: RenderOptions): string;
```

* このほか、コアからはチートシート・図種判定（`SYNTAX_CHEATSHEET`, `detectDiagramKind`）、テキスト整形（`preprocessDsl`, `parseNovelRichText`, `stripNovelSyntax`, `splitDisplayLines`）、および `novelaide`（Monaco Editor）向けインテリセンス・Monarch 定義 API も公開しています（詳細は [05_小説執筆者向けDSL改善計画とエラー表示仕様.md](./05_小説執筆者向けDSL改善計画とエラー表示仕様.md) および [07_novelaide向けインテリセンス連携仕様.md](./07_novelaide向けインテリセンス連携仕様.md) を参照）。

### ラッパー・アプリ利用形態

* **React (`novelaidraw-react`)**:
  - 基本埋め込み（既定 `interactive={false}`）：`<NovelaidrawDiagram code={dsl} theme="dark" />`
  - ズーム／パン有効化：`interactive`・`wheelZoom`（`'ctrl'` 既定 / `'always'` / `'none'`）・`showControls`（既定 `true`）・`minScale` / `maxScale`・`initialFit` / `fitPadding`・`fitResetKey`・`onTransformChange` に対応。`forwardRef<NovelaidrawDiagramHandle>` 経由で `zoomIn()` / `zoomOut()` / `setZoom()` / `resetZoom()` / `fitToView()` / `getSvg()` / `toPngBlob()` / `downloadPng()` を操作可能。
  - プレビュー視点の保護：`fitResetKey` 変化時やエラー状態切替時のみ自動フィットを再実行し、通常のライブ編集中は現在の拡大率・パン位置を保持します。
  - PNG 出力 API（DOM 完結・高解像度 `scale: 2` 既定・`maxDimension: 8192` 上限ガード付き）：`svgToPngBlob(svg, options?)`, `svgToPngDataUrl(svg, options?)`, `downloadPng(svg, filename?, options?)`, `copyPngToClipboard(svg, options?)`, `parseSvgDimensions(svg)`。エラー表示用 SVG（`isErrorSvg`）は誤出力を防止します。
* **CLI (`novelaidraw-cli`)**: `novelaidraw input.ndraw -o output.svg`（`-` で標準入力読み込み対応）
* **Web エディター (`novelaidraw-editor`)**: `vite build` による静的ファイルをそのまま GitHub Pages 等へ配信可能（`base: './'`）。ヘッダーに `SVGコピー` / `SVG保存` / `PNG保存`（2x 高解像度・エラー時無効化）、プレビューバーに `−` / `100%` / `+` / `全体表示` ズームコントロールを搭載。

* 詳細はユーザー向けマニュアル [01_DSL記法マニュアル.md](../manual/01_DSL記法マニュアル.md) を参照してください。
