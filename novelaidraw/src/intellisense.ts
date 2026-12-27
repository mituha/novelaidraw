import { SYNTAX_CHEATSHEET, detectDiagramKind } from './cheatsheet';
import { parseNovelaidraw, validateNovelaidraw } from './parser/ast-to-ir';
import { CURATED_LUCIDE_ICON_NAMES } from './renderer/lucide-icons';
import type { DiagramKind, GraphIR, NovelaidrawDiagnostic } from './types';
import { stripNovelSyntax } from './utils/novel-text';

export interface MarkdownCodeBlock {
  language: string;
  code: string;
  /** 開きフェンス行（1始まり） */
  fenceStartLine: number;
  /** コード本文開始行（1始まり） */
  contentStartLine: number;
  /** コード本文終了行（1始まり。空または未閉鎖時は末尾行） */
  contentEndLine: number;
  /** 閉じフェンスで終了しているか */
  closed: boolean;
}

export type NovelaidrawSymbolKind =
  | 'person'
  | 'group'
  | 'room'
  | 'item'
  | 'window'
  | 'place'
  | 'flag'
  | 'thread'
  | 'scene'
  | 'event';

export interface NovelaidrawSymbol {
  kind: NovelaidrawSymbolKind;
  id: string;
  displayName: string;
  canonicalName: string;
  aliases: string[];
  role?: string;
  status?: string;
  roomId?: string;
}

export type CompletionKind =
  | 'keyword'
  | 'snippet'
  | 'operator'
  | 'property'
  | 'value'
  | 'person'
  | 'room'
  | 'item'
  | 'group';

export interface NovelaidrawCompletionItem {
  label: string;
  kind: CompletionKind;
  insertText: string;
  isSnippet?: boolean;
  detail: string;
  documentation?: string;
  filterText?: string;
  sortText?: string;
}

export interface NovelaidrawHoverInfo {
  title: string;
  contents: string;
}

export interface MarkdownNovelaidrawDiagnostic extends NovelaidrawDiagnostic {
  /** コードブロック本文開始行（Markdown 全体での1始まり行番号） */
  blockStartLine: number;
}

/**
 * Monaco Editor の editor.IMarkerData と互換なマーカー形式
 */
export interface MonacoMarkerData {
  severity: 8 | 4 | 2 | 1;
  startLineNumber: number;
  startColumn: number;
  endLineNumber: number;
  endColumn: number;
  message: string;
  source: 'novelaidraw';
}

/**
 * Markdown 内で novelaidraw インテリセンスの対象とするフェンスコードブロック言語名一覧
 */
export const NOVELAIDRAW_CODE_BLOCK_LANGUAGES = [
  'novelaid',
  'novel',
  'novelaidraw',
  'ndraw',
  'radar',
  'novelaid-radar'
] as const;

const TARGET_BLOCK_LANGUAGES = new Set<string>(NOVELAIDRAW_CODE_BLOCK_LANGUAGES);

function inferBlockOverrideType(language: string): DiagramKind | undefined {
  if (language === 'radar' || language === 'novelaid-radar') {
    return 'radar';
  }
  return undefined;
}

/**
 * Markdown テキストから `novelaid` / `novel` / `novelaidraw` / `ndraw` フェンスコードブロックを抽出する
 */
export function findNovelaidrawBlocksInMarkdown(markdown: string): MarkdownCodeBlock[] {
  if (!markdown) return [];
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownCodeBlock[] = [];

  let activeFence: {
    fenceChar: string;
    fenceLen: number;
    language: string;
    fenceStartLine: number;
    contentStartLine: number;
    contentLines: string[];
  } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const rawLine = lines[i];

    if (!activeFence) {
      const openMatch = rawLine.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
      if (openMatch) {
        const fence = openMatch[1];
        const info = openMatch[2].trim();
        const langToken = info.split(/\s+/)[0]?.toLowerCase() ?? '';
        activeFence = {
          fenceChar: fence[0],
          fenceLen: fence.length,
          language: langToken,
          fenceStartLine: lineNum,
          contentStartLine: lineNum + 1,
          contentLines: []
        };
      }
      continue;
    }

    const closeRe = new RegExp(`^\\s{0,3}${activeFence.fenceChar}{${activeFence.fenceLen},}\\s*$`);
    if (closeRe.test(rawLine)) {
      if (TARGET_BLOCK_LANGUAGES.has(activeFence.language)) {
        blocks.push({
          language: activeFence.language,
          code: activeFence.contentLines.join('\n'),
          fenceStartLine: activeFence.fenceStartLine,
          contentStartLine: activeFence.contentStartLine,
          contentEndLine: Math.max(activeFence.fenceStartLine, lineNum - 1),
          closed: true
        });
      }
      activeFence = null;
      continue;
    }

    activeFence.contentLines.push(rawLine);
  }

  // 未閉鎖の入力中コードブロックも安全に拾う
  if (activeFence && TARGET_BLOCK_LANGUAGES.has(activeFence.language)) {
    blocks.push({
      language: activeFence.language,
      code: activeFence.contentLines.join('\n'),
      fenceStartLine: activeFence.fenceStartLine,
      contentStartLine: activeFence.contentStartLine,
      contentEndLine: lines.length,
      closed: false
    });
  }

  return blocks;
}

/**
 * 指定された 1始まり行番号を含む `novelaid` / `novel` / `novelaidraw` / `ndraw` コードブロックを返す
 */
export function findNovelaidrawBlockAtLine(
  markdown: string,
  line1Based: number
): MarkdownCodeBlock | undefined {
  const blocks = findNovelaidrawBlocksInMarkdown(markdown);
  for (const block of blocks) {
    if (line1Based >= block.contentStartLine && line1Based <= block.contentEndLine) {
      return block;
    }
  }
  return undefined;
}

function maskLinesBlank(code: string, lineNumbers: number[]): string {
  if (lineNumbers.length === 0) return code;
  const targetSet = new Set(lineNumbers);
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (targetSet.has(i + 1)) {
      lines[i] = '';
    }
  }
  return lines.join('\n');
}

function irToSymbols(ir: GraphIR): NovelaidrawSymbol[] {
  const symbols: NovelaidrawSymbol[] = [];

  for (const node of ir.nodes) {
    symbols.push({
      kind: 'person',
      id: node.id,
      displayName: node.name,
      canonicalName: node.canonicalName ?? stripNovelSyntax(node.name),
      aliases: node.aliases ?? [],
      role: node.role,
      status: node.status,
      roomId: node.roomId
    });
  }

  for (const group of ir.groups) {
    symbols.push({
      kind: 'group',
      id: group.id,
      displayName: group.label,
      canonicalName: stripNovelSyntax(group.label),
      aliases: group.aliases ?? []
    });
  }

  for (const room of ir.rooms) {
    symbols.push({
      kind: 'room',
      id: room.id,
      displayName: room.label,
      canonicalName: stripNovelSyntax(room.label),
      aliases: room.aliases ?? []
    });
    for (const item of room.items) {
      symbols.push({
        kind: 'item',
        id: item.id,
        displayName: item.label,
        canonicalName: stripNovelSyntax(item.label),
        aliases: item.aliases ?? [],
        roomId: room.id
      });
    }
    for (const win of room.windows) {
      symbols.push({
        kind: 'window',
        id: win.id,
        displayName: win.label ?? win.id,
        canonicalName: stripNovelSyntax(win.label ?? win.id),
        aliases: win.aliases ?? [],
        status: win.status,
        roomId: room.id
      });
    }
  }

  if (ir.plot) {
    for (const ent of ir.plot.entities) {
      const symKind: NovelaidrawSymbolKind =
        ent.kind === 'who'
          ? 'person'
          : ent.kind === 'where'
            ? 'place'
            : ent.kind === 'flag'
              ? 'flag'
              : 'thread';
      symbols.push({
        kind: symKind,
        id: ent.id,
        displayName: ent.name,
        canonicalName: ent.canonicalName,
        aliases: ent.aliases ?? [],
        role: ent.role
      });
    }
    for (const sc of ir.plot.scenes) {
      if (sc.isAuto) continue;
      symbols.push({
        kind: 'scene',
        id: sc.id,
        displayName: sc.name,
        canonicalName: stripNovelSyntax(sc.name),
        aliases: []
      });
    }
    const seenEventKeys = new Set<string>();
    for (const ev of ir.plot.mergedEvents) {
      if (!ev.eventKey || seenEventKeys.has(ev.eventKey)) continue;
      seenEventKeys.add(ev.eventKey);
      symbols.push({
        kind: 'event',
        id: ev.eventKey,
        displayName: `#${ev.eventKey}`,
        canonicalName: ev.eventKey,
        aliases: [],
        role: ev.whats[0]
      });
    }
  }

  if (ir.map) {
    for (const pl of ir.map.places) {
      symbols.push({
        kind: 'place',
        id: pl.id,
        displayName: pl.name,
        canonicalName: pl.canonicalName ?? stripNovelSyntax(pl.name),
        aliases: pl.aliases ?? [],
        role: pl.role
      });
    }
    for (const ar of ir.map.areas) {
      symbols.push({
        kind: 'group',
        id: ar.id,
        displayName: ar.label,
        canonicalName: stripNovelSyntax(ar.label),
        aliases: ar.aliases ?? []
      });
    }
  }

  if (ir.panel) {
    for (const pn of ir.panel.nodes) {
      symbols.push({
        kind: 'item',
        id: pn.id,
        displayName: pn.name,
        canonicalName: pn.canonicalName ?? stripNovelSyntax(pn.name),
        aliases: pn.aliases ?? [],
        role: pn.role,
        status: pn.status
      });
    }
    for (const pg of ir.panel.groups) {
      symbols.push({
        kind: 'group',
        id: pg.id,
        displayName: pg.label,
        canonicalName: stripNovelSyntax(pg.label),
        aliases: []
      });
    }
  }

  return symbols;
}

function tokenizeSimpleNames(segment: string): Array<{ raw: string; value: string; quoted: boolean }> {
  const result: Array<{ raw: string; value: string; quoted: boolean }> = [];
  const re = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s,[\]{}:;]+)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(segment)) !== null) {
    if (match[1] !== undefined) {
      result.push({ raw: match[0], value: match[1], quoted: true });
    } else if (match[2] !== undefined) {
      result.push({ raw: match[0], value: match[2], quoted: true });
    } else if (match[3] !== undefined) {
      result.push({ raw: match[0], value: match[3], quoted: false });
    }
  }
  return result;
}

function fallbackExtractSymbols(code: string, excludeLine1Based?: number): NovelaidrawSymbol[] {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const map = new Map<string, NovelaidrawSymbol>();

  const registerFromTokens = (
    kind: NovelaidrawSymbolKind,
    tokens: Array<{ raw: string; value: string; quoted: boolean }>
  ) => {
    if (tokens.length === 0) return;
    const first = tokens[0];
    const isAsciiId = !first.quoted && /^[0-9]*[A-Za-z_][A-Za-z0-9_]*$/.test(first.value);
    const id = isAsciiId && tokens.length >= 2 ? first.value : stripNovelSyntax(first.value);
    const displayName = isAsciiId && tokens.length >= 2 ? tokens[1].value : first.value;
    const aliases = (isAsciiId && tokens.length >= 2 ? tokens.slice(2) : tokens.slice(1)).map((t) => t.value);
    if (!id) return;

    const existing = map.get(`${kind}:${id}`);
    if (!existing) {
      map.set(`${kind}:${id}`, {
        kind,
        id,
        displayName,
        canonicalName: stripNovelSyntax(displayName),
        aliases
      });
    } else {
      for (const a of aliases) {
        if (!existing.aliases.includes(a)) existing.aliases.push(a);
      }
    }
  };

  let inFm = false;
  for (let i = 0; i < lines.length; i++) {
    if (excludeLine1Based && i + 1 === excludeLine1Based) continue;
    const line = lines[i].replace(/\/\/[^\n]*/g, '').trim();
    if (!line) continue;
    if (i === 0 && line === '---') {
      inFm = true;
      continue;
    }
    if (inFm) {
      if (line === '---') inFm = false;
      continue;
    }
    if (/^(relation|family|floor|plot|map|panel|radar);?$/.test(line) || line === '}' || line === '{') continue;

    // plot 用の @場所・#イベントを簡易抽出
    for (const m of line.matchAll(/@([^\s,、[\]{}:;"']+)/g)) {
      const place = m[1];
      if (place) registerFromTokens('place', [{ raw: place, value: place, quoted: false }]);
    }
    for (const m of line.matchAll(/#([^\s,、[\]{}:;"']+)/g)) {
      const evKey = m[1];
      if (evKey) {
        const key = `event:${evKey}`;
        if (!map.has(key)) {
          map.set(key, {
            kind: 'event',
            id: evKey,
            displayName: `#${evKey}`,
            canonicalName: evKey,
            aliases: []
          });
        }
      }
    }

    const cleanHead = line.replace(/\[[^\]]*\]/g, '').replace(/[{}]/g, '').trim();
    if (!cleanHead) continue;

    const kwMatch = cleanHead.match(/^(group|room|item|person|window|who|where|flag|thread|scene)\s+(.+)$/);
    if (kwMatch) {
      const rawKw = kwMatch[1];
      const kind: NovelaidrawSymbolKind =
        rawKw === 'who'
          ? 'person'
          : rawKw === 'where'
            ? 'place'
            : (rawKw as NovelaidrawSymbolKind);
      registerFromTokens(kind, tokenizeSimpleNames(kwMatch[2]));
      continue;
    }
    if (/^(note\b|for\b)/.test(cleanHead)) continue;
    if (/(-->|==>|<-->|-\.->|---|===|=\.=|->|--)/.test(cleanHead)) continue;

    registerFromTokens('person', tokenizeSimpleNames(cleanHead));
  }

  return Array.from(map.values());
}

/**
 * 入力途中の構文エラーを含む DSL からも定義済みシンボル（人物・エイリアス・グループ・部屋・家具）を抽出する
 */
export function extractSymbols(
  code: string,
  excludeLine1Based?: number,
  overrideType?: DiagramKind
): NovelaidrawSymbol[] {
  try {
    const ir = parseNovelaidraw(code, undefined, overrideType);
    return irToSymbols(ir);
  } catch {
    // 入力途中エラー時のフォールバック解析へ進む
  }

  const maskedSet = new Set<number>();
  if (excludeLine1Based && excludeLine1Based >= 1) {
    maskedSet.add(excludeLine1Based);
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    const candidate = maskLinesBlank(code, Array.from(maskedSet));
    try {
      const ir = parseNovelaidraw(candidate, undefined, overrideType);
      return irToSymbols(ir);
    } catch {
      const diags = validateNovelaidraw(candidate, overrideType);
      let added = false;
      for (const d of diags) {
        if (!maskedSet.has(d.line)) {
          maskedSet.add(d.line);
          added = true;
        }
      }
      if (!added) break;
    }
  }

  return fallbackExtractSymbols(code, excludeLine1Based);
}

interface ValueSpec {
  value: string;
  detail: string;
  keywords?: string;
}

const COMPASS_9_SPECS: ValueSpec[] = [
  { value: 'T', detail: '上（画面基準）', keywords: '上 top 北' },
  { value: 'TR', detail: '右上（画面基準）', keywords: '右上 top-right 北東' },
  { value: 'R', detail: '右（画面基準）', keywords: '右 right 東' },
  { value: 'BR', detail: '右下（画面基準）', keywords: '右下 bottom-right 南東' },
  { value: 'B', detail: '下（画面基準）', keywords: '下 bottom 南' },
  { value: 'BL', detail: '左下（画面基準）', keywords: '左下 bottom-left 南西' },
  { value: 'L', detail: '左（画面基準）', keywords: '左 left 西' },
  { value: 'TL', detail: '左上（画面基準）', keywords: '左上 top-left 北西' },
  { value: 'C', detail: '中央', keywords: '中央 真ん中 center' },
  { value: 'N', detail: '北（上）', keywords: '北 上' },
  { value: 'NE', detail: '北東（右上）', keywords: '北東 右上' },
  { value: 'E', detail: '東（右）', keywords: '東 右' },
  { value: 'SE', detail: '南東（右下）', keywords: '南東 右下' },
  { value: 'S', detail: '南（下）', keywords: '南 下' },
  { value: 'SW', detail: '南西（左下）', keywords: '南西 左下' },
  { value: 'W', detail: '西（左）', keywords: '西 左' },
  { value: 'NW', detail: '北西（左上）', keywords: '北西 左上' }
];
const COMPASS_4_SPECS: ValueSpec[] = [
  { value: 'T', detail: '上壁（画面基準）', keywords: '上 top 北' },
  { value: 'B', detail: '下壁（画面基準）', keywords: '下 bottom 南' },
  { value: 'R', detail: '右壁（画面基準）', keywords: '右 right 東' },
  { value: 'L', detail: '左壁（画面基準）', keywords: '左 left 西' },
  { value: 'N', detail: '北（上壁）', keywords: '北 上' },
  { value: 'S', detail: '南（下壁）', keywords: '南 下' },
  { value: 'E', detail: '東（右壁）', keywords: '東 右' },
  { value: 'W', detail: '西（左壁）', keywords: '西 左' }
];
const COMPASS_MODE_SPECS: ValueSpec[] = [
  { value: 'auto', detail: '東西南北表記の使用時のみコンパス表示（既定）', keywords: '自動' },
  { value: 'true', detail: '方位コンパスを常に表示', keywords: '表示 on show' },
  { value: 'false', detail: '方位コンパスを非表示', keywords: '非表示 off hide' }
];
const THEME_SPECS: ValueSpec[] = [
  { value: 'dark', detail: 'ダークテーマ', keywords: 'ダーク 黒 暗い' },
  { value: 'light', detail: 'ライトテーマ', keywords: 'ライト 白 明るい' },
  { value: 'sepia', detail: 'セピアテーマ', keywords: 'セピア 古書 紙' }
];
const LAYOUT_SPECS: ValueSpec[] = [
  { value: 'organic', detail: '360°全方位配置（相関図既定 / シーン図全方位）', keywords: '全方位 自動 自由' },
  { value: 'layered', detail: '縦横固定の階層配置（シーン図既定）', keywords: '階層 固定 フロー' }
];
const VIEW_SPECS: ValueSpec[] = [
  { value: 'swimlane', detail: 'スイムレーン表示（プロット図既定）', keywords: 'スイムレーン レーン 時系列' },
  { value: 'scene', detail: 'シーン図表示（並列・依存グラフ）', keywords: 'シーン シーン図' }
];
const GROUP_BY_SPECS: ValueSpec[] = [
  { value: 'who', detail: '人物＋フラグ別レーン（既定）', keywords: '人物 キャラ' },
  { value: 'where', detail: '場所別レーン', keywords: '場所 部屋' },
  { value: 'thread', detail: 'スレッド（話の糸）別レーン', keywords: 'スレッド 筋 分類' },
  { value: 'flag', detail: 'フラグ・アイテム別レーン', keywords: 'フラグ アイテム 伏線' }
];
const ORDER_SPECS: ValueSpec[] = [
  { value: 'time', detail: '時系列順（既定）', keywords: '時系列 時間順' },
  { value: 'appearance', detail: '記述の出現順', keywords: '出現順 記述順' }
];
const PADDING_SPECS: ValueSpec[] = [
  { value: 'compact', detail: 'コンパクト余白 (8px)', keywords: '狭い コンパクト' },
  { value: 'normal', detail: '標準余白 (14px・既定)', keywords: '標準 普通' },
  { value: 'wide', detail: '広め余白 (24px)', keywords: '広い ゆったり' }
];
const DIRECTION_SPECS: ValueSpec[] = [
  { value: 'RIGHT', detail: '左から右へ展開', keywords: '右 横' },
  { value: 'DOWN', detail: '上から下へ展開', keywords: '下 縦' },
  { value: 'LEFT', detail: '右から左へ展開', keywords: '左' },
  { value: 'UP', detail: '下から上へ展開', keywords: '上' }
];
const STATUS_ALL_SPECS: ValueSpec[] = [
  { value: 'deceased', detail: '故人（†表記＋破線枠）', keywords: '故人 死亡' },
  { value: 'locked', detail: '施錠中（鍵アイコン）', keywords: '施錠 鍵 ロック' },
  { value: 'open', detail: '開放状態', keywords: '開放 開く' },
  { value: 'broken', detail: '破損状態', keywords: '破損 壊れ' }
];
const STATUS_WINDOW_SPECS: ValueSpec[] = [
  { value: 'locked', detail: '施錠中（鍵アイコン）', keywords: '施錠 鍵 ロック' },
  { value: 'open', detail: '開放状態', keywords: '開放' },
  { value: 'broken', detail: '破損状態', keywords: '破損' }
];
const STATUS_DOOR_SPECS: ValueSpec[] = [
  { value: 'locked', detail: '施錠中（鍵アイコン）', keywords: '施錠 鍵 ロック' }
];
const STATUS_PERSON_SPECS: ValueSpec[] = [
  { value: 'deceased', detail: '故人（†表記＋破線枠）', keywords: '故人 死亡' }
];
const OPEN_DIR_SPECS: ValueSpec[] = [
  { value: 'in', detail: '内開き', keywords: '内開き' },
  { value: 'out', detail: '外開き', keywords: '外開き' },
  { value: 'in-left', detail: '内左開き', keywords: '内左開き' },
  { value: 'in-right', detail: '内右開き', keywords: '内右開き' },
  { value: 'out-left', detail: '外左開き', keywords: '外左開き' },
  { value: 'out-right', detail: '外右開き', keywords: '外右開き' }
];
const ITEM_SHAPE_SPECS: ValueSpec[] = [
  { value: 'rect', detail: '長方形（机・棚など）', keywords: '長方形 四角 机 棚' },
  { value: 'rounded', detail: '角丸四角形（ソファなど）', keywords: '角丸 ソファ' },
  { value: 'circle', detail: '円形（丸テーブルなど）', keywords: '円 丸 テーブル' },
  { value: 'diamond', detail: 'ひし形', keywords: 'ひし形 菱形' },
  { value: 'mark', detail: '赤いバッテン印（凶器・現場マーカー）', keywords: '印 マーカー 凶器 バツ バッテン' },
  { value: 'stairs', detail: '直階段（flow: up/down対応）', keywords: '階段 直階段 ステップ' },
  { value: 'stairs-u', detail: '折り返し階段（U字・踊り場付き）', keywords: '折り返し階段 U字階段' },
  { value: 'stairs-l', detail: 'L字階段（コーナー踊り場付き）', keywords: 'L字階段 かね折れ階段' },
  { value: 'spiral', detail: '螺旋階段', keywords: '螺旋階段 らせん階段' },
  { value: 'toilet', detail: 'トイレ（便器アイコン）', keywords: 'トイレ 便器 wc' },
  { value: 'bath', detail: '風呂（浴槽・洗い場）', keywords: '風呂 浴室 浴槽 バスタブ' },
  { value: 'sink', detail: '洗面台（ボウル・蛇口）', keywords: '洗面台 洗面 手洗い' },
  { value: 'kitchen', detail: 'キッチン（シンク＋2口コンロ）', keywords: 'キッチン 台所 流し台' },
  { value: 'washer', detail: '洗濯機（洗濯パン）', keywords: '洗濯機 洗濯パン' },
  { value: 'bed', detail: 'ベッド（枕・掛け布団）', keywords: 'ベッド 寝台' },
  { value: 'closet', detail: '収納・クローゼット（折れ戸）', keywords: '収納 クローゼット 押入' },
  { value: 'body', detail: 'チョーク人型（死体発見位置）', keywords: '死体 チョーク 人型 遺体' },
  { value: 'caution', detail: '立入禁止・規制線テープ', keywords: '立入禁止 立ち入り禁止 規制線 封鎖' },
  { value: 'evidence', detail: '鑑識札・証拠品マーカー', keywords: '証拠 証拠品 鑑識札 番号札' },
  { value: 'blood', detail: '血痕・血だまり', keywords: '血痕 血だまり 血' },
  { value: 'camera', detail: '監視カメラ（視野コーン付き）', keywords: '監視カメラ 防犯カメラ カメラ' },
  { value: 'footprint', detail: '足跡・靴跡', keywords: '足跡 靴跡' }
];
const STAIR_FLOW_SPECS: ValueSpec[] = [
  { value: 'up', detail: '上り階段（U ↑）', keywords: '上り 昇り' },
  { value: 'down', detail: '下り階段（D ↓）', keywords: '下り 降り' }
];
const DOOR_KIND_SPECS: ValueSpec[] = [
  { value: 'door', detail: '片開き戸', keywords: '開き戸 ドア 扉' },
  { value: 'sliding', detail: '引き戸', keywords: '引き戸 引戸' },
  { value: 'double', detail: '両開き戸', keywords: '両開き' },
  { value: 'secret', detail: '隠し扉', keywords: '隠し扉 秘密扉' },
  { value: 'opening', detail: '通路・開口（扉なし）', keywords: '通路 開口' },
  { value: 'wall', detail: '壁（接続固定・開口なし）', keywords: '壁' }
];
const EDGE_TYPE_SPECS: ValueSpec[] = [
  { value: 'ally', detail: '味方・協力カラー', keywords: '味方 協力 仲間' },
  { value: 'love', detail: '恋愛・好意カラー', keywords: '恋愛 好意 片想い' },
  { value: 'rival', detail: '敵対・ライバルカラー', keywords: '敵対 宿敵 ライバル' },
  { value: 'family', detail: '血縁・家族カラー', keywords: '家族 血縁' },
  { value: 'trust', detail: '信頼カラー', keywords: '信頼' },
  { value: 'hostile', detail: '敵意カラー', keywords: '敵意 悪意' }
];
const COLOR_EXAMPLES = ['"#38bdf8"', '"#22c55e"', '"#ef4444"', '"#f59e0b"', '"#a855f7"'];

function isInsideFrontmatterAtLine(lines: string[], line1Based: number): boolean {
  let firstNonEmpty = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().length > 0) {
      firstNonEmpty = i;
      break;
    }
  }
  if (firstNonEmpty === -1 || lines[firstNonEmpty].trim() !== '---') return false;
  if (line1Based - 1 <= firstNonEmpty) return false;

  for (let i = firstNonEmpty + 1; i < line1Based - 1 && i < lines.length; i++) {
    if (lines[i].trim() === '---') return false;
  }
  return true;
}

/**
 * 引用符の外側にある最後の '[' と ']' の位置を比較して属性ブロック内部か判定する
 */
function findUnclosedAttrBracket(linePrefix: string): number {
  let inQuote: '"' | '\'' | null = null;
  let escaped = false;
  let lastOpen = -1;
  let lastClose = -1;

  for (let i = 0; i < linePrefix.length; i++) {
    const ch = linePrefix[i];
    if (inQuote) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (ch === '"' || ch === '\'') {
      inQuote = ch;
    } else if (ch === '[') {
      lastOpen = i;
    } else if (ch === ']') {
      lastClose = i;
    }
  }

  return lastOpen > lastClose ? lastOpen : -1;
}

function symbolToCompletionItem(
  sym: NovelaidrawSymbol,
  orderPrefix = '10',
  insertPrefix = ''
): NovelaidrawCompletionItem {
  const preferredRaw = sym.aliases[0] ?? sym.canonicalName;
  const preferredInsert = `${insertPrefix}${/\s/.test(preferredRaw) ? `"${preferredRaw}"` : preferredRaw}`;
  const kindLabelMap: Record<NovelaidrawSymbolKind, string> = {
    person: '人物',
    room: '部屋',
    group: 'グループ',
    item: '家具・要素',
    window: '窓',
    place: '場所',
    flag: 'フラグ・アイテム',
    thread: 'スレッド',
    scene: 'シーン',
    event: 'イベント'
  };
  const kindLabel = kindLabelMap[sym.kind];
  const completionKind: CompletionKind =
    sym.kind === 'person' || sym.kind === 'room' || sym.kind === 'group' || sym.kind === 'item'
      ? sym.kind
      : 'value';

  const aliasInfo = sym.aliases.length > 0 ? ` / 別名: ${sym.aliases.join(', ')}` : '';
  const roleInfo = sym.role ? ` [${sym.role}]` : '';
  const searchTerms = [sym.id, sym.displayName, sym.canonicalName, ...sym.aliases].join(' ');
  const baseLabel = sym.kind === 'event' ? `#${sym.canonicalName}` : sym.canonicalName;

  return {
    label: sym.aliases.length > 0 ? `${baseLabel} (${sym.aliases[0]})` : baseLabel,
    kind: completionKind,
    insertText: preferredInsert,
    detail: `${kindLabel}${roleInfo}${aliasInfo}`,
    documentation: `正式表示: ${sym.displayName}\n識別ID: ${sym.id}${sym.aliases.length > 0 ? `\nエイリアス: ${sym.aliases.join(', ')}` : ''}`,
    filterText: searchTerms,
    sortText: `${orderPrefix}_${sym.canonicalName}`
  };
}

function dedupeCompletions(items: NovelaidrawCompletionItem[]): NovelaidrawCompletionItem[] {
  const seen = new Set<string>();
  const out: NovelaidrawCompletionItem[] = [];
  for (const item of items) {
    const key = `${item.label}::${item.insertText}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function addValueSpecCandidates(
  out: NovelaidrawCompletionItem[],
  specs: ValueSpec[],
  orderPrefix: string,
  kind: CompletionKind = 'value'
): void {
  specs.forEach((spec, idx) => {
    out.push({
      label: spec.value,
      kind,
      insertText: spec.value,
      detail: spec.detail,
      filterText: spec.keywords ? `${spec.value} ${spec.keywords}` : spec.value,
      sortText: `${orderPrefix}_${String(idx).padStart(2, '0')}_${spec.value}`
    });
  });
}

function addValueCandidates(
  out: NovelaidrawCompletionItem[],
  values: string[],
  detail: string,
  orderPrefix: string
): void {
  values.forEach((v, idx) => {
    out.push({
      label: v,
      kind: 'value',
      insertText: v,
      detail,
      sortText: `${orderPrefix}_${String(idx).padStart(2, '0')}_${v}`
    });
  });
}

function addPropertyCandidates(
  out: NovelaidrawCompletionItem[],
  props: Array<{ key: string; detail: string; keywords?: string }>,
  orderPrefix: string
): void {
  props.forEach((p, idx) => {
    out.push({
      label: `${p.key}:`,
      kind: 'property',
      insertText: `${p.key}: `,
      detail: p.detail,
      filterText: p.keywords ? `${p.key} ${p.keywords}` : undefined,
      sortText: `${orderPrefix}_${String(idx).padStart(2, '0')}_${p.key}`
    });
  });
}

/**
 * DSL コード全体と 1始まりのカーソル位置から文脈に応じた補完候補一覧を返す
 */
export function getCompletions(
  code: string,
  line1Based: number,
  column1Based: number,
  overrideType?: DiagramKind
): NovelaidrawCompletionItem[] {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const safeLineIdx = Math.max(0, Math.min(lines.length - 1, line1Based - 1));
  const lineText = lines[safeLineIdx] ?? '';
  const linePrefix = lineText.slice(0, Math.max(0, column1Based - 1));
  const suggestions: NovelaidrawCompletionItem[] = [];

  // 1. YAML フロントマター内の補完
  if (isInsideFrontmatterAtLine(lines, line1Based)) {
    if (/(?:type|kind|図種|タイプ)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(
        suggestions,
        [
          { value: 'relation', detail: '人物相関図', keywords: '相関図 人物相関図' },
          { value: 'family', detail: '家系図', keywords: '家系図 家族' },
          { value: 'floor', detail: '間取り図', keywords: '間取り 間取り図 見取り図' },
          { value: 'plot', detail: 'プロット図', keywords: 'プロット プロット図 時系列' },
          { value: 'map', detail: '簡易地図', keywords: '地図 簡易地図 マップ' },
          { value: 'panel', detail: '均一パネル図', keywords: 'パネル パネル図 スキルパネル' },
          { value: 'radar', detail: 'レーダーチャート', keywords: 'レーダー レーダーチャート ステータス' }
        ],
        '01'
      );
      return dedupeCompletions(suggestions);
    }
    if (/(?:theme|テーマ)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(suggestions, THEME_SPECS, '01');
      return dedupeCompletions(suggestions);
    }
    if (/(?:layout|レイアウト)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(suggestions, LAYOUT_SPECS, '01');
      return dedupeCompletions(suggestions);
    }
    if (/(?:direction|向き)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(suggestions, DIRECTION_SPECS, '01');
      return dedupeCompletions(suggestions);
    }
    if (/(?:view|表示)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(suggestions, VIEW_SPECS, '01');
      return dedupeCompletions(suggestions);
    }
    if (/(?:groupBy|group_by|分類)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(suggestions, GROUP_BY_SPECS, '01');
      return dedupeCompletions(suggestions);
    }
    if (/(?:order|並び順)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(suggestions, ORDER_SPECS, '01');
      return dedupeCompletions(suggestions);
    }
    if (/(?:padding|余白)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(suggestions, PADDING_SPECS, '01');
      return dedupeCompletions(suggestions);
    }
    if (/(?:compass|方位|コンパス)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(suggestions, COMPASS_MODE_SPECS, '01');
      return dedupeCompletions(suggestions);
    }
    if (/(?:align|alignment|placement|配置|揃え)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(
        suggestions,
        [
          { value: 'center', detail: '中央詰め（既定）', keywords: 'packed 中央 詰め' },
          { value: 'start', detail: '始端（左／上）へ詰めて寄せる', keywords: 'left top 左 上 始端' },
          { value: 'end', detail: '終端（右／下）へ詰めて寄せる', keywords: 'right bottom 右 下 終端' },
          { value: 'even', detail: '壁幅・空き弧全体に均等分散', keywords: 'spread 均等 分散' }
        ],
        '01'
      );
      return dedupeCompletions(suggestions);
    }
    if (/(?:route|curve|corridor|廊下|経路)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(
        suggestions,
        [
          { value: 'auto', detail: '自動（一直線なら直線・ずれや回避時は直角折れ）', keywords: '自動' },
          { value: 'straight', detail: '直線廊下（斜め含む）', keywords: 'line 直線' },
          { value: 'ortho', detail: '直角折れ廊下（L字・コの字）', keywords: 'bent elbow L 直角 折れ' },
          { value: 'curved', detail: 'カーブ廊下（洞窟・うねる通路）', keywords: 'curve cave winding 曲線 カーブ 洞窟' }
        ],
        '01'
      );
      return dedupeCompletions(suggestions);
    }
    if (/(?:distance|length|距離|長さ)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueCandidates(suggestions, ['0', '0.5', '1', '2', '"短い"', '"長い"'], '廊下の標準距離（0で密着）', '01');
      return dedupeCompletions(suggestions);
    }
    addPropertyCandidates(
      suggestions,
      [
        { key: 'type', detail: '図種 (relation / family / floor / plot / map / panel / radar)', keywords: 'kind 図種 タイプ' },
        { key: 'title', detail: '図のタイトル（日本語可）', keywords: 'タイトル' },
        { key: 'theme', detail: 'カラーテーマ (dark / light / sepia)', keywords: 'テーマ' },
        { key: 'layout', detail: '配置方式 (organic / layered)', keywords: 'レイアウト 配置' },
        { key: 'direction', detail: '展開方向 (RIGHT / DOWN / LEFT / UP)', keywords: '向き 方向' },
        { key: 'view', detail: 'プロット図表示 (swimlane / scene)', keywords: '表示 ビュー シーン図' },
        { key: 'groupBy', detail: 'プロット図レーン分類 (who / where / thread / flag)', keywords: '分類 レーン' },
        { key: 'order', detail: 'プロット図並び順 (time / appearance)', keywords: '並び順 時系列 出現順' },
        { key: 'padding', detail: '外周余白 (compact / normal / wide / 数値)', keywords: '余白 パディング' },
        { key: 'compass', detail: '間取り図の方位コンパス (auto / true / false)', keywords: '方位 コンパス' },
        { key: 'align', detail: '間取り図の配置揃え (center / start / end / even)', keywords: 'alignment placement 配置 揃え 詰め 均等' },
        { key: 'distance', detail: '間取り図の既定廊下距離 (0: 密着 / 0.5 / 1 / "長い" 等)', keywords: 'length 距離 長さ 廊下 ダンジョン' },
        { key: 'route', detail: '間取り図の既定廊下形状 (auto / straight / ortho / curved)', keywords: 'curve corridor 廊下 経路 カーブ 洞窟 直角' },
        { key: 'name', detail: 'レーダーチャート簡易記法の系列名', keywords: '名前 キャラ名' },
        { key: 'color', detail: 'レーダーチャート簡易記法の系列色', keywords: '色 カラー' },
        { key: 'min', detail: 'レーダーチャートの全体最小値', keywords: '最小' },
        { key: 'max', detail: 'レーダーチャートの全体最大値', keywords: '最大' },
        { key: 'ticks', detail: 'レーダーチャートの目盛り段数 (2〜10)', keywords: '目盛り 段数' }
      ],
      '01'
    );
    return dedupeCompletions(suggestions);
  }

  // 2. 図種未宣言時
  const diagramKind = detectDiagramKind(code, overrideType);
  if (!diagramKind) {
    suggestions.push(
      { label: 'relation', kind: 'keyword', insertText: 'relation\n', detail: '人物相関図を開始', sortText: '01_relation' },
      { label: 'family', kind: 'keyword', insertText: 'family\n', detail: '家系図を開始', sortText: '02_family' },
      { label: 'floor', kind: 'keyword', insertText: 'floor\n', detail: '間取り図を開始', sortText: '03_floor' },
      { label: 'plot', kind: 'keyword', insertText: 'plot\n', detail: 'プロット図を開始', sortText: '04_plot' },
      { label: 'map', kind: 'keyword', insertText: 'map\n', detail: '簡易地図を開始', sortText: '05_map' },
      { label: 'panel', kind: 'keyword', insertText: 'panel\n', detail: '均一パネル図を開始', sortText: '06_panel' },
      { label: 'radar', kind: 'keyword', insertText: 'radar\n', detail: 'レーダーチャートを開始', sortText: '07_radar' }
    );
    return dedupeCompletions(suggestions);
  }

  const symbols = extractSymbols(code, line1Based, overrideType);
  const rooms = symbols.filter((s) => s.kind === 'room');
  const persons = symbols.filter((s) => s.kind === 'person');
  const places = symbols.filter((s) => s.kind === 'place');
  const flags = symbols.filter((s) => s.kind === 'flag');
  const threads = symbols.filter((s) => s.kind === 'thread');
  const events = symbols.filter((s) => s.kind === 'event');

  // 2.5 プロット図専用の文脈補完（@場所 / #イベント / 5W1H フィールド値）
  if (diagramKind === 'plot') {
    if (/(?:^|\s)@[^\s,、[\]{}:;"]*$/.test(linePrefix)) {
      places.forEach((p) => suggestions.push(symbolToCompletionItem(p, '01')));
      return dedupeCompletions(suggestions);
    }
    if (/(?:^|\s)#[^\s,、[\]{}:;"]*$/.test(linePrefix)) {
      events.forEach((e) => suggestions.push(symbolToCompletionItem(e, '01')));
      return dedupeCompletions(suggestions);
    }
    if (/(?:^|\s)(?:who|person|character|char)\s*:\s*[^:\n]*$/i.test(linePrefix)) {
      persons.forEach((p) => suggestions.push(symbolToCompletionItem(p, '01')));
      return dedupeCompletions(suggestions);
    }
    if (/(?:^|\s)(?:where|place|location|loc|room)\s*:\s*[^:\n]*$/i.test(linePrefix)) {
      places.forEach((p) => suggestions.push(symbolToCompletionItem(p, '01', '@')));
      return dedupeCompletions(suggestions);
    }
    if (/(?:^|\s)(?:flag|item|clue|prop)\s*:\s*[^:\n]*$/i.test(linePrefix)) {
      flags.forEach((f) => suggestions.push(symbolToCompletionItem(f, '01')));
      return dedupeCompletions(suggestions);
    }
    if (/(?:^|\s)(?:thread|arc|plotline|tag)\s*:\s*[^:\n]*$/i.test(linePrefix)) {
      threads.forEach((t) => suggestions.push(symbolToCompletionItem(t, '01')));
      return dedupeCompletions(suggestions);
    }
    if (/(?:^|\s)color\s*:\s*[^:\n]*$/i.test(linePrefix)) {
      addValueCandidates(suggestions, COLOR_EXAMPLES, 'アクセントカラー例', '01');
      return dedupeCompletions(suggestions);
    }
  }

  // 3. 属性ブロック '[' の内部補完
  const openBracketIdx = findUnclosedAttrBracket(linePrefix);
  if (openBracketIdx >= 0) {
    const inside = linePrefix.slice(openBracketIdx + 1);
    const currentEntry = inside.slice(inside.lastIndexOf(',') + 1).trimStart();
    const beforeBracket = linePrefix.slice(0, openBracketIdx).trim();

    const kvMatch = currentEntry.match(/^([a-zA-Z_]+)\s*:\s*([^,\]]*)$/);
    if (kvMatch) {
      const key = kvMatch[1].toLowerCase();
      if (key === 'at') {
        const specs = /^\s*(?:window|door)\b/.test(beforeBracket) ? COMPASS_4_SPECS : COMPASS_9_SPECS;
        addValueSpecCandidates(suggestions, specs, '01');
      } else if (key === 'dir' || key === 'wall') {
        addValueSpecCandidates(suggestions, COMPASS_4_SPECS, '01');
        addValueSpecCandidates(
          suggestions,
          [
            { value: 'NE', detail: '北東 (-45°)', keywords: 'TR 右上 北東' },
            { value: 'SE', detail: '南東 (+45°)', keywords: 'BR 右下 南東' },
            { value: 'SW', detail: '南西 (+135°)', keywords: 'BL 左下 南西' },
            { value: 'NW', detail: '北西 (-135°)', keywords: 'TL 左上 北西' },
            { value: 'NNE', detail: '北北東 (-67.5°)', keywords: 'TTR 北北東' },
            { value: 'ENE', detail: '東北東 (-22.5°)', keywords: 'TRR 東北東' },
            { value: 'ESE', detail: '東南東 (+22.5°)', keywords: 'BRR 東南東' },
            { value: 'SSE', detail: '南南東 (+67.5°)', keywords: 'BBR 南南東' },
            { value: 'SSW', detail: '南南西 (+112.5°)', keywords: 'BBL 南南西' },
            { value: 'WSW', detail: '西南西 (+157.5°)', keywords: 'BLL 西南西' },
            { value: 'WNW', detail: '西北西 (-157.5°)', keywords: 'TLL 西北西' },
            { value: 'NNW', detail: '北北西 (-112.5°)', keywords: 'TTL 北北西' }
          ],
          '02'
        );
      } else if (key === 'align' || key === 'alignment' || key === 'placement') {
        addValueSpecCandidates(
          suggestions,
          [
            { value: 'center', detail: '中央詰め（既定）', keywords: 'packed 中央 詰め' },
            { value: 'start', detail: '始端（左／上）詰め', keywords: 'left top 左 上' },
            { value: 'end', detail: '終端（右／下）詰め', keywords: 'right bottom 右 下' },
            { value: 'even', detail: '均等分散', keywords: 'spread 均等 分散' }
          ],
          '01'
        );
      } else if (key === 'status') {
        addValueSpecCandidates(suggestions, STATUS_ALL_SPECS, '01');
      } else if (key === 'open') {
        addValueSpecCandidates(suggestions, OPEN_DIR_SPECS, '01');
      } else if (key === 'shape') {
        if (/^\s*room\b/.test(beforeBracket)) {
          addValueSpecCandidates(
            suggestions,
            [
              { value: 'rect', detail: '長方形の部屋（既定）', keywords: '四角 長方形' },
              { value: 'circle', detail: '円形の部屋（周囲を放射状均等配置）', keywords: '円 円形 丸' },
              { value: 'stairs', detail: '階段室・外階段（直階段）', keywords: '階段 直階段' },
              { value: 'stairs-u', detail: '階段室（折り返しU字階段）', keywords: '折り返し階段 U字階段' },
              { value: 'stairs-l', detail: '階段室（L字階段）', keywords: 'L字階段' },
              { value: 'spiral', detail: '螺旋階段室', keywords: '螺旋階段 らせん階段' }
            ],
            '01'
          );
        } else {
          addValueSpecCandidates(suggestions, ITEM_SHAPE_SPECS, '01');
        }
      } else if (key === 'flow') {
        addValueSpecCandidates(suggestions, STAIR_FLOW_SPECS, '01');
      } else if (key === 'kind') {
        addValueSpecCandidates(suggestions, DOOR_KIND_SPECS, '01');
      } else if (key === 'type') {
        addValueSpecCandidates(suggestions, EDGE_TYPE_SPECS, '01');
      } else if (key === 'in') {
        rooms.forEach((r) => suggestions.push(symbolToCompletionItem(r, '01')));
      } else if (key === 'color') {
        addValueCandidates(suggestions, COLOR_EXAMPLES, 'アクセントカラー例', '01');
      } else if (key === 'overlap') {
        addValueCandidates(suggestions, ['true', 'false'], '他要素との重ね描きを許容', '01');
      } else if (key === 'icon') {
        addValueCandidates(suggestions, [...CURATED_LUCIDE_ICON_NAMES], 'Lucide アイコン名（簡易地図）', '01');
      } else if (key === 'terrain') {
        addValueCandidates(
          suggestions,
          ['forest', 'highland', 'mountain', 'sea', 'lake', 'desert', 'plain', 'island', 'territory'],
          '簡易地図の地形種別',
          '01'
        );
      } else if (key === 'route' || key === 'curve' || key === 'corridor') {
        addValueSpecCandidates(
          suggestions,
          [
            { value: 'auto', detail: '自動（一直線なら直線・ずれや回避時は直角折れ）', keywords: '自動' },
            { value: 'straight', detail: '直線廊下（斜め含む）', keywords: 'line 直線' },
            { value: 'ortho', detail: '直角折れ廊下（L字・コの字）', keywords: 'bent elbow L 直角 折れ' },
            { value: 'curved', detail: 'カーブ廊下（洞窟・うねる通路）', keywords: 'curve cave winding 曲線 カーブ 洞窟' }
          ],
          '01'
        );
      } else if (key === 'distance' || key === 'length') {
        addValueCandidates(suggestions, ['0', '0.5', '1', '2', '"短い"', '"普通"', '"長い"'], '廊下の距離（0で密着）', '01');
      }
      return dedupeCompletions(suggestions);
    }

    // キー省略時（要素種別・コンテキストに応じた英字定数キーワード提案＋主要属性キー）
    if (/^\s*room\b/.test(beforeBracket)) {
      addValueCandidates(suggestions, ['2x2', '3x2', '4x1', '2x1'], '部屋グリッドサイズ', '01');
      addValueSpecCandidates(
        suggestions,
        [{ value: 'circle', detail: '円形の部屋（周囲を放射状均等配置）', keywords: '円 円形 丸' }],
        '01b'
      );
      addPropertyCandidates(
        suggestions,
        [
          { key: 'size', detail: '部屋サイズ (例: 2x2)' },
          { key: 'shape', detail: '部屋形状 (rect / circle)' },
          { key: 'align', detail: '接続部屋の配置揃え (center / start / end / even)' },
          { key: 'color', detail: '枠線カラー' },
          { key: 'label', detail: '部屋表示名' }
        ],
        '02'
      );
    } else if (/^\s*door\b/.test(beforeBracket)) {
      addValueSpecCandidates(suggestions, COMPASS_4_SPECS, '01');
      addValueSpecCandidates(suggestions, OPEN_DIR_SPECS, '02');
      addValueSpecCandidates(suggestions, STATUS_DOOR_SPECS, '03');
      addValueSpecCandidates(suggestions, DOOR_KIND_SPECS, '04');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'at', detail: '壁位置 (T/B/L/R または N/S/E/W)' },
          { key: 'open', detail: '開き方 (in/out/in-left/in-right/out-left/out-right)' },
          { key: 'kind', detail: 'ドア種別 (door/sliding/double/secret/opening)' },
          { key: 'status', detail: '施錠状態 (locked)' },
          { key: 'in', detail: '所属部屋ID' }
        ],
        '05'
      );
    } else if (/^\s*window\b/.test(beforeBracket)) {
      addValueSpecCandidates(suggestions, COMPASS_4_SPECS, '01');
      addValueSpecCandidates(suggestions, STATUS_WINDOW_SPECS, '02');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'at', detail: '壁位置 (N/S/E/W)' },
          { key: 'status', detail: '窓の状態 (locked/open/broken)' },
          { key: 'in', detail: '所属部屋ID' }
        ],
        '03'
      );
    } else if (/^\s*item\b/.test(beforeBracket)) {
      addValueSpecCandidates(suggestions, COMPASS_9_SPECS, '01');
      addValueSpecCandidates(suggestions, ITEM_SHAPE_SPECS, '02');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'at', detail: '室内9方位' },
          { key: 'shape', detail: '図形種別 (rect/bed/body/blood/caution/evidence/stairs 等)' },
          { key: 'dir', detail: 'アイテムの向き (T/B/L/R または N/S/E/W 等)' },
          { key: 'overlap', detail: '重ね描き許容 (true: 衝突回避なし・at省略時は直前要素と同位置)' },
          { key: 'z', detail: '描画前後順 (数値が大きいほど手前、既定 0)' },
          { key: 'color', detail: '図形カラー' },
          { key: 'in', detail: '所属部屋ID' }
        ],
        '03'
      );
    } else if (/--/.test(beforeBracket) && diagramKind === 'map') {
      addValueSpecCandidates(suggestions, COMPASS_9_SPECS, '01');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'dir', detail: 'ゆるい方角 (N/NE/E/SE/S/SW/W/NW)' },
          { key: 'distance', detail: '距離表現 (例: "徒歩3日", "10km")' },
          { key: 'label', detail: '表示ラベル（distance より優先）' },
          { key: 'type', detail: '経路種別 (road/highway/path/river/sea/border/mountain/coast)' },
          { key: 'color', detail: '線カラー' }
        ],
        '02'
      );
    } else if (diagramKind === 'map' && !/(-->|==>|<-->|-\.->|---)/.test(beforeBracket)) {
      addPropertyCandidates(
        suggestions,
        [
          { key: 'icon', detail: 'Lucide アイコン名 (Crown/Castle/House/Anchor 等)' },
          { key: 'lat', detail: '緯度（絶対位置・例: 35.6812）' },
          { key: 'lng', detail: '経度（絶対位置・例: 139.7671 / 別名 long）' },
          { key: 'latlng', detail: '緯度経度ペア文字列 (例: "35.6812, 139.7671")' },
          { key: 'role', detail: 'サブラベル・説明' },
          { key: 'size', detail: 'マーカーサイズ (large / medium / small)' },
          { key: 'type', detail: 'アイコンまたは地形種別' },
          { key: 'color', detail: 'アクセントカラー' }
        ],
        '01'
      );
    } else if (diagramKind === 'panel') {
      addPropertyCandidates(
        suggestions,
        [
          { key: 'at', detail: 'パネル座標（Hex: "ring,slot" / Square: "x,y"）' },
          { key: 'icon', detail: 'Lucide アイコン名 (Sparkles/Swords/Star/Lock 等)' },
          { key: 'status', detail: '状態 (active / locked / deceased)' },
          { key: 'role', detail: 'サブラベル・補足' },
          { key: 'color', detail: 'パネル背景色' }
        ],
        '01'
      );
    } else if (/--/.test(beforeBracket) && diagramKind === 'floor') {
      addValueSpecCandidates(suggestions, COMPASS_4_SPECS, '01');
      addValueSpecCandidates(suggestions, OPEN_DIR_SPECS, '02');
      addValueSpecCandidates(suggestions, STATUS_DOOR_SPECS, '03');
      addValueSpecCandidates(suggestions, DOOR_KIND_SPECS, '04');
      addValueSpecCandidates(
        suggestions,
        [
          { value: 'curved', detail: '洞窟・カーブ廊下', keywords: 'curve cave 曲線 カーブ 洞窟' },
          { value: 'ortho', detail: '直角折れ廊下（L字・コの字）', keywords: 'bent elbow 直角 折れ' },
          { value: 'straight', detail: '直線廊下', keywords: 'line 直線' }
        ],
        '04b'
      );
      addPropertyCandidates(
        suggestions,
        [
          { key: 'dir', detail: '配置方角 (16方位 / T/B/L/R)' },
          { key: 'distance', detail: '廊下の距離 (0: 密着 / 0.5 / 1 / "長い" 等)' },
          { key: 'route', detail: '廊下形状 (auto / straight / ortho / curved)' },
          { key: 'open', detail: '開き方 (in/out/in-left/in-right/out-left/out-right)' },
          { key: 'status', detail: '施錠状態 (locked)' },
          { key: 'kind', detail: 'ドア種別 (door/sliding/double/secret/opening/wall)' },
          { key: 'label', detail: 'ドア・廊下ラベル' }
        ],
        '05'
      );
    } else if (/(-->|==>|<-->|-\.->|---)/.test(beforeBracket)) {
      addValueSpecCandidates(suggestions, EDGE_TYPE_SPECS, '01');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'type', detail: '関係タイプ (ally / love / rival 等)' },
          { key: 'color', detail: '線カラー' },
          { key: 'label', detail: '関係ラベル' }
        ],
        '02'
      );
    } else if (/^\s*person\b/.test(beforeBracket) || diagramKind === 'floor') {
      addValueSpecCandidates(suggestions, COMPASS_9_SPECS, '01');
      addValueSpecCandidates(suggestions, STATUS_PERSON_SPECS, '02');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'at', detail: '室内9方位' },
          { key: 'role', detail: '役割・肩書' },
          { key: 'status', detail: 'ステータス (deceased)' },
          { key: 'in', detail: '所属部屋ID' },
          { key: 'color', detail: 'アクセントカラー' }
        ],
        '03'
      );
    } else {
      addValueSpecCandidates(suggestions, STATUS_PERSON_SPECS, '01');
      addValueCandidates(suggestions, COLOR_EXAMPLES, 'アクセントカラー例', '02');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'role', detail: '役割・肩書' },
          { key: 'status', detail: '状態 (deceased: 故人)' },
          { key: 'color', detail: 'アクセントカラー' },
          { key: 'ruby', detail: 'ふりがな（表示名に直接ルビ記述時は省略可）' }
        ],
        '03'
      );
    }

    return dedupeCompletions(suggestions);
  }

  // 4. 'note for ' の直後
  if (/^\s*note\s+for\s+[^\s:"]*$/.test(linePrefix)) {
    symbols.forEach((sym) => suggestions.push(symbolToCompletionItem(sym, '01')));
    return dedupeCompletions(suggestions);
  }

  // 5. floor の '-- ' 部屋接続
  if (diagramKind === 'floor') {
    if (/--[^:\n]*:\s*[^[\]\n]*$/.test(linePrefix)) {
      addValueSpecCandidates(suggestions, DOOR_KIND_SPECS, '01');
      return dedupeCompletions(suggestions);
    }
    if (/--(?![->])\s*[^:\n[\]]*$/.test(linePrefix)) {
      rooms.forEach((r) => suggestions.push(symbolToCompletionItem(r, '01')));
      return dedupeCompletions(suggestions);
    }
  }

  // 6. 矢印・婚姻・親子演算子の直後
  if (/(-->|==>|<-->|-\.->|---|===|=\.=|->)\s*[^:\n[\]]*$/.test(linePrefix)) {
    const targets = diagramKind === 'floor' ? symbols.filter((s) => s.kind !== 'group' && s.kind !== 'window') : persons;
    targets.forEach((t) => suggestions.push(symbolToCompletionItem(t, '01')));
    return dedupeCompletions(suggestions);
  }

  // 7. 行頭に既にシンボル名があり、その後に演算子・属性を続ける位置
  const trimmedPrefix = linePrefix.trimStart();
  if (trimmedPrefix.length > 0 && /\s$/.test(linePrefix) && !/^(group|room|window|item|person|note)\b/.test(trimmedPrefix)) {
    const opSection = SYNTAX_CHEATSHEET.find((s) => s.kind === diagramKind);
    const arrowKw = opSection?.keywords?.filter((kw) => /矢印|婚姻|親子/.test(kw.title)) ?? [];
    for (const kw of arrowKw) {
      addValueSpecCandidates(
        suggestions,
        kw.entries.map((e) => ({ value: e.value, detail: `${kw.title}: ${e.description}` })),
        '01',
        'operator'
      );
    }
    if (diagramKind === 'floor') {
      addValueCandidates(suggestions, ['--', '-->', '-.->'], '部屋接続 / 人物動線', '01');
    }
    suggestions.push({
      label: '[属性]',
      kind: 'snippet',
      insertText: '[$1]',
      isSnippet: true,
      detail: '属性ブロックを追加',
      sortText: '02_attr'
    });
    return dedupeCompletions(suggestions);
  }

  // 8. 行頭または一般入力位置：構文スニペット＋定義済みシンボル参照
  const targetSections = SYNTAX_CHEATSHEET.filter((s) => s.kind === diagramKind || s.kind === 'common');
  for (const sec of targetSections) {
    const prefix = sec.kind === diagramKind ? '01' : '02';
    sec.items.forEach((it, idx) => {
      suggestions.push({
        label: it.label,
        kind: 'snippet',
        insertText: it.snippet,
        detail: `${sec.title}: ${it.description}`,
        documentation: it.snippet,
        filterText: `${it.label} ${it.snippet}`,
        sortText: `${prefix}_${String(idx).padStart(2, '0')}`
      });
    });
  }

  if (diagramKind === 'plot') {
    ['scene', 'who', 'where', 'flag', 'thread', 'person', 'room', 'item'].forEach((kw, idx) => {
      suggestions.push({
        label: kw,
        kind: 'keyword',
        insertText: `${kw} `,
        detail: 'プロット図宣言キーワード',
        sortText: `00_${idx}_${kw}`
      });
    });
    addPropertyCandidates(
      suggestions,
      [
        { key: 'when', detail: 'いつ（緩い日時・区間・独自暦）', keywords: 'time date day 時間 日時' },
        { key: 'who', detail: '誰が（カンマ区切り、[]不要）', keywords: 'person character 人物' },
        { key: 'where', detail: 'どこで（@場所 省略可）', keywords: 'place location room 場所' },
        { key: 'what', detail: '何をした', keywords: 'event action 出来事' },
        { key: 'why', detail: 'なぜ（動機・原因）', keywords: 'reason motive cause 動機' },
        { key: 'how', detail: 'どうやって（手段）', keywords: 'method means 手段' },
        { key: 'thread', detail: '話の糸（作者側分類）', keywords: 'arc plotline tag スレッド' },
        { key: 'flag', detail: 'フラグ・アイテム等の追跡対象', keywords: 'item clue prop フラグ 伏線' }
      ],
      '01p'
    );
  } else if (diagramKind === 'floor') {
    ['room', 'door', 'window', 'item', 'person', 'who', 'note for'].forEach((kw, idx) => {
      suggestions.push({
        label: kw,
        kind: 'keyword',
        insertText: `${kw} `,
        detail: '間取り図要素キーワード',
        sortText: `00_${idx}_${kw}`
      });
    });
  } else if (diagramKind === 'relation') {
    ['group', 'who', 'person', 'note for'].forEach((kw, idx) => {
      suggestions.push({
        label: kw,
        kind: 'keyword',
        insertText: `${kw} `,
        detail: '構文キーワード',
        sortText: `00_${idx}_${kw}`
      });
    });
  } else {
    ['who', 'person', 'note for'].forEach((kw, idx) => {
      suggestions.push({
        label: kw,
        kind: 'keyword',
        insertText: `${kw} `,
        detail: '家系図キーワード',
        sortText: `00_${idx}_${kw}`
      });
    });
  }

  symbols.forEach((sym) => suggestions.push(symbolToCompletionItem(sym, '03')));
  return dedupeCompletions(suggestions);
}

/**
 * Markdown テキスト内のカーソル位置が `novelaid` / `novel` / `novelaidraw` / `ndraw` ブロック内にある場合のみ補完候補を返す
 */
export function getMarkdownCompletions(
  markdown: string,
  line1Based: number,
  column1Based: number
): NovelaidrawCompletionItem[] {
  const block = findNovelaidrawBlockAtLine(markdown, line1Based);
  if (!block) return [];
  const localLine = line1Based - block.contentStartLine + 1;
  return getCompletions(block.code, localLine, column1Based, inferBlockOverrideType(block.language));
}

const KEYWORD_HOVER_DOCS: Record<string, { title: string; contents: string }> = {
  relation: { title: 'relation (人物相関図)', contents: '登場人物の相関図・所属グループの描画を開始する先頭宣言です。' },
  family: { title: 'family (家系図)', contents: '婚姻・親子関係による世代別家系図の描画を開始する先頭宣言です。' },
  floor: { title: 'floor (間取り図)', contents: '部屋の隣接トポロジー・ドア・9方位室内要素の間取り図を開始する先頭宣言です。' },
  plot: { title: 'plot (プロット図)', contents: '出来事とシーンを時間・場所・人物・フラグ・スレッドの関係で統合可視化するプロット図を開始します。' },
  map: { title: 'map (簡易地図)', contents: '地点・経路・地形エリア・緯度経度から簡易地図を描画します。' },
  panel: { title: 'panel (均一パネル図)', contents: '六角形・四角形グリッド上のスキルパネルやマトリクス図を描画します。' },
  radar: { title: 'radar (レーダーチャート)', contents: 'キャラクター等のステータスを直線多角形グリッドのレーダーチャートとして描画します。' },
  scene: { title: 'scene (シーン)', contents: '共通の時刻・人物・場所・スレッドを継承するシーンのまとまりを定義します。\n例: `scene 書斎の夜 { when: 2026/12/04 21:00-23:00 ... }`' },
  who: { title: 'who (人物)', contents: '登場人物の宣言またはイベントの関与人物を指定します（`person` / `character` 別名対応）。' },
  where: { title: 'where (場所)', contents: '場所の事前定義またはイベント発生場所を指定します（`@場所`、`place` / `location` / `room` 別名対応）。' },
  when: { title: 'when (いつ・時間)', contents: '緩い日時・区間・独自暦を指定します。年月日が揃う実日付には自動で曜日(金)が追記されます（`time` / `date` / `day` 別名対応）。' },
  what: { title: 'what (何をした)', contents: '出来事の内容を指定します（`"..."` で省略記述可、`event` / `action` 別名対応）。' },
  why: { title: 'why (なぜ・動機)', contents: 'キャラクター側の動機・原因を記述します（`reason` / `motive` / `cause` 別名対応）。' },
  how: { title: 'how (どうやって・手段)', contents: '手段・トリックを記述します（`method` / `means` 別名対応）。' },
  flag: { title: 'flag (フラグ・アイテム)', contents: 'アイテムや伏線など人物以外の追跡対象を定義・参照します（`item` / `clue` / `prop` 別名対応）。' },
  thread: { title: 'thread (話の糸・スレッド)', contents: '作者側の視点による話の筋・分類を定義・付与します（`arc` / `plotline` / `tag` 別名対応）。' },
  group: { title: 'group (グループ枠)', contents: '複数の人物を破線枠で囲んで勢力・組織を表現します。\n例: `group 勇者一行 { ... }`' },
  room: { title: 'room (部屋)', contents: '間取り図の部屋を宣言します。サイズは `[2x2]` のように幅×高さで指定します。' },
  door: { title: 'door (外部ドア)', contents: '部屋の外壁に玄関・勝手口などの出入口を配置します。例: `door "玄関" [at: B, open: in, locked]`' },
  window: { title: 'window (窓)', contents: '部屋の壁（T/B/L/R または N/S/E/W）に窓を配置します。例: `window 北窓 [N, locked]`' },
  item: { title: 'item (家具・マーカー)', contents: '室内の9方位ゾーンに家具や現場マーカーを配置します。\n図形: `rect`, `rounded`, `circle`, `diamond`, `mark`, `stairs`' },
  person: { title: 'person (人物配置)', contents: '部屋内の9方位ゾーンへ人物ピンを配置します。例: `person アリス [W, 探偵]`' },
  note: { title: 'note (吹き出し注釈)', contents: '`note for 対象 : メモ` で指定した人物・要素へ引き出し線付き吹き出しを表示します。`/n` で改行できます。' },
  '-->': { title: '--> (実線矢印)', contents: '通常の片方向関係・動線を描画します。`A --> B : ラベル [ally]`' },
  '==>': { title: '==> (太線強調矢印)', contents: '強い感情・重要な関係を表す太線矢印を描画します。' },
  '<-->': { title: '<--> (双方向矢印)', contents: '対等・相互関係を表す双方向矢印を描画します。' },
  '-.->': { title: '-.-> (破線矢印)', contents: '曖昧・秘密の関係、過去の関係、養子縁組、視線・潜入動線等を描画します。' },
  '---': { title: '--- (無向実線)', contents: '矢印なしの単純な結びつきを描画します。' },
  '===': { title: '=== (正式婚姻)', contents: '家系図で夫婦を二重線で結び、同世代横並びに固定します。' },
  '=.=': { title: '=.= (側室・事実婚・離婚)', contents: '家系図で破線のパートナー関係を描画します。' },
  '->': { title: '-> (実子ライン)', contents: '家系図で婚姻ユニットまたは親から子世代へ T 字型の実子線を描画します。' },
  '--': { title: '-- (部屋間接続・ドア)', contents: '間取り図で 2 つの部屋を壁接しにしてドア・通路を開きます。例: `廊下 -- 書斎 : door [N, locked]`' },
  故人: { title: 'status: deceased (故人表現)', contents: 'カードを破線枠にし、名前の先頭に `†` マークを付与します。' },
  deceased: { title: 'status: deceased (故人表現)', contents: 'カードを破線枠にし、名前の先頭に `†` マークを付与します。' },
  施錠: { title: 'status: locked (施錠マーク)', contents: 'ドアや窓に鍵（🔒）インジケータを表示します。' },
  locked: { title: 'status: locked (施錠マーク)', contents: 'ドアや窓に鍵（🔒）インジケータを表示します。' }
};

function extractTokenAtColumn(lineText: string, column1Based: number): string | undefined {
  const idx = Math.max(0, Math.min(lineText.length - 1, column1Based - 1));
  if (!lineText) return undefined;

  // 引用符内にカーソルがある場合は引用符中身全体を取り出す
  const quoteRe = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'/g;
  let qMatch: RegExpExecArray | null;
  while ((qMatch = quoteRe.exec(lineText)) !== null) {
    const start = qMatch.index;
    const end = start + qMatch[0].length;
    if (idx >= start && idx < end) {
      return qMatch[1] ?? qMatch[2] ?? '';
    }
  }

  // 演算子・通常トークン（空白・記号区切り）を検索
  const tokenRe = /<-->|-\.->|-->|==>|---|===|=\.=|->|--|[^\s[\]{}:;,"']+/g;
  let tMatch: RegExpExecArray | null;
  while ((tMatch = tokenRe.exec(lineText)) !== null) {
    const start = tMatch.index;
    const end = start + tMatch[0].length;
    if (idx >= start && idx <= end) {
      return tMatch[0];
    }
  }
  return undefined;
}

/**
 * DSL コード上の指定位置（1始まり行・列）に対するホバー解説情報を返す
 */
export function getHoverInfo(
  code: string,
  line1Based: number,
  column1Based: number,
  overrideType?: DiagramKind
): NovelaidrawHoverInfo | undefined {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const lineText = lines[line1Based - 1];
  if (!lineText) return undefined;

  const token = extractTokenAtColumn(lineText, column1Based);
  if (!token) return undefined;

  // 1. 定義済みシンボル（@付きは place、#付きは event を優先照合）
  const symbols = extractSymbols(code, undefined, overrideType);
  const preferredKind: NovelaidrawSymbolKind | undefined = token.startsWith('@')
    ? 'place'
    : token.startsWith('#')
      ? 'event'
      : undefined;
  const unprefixed = preferredKind ? token.slice(1) : token;
  const strippedToken = stripNovelSyntax(unprefixed);
  const matchesSym = (sym: NovelaidrawSymbol) => {
    if (
      sym.id === token ||
      sym.id === unprefixed ||
      sym.displayName === token ||
      sym.canonicalName === strippedToken
    ) {
      return true;
    }
    return sym.aliases.some((a) => a === token || a === unprefixed || stripNovelSyntax(a) === strippedToken);
  };
  const matchedSymbol =
    (preferredKind ? symbols.find((sym) => sym.kind === preferredKind && matchesSym(sym)) : undefined) ??
    symbols.find(matchesSym);

  if (matchedSymbol) {
    const kindLabelMap: Record<NovelaidrawSymbolKind, string> = {
      person: '登場人物',
      room: '部屋',
      group: 'グループ',
      item: '家具・要素',
      window: '窓',
      place: '場所',
      flag: 'フラグ・アイテム',
      thread: 'スレッド',
      scene: 'シーン',
      event: 'イベント'
    };
    const kindLabel = kindLabelMap[matchedSymbol.kind];
    const details = [
      `- 種別: ${kindLabel}`,
      `- 内部ID: \`${matchedSymbol.id}\``
    ];
    if (matchedSymbol.aliases.length > 0) {
      details.push(`- エイリアス: ${matchedSymbol.aliases.map((a) => `\`${a}\``).join(', ')}`);
    }
    if (matchedSymbol.role) details.push(`- 肩書・役割: ${matchedSymbol.role}`);
    if (matchedSymbol.status) details.push(`- 状態: ${matchedSymbol.status}`);
    if (matchedSymbol.roomId) details.push(`- 所属部屋: \`${matchedSymbol.roomId}\``);

    return {
      title: `${matchedSymbol.displayName} (${kindLabel})`,
      contents: details.join('\n')
    };
  }

  // 2. キーワード・演算子辞書と照合
  return KEYWORD_HOVER_DOCS[token];
}

/**
 * Markdown テキスト上の指定位置に対するホバー解説情報を返す
 */
export function getMarkdownHoverInfo(
  markdown: string,
  line1Based: number,
  column1Based: number
): NovelaidrawHoverInfo | undefined {
  const block = findNovelaidrawBlockAtLine(markdown, line1Based);
  if (!block) return undefined;
  const localLine = line1Based - block.contentStartLine + 1;
  return getHoverInfo(block.code, localLine, column1Based, inferBlockOverrideType(block.language));
}

/**
 * Markdown ファイル全体に含まれるすべての `novelaidraw` / `ndraw` ブロックを構文検証し、
 * Markdown ファイル全体の絶対行番号（1始まり）に補正した診断配列を返す
 */
export function validateMarkdown(markdown: string): MarkdownNovelaidrawDiagnostic[] {
  const blocks = findNovelaidrawBlocksInMarkdown(markdown);
  const allDiagnostics: MarkdownNovelaidrawDiagnostic[] = [];

  for (const block of blocks) {
    const localDiagnostics = validateNovelaidraw(block.code, inferBlockOverrideType(block.language));
    for (const diag of localDiagnostics) {
      allDiagnostics.push({
        ...diag,
        line: diag.line + block.contentStartLine - 1,
        blockStartLine: block.contentStartLine
      });
    }
  }

  return allDiagnostics;
}

/**
 * novelaidraw の診断配列を Monaco Editor の setModelMarkers() 用マーカー形式へ変換する
 */
export function diagnosticsToMonacoMarkers(diagnostics: NovelaidrawDiagnostic[]): MonacoMarkerData[] {
  return diagnostics.map((diag) => ({
    severity: 8,
    startLineNumber: diag.line,
    startColumn: diag.column,
    endLineNumber: diag.line,
    endColumn: diag.endColumn ?? Math.max(diag.column + 1, diag.lineText.length + 1),
    message: diag.hint ? `${diag.message}\n💡 ${diag.hint}` : diag.message,
    source: 'novelaidraw'
  }));
}
