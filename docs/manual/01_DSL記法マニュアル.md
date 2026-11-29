# `novelaidraw` DSL 記法マニュアル

[← マニュアル一覧に戻る](./index.md) ｜ [🏠 ドキュメントトップ](../index.md) ｜ [🎨 Web ライブエディターで試す](https://mituha.github.io/novelaidraw/)

`novelaidraw` は、小説執筆向けの **人物相関図（`relation`）** および **家系図（`family`）** をシンプルなテキストから SVG 図表として描画するための記法です。

### Web ライブエディターでの試用

ブラウザ上からすぐに記法を試して SVG プレビューを確認できます（[novelaidraw-editor (GitHub Pages)](https://mituha.github.io/novelaidraw/)）。

![Web ライブエディター（人物相関図）](./images/03_Webエディター_人物相関図.png)

---

## 1. 共通構文：YAML フロントマター（任意）

コードの先頭に `---` で囲まれた YAML ブロックを記述することで、図全体のタイトルやテーマ、向きを指定できます。日本語キーにも対応しています。

```yaml
---
title: 物語の人物相関図
theme: dark        # light | dark | sepia (省略時は dark)
direction: RIGHT   # DOWN | RIGHT | UP | LEFT (相関図省略時: RIGHT, 家系図省略時: DOWN)
---
```

| キー | 日本語キー | 指定可能な値 | 説明 |
| :--- | :--- | :--- | :--- |
| `title` | `タイトル` | 文字列 | 図の上部に表示するタイトル |
| `theme` | `テーマ` | `light` / `dark` / `sepia` | カラーテーマ |
| `direction` | `向き` | `DOWN` / `RIGHT` / `UP` / `LEFT` | グラフ全体の展開方向 |

#### テーマ比較イメージ（`light` テーマの例）

![人物相関図（light テーマ）](./images/05_人物相関図_ライトテーマ.png)

---

## 2. コメント記法

`#` または `//` から行末まではコメントとして無視されます。

```text
# これはコメントです
// これもコメントです
```

---

## 3. 人物相関図（`relation`）の記法

先頭（フロントマターの直後）に `relation` と宣言して記述を開始します。

### 3.1 人物（ノード）の宣言

```text
<ID> "<表示名>" [属性キー: "値", ...]
```

* **`ID`**: 半角英字またはアンダースコア（`_`）で始まり、半角英数字とアンダースコアで構成される一意の識別子。
* **`表示名`**: カード内に大きく表示されるキャラクター名（省略時は ID が表示名になります）。
* **属性ブロック `[...]`（任意）**:
  - `ruby`: ふりがな（カード上部に小さく表示。表示名の中に直接 `|漢字《よみ》` と書く場合は省略可能）
  - `role`: 肩書・役割・職業など（バッジ表示）
  - `color`: アクセントカラー（例: `"#ef4444"`）
  - `status`: 状態（例: `"deceased"` で故人風表示）

```text
alice "アリス" [ruby: "ありす", role: "勇者", color: "#3b82f6"]
bob "ボブ" [role: "魔法使い"]
```

#### カクヨム記法のルビ・傍点（`[ruby]` 属性の省略可能）

小説本文と同じカクヨム互換のインライン記法を、人物名・肩書・ラベル・部屋名・吹き出し等へそのまま書けます。

* **パイプ付きルビ（`|親文字《よみ》` / `｜親文字《よみ》`）**: カタカナや英字など漢字以外を含めてルビを付けたい場合に使用します。
* **パイプ省略ルビ（`漢字《よみ》`）**: 漢字の直後に `《よみ》` を書く場合は `|` を省略できます。
* **傍点（`《《言葉》》`）**: 各文字の真上に傍点（`﹅`）を表示します。

```text
wanta "猫乃《ねこの》わん太" [role: "|相棒《バディ》"]
alice "|有栖川《ありすがわ》アリス"
alice -.-> wanta : "《《秘密》》の共有"

# 文法上の識別はルビを除いた「猫乃わん太」で行われるため、ルビなしでも同一人物として参照可能
note for "猫乃わん太" "主人公の飼い犬？"
```

**カクヨム記法（ルビ・傍点・ルビなし名寄せ）の出力例:**

![カクヨム記法のルビ・傍点の出力例](./images/08_カクヨムルビ_傍点_プレビュー.png)

### 3.2 グループ（勢力・組織）の宣言

`group <ID> "<グループ名>" { ... }` で複数の人物をグループ枠で囲めます。

```text
group hero_party "勇者一行" {
  alice "アリス" [ruby: "ありす", role: "勇者"]
  bob "ボブ" [role: "魔法使い"]
}
```

### 3.3 関係（エッジ）の宣言

```text
<元ID> <矢印演算子> <先ID> [: "<関係ラベル>" [属性...]]
```

| 矢印演算子 | 意味・見た目 |
| :--- | :--- |
| `-->` | 通常の実線矢印（片方向） |
| `==>` | 太線・強調の矢印（片方向） |
| `<-->` | 双方向の矢印 |
| `-.->` | 破線の矢印（過去の関係・曖昧な関係など） |
| `---` | 矢印なしの無向実線 |

* **関係属性 `[type: "..."]`（任意）**:
  - `love`（恋愛・好意系カラー）、`rival`（敵対・ライバル系カラー）、`ally`（協力・同盟系カラー）、`family`（血縁・家族系カラー）等を指定できます。

### 3.4 人物相関図の記述例

```text
---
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
bob -.-> carol : "かつての師弟"
```

#### 出力イメージ

![人物相関図の出力イメージ](./images/01_人物相関図_プレビュー.png)

---

## 4. 家系図（`family`）の記法

先頭（フロントマターの直後）に `family` と宣言して記述を開始します。

### 4.1 人物の宣言

人物相関図と同じ構文で人物を宣言します。故人を表す場合は `status: deceased`（または `status: "deceased"`）を指定します。

```text
alfred "アルフレッド王" [role: "初代国王", status: deceased]
elizabeth "エリザベス王妃" [role: "正室"]
```

### 4.2 婚姻と親子関係の宣言

婚姻や親子関係を直感的な 1 行で記述できます。人物宣言を省略して ID だけでも関係文を書けます（その場合は ID が表示名になります）。

#### 基本パターン

1. **婚姻 ＋ 実子**:
   ```text
   alfred === elizabeth -> edward, mary
   ```
   `===` は正式な婚姻（二重線）を表し、`->` の右側にカンマ区切りで子どもを列挙します。

2. **側室・事実婚・離婚など ＋ 実子**:
   ```text
   alfred =.= rosa -> richard
   ```
   `=.=` は破線の婚姻結合線として描画されます。

3. **婚姻 ＋ 養子**:
   ```text
   edward === sophia -.-> lucas
   ```
   `-.->` は養子（破線の親子線）を表します。

4. **婚姻のみ（子なし）**:
   ```text
   mary === william
   ```

5. **単親からの親子関係**:
   ```text
   carol -> dave, ellen
   ```

### 4.3 家系図の記述例

```text
---
title: アルフレッド王家 家系図
theme: sepia
---
family

alfred "アルフレッド王" [role: "初代国王", status: deceased]
elizabeth "エリザベス王妃" [role: "正室", status: deceased]
rosa "ローザ" [role: "側室"]

edward "エドワード" [role: "第一王子"]
mary "メアリー" [role: "第一王女"]
richard "リチャード" [role: "第二王子"]
sophia "ソフィア" [role: "公爵令嬢"]
george "ジョージ" [role: "王太孫"]

alfred === elizabeth -> edward, mary
alfred =.= rosa -> richard
edward === sophia -> george
```

#### 出力イメージ

![家系図の出力イメージ](./images/02_家系図_プレビュー.png)

---

## 5. 間取り図・フロアプラン（`floor`）の記法

先頭（フロントマターの直後）に `floor` と宣言して記述を開始します。座標を手書きで指定せず、部屋の繋がり・サイズ比・室内の方位から自動的に見取り図を生成します。

### 5.1 部屋（`room`）の宣言

```text
room <ID> "<部屋名>" [size: <幅>x<高さ>, color: "<色>"] {
  # 窓・家具・人物・吹き出しなどを記述
}
```

* **`size`**: グリッド単位の縦横比（例: `2x2`, `4x1`）。省略時は室内要素数から自動決定されます。

### 5.2 窓・家具（任意図形）・人物の配置

部屋ブロック `{ ... }` の内部、または部屋の外（`in: <部屋ID>` を指定）に記述できます。

#### 窓（`window`）
```text
window "<ラベル>" [at: N | S | E | W, status: locked | open | broken]
```

#### 家具・任意図形（`item`）
```text
item <ID> "<表示名>" [at: <方位>, shape: <図形種別>, color: "<色>"]
```
* **`at`（室内9方位）**: `N`, `NE`, `E`, `SE`, `S`, `SW`, `W`, `NW`, `C`（中央）。省略時は空きスペースへ自動配置されます（同一方位に複数要素があっても重ならないよう自動整列されます）。
* **`shape`（図形種別）**: `rect`（長方形・既定）、`rounded`（角丸）、`circle`（円形テーブル等）、`diamond`（ひし形）、`mark`（×印・現場マーカー）、`stairs`（階段）。

#### 人物（`person`）
```text
person <ID> "<名前>" [at: <方位>, role: "<役割>", status: deceased, color: "<色>", in: <部屋ID>]
```
* 部屋の外に `in: hall` のように書くことで、同じ間取り定義に対して時刻別の人物配置だけを切り替えて描くことも可能です。

### 5.3 部屋の接続とドア（`--`）

```text
<元部屋ID> -- <先部屋ID> : <種別> [dir: N | S | E | W, open: <開き方>, status: locked, label: "<注記>"]
```

* **ドア種別**: `door`（開き戸・既定）、`sliding`（引き戸）、`double`（両開き）、`secret`（隠し扉）、`opening`（通路開口）。
* **`dir`**: 接続元から見た接続先の配置方角（`N`: 北/上、`S`: 南/下、`E`: 東/右、`W`: 西/左）。省略時は自動配置されます。
* **`open`**: 開き戸の開く方向（`in` / `out` / `in-left` / `in-right` / `out-left` / `out-right`）。`in` は接続先側、`out` は接続元側へドアが開きます。
* **`status: locked`**: 鍵マーク（🔒）を表示します。

### 5.4 動線・視線矢印

人物相関図と同じ矢印演算子（`-->`, `==>`, `-.->`, `<-->`）で、人物の移動ルートや視線を表現できます。

```text
alice -.-> study : "扉の隙間から確認" [type: rival]
```

### 5.5 間取り図の記述例

```text
---
title: 紅蓮館 2階犯行現場（見取り図）
theme: sepia
---
floor

room study "書斎（密室）" [size: 2x2] {
  window "北窓" [at: N, status: locked]
  item desk "執務机" [at: N, shape: rect]
  item bookshelf "本棚" [at: W]
  item table "丸テーブル" [at: E, shape: circle]
  item weapon "燭台" [at: C, shape: mark, color: "#ef4444"]
  person lord "館の主人" [at: C, status: deceased, role: "被害者"]
  note for lord "後頭部に打撲痕"
}

room bedroom "隣室（客間）" [size: 2x2] {
  window "北窓" [at: N]
  item bed "ベッド" [at: NE, shape: rounded]
  person butler "執事" [at: S, role: "第一発見者"]
}

room hall "2階廊下" [size: 4x1] {
  person alice "アリス" [at: W, role: "探偵", color: "#38bdf8"]
  note for alice "22:05 廊下に到着"
}

hall -- study : door [dir: N, open: in-left, status: locked, label: "内側から施錠"]
hall -- bedroom : door [dir: N, open: in-right]
study -- bedroom : secret [dir: E, label: "本棚裏の隠し通路"]

alice -.-> study : "扉の隙間から確認" [type: rival]
```

**出力プレビュー（`sepia` テーマ）:**

![間取り図の出力プレビュー](./images/06_間取り図_プレビュー.png)

**Web エディターでの編集・ライブプレビュー画面:**

![Webエディターでの間取り図編集画面](./images/07_Webエディター_間取り図.png)

---

## 6. 全ダイアグラム共通：吹き出し・注釈（`note`）

`relation`、`family`、`floor` のすべての図種で、任意の人物や要素へコメント・吹き出しを付与できます。

```text
# 特定の要素への紐付け（引き出し線付き吹き出し）
note for alice "22:05 現場到着"

# 独立したメモ（間取り図の部屋内や図中）
note memo1 "西側の窓は外から施錠不可" [at: SW]
```

---

## 7. 文法エラーが発生したときの確認方法

Web エディターや対応ビューワーで DSL に書き間違い（引用符の閉じ忘れ、図種の書き忘れ、属性の構文ミスなど）がある場合は、プレビュー画面に**エラー案内カード（エラー表示用 SVG）**が表示されます。

* **行番号・列番号・原因の日本語表示**: 「何行目の何文字目」で問題が起きているかを日本語で表示します。
* **該当箇所のハイライトと `^` ポインタ**: エラーが起きた行の前後の記述と、問題のある位置を赤色の `^` マークで指し示します。
* **修正ヒント（💡）**: よく起きやすい書き間違い（`relation` / `family` / `floor` の宣言漏れ、`"` の閉じ忘れ、`[キー: 値]` の閉じ括弧漏れなど）に対して具体的な修正例を提示します。

**エラー案内カードのプレビュー表示例:**

![文法エラーカードのプレビュー表示](./images/09_文法エラー_プレビュー.png)

**Web エディターでの文法エラー表示画面:**

![Webエディターでの文法エラー表示画面](./images/10_Webエディター_文法エラー.png)

---

[← マニュアル一覧に戻る](./index.md) ｜ [🏠 ドキュメントトップ](../index.md) ｜ [🎨 Web ライブエディターで試す](https://mituha.github.io/novelaidraw/)
