# novelaidraw

小説執筆エディター `novelaide` / `novelaid-markdown` 向けの、簡易テキスト（DSL）から **人物相関図（`relation`）** や **家系図（`family`）** などの SVG ダイアグラムを生成するライブラリ群です。

---

## Web ライブエディター・公式ドキュメント（GitHub Pages）

ブラウザ上ですぐに DSL の記述と SVG プレビューを試せます。

* 🎨 **[Web ライブエディター (`novelaidraw-editor`) を開く (GitHub Pages)](https://mituha.github.io/novelaidraw/)**
* 📚 **[公式ドキュメントポータル](https://mituha.github.io/novelaidraw/docs/)**
* 📖 **[DSL 記法マニュアル](https://mituha.github.io/novelaidraw/docs/manual/01_DSL記法マニュアル.html)**
* 🛠️ **[開発者向け仕様書一覧](https://mituha.github.io/novelaidraw/docs/dev/)**
* 📝 **[開発メイキング連載](https://mituha.github.io/novelaidraw/docs/notes/)**

### 画面イメージ・描画サンプル

#### `novelaidraw-editor`（Web ライブプレビュー）
![novelaidraw-editor 画面](./docs/manual/images/03_Webエディター_人物相関図.png)

#### 人物相関図（`relation`）の出力例
![人物相関図の出力例](./docs/manual/images/01_人物相関図_プレビュー.png)

#### 家系図（`family`）の出力例
![家系図の出力例](./docs/manual/images/02_家系図_プレビュー.png)

#### 間取り図・フロアプラン（`floor`）の出力例
![間取り図の出力例](./docs/manual/images/06_間取り図_プレビュー.png)

---

## パッケージ構成（モノレポ）

| パッケージ | 役割 | npm 公開 | 詳細ドキュメント |
| :--- | :--- | :---: | :--- |
| **`novelaidraw`** | コアライブラリ（Langium DSL パーサー + ELKjs レイアウト + Pure TS SVG 出力） | ○ | [novelaidraw/README.md](./novelaidraw/README.md) |
| **`novelaidraw-react`** | React 用コンポーネントラッパー（`<NovelaidrawDiagram />`） | ○ | [novelaidraw-react/README.md](./novelaidraw-react/README.md) |
| **`novelaidraw-cli`** | コマンドライン（CLI）用 SVG 変換ツール | ○ | [novelaidraw-cli/README.md](./novelaidraw-cli/README.md) |
| `novelaidraw-editor` | GitHub Pages 向け Web ライブプレビューエディター | - (Webアプリ) | [novelaidraw-editor/README.md](./novelaidraw-editor/README.md) |

---

## 開発環境のセットアップ・コンパイル・テスト

```powershell
# 依存パッケージのインストール（ルートで実行）
npm install

# 全パッケージの一括ビルド（Langium文法生成 → コア → React → Editor → CLI）
npm run build

# テスト実行
npm test

# Web エディターのローカル開発サーバー起動
npm run dev

# npm 公開前のパッケージ内容確認（ドライラン）
npm run publish:dry-run
```

---

## リポジトリ内ドキュメント

* [基本設計仕様書](./docs/dev/01_novelaidraw基本設計仕様.md)
* [GitHub Pages 公開仕様書](./docs/dev/02_GitHubPages公開仕様.md)
* [npm パッケージ公開・運用仕様書](./docs/dev/03_npmパッケージ公開・運用仕様.md)
* [間取り図および人物配置機能仕様書](./docs/dev/04_間取り図および人物配置機能仕様.md)
* [DSL 記法マニュアル](./docs/manual/01_DSL記法マニュアル.md)
* [メイキング連載記事目次](./making/notes/index.md)
