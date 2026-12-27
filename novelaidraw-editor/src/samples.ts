import type { DiagramKind } from 'novelaidraw';

export interface DiagramCategoryMeta {
  kind: DiagramKind;
  label: string;
  shortLabel: string;
}

export const DIAGRAM_CATEGORY_META: DiagramCategoryMeta[] = [
  { kind: 'relation', label: '人物相関図', shortLabel: '相関図' },
  { kind: 'family', label: '家系図', shortLabel: '家系図' },
  { kind: 'floor', label: '間取り図', shortLabel: '間取り図' },
  { kind: 'plot', label: 'プロット図', shortLabel: 'プロット' },
  { kind: 'map', label: '簡易地図', shortLabel: '地図' },
  { kind: 'panel', label: '均一パネル図', shortLabel: 'パネル' },
  { kind: 'radar', label: 'レーダーチャート', shortLabel: 'レーダー' }
];

export const DIAGRAM_CATEGORY_MAP: Record<DiagramKind, DiagramCategoryMeta> =
  Object.fromEntries(DIAGRAM_CATEGORY_META.map((m) => [m.kind, m])) as Record<
    DiagramKind,
    DiagramCategoryMeta
  >;

export interface SamplePreset {
  id: string;
  category: DiagramKind;
  label: string;
  description: string;
  tags: string[];
  code: string;
}

export const SAMPLE_PRESETS: SamplePreset[] = [
  // === 1. 人物相関図 (relation) ===
  {
    id: 'relation',
    category: 'relation',
    label: '勇者一行と魔王軍（全方位）',
    description: '勢力グループ・ルビ／傍点・エイリアス・吹き出しを使った標準的な全方位相関図。',
    tags: ['全方位', 'グループ', 'ルビ・傍点'],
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
    id: 'relation-layered',
    category: 'relation',
    label: '秘密結社の組織図（階層）',
    description: 'layout: layered と direction: DOWN による上下指揮系統・裏組織ツリー。',
    tags: ['階層', '組織図', '縦展開'],
    code: `---
title: 秘密結社「黒梟」指揮系統図
theme: dark
layout: layered
direction: DOWN
---
relation

boss "首領『黒梟』" [role: "総帥", color: "#ef4444"]

group intel "諜報部門" ["#38bdf8"] {
  chief_i "霧島" [role: "諜報部長", color: "#38bdf8"]
  agent1 "カナリア" [role: "潜入工作員"]
  agent2 "鴉" [role: "情報解析"]
}

group action "実行部門" ["#f97316"] {
  chief_a "鉄馬" [role: "実行隊長", color: "#f97316"]
  hitman "白銀" [role: "狙撃手"]
  cleaner "灰田" [role: "後始末担当"]
}

boss --> chief_i : "極秘指令"
boss --> chief_a : "直接指揮"
chief_i --> agent1 : "潜入指示"
chief_i --> agent2 : "暗号解読"
chief_a --> hitman : "排除命令"
chief_a --> cleaner : "現場隠蔽"
agent1 -.-> hitman : "標的座標を共有" [type: ally]
note for boss "素顔を知る者は幹部のみ"`
  },

  // === 2. 家系図 (family) ===
  {
    id: 'family',
    category: 'family',
    label: 'アルフレッド王家',
    description: '正室・側室・複数世代の親子関係と故人表現を sepia テーマで描画。',
    tags: ['王家', '世代階層', 'sepia'],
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

  // === 3. 間取り図 (floor) ===
  {
    id: 'floor',
    category: 'floor',
    label: '紅蓮館 2階犯行現場（密室）',
    description: '扉の開閉方向・施錠・本棚裏の隠し通路・視線矢印を備えた王道ミステリー見取り図。',
    tags: ['密室', '隠し通路', '視線'],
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
    id: 'floor-crime-scene',
    category: 'floor',
    label: '密室殺人現場（捜査記号・重ね描き）',
    description: 'チョーク人型・ベッド上遺体(overlap)・規制線テープ・鑑識札・血痕・監視カメラ・足跡。',
    tags: ['捜査記号', '重ね描き', 'TBLR'],
    code: `---
title: 302号室 現場検証見取り図
theme: dark
---
floor

room suite "寝室（犯行現場）" [size: 3x2] {
  window "ベランダ窓" [at: T, status: broken]
  item "" [at: TL, shape: bed]
  item "被害者" [shape: body, overlap: true]
  item "血痕" [at: C, shape: blood]
  item "1" [at: BL, shape: evidence]
  item "凶器跡" [at: BR, shape: mark]
  item "足跡" [at: R, shape: footprint, dir: R]
}

room hall "廊下" [size: 3x1] {
  door "エレベーター" [at: L, open: out]
  item "KEEP OUT" [at: C, shape: caution]
  item "防犯カメラ" [at: TR, shape: camera, dir: BL]
  person detective "警部" [at: R, color: "#38bdf8"]
}

room bath "浴室" [size: 1x2] {
  item "浴槽" [at: T, shape: bath]
  item "洗面" [at: B, shape: sink]
}

hall -- suite : door [dir: T, open: in, status: locked, label: "チェーン施錠"]
suite -- bath : sliding [dir: R]`
  },
  {
    id: 'floor-house-2ldk',
    category: 'floor',
    label: '2階建て住宅（階段・水回り設備）',
    description: '0.5刻み狭小部屋・U字／直階段(up/down)・トイレ／風呂／キッチン／収納をTBLR表記で配置。',
    tags: ['住宅', '階段', '水回り', '0.5刻み'],
    code: `---
title: 現代住宅 1階間取り（TBLR・設備アイコン）
theme: light
---
floor

room ldk "LDK" [size: 3x2] {
  window "掃き出し窓" [at: B]
  item "キッチン" [at: TL, shape: kitchen]
  item "ダイニング" [at: C, shape: rounded]
  item "収納" [at: TR, shape: closet]
}

room hallway "廊下" [size: 2x1] {
  door "玄関" [at: L, open: in]
}

room stairs "階段" [size: 0.5x2, shape: stairs-u, flow: up]
room toilet "WC" [size: 1x0.5] {
  item "" [at: C, shape: toilet]
}

room wash "洗面脱衣" [size: 1x1] {
  item "洗面" [at: T, shape: sink]
  item "洗濯機" [at: B, shape: washer]
}

room bath "浴室" [size: 1x1] {
  item "" [at: C, shape: bath]
}

hallway -- ldk : door [dir: B, open: in]
hallway -- stairs : opening [dir: T]
hallway -- toilet : door [dir: R, open: out]
ldk -- wash : sliding [dir: R]
wash -- bath : door [dir: R, open: in]`
  },
  {
    id: 'floor-circular-maze',
    category: 'floor',
    label: '円形広場と商店街（放射・複数円形）',
    description: '16方位固定＋斜め支路の店舗追随、さらに先へ第2の円形広場が連結する迷路構造。',
    tags: ['円形部屋', '16方位', '複数円形'],
    code: `---
title: 地下街・円形広場の連結マップ
theme: dark
---
floor

room center "中央広間" [size: 3x3, shape: circle]
room west "西本通り" [size: 3x1]
room east "東本通り" [size: 3x1]
room north "北支路" [size: 1x2]
room south "南支路" [size: 1x2]
room wn1 "喫茶店" [size: 1x1]
room en1 "古書店" [size: 1x1]

room branch_ne "北東支路" [size: 2x1]
room b1s "骨董屋" [size: 1x1]
room plaza_ne "北東の小広場" [size: 2x2, shape: circle]
room pne1 "道具屋" [size: 1x1]
room pne2 "酒場" [size: 1x1]
room pne3 "裏路地" [size: 2x1]
room pne4 "隠れ家" [size: 1x1]

center -- west : opening [dir: W, label: "東西本通り"]
center -- east : opening [dir: E, label: "東西本通り"]
center -- north : opening [dir: N]
center -- south : opening [dir: S]
center -- branch_ne : opening [dir: NE]

west -- wn1 : opening [dir: T]
east -- en1 : opening [dir: T]
branch_ne -- b1s : opening [dir: T]
branch_ne -- plaza_ne : opening [dir: R]
plaza_ne -- pne1 : opening [dir: NE]
plaza_ne -- pne2 : opening [dir: E]
plaza_ne -- pne3 : opening [dir: N]
pne3 -- pne4 : opening [dir: T]`
  },
  {
    id: 'floor-dungeon-cave',
    category: 'floor',
    label: '地下洞窟ダンジョン（カーブ・折れ廊下）',
    description: 'distance と route: curved / ortho で部屋間を建築廊下で結ぶローグライク風ダンジョン。',
    tags: ['ダンジョン', 'カーブ廊下', '距離指定'],
    code: `---
title: 地下洞窟ダンジョン（距離・カーブ・折れ廊下）
theme: dark
distance: 1
route: curved
---
floor

room entrance "入口の広間" [size: 2x2, shape: circle] {
  door "地上へ" [at: B, open: in]
}
room cave_w "西の鍾乳洞" [size: 2x2, shape: circle] {
  item "宝箱" [at: NW, shape: rect]
}
room cave_e "東の祭壇" [size: 2x2] {
  item "祭壇" [at: C, shape: circle]
}
room treasury "隠し宝物庫" [size: 1x1] {
  item "鍵" [at: C, shape: evidence]
}
room boss "最奥の円形広間" [size: 3x3, shape: circle] {
  person hero "探索者" [at: S, color: "#38bdf8"]
}

entrance -- cave_w : opening [dir: NW]
entrance -- cave_e : opening [dir: E, route: ortho]
cave_w -- boss : opening [dir: NE]
cave_e -- boss : opening [dir: N, route: curved]
cave_e -- treasury : secret [dir: S, route: ortho, distance: 0.5]`
  },

  // === 4. プロット図 (plot) ===
  {
    id: 'plot',
    category: 'plot',
    label: '館の事件（スイムレーン）',
    description: '視点別の断片を #イベント で統合し、曜日自動追記とアリバイ矛盾検出を行う時系列図。',
    tags: ['スイムレーン', '曜日自動', '矛盾検出'],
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
    id: 'plot-scene',
    category: 'plot',
    label: '同時進行の群像劇（シーン図）',
    description: 'view: scene で同時刻の別場所シーンを並列配置し、共有人物・フラグの依存を可視化。',
    tags: ['シーン図', '並列展開', '依存関係'],
    code: `---
title: 王都決戦・群像劇（シーン図）
theme: dark
view: scene
direction: RIGHT
---

plot

who alice "アリス" color: "#38bdf8"
who bob "ボブ" color: "#22c55e"
who carol "キャロル" color: "#ef4444"
flag 結界解除 color: "#f59e0b"

scene 作戦会議 {
  when: Day1 朝
  who: alice, bob
  where: @ギルド本部
  "二手に分かれる作戦を決定"
}

scene 城門の陽動 {
  when: Day1 夜
  who: alice
  where: @王都正門
  "魔王軍の主力を引き付ける"
}

scene 地下からの潜入 {
  when: Day1 夜
  who: bob
  where: @地下水路
  "結界石を破壊する" flag: 結界解除
}

scene 玉座の決戦 {
  when: Day1 深夜
  who: alice, bob, carol
  where: @玉座の間
  "結界の消えた玉座で対峙" flag: 結界解除
}`
  },

  // === 5. 簡易地図 (map) ===
  {
    id: 'map-kingdom',
    category: 'map',
    label: '王国北部（ファンタジー地図）',
    description: '地形グループ・街道・川・所要時間ラベルで描くファンタジー世界地図。',
    tags: ['ファンタジー', '地形', '川・街道'],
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
    category: 'map',
    label: '東海道と秘密拠点（緯度経度）',
    description: '実在都市の緯度経度(lat/lng)と架空拠点の相対配置を組み合わせたハイブリッド地図。',
    tags: ['緯度経度', '実距離', 'ハイブリッド'],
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

  // === 6. 均一パネル図 (panel) ===
  {
    id: 'panel-skill-hex',
    category: 'panel',
    label: 'スキルパネル（Hex 格子）',
    description: '六角形グリッド上にスキル習得ツリーと解放条件矢印を放射配置。',
    tags: ['Hex', 'スキルツリー'],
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
    category: 'panel',
    label: '冒険者ビンゴ（Square 3x3）',
    description: '四角格子上に達成グループ・アクティブ／ロック状態をアイコン付きで表示。',
    tags: ['Square', 'ビンゴ', 'sepia'],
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

  // === 7. レーダーチャート (radar) ===
  {
    id: 'radar-status-group',
    category: 'radar',
    label: 'キャラステータス（単体）',
    description: 'Lucide アイコン付き6軸パラメータでキャラクターの能力バランスを可視化。',
    tags: ['単体', 'アイコン', 'dark'],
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
  },
  {
    id: 'radar-compare',
    category: 'radar',
    label: '勇者 vs 魔王（複数比較）',
    description: '複数キャラクターのパラメータを重ね描きして強み・弱みを対比するライトテーマ例。',
    tags: ['複数比較', '重ね描き', 'light'],
    code: `---
title: 勇者 vs 魔王 能力比較
max: 10
theme: light
---
radar

alice "アリス（勇者）" [color: "#0284c7"] {
  攻撃: 9 [icon: Sword]
  魔力: 7 [icon: Sparkles]
  防御: 8 [icon: Shield]
  機動力: 9 [icon: Compass]
  カリスマ: 8 [icon: Crown]
  運: 9 [icon: Star]
}

carol "キャロル（魔王）" [color: "#dc2626"] {
  攻撃: 10
  魔力: 10
  防御: 9
  機動力: 7
  カリスマ: 9
  運: 4
}`
  }
];
