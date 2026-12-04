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

const ENTITY_DECL_KEYWORDS = new Set(['who', 'flag', 'thread']);

interface BlockFrame {
  kind: 'scene' | 'who' | 'flag' | 'thread';
  id: string;
  openLine: number;
  scene?: PlotSceneIR;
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
 * エンティティ宣言ヘッダー（`who carol "キャロル" キャロ color: "#ef4444"` 等）を解析する
 */
function parseEntityHeader(
  kind: 'who' | 'flag' | 'thread',
  rest: string
): PlotEntityIR | null {
  let color: string | undefined;
  let text = rest.trim();

  // color: "..." または color: #xxxxxx を抽出
  const colorMatch = text.match(/\bcolor\s*:\s*("[^"]*"|'[^']*'|\S+)/i);
  if (colorMatch) {
    color = unquote(colorMatch[1]);
    text = (text.slice(0, colorMatch.index) + text.slice((colorMatch.index ?? 0) + colorMatch[0].length)).trim();
  }

  // 名前トークン群（引用符付き文字列または空白・カンマ区切り語）を抽出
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

  const first = tokens[0];
  const isAsciiId = !first.quoted && /^[A-Za-z_][A-Za-z0-9_]*$/.test(first.value);

  if (isAsciiId && tokens.length >= 2) {
    const id = first.value;
    const name = tokens[1].value;
    const aliases = tokens.slice(2).map((t) => t.value);
    return {
      id,
      kind,
      name,
      canonicalName: stripNovelSyntax(name).trim() || id,
      aliases,
      color
    };
  }

  const name = first.value;
  const canonical = stripNovelSyntax(name).trim() || name;
  const aliases = tokens.slice(1).map((t) => t.value);
  return {
    id: canonical,
    kind,
    name,
    canonicalName: canonical,
    aliases,
    color
  };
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

  // 行全体が単一プロパティ代入（例: `when: Day1 21:00-23:00`, `who: carol, bob`, `where: @書斎`）か判定
  const purePropMatch = trimmed.match(/^(when|who|where|what|why|how|thread|flag)\s*:\s*(.*)$/i);
  if (purePropMatch) {
    const key = purePropMatch[1].toLowerCase();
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
    const m = sub.match(/^(when|who|where|what|why|how|thread|flag)\s*:/i);
    if (!m) return null;
    return {
      key: m[1].toLowerCase(),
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
  sharedEntities?: PersonNodeIR[]
): { ir: GraphIR | null; diagnostics: NovelaidrawDiagnostic[] } {
  const diagnostics: NovelaidrawDiagnostic[] = [];
  const rawLines = body.replace(/\r\n/g, '\n').split('\n');

  const entities: PlotEntityIR[] = [];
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

    // 1. 先頭の `plot` 宣言
    if (!sawPlotHeader) {
      if (normalized === 'plot') {
        sawPlotHeader = true;
        continue;
      }
      diagnostics.push(
        createDiagnostic(
          fullInput,
          'parser',
          lineNo,
          1,
          'プロット図の先頭に図種宣言 "plot" が必要です。',
          '先頭行に plot と記述してください。'
        )
      );
      continue;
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
        stack.pop();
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
      const rest = (firstWordMatch[2] ?? '').trim();

      if (firstWord === 'scene') {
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

      if (ENTITY_DECL_KEYWORDS.has(firstWord)) {
        const kind = firstWord as 'who' | 'flag' | 'thread';
        const entity = parseEntityHeader(kind, rest);
        if (!entity) {
          diagnostics.push(
            createDiagnostic(
              fullInput,
              'parser',
              lineNo,
              1,
              `${kind} ブロックの名前が指定されていません。`,
              `例: ${kind} 名前 { のように記述してください。`
            )
          );
          continue;
        }
        entities.push(entity);
        stack.push({ kind, id: entity.id, openLine: lineNo });
        continue;
      }

      // 省略形の人物ブロック（例: `carol {` や `"有栖川《ありすがわ》アリス" {`）
      const personEntity = parseEntityHeader('who', header);
      if (personEntity) {
        entities.push(personEntity);
        stack.push({ kind: 'who', id: personEntity.id, openLine: lineNo });
        continue;
      }
    }

    // 4. トップレベルのエンティティ属性宣言（例: `who carol "キャロル" color: "#ef4444"`）
    if (stack.length === 0) {
      const declMatch = normalized.match(/^(who|flag|thread)\s+(.+)$/);
      if (declMatch && !normalized.startsWith(`${declMatch[1]}:`)) {
        const kind = declMatch[1] as 'who' | 'flag' | 'thread';
        const entity = parseEntityHeader(kind, declMatch[2]);
        if (entity) {
          entities.push(entity);
          continue;
        }
      }
    }

    const currentFrame = stack.length > 0 ? stack[stack.length - 1] : null;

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
    const whoFrames = stack.filter((f) => f.kind === 'who').map((f) => f.id);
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
      ? [...parsed.where]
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
