# novelaidraw

小説執筆向けの **人物相関図（`relation`）** や **家系図（`family`）** を簡易テキスト（DSL）から自己完結した SVG 文字列として生成する、Pure TypeScript コアライブラリです。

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
direction: RIGHT
---
relation

group hero_party "勇者一行" {
  alice "アリス" [ruby: "ありす", role: "勇者", color: "#38bdf8"]
  bob "ボブ" [role: "魔法使い"]
}

carol "キャロル" [role: "魔王", color: "#ef4444"]

alice --> bob : "信頼" [type: ally]
bob ==> alice : "片想い" [type: love]
alice <--> carol : "宿敵" [type: rival]
`;

const svgString = await render(dsl);
```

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

### 公開 API

| 関数 | 説明 |
| :--- | :--- |
| `render(code, options?)` | DSL を解析・レイアウトし、SVG 文字列（`Promise<string>`）を返します。 |
| `parse(code)` | DSL を構文解析し、中間表現 `GraphIR` を返します。 |
| `layout(ir, options?)` | `GraphIR` を ELKjs でレイアウトし、`PositionedGraph` を返します。 |
| `renderSvgFromLayout(graph)` | `PositionedGraph` から SVG 文字列を生成します。 |

#### `RenderOptions`

| オプション | 型 | 説明 |
| :--- | :--- | :--- |
| `theme` | `'light' \| 'dark' \| 'sepia'` | カラーテーマを上書きします。 |
| `direction` | `'DOWN' \| 'RIGHT' \| 'UP' \| 'LEFT'` | レイアウト展開方向を上書きします（相関図既定: `RIGHT` / 家系図既定: `DOWN`）。 |
| `title` | `string` | タイトル文字列を上書きします。 |
| `padding` | `number` | キャンバス外周余白 (px)（既定: `24`）。 |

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
