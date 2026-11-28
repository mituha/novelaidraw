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
  ParentChildKind,
  PersonNodeIR,
  RelationArrowKind,
  RelationEdgeIR
} from '../types';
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

/**
 * AttributeBlock AST ノードをキー・値マップへ変換する
 */
function extractAttributes(block?: AttributeBlock): Record<string, string> {
  const result: Record<string, string> = {};
  if (!block) return result;

  for (const entry of block.entries) {
    if (entry.key) {
      result[entry.key] = normalizeAttrValue(entry.value);
    }
  }
  return result;
}

const COMPASS_SET = new Set<string>(['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW', 'C']);
const CARDINAL_SET = new Set<string>(['N', 'S', 'E', 'W']);
const DOOR_KIND_SET = new Set<string>(['door', 'sliding', 'double', 'secret', 'opening', 'wall']);
const ITEM_SHAPE_SET = new Set<string>(['rect', 'rounded', 'circle', 'diamond', 'mark', 'stairs']);

function normalizeCompass(raw?: string): CompassPosition | undefined {
  if (!raw) return undefined;
  const upper = raw.trim().toUpperCase();
  if (COMPASS_SET.has(upper)) {
    return upper as CompassPosition;
  }
  return undefined;
}

function normalizeCardinal(raw?: string): CardinalDirection | undefined {
  if (!raw) return undefined;
  const upper = raw.trim().toUpperCase();
  if (CARDINAL_SET.has(upper)) {
    return upper as CardinalDirection;
  }
  return undefined;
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
  defaultRoomId?: string
): NoteIR {
  const attrs = extractAttributes(stmt.attrs);
  const id = stmt.id ?? `note_${noteSeq()}`;
  return {
    id,
    targetId: stmt.target,
    roomId: attrs.in ?? defaultRoomId,
    text: stmt.text,
    at: normalizeCompass(attrs.at),
    color: attrs.color,
    attributes: attrs
  };
}

/**
 * 人物ノード管理マップに対する登録・マージ用ヘルパー
 */
class NodeRegistry {
  private readonly map = new Map<string, PersonNodeIR>();

  has(id: string): boolean {
    return this.map.has(id);
  }

  ensure(id: string): PersonNodeIR {
    let existing = this.map.get(id);
    if (!existing) {
      existing = {
        id,
        name: id,
        attributes: {}
      };
      this.map.set(id, existing);
    }
    return existing;
  }

  upsert(
    id: string,
    opts: {
      name?: string;
      attrs?: Record<string, string>;
      groupId?: string;
      roomId?: string;
    }
  ): PersonNodeIR {
    const node = this.ensure(id);
    if (opts.name !== undefined) {
      node.name = opts.name;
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
      if (opts.attrs.in !== undefined) node.roomId = opts.attrs.in;
      const at = normalizeCompass(opts.attrs.at);
      if (at !== undefined) node.at = at;
    }
    return node;
  }

  toArray(): PersonNodeIR[] {
    return Array.from(this.map.values());
  }
}

/**
 * novelaidraw DSL テキストを構文解析し、Graph IR (中間表現) を構築する
 */
export function parseNovelaidraw(input: string): GraphIR {
  const { metadata, body, bodyStartLine } = extractFrontmatter(input);
  const trimmedBody = body.trim();
  if (!trimmedBody) {
    throw new Error('ダイアグラム本体が空です。"relation"、"family"、または "floor" で開始してください。');
  }

  const services = getParserServices();
  const parseResult = services.parser.LangiumParser.parse<Diagram>(body);

  if (parseResult.lexerErrors.length > 0) {
    const err = parseResult.lexerErrors[0];
    const line = (err.line ?? 1) + bodyStartLine - 1;
    const col = err.column ?? 1;
    throw new Error(`字句解析エラー (${line}行目, ${col}列目): ${err.message}`);
  }

  if (parseResult.parserErrors.length > 0) {
    const err = parseResult.parserErrors[0];
    const token = err.token;
    const line = (token?.startLine ?? 1) + bodyStartLine - 1;
    const col = token?.startColumn ?? 1;
    throw new Error(`構文解析エラー (${line}行目, ${col}列目): ${err.message}`);
  }

  const ast = parseResult.value;
  if (isRelationDiagram(ast)) {
    return buildRelationIR(ast.statements, metadata);
  }
  if (isFamilyDiagram(ast)) {
    return buildFamilyIR(ast.statements, metadata);
  }
  if (isFloorDiagram(ast)) {
    return buildFloorIR(ast.statements, metadata);
  }

  throw new Error('未対応のダイアグラム種別です。"relation"、"family"、または "floor" を指定してください。');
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
        let group = groupMap.get(stmt.id);
        if (!group) {
          group = {
            id: stmt.id,
            label: stmt.label ?? stmt.id,
            nodeIds: []
          };
          groupMap.set(stmt.id, group);
          groups.push(group);
        } else if (stmt.label !== undefined) {
          group.label = stmt.label;
        }
        walk(stmt.statements, stmt.id);
      } else if (isNoteDecl(stmt)) {
        notes.push(parseNoteDecl(stmt, () => noteSeq++));
      } else {
        // RelationIdentifierStatement
        if (stmt.arrow && stmt.target) {
          registry.ensure(stmt.id);
          registry.ensure(stmt.target);
          const edgeAttrs = extractAttributes(stmt.edgeAttrs);
          edges.push({
            id: `e_${edgeSeq++}`,
            from: stmt.id,
            to: stmt.target,
            arrow: stmt.arrow as RelationArrowKind,
            label: stmt.edgeLabel,
            type: edgeAttrs.type,
            color: edgeAttrs.color,
            attributes: edgeAttrs
          });
        } else {
          const attrs = extractAttributes(stmt.attrs);
          const node = registry.upsert(stmt.id, {
            name: stmt.displayName,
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
      notes.push(parseNoteDecl(stmt, () => noteSeq++));
      continue;
    }

    if (stmt.marriage && stmt.partner) {
      registry.ensure(stmt.id);
      registry.ensure(stmt.partner);
      for (const childId of stmt.children) {
        registry.ensure(childId);
      }
      unions.push({
        id: `u_${unionSeq++}`,
        partners: [stmt.id, stmt.partner],
        marriageKind: stmt.marriage as MarriageKind,
        childKind: stmt.childOp as ParentChildKind | undefined,
        children: [...stmt.children]
      });
    } else if (stmt.childOp && stmt.children.length > 0) {
      registry.ensure(stmt.id);
      for (const childId of stmt.children) {
        registry.ensure(childId);
      }
      unions.push({
        id: `u_${unionSeq++}`,
        partners: [stmt.id],
        childKind: stmt.childOp as ParentChildKind,
        children: [...stmt.children]
      });
    } else {
      const attrs = extractAttributes(stmt.attrs);
      registry.upsert(stmt.id, {
        name: stmt.displayName,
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
  const explicitSizeRooms = new Set<string>();
  const itemIds = new Set<string>();
  const connections: FloorConnectionIR[] = [];
  const edges: RelationEdgeIR[] = [];
  const notes: NoteIR[] = [];

  let windowSeq = 1;
  let connSeq = 1;
  let edgeSeq = 1;
  let noteSeq = 1;

  const ensureRoom = (id: string, label?: string, attrs?: Record<string, string>): FloorRoomIR => {
    let room = roomMap.get(id);
    if (!room) {
      room = {
        id,
        label: label ?? id,
        gridW: 2,
        gridH: 2,
        windows: [],
        items: [],
        personIds: [],
        attributes: {}
      };
      roomMap.set(id, room);
      rooms.push(room);
    } else if (label !== undefined) {
      room.label = label;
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
    const win: FloorWindowIR = {
      id: id ?? `win_${windowSeq++}`,
      roomId: room.id,
      label,
      wall,
      status: attrs.status,
      attributes: attrs
    };
    room.windows.push(win);
  };

  const attachItem = (
    roomId: string | undefined,
    id: string,
    label: string | undefined,
    attrs: Record<string, string>
  ) => {
    const targetRoomId = attrs.in ?? roomId;
    if (!targetRoomId) return;
    const room = ensureRoom(targetRoomId);
    const rawShape = (attrs.shape ?? 'rect').toLowerCase();
    const shape: FloorItemShape = ITEM_SHAPE_SET.has(rawShape)
      ? (rawShape as FloorItemShape)
      : 'rect';
    const item: FloorItemIR = {
      id,
      roomId: room.id,
      label: label ?? id,
      shape,
      at: normalizeCompass(attrs.at),
      color: attrs.color,
      attributes: attrs
    };
    itemIds.add(id);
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
      roomId: targetRoomId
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
      const attrs = extractAttributes(stmt.attrs);
      const room = ensureRoom(stmt.id, stmt.label, attrs);

      for (const inner of stmt.statements) {
        if (isWindowDecl(inner)) {
          attachWindow(room.id, inner.id, inner.label, extractAttributes(inner.attrs));
        } else if (isItemDecl(inner)) {
          attachItem(room.id, inner.id, inner.label, extractAttributes(inner.attrs));
        } else if (isPersonDecl(inner)) {
          attachPerson(room.id, inner.id, inner.label, extractAttributes(inner.attrs));
        } else if (isNoteDecl(inner)) {
          notes.push(parseNoteDecl(inner, () => noteSeq++, room.id));
        }
      }
    } else if (isWindowDecl(stmt)) {
      attachWindow(undefined, stmt.id, stmt.label, extractAttributes(stmt.attrs));
    } else if (isItemDecl(stmt)) {
      attachItem(undefined, stmt.id, stmt.label, extractAttributes(stmt.attrs));
    } else if (isPersonDecl(stmt)) {
      attachPerson(undefined, stmt.id, stmt.label, extractAttributes(stmt.attrs));
    } else if (isNoteDecl(stmt)) {
      notes.push(parseNoteDecl(stmt, () => noteSeq++));
    } else {
      // FloorIdentifierStatement
      if (stmt.target && !stmt.arrow) {
        // 部屋同士の接続 (--): hall -- study : door [dir: N, open: in-left, status: locked]
        const edgeAttrs = extractAttributes(stmt.edgeAttrs);
        ensureRoom(stmt.id);
        ensureRoom(stmt.target);

        const rawKind = (stmt.connType ?? edgeAttrs.kind ?? edgeAttrs.type ?? 'door').toLowerCase();
        const kind: FloorDoorKind = DOOR_KIND_SET.has(rawKind)
          ? (rawKind as FloorDoorKind)
          : 'door';

        connections.push({
          id: `c_${connSeq++}`,
          from: stmt.id,
          to: stmt.target,
          kind,
          dir: normalizeCardinal(edgeAttrs.dir),
          open: edgeAttrs.open,
          status: edgeAttrs.status,
          label: stmt.edgeLabel ?? edgeAttrs.label,
          attributes: edgeAttrs
        });
      } else if (stmt.arrow && stmt.target) {
        // 動線・視線矢印
        const edgeAttrs = extractAttributes(stmt.edgeAttrs);
        edges.push({
          id: `e_${edgeSeq++}`,
          from: stmt.id,
          to: stmt.target,
          arrow: stmt.arrow as RelationArrowKind,
          label: stmt.edgeLabel,
          type: edgeAttrs.type,
          color: edgeAttrs.color,
          attributes: edgeAttrs
        });
      } else {
        // 短縮人物宣言
        attachPerson(undefined, stmt.id, stmt.displayName, extractAttributes(stmt.attrs));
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
