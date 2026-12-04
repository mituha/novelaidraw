# novelaidraw

小説執筆エディター `novelaide` / `novelaid-markdown` 向けの、簡易テキスト（DSL）から **人物相関図（`relation`）**・**家系図（`family`）**・**間取り図（`floor`）**・**プロット図（`plot`）** および共通吹き出し注釈（`note`）などの SVG ダイアグラムを生成するライブラリ群です。

* **小説執筆者に寄り添った DSL**：カクヨム互換のルビ（`漢字《よみ》`）・傍点（`《《...》》`）、ID／引用符／属性キー省略、エイリアス名寄せ、1行内 `/n` 改行に対応
* **4 種類の小説向け図表**：相関図の全方位配置（`organic`）と階層配置（`layered`）、婚姻・養子・故人表現の家系図、ドア開閉・施錠・室内9方位の間取り図、視点別断片を統合し実日付へ曜日を自動追記・アリバイ矛盾を検出するプロット図（横／縦スイムレーン）をサポート
* **日本語エラー表示 SVG ＆ 編集支援**：`novelaidraw-editor` 上の常時表示チートシート・`Tab` インデント・ズーム／パン・2x 高解像度 PNG 保存に加え、`novelaide`（Monaco Editor）向けインテリセンス API も完備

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

#### プロット図（`plot`）の出力例（スイムレーン ／ シーン図）
![プロット図の出力例](./docs/manual/images/15_プロット図_プレビュー.png)
![プロット図（シーン図）の出力例](./docs/manual/images/17_プロット図_シーン図_プレビュー.png)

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

# Playwright 実ブラウザ E2E 検証 ＆ マニュアル用スクリーンショット撮影
npm run capture:screenshots

# npm 公開前のパッケージ内容確認（ドライラン）
npm run publish:dry-run
```

---

## リポジトリ内ドキュメント

* [基本設計仕様書](./docs/dev/01_novelaidraw基本設計仕様.md)
* [GitHub Pages 公開仕様書](./docs/dev/02_GitHubPages公開仕様.md)
* [npm パッケージ公開・運用仕様書](./docs/dev/03_npmパッケージ公開・運用仕様.md)
* [間取り図および人物配置機能仕様書](./docs/dev/04_間取り図および人物配置機能仕様.md)
* [小説執筆者向け DSL 改善計画とエラー表示仕様書](./docs/dev/05_小説執筆者向けDSL改善計画とエラー表示仕様.md)
* [DSL パーサーと Langium 構文解析技術仕様書](./docs/dev/06_DSLパーサーとLangium構文解析技術仕様.md)
* [novelaide 向けインテリセンス連携仕様書](./docs/dev/07_novelaide向けインテリセンス連携仕様.md)
* [プロット図機能仕様書](./docs/dev/08_プロット図機能仕様.md)
* [DSL 記法マニュアル](./docs/manual/01_DSL記法マニュアル.md)
* [メイキング連載記事目次](./making/notes/index.md)
