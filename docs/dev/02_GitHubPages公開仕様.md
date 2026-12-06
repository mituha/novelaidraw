# システム設計 - GitHub Pages 公開仕様書（パターン A-2）

[← 開発仕様書一覧に戻る](./index.md) ｜ [ドキュメントトップ](../index.md)

## 1. 概要

本仕様書は、`novelaidraw` リポジトリにおける **GitHub Pages を用いた Web エディター（`novelaidraw-editor`）および公式ドキュメントの統合公開アーキテクチャ** を定義します。

本リポジトリでは、Web 上からすぐに人物相関図・家系図・間取り図を試せる体験を優先する **パターン A-2（ルート直下に Web エディター、`/docs/` 配下にドキュメント一式を併設）** を採用します。

---

## 2. 公開 URL 構成

- **公開ベース URL**: `https://mituha.github.io/novelaidraw/`
- **Jekyll テーマ**: `jekyll-theme-cayman`（`novelaide` ドキュメントと統一したダーク／ライト切替・Mermaid 自動描画に対応）

| URL パス | 配信元・ビルド方式 | 内容 |
| :--- | :--- | :--- |
| `/` | `novelaidraw-editor/dist/*`（Vite SPA） | **`novelaidraw-editor`（人物相関図・家系図・間取り図ライブプレビュー）** |
| `/docs/` | `docs/index.md`（Jekyll） | ドキュメントポータルトップ |
| `/docs/manual/` | `docs/manual/`（Jekyll） | DSL 記法マニュアル一覧・各マニュアル |
| `/docs/dev/` | `docs/dev/`（Jekyll） | 開発仕様書一覧・設計仕様 |
| `/docs/notes/` | `making/notes/`（Jekyll 動的マージ） | メイキング連載記事一覧・各記事 |

---

## 3. コンテキスト分離とハイブリッド統合ビルド設計

### 3.1 リポジトリ内の分離と相対パス整合性

ローカルリポジトリ内では、`docs/`（ユーザー・開発者向け公開ドキュメント）と `making/`（システム構築・運用ログとメイキング連載記事）を物理的に分離しています。

GitHub Actions 上では、一時ディレクトリ `public_site/` にドキュメント資材を集約して Jekyll で `_site/` へビルドしたのち、Vite でビルドした `novelaidraw-editor/dist/` の静的ファイルを `_site/` ルートへ上書き統合します。

```mermaid
flowchart LR
    subgraph LocalRepo ["ローカルリポジトリ (コンテキスト分離)"]
        ED["novelaidraw-editor/<br/>(Vite + React SPA)"]
        D["docs/<br/>(index.md, manual/, dev/, _layouts/, assets/)"]
        M["making/notes/<br/>(連載記事, index.md)"]
    end

    subgraph CI ["GitHub Actions (.github/workflows/pages.yml)"]
        B["npm ci &amp;&amp; npm run build<br/>(novelaidraw-editor/dist)"]
        P["public_site/<br/>├── _config.yml, _layouts/, assets/<br/>└── docs/ (manual/, dev/, notes/)"]
        J["Jekyll Build (→ _site/)"]
        MRG["_site/ ルートへ<br/>novelaidraw-editor/dist/* を統合"]
    end

    subgraph Pages ["GitHub Pages"]
        W1["/ (Webエディター直結)"]
        W2["/docs/ (manual/, dev/, notes/)"]
    end

    ED --> B --> MRG
    D --> P
    M --> P
    P --> J --> MRG
    MRG --> W1
    MRG --> W2
```

### 3.2 相対パスリンクの一致

`making/notes/` 内の連載記事からは、仕様書やマニュアルへ `../../docs/dev/〇〇.md` のように相対パスでリンクしています。

`public_site/docs/notes/` にコピーして配置することで、公開先 URL 上でも `../../docs/dev/...` がサイトのルート直下 `/docs/dev/...` にそのまま解決されるため、ローカルリポジトリと GitHub Pages の双方でリンク切れが発生しません。

### 3.3 Jekyll レイアウト・Mermaid 自動描画仕様

* [docs/_layouts/default.html](../_layouts/default.html) および [docs/assets/css/style.scss](../assets/css/style.scss) を配置し、`novelaide` ドキュメントと統一したダーク／ライト自動追従・手動切替トグルを実装します。
* Markdown 内の ` ```mermaid ` ブロックはクライアント側で Mermaid v10（CDN）により動的に SVG 描画され、テーマ切替に追従します。
* Web エディター（`novelaidraw-editor`）は Vite で `base: './'` を指定しているため、サブパス `/novelaidraw/` 上でもアセットが `./assets/...` として正しく読み込まれます。また、エディターヘッダーの「📖 ドキュメント」リンク（`./docs/`）からドキュメントポータルへ相互移動できます。

---

## 4. GitHub Actions ワークフロー（`.github/workflows/pages.yml`）

* **トリガー**: `main` ブランチへのプッシュ、および手動実行（`workflow_dispatch`）
* **権限**: `contents: read`, `pages: write`, `id-token: write`
* **実行順序**:
  1. `actions/checkout@v7` ＋ `actions/setup-node@v7`（Node.js 22）＋ `npm ci` ＋ `npm run build`
  2. `actions/configure-pages@v6` 実行後、`public_site/` を構築し、`actions/jekyll-build-pages@v1` で `_site/` を生成
  3. `sudo chown -R "$(id -u):$(id -g)" _site` で `_site/` の所有権を実行ユーザー（`runner`）に戻した上で、`cp -r novelaidraw-editor/dist/* _site/` でエディターをルート直下に配置
     （※`actions/jekyll-build-pages@v1` は Docker コンテナ内の `root` 権限で実行されるため、所有権変更を行わないと後続ステップでのファイルコピーが `Permission denied` になります。また、エディター側のアセットは `_site/assets/index-*.js`、Jekyll 側の CSS は `_site/assets/css/style.css` となるため衝突しません）
  4. `actions/upload-pages-artifact@v5` および `actions/deploy-pages@v5` で公開

---

## 5. GitHub リポジトリ初期設定手順

GitHub 上でデプロイ先を有効化するため、一度だけ以下の設定が必要です。

1. GitHub リポジトリの **Settings** タブを開く。
2. 左メニューから **Pages** を選択する。
3. **Build and deployment** の **Source** を「**`GitHub Actions`**」に変更する。
4. `main` ブランチへのプッシュ後、Actions が成功すると `https://mituha.github.io/novelaidraw/` にて `novelaidraw-editor` および `/docs/` が公開されます。

---

## 6. スクリーンショット自動撮影基盤（`scripts/capture-screenshots.js`）

マニュアル・README・メイキング記事のスクリーンショットを最新 UI に保ち続けるため、Playwright を用いた自動撮影スクリプトを用意しています。

```powershell
# novelaidraw-editor ビルド後に撮影を実行
npm run build -w novelaidraw-editor
npm run capture:screenshots
```

* **`scripts/capture-screenshots.js`**: `novelaidraw-editor/dist` をローカル静的サーバーで起動し、ヘッドレス Chrome/Edge（`deviceScaleFactor: 2`）で全 14 枚のスクリーンショット（`01_人物相関図_プレビュー.png` 〜 `14_家系図_簡略記法_プレビュー.png`）を `docs/manual/images/` に撮影し、`making/notes/images/` へもフラット構成でコピー配置します。
* あわせて Playwright 上で以下の自動動作検証（E2E）も実施します：
  - `<textarea>` の `Tab` / `Shift+Tab` / `Enter` インデントおよびチートシート図種自動切替・英字チップ＋日本語ツールチップ・クリック挿入の検証
  - プレビュー領域のズームボタン（`+` / `−` / `100%` / `全体表示`）・ドラッグパン・ホイールズームの検証
  - `PNG保存` ボタンによる 2x 高解像度 PNG ダウンロード（PNG シグネチャ・IHDR ピクセル寸法・文法エラー時のボタン無効化）の検証
* GitHub Actions のビルド時には `docs/manual/images/` および `making/notes/images/` がそのまま `public_site/docs/` 配下にコピーされるため、GitHub Pages 上でも追加設定なしで画像が表示されます。
