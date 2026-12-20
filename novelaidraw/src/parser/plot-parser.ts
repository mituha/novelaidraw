import type {
  DiagramMetadata,
  GraphIR,
  NovelaidrawDiagnostic,
  PersonNodeIR,
  PlotEntityIR,
  PlotFragmentIR,
  PlotIR,
  PlotSceneIR,
  PlotTimeRange
} from '../types';
import { stripNovelSyntax } from '../utils/novel-text';
import { createDiagnostic, NovelaidrawError } from './error-formatter';
import { mergePlotIR } from './plot-merger';
import { parsePlotTimeRange } from './plot-time';

const PLOT_FIELD_ALIAS_MAP: Record<string, string> = {
  when: 'when',
  time: 'when',
  date: 'when',
  day: 'when',
  who: 'who',
  person: 'who',
  character: 'who',
  char: 'who',
  where: 'where',
  place: 'where',
  location: 'where',
  loc: 'where',
  room: 'where',
  what: 'what',
  event: 'what',
  action: 'what',
  summary: 'what',
  why: 'why',
  reason: 'why',
  motive: 'why',
  cause: 'why',
  how: 'how',
  method: 'how',
  means: 'how',
  thread: 'thread',
  arc: 'thread',
  plotline: 'thread',
  tag: 'thread',
  flag: 'flag',
  item: 'flag',
  clue: 'flag',
  prop: 'flag'
};

const ENTITY_DECL_ALIAS_MAP: Record<string, PlotEntityIR['kind']> = {
  who: 'who',
  person: 'who',
  character: 'who',
  char: 'who',
  where: 'where',
  place: 'where',
  location: 'where',
  loc: 'where',
  room: 'where',
  flag: 'flag',
  item: 'flag',
  clue: 'flag',
  prop: 'flag',
  thread: 'thread',
  arc: 'thread',
  plotline: 'thread',
  tag: 'thread'
};

const PLOT_FIELD_KEYS = new Set([
  'when',
  'who',
  'where',
  'what',
  'why',
  'how',
  'thread',
  'flag',
  'color'
]);

const ALL_FIELD_KEY_PATTERN = Object.keys(PLOT_FIELD_ALIAS_MAP).join('|');
const PURE_PROP_LINE_RE = new RegExp(`^(${ALL_FIELD_KEY_PATTERN})\\s*:\\s*(.*)$`, 'i');
const INLINE_KEY_RE = new RegExp(`^(${ALL_FIELD_KEY_PATTERN})\\s*:`, 'i');
const ENTITY_PROP_LINE_RE = /^(color|ruby|role|status)\s*:\s*(.+)$/i;

interface BlockFrame {
  kind: 'scene' | 'who' | 'where' | 'flag' | 'thread' | 'pending';
  id: string;
  openLine: number;
  scene?: PlotSceneIR;
  entity?: PlotEntityIR;
  pendingEntity?: Omit<PlotEntityIR, 'kind'>;
  hasEvents?: boolean;
}

/**
 * 引用符外の `//` 以降をコメントとして除去する。引用符が閉じていなければ unclosedCol (1始まり) を返す
 */
function stripPlotLineComment(line: string): { code: string; unclosedQuoteCol?: number } {
  let inQuote: '"' | '\'' | null = null;
  let quoteStart = -1;
  let escaped = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote !== null) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === inQuote) {
        inQuote = null;
        quoteStart = -1;
      }
      continue;
    }

    if (ch === '"' || ch === '\'') {
      inQuote = ch;
      quoteStart = i;
      continue;
    }

    if (ch === '/' && i + 1 < line.length && line[i + 1] === '/') {
      return { code: line.slice(0, i) };
    }
  }

  if (inQuote !== null) {
    return { code: line, unclosedQuoteCol: quoteStart + 1 };
  }
  return { code: line };
}

/**
 * 外側の引用符とエスケープを解除する
 */
function unquote(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length >= 2) {
    const first = trimmed[0];
    const last = trimmed[trimmed.length - 1];
    if ((first === '"' && last === '"') || (first === '\'' && last === '\'')) {
      return trimmed.slice(1, -1).replace(/\\(.)/g, (_, ch: string) => {
        if (ch === 'n') return '\n';
        if (ch === 'r') return '\r';
        if (ch === 't') return '\t';
        return ch;
      });
    }
  }
  return trimmed;
}

/**
 * 引用符を考慮しつつカンマ（, / 、）で複数値を分割する（[] は使わない仕様）
 */
function splitCommaValues(raw: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuote: '"' | '\'' | null = null;
  let escaped = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inQuote !== null) {
      current += ch;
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
      current += ch;
      continue;
    }

    if (ch === ',' || ch === '、') {
      const cleaned = unquote(current);
      if (cleaned) result.push(cleaned);
      current = '';
      continue;
    }

    current += ch;
  }

  const tail = unquote(current);
  if (tail) result.push(tail);
  return result;
}

/**
 * エンティティ宣言ヘッダーを解析する
 * 以下の 3 書式すべてに対応する:
 * - 相関図流 `[role: "勇者", color: "#38bdf8"]`（キー省略ショートハンド可）
 * - 括弧なし `color: "#ef4444" ruby: "きゃろる"`
 * - 属性なし（後続の `{ color: ... }` ブロックで補完）
 */
function parseEntityHeaderBase(
  rest: string,
  stripLeadingAt = false
): Omit<PlotEntityIR, 'kind'> | null {
  let color: string | undefined;
  let ruby: string | undefined;
  let role: string | undefined;
  const attributes: Record<string, string> = {};
  let text = rest.trim();

  // 1. `[...]` 属性ブロックがあれば抽出して解析
  const bracketMatch = text.match(/\[([\s\S]*?)\]/);
  if (bracketMatch && bracketMatch.index !== undefined) {
    const inner = bracketMatch[1];
    const entries = splitCommaValues(inner);
    for (const rawEntry of entries) {
      const kv = rawEntry.match(/^([A-Za-z_][A-Za-z0-9_-]*)\s*:\s*(.+)$/);
      if (kv) {
        const k = kv[1].toLowerCase();
        const v = unquote(kv[2]);
        attributes[k] = v;
        if (k === 'color') color = v;
        else if (k === 'ruby') ruby = v;
        else if (k === 'role') role = v;
      } else {
        const v = unquote(rawEntry);
        if (v.startsWith('#')) {
          color = v;
          attributes.color = v;
        } else if (v) {
          role = role ?? v;
          attributes.role = attributes.role ?? v;
        }
      }
    }
    text = (text.slice(0, bracketMatch.index) + ' ' + text.slice(bracketMatch.index + bracketMatch[0].length)).trim();
  }

  // 2. 括弧なしの `key: value` 属性（color / ruby / role / status 等）を抽出
  const inlinePropRe = /\b(color|ruby|role|status)\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,、]+)/gi;
  text = text.replace(inlinePropRe, (_, rawKey: string, rawVal: string) => {
    const k = rawKey.toLowerCase();
    const v = unquote(rawVal);
    attributes[k] = v;
    if (k === 'color') color = v;
    else if (k === 'ruby') ruby = v;
    else if (k === 'role') role = v;
    return ' ';
  }).trim();

  // 3. 名前トークン群（引用符付き文字列または空白・カンマ区切り語）を抽出
  const tokens: Array<{ value: string; quoted: boolean }> = [];
  const tokenRe = /"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s,、]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match[1] !== undefined) {
      tokens.push({ value: unquote(`"${match[1]}"`), quoted: true });
    } else if (match[2] !== undefined) {
      tokens.push({ value: unquote(`'${match[2]}'`), quoted: true });
    } else if (match[3] !== undefined) {
      tokens.push({ value: match[3], quoted: false });
    }
  }

  if (tokens.length === 0) return null;

  // where 宣言では `@書斎` の先頭 `@` を正規化除去
  const cleanName = (val: string) => (stripLeadingAt ? val.replace(/^@/, '') : val);
  const cleanedTokens = tokens.map((t) => ({ ...t, value: cleanName(t.value) })).filter((t) => t.value.length > 0);
  if (cleanedTokens.length === 0) return null;

  const first = cleanedTokens[0];
  const isAsciiId = !first.quoted && /^[A-Za-z_][A-Za-z0-9_]*$/.test(first.value);
  const hasExplicitDisplayName = !first.quoted && cleanedTokens.length >= 2 && (isAsciiId || cleanedTokens[1].quoted);
  const attrsObj = Object.keys(attributes).length > 0 ? attributes : undefined;

  if (hasExplicitDisplayName) {
    const id = first.value;
    const name = cleanedTokens[1].value;
    const aliases = cleanedTokens.slice(2).map((t) => t.value);
    return {
      id,
      name,
      canonicalName: stripNovelSyntax(name).trim() || id,
      aliases,
      ruby,
      role,
      color,
      attributes: attrsObj
    };
  }

  const name = first.value;
  const canonical = stripNovelSyntax(name).trim() || name;
  const aliases = cleanedTokens.slice(1).map((t) => t.value);
  return {
    id: canonical,
    name,
    canonicalName: canonical,
    aliases,
    ruby,
    role,
    color,
    attributes: attrsObj
  };
}

function parseEntityHeader(
  kind: PlotEntityIR['kind'],
  rest: string
): PlotEntityIR | null {
  const base = parseEntityHeaderBase(rest, kind === 'where');
  if (!base) return null;
  return { ...base, kind };
}

/**
 * ブロック内プロパティ行（color / ruby / role / status）をエンティティへ反映する
 */
function applyEntityProperty(
  target: Omit<PlotEntityIR, 'kind'>,
  key: string,
  rawVal: string
): void {
  const k = key.toLowerCase();
  const v = unquote(rawVal);
  if (!target.attributes) target.attributes = {};
  target.attributes[k] = v;
  if (k === 'color') target.color = v;
  else if (k === 'ruby') target.ruby = v;
  else if (k === 'role') target.role = v;
}

interface ParsedFragmentFields {
  whenRaw?: string;
  who: string[];
  where: string[];
  what?: string;
  why?: string;
  how?: string;
  thread: string[];
  flag: string[];
  eventKey?: string;
  isPurePropertyLine: boolean;
  propertyKeys: string[];
}

/**
 * 断片行またはシーン内プロパティ行を柔軟に解析する
 */
function parsePlotLineContent(code: string): ParsedFragmentFields {
  const result: ParsedFragmentFields = {
    who: [],
    where: [],
    thread: [],
    flag: [],
    isPurePropertyLine: false,
    propertyKeys: []
  };

  const trimmed = code.trim();
  if (!trimmed) return result;

  // 行全体が単一プロパティ代入（英語エイリアス含む）か判定
  const purePropMatch = trimmed.match(PURE_PROP_LINE_RE);
  if (purePropMatch) {
    const key = PLOT_FIELD_ALIAS_MAP[purePropMatch[1].toLowerCase()] ?? purePropMatch[1].toLowerCase();
    const val = purePropMatch[2].trim();
    // 値の中に別の inline キーワード・#イベント・引用符外@が含まれなければ純粋プロパティ行とみなす
    const hasOtherMarkers =
      key !== 'what' &&
      key !== 'why' &&
      key !== 'how' &&
      /(?:^|\s)#[^\s]/.test(val);
    if (!hasOtherMarkers) {
      result.isPurePropertyLine = true;
      result.propertyKeys.push(key);
      applyFieldValue(result, key, val);
      return result;
    }
  }

  // 汎用断片行スキャナ：先頭の素の when、@場所、#イベント、"what"、およびインライン key: value を抽出
  const len = trimmed.length;
  let i = 0;
  let sawAnyToken = false;
  let leadingWhenParts = '';

  const isInlineKeyAt = (pos: number): { key: string; valueStart: number } | null => {
    if (pos > 0 && !/\s/.test(trimmed[pos - 1])) return null;
    const sub = trimmed.slice(pos);
    const m = sub.match(INLINE_KEY_RE);
    if (!m) return null;
    const canonicalKey = PLOT_FIELD_ALIAS_MAP[m[1].toLowerCase()];
    if (!canonicalKey) return null;
    return {
      key: canonicalKey,
      valueStart: pos + m[0].length
    };
  };

  while (i < len) {
    // 空白スキップ
    while (i < len && /\s/.test(trimmed[i])) i++;
    if (i >= len) break;

    // 1. インライン key: value
    const keyHit = isInlineKeyAt(i);
    if (keyHit) {
      sawAnyToken = true;
      result.propertyKeys.push(keyHit.key);
      let j = keyHit.valueStart;
      while (j < len && /\s/.test(trimmed[j])) j++;

      // 値の終端を探す（次の inline key:、または引用符外の #イベント / @場所[where以外] / "..."[what/why/how以外]）
      let valEnd = j;
      let inQ: '"' | '\'' | null = null;
      let esc = false;
      while (valEnd < len) {
        const c = trimmed[valEnd];
        if (inQ !== null) {
          if (esc) {
            esc = false;
          } else if (c === '\\') {
            esc = true;
          } else if (c === inQ) {
            inQ = null;
          }
          valEnd++;
          continue;
        }
        if (c === '"' || c === '\'') {
          // what / why / how 以外のキーで直前が空白の引用符は別トークン (what) として切る
          if (
            valEnd > j &&
            /\s/.test(trimmed[valEnd - 1]) &&
            keyHit.key !== 'what' &&
            keyHit.key !== 'why' &&
            keyHit.key !== 'how'
          ) {
            break;
          }
          inQ = c;
          valEnd++;
          continue;
        }
        if (valEnd > j && isInlineKeyAt(valEnd)) {
          break;
        }
        if (valEnd > j && /\s/.test(trimmed[valEnd - 1]) && c === '#') {
          break;
        }
        if (
          valEnd > j &&
          /\s/.test(trimmed[valEnd - 1]) &&
          c === '@' &&
          keyHit.key !== 'where'
        ) {
          break;
        }
        valEnd++;
      }

      const rawVal = trimmed.slice(j, valEnd).trim();
      applyFieldValue(result, keyHit.key, rawVal);
      i = valEnd;
      continue;
    }

    const ch = trimmed[i];

    // 2. 引用符付き文字列 ("..." / '...') → what
    if (ch === '"' || ch === '\'') {
      sawAnyToken = true;
      const quote = ch;
      let j = i + 1;
      let esc = false;
      while (j < len) {
        if (esc) {
          esc = false;
        } else if (trimmed[j] === '\\') {
          esc = true;
        } else if (trimmed[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      const text = unquote(trimmed.slice(i, j));
      if (!result.what) {
        result.what = text;
      } else {
        result.what = `${result.what} ${text}`;
      }
      i = j;
      continue;
    }

    // 3. @場所
    if (ch === '@') {
      sawAnyToken = true;
      let j = i + 1;
      if (j < len && (trimmed[j] === '"' || trimmed[j] === '\'')) {
        const quote = trimmed[j];
        j++;
        let esc = false;
        while (j < len) {
          if (esc) esc = false;
          else if (trimmed[j] === '\\') esc = true;
          else if (trimmed[j] === quote) {
            j++;
            break;
          }
          j++;
        }
        const place = unquote(trimmed.slice(i + 1, j));
        if (place) result.where.push(place);
      } else {
        while (j < len && !/[\s,、]/.test(trimmed[j])) j++;
        const place = trimmed.slice(i + 1, j).trim();
        if (place) result.where.push(place);
      }
      i = j;
      continue;
    }

    // 4. #イベント
    if (ch === '#') {
      sawAnyToken = true;
      let j = i + 1;
      if (j < len && (trimmed[j] === '"' || trimmed[j] === '\'')) {
        const quote = trimmed[j];
        j++;
        let esc = false;
        while (j < len) {
          if (esc) esc = false;
          else if (trimmed[j] === '\\') esc = true;
          else if (trimmed[j] === quote) {
            j++;
            break;
          }
          j++;
        }
        const evKey = unquote(trimmed.slice(i + 1, j));
        if (evKey) result.eventKey = evKey;
      } else {
        while (j < len && !/[\s,、]/.test(trimmed[j])) j++;
        const evKey = trimmed.slice(i + 1, j).trim();
        if (evKey) result.eventKey = evKey;
      }
      i = j;
      continue;
    }

    // 5. その他の裸トークン：先頭側であれば緩い when 表現の一部として収集する
    let j = i;
    while (j < len && !/\s/.test(trimmed[j])) j++;
    const word = trimmed.slice(i, j);
    if (!sawAnyToken) {
      leadingWhenParts = leadingWhenParts ? `${leadingWhenParts} ${word}` : word;
    } else if (!result.what) {
      // 既に他トークンが出た後に残った裸語は what として救済
      result.what = word;
    }
    i = j;
  }

  if (leadingWhenParts && !result.whenRaw) {
    result.whenRaw = leadingWhenParts;
  }

  return result;
}

function applyFieldValue(target: ParsedFragmentFields, key: string, rawVal: string): void {
  if (!rawVal) return;
  switch (key) {
    case 'when':
      target.whenRaw = unquote(rawVal);
      break;
    case 'who':
      target.who.push(...splitCommaValues(rawVal));
      break;
    case 'where':
      target.where.push(
        ...splitCommaValues(rawVal).map((v) => (v.startsWith('@') ? v.slice(1).trim() : v)).filter(Boolean)
      );
      break;
    case 'what':
      target.what = unquote(rawVal);
      break;
    case 'why':
      target.why = unquote(rawVal);
      break;
    case 'how':
      target.how = unquote(rawVal);
      break;
    case 'thread':
      target.thread.push(...splitCommaValues(rawVal));
      break;
    case 'flag':
      target.flag.push(...splitCommaValues(rawVal));
      break;
  }
}

/**
 * テキスト本文が `plot` ダイアグラムかどうかを軽量判定する
 */
export function isPlotBody(body: string): boolean {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  for (const rawLine of lines) {
    const { code } = stripPlotLineComment(rawLine);
    const trimmed = code.trim();
    if (!trimmed) continue;
    return /^plot;?$/.test(trimmed);
  }
  return false;
}

/**
 * `plot` DSL 本文を解析し、診断エラー配列と GraphIR を生成する
 */
export function parsePlotBody(
  body: string,
  metadata: DiagramMetadata,
  bodyStartLine: number,
  fullInput: string,
  sharedEntities?: PersonNodeIR[],
  allowImplicitHeader = false
): { ir: GraphIR | null; diagnostics: NovelaidrawDiagnostic[] } {
  const diagnostics: NovelaidrawDiagnostic[] = [];
  const rawLines = body.replace(/\r\n/g, '\n').split('\n');

  const entities: PlotEntityIR[] = [];
  const pendingEntities: Array<Omit<PlotEntityIR, 'kind'>> = [];
  const scenes: PlotSceneIR[] = [];
  const fragments: PlotFragmentIR[] = [];
  const threadAssignments: Array<{ threadId: string; eventKey: string; line: number }> = [];

  const stack: BlockFrame[] = [];
  let sawPlotHeader = false;
  let orderCounter = 0;

  for (let idx = 0; idx < rawLines.length; idx++) {
    const lineNo = bodyStartLine + idx;
    const rawLine = rawLines[idx];
    const { code, unclosedQuoteCol } = stripPlotLineComment(rawLine);

    if (unclosedQuoteCol !== undefined) {
      diagnostics.push(
        createDiagnostic(
          fullInput,
          'lexer',
          lineNo,
          unclosedQuoteCol,
          '引用符（" または \'）が閉じられていません。',
          '文字列の末尾に対応する引用符（" または \'）を補ってください。'
        )
      );
      continue;
    }

    const trimmed = code.trim();
    if (!trimmed) continue;

    // 末尾セミコロンは任意許容
    const normalized = trimmed.endsWith(';') && !trimmed.endsWith('{') ? trimmed.slice(0, -1).trim() : trimmed;
    if (!normalized) continue;

    // 1. 先頭の `plot` 宣言（フロントマター type: plot や上位オプション指定時は省略可）
    if (!sawPlotHeader) {
      if (normalized === 'plot') {
        sawPlotHeader = true;
        continue;
      }
      if (allowImplicitHeader) {
        sawPlotHeader = true;
      } else {
        diagnostics.push(
          createDiagnostic(
            fullInput,
            'parser',
            lineNo,
            1,
            'プロット図の先頭に図種宣言 "plot" が必要です。',
            '先頭行に plot と記述するか、フロントマターに type: plot を指定してください。'
          )
        );
        continue;
      }
    }

    // 2. ブロック閉じ `}`
    if (normalized === '}') {
      if (stack.length === 0) {
        diagnostics.push(
          createDiagnostic(
            fullInput,
            'parser',
            lineNo,
            1,
            '対応する "{" がない閉じ括弧 "}" が見つかりました。',
            'ブロックの開始 "{" と終了 "}" の対応を確認してください。'
          )
        );
      } else {
        const closed = stack.pop()!;
        if (closed.kind === 'pending' && closed.pendingEntity) {
          if (closed.hasEvents) {
            entities.push({ ...closed.pendingEntity, kind: 'who' });
          } else {
            pendingEntities.push(closed.pendingEntity);
          }
        }
      }
      continue;
    }

    // 3. ブロック開始 (`... {`)
    if (normalized.endsWith('{')) {
      const header = normalized.slice(0, -1).trim();
      const firstWordMatch = header.match(/^([^\s]+)(?:\s+([\s\S]*))?$/);
      if (!firstWordMatch) {
        diagnostics.push(
          createDiagnostic(
            fullInput,
            'parser',
            lineNo,
            1,
            'ブロック名が指定されていません。',
            '例: scene 書斎の夜 { または carol { のように名前を書いてください。'
          )
        );
        continue;
      }

      const firstWord = firstWordMatch[1];
      const firstWordLower = firstWord.toLowerCase();
      const rest = (firstWordMatch[2] ?? '').trim();

      if (firstWordLower === 'scene') {
        const sceneName = unquote(rest || `シーン${scenes.length + 1}`);
        const sceneId = stripNovelSyntax(sceneName).trim() || `scene_${scenes.length + 1}`;
        const existingScene = scenes.find((s) => s.id === sceneId);
        const scene: PlotSceneIR = existingScene ?? {
          id: sceneId,
          name: sceneName,
          who: [],
          where: [],
          thread: [],
          flag: [],
          line: lineNo,
          orderIndex: orderCounter++
        };
        if (!existingScene) {
          scenes.push(scene);
        }
        stack.push({ kind: 'scene', id: scene.id, openLine: lineNo, scene });
        continue;
      }

      const mappedKind = ENTITY_DECL_ALIAS_MAP[firstWordLower];
      if (mappedKind) {
        const entity = parseEntityHeader(mappedKind, rest);
        if (!entity) {
          diagnostics.push(
            createDiagnostic(
              fullInput,
              'parser',
              lineNo,
              1,
              `${firstWord} ブロックの名前が指定されていません。`,
              `例: ${firstWord} 名前 { のように記述してください。`
            )
          );
          continue;
        }
        entities.push(entity);
        stack.push({ kind: mappedKind, id: entity.id, openLine: lineNo, entity });
        continue;
      }

      // `@書斎 {` は明示的な場所ブロックとして扱う
      if (header.startsWith('@')) {
        const whereEntity = parseEntityHeader('where', header);
        if (whereEntity) {
          entities.push(whereEntity);
          stack.push({ kind: 'where', id: whereEntity.id, openLine: lineNo, entity: whereEntity });
          continue;
        }
      }

      // キーワード省略ブロック（例: `carol {` や `alice "アリス" { color: "#38bdf8" }`）
      // イベント行を含めば who ブロック、プロパティのみなら遅延評価（pendingEntities）へ振り分ける
      const pendingEntity = parseEntityHeaderBase(header, false);
      if (pendingEntity) {
        stack.push({
          kind: 'pending',
          id: pendingEntity.id,
          openLine: lineNo,
          pendingEntity,
          hasEvents: false
        });
        continue;
      }
    }

    // 4. トップレベルのエンティティ宣言（明示キーワード＋英語別名、またはキーワード省略の遅延評価宣言）
    if (stack.length === 0) {
      const firstTokenMatch = normalized.match(/^([^\s:]+)\s+(.+)$/);
      if (firstTokenMatch) {
        const mappedKind = ENTITY_DECL_ALIAS_MAP[firstTokenMatch[1].toLowerCase()];
        if (mappedKind) {
          const entity = parseEntityHeader(mappedKind, firstTokenMatch[2]);
          if (entity) {
            entities.push(entity);
            continue;
          }
        }
      }

      // キーワード省略のエンティティ定義（例: `alice "有栖川アリス" アリス [role: "勇者", color: "#38bdf8"]`、`鍵 color: "#f59e0b"`）
      const hasEventMarkers =
        normalized.startsWith('"') ||
        normalized.startsWith('\'') ||
        /(?:^|\s)[@#]/.test(normalized) ||
        PURE_PROP_LINE_RE.test(normalized);
      const hasEntityAttrSyntax =
        /\[[^\]]+\]/.test(normalized) ||
        /\b(color|ruby|role|status)\s*:/i.test(normalized);

      if (!hasEventMarkers && hasEntityAttrSyntax) {
        const pending = parseEntityHeaderBase(normalized, false);
        if (pending) {
          pendingEntities.push(pending);
          continue;
        }
      }
    }

    const currentFrame = stack.length > 0 ? stack[stack.length - 1] : null;

    // 4.5 エンティティブロック内のプロパティ行（color / ruby / role / status）
    if (currentFrame && currentFrame.kind !== 'scene') {
      const propMatch = normalized.match(ENTITY_PROP_LINE_RE);
      if (propMatch) {
        const target = currentFrame.entity ?? currentFrame.pendingEntity;
        if (target) {
          applyEntityProperty(target, propMatch[1], propMatch[2]);
          continue;
        }
      }
    }

    // 5. thread ブロック内の `#イベント` 列挙行
    if (currentFrame?.kind === 'thread') {
      const tagOnlyMatch = normalized.match(/^(?:#(?:"[^"]*"|'[^']*'|[^\s,、]+)(?:[\s,、]+)?)+$/);
      if (tagOnlyMatch) {
        const tagRe = /#(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s,、]+))/g;
        let m: RegExpExecArray | null;
        while ((m = tagRe.exec(normalized)) !== null) {
          const evKey = m[1] ?? m[2] ?? m[3];
          if (evKey) {
            threadAssignments.push({
              threadId: currentFrame.id,
              eventKey: evKey,
              line: lineNo
            });
          }
        }
        continue;
      }
    }

    // 6. 断片行またはシーン内プロパティ行の解析
    const parsed = parsePlotLineContent(normalized);

    // シーン直下の純粋プロパティ行はシーンの継承デフォルトとして登録
    if (currentFrame?.kind === 'scene' && currentFrame.scene && parsed.isPurePropertyLine) {
      const scene = currentFrame.scene;
      if (parsed.whenRaw) {
        scene.when = parsePlotTimeRange(parsed.whenRaw);
      }
      if (parsed.who.length > 0) scene.who.push(...parsed.who);
      if (parsed.where.length > 0) scene.where.push(...parsed.where);
      if (parsed.thread.length > 0) scene.thread.push(...parsed.thread);
      if (parsed.flag.length > 0) scene.flag.push(...parsed.flag);
      if (parsed.why) scene.why = parsed.why;
      if (parsed.how) scene.how = parsed.how;
      continue;
    }

    // 親ブロックからの継承を適用して PlotFragmentIR を構築
    const sceneCtx = [...stack].reverse().find((f) => f.kind === 'scene')?.scene;
    const whoFrames = stack
      .filter((f) => f.kind === 'who' || f.kind === 'pending')
      .map((f) => {
        if (f.kind === 'pending') f.hasEvents = true;
        return f.id;
      });
    const whereFrames = stack.filter((f) => f.kind === 'where').map((f) => f.id);
    const flagFrames = stack.filter((f) => f.kind === 'flag').map((f) => f.id);
    const threadFrames = stack.filter((f) => f.kind === 'thread').map((f) => f.id);

    const inheritedWhen: PlotTimeRange | undefined = parsed.whenRaw
      ? parsePlotTimeRange(parsed.whenRaw, sceneCtx?.when)
      : sceneCtx?.when;

    const whoList = parsed.who.length > 0
      ? [...whoFrames, ...parsed.who]
      : whoFrames.length > 0
        ? [...whoFrames]
        : sceneCtx
          ? [...sceneCtx.who]
          : [];

    const whereList = parsed.where.length > 0
      ? [...whereFrames, ...parsed.where]
      : whereFrames.length > 0
        ? [...whereFrames]
        : sceneCtx
          ? [...sceneCtx.where]
          : [];

    const threadList = [
      ...threadFrames,
      ...(sceneCtx ? sceneCtx.thread : []),
      ...parsed.thread
    ];

    const flagList = [
      ...flagFrames,
      ...(sceneCtx ? sceneCtx.flag : []),
      ...parsed.flag
    ];

    // 何も有効な内容が無い行は構文エラーにする
    const hasContent =
      Boolean(parsed.what) ||
      Boolean(parsed.eventKey) ||
      Boolean(parsed.whenRaw) ||
      parsed.where.length > 0 ||
      parsed.who.length > 0 ||
      parsed.flag.length > 0 ||
      Boolean(parsed.why) ||
      Boolean(parsed.how);

    if (!hasContent) {
      diagnostics.push(
        createDiagnostic(
          fullInput,
          'parser',
          lineNo,
          1,
          `プロット図の記述を解釈できませんでした: "${normalized}"`,
          '例: Day1 21:00 @書斎 "手紙を読む" #手紙 のように記述してください。'
        )
      );
      continue;
    }

    fragments.push({
      id: `frag_${orderCounter}`,
      eventKey: parsed.eventKey,
      sceneId: sceneCtx?.id,
      when: inheritedWhen,
      who: whoList,
      where: whereList,
      what: parsed.what,
      why: parsed.why ?? sceneCtx?.why,
      how: parsed.how ?? sceneCtx?.how,
      thread: threadList,
      flag: flagList,
      line: lineNo,
      orderIndex: orderCounter++
    });
  }

  // 未閉鎖ブロックのチェック
  for (const unclosed of stack) {
    diagnostics.push(
      createDiagnostic(
        fullInput,
        'parser',
        unclosed.openLine,
        1,
        `${unclosed.kind} ブロック "${unclosed.id}" の閉じ括弧 "}" が不足しています。`,
        'ブロックの末尾に "}" を追加してください。'
      )
    );
  }

  if (diagnostics.length > 0) {
    return { ir: null, diagnostics };
  }

  const rawPlot: PlotIR = {
    entities,
    pendingEntities: pendingEntities.length > 0 ? pendingEntities : undefined,
    scenes,
    fragments,
    threadAssignments,
    mergedEvents: [],
    warnings: []
  };

  const mergedPlot = mergePlotIR(rawPlot, sharedEntities);

  const ir: GraphIR = {
    kind: 'plot',
    metadata,
    nodes: [],
    groups: [],
    edges: [],
    unions: [],
    rooms: [],
    connections: [],
    notes: [],
    plot: mergedPlot
  };

  return { ir, diagnostics: [] };
}

/**
 * プロット図 DSL を解析し、エラー時は NovelaidrawError をスローする
 */
export function parsePlotStrict(
  body: string,
  metadata: DiagramMetadata,
  bodyStartLine: number,
  fullInput: string,
  sharedEntities?: PersonNodeIR[]
): GraphIR {
  const { ir, diagnostics } = parsePlotBody(
    body,
    metadata,
    bodyStartLine,
    fullInput,
    sharedEntities
  );
  if (diagnostics.length > 0 || !ir) {
    throw new NovelaidrawError(diagnostics);
  }
  return ir;
}

export { PLOT_FIELD_KEYS };
