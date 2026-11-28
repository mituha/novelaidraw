# 第2回：Langium × ELKjs で人物相関図・家系図を描画するコアエンジンと Web エディターの最小構築 —— 文法衝突の回避から婚姻二重線・GitHub Pages 対応まで

こんにちは！ 小説執筆用エディター `novelaide` 向けのダイアグラム描画ライブラリ **`novelaidraw`** の開発メイキング連載第2回です。

[第1回](./01_novelaidraw構想と基本設計.md) では、人物相関図と家系図を簡易テキスト（DSL）から SVG 化する基本設計と、npm workspaces によるモノレポ構成の仕様書を策定しました。今回はいよいよ、仕様書をベースに **コアライブラリ `novelaidraw`** と **3つの周辺パッケージ（`novelaidraw-react`・`novelaidraw-editor`・`novelaidraw-cli`）** の最小構成（MVP）を段階的に実装・検証していきます。

---

## 1. 今回の開発方針とステップ分割

前回の最後に受け取ったご指示のとおり、各ステップの区切りごとに動作検証と Git コミットを行いながら進めました（[作業ログ](../logs/2026-11-28.md) より）。

> まず、仕様の記載、コミットをしてから実装を進めてください。なるべくこまめにコミット、確認しながら進めてください

実装は大きく次の 3 段階のコミットに分割しています。

1. **Step 2**：モノレポ基盤と Langium DSL パーサーの実装
2. **Step 3**：ELKjs レイアウトエンジンと Pure TS SVG レンダラーの実装
3. **Step 4**：`novelaidraw-react` / `novelaidraw-editor`（GitHub Pages 対応）/ `novelaidraw-cli` の構築

---

## 2. AIによる設計・実装プロセス

```mermaid
flowchart LR
    DSL["DSLテキスト"] --> FM["YAMLフロントマター<br/>(frontmatter.ts)"]
    FM --> LG["Langiumパーサー<br/>(EmptyFileSystem)"]
    LG --> IR["Graph IR<br/>(ast-to-ir.ts)"]
    IR -->|"relation"| RL["人物相関図レイアウト<br/>(ELKjs + グループ)"]
    IR -->|"family"| FL["家系図レイアウト<br/>(世代推論 + 婚姻結合点)"]
    RL --> SVG["Pure TS SVGレンダラー<br/>(themes / node / edge)"]
    FL --> SVG
```

### ポイント1：Langium 文法の曖昧性（LL(1) 衝突）とキーワード衝突の回避

[novelaidraw.langium](../../novelaidraw/src/parser/novelaidraw.langium) を設計する際、単純に「ノード宣言」「相関図エッジ」「家系図の婚姻文」を別ルールにすると、どれも先頭がキャラクター ID で始まるためパーサーが先読みに迷う問題があります。また、破線演算子 `-.->` は人物相関図でも家系図の養子表現でも使いたい記号でした。

そこで文法を次のように工夫しています。

* **ダイアグラム種別で構文ルールを分離**: `RelationDiagram`（`relation` で開始）と `FamilyDiagram`（`family` で開始）でステートメントルールを分け、相互の演算子が衝突しないようにしました。
* **左括り（Left Factoring）の適用**: `id=ID` を共通の先頭要素とし、その直後に続く演算子（`-->` / `===` / `->` / `"表示名"` / `[属性]`）で分岐させることで、先頭 1 トークンだけで迷わず解析できます。
* **属性キーの柔軟化**: `[ruby: "ありす"]` のような属性キーを固定キーワードにせず汎用 `ID` として受けることで、物語の中で **`ruby` という ID のキャラクター** を定義しても衝突しないようにしました。

また、Langium サービス初期化には `EmptyFileSystem` を採用しているため、Node.js ファイルシステムに依存せずブラウザ上でもそのまま動作します。

### ポイント2：家系図の世代自動推論と婚姻二重線

汎用グラフエンジンである ELKjs に家系図を綺麗に配置させるため、[family-layout.ts](../../novelaidraw/src/layout/family-layout.ts) では **中間表現から ELK グラフへの変換＋座標整形** を行っています。

* **配偶者の世代合わせ**: 例えば「王家側の家系は祖父母から描かれているが、王子の結婚相手の親は描かれていない」場合、単純な入次数計算だけでは結婚相手が初代と同じ 0 世代目に浮いてしまいます。そこで「親子は親世代 + 1」「婚姻ペアは同じ世代に揃える」という制約を反復計算（`computeGenerations`）で解き、正しい世代レイヤー（`elk.partitioning.partition`）を割り当てました。
* **法線オフセットによる婚姻二重線**: [edge-renderer.ts](../../novelaidraw/src/renderer/edge-renderer.ts) に `offsetPolyline` ヘルパーを実装し、`===` の婚姻線（隣り合うカード間の水平線や、正室・側室など離れた相手を結ぶブリッジ線）を 2 本の平行な二重線として描画できるようにしました。

### ポイント3：DOM 非依存 SVG 生成とマルチターゲットラッパー

[node-renderer.ts](../../novelaidraw/src/renderer/node-renderer.ts) や [svg-renderer.ts](../../novelaidraw/src/renderer/svg-renderer.ts) では `document` オブジェクトを使わず純粋な文字列組み立てを行い、文字幅も [text-measure.ts](../../novelaidraw/src/layout/text-measure.ts) で全角・半角の比率から推定しています。

これにより、1 つのコアライブラリを土台として次の 3 つのラッパー／アプリを同一リポジトリ直下に並べて同時にビルド可能になりました。

* **[novelaidraw-react](../../novelaidraw-react/src/NovelaidrawDiagram.tsx)**: `code` や `theme` を渡すだけで非同期レンダリングする React コンポーネント。
* **[novelaidraw-editor](../../novelaidraw-editor/src/App.tsx)**: `vite.config.ts` に `base: './'` を設定し、ビルド後の `dist/` をそのまま **GitHub Pages** に載せて動かせる静的ライブプレビュー Web アプリ（サンプル切替・テーマ切替・SVG コピー/保存対応）。
* **[novelaidraw-cli](../../novelaidraw-cli/src/cli.ts)**: ファイルまたは標準入力（`-`）から SVG を出力する Node.js CLI ツール。

### ポイント4（v0.1.1 改善）：人物相関図の接続線を滑らかなスプライン曲線へ

初期版の人物相関図では ELKjs の `POLYLINE` 座標をそのまま直線で結んでいたため、微小な段差や迂回経路でカクついた折れ線になっていました。ELKjs 標準の `elk.edgeRouting: SPLINES` も試したところ、グループ枠（`INCLUDE_CHILDREN`）を跨ぐ際にエッジ端点がカードではなくグループ枠境界にズレる制約があったため、**ELKjs で正確なカード端点・迂回点を計算し、SVG レンダラー層（[spline.ts](../../novelaidraw/src/renderer/spline.ts)）で 3次ベジェ曲線（`M ... C ...`）に変換する構成** を採用しました。

* **制御点クレンジング（`simplifyWaypoints`）**: カード端直近の極小スタブや同一直線上の冗長点、他ノード迂回を伴わない単調な微小段差を整理します。
* **3次ベジェ／Centripetal Catmull-Rom 補間**: 2点間は S字またはアーク状 3次ベジェ（双方向・並列エッジは交差しないよう外側へ紡錘状に分離）、3点以上の迂回経路は自己交差しない Centripetal Catmull-Rom スプライン（$\alpha = 0.5$）で滑らかな一本の曲線に変換し、エッジラベルも曲線軌道に追従させています。

---

## 3. ビルド・テストと実際の描画結果

全ワークスペースの構築後に、ルートから一括テスト・ビルドおよび CLI スモークテストを実行し、実際のレンダリング結果を撮影しました。

#### 人物相関図（`relation` / `dark` テーマ・スプライン曲線）
![人物相関図の描画結果](./images/02/01_人物相関図_プレビュー.png)

#### 家系図（`family` / `sepia` テーマ・婚姻二重線と T 字分岐）
![家系図の描画結果](./images/02/02_家系図_プレビュー.png)

* **`novelaidraw` 単体テスト（Vitest）**: `parser.test.ts`（6テスト）＋ `render.test.ts`（6テスト、スプライン曲線の簡約化・迂回補間テストを含む）の計 12 テストがすべて合格。家系図では初代・配偶者・子世代・孫世代の Y 座標が正しく世代順に整列すること、および人物相関図のエッジに 3次ベジェ曲線コマンドが出力されることを自動検証しています。
* **全パッケージビルド（`npm run build`）**:
  - `novelaidraw`：ESM / CJS / 型定義（`.d.ts`）のビルド成功
  - `novelaidraw-react`：ESM / CJS / 型定義（`.d.ts`）のビルド成功
  - `novelaidraw-editor`：本番静的アセットビルド成功（`dist/index.html` 内の参照パスが `./assets/...` となり、GitHub Pages のサブパス配置に対応していることを確認）
  - `novelaidraw-cli`：TypeScript コンパイルおよび標準入力からの `<svg>` 生成を確認

---

## 4. まとめと次回予告

今回は Langium と ELKjs を組み合わせたコアエンジン `novelaidraw` と、React・Web エディター・CLI の最小構成をひと通り動かし、テストとビルドが通る状態まで一気に組み上げました。

今後は実際にブラウザ上で図の見栄え（長文ラベルや複雑な相関図・再婚ケースのレイアウトバランス）を確認しながらのチューニングや、`novelaid-markdown` へのプラグイン組み込み、GitHub Pages への自動デプロイワークフロー整備などを進めていく予定です。
