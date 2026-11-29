# システム設計 - npm パッケージ公開・運用仕様書

[← 開発仕様書一覧に戻る](./index.md) ｜ [ドキュメントトップ](../index.md)

## 1. 概要

本仕様書は、`novelaidraw` ワークスペース内の各パッケージを **npm 公式レジストリ（`npmjs.org`）へ登録・公開・保守するための基準と手順** を定義します。

---

## 2. 公開対象と非公開パッケージの分類

| パッケージ名 | ディレクトリ | 公開区分 | 説明 |
| :--- | :--- | :--- | :--- |
| **`novelaidraw`** | `novelaidraw/` | **公開（Public）** | コアライブラリ（Langium + ELKjs + Pure TS Layout + SVG 出力 + インテリセンス API） |
| **`novelaidraw-react`** | `novelaidraw-react/` | **公開（Public）** | React コンポーネントラッパー（`<NovelaidrawDiagram />`、ズーム／パン操作、PNG 出力 API） |
| **`novelaidraw-cli`** | `novelaidraw-cli/` | **公開（Public）** | Node.js 用 CLI ラッパー（`novelaidraw` コマンド） |
| `novelaidraw-editor` | `novelaidraw-editor/` | 非公開（`"private": true`） | GitHub Pages 向け Web ライブエディター SPA |
| `novelaidraw-workspace` | `.`（ルート） | 非公開（`"private": true`） | npm workspaces 管理ルート |

---

## 3. `package.json` 必須メタデータ規約

公開対象 3 パッケージの `package.json` には、npm 上での発見性・ソース追跡・ビルド保証のため、以下のメタデータを必須とします。

* **`author`**: `"Mizuki Mituha"`
* **`license`**: `"MIT"`
* **`homepage`**: `"https://mituha.github.io/novelaidraw/"`（GitHub Pages 公式 Web エディター／ドキュメント）
* **`repository`**:
  ```json
  {
    "type": "git",
    "url": "git+https://github.com/mituha/novelaidraw.git",
    "directory": "<パッケージディレクトリ名>"
  }
  ```
* **`bugs`**: `{ "url": "https://github.com/mituha/novelaidraw/issues" }`
* **`files`**: `["dist"]`（`README.md` および `package.json` は npm 仕様により自動同梱）
* **`publishConfig`**: `{ "access": "public" }`
* **`scripts.prepublishOnly`**: `"npm run build"`（`npm publish` 実行直前に最新ビルドを自動実行）

また、各パッケージフォルダ直下には npm パッケージページにそのまま表示される `README.md` を配置し、以下を明記します。
1. パッケージの概要および GitHub Pages（Web エディター・ドキュメント・記法マニュアル）へのリンク
2. `npm` からのインストールおよび利用例
3. 開発時のコンパイル・テスト手順

---

## 4. 公開順序と依存関係管理

`novelaidraw-react` と `novelaidraw-cli` は `novelaidraw` に依存しています。
新規公開およびバージョンアップ時は、必ず **依存されるコアライブラリを先に公開** します。

```mermaid
flowchart LR
    L["1. 手動: npm login<br/>(2FA認証)"] --> D["2. 事前検証<br/>(npm run publish:dry-run)"]
    D --> P1["3. コア公開<br/>(npm publish -w novelaidraw)"]
    P1 --> P2["4a. Reactラッパー公開<br/>(npm publish -w novelaidraw-react)"]
    P1 --> P3["4b. CLIラッパー公開<br/>(npm publish -w novelaidraw-cli)"]
```

---

## 5. npm 登録（公開）手順および手動で必要な手順

### 5.1 事前確認（ドライラン）
公開対象 3 パッケージについて、ビルドとパッケージ同梱ファイル一覧（`tarball` 内容）を確認します。

```powershell
npm run publish:dry-run
```

### 5.2 手動で必要な手順（初回および公開時）

#### 手順 1：npm アカウントでのログイン（手動）
ローカル環境に npm の認証トークンがない場合（または期限切れ時）は、手動でログイン・ブラウザ 2FA 認証を行います。

```powershell
npm login
# Enter キーを押してブラウザで npmjs.org にログイン・認証を完了
npm whoami
```

#### 手順 2：各パッケージの公開実行（手動 / 2FA OTP）
依存順序に従って公開コマンドを実行します（`2FA` が有効な場合はブラウザ認証または OTP コード入力を求められます）。

```powershell
# 1. コアライブラリを公開
npm publish -w novelaidraw --access public

# 2. React ラッパーを公開
npm publish -w novelaidraw-react --access public

# 3. CLI ラッパーを公開
npm publish -w novelaidraw-cli --access public
```

#### 手順 3：公開確認
公開後、npm レジストリに登録されたことを確認します。

```powershell
npm view novelaidraw version
npm view novelaidraw-react version
npm view novelaidraw-cli version
```

### 5.3 バージョン更新運用ルール
コードや機能の更新後に再公開する際は、`package.json` の `"version"` を直接手動編集せず、必ず `npm version` コマンドを使用します。

```powershell
npm version patch --no-git-tag-version -w novelaidraw
```

> [!NOTE]
> `0.x` 系のマイナーバージョンアップ（例：`0.9.x` → `0.10.0`）では SemVer 仕様上 `^0.9.1` が `0.10.0` と一致しません。そのため全ワークスペースへ `npm version minor --no-git-tag-version -w novelaidraw -w novelaidraw-react -w novelaidraw-cli -w novelaidraw-editor` を適用し、各依存パッケージの `"novelaidraw"` / `"novelaidraw-react"` レンジ表記および `package-lock.json` もあわせて新バージョンへ同期してください。

※将来的に GitHub Actions からの自動 publish を導入する場合は、npmjs.com で発行した Granular Access Token（`Bypass 2FA` 有効）を GitHub リポジトリの **Settings → Secrets and variables → Actions** に `NPM_TOKEN` として登録してください。
