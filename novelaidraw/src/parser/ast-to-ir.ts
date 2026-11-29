import { createDefaultCoreModule, createDefaultSharedCoreModule, EmptyFileSystem, inject, type LangiumCoreServices } from 'langium';
import type {
  CardinalDirection,
  CompassPosition,
  DiagramMetadata,
  FamilyUnionIR,
  FloorConnectionIR,
  FloorDoorKind,
  FloorItemIR,
  FloorItemShape,
  FloorRoomIR,
  FloorWindowIR,
  GraphIR,
  GroupNodeIR,
  MarriageKind,
  NoteIR,
  NovelaidrawDiagnostic,
  ParentChildKind,
  PersonNodeIR,
  RelationArrowKind,
  RelationEdgeIR
} from '../types';
import { hasRubyOrBouten, stripNovelSyntax } from '../utils/novel-text';
import {
  createDiagnostic,
  getLineText,
  NovelaidrawError,
  translateLexerError,
  translateParserError
} from './error-formatter';
import { extractFrontmatter } from './frontmatter';
import {
  isFamilyDiagram,
  isFloorDiagram,
  isGroupDecl,
  isItemDecl,
  isNoteDecl,
  isPersonDecl,
  isRelationDiagram,
  isRoomDecl,
  isWindowDecl,
  type AttributeBlock,
  type Diagram,
  type FamilyStatement,
  type FloorStatement,
  type NoteDecl,
  type RelationStatement
} from './generated/ast';
import { NovelaidrawGeneratedModule, NovelaidrawGeneratedSharedModule } from './generated/module';

let cachedServices: LangiumCoreServices | null = null;

/**
 * Langium パーサーサービス（ブラウザ互換 EmptyFileSystem）をシングルトンとして取得する
 */
function getParserServices(): LangiumCoreServices {
  if (cachedServices) {
    return cachedServices;
  }
  const shared = inject(
    createDefaultSharedCoreModule(EmptyFileSystem),
    NovelaidrawGeneratedSharedModule
  );
  const services = inject(
    createDefaultCoreModule({ shared }),
    NovelaidrawGeneratedModule
  );
  cachedServices = services;
  return services;
}

/**
 * AttrValue ルール経由の文字列リテラルから外側のクォートとエスケープを解除する
 */
function normalizeAttrValue(raw: string): string {
  if (raw.length >= 2) {
    const first = raw[0];
    const last = raw[raw.length - 1];
    if ((first === '"' && last === '"') || (first === '\'' && last === '\'')) {
      const inner = raw.slice(1, -1);
      return inner.replace(/\\(.)/g, (_, ch: string) => {
        switch (ch) {
          case 'n': return '\n';
          case 'r': return '\r';
          case 't': return '\t';
          default: return ch;
        }
      });
    }
  }
  return raw;
}

type AttrContext = 'person' | 'edge' | 'group' | 'room' | 'window' | 'item' | 'connection' | 'note';

const COMPASS_ALIAS_MAP: Record<string, CompassPosition> = {
  N: 'N', 北: 'N',
  NE: 'NE', 北東: 'NE',
  E: 'E', 東: 'E',
  SE: 'SE', 南東: 'SE',
  S: 'S', 南: 'S',
  SW: 'SW', 南西: 'SW',
  W: 'W', 西: 'W',
  NW: 'NW', 北西: 'NW',
  C: 'C', 中央: 'C'
};
const CARDINAL_SET = new Set<string>(['N', 'S', 'E', 'W']);

const OPEN_DIR_MAP: Record<string, string> = {
  in: 'in', 内: 'in', 内開き: 'in',
  out: 'out', 外: 'out', 外開き: 'out',
  'in-left': 'in-left', 内左: 'in-left', 内左開き: 'in-left',
  'in-right': 'in-right', 内右: 'in-right', 内右開き: 'in-right',
  'out-left': 'out-left', 外左: 'out-left', 外左開き: 'out-left',
  'out-right': 'out-right', 外右: 'out-right', 外右開き: 'out-right'
};

const STATUS_ALIAS_MAP: Record<string, string> = {
  deceased: 'deceased', 故人: 'deceased', 死亡: 'deceased',
  locked: 'locked', 施錠: 'locked', 鍵: 'locked',
  broken: 'broken', 破損: 'broken'
};

const DOOR_KIND_MAP: Record<string, FloorDoorKind> = {
  door: 'door', 開き戸: 'door', ドア: 'door', 扉: 'door',
  sliding: 'sliding', 引き戸: 'sliding', 引戸: 'sliding',
  double: 'double', 両開き: 'double',
  secret: 'secret', 隠し扉: 'secret', 秘密扉: 'secret',
  opening: 'opening', 開口: 'opening', 通路: 'opening',
  wall: 'wall', 壁: 'wall'
};

const ITEM_SHAPE_MAP: Record<string, FloorItemShape> = {
  rect: 'rect', 長方形: 'rect', 四角: 'rect',
  rounded: 'rounded', 角丸: 'rounded',
  circle: 'circle', 円: 'circle', 丸: 'circle',
  diamond: 'diamond', ひし形: 'diamond', 菱形: 'diamond',
  mark: 'mark', 印: 'mark', マーカー: 'mark',
  stairs: 'stairs', 階段: 'stairs'
};

const EDGE_TYPE_SET = new Set<string>(['love', 'rival', 'ally', 'family', 'hostile', 'trust']);

function normalizeCompass(raw?: string): CompassPosition | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  return COMPASS_ALIAS_MAP[trimmed] ?? COMPASS_ALIAS_MAP[trimmed.toUpperCase()];
}

function normalizeCardinal(raw?: string): CardinalDirection | undefined {
  const pos = normalizeCompass(raw);
  if (pos && CARDINAL_SET.has(pos)) {
    return pos as CardinalDirection;
  }
  return undefined;
}

function normalizeExplicitAttrValue(key: string, val: string): string {
  const lower = val.toLowerCase();
  switch (key) {
    case 'at':
    case 'dir':
    case 'wall':
      return normalizeCompass(val) ?? val;
    case 'open':
      return OPEN_DIR_MAP[lower] ?? OPEN_DIR_MAP[val] ?? val;
    case 'status':
      return STATUS_ALIAS_MAP[lower] ?? STATUS_ALIAS_MAP[val] ?? (val === '開放' ? 'open' : val);
    case 'shape':
      return ITEM_SHAPE_MAP[lower] ?? ITEM_SHAPE_MAP[val] ?? val;
    case 'kind':
      return DOOR_KIND_MAP[lower] ?? DOOR_KIND_MAP[val] ?? val;
    default:
      return val;
  }
}

/**
 * AttributeBlock AST ノードをキー・値マップへ変換する（キー省略時の値推論・日本語正規化を含む）
 */
function extractAttributes(block?: AttributeBlock, context: AttrContext = 'person'): Record<string, string> {
  const result: Record<string, string> = {};
  if (!block) return result;

  for (const entry of block.entries) {
    const val = normalizeAttrValue(entry.value);
    if (entry.key) {
      result[entry.key] = normalizeExplicitAttrValue(entry.key, val);
      continue;
    }

    const lower = val.toLowerCase();
    // 1. グリッドサイズ (例: 2x2)
    if (/^[0-9]+x[0-9]+$/i.test(val)) {
      result.size = val;
      continue;
    }
    // 2. 方位 (N..C / 北..中央)
    const compass = normalizeCompass(val);
    if (compass) {
      result[context === 'connection' ? 'dir' : 'at'] = compass;
      continue;
    }
    // 3. ドア開閉方向
    const openDir = OPEN_DIR_MAP[lower] ?? OPEN_DIR_MAP[val];
    if (openDir) {
      result.open = openDir;
      continue;
    }
    // 4. 状態キーワード (故人 / 施錠 / 破損 等)
    const statusVal = STATUS_ALIAS_MAP[lower] ?? STATUS_ALIAS_MAP[val];
    if (statusVal) {
      result.status = statusVal;
      continue;
    }
    if (context === 'window' && (lower === 'open' || val === '開放')) {
      result.status = 'open';
      continue;
    }
    // 5. 家具・図形シェイプ
    if (context === 'item') {
      const shapeVal = ITEM_SHAPE_MAP[lower] ?? ITEM_SHAPE_MAP[val];
      if (shapeVal) {
        result.shape = shapeVal;
        continue;
      }
    }
    // 6. 関係エッジタイプ
    if (context === 'edge' && EDGE_TYPE_SET.has(lower)) {
      result.type = lower;
      continue;
    }
    // 7. 色コード (#...)
    if (val.startsWith('#')) {
      result.color = val;
      continue;
    }
    // 8. コンテキスト別フォールバック
    if (context === 'person') {
      result.role = val;
    } else if (context === 'connection') {
      const doorKind = DOOR_KIND_MAP[lower] ?? DOOR_KIND_MAP[val];
      if (doorKind) {
        result.kind = doorKind;
      } else {
        result.label = val;
      }
    } else if (context === 'edge') {
      if (!result.type) result.type = val;
      else result.label = val;
    } else {
      result.label = val;
    }
  }
  return result;
}

function parseGridSize(raw?: string): { gridW: number; gridH: number } | undefined {
  if (!raw) return undefined;
  const match = raw.trim().match(/^([0-9]+)x([0-9]+)$/i);
  if (!match) return undefined;
  const w = Math.max(1, Math.min(8, parseInt(match[1], 10)));
  const h = Math.max(1, Math.min(8, parseInt(match[2], 10)));
  return { gridW: w, gridH: h };
}

function parseNoteDecl(
  stmt: NoteDecl,
  noteSeq: () => number,
  defaultRoomId?: string,
  resolveTarget?: (rawTarget: string) => string
): NoteIR {
  const attrs = extractAttributes(stmt.attrs, 'note');
  const id = stmt.id ? stripNovelSyntax(stmt.id) : `note_${noteSeq()}`;
  const rawTarget = stmt.target !== undefined ? normalizeAttrValue(stmt.target) : undefined;
  const targetId = rawTarget !== undefined
    ? (resolveTarget ? resolveTarget(rawTarget) : stripNovelSyntax(rawTarget))
    : undefined;
  const roomRef = attrs.in !== undefined ? stripNovelSyntax(attrs.in) : defaultRoomId;

  return {
    id,
    targetId,
    roomId: roomRef,
    text: normalizeAttrValue(stmt.text),
    at: normalizeCompass(attrs.at),
    color: attrs.color,
    attributes: attrs
  };
}

/**
 * 人物ノード管理マップに対する登録・ルビ除去名寄せ・マージ用ヘルパー
 */
class NodeRegistry {
  private readonly map = new Map<string, PersonNodeIR>();
  private readonly byCanonical = new Map<string, string>();

  /**
   * 生のIDまたは引用符付き/ルビ付き文字列から既存の登録ID（未登録時はルビ除去ID）を解決する
   */
  resolveId(rawIdOrName: string): string {
    const unquoted = normalizeAttrValue(rawIdOrName);
    if (this.map.has(unquoted)) return unquoted;

    const stripped = stripNovelSyntax(unquoted);
    if (this.map.has(stripped)) return stripped;

    return this.byCanonical.get(stripped) ?? stripped;
  }

  has(idOrName: string): boolean {
    const resolved = this.resolveId(idOrName);
    return this.map.has(resolved);
  }

  ensure(rawIdOrName: string): PersonNodeIR {
    const unquoted = normalizeAttrValue(rawIdOrName);
    const id = this.resolveId(unquoted);
    const canonical = stripNovelSyntax(unquoted);
    let existing = this.map.get(id);
    if (!existing) {
      existing = {
        id,
        name: unquoted,
        canonicalName: canonical,
        attributes: {}
      };
      this.map.set(id, existing);
      this.byCanonical.set(canonical, id);
      this.byCanonical.set(stripNovelSyntax(id), id);
    } else if (!hasRubyOrBouten(existing.name) && hasRubyOrBouten(unquoted)) {
      // ルビなしの仮登録後にルビ付き呼称が現れた場合は表示名をルビ付きに昇格
      existing.name = unquoted;
    }
    return existing;
  }

  upsert(
    rawIdOrName: string,
    opts: {
      name?: string;
      attrs?: Record<string, string>;
      groupId?: string;
      roomId?: string;
    }
  ): PersonNodeIR {
    const node = this.ensure(rawIdOrName);
    if (opts.name !== undefined) {
      const nextCanonical = stripNovelSyntax(opts.name);
      const keepExistingRuby =
        hasRubyOrBouten(node.name) &&
        !hasRubyOrBouten(opts.name) &&
        nextCanonical === node.canonicalName;
      if (!keepExistingRuby) {
        node.name = opts.name;
        node.canonicalName = nextCanonical;
      }
      this.byCanonical.set(node.canonicalName ?? nextCanonical, node.id);
    }
    if (opts.groupId !== undefined) {
      node.groupId = opts.groupId;
    }
    if (opts.roomId !== undefined) {
      node.roomId = opts.roomId;
    }
    if (opts.attrs) {
      Object.assign(node.attributes, opts.attrs);
      if (opts.attrs.ruby !== undefined) node.ruby = opts.attrs.ruby;
      if (opts.attrs.role !== undefined) node.role = opts.attrs.role;
      if (opts.attrs.color !== undefined) node.color = opts.attrs.color;
      if (opts.attrs.status !== undefined) node.status = opts.attrs.status;
      if (opts.attrs.in !== undefined) node.roomId = stripNovelSyntax(opts.attrs.in);
      const at = normalizeCompass(opts.attrs.at);
      if (at !== undefined) node.at = at;
    }
    return node;
  }

  toArray(): PersonNodeIR[] {
    return Array.from(this.map.values());
  }
}

const DIAGRAM_KIND_RE = /^(?:relation|family|floor)(?![a-zA-Z0-9_])/;

/**
 * コメントや空行を除いた DSL 本体の先頭ステートメントが図種宣言か判定する
 */
function findFirstNonCommentLine(body: string): { text: string; offsetLines: number } | undefined {
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const stripped = lines[i].replace(/#[^\n\r]*/g, '').replace(/\/\/[^\n\r]*/g, '').trim();
    if (stripped.length > 0) {
      return { text: stripped, offsetLines: i };
    }
  }
  return undefined;
}

/**
 * フロントマター抽出＋Langium解析を実行し、ASTと構造化診断情報を返す
 */
function analyzeNovelaidraw(input: string): {
  metadata?: DiagramMetadata;
  ast?: Diagram;
  diagnostics: NovelaidrawDiagnostic[];
} {
  let frontmatter;
  try {
    frontmatter = extractFrontmatter(input);
  } catch (error) {
    if (error instanceof NovelaidrawError) {
      return { diagnostics: error.diagnostics };
    }
    const msg = error instanceof Error ? error.message : String(error);
    return {
      diagnostics: [
        createDiagnostic(input, 'frontmatter', 1, 1, msg)
      ]
    };
  }

  const { metadata, body, bodyStartLine } = frontmatter;
  if (!body.trim()) {
    return {
      metadata,
      diagnostics: [
        createDiagnostic(
          input,
          'parser',
          bodyStartLine,
          1,
          'ダイアグラム本体が空です。"relation"、"family"、または "floor" で開始してください。',
          '人物相関図なら "relation"、家系図なら "family"、間取り図なら "floor" を記述してください。'
        )
      ]
    };
  }

  const firstStmt = findFirstNonCommentLine(body);
  const missingDiagramKind = firstStmt !== undefined && !DIAGRAM_KIND_RE.test(firstStmt.text);

  const services = getParserServices();
  const parseResult = services.parser.LangiumParser.parse<Diagram>(body);
  const diagnostics: NovelaidrawDiagnostic[] = [];
  const seenPos = new Set<string>();

  for (const err of parseResult.lexerErrors) {
    const line = (err.line ?? 1) + bodyStartLine - 1;
    const column = err.column ?? 1;
    const key = `lexer:${line}:${column}`;
    if (seenPos.has(key)) continue;
    seenPos.add(key);

    const lineText = getLineText(input, line);
    const { message, hint } = translateLexerError(err.message, lineText);
    const endColumn = err.length ? column + Math.max(1, err.length) : undefined;
    diagnostics.push(
      createDiagnostic(input, 'lexer', line, column, message, hint, endColumn, err.message)
    );
  }

  for (const err of parseResult.parserErrors) {
    const token = err.token;
    const prevToken = (err as { previousToken?: { endLine?: number; endColumn?: number } }).previousToken;
    const isEof = token?.tokenType?.name === 'EOF' || !Number.isFinite(token?.startLine);
    const rawLine = !isEof
      ? token.startLine!
      : (prevToken?.endLine ?? (firstStmt && missingDiagramKind ? firstStmt.offsetLines + 1 : 1));
    const line = rawLine + bodyStartLine - 1;
    const column = !isEof
      ? (token.startColumn ?? 1)
      : Math.max(1, (prevToken?.endColumn ?? 0) + 1);

    const key = `${line}:${column}`;
    if (seenPos.has(`parser:${key}`) || seenPos.has(`lexer:${key}`)) continue;
    seenPos.add(`parser:${key}`);

    const lineText = getLineText(input, line);
    const isStartLineError =
      missingDiagramKind &&
      firstStmt !== undefined &&
      line === bodyStartLine + firstStmt.offsetLines;
    const { message, hint } = translateParserError(err.message, lineText, {
      isMissingDiagramKind: isStartLineError,
      tokenImage: token?.image
    });
    const endColumn =
      !isEof && Number.isFinite(token?.endColumn)
        ? token.endColumn! + 1
        : undefined;

    diagnostics.push(
      createDiagnostic(input, 'parser', line, column, message, hint, endColumn, err.message)
    );
  }

  if (diagnostics.length > 0) {
    return { metadata, ast: parseResult.value, diagnostics };
  }

  return { metadata, ast: parseResult.value, diagnostics: [] };
}

/**
 * novelaidraw DSL テキストの構文検証のみを実行し、構造化診断情報配列を返す
 */
export function validateNovelaidraw(input: string): NovelaidrawDiagnostic[] {
  return analyzeNovelaidraw(input).diagnostics;
}

/**
 * novelaidraw DSL テキストを構文解析し、Graph IR (中間表現) を構築する
 */
export function parseNovelaidraw(input: string): GraphIR {
  const { metadata, ast, diagnostics } = analyzeNovelaidraw(input);
  if (diagnostics.length > 0) {
    throw new NovelaidrawError(diagnostics);
  }
  if (!metadata || !ast) {
    throw new NovelaidrawError([
      createDiagnostic(
        input,
        'parser',
        1,
        1,
        '未対応のダイアグラム種別です。"relation"、"family"、または "floor" を指定してください。'
      )
    ]);
  }

  if (isRelationDiagram(ast)) {
    return buildRelationIR(ast.statements, metadata);
  }
  if (isFamilyDiagram(ast)) {
    return buildFamilyIR(ast.statements, metadata);
  }
  if (isFloorDiagram(ast)) {
    return buildFloorIR(ast.statements, metadata);
  }

  throw new NovelaidrawError([
    createDiagnostic(
      input,
      'parser',
      1,
      1,
      '未対応のダイアグラム種別です。"relation"、"family"、または "floor" を指定してください。'
    )
  ]);
}

function buildRelationIR(statements: RelationStatement[], metadata: DiagramMetadata): GraphIR {
  const registry = new NodeRegistry();
  const groups: GroupNodeIR[] = [];
  const groupMap = new Map<string, GroupNodeIR>();
  const edges: RelationEdgeIR[] = [];
  const notes: NoteIR[] = [];
  let edgeSeq = 1;
  let noteSeq = 1;

  const walk = (stmts: RelationStatement[], currentGroupId?: string) => {
    for (const stmt of stmts) {
      if (isGroupDecl(stmt)) {
        const unquotedGroupId = normalizeAttrValue(stmt.id);
        const groupId = stripNovelSyntax(unquotedGroupId);
        let group = groupMap.get(groupId);
        if (!group) {
          group = {
            id: groupId,
            label: stmt.label ?? (unquotedGroupId !== groupId ? unquotedGroupId : groupId),
            nodeIds: []
          };
          groupMap.set(groupId, group);
          groups.push(group);
        } else if (stmt.label !== undefined) {
          group.label = stmt.label;
        }
        walk(stmt.statements, groupId);
      } else if (isNoteDecl(stmt)) {
        notes.push(parseNoteDecl(stmt, () => noteSeq++, undefined, (t) => registry.resolveId(t)));
      } else {
        // RelationIdentifierStatement / RelationStringStatement
        if (stmt.arrow && stmt.target) {
          const fromNode = registry.ensure(stmt.id);
          const toNode = registry.ensure(stmt.target);
          const edgeAttrs = extractAttributes(stmt.edgeAttrs, 'edge');
          const rawEdgeLabel = stmt.edgeLabel !== undefined ? normalizeAttrValue(stmt.edgeLabel) : undefined;
          edges.push({
            id: `e_${edgeSeq++}`,
            from: fromNode.id,
            to: toNode.id,
            arrow: stmt.arrow as RelationArrowKind,
            label: rawEdgeLabel ?? edgeAttrs.label,
            type: edgeAttrs.type,
            color: edgeAttrs.color,
            attributes: edgeAttrs
          });
        } else {
          const rawDisplayName = 'displayName' in stmt ? stmt.displayName : undefined;
          const rawAttrs = 'attrs' in stmt ? stmt.attrs : undefined;
          const attrs = extractAttributes(rawAttrs, 'person');
          const node = registry.upsert(stmt.id, {
            name: rawDisplayName,
            attrs,
            groupId: currentGroupId
          });
          if (currentGroupId) {
            const group = groupMap.get(currentGroupId);
            if (group && !group.nodeIds.includes(node.id)) {
              group.nodeIds.push(node.id);
            }
          }
        }
      }
    }
  };

  walk(statements, undefined);

  return {
    kind: 'relation',
    metadata,
    nodes: registry.toArray(),
    groups,
    edges,
    unions: [],
    rooms: [],
    connections: [],
    notes
  };
}

function buildFamilyIR(
  statements: FamilyStatement[],
  metadata: DiagramMetadata
): GraphIR {
  const registry = new NodeRegistry();
  const unions: FamilyUnionIR[] = [];
  const notes: NoteIR[] = [];
  let unionSeq = 1;
  let noteSeq = 1;

  for (const stmt of statements) {
    if (isNoteDecl(stmt)) {
      notes.push(parseNoteDecl(stmt, () => noteSeq++, undefined, (t) => registry.resolveId(t)));
      continue;
    }

    if (stmt.marriage && stmt.partner) {
      const p1 = registry.ensure(stmt.id).id;
      const p2 = registry.ensure(stmt.partner).id;
      const children = stmt.children.map((c) => registry.ensure(c).id);
      unions.push({
        id: `u_${unionSeq++}`,
        partners: [p1, p2],
        marriageKind: stmt.marriage as MarriageKind,
        childKind: stmt.childOp as ParentChildKind | undefined,
        children
      });
    } else if (stmt.childOp && stmt.children.length > 0) {
      const p1 = registry.ensure(stmt.id).id;
      const children = stmt.children.map((c) => registry.ensure(c).id);
      unions.push({
        id: `u_${unionSeq++}`,
        partners: [p1],
        childKind: stmt.childOp as ParentChildKind,
        children
      });
    } else {
      const rawDisplayName = 'displayName' in stmt ? stmt.displayName : undefined;
      const rawAttrs = 'attrs' in stmt ? stmt.attrs : undefined;
      const attrs = extractAttributes(rawAttrs, 'person');
      registry.upsert(stmt.id, {
        name: rawDisplayName,
        attrs
      });
    }
  }

  return {
    kind: 'family',
    metadata,
    nodes: registry.toArray(),
    groups: [],
    edges: [],
    unions,
    rooms: [],
    connections: [],
    notes
  };
}

function buildFloorIR(
  statements: FloorStatement[],
  metadata: DiagramMetadata
): GraphIR {
  const registry = new NodeRegistry();
  const rooms: FloorRoomIR[] = [];
  const roomMap = new Map<string, FloorRoomIR>();
  const roomByCanonical = new Map<string, string>();
  const explicitSizeRooms = new Set<string>();
  const itemIds = new Set<string>();
  const itemByCanonical = new Map<string, string>();
  const connections: FloorConnectionIR[] = [];
  const edges: RelationEdgeIR[] = [];
  const notes: NoteIR[] = [];

  let windowSeq = 1;
  let connSeq = 1;
  let edgeSeq = 1;
  let noteSeq = 1;

  const resolveRoomId = (rawIdOrName: string): string => {
    const unquoted = normalizeAttrValue(rawIdOrName);
    if (roomMap.has(unquoted)) return unquoted;
    const stripped = stripNovelSyntax(unquoted);
    if (roomMap.has(stripped)) return stripped;
    return roomByCanonical.get(stripped) ?? stripped;
  };

  const resolveFloorTargetId = (rawTarget: string): string => {
    const unquoted = normalizeAttrValue(rawTarget);
    const stripped = stripNovelSyntax(unquoted);
    if (registry.has(unquoted)) return registry.resolveId(unquoted);
    if (roomMap.has(stripped) || roomByCanonical.has(stripped)) return resolveRoomId(unquoted);
    if (itemIds.has(stripped) || itemByCanonical.has(stripped)) return itemByCanonical.get(stripped) ?? stripped;
    return registry.resolveId(unquoted);
  };

  const ensureRoom = (rawId: string, label?: string, attrs?: Record<string, string>): FloorRoomIR => {
    const unquotedRaw = normalizeAttrValue(rawId);
    const id = resolveRoomId(unquotedRaw);
    let room = roomMap.get(id);
    if (!room) {
      room = {
        id,
        label: label ?? attrs?.label ?? (unquotedRaw !== id ? unquotedRaw : id),
        gridW: 2,
        gridH: 2,
        windows: [],
        items: [],
        personIds: [],
        attributes: {}
      };
      roomMap.set(id, room);
      roomByCanonical.set(stripNovelSyntax(id), id);
      rooms.push(room);
    } else if (label !== undefined) {
      room.label = label;
    } else if (attrs?.label !== undefined) {
      room.label = attrs.label;
    } else if (!hasRubyOrBouten(room.label) && hasRubyOrBouten(unquotedRaw)) {
      room.label = unquotedRaw;
    }

    if (room.label) {
      roomByCanonical.set(stripNovelSyntax(room.label), id);
    }

    if (attrs) {
      Object.assign(room.attributes, attrs);
      if (attrs.color !== undefined) room.color = attrs.color;
      const size = parseGridSize(attrs.size);
      if (size) {
        room.gridW = size.gridW;
        room.gridH = size.gridH;
        explicitSizeRooms.add(id);
      }
    }
    return room;
  };

  const attachWindow = (
    roomId: string | undefined,
    id: string | undefined,
    label: string | undefined,
    attrs: Record<string, string>
  ) => {
    const targetRoomId = attrs.in ?? roomId;
    if (!targetRoomId) return;
    const room = ensureRoom(targetRoomId);
    const wall = normalizeCardinal(attrs.at ?? attrs.wall) ?? 'N';
    const winId = id ? stripNovelSyntax(normalizeAttrValue(id)) : undefined;
    const rawWinText = id ? normalizeAttrValue(id) : undefined;
    const finalLabel = label ?? attrs.label ?? rawWinText;
    const win: FloorWindowIR = {
      id: winId ?? `win_${windowSeq++}`,
      roomId: room.id,
      label: finalLabel,
      wall,
      status: attrs.status,
      attributes: attrs
    };
    room.windows.push(win);
  };

  const attachItem = (
    roomId: string | undefined,
    rawId: string,
    label: string | undefined,
    attrs: Record<string, string>
  ) => {
    const targetRoomId = attrs.in ?? roomId;
    if (!targetRoomId) return;
    const room = ensureRoom(targetRoomId);
    const unquotedId = normalizeAttrValue(rawId);
    const id = stripNovelSyntax(unquotedId);
    const rawShape = (attrs.shape ?? 'rect').toLowerCase();
    const mappedShape = ITEM_SHAPE_MAP[rawShape] ?? ITEM_SHAPE_MAP[attrs.shape ?? ''];
    const shape: FloorItemShape = mappedShape ?? 'rect';
    const finalLabel = label ?? attrs.label ?? (unquotedId !== id ? unquotedId : id);
    const item: FloorItemIR = {
      id,
      roomId: room.id,
      label: finalLabel,
      shape,
      at: normalizeCompass(attrs.at),
      color: attrs.color,
      attributes: attrs
    };
    itemIds.add(id);
    itemByCanonical.set(id, id);
    itemByCanonical.set(stripNovelSyntax(finalLabel), id);
    room.items.push(item);
  };

  const attachPerson = (
    roomId: string | undefined,
    id: string,
    label: string | undefined,
    attrs: Record<string, string>
  ) => {
    const targetRoomId = attrs.in ?? roomId;
    const node = registry.upsert(id, {
      name: label,
      attrs,
      roomId: targetRoomId ? resolveRoomId(targetRoomId) : undefined
    });
    if (targetRoomId) {
      const room = ensureRoom(targetRoomId);
      if (!room.personIds.includes(node.id)) {
        room.personIds.push(node.id);
      }
    }
  };

  for (const stmt of statements) {
    if (isRoomDecl(stmt)) {
      const attrs = extractAttributes(stmt.attrs, 'room');
      const room = ensureRoom(stmt.id, stmt.label, attrs);

      for (const inner of stmt.statements) {
        if (isWindowDecl(inner)) {
          attachWindow(room.id, inner.id, inner.label, extractAttributes(inner.attrs, 'window'));
        } else if (isItemDecl(inner)) {
          attachItem(room.id, inner.id, inner.label, extractAttributes(inner.attrs, 'item'));
        } else if (isPersonDecl(inner)) {
          attachPerson(room.id, inner.id, inner.label, extractAttributes(inner.attrs, 'person'));
        } else if (isNoteDecl(inner)) {
          notes.push(parseNoteDecl(inner, () => noteSeq++, room.id, resolveFloorTargetId));
        }
      }
    } else if (isWindowDecl(stmt)) {
      attachWindow(undefined, stmt.id, stmt.label, extractAttributes(stmt.attrs, 'window'));
    } else if (isItemDecl(stmt)) {
      attachItem(undefined, stmt.id, stmt.label, extractAttributes(stmt.attrs, 'item'));
    } else if (isPersonDecl(stmt)) {
      attachPerson(undefined, stmt.id, stmt.label, extractAttributes(stmt.attrs, 'person'));
    } else if (isNoteDecl(stmt)) {
      notes.push(parseNoteDecl(stmt, () => noteSeq++, undefined, resolveFloorTargetId));
    } else {
      // FloorIdentifierStatement / FloorStringStatement
      if (stmt.target && !stmt.arrow) {
        // 部屋同士の接続 (--): hall -- study : door [dir: N, open: in-left, status: locked]
        const edgeAttrs = extractAttributes(stmt.edgeAttrs, 'connection');
        const fromRoom = ensureRoom(stmt.id);
        const toRoom = ensureRoom(stmt.target);

        let kind: FloorDoorKind = 'door';
        let fallbackConnLabel: string | undefined;
        if (stmt.connType) {
          const matchedKind = DOOR_KIND_MAP[stmt.connType.toLowerCase()] ?? DOOR_KIND_MAP[stmt.connType];
          if (matchedKind) {
            kind = matchedKind;
          } else {
            fallbackConnLabel = stmt.connType;
          }
        }
        const rawAttrKind = edgeAttrs.kind ?? edgeAttrs.type;
        if (rawAttrKind) {
          const matchedAttrKind = DOOR_KIND_MAP[rawAttrKind.toLowerCase()] ?? DOOR_KIND_MAP[rawAttrKind];
          if (matchedAttrKind) {
            kind = matchedAttrKind;
          }
        }

        connections.push({
          id: `c_${connSeq++}`,
          from: fromRoom.id,
          to: toRoom.id,
          kind,
          dir: normalizeCardinal(edgeAttrs.dir),
          open: edgeAttrs.open,
          status: edgeAttrs.status,
          label: stmt.edgeLabel ?? edgeAttrs.label ?? fallbackConnLabel,
          attributes: edgeAttrs
        });
      } else if (stmt.arrow && stmt.target) {
        // 動線・視線矢印
        const edgeAttrs = extractAttributes(stmt.edgeAttrs, 'edge');
        const fromId = resolveFloorTargetId(stmt.id);
        const toId = resolveFloorTargetId(stmt.target);
        const rawEdgeLabel = stmt.edgeLabel !== undefined ? normalizeAttrValue(stmt.edgeLabel) : undefined;
        edges.push({
          id: `e_${edgeSeq++}`,
          from: fromId,
          to: toId,
          arrow: stmt.arrow as RelationArrowKind,
          label: rawEdgeLabel ?? edgeAttrs.label,
          type: edgeAttrs.type,
          color: edgeAttrs.color,
          attributes: edgeAttrs
        });
      } else {
        // 短縮人物宣言
        const rawDisplayName = 'displayName' in stmt ? stmt.displayName : undefined;
        const rawAttrs = 'attrs' in stmt ? stmt.attrs : undefined;
        attachPerson(undefined, stmt.id, rawDisplayName, extractAttributes(rawAttrs, 'person'));
      }
    }
  }

  // 動線エッジの参照先が部屋でも家具でもない場合は未宣言人物として補完
  for (const edge of edges) {
    for (const refId of [edge.from, edge.to]) {
      if (!roomMap.has(refId) && !itemIds.has(refId) && !registry.has(refId)) {
        registry.ensure(refId);
      }
    }
  }

  // size 未指定の部屋は室内要素数に応じて最低限の大きさを確保
  for (const room of rooms) {
    if (explicitSizeRooms.has(room.id)) continue;
    const count = room.items.length + room.personIds.length;
    if (count >= 6) {
      room.gridW = 3;
      room.gridH = 3;
    } else if (count >= 3) {
      room.gridW = 3;
      room.gridH = 2;
    }
  }

  return {
    kind: 'floor',
    metadata,
    nodes: registry.toArray(),
    groups: [],
    edges,
    unions: [],
    rooms,
    connections,
    notes
  };
}
