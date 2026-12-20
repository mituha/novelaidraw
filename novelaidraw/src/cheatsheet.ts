import { detectTypeHint } from './parser/frontmatter';
import type { DiagramKind } from './types';

export type CheatsheetKind = 'common' | DiagramKind;

export interface CheatsheetItem {
  /** 表示用の短い項目名 */
  label: string;
  /** クリック時にカーソル位置へ挿入するスニペット */
  snippet: string;
  /** 短い説明 */
  description: string;
  /** 単体テスト等で文法検証に使う完全文サンプル（省略時は snippet 自体を検証） */
  sampleCode?: string;
}

export interface CheatsheetKeywordEntry {
  /** 表示および挿入されるキーワード値（定数的記述は英字表記ベース） */
  value: string;
  /** ツールチップ・補完候補などで提示する日本語の意味説明 */
  description: string;
}

export interface CheatsheetKeywordGroup {
  /** キーワード群の見出し */
  title: string;
  /** クリック挿入できるキーワード一覧（互換維持のため entries[].value と同期） */
  values: string[];
  /** 日本語説明付きのキーワードエントリ一覧 */
  entries: CheatsheetKeywordEntry[];
}

export interface CheatsheetSection {
  kind: CheatsheetKind;
  title: string;
  items: CheatsheetItem[];
  keywords?: CheatsheetKeywordGroup[];
}

function kwGroup(title: string, entries: CheatsheetKeywordEntry[]): CheatsheetKeywordGroup {
  return {
    title,
    values: entries.map((e) => e.value),
    entries
  };
}

/**
 * 小説執筆者向け Web エディター／補完候補用の文法チートシート定義（SSOT）
 */
export const SYNTAX_CHEATSHEET: CheatsheetSection[] = [
  {
    kind: 'common',
    title: '共通の記法（ルビ・エイリアス・メモ）',
    items: [
      {
        label: 'ルビ（パイプ付）',
        snippet: '|相棒《バディ》',
        description: '漢字以外の語にもルビを振る',
        sampleCode: 'wanta "猫乃わん太" [|相棒《バディ》]'
      },
      {
        label: 'ルビ（漢字）',
        snippet: '猫乃《ねこの》わん太',
        description: '漢字直後は | を省略可（ルビ除去で同一人物識別）',
        sampleCode: '猫乃《ねこの》わん太 [相棒]'
      },
      {
        label: '傍点',
        snippet: '《《黒幕》》',
        description: '文字の上に傍点（﹅）を付ける',
        sampleCode: '謎の人物 [《《黒幕》》]'
      },
      {
        label: '1行内改行',
        snippet: '"行1/n行2"',
        description: 'ラベルやメモの中で複数行表示にする',
        sampleCode: 'note for アリス : "行1/n行2"'
      },
      {
        label: 'エイリアス',
        snippet: 'wanta "猫乃《ねこの》わん太" わん太 [相棒]',
        description: 'ID・表示名・別名を空白または , 区切りで紐付け'
      },
      {
        label: '吹き出し',
        snippet: 'note for わん太 : "メモ/n2行目"',
        description: '対象要素の近くに注釈吹き出しを配置'
      },
      {
        label: 'コメント',
        snippet: '// コメント',
        description: '// から行末までコメント扱い',
        sampleCode: '// コメント\nアリス'
      }
    ],
    keywords: [
      kwGroup('テーマ (theme)', [
        { value: 'dark', description: 'ダークテーマ' },
        { value: 'light', description: 'ライトテーマ' },
        { value: 'sepia', description: 'セピアテーマ' }
      ]),
      kwGroup('配置 (layout)', [
        { value: 'organic', description: '360°全方位配置（既定）' },
        { value: 'layered', description: '縦横固定の階層配置' }
      ]),
      kwGroup('向き (direction)', [
        { value: 'RIGHT', description: '左から右へ展開' },
        { value: 'DOWN', description: '上から下へ展開' },
        { value: 'LEFT', description: '右から左へ展開' },
        { value: 'UP', description: '下から上へ展開' }
      ])
    ]
  },
  {
    kind: 'relation',
    title: '人物相関図 (relation)',
    items: [
      {
        label: '人物宣言',
        snippet: '有栖川アリス [名探偵, "#38bdf8"]',
        description: '名前と属性（肩書・色など）を宣言'
      },
      {
        label: 'グループ',
        snippet: 'group 組織名 {\n  アリス [探偵]\n}',
        description: '複数の人物を破線枠でまとめる'
      },
      {
        label: '関係矢印',
        snippet: 'アリス --> わん太 : 信頼 [ally]',
        description: '関係線とラベル・色プリセットを指定'
      },
      {
        label: '双方向・対立',
        snippet: 'アリス <--> 宿敵 : ライバル [rival]',
        description: '双方向矢印 <--> や破線 -.-> を指定'
      }
    ],
    keywords: [
      kwGroup('矢印記号', [
        { value: '-->', description: '片方向の実線矢印' },
        { value: '==>', description: '強調の太線矢印' },
        { value: '<-->', description: '双方向の矢印' },
        { value: '-.->', description: '破線矢印（秘密・過去など）' },
        { value: '---', description: '矢印なしの無向実線' }
      ]),
      kwGroup('関係タイプ', [
        { value: 'ally', description: '味方・協力' },
        { value: 'love', description: '恋愛・好意' },
        { value: 'rival', description: '敵対・ライバル' },
        { value: 'family', description: '血縁・家族' },
        { value: 'trust', description: '信頼' },
        { value: 'hostile', description: '敵意' }
      ]),
      kwGroup('状態', [
        { value: 'deceased', description: '故人（†表記＋破線枠）' }
      ])
    ]
  },
  {
    kind: 'family',
    title: '家系図 (family)',
    items: [
      {
        label: '人物宣言',
        snippet: 'アルフレッド王 [初代国王, deceased]',
        description: 'deceased を指定すると破線＋†表記になる'
      },
      {
        label: '正式婚姻と子',
        snippet: '夫 === 妻 -> 長男, 長女',
        description: '二重線で夫婦を結び、実子を下に配置'
      },
      {
        label: '側室・事実婚',
        snippet: '夫 =.= 側室 -> 次男',
        description: '破線でパートナー関係を表現'
      },
      {
        label: '養子縁組',
        snippet: '親 -.-> 養子',
        description: '破線矢印で養子や非血縁の子を表現'
      }
    ],
    keywords: [
      kwGroup('婚姻記号', [
        { value: '===', description: '正式な婚姻（二重線）' },
        { value: '=.=', description: '側室・事実婚（破線）' }
      ]),
      kwGroup('親子記号', [
        { value: '->', description: '実子ライン（実線）' },
        { value: '-.->', description: '養子縁組（破線）' }
      ]),
      kwGroup('状態', [
        { value: 'deceased', description: '故人（†表記＋破線枠）' }
      ])
    ]
  },
  {
    kind: 'floor',
    title: '間取り図 (floor)',
    items: [
      {
        label: '部屋ブロック',
        snippet: 'room 書斎 [2x2] {\n  window 北窓 [N, locked]\n  item 執務机 [N]\n  person 主人 [C, 被害者, deceased]\n}',
        description: 'サイズ（幅x高さ）と室内要素をまとめて定義'
      },
      {
        label: '外部ドア（玄関等）',
        snippet: 'door 玄関 [B, in, locked]',
        description: '部屋の外壁に玄関や勝手口などの出入口を配置'
      },
      {
        label: '窓',
        snippet: 'window 北窓 [N, locked]',
        description: '指定方向の壁に窓と施錠/開放状態を配置'
      },
      {
        label: '家具・印',
        snippet: 'item 丸テーブル [E, circle]',
        description: '方位と図形を指定して室内に配置'
      },
      {
        label: '重ね描き配置',
        snippet: 'item "" [shape: bed, at: N]\nitem 遺体 [shape: body, overlap: true]',
        description: 'overlap: true で衝突回避をせず直前要素（または指定方位）へ重ねて描画'
      },
      {
        label: '人物配置',
        snippet: 'person アリス [W, 探偵]',
        description: '室内の指定方位へ人物ピンを配置'
      },
      {
        label: '部屋接続',
        snippet: '廊下 -- 書斎 : door [N, in-left, locked]',
        description: '部屋同士の隣接方向とドア種別・開き方を指定'
      },
      {
        label: '動線・視線',
        snippet: 'アリス -.-> 書斎 : 隙間から確認',
        description: '人物の移動ルートや視線矢印を重ね描き'
      }
    ],
    keywords: [
      kwGroup('画面基準9方位（TBLR）', [
        { value: 'T', description: '上（画面基準）' },
        { value: 'TR', description: '右上（画面基準）' },
        { value: 'R', description: '右（画面基準）' },
        { value: 'BR', description: '右下（画面基準）' },
        { value: 'B', description: '下（画面基準）' },
        { value: 'BL', description: '左下（画面基準）' },
        { value: 'L', description: '左（画面基準）' },
        { value: 'TL', description: '左上（画面基準）' },
        { value: 'C', description: '中央' }
      ]),
      kwGroup('東西南北9方位（NESW）', [
        { value: 'N', description: '北（上）' },
        { value: 'NE', description: '北東（右上）' },
        { value: 'E', description: '東（右）' },
        { value: 'SE', description: '南東（右下）' },
        { value: 'S', description: '南（下）' },
        { value: 'SW', description: '南西（左下）' },
        { value: 'W', description: '西（左）' },
        { value: 'NW', description: '北西（左上）' }
      ]),
      kwGroup('家具・階段・設備図形', [
        { value: 'rect', description: '長方形（机・棚など）' },
        { value: 'rounded', description: '角丸四角形（ソファなど）' },
        { value: 'circle', description: '円形（丸テーブルなど）' },
        { value: 'diamond', description: 'ひし形' },
        { value: 'stairs', description: '直階段（up/down対応）' },
        { value: 'stairs-u', description: '折り返し階段（U字）' },
        { value: 'stairs-l', description: 'L字階段' },
        { value: 'spiral', description: '螺旋階段' },
        { value: 'toilet', description: 'トイレ（便器）' },
        { value: 'bath', description: '風呂（浴槽・洗い場）' },
        { value: 'sink', description: '洗面台' },
        { value: 'kitchen', description: 'キッチン（シンク＋コンロ）' },
        { value: 'washer', description: '洗濯機' },
        { value: 'bed', description: 'ベッド' },
        { value: 'closet', description: '収納・クローゼット' }
      ]),
      kwGroup('ミステリー現場記号', [
        { value: 'body', description: 'チョーク人型（死体跡）' },
        { value: 'mark', description: '赤いバッテン印（現場マーカー）' },
        { value: 'caution', description: '立入禁止・規制線テープ' },
        { value: 'evidence', description: '鑑識札・証拠品マーカー' },
        { value: 'blood', description: '血痕・血だまり' },
        { value: 'camera', description: '監視カメラ（視野付き）' },
        { value: 'footprint', description: '足跡・靴跡' }
      ]),
      kwGroup('状態', [
        { value: 'deceased', description: '故人（†表記＋破線枠）' },
        { value: 'locked', description: '施錠中（鍵アイコン）' },
        { value: 'open', description: '開放状態' },
        { value: 'broken', description: '破損状態' }
      ]),
      kwGroup('ドア種別', [
        { value: 'door', description: '片開き戸' },
        { value: 'sliding', description: '引き戸' },
        { value: 'double', description: '両開き戸' },
        { value: 'secret', description: '隠し扉' },
        { value: 'opening', description: '通路・開口（扉なし）' },
        { value: 'wall', description: '壁（接続固定・開口なし）' }
      ]),
      kwGroup('開き方', [
        { value: 'in', description: '内開き' },
        { value: 'out', description: '外開き' },
        { value: 'in-left', description: '内左開き' },
        { value: 'in-right', description: '内右開き' },
        { value: 'out-left', description: '外左開き' },
        { value: 'out-right', description: '外右開き' }
      ])
    ]
  },
  {
    kind: 'plot',
    title: 'プロット図 (plot)',
    items: [
      {
        label: 'シーン',
        snippet: 'scene シーン名 {\n  when: Day1 21:00-23:00\n  who: アリス\n  where: @書斎\n  "手紙を読む" #手紙\n}',
        description: '共通の時刻・人物・場所を継承するシーン枠'
      },
      {
        label: '人物視点',
        snippet: 'アリス {\n  Day1 21:00 @書斎 "手紙を読む" #手紙\n}',
        description: '人物ごとの断片記述（同一 #イベント は自動統合）'
      },
      {
        label: 'スレッド',
        snippet: 'thread 謎 {\n  #手紙\n  #合流\n}',
        description: '#イベント に話の糸（分類）を付与'
      },
      {
        label: 'フラグ',
        snippet: 'flag 鍵 color: "#f59e0b"',
        description: 'アイテム・伏線など人物以外の追跡対象を定義'
      },
      {
        label: '場所定義',
        snippet: 'where 書斎 [color: "#64748b"]',
        description: '場所の表示名・別名・色を事前定義（@場所 にも対応）'
      },
      {
        label: '実日付',
        snippet: '2026/12/04 18:41 @駅前 "合流する" #合流',
        description: '年月日が揃う実日付には自動で曜日(金)を追記'
      }
    ],
    keywords: [
      kwGroup('5W1H・分類', [
        { value: 'when:', description: 'いつ（緩い日時・区間・独自暦）' },
        { value: 'who:', description: '誰が（カンマ区切り、[]不要）' },
        { value: 'where:', description: 'どこで（@場所 省略可）' },
        { value: 'what:', description: '何をした' },
        { value: 'why:', description: 'なぜ（動機・原因）' },
        { value: 'how:', description: 'どうやって（手段）' },
        { value: 'thread:', description: '話の糸（作者側分類）' },
        { value: 'flag:', description: 'フラグ・アイテム等の追跡対象' }
      ]),
      kwGroup('簡易記号', [
        { value: '@', description: '場所の簡易表記（例: @書斎）' },
        { value: '#', description: '複数視点の断片を統合するイベントキー（例: #手紙）' }
      ]),
      kwGroup('向き・分類', [
        { value: 'RIGHT', description: '横時間軸（左→右・既定）' },
        { value: 'DOWN', description: '縦時間軸（上→下）' },
        { value: 'who', description: '人物＋フラグ別レーン（既定）' },
        { value: 'where', description: '場所別レーン' },
        { value: 'thread', description: 'スレッド別レーン' },
        { value: 'flag', description: 'フラグ別レーン' }
      ])
    ]
  },
  {
    kind: 'map',
    title: '簡易地図 (map)',
    items: [
      {
        label: '地点（ランドマーク）',
        snippet: 'capital "首都" [icon: Crown, role: "王都", size: large]',
        description: 'Lucide アイコンとサイズを指定して地点を宣言'
      },
      {
        label: '絶対位置（緯度経度）',
        snippet: 'tokyo "東京" [icon: Crown, lat: 35.6812, lng: 139.7671]\nosaka "大阪" [icon: Building2, latlng: "34.6937, 135.5023"]',
        description: 'lat/lng または Googleマップ形式の latlng で正確な絶対位置へ固定配置'
      },
      {
        label: '面エリア（囲み／独立）',
        snippet: 'group north "北部高原" [type: highland] {\n  academy "魔法学園都市" [icon: GraduationCap]\n}',
        description: '地点を囲む地形エリア（空宣言で海・森などの独立面も可）'
      },
      {
        label: '経路・チェーン接続',
        snippet: 'capital -- village -- academy : road [dir: N, distance: "徒歩2日"]',
        description: '地点間を街道・川・航路で接続（distance でエッジ長を自動換算）'
      },
      {
        label: '独立 path（隙間を縫う川・山脈）',
        snippet: 'path 大河 [type: river, between: "capital, village"]',
        description: '始点・終点ランドマークなしで川・国境・山脈・海岸線を配置'
      }
    ],
    keywords: [
      kwGroup('経路種別', [
        { value: 'road', description: '街道（破線・既定）' },
        { value: 'highway', description: '大街道（太実線）' },
        { value: 'path', description: '小道・獣道（点線）' },
        { value: 'river', description: '川・大河（青い曲線）' },
        { value: 'sea', description: '航路（水色破線）' },
        { value: 'border', description: '国境（一点鎖線）' },
        { value: 'mountain', description: '山脈（山稜記号列）' },
        { value: 'coast', description: '海岸線' }
      ]),
      kwGroup('面エリア地形', [
        { value: 'forest', description: '森・森林（木シンボル散布）' },
        { value: 'highland', description: '高原（山シンボル散布）' },
        { value: 'mountain', description: '山岳（山シンボル散布）' },
        { value: 'sea', description: '海・湾（波シンボル散布）' },
        { value: 'lake', description: '湖' },
        { value: 'desert', description: '砂漠' },
        { value: 'territory', description: '領土・王国' }
      ]),
      kwGroup('主要アイコン例', [
        { value: 'Crown', description: '首都・王都' },
        { value: 'Castle', description: '城・砦・ダンジョン' },
        { value: 'House', description: '村・家（Home も可）' },
        { value: 'Anchor', description: '港' },
        { value: 'GraduationCap', description: '学園・大学' },
        { value: 'TreePine', description: '森・祠' },
        { value: 'MapPin', description: '既定マーカー' }
      ])
    ]
  },
  {
    kind: 'panel',
    title: '均一パネル図 (panel)',
    items: [
      {
        label: 'パネル項目（座標・アイコン・状態）',
        snippet: 'skill "スキル" [at: "0,0", icon: Sparkles, status: active]',
        description: 'Hex は "リング,スロット"（時計盤規約）、Square は "x,y" で指定'
      },
      {
        label: '依存関係（インライン宣言可）',
        snippet: 'ryouri --> kaitai "解体"',
        description: '依存で結ばれた項目同士を隣接マスへ自動配置（複数前提も対応）'
      },
      {
        label: 'グループ色分け',
        snippet: 'group combat "戦闘系" [color: "#ef4444"] {\n  slash "斬撃" [icon: Swords]\n}',
        description: '系統ごとのパネル背景色をまとめて指定'
      }
    ],
    keywords: [
      kwGroup('盤面形状 (frontmatter shape)', [
        { value: 'hex', description: '六角形パネル（Pointy-top・既定）' },
        { value: 'square', description: '四角形格子・ビンゴ盤面' }
      ]),
      kwGroup('状態 (status)', [
        { value: 'active', description: '取得済・強調枠' },
        { value: 'locked', description: '未取得・未解放（半透明＋破線）' }
      ]),
      kwGroup('主要属性', [
        { value: 'at', description: '座標指定（Hex: "r,s" / Square: "x,y"）' },
        { value: 'icon', description: 'Lucide アイコン名' },
        { value: 'color', description: 'パネル背景色' }
      ])
    ]
  },
  {
    kind: 'radar',
    title: 'レーダーチャート (radar)',
    items: [
      {
        label: 'グループ記法（正規形）',
        snippet: 'wanta "わん太" [color: "#e53935"] {\n  力: 9\n  魔力: 10\n  精神力: 10\n  魅力: 8\n  器用さ: 7\n  運: 5\n}',
        description: 'キャラクター名・色・各ステータス軸をブロックで記述'
      },
      {
        label: '軸アイコン付き指定',
        snippet: '力: 9 [icon: Sword]',
        description: '軸ラベルの先頭に厳選 Lucide アイコンを表示',
        sampleCode: '力: 9 [icon: Sword]\n魔力: 10 [icon: Sparkles]\n運: 5'
      }
    ],
    keywords: [
      kwGroup('フロントマター項目', [
        { value: 'min', description: '全体最小値（省略時は自動決定）' },
        { value: 'max', description: '全体最大値（省略時はデータ最大値）' },
        { value: 'ticks', description: '多角形グリッドの段数（2〜10、既定 5）' },
        { value: 'name', description: '簡易記法時の系列名（名前 でも可）' },
        { value: 'color', description: '簡易記法時の系列色（色 でも可）' }
      ])
    ]
  }
];

const DIAGRAM_KIND_LINE_RE = /^(relation|family|floor|plot|map|panel|radar)(?![a-zA-Z0-9_])/;

/**
 * 入力 DSL 文字列から現在のダイアグラム種別（relation / family / floor / plot / map / panel）を判定する。
 * 優先順位: 上位オーバーライド (overrideType) > YAML フロントマター (type/kind/図種/タイプ) > 本文先頭キーワード行。
 */
export function detectDiagramKind(
  code: string,
  overrideType?: DiagramKind
): DiagramKind | undefined {
  if (overrideType) return overrideType;
  if (!code) return undefined;
  const normalized = code.replace(/\r\n/g, '\n');

  let body = normalized;
  const fmMatch = normalized.match(/^\s*---\n([\s\S]*?)\n---(?:\n|$)/);
  if (fmMatch) {
    const fmType = detectTypeHint(normalized);
    if (fmType) return fmType;
    body = normalized.slice(fmMatch[0].length);
  } else if (/^\s*---\n/.test(normalized)) {
    // 書きかけの未閉鎖フロントマター内では誤検出を避けるため undefined を返す
    return undefined;
  }

  const lines = body.split('\n');
  for (const rawLine of lines) {
    const clean = rawLine
      .replace(/\/\/[^\n]*/g, '')
      .trim();
    if (!clean) continue;

    const match = clean.match(DIAGRAM_KIND_LINE_RE);
    return match ? (match[1] as DiagramKind) : undefined;
  }

  return undefined;
}
