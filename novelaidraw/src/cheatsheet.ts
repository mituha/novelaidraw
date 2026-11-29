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

export interface CheatsheetKeywordGroup {
  /** キーワード群の見出し */
  title: string;
  /** クリック挿入できるキーワード一覧 */
  values: string[];
}

export interface CheatsheetSection {
  kind: CheatsheetKind;
  title: string;
  items: CheatsheetItem[];
  keywords?: CheatsheetKeywordGroup[];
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
        snippet: '# コメント',
        description: '# または // から行末までコメント扱い',
        sampleCode: '# コメント\nアリス'
      }
    ],
    keywords: [
      {
        title: 'テーマ (theme)',
        values: ['dark', 'light', 'sepia']
      },
      {
        title: '配置 (layout)',
        values: ['organic', 'layered']
      },
      {
        title: '向き (direction)',
        values: ['RIGHT', 'DOWN', 'LEFT', 'UP']
      }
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
      {
        title: '矢印記号',
        values: ['-->', '==>', '<-->', '-.->', '---']
      },
      {
        title: '関係タイプ',
        values: ['ally', 'love', 'rival', 'family', 'trust', 'hostile']
      },
      {
        title: '状態',
        values: ['故人', 'deceased']
      }
    ]
  },
  {
    kind: 'family',
    title: '家系図 (family)',
    items: [
      {
        label: '人物宣言',
        snippet: 'アルフレッド王 [初代国王, 故人]',
        description: '故人を指定すると破線＋†表記になる'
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
      {
        title: '婚姻記号',
        values: ['===', '=.=']
      },
      {
        title: '親子記号',
        values: ['->', '-.->']
      },
      {
        title: '状態',
        values: ['故人', 'deceased']
      }
    ]
  },
  {
    kind: 'floor',
    title: '間取り図 (floor)',
    items: [
      {
        label: '部屋ブロック',
        snippet: 'room 書斎 [2x2] {\n  window 北窓 [N, 施錠]\n  item 執務机 [N]\n  person 主人 [C, 被害者, 故人]\n}',
        description: 'サイズ（幅x高さ）と室内要素をまとめて定義'
      },
      {
        label: '窓',
        snippet: 'window 北窓 [N, 施錠]',
        description: '指定方角の壁に窓と施錠/開放状態を配置'
      },
      {
        label: '家具・印',
        snippet: 'item 丸テーブル [E, 円]',
        description: '方位と図形を指定して室内に配置'
      },
      {
        label: '人物配置',
        snippet: 'person アリス [W, 探偵]',
        description: '室内の指定方位へ人物ピンを配置'
      },
      {
        label: '部屋接続',
        snippet: '廊下 -- 書斎 : 開き戸 [N, 内左開き, 施錠]',
        description: '部屋同士の隣接方向とドア種別・開き方を指定'
      },
      {
        label: '動線・視線',
        snippet: 'アリス -.-> 書斎 : 隙間から確認',
        description: '人物の移動ルートや視線矢印を重ね描き'
      }
    ],
    keywords: [
      {
        title: '室内9方位',
        values: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'C', '北', '北東', '東', '南東', '南', '南西', '西', '北西', '中央']
      },
      {
        title: '家具図形',
        values: ['長方形', '角丸', '円', 'ひし形', '印', '階段']
      },
      {
        title: '状態',
        values: ['故人', '施錠', '開放', '破損']
      },
      {
        title: 'ドア種別',
        values: ['開き戸', '引き戸', '両開き', '隠し扉', '通路', '壁']
      },
      {
        title: '開き方',
        values: ['内開き', '外開き', '内左開き', '内右開き', '外左開き', '外右開き']
      }
    ]
  }
];

const DIAGRAM_KIND_LINE_RE = /^(relation|family|floor)(?![a-zA-Z0-9_])/;

/**
 * 入力 DSL 文字列から現在のダイアグラム種別（relation / family / floor）を判定する。
 * YAML フロントマター・空行・コメント行を読み飛ばして最初の宣言行を参照する。
 */
export function detectDiagramKind(code: string): DiagramKind | undefined {
  if (!code) return undefined;
  const normalized = code.replace(/\r\n/g, '\n');

  let body = normalized;
  const fmMatch = normalized.match(/^\s*---\n([\s\S]*?)\n---(?:\n|$)/);
  if (fmMatch) {
    body = normalized.slice(fmMatch[0].length);
  } else if (/^\s*---\n/.test(normalized)) {
    // 書きかけの未閉鎖フロントマター内では誤検出を避けるため undefined を返す
    return undefined;
  }

  const lines = body.split('\n');
  for (const rawLine of lines) {
    const clean = rawLine
      .replace(/#[^\n]*/g, '')
      .replace(/\/\/[^\n]*/g, '')
      .trim();
    if (!clean) continue;

    const match = clean.match(DIAGRAM_KIND_LINE_RE);
    return match ? (match[1] as DiagramKind) : undefined;
  }

  return undefined;
}
