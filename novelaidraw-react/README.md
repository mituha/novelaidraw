# novelaidraw-react

小説向け人物相関図・家系図・間取り図描画ライブラリ `novelaidraw` の **React コンポーネントラッパー** です。通常の埋め込み表示に加え、追加依存ゼロの **ズーム／パン操作（`interactive` モード）** と **高解像度 PNG 出力 API** も提供します（React 18 / 19 対応）。

* 🎨 **[Web ライブエディター (GitHub Pages)](https://mituha.github.io/novelaidraw/)**
* 📚 **[公式ドキュメントポータル](https://mituha.github.io/novelaidraw/docs/)**
* 📖 **[DSL 記法マニュアル](https://mituha.github.io/novelaidraw/docs/manual/01_DSL記法マニュアル.html)**
* 🔗 **[GitHub リポジトリ](https://github.com/mituha/novelaidraw)**

---

## インストール

```bash
npm install novelaidraw-react novelaidraw
```

※ `react`（`^18.0.0 || ^19.0.0`）および `react-dom` がピア依存関係として必要です。

---

## 使用方法

```tsx
import { NovelaidrawDiagram } from 'novelaidraw-react';

const dsl = `---
title: 登場人物相関図
theme: dark
---
relation
alice "アリス" [ruby: "ありす", role: "主人公"]
bob "ボブ" [role: "相棒"]
alice <--> bob : "バディ"
`;

export function CharacterRelation() {
  return (
    <NovelaidrawDiagram
      code={dsl}
      theme="sepia"
      onError={(err) => console.error('Render error:', err)}
    />
  );
}
```

![人物相関図の出力例](../docs/manual/images/01_人物相関図_プレビュー.png)

### ズーム／パン操作・PNG 保存と組み合わせて使う例

```tsx
import { useRef } from 'react';
import { NovelaidrawDiagram, type NovelaidrawDiagramHandle } from 'novelaidraw-react';

export function InteractiveDiagram({ code }: { code: string }) {
  const diagramRef = useRef<NovelaidrawDiagramHandle>(null);

  return (
    <div style={{ width: '100%', height: 500 }}>
      <button onClick={() => diagramRef.current?.downloadPng('diagram.png')}>
        PNG 保存 (2x)
      </button>
      <NovelaidrawDiagram
        ref={diagramRef}
        code={code}
        width="100%"
        height="100%"
        interactive
        wheelZoom="ctrl"
      />
    </div>
  );
}
```

### `NovelaidrawDiagramProps`

| Prop | 型 | 説明 |
| :--- | :--- | :--- |
| `code` | `string` | 必須。描画する `novelaidraw` DSL テキスト。 |
| `theme` | `'light' \| 'dark' \| 'sepia'` | テーマを上書きします。 |
| `direction` | `'DOWN' \| 'RIGHT' \| 'UP' \| 'LEFT'` | レイアウト方向を上書きします。 |
| `layout` | `'organic' \| 'layered'` | 相関図のレイアウト方式を上書きします。 |
| `title` | `string` | 図のタイトルを上書きします。 |
| `width` | `string \| number` | コンテナ要素の CSS 幅（既定: `'100%'`）。 |
| `height` | `string \| number` | コンテナ要素の CSS 高さ（既定: `interactive ? '100%' : 'auto'`）。 |
| `className` | `string` | コンテナ要素へ付与する CSS クラス。 |
| `style` | `CSSProperties` | コンテナ要素へ付与するインラインスタイル。 |
| `errorDisplay` | `'svg' \| 'text'` | エラー時の表示方法（既定: `'svg'`＝エラー案内 SVG / `'text'`＝`<pre>` テキスト）。 |
| `interactive` | `boolean` | ドラッグ移動・ホイール拡大縮小・2本指ピンチを有効化（既定: `false`）。 |
| `wheelZoom` | `'ctrl' \| 'always' \| 'none'` | ホイールによるズーム条件（既定: `'ctrl'`＝Ctrl/Cmd+ホイールまたはトラックパッドピンチ）。 |
| `showControls` | `boolean` | `interactive` 時に右下の組み込みズーム操作バーを表示するか（既定: `true`）。 |
| `minScale` | `number` | 最小ズーム倍率（既定: `0.2`）。 |
| `maxScale` | `number` | 最大ズーム倍率（既定: `4`）。 |
| `initialFit` | `boolean` | 初期表示時にビューポート全体へ自動フィットするか（既定: `true`）。 |
| `fitPadding` | `number` | 全体フィット時の余白 px（既定: `24`）。 |
| `fitResetKey` | `string \| number` | この値が変化したときに自動フィットを再実行します（例: プリセット切替 ID）。 |
| `onTransformChange` | `(transform: ViewportTransform) => void` | 拡大率・移動座標 `{ scale, x, y }` 更新時のコールバック。 |
| `onError` | `(error: Error) => void` | パースまたは描画エラー時のコールバック。 |
| `onDiagnostics` | `(diagnostics: NovelaidrawDiagnostic[]) => void` | 構文診断情報の更新コールバック。 |
| `onRender` | `(svg: string) => void` | 正常な SVG 生成成功時のコールバック。 |

### `NovelaidrawDiagramHandle`（`ref` 経由の命令的 API）

| メソッド | 説明 |
| :--- | :--- |
| `zoomIn()` / `zoomOut()` | ビューポート中心基準で 1 段階拡大 / 縮小します。 |
| `setZoom(scale)` | ビューポート中心基準で指定倍率へ設定します。 |
| `resetZoom()` | 100% 表示にリセットして中央へ配置します。 |
| `fitToView()` | 図全体がビューポート内に収まるようフィット表示します。 |
| `getSvg()` | 正常に描画された最新の SVG 文字列を返します（エラー時は空文字）。 |
| `toPngBlob(options?)` | 現在の正常 SVG を PNG `Blob` へ変換します。 |
| `downloadPng(filename?, options?)` | 現在の正常 SVG を PNG ファイルとしてダウンロードします。 |

### スタンドアロン PNG 出力ユーティリティ

SVG 文字列から直接 PNG を生成したい場合（ブラウザ環境向け、`PngExportOptions`: `{ scale?: number /* 既定 2 */, backgroundColor?: string, maxDimension?: number /* 既定 8192 */ }`）に利用できます。

| 関数 | 説明 |
| :--- | :--- |
| `svgToPngBlob(svg, options?)` | SVG 文字列を高解像度 PNG `Blob` へ変換します（エラー用 SVG は拒否）。 |
| `svgToPngDataUrl(svg, options?)` | SVG 文字列を `data:image/png;base64,...` 文字列へ変換します。 |
| `downloadPng(svg, filename?, options?)` | SVG 文字列を PNG 画像としてブラウザダウンロードします。 |
| `copyPngToClipboard(svg, options?)` | PNG 画像をクリップボードへコピーします（対応ブラウザ向け）。 |
| `parseSvgDimensions(svg)` | SVG ルートの `viewBox` または `width`/`height` から固有寸法を抽出します。 |

---

## 開発用のコンパイル・テスト方法

`novelaidraw-react` はワークスペース内の `novelaidraw` に依存しているため、初回やコア更新時は先に `novelaidraw` をビルドしてください。

```bash
# 先にコアライブラリをビルド
npm run build -w novelaidraw

# novelaidraw-react の型チェック・ビルド (dist/index.js, dist/index.cjs, dist/index.d.ts)
npm run build -w novelaidraw-react

# 単体テストの実行 (Vitest)
npm test -w novelaidraw-react
```
