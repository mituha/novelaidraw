# novelaidraw-cli

小説向け人物相関図・家系図・間取り図描画ライブラリ `novelaidraw` をコマンドラインから利用し、DSL テキストから SVG ファイルを生成するための **CLI ラッパー** です。

* 🎨 **[Web ライブエディター (GitHub Pages)](https://mituha.github.io/novelaidraw/)**
* 📚 **[公式ドキュメントポータル](https://mituha.github.io/novelaidraw/docs/)**
* 📖 **[DSL 記法マニュアル](https://mituha.github.io/novelaidraw/docs/manual/01_DSL記法マニュアル.html)**
* 🔗 **[GitHub リポジトリ](https://github.com/mituha/novelaidraw)**

---

## インストール

```bash
# グローバルインストール
npm install -g novelaidraw-cli

# または npx で直接実行
npx novelaidraw-cli diagram.ndraw -o diagram.svg
```

---

## 使用方法

```bash
# ファイルを入力して SVG ファイルへ出力
novelaidraw diagram.ndraw -o diagram.svg

# 出力先を省略すると標準出力 (stdout) へ出力
novelaidraw diagram.ndraw > diagram.svg

# 標準入力 (-) から読み込み、テーマや方向を上書きして出力
cat diagram.ndraw | novelaidraw - --theme sepia --direction DOWN -o out.svg
```

### 出力 SVG イメージ例

![人物相関図の出力例](../docs/manual/images/01_人物相関図_プレビュー.png)

### オプション一覧

| オプション | 説明 |
| :--- | :--- |
| `-o, --out <file>` | 出力 SVG ファイルパス（省略時は標準出力へ出力） |
| `-t, --theme <theme>` | テーマを上書き（`light` \| `dark` \| `sepia`） |
| `-l, --layout <mode>` | 相関図レイアウト方式を上書き（`organic` \| `layered`） |
| `-d, --direction <dir>` | 展開方向を上書き（`DOWN` \| `RIGHT` \| `UP` \| `LEFT`） |
| `-h, --help` | ヘルプメッセージを表示 |

---

## 開発用のコンパイル・動作確認方法

`novelaidraw-cli` はワークスペース内の `novelaidraw` に依存しているため、先に `novelaidraw` をビルドしてからコンパイルしてください。

```bash
# コアライブラリをビルド
npm run build -w novelaidraw

# TypeScript コンパイル (dist/cli.js 出力)
npm run build -w novelaidraw-cli

# 構文チェック
npm test -w novelaidraw-cli

# ローカル実行テスト
node novelaidraw-cli/dist/cli.js --help
```
