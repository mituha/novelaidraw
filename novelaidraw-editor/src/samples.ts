export interface SamplePreset {
  id: string;
  label: string;
  code: string;
}

export const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: 'relation',
    label: '人物相関図',
    code: `---
title: 勇者一行と魔王軍の相関図
theme: dark
---
relation

group hero_party "勇者一行" 勇者チーム {
  alice "有栖川《ありすがわ》アリス" アリス [role: "|勇者《ブレイブ》", color: "#38bdf8"]
  bob "ボブ" [role: "魔法使い"]
}

group demon_army "魔王軍" ["#ef4444"] {
  carol "キャロル" [role: "魔王", color: "#ef4444"]
  garnet "ガーネット" [role: "黒騎士", color: "#f97316"]
}

wanta "猫乃《ねこの》わん太","わん太" [role: "|相棒《バディ》", color: "#22c55e"]
rei "神崎《かんざき》レイ" レイ [role: "情報屋"]

アリス --> bob : "信頼" [type: ally]
bob ==> アリス : "片想い" [type: love]
アリス <--> carol : "《《宿敵》》" [type: rival]
bob -.-> carol : "かつての師弟"
アリス --> わん太 : "協力" [ally]
レイ -.-> アリス : "裏取引"
レイ -.-> garnet : "内通" [rival]
carol --> garnet : "勅命"
note for わん太 : "魚に目がない/n《《特にマグロ》》が大好物"`
  },
  {
    id: 'family',
    label: '家系図',
    code: `---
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
edward === sophia -> george`
  },
  {
    id: 'floor',
    label: '間取り図（現場）',
    code: `---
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

alice -.-> study : "扉の隙間から確認" [type: rival]`
  },
  {
    id: 'plot',
    label: 'プロット図',
    code: `---
title: 館の事件・プロット
theme: dark
---

plot

who carol "キャロル" color: "#ef4444"
who bob "ボブ" color: "#38bdf8"
flag 鍵 color: "#f59e0b"
item 手紙 color: "#10b981"

scene 書斎の夜 {
  when: 2026/12/04 21:00-23:00
  who: carol
  where: @書斎
  thread: 謎

  "手紙を読む" item: 手紙 #手紙
  "鍵が消えている" when: 22:30 flag: 鍵
}

carol {
  2026/12/04 21:00 @書斎 "手紙を読む" #手紙
}

bob {
  2026/12/04 21:05 @港 "アリスと会う" #合流
  2026/12/04 22:00 @書斎 "手紙を隠す" item: 手紙
}

thread 謎 color: "#a855f7" {
  #手紙
  #合流
}`
  },
  {
    id: 'map-kingdom',
    label: '簡易地図（王国北部）',
    code: `---
title: 王国北部
theme: sepia
---
map

capital "首都" [icon: Crown, role: "王都", size: large]
port "河口港" [icon: Anchor]
village "街道の村" [icon: Home]

group north "北部高原" [type: highland] {
  academy "魔法学園都市" [icon: GraduationCap]
  dungeon "旧ダンジョン" [icon: Castle]
  shrine "森の祠" [icon: TreePine]
}

capital -- village : road [dir: N, distance: "徒歩1日"]
village -- academy : road [dir: N, distance: "徒歩2日"]
academy -- dungeon : road [dir: E, distance: "徒歩1日"]
academy -- shrine : road [dir: W, distance: "半日"]
capital -- port : road [dir: S, distance: "徒歩2日"]
port -- village : river [label: "大河"]
note for dungeon "封印が解けかけている"`
  },
  {
    id: 'map-geo-hybrid',
    label: '簡易地図（緯度経度・実距離）',
    code: `---
title: 東海道と秘密拠点（緯度経度ハイブリッド）
theme: light
---
map

tokyo "東京" [icon: Crown, size: large, lat: 35.6812, lng: 139.7671]
yokohama "横浜" [icon: Anchor, lat: 35.4437, lng: 139.6380]
nagoya "名古屋" [icon: Castle, latlng: "35.1815, 136.9066"]
kyoto "京都" [icon: Landmark, latlng: "35.0116, 135.7681"]
osaka "大阪" [icon: Building2, size: large, lat: 34.6937, lng: 135.5023]
hideout "秘密の隠れ家" [icon: Key, role: "相対配置"]

tokyo -- yokohama : highway
tokyo -- nagoya : highway
nagoya -- kyoto : highway
kyoto -- osaka : highway
kyoto -- hideout : path [dir: N, distance: "徒歩2日"]
note for hideout "京都から北へ徒歩2日"`
  },
  {
    id: 'panel-skill-hex',
    label: '均一パネル図（スキルパネル Hex）',
    code: `---
title: スキルパネル（Hex）
shape: hex
grid: true
size: 3
theme: dark
---
panel

skill "スキル" [at: "0,0"]
nuigurumi "ぬいぐるみ" [at: "1,6"]
saihou "裁縫" [at: "1,5"]
mokkou "木工"
random "ランダム"
ryouri "料理"
fuyuu "浮遊"
mahoujin "魔法陣"
jikosaisei "自己再生"

skill --> nuigurumi
skill --> saihou
skill --> mokkou
skill --> random
skill --> ryouri
skill --> fuyuu
ryouri --> kaitai "解体"
nuigurumi --> jikosaisei
saihou --> jikosaisei
fuyuu --> maryoku "魔力操作"
maryoku --> tsutsuki "憑啄木鳥"
fuyuu --> tsutsuki
maryoku --> mahoujin
saihou --> mahoujin
mahoujin --> kii "奇異鳥怨霊"
note for jikosaisei "ぬいぐるみと裁縫の両方が必要"`
  },
  {
    id: 'panel-bingo-square',
    label: '均一パネル図（ビンゴ Square）',
    code: `---
title: 冒険者ビンゴ（Square 3x3）
shape: square
size: 3x3
theme: sepia
---
panel

group cleared "達成済" [color: "#5c7a3e"] {
  c1 "初依頼" [at: "0,0", icon: Scroll, status: active]
  c2 "魔物討伐" [at: "1,0", icon: Swords, status: active]
  c3 "薬草採取" [at: "2,0", icon: Flower2, status: active]
}
free "FREE" [at: "1,1", icon: Star, color: "#b45309"]
c4 "王都訪問" [at: "0,1", icon: Crown]
c5 "迷宮踏破" [at: "2,2", icon: Lock, status: locked]
note for c3 "上段ビンゴ達成！"`
  },
  {
    id: 'radar-status-group',
    label: 'レーダーチャート（ステータス）',
    code: `---
title: キャラクターステータス
max: 10
theme: dark
---
radar

wanta "猫乃《ねこの》わん太" [color: "#e53935"] {
  力: 9 [icon: Sword]
  魔力: 10 [icon: Sparkles]
  精神力: 10 [icon: Shield]
  魅力: 8 [icon: Heart]
  器用さ: 7 [icon: Compass]
  運: 5 [icon: Star]
}`
  }
];
