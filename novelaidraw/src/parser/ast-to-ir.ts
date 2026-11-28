import { createDefaultCoreModule, createDefaultSharedCoreModule, EmptyFileSystem, inject, type LangiumCoreServices } from 'langium';
import type {
  DiagramMetadata,
  FamilyUnionIR,
  GraphIR,
  GroupNodeIR,
  MarriageKind,
  ParentChildKind,
  PersonNodeIR,
  RelationArrowKind,
  RelationEdgeIR
} from '../types';
import { extractFrontmatter } from './frontmatter';
import {
  isFamilyDiagram,
  isGroupDecl,
  isRelationDiagram,
  type AttributeBlock,
  type Diagram,
  type FamilyStatement,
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

/**
 * 人物ノード管理マップに対する登録・マージ用ヘルパー
 */
class NodeRegistry {
  private readonly map = new Map<string, PersonNodeIR>();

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
    }
  ): PersonNodeIR {
    const node = this.ensure(id);
    if (opts.name !== undefined) {
      node.name = opts.name;
    }
    if (opts.groupId !== undefined) {
      node.groupId = opts.groupId;
    }
    if (opts.attrs) {
      Object.assign(node.attributes, opts.attrs);
      if (opts.attrs.ruby !== undefined) node.ruby = opts.attrs.ruby;
      if (opts.attrs.role !== undefined) node.role = opts.attrs.role;
      if (opts.attrs.color !== undefined) node.color = opts.attrs.color;
      if (opts.attrs.status !== undefined) node.status = opts.attrs.status;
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
    throw new Error('ダイアグラム本体が空です。"relation" または "family" で開始してください。');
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

  throw new Error('未対応のダイアグラム種別です。"relation" または "family" を指定してください。');
}

function buildRelationIR(statements: RelationStatement[], metadata: DiagramMetadata): GraphIR {
  const registry = new NodeRegistry();
  const groups: GroupNodeIR[] = [];
  const groupMap = new Map<string, GroupNodeIR>();
  const edges: RelationEdgeIR[] = [];
  let edgeSeq = 1;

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
    unions: []
  };
}

function buildFamilyIR(
  statements: FamilyStatement[],
  metadata: DiagramMetadata
): GraphIR {
  const registry = new NodeRegistry();
  const unions: FamilyUnionIR[] = [];
  let unionSeq = 1;

  for (const stmt of statements) {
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
    unions
  };
}
