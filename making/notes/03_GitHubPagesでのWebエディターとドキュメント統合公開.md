# 第3回：GitHub Pages での Web エディターとドキュメントの統合公開 —— Vite SPA と Jekyll のハイブリッドビルド

こんにちは！ 小説執筆用エディター `novelaide` 向けのダイアグラム描画ライブラリ **`novelaidraw`** の開発メイキング連載第3回です。

[第2回](./02_LangiumとELKjsによるコア実装とWebエディター構築.md) までで、`novelaidraw` のコアエンジンと 3 つのラッパー／アプリ（React・Web エディター・CLI）の最小構成がローカルで動くようになりました。今回は、Web 上から誰でもすぐに人物相関図・家系図を試せるようにするため、**GitHub Pages での `novelaidraw-editor` とドキュメント群の統合公開パイプライン** を構築します。

---

## 1. 今回の課題と入力したプロンプト

GitHub Pages で公開するにあたって、次の 2 点を同時に満たす構成を検討しました（[作業ログ](../logs/2026-11-28.md) より）。

> /plan github pages でのnovelaidaw-editor表示について検討、計画してください

1. **`novelaidraw-editor`（React + Vite の静的 SPA）** を GitHub Pages 上でそのまま動かしたい。
2. **公式ドキュメント（`docs/manual/`, `docs/dev/`）や本メイキング連載（`making/notes/`）** も Web 上で読めるようにしつつ、ローカルリポジトリでは `docs/` と `making/` を分離したまま保ちたい。

検討した 3 つの公開URL案から、まずは最小構成で素早く GitHub Pages での動作を確認するため、次の方針が選択されました。

> 公開URLはA-2とします。実装順序としては、機能追加は後ろに回し、まず、github pagesでの動作が確認できるようにします。

---

## 2. AIによる設計・実装プロセス

パターン A-2 では、サイトのトップ（`/`）を開いた瞬間に Web エディターが起動し、ヘッダーの「📖 ドキュメント」リンクから `/docs/` 配下のポータルへ移動できる構成にしました（詳細は [GitHub Pages 公開仕様書](../../docs/dev/02_GitHubPages公開仕様.md) を参照）。

```mermaid
flowchart LR
    subgraph LocalRepo ["ローカルリポジトリ (分離維持)"]
        ED["novelaidraw-editor/<br/>(Vite SPA)"]
        D["docs/<br/>(index, manual/, dev/)"]
        N["making/notes/<br/>(連載記事)"]
    end

    subgraph CI ["GitHub Actions (pages.yml)"]
        VITE["npm run build<br/>(editor/dist/)"]
        PUB["public_site/<br/>└── docs/ (manual/, dev/, notes/)"]
        JEK["Jekyll Build (→ _site/)"]
        MRG["_site/ ルートへ<br/>editor/dist/* を統合"]
    end

    subgraph Pages ["GitHub Pages"]
        ROOT["/ : novelaidraw-editor"]
        DOCS["/docs/ : ポータル・マニュアル・連載"]
    end

    ED --> VITE --> MRG
    D --> PUB
    N --> PUB
    PUB --> JEK --> MRG
    MRG --> ROOT
    MRG --> DOCS
```

### ポイント1：Jekyll の動的マージ階層と相対リンクの整合

`making/notes/` 配下の連載記事から仕様書やマニュアルへのリンクは、`../../docs/dev/〇〇.md` のようにリポジトリルートを基準とした相対パスで記述しています。

GitHub Actions 上で一時フォルダ `public_site/docs/notes/` に `making/notes/` をコピーし、`public_site/docs/` 配下に `docs/manual/`・`docs/dev/` を配置すると、Web 公開後の URL 上でも `../../docs/dev/...` が `/docs/dev/...` を指すため、ローカル閲覧と GitHub Pages の双方でリンク切れが起きません。

### ポイント2：Vite SPA（`/`）と Jekyll（`/docs/`）の衝突しない統合と権限の注意点

1. まず `actions/jekyll-build-pages@v1` で `public_site/` を `_site/` にビルドします（`_site/docs/` 配下に HTML と `_site/assets/css/style.css` が生成されます）。
2. 続いて `sudo chown -R "$(id -u):$(id -g)" _site` で所有権を実行ユーザーに戻してから、`novelaidraw-editor/dist/*` を `_site/` 直下にコピーします。
   - **ハマりポイント（`Permission denied` 回避）**: `actions/jekyll-build-pages@v1` は Docker コンテナ内の `root` 権限で `_site/` を生成するため、所有権を戻さずに次のステップで `cp` を実行すると書き込み権限不足で失敗します。`chown` を挟むことで安全に統合できます。
   - エディターの `index.html` とハッシュ付き JS/CSS（`_site/assets/index-*.js`）はルートに配置され、Jekyll のドキュメント群（`_site/docs/`）やテーマ CSS（`_site/assets/css/style.css`）とパスが一切衝突しません。
   - Vite 側で `base: './'` を設定しているため、サブパス `/novelaidraw/` で公開されてもアセット読み込みが正常に動作します。

### ポイント3：最小ステップでのバージョン管理とドキュメント導線

将来の機能追加（PNG 書き出し、ズーム操作など）は後続フェーズに回し、今回は最小変更として [novelaidraw-editor](../../docs/dev/02_GitHubPages公開仕様.md) のヘッダーに `./docs/` への遷移ボタンを追加するのみにとどめました。`novelaidraw-editor` 側のコード更新に合わせて `npm version patch` により `v0.1.1` へバージョンを更新し、Jekyll 側も `novelaide` と統一したダーク／ライト切替＋Mermaid 自動描画レイアウトを導入しています。

---

## 3. ビルド・構成と画面の確認結果

* **公開サイト（GitHub Pages）**:
  - Web ライブエディター: https://mituha.github.io/novelaidraw/
  - 公式ドキュメントポータル: https://mituha.github.io/novelaidraw/docs/
* **`docs/` ポータル一式**: `_config.yml`、`_layouts/default.html`、`assets/css/style.scss`、`index.md`、`manual/index.md`、`dev/index.md` を整備。
* **`novelaidraw-editor`（`v0.1.1`）**: `npm run build` および `npm test` にて型チェック・全パッケージビルド・Vitest（10テスト）が正常完了。
* **`.github/workflows/pages.yml`**: `main` ブランチへのプッシュおよび手動トリガーで自動ビルド＆ GitHub Pages デプロイを行うワークフローを配置。

### 実際の画面（`novelaidraw-editor`）

#### 人物相関図のライブ編集画面
![Webエディター（人物相関図）](./images/03/03_Webエディター_人物相関図.png)

#### 家系図のライブ編集画面
![Webエディター（家系図）](./images/03/04_Webエディター_家系図.png)

---

## 4. まとめと次回予告

今回は、GitHub Pages で「開いてすぐ使える Web エディター（`/`）」と「整理された公式ドキュメント・メイキング連載（`/docs/`）」を共存させるハイブリッド公開パイプラインを構築しました。

GitHub リポジトリの `Settings → Pages → Source` を `GitHub Actions` に切り替えてプッシュすることで、公開 URL 上での実機確認が可能になります。次回は、実際の表示を確認しながらエディターの利便性向上（バンドル最適化、PNG 画像エクスポート、ズーム操作、図のレイアウト調整）を進めていく予定です。
