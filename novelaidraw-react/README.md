# novelaidraw-react

小説向け人物相関図・家系図描画ライブラリ `novelaidraw` の **React コンポーネントラッパー** です。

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

### `NovelaidrawDiagramProps`

| Prop | 型 | 説明 |
| :--- | :--- | :--- |
| `code` | `string` | 必須。描画する `novelaidraw` DSL テキスト。 |
| `theme` | `'light' \| 'dark' \| 'sepia'` | テーマを上書きします。 |
| `direction` | `'DOWN' \| 'RIGHT' \| 'UP' \| 'LEFT'` | レイアウト方向を上書きします。 |
| `title` | `string` | 図のタイトルを上書きします。 |
| `width` | `string \| number` | コンテナ要素の CSS 幅（既定: `'100%'`）。 |
| `height` | `string \| number` | コンテナ要素の CSS 高さ（既定: `'auto'`）。 |
| `className` | `string` | コンテナ要素へ付与する CSS クラス。 |
| `style` | `CSSProperties` | コンテナ要素へ付与するインラインスタイル。 |
| `onError` | `(error: Error) => void` | パースまたは描画エラー時のコールバック。 |
| `onRender` | `(svg: string) => void` | SVG 生成成功時のコールバック。 |

---

## 開発用のコンパイル方法

`novelaidraw-react` はワークスペース内の `novelaidraw` に依存しているため、初回やコア更新時は先に `novelaidraw` をビルドしてください。

```bash
# 先にコアライブラリをビルド
npm run build -w novelaidraw

# novelaidraw-react の型チェック・ビルド (dist/index.js, dist/index.cjs, dist/index.d.ts)
npm run build -w novelaidraw-react
```
