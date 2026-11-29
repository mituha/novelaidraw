import { SYNTAX_CHEATSHEET, detectDiagramKind } from './cheatsheet';
import { parseNovelaidraw, validateNovelaidraw } from './parser/ast-to-ir';
import type { GraphIR, NovelaidrawDiagnostic } from './types';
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

export type NovelaidrawSymbolKind = 'person' | 'group' | 'room' | 'item' | 'window';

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

const TARGET_BLOCK_LANGUAGES = new Set(['novelaidraw', 'ndraw']);

/**
 * Markdown テキストから `novelaidraw` / `ndraw` フェンスコードブロックを抽出する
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
 * 指定された 1始まり行番号を含む `novelaidraw` / `ndraw` コードブロックを返す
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
    const line = lines[i].replace(/#[^\n]*/g, '').replace(/\/\/[^\n]*/g, '').trim();
    if (!line) continue;
    if (i === 0 && line === '---') {
      inFm = true;
      continue;
    }
    if (inFm) {
      if (line === '---') inFm = false;
      continue;
    }
    if (/^(relation|family|floor);?$/.test(line) || line === '}' || line === '{') continue;

    const cleanHead = line.replace(/\[[^\]]*\]/g, '').replace(/[{}]/g, '').trim();
    if (!cleanHead) continue;

    const kwMatch = cleanHead.match(/^(group|room|item|person|window)\s+(.+)$/);
    if (kwMatch) {
      const kind = kwMatch[1] as NovelaidrawSymbolKind;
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
export function extractSymbols(code: string, excludeLine1Based?: number): NovelaidrawSymbol[] {
  try {
    const ir = parseNovelaidraw(code);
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
      const ir = parseNovelaidraw(candidate);
      return irToSymbols(ir);
    } catch {
      const diags = validateNovelaidraw(candidate);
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

const COMPASS_9_VALUES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'C', '北', '北東', '東', '南東', '南', '南西', '西', '北西', '中央'];
const COMPASS_4_VALUES = ['N', 'S', 'E', 'W', '北', '南', '東', '西'];
const STATUS_VALUES = ['故人', 'deceased', '施錠', 'locked', '開放', 'open', '破損', 'broken'];
const OPEN_DIR_VALUES = ['in', 'out', 'in-left', 'in-right', 'out-left', 'out-right', '内開き', '外開き', '内左開き', '内右開き', '外左開き', '外右開き'];
const ITEM_SHAPE_VALUES = ['rect', 'rounded', 'circle', 'diamond', 'mark', 'stairs', '長方形', '角丸', '円', 'ひし形', '印', '階段'];
const DOOR_KIND_VALUES = ['開き戸', '引き戸', '両開き', '隠し扉', '通路', '壁', 'door', 'sliding', 'double', 'secret', 'opening', 'wall'];
const EDGE_TYPE_VALUES = ['ally', 'love', 'rival', 'family', 'trust', 'hostile'];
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

function symbolToCompletionItem(sym: NovelaidrawSymbol, orderPrefix = '10'): NovelaidrawCompletionItem {
  const preferredRaw = sym.aliases[0] ?? sym.canonicalName;
  const preferredInsert = /\s/.test(preferredRaw) ? `"${preferredRaw}"` : preferredRaw;
  const kindLabel =
    sym.kind === 'person'
      ? '人物'
      : sym.kind === 'room'
        ? '部屋'
        : sym.kind === 'group'
          ? 'グループ'
          : sym.kind === 'item'
            ? '家具・要素'
            : '窓';

  const aliasInfo = sym.aliases.length > 0 ? ` / 別名: ${sym.aliases.join(', ')}` : '';
  const roleInfo = sym.role ? ` [${sym.role}]` : '';
  const searchTerms = [sym.id, sym.displayName, sym.canonicalName, ...sym.aliases].join(' ');

  return {
    label: sym.aliases.length > 0 ? `${sym.canonicalName} (${sym.aliases[0]})` : sym.canonicalName,
    kind: sym.kind === 'window' ? 'value' : sym.kind,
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
  props: Array<{ key: string; detail: string }>,
  orderPrefix: string
): void {
  props.forEach((p, idx) => {
    out.push({
      label: `${p.key}:`,
      kind: 'property',
      insertText: `${p.key}: `,
      detail: p.detail,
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
  column1Based: number
): NovelaidrawCompletionItem[] {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const safeLineIdx = Math.max(0, Math.min(lines.length - 1, line1Based - 1));
  const lineText = lines[safeLineIdx] ?? '';
  const linePrefix = lineText.slice(0, Math.max(0, column1Based - 1));
  const suggestions: NovelaidrawCompletionItem[] = [];

  // 1. YAML フロントマター内の補完
  if (isInsideFrontmatterAtLine(lines, line1Based)) {
    if (/(?:theme|テーマ)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueCandidates(suggestions, ['dark', 'light', 'sepia'], 'カラーテーマ', '01');
      return dedupeCompletions(suggestions);
    }
    if (/(?:layout|レイアウト)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueCandidates(suggestions, ['organic', 'layered'], '人物相関図の配置方式 (organic: 全方位 / layered: 階層)', '01');
      return dedupeCompletions(suggestions);
    }
    if (/(?:direction|向き)\s*:\s*[^:\n]*$/.test(linePrefix)) {
      addValueCandidates(suggestions, ['RIGHT', 'DOWN', 'LEFT', 'UP'], 'グラフ展開方向', '01');
      return dedupeCompletions(suggestions);
    }
    addPropertyCandidates(
      suggestions,
      [
        { key: 'title', detail: '図のタイトル（日本語可）' },
        { key: 'theme', detail: 'カラーテーマ (dark / light / sepia)' },
        { key: 'layout', detail: '相関図配置方式 (organic / layered)' },
        { key: 'direction', detail: '展開方向 (RIGHT / DOWN / LEFT / UP)' },
        { key: 'タイトル', detail: '図のタイトル（日本語キー）' },
        { key: 'テーマ', detail: 'カラーテーマ（日本語キー）' },
        { key: 'レイアウト', detail: '相関図配置方式（日本語キー）' },
        { key: '向き', detail: '展開方向（日本語キー）' }
      ],
      '01'
    );
    return dedupeCompletions(suggestions);
  }

  // 2. 図種未宣言時
  const diagramKind = detectDiagramKind(code);
  if (!diagramKind) {
    suggestions.push(
      { label: 'relation', kind: 'keyword', insertText: 'relation\n', detail: '人物相関図を開始', sortText: '01_relation' },
      { label: 'family', kind: 'keyword', insertText: 'family\n', detail: '家系図を開始', sortText: '02_family' },
      { label: 'floor', kind: 'keyword', insertText: 'floor\n', detail: '間取り図を開始', sortText: '03_floor' }
    );
    return dedupeCompletions(suggestions);
  }

  const symbols = extractSymbols(code, line1Based);
  const rooms = symbols.filter((s) => s.kind === 'room');
  const persons = symbols.filter((s) => s.kind === 'person');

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
        const vals = /^\s*window\b/.test(beforeBracket) ? COMPASS_4_VALUES : COMPASS_9_VALUES;
        addValueCandidates(suggestions, vals, '配置方位', '01');
      } else if (key === 'dir' || key === 'wall') {
        addValueCandidates(suggestions, COMPASS_4_VALUES, '壁・接続方角', '01');
      } else if (key === 'status') {
        addValueCandidates(suggestions, STATUS_VALUES, '状態キーワード', '01');
      } else if (key === 'open') {
        addValueCandidates(suggestions, OPEN_DIR_VALUES, 'ドア開閉方向', '01');
      } else if (key === 'shape') {
        addValueCandidates(suggestions, ITEM_SHAPE_VALUES, '家具・図形種別', '01');
      } else if (key === 'kind') {
        addValueCandidates(suggestions, DOOR_KIND_VALUES, 'ドア・通路種別', '01');
      } else if (key === 'type') {
        addValueCandidates(suggestions, EDGE_TYPE_VALUES, '関係カラー種別', '01');
      } else if (key === 'in') {
        rooms.forEach((r) => suggestions.push(symbolToCompletionItem(r, '01')));
      } else if (key === 'color') {
        addValueCandidates(suggestions, COLOR_EXAMPLES, 'アクセントカラー例', '01');
      }
      return dedupeCompletions(suggestions);
    }

    // キー省略時（要素種別・コンテキストに応じたキーワード提案＋主要属性キー）
    if (/^\s*room\b/.test(beforeBracket)) {
      addValueCandidates(suggestions, ['2x2', '3x2', '4x1', '2x1'], '部屋グリッドサイズ', '01');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'size', detail: '部屋サイズ (例: 2x2)' },
          { key: 'color', detail: '枠線カラー' },
          { key: 'label', detail: '部屋表示名' }
        ],
        '02'
      );
    } else if (/^\s*window\b/.test(beforeBracket)) {
      addValueCandidates(suggestions, COMPASS_4_VALUES, '窓の設置壁 (4方位)', '01');
      addValueCandidates(suggestions, ['施錠', 'locked', '開放', 'open', '破損', 'broken'], '窓の状態', '02');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'at', detail: '壁位置 (N/S/E/W)' },
          { key: 'status', detail: '窓の状態' },
          { key: 'in', detail: '所属部屋ID' }
        ],
        '03'
      );
    } else if (/^\s*item\b/.test(beforeBracket)) {
      addValueCandidates(suggestions, COMPASS_9_VALUES, '室内9方位', '01');
      addValueCandidates(suggestions, ITEM_SHAPE_VALUES, '家具図形', '02');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'at', detail: '室内9方位' },
          { key: 'shape', detail: '図形種別' },
          { key: 'color', detail: '図形カラー' },
          { key: 'in', detail: '所属部屋ID' }
        ],
        '03'
      );
    } else if (/--/.test(beforeBracket) && diagramKind === 'floor') {
      addValueCandidates(suggestions, COMPASS_4_VALUES, '接続先方向 (4方位)', '01');
      addValueCandidates(suggestions, OPEN_DIR_VALUES, 'ドア開き方', '02');
      addValueCandidates(suggestions, ['施錠', 'locked'], '鍵状態', '03');
      addValueCandidates(suggestions, DOOR_KIND_VALUES, 'ドア種別', '04');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'dir', detail: '配置方角 (N/S/E/W)' },
          { key: 'open', detail: '開き方' },
          { key: 'status', detail: '施錠状態' },
          { key: 'kind', detail: 'ドア種別' },
          { key: 'label', detail: 'ドア注記ラベル' }
        ],
        '05'
      );
    } else if (/(-->|==>|<-->|-\.->|---)/.test(beforeBracket)) {
      addValueCandidates(suggestions, EDGE_TYPE_VALUES, '関係エッジカラータイプ', '01');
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
      addValueCandidates(suggestions, COMPASS_9_VALUES, '室内9方位', '01');
      addValueCandidates(suggestions, ['故人', 'deceased'], '人物ステータス', '02');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'at', detail: '室内9方位' },
          { key: 'role', detail: '役割・肩書' },
          { key: 'status', detail: 'ステータス' },
          { key: 'in', detail: '所属部屋ID' },
          { key: 'color', detail: 'アクセントカラー' }
        ],
        '03'
      );
    } else {
      addValueCandidates(suggestions, ['故人', 'deceased'], '人物ステータス', '01');
      addValueCandidates(suggestions, COLOR_EXAMPLES, 'アクセントカラー例', '02');
      addPropertyCandidates(
        suggestions,
        [
          { key: 'role', detail: '役割・肩書' },
          { key: 'status', detail: '状態 (故人 / deceased)' },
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
      addValueCandidates(suggestions, DOOR_KIND_VALUES, 'ドア・通路種別', '01');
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
      addValueCandidates(suggestions, kw.values, kw.title, '01');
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

  if (diagramKind === 'floor') {
    ['room', 'window', 'item', 'person', 'note for'].forEach((kw, idx) => {
      suggestions.push({
        label: kw,
        kind: 'keyword',
        insertText: `${kw} `,
        detail: '間取り図要素キーワード',
        sortText: `00_${idx}_${kw}`
      });
    });
  } else if (diagramKind === 'relation') {
    ['group', 'note for'].forEach((kw, idx) => {
      suggestions.push({
        label: kw,
        kind: 'keyword',
        insertText: `${kw} `,
        detail: '構文キーワード',
        sortText: `00_${idx}_${kw}`
      });
    });
  } else {
    suggestions.push({
      label: 'note for',
      kind: 'keyword',
      insertText: 'note for ',
      detail: '注釈吹き出しキーワード',
      sortText: '00_note_for'
    });
  }

  symbols.forEach((sym) => suggestions.push(symbolToCompletionItem(sym, '03')));
  return dedupeCompletions(suggestions);
}

/**
 * Markdown テキスト内のカーソル位置が `novelaidraw` ブロック内にある場合のみ補完候補を返す
 */
export function getMarkdownCompletions(
  markdown: string,
  line1Based: number,
  column1Based: number
): NovelaidrawCompletionItem[] {
  const block = findNovelaidrawBlockAtLine(markdown, line1Based);
  if (!block) return [];
  const localLine = line1Based - block.contentStartLine + 1;
  return getCompletions(block.code, localLine, column1Based);
}

const KEYWORD_HOVER_DOCS: Record<string, { title: string; contents: string }> = {
  relation: { title: 'relation (人物相関図)', contents: '登場人物の相関図・所属グループの描画を開始する先頭宣言です。' },
  family: { title: 'family (家系図)', contents: '婚姻・親子関係による世代別家系図の描画を開始する先頭宣言です。' },
  floor: { title: 'floor (間取り図)', contents: '部屋の隣接トポロジー・ドア・9方位室内要素の間取り図を開始する先頭宣言です。' },
  group: { title: 'group (グループ枠)', contents: '複数の人物を破線枠で囲んで勢力・組織を表現します。\n例: `group 勇者一行 { ... }`' },
  room: { title: 'room (部屋)', contents: '間取り図の部屋を宣言します。サイズは `[2x2]` のように幅×高さで指定します。' },
  window: { title: 'window (窓)', contents: '部屋の壁（N/S/E/W）に窓を配置します。例: `window 北窓 [N, 施錠]`' },
  item: { title: 'item (家具・マーカー)', contents: '室内の9方位ゾーンに家具や現場マーカーを配置します。\n図形: `長方形`, `角丸`, `円`, `ひし形`, `印`, `階段`' },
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
  '--': { title: '-- (部屋間接続・ドア)', contents: '間取り図で 2 つの部屋を壁接しにしてドア・通路を開きます。例: `廊下 -- 書斎 : 開き戸 [N, 施錠]`' },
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
  column1Based: number
): NovelaidrawHoverInfo | undefined {
  const lines = code.replace(/\r\n/g, '\n').split('\n');
  const lineText = lines[line1Based - 1];
  if (!lineText) return undefined;

  const token = extractTokenAtColumn(lineText, column1Based);
  if (!token) return undefined;

  // 1. 定義済みシンボル（ID / 表示名 / ルビ除去名 / エイリアス）と照合
  const symbols = extractSymbols(code);
  const strippedToken = stripNovelSyntax(token);
  const matchedSymbol = symbols.find((sym) => {
    if (sym.id === token || sym.displayName === token || sym.canonicalName === strippedToken) {
      return true;
    }
    return sym.aliases.some((a) => a === token || stripNovelSyntax(a) === strippedToken);
  });

  if (matchedSymbol) {
    const kindLabel =
      matchedSymbol.kind === 'person'
        ? '登場人物'
        : matchedSymbol.kind === 'room'
          ? '部屋'
          : matchedSymbol.kind === 'group'
            ? 'グループ'
            : matchedSymbol.kind === 'item'
              ? '家具・要素'
              : '窓';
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
  return getHoverInfo(block.code, localLine, column1Based);
}

/**
 * Markdown ファイル全体に含まれるすべての `novelaidraw` / `ndraw` ブロックを構文検証し、
 * Markdown ファイル全体の絶対行番号（1始まり）に補正した診断配列を返す
 */
export function validateMarkdown(markdown: string): MarkdownNovelaidrawDiagnostic[] {
  const blocks = findNovelaidrawBlocksInMarkdown(markdown);
  const allDiagnostics: MarkdownNovelaidrawDiagnostic[] = [];

  for (const block of blocks) {
    const localDiagnostics = validateNovelaidraw(block.code);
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
