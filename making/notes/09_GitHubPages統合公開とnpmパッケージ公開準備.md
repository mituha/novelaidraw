# 第9回：GitHub Pages 統合公開と npm パッケージ公開準備

こんにちは！ `novelaidraw` 開発＆ガイド連載の第9回です。

どれだけ良い作図ツールや言語パーサーを作っても、使う人が自分の PC に開発環境をインストールしないと試せない状態では気軽に触ってもらえません。また、`novelaide` 本体の Markdown 描画プラグイン（`novelaid-markdown`）や CLI ツールから組み込んで使うためには、きちんとした npm パッケージとしての体裁と README が不可欠です。

今回は、`novelaidraw` を世の中に出すためのインフラ・パッケージ整備として実施した **「GitHub Pages への Web エディター＋ドキュメント統合公開」** と **「npm パッケージ公開準備＆ `dry-run` 検証」** のメイキングをご紹介します！

> 👉 **公開中のサイトはこちら**
> * **Web ライブエディター**: https://mituha.github.io/novelaidraw/
> * **公式ドキュメントポータル**: https://mituha.github.io/novelaidraw/docs/

---

## 1. GitHub Pages 公開：Web エディター（`/`）とドキュメント（`/docs/`）の統合

### 公開方針と入力したプロンプト

Web 上で公開する際、「最初に開くトップページは何にすべきか？」を検討しました（[作業ログ 2026-11-28](../logs/2026-11-28.md) より）。

> /plan github pages でのnovelaidaw-editor表示について検討、計画してください

> 公開URLはA-2とします。実装順序としては、機能追加は後ろに回し、まず、github pagesでの動作が確認できるようにします。

URL 構成案の中から選ばれた **パターン A-2** は、**ルート `/` を開いた瞬間に Web ライブエディターが起動してすぐ試せる** 一方で、右上ナビの「📖 ドキュメント」ボタンから **`/docs/` 配下の公式マニュアル・技術仕様書・本メイキング連載へ移動できる** ハイブリッド構造です。

### 構築したデプロイパイプラインと「ローカル／本番リンク一致」の工夫

`novelaidraw-editor`（React + Vite の静的 SPA）と、ドキュメント群（Jekyll 製ポータル）を1つの GitHub Pages サイトとして衝突なくデプロイするため、`.github/workflows/pages.yml` では次の流れを組んでいます。

```mermaid
flowchart TD
    PUSH["main ブランチへプッシュ"] --> BUILD["1. Vite + TypeScript 全体ビルド<br/>npm run build（dist/ に base: './' で出力）"]
    BUILD --> STAGE["2. public_site/ を組み立て<br/>docs/* ＋ making/notes/* を public_site/docs/notes/ へコピー"]
    STAGE --> JEKYLL["3. actions/jekyll-build-pages@v1 で _site/ を生成<br/>（_site/docs/ 配下にマニュアル・仕様・記事HTMLが出力）"]
    JEKYLL --> CHOWN["4. sudo chown -R user:group _site<br/>（コンテナ実行の root 所有権を実行ユーザーへ戻す）"]
    CHOWN --> OVERLAY["5. novelaidraw-editor/dist/* を _site/ 直下へ上書き統合<br/>→ '/' にエディター、'/docs/' にドキュメントが完成"]
    OVERLAY --> DEPLOY["6. actions/deploy-pages@v4 で公開"]
```

ここで工夫したポイントが2つあります。

1. **相対パスリンクがローカルでも GitHub Pages でも壊れない配置**:
   リポジトリ内では記事が `making/notes/` に、マニュアル・仕様書が `docs/manual/`・`docs/dev/` に置かれています。CI 上で `making/notes/*` を一時フォルダ `public_site/docs/notes/` にコピーしてからビルドすると、記事内の `../../docs/dev/...` という相対パスが **リポジトリ内でも公開サイト（`/docs/notes/` → `/docs/dev/`）でも同じ階層構造になり**、リンク切れが一切起きません。本連載の画像ファイルも `./images/<ファイル名>.png` のフラット相対パスで統一し、そのまま配信できるようにしています。
2. **`actions/jekyll-build-pages` の `Permission denied` 罠の解消**:
   初回デプロイ時、`cp -r novelaidraw-editor/dist/* _site/` が `Permission denied` で落ちるエラーが発生しました。これは `actions/jekyll-build-pages@v1` が Docker コンテナ内部の `root` 権限で `_site/` を生成するためです。直前に `sudo chown -R "$(id -u):$(id -g)" _site` を挟んで所有権をワークフロー実行ユーザーに戻すことで安全に統合できるようになりました（[GitHub Pages 公開仕様](../../docs/dev/02_GitHubPages公開仕様.md) に手順と注意事項を記録済みです）。

![Webエディター（人物相関図）](./images/03_Webエディター_人物相関図.png)

![Webエディター（家系図）](./images/04_Webエディター_家系図.png)

---

## 2. npm パッケージ公開準備と各パッケージ `README.md` の整備

`novelaidraw` はブラウザ上で遊ぶだけでなく、将来の `novelaid-markdown` / `novelaide` 統合や、執筆者が手元のスクリプトでバッチ SVG 出力（`novelaidraw-cli`）を行えるよう、npm パッケージとして配布できるように整備しました（[作業ログ 2026-11-28](../logs/2026-11-28.md) より）。

> /plan novelaidraw、novelaidraw-cli、novelaidraw-reactをそれぞれ、npmの登録を検討してください。
> また、登録前に、各フォルダー内にもそれぞれREADME.mdを用意し、
> npmからの使用方法や、開発用のコンパイル方法などを記載してください。
> なお、github pagesへのリンクなど、必要な情報の追加も行ってください。
>
> npmへの登録については登録手順と、手動で必要な手順も提示してください

### 公開対象 3 パッケージと周辺 `README.md`

公開設計書（[npm パッケージ公開・運用仕様](../../docs/dev/03_npmパッケージ公開・運用仕様.md)）を策定し、ワークスペース内の役割分担と公開対象を明確化しました。

| パッケージフォルダ | npm 公開 | 主な用途・利用イメージ |
| :--- | :---: | :--- |
| **`novelaidraw`** | 対象 | コアライブラリ（`render`, `renderResult`, `validate`, `parse`, インテリセンス API） |
| **`novelaidraw-react`** | 対象 | React コンポーネント `<NovelaidrawDiagram code={...} />`（ズーム／パン操作、PNG 出力 API 含む） |
| **`novelaidraw-cli`** | 対象 | ターミナルやパイプ（`cat story.ndraw \| npx novelaidraw-cli`）からの SVG 生成 |
| `novelaidraw-editor` | 非公開 | GitHub Pages 上の Web ライブエディター SPA（`"private": true`） |

ルートおよび全 4 パッケージ直下に合計 5 つの `README.md` を配置し、それぞれに導入コード例、GitHub Pages（Web エディター・マニュアル）へのリンク、開発用ビルド・テストコマンドを記載しました。

### `npm publish --dry-run` 検証で発見したメタデータの補正ポイント

各 `package.json` には `author`・`homepage`・`repository`（サブディレクトリ指定付き）・`bugs`・`keywords`・`publishConfig`・`prepublishOnly` を付与したうえで、ルート `package.json` から 3 パッケージを一括チェックできる `publish:dry-run` スクリプトを実行して同梱ファイル（tarball）の中身を検証しました。

その過程で npm の `normalize-package-json` が自動補正警告を出していた点も事前に潰しています。

* `novelaidraw-cli` の `"bin"` 指定を `"./dist/cli.js"` → **`"dist/cli.js"`** へ統一（先頭 `./` があると npm が正規化警告を出すため）。
* `"repository.url"` を `"https://..."` → **`"git+https://github.com/mituha/novelaidraw.git"`** 形式へ統一。

これにより、3 パッケージすべてが余計なソースや開発一時ファイルを含まず、コンパイル済み `dist/`・`README.md`・`package.json` のみで警告ゼロのアーカイブ生成ができる状態になっています。

---

## 3. まとめと次回予告

第9回では、ブラウザで開いてすぐ使える GitHub Pages のハイブリッド公開環境（`/` に Web エディター、`/docs/` にドキュメント＆連載）の構築と、npm パッケージ公開に向けた 5 つの `README.md` 整備・`dry-run` 検証の裏側をお届けしました。

そして次はいよいよ連載の最終回、**第10回** です！ ここまでの集大成として、本来の目標であった **`novelaide` 本体の Markdown エディター（Monaco Editor）へ組み込むためのインテリセンス・補完支援 API（Phase 6）と、全連載の総まとめ** をお送りします！

👉 **次回**: [第10回：novelaide 連携に向けたインテリセンス API と連載総まとめ](./10_novelaide連携に向けたインテリセンスAPIと連載総まとめ.md)

---
* **関連資料**:
  * [← 第8回：テキストが図に変わるまで ― Langium による DSL パーサーの仕組みと実装解説](./08_テキストが図に変わるまで_LangiumによるDSLパーサーの仕組みと実装解説.md)
  * [📚 メイキング＆活用ガイド連載 目次へ戻る](./index.md)
  * [開発仕様書：GitHub Pages 公開仕様](../../docs/dev/02_GitHubPages公開仕様.md)
  * [開発仕様書：npm パッケージ公開・運用仕様](../../docs/dev/03_npmパッケージ公開・運用仕様.md)
  * [作業ログ（2026-11-28）](../logs/2026-11-28.md)
