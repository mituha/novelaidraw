import { createDefaultCoreModule, createDefaultSharedCoreModule, EmptyFileSystem, inject, type LangiumCoreServices } from 'langium';
import type {
  CardinalDirection,
  CompassPosition,
  DiagramKind,
  DiagramMetadata,
  FamilyUnionIR,
  FloorConnectionIR,
  FloorDirection,
  FloorDoorKind,
  FloorExteriorDoorIR,
  FloorItemIR,
  FloorItemShape,
  FloorRoomIR,
  FloorRoomShape,
  FloorStairFlow,
  FloorWindowIR,
  GraphIR,
  GroupNodeIR,
  MapAreaIR,
  MapAreaTerrain,
  MapFeaturePathIR,
  MapIR,
  MapPlaceIR,
  MapPlaceSize,
  MapRouteIR,
  MapRouteKind,
  MarriageKind,
  NoteIR,
  NovelaidrawDiagnostic,
  PanelEdgeIR,
  PanelGroupIR,
  PanelIR,
  PanelNodeIR,
  PanelShape,
  ParentChildKind,
  PersonNodeIR,
  RadarAxisIR,
  RadarIR,
  RadarSeriesIR,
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
import { extractFrontmatter, normalizeFloorAlign, normalizeFloorRoute } from './frontmatter';
import { parseGeoNumber, parseLatLngString } from './map-geo';
import { parsePlotBody } from './plot-parser';
import { preprocessDsl } from './preprocess';
import {
  isDoorDecl,
  isFamilyDiagram,
  isFloorDiagram,
  isGroupDecl,
  isItemDecl,
  isMapDiagram,
  isMapGroupDecl,
  isMapPathDecl,
  isNoteDecl,
  isPanelDiagram,
  isPanelGroupDecl,
  isPersonDecl,
  isRadarDiagram,
  isRadarExplicitGroupDecl,
  isRelationDiagram,
  isRoomDecl,
  isWhoDecl,
  isWindowDecl,
  type AttributeBlock,
  type Diagram,
  type FamilyStatement,
  type FloorStatement,
  type MapStatement,
  type NoteDecl,
  type PanelStatement,
  type RadarAxisDecl,
  type RadarStatement,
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

type AttrContext = 'person' | 'edge' | 'group' | 'room' | 'door' | 'window' | 'item' | 'connection' | 'note';

const COMPASS_ALIAS_MAP: Record<string, CompassPosition> = {
  // 東西南北（地理方位）
  N: 'N', 北: 'N',
  NE: 'NE', 北東: 'NE',
  E: 'E', 東: 'E',
  SE: 'SE', 南東: 'SE',
  S: 'S', 南: 'S',
  SW: 'SW', 南西: 'SW',
  W: 'W', 西: 'W',
  NW: 'NW', 北西: 'NW',
  // 画面基準（TBLR / 上下左右）
  T: 'N', TOP: 'N', 上: 'N',
  B: 'S', BOTTOM: 'S', 下: 'S',
  L: 'W', LEFT: 'W', 左: 'W',
  R: 'E', RIGHT: 'E', 右: 'E',
  TL: 'NW', LT: 'NW', 'TOP-LEFT': 'NW', 左上: 'NW',
  TR: 'NE', RT: 'NE', 'TOP-RIGHT': 'NE', 右上: 'NE',
  BL: 'SW', LB: 'SW', 'BOTTOM-LEFT': 'SW', 左下: 'SW',
  BR: 'SE', RB: 'SE', 'BOTTOM-RIGHT': 'SE', 右下: 'SE',
  // 中央
  C: 'C', CENTER: 'C', M: 'C', MIDDLE: 'C', 中央: 'C', 中: 'C'
};
const FLOOR_DIRECTION_ALIAS_MAP: Record<string, FloorDirection> = {
  // 東西南北 16 方位
  N: 'N', 北: 'N',
  NNE: 'NNE', 北北東: 'NNE',
  NE: 'NE', 北東: 'NE',
  ENE: 'ENE', 東北東: 'ENE',
  E: 'E', 東: 'E',
  ESE: 'ESE', 東南東: 'ESE',
  SE: 'SE', 南東: 'SE',
  SSE: 'SSE', 南南東: 'SSE',
  S: 'S', 南: 'S',
  SSW: 'SSW', 南南西: 'SSW',
  SW: 'SW', 南西: 'SW',
  WSW: 'WSW', 西南西: 'WSW',
  W: 'W', 西: 'W',
  WNW: 'WNW', 西北西: 'WNW',
  NW: 'NW', 北西: 'NW',
  NNW: 'NNW', 北北西: 'NNW',
  // 画面基準（TBLR 16 方位）
  T: 'N', TOP: 'N', 上: 'N',
  TTR: 'NNE',
  TR: 'NE', RT: 'NE', 'TOP-RIGHT': 'NE', 右上: 'NE',
  TRR: 'ENE',
  R: 'E', RIGHT: 'E', 右: 'E',
  BRR: 'ESE',
  BR: 'SE', RB: 'SE', 'BOTTOM-RIGHT': 'SE', 右下: 'SE',
  BBR: 'SSE',
  B: 'S', BOTTOM: 'S', 下: 'S',
  BBL: 'SSW',
  BL: 'SW', LB: 'SW', 'BOTTOM-LEFT': 'SW', 左下: 'SW',
  BLL: 'WSW',
  L: 'W', LEFT: 'W', 左: 'W',
  TLL: 'WNW',
  TL: 'NW', LT: 'NW', 'TOP-LEFT': 'NW', 左上: 'NW',
  TTL: 'NNW'
};

function normalizeFloorDirection(val?: string): FloorDirection | undefined {
  if (!val) return undefined;
  const trimmed = val.trim();
  return FLOOR_DIRECTION_ALIAS_MAP[trimmed.toUpperCase()] ?? FLOOR_DIRECTION_ALIAS_MAP[trimmed];
}

const GEOGRAPHIC_COMPASS_SET = new Set<string>([
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
  '北', '北北東', '北東', '東北東', '東', '東南東', '南東', '南南東',
  '南', '南南西', '南西', '西南西', '西', '西北西', '北西', '北北西'
]);
const CARDINAL_SET = new Set<string>(['N', 'S', 'E', 'W']);

const ROOM_SHAPE_MAP: Record<string, FloorRoomShape> = {
  rect: 'rect', 長方形: 'rect', 四角: 'rect', 矩形: 'rect',
  circle: 'circle', 円: 'circle', 円形: 'circle', 丸: 'circle',
  stairs: 'stairs', 階段: 'stairs', 直階段: 'stairs',
  'stairs-u': 'stairs-u', 折り返し階段: 'stairs-u', 折返し階段: 'stairs-u', U字階段: 'stairs-u',
  'stairs-l': 'stairs-l', L字階段: 'stairs-l', かね折れ階段: 'stairs-l',
  spiral: 'spiral', 螺旋階段: 'spiral', らせん階段: 'spiral', 螺旋: 'spiral'
};

const STAIR_FLOW_EXPLICIT_MAP: Record<string, FloorStairFlow> = {
  up: 'up', u: 'up', 上り: 'up', 昇り: 'up', 上: 'up',
  down: 'down', d: 'down', 下り: 'down', 降り: 'down', 下: 'down'
};

const STAIR_FLOW_IMPLICIT_MAP: Record<string, FloorStairFlow> = {
  up: 'up', 上り: 'up', 昇り: 'up',
  down: 'down', 下り: 'down', 降り: 'down'
};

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
  mark: 'mark', 印: 'mark', マーカー: 'mark', バツ: 'mark', バッテン: 'mark', '×': 'mark',
  stairs: 'stairs', 階段: 'stairs', 直階段: 'stairs',
  'stairs-u': 'stairs-u', 折り返し階段: 'stairs-u', 折返し階段: 'stairs-u', U字階段: 'stairs-u',
  'stairs-l': 'stairs-l', L字階段: 'stairs-l', かね折れ階段: 'stairs-l',
  spiral: 'spiral', 螺旋階段: 'spiral', らせん階段: 'spiral', 螺旋: 'spiral',
  toilet: 'toilet', トイレ: 'toilet', 便器: 'toilet', wc: 'toilet',
  bath: 'bath', 風呂: 'bath', 浴室: 'bath', 浴槽: 'bath', バスタブ: 'bath',
  sink: 'sink', 洗面台: 'sink', 洗面: 'sink', 手洗い: 'sink',
  kitchen: 'kitchen', キッチン: 'kitchen', 台所: 'kitchen', 流し台: 'kitchen',
  washer: 'washer', 洗濯機: 'washer', 洗濯パン: 'washer',
  bed: 'bed', ベッド: 'bed', 寝台: 'bed',
  closet: 'closet', 収納: 'closet', クローゼット: 'closet', 押入: 'closet', 押入れ: 'closet',
  body: 'body', 死体: 'body', チョーク: 'body', 人型: 'body', 遺体: 'body', chalk: 'body',
  caution: 'caution', 立入禁止: 'caution', 立ち入り禁止: 'caution', 規制線: 'caution', 封鎖: 'caution', tape: 'caution',
  evidence: 'evidence', 証拠: 'evidence', 証拠品: 'evidence', 鑑識札: 'evidence', 番号札: 'evidence',
  blood: 'blood', 血痕: 'blood', 血だまり: 'blood', 血: 'blood',
  camera: 'camera', 監視カメラ: 'camera', 防犯カメラ: 'camera', カメラ: 'camera',
  footprint: 'footprint', 足跡: 'footprint', 靴跡: 'footprint'
};

const EDGE_TYPE_SET = new Set<string>(['love', 'rival', 'ally', 'family', 'hostile', 'trust']);

function isGeographicCompassRaw(raw?: string): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  return GEOGRAPHIC_COMPASS_SET.has(trimmed) || GEOGRAPHIC_COMPASS_SET.has(trimmed.toUpperCase());
}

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

function normalizeExplicitAttrValue(
  key: string,
  val: string,
  context: AttrContext,
  geoTracker?: { used: boolean }
): string {
  const lower = val.toLowerCase();
  switch (key) {
    case 'at':
    case 'dir':
    case 'wall':
      if (geoTracker && isGeographicCompassRaw(val)) {
        geoTracker.used = true;
      }
      return normalizeFloorDirection(val) ?? normalizeCompass(val) ?? val;
    case 'open': {
      const openMapped = OPEN_DIR_MAP[lower] ?? OPEN_DIR_MAP[val];
      if (openMapped) return openMapped;
      if (geoTracker && isGeographicCompassRaw(val)) {
        geoTracker.used = true;
      }
      return val;
    }
    case 'status':
      return STATUS_ALIAS_MAP[lower] ?? STATUS_ALIAS_MAP[val] ?? (val === '開放' ? 'open' : val);
    case 'shape':
      if (context === 'room') {
        return ROOM_SHAPE_MAP[lower] ?? ROOM_SHAPE_MAP[val] ?? val;
      }
      return ITEM_SHAPE_MAP[lower] ?? ITEM_SHAPE_MAP[val] ?? val;
    case 'kind':
      return DOOR_KIND_MAP[lower] ?? DOOR_KIND_MAP[val] ?? val;
    case 'flow':
      return STAIR_FLOW_EXPLICIT_MAP[lower] ?? STAIR_FLOW_EXPLICIT_MAP[val] ?? val;
    default:
      return val;
  }
}

/**
 * AttributeBlock AST ノードをキー・値マップへ変換する（キー省略時の値推論・日本語正規化を含む）
 */
function extractAttributes(
  block?: AttributeBlock,
  context: AttrContext = 'person',
  geoTracker?: { used: boolean }
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!block) return result;

  for (const entry of block.entries) {
    const val = normalizeAttrValue(entry.value);
    if (entry.key) {
      result[entry.key] = normalizeExplicitAttrValue(entry.key, val, context, geoTracker);
      continue;
    }

    const lower = val.toLowerCase();
    // 1. グリッドサイズ (例: 2x2, 0.5x2, 1x0.5)
    if (/^[0-9]+(\.[0-9]+)?x[0-9]+(\.[0-9]+)?$/i.test(val)) {
      result.size = val;
      continue;
    }
    // 2. 方位 (16方位 / N..C / 北..中央 / T..BR / 上..右下)
    const compass = normalizeCompass(val);
    const floorDir = normalizeFloorDirection(val);
    if (compass || floorDir) {
      if (geoTracker && isGeographicCompassRaw(val)) {
        geoTracker.used = true;
      }
      result[context === 'connection' || context === 'room' ? 'dir' : 'at'] =
        context === 'connection' || context === 'window' || context === 'door'
          ? (floorDir ?? compass!)
          : (compass ?? floorDir!);
      continue;
    }
    // 2b. 階段昇降方向 (up / down / 上り / 下り)
    if (context === 'room' || context === 'item') {
      const flowVal = STAIR_FLOW_IMPLICIT_MAP[lower] ?? STAIR_FLOW_IMPLICIT_MAP[val];
      if (flowVal) {
        result.flow = flowVal;
        continue;
      }
    }
    // 3. ドア開閉方向
    const openDir = OPEN_DIR_MAP[lower] ?? OPEN_DIR_MAP[val];
    if (openDir) {
      result.open = openDir;
      continue;
    }
    // 3b. 接続の廊下経路形状（キー省略時: [curved] / [ortho] / [straight] / [洞窟] 等）
    if (context === 'connection') {
      const routeMode = normalizeFloorRoute(val);
      if (routeMode) {
        result.route = routeMode;
        continue;
      }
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
    // 5. 部屋・家具シェイプ
    if (context === 'room') {
      const roomShapeVal = ROOM_SHAPE_MAP[lower] ?? ROOM_SHAPE_MAP[val];
      if (roomShapeVal) {
        result.shape = roomShapeVal;
        continue;
      }
    }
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
    } else if (context === 'connection' || context === 'door') {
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
  const match = raw.trim().match(/^([0-9]+(?:\.[0-9]+)?)x([0-9]+(?:\.[0-9]+)?)$/i);
  if (!match) return undefined;
  const rawW = parseFloat(match[1]);
  const rawH = parseFloat(match[2]);
  if (!Number.isFinite(rawW) || !Number.isFinite(rawH)) return undefined;
  // 0.5 刻みへ丸め（最小 0.5、最大 8）
  const w = Math.max(0.5, Math.min(8, Math.round(rawW * 2) / 2));
  const h = Math.max(0.5, Math.min(8, Math.round(rawH * 2) / 2));
  return { gridW: w, gridH: h };
}

function parseNoteDecl(
  stmt: NoteDecl,
  noteSeq: () => number,
  defaultRoomId?: string,
  resolveTarget?: (rawTarget: string) => string,
  geoTracker?: { used: boolean }
): NoteIR {
  const attrs = extractAttributes(stmt.attrs, 'note', geoTracker);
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

const PLAIN_ASCII_ID_RE = /^[0-9]*[A-Za-z_][A-Za-z0-9_]*$/;

interface DeclaredNames {
  explicitId?: string;
  displayName: string;
  aliases: string[];
  isFirstQuoted: boolean;
  isSingleToken: boolean;
}

/**
 * 宣言文の識別子・表示名・エイリアス列を判別する
 * - 先頭が引用符なしの半角英数字IDかつ2項目以上: (ID) 表示名 (エイリアス...)
 * - 先頭が引用符付き または 日本語・ルビ等を含む場合、または1項目のみ: 表示名 (エイリアス...)
 */
function resolveDeclaredNames(rawNames: string[]): DeclaredNames {
  if (rawNames.length === 0) {
    return { displayName: '', aliases: [], isFirstQuoted: false, isSingleToken: true };
  }
  const firstRaw = rawNames[0];
  const isFirstQuoted = firstRaw.startsWith('"') || firstRaw.startsWith('\'');
  const unquoted = rawNames.map((r) => normalizeAttrValue(r));

  if (!isFirstQuoted && PLAIN_ASCII_ID_RE.test(unquoted[0]) && unquoted.length >= 2) {
    return {
      explicitId: unquoted[0],
      displayName: unquoted[1],
      aliases: unquoted.slice(2),
      isFirstQuoted,
      isSingleToken: false
    };
  }

  return {
    explicitId: undefined,
    displayName: unquoted[0],
    aliases: unquoted.slice(1),
    isFirstQuoted,
    isSingleToken: unquoted.length === 1
  };
}

/**
 * 人物ノード管理マップに対する登録・ルビ除去名寄せ・エイリアス解決ヘルパー
 */
class NodeRegistry {
  private readonly map = new Map<string, PersonNodeIR>();
  private readonly byCanonical = new Map<string, string>();

  /**
   * 生のIDまたは引用符付き/ルビ付き文字列/エイリアスから既存の登録ID（未登録時はルビ除去ID）を解決する
   */
  resolveId(rawIdOrName: string): string {
    const unquoted = normalizeAttrValue(rawIdOrName);
    if (this.map.has(unquoted)) return unquoted;

    const byExactAlias = this.byCanonical.get(unquoted);
    if (byExactAlias) return byExactAlias;

    const stripped = stripNovelSyntax(unquoted);
    if (this.map.has(stripped)) return stripped;

    return this.byCanonical.get(stripped) ?? stripped;
  }

  has(idOrName: string): boolean {
    const resolved = this.resolveId(idOrName);
    return this.map.has(resolved);
  }

  get(id: string): PersonNodeIR | undefined {
    return this.map.get(id);
  }

  registerAliases(nodeId: string, aliases: string[]): void {
    const node = this.map.get(nodeId);
    if (!node || aliases.length === 0) return;

    const current = node.aliases ?? [];
    for (const alias of aliases) {
      if (!alias) continue;
      if (!current.includes(alias)) {
        current.push(alias);
      }
      this.byCanonical.set(alias, nodeId);
      const strippedAlias = stripNovelSyntax(alias);
      if (strippedAlias) {
        this.byCanonical.set(strippedAlias, nodeId);
      }
    }
    if (current.length > 0) {
      node.aliases = current;
    }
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
    } else if (!hasRubyOrBouten(existing.name) && hasRubyOrBouten(unquoted) && stripNovelSyntax(existing.name) === canonical) {
      // ルビなしの仮登録後に同一人物のルビ付き呼称が現れた場合は表示名をルビ付きに昇格
      existing.name = unquoted;
    }
    return existing;
  }

  private applyNodeOptions(
    node: PersonNodeIR,
    opts: {
      attrs?: Record<string, string>;
      groupId?: string;
      roomId?: string;
    }
  ): void {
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
      if (opts.attrs.overlap !== undefined) {
        const ov = opts.attrs.overlap.trim().toLowerCase();
        node.overlap = ov === 'true' || ov === 'yes' || ov === 'on' || ov === '1' || ov === 'はい';
      }
      if (opts.attrs.z !== undefined) {
        const zVal = Number(opts.attrs.z);
        if (Number.isFinite(zVal)) node.z = zVal;
      }
    }
  }

  registerDeclared(
    rawNames: string[],
    opts: {
      attrs?: Record<string, string>;
      groupId?: string;
      roomId?: string;
    }
  ): PersonNodeIR {
    const decl = resolveDeclaredNames(rawNames);
    if (decl.explicitId) {
      const id = decl.explicitId;
      let node = this.map.get(id);
      const canonical = stripNovelSyntax(decl.displayName);
      if (!node) {
        node = {
          id,
          name: decl.displayName,
          canonicalName: canonical,
          attributes: {}
        };
        this.map.set(id, node);
      } else {
        node.name = decl.displayName;
        node.canonicalName = canonical;
      }
      this.byCanonical.set(id, id);
      this.byCanonical.set(decl.displayName, id);
      this.byCanonical.set(canonical, id);
      this.registerAliases(id, decl.aliases);
      this.applyNodeOptions(node, opts);
      return node;
    }

    // パターンB: 表示名始まり または 1項目宣言
    if (decl.isSingleToken && this.has(decl.displayName)) {
      // 既出ノードに対する属性追記等。元の表示名・ルビを壊さずに属性更新（同一名でのルビ昇格のみ許可）
      const node = this.ensure(decl.displayName);
      this.applyNodeOptions(node, opts);
      return node;
    }

    const node = this.upsert(decl.displayName, {
      name: decl.displayName,
      ...opts
    });
    this.byCanonical.set(decl.displayName, node.id);
    this.registerAliases(node.id, decl.aliases);
    return node;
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
    this.applyNodeOptions(node, opts);
    return node;
  }

  toArray(): PersonNodeIR[] {
    return Array.from(this.map.values());
  }
}

const DIAGRAM_KIND_RE = /^(relation|family|floor|plot|map|panel|radar)(?![a-zA-Z0-9_])/;

/**
 * コメントや空行を除いた DSL 本体の先頭ステートメントが図種宣言か判定する
 */
function findFirstNonCommentLine(body: string): { text: string; offsetLines: number } | undefined {
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const stripped = lines[i].replace(/\/\/[^\n\r]*/g, '').trim();
    if (stripped.length > 0) {
      return { text: stripped, offsetLines: i };
    }
  }
  return undefined;
}

/**
 * 本文先頭の図種キーワード行を抽出する
 */
function extractLeadingBodyKind(
  firstStmt: { text: string; offsetLines: number } | undefined
): { kind: DiagramKind; offsetLines: number } | undefined {
  if (!firstStmt) return undefined;
  const match = firstStmt.text.match(DIAGRAM_KIND_RE);
  if (!match) return undefined;
  return {
    kind: match[1] as DiagramKind,
    offsetLines: firstStmt.offsetLines
  };
}

/**
 * 本文指定行の先頭図種キーワードだけを別図種へ置換する（行数は維持）
 */
function replaceLeadingBodyKind(body: string, offsetLines: number, nextKind: DiagramKind): string {
  const lines = body.split('\n');
  if (offsetLines < 0 || offsetLines >= lines.length) return body;
  lines[offsetLines] = lines[offsetLines].replace(
    /^(\s*)(?:relation|family|floor|plot|map|panel|radar)(?![a-zA-Z0-9_])/,
    `$1${nextKind}`
  );
  return lines.join('\n');
}

/**
 * フロントマター抽出＋パーサー解析（plot は専用 Pure TS、他は Langium）を実行し、構造化診断情報を返す
 */
function analyzeNovelaidraw(
  input: string,
  sharedEntities?: PersonNodeIR[],
  overrideType?: DiagramKind
): {
  metadata?: DiagramMetadata;
  ast?: Diagram;
  plotIR?: GraphIR;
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
          'ダイアグラム本体が空です。"relation"、"family"、"floor"、"plot"、"map"、"panel"、または "radar" で開始してください。',
          '本文先頭に図種を記述するか、フロントマターに "type: relation" のように指定して本体を記述してください。'
        )
      ]
    };
  }

  const firstStmt = findFirstNonCommentLine(body);
  const bodyKindInfo = extractLeadingBodyKind(firstStmt);

  // 上位オプション未指定時に、フロントマター type と本文先頭図種キーワードが不整合ならエラー報告（案B）
  if (!overrideType && metadata.type && bodyKindInfo && metadata.type !== bodyKindInfo.kind) {
    const mismatchLine = bodyStartLine + bodyKindInfo.offsetLines;
    return {
      metadata,
      diagnostics: [
        createDiagnostic(
          input,
          'parser',
          mismatchLine,
          1,
          `フロントマターの図種 "${metadata.type}" と本文先頭の図種宣言 "${bodyKindInfo.kind}" が一致しません。`,
          `フロントマターの "type: ${metadata.type}" と本文先頭の図種宣言を揃えるか、どちらか一方のみを記述してください。`
        )
      ]
    };
  }

  const effectiveKind: DiagramKind | undefined =
    overrideType ?? metadata.type ?? bodyKindInfo?.kind;

  if (effectiveKind === 'plot') {
    const effectivePlotBody =
      overrideType === 'plot' && bodyKindInfo && bodyKindInfo.kind !== 'plot'
        ? replaceLeadingBodyKind(body, bodyKindInfo.offsetLines, 'plot')
        : body;
    const allowImplicitHeader = Boolean(overrideType ?? metadata.type);
    const { ir, diagnostics } = parsePlotBody(
      effectivePlotBody,
      metadata,
      bodyStartLine,
      input,
      sharedEntities,
      allowImplicitHeader
    );
    return {
      metadata,
      plotIR: ir ?? undefined,
      diagnostics
    };
  }

  const missingDiagramKind = !effectiveKind && firstStmt !== undefined;

  let effectiveBody = body;
  let injectedHeaderLines = 0;
  if (overrideType && bodyKindInfo && overrideType !== bodyKindInfo.kind) {
    effectiveBody = replaceLeadingBodyKind(body, bodyKindInfo.offsetLines, overrideType);
  } else if (!bodyKindInfo && effectiveKind) {
    injectedHeaderLines = 1;
  }

  const services = getParserServices();
  const preprocessedBody = preprocessDsl(effectiveBody);
  const parseTarget =
    injectedHeaderLines > 0 && effectiveKind
      ? `${effectiveKind};\n${preprocessedBody}`
      : preprocessedBody;
  const parseResult = services.parser.LangiumParser.parse<Diagram>(parseTarget);
  const diagnostics: NovelaidrawDiagnostic[] = [];
  const seenPos = new Set<string>();

  for (const err of parseResult.lexerErrors) {
    const adjustedRawLine = Math.max(1, (err.line ?? 1) - injectedHeaderLines);
    const line = adjustedRawLine + bodyStartLine - 1;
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
    const adjustedRawLine = Math.max(1, rawLine - injectedHeaderLines);
    const line = adjustedRawLine + bodyStartLine - 1;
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

  if (isRadarDiagram(parseResult.value)) {
    const radarCheck = validateRadarAst(parseResult.value.statements, input, bodyStartLine);
    if (radarCheck.length > 0) {
      return { metadata, ast: parseResult.value, diagnostics: radarCheck };
    }
  }

  return { metadata, ast: parseResult.value, diagnostics: [] };
}

/**
 * novelaidraw DSL テキストの構文検証のみを実行し、構造化診断情報配列を返す
 */
export function validateNovelaidraw(
  input: string,
  overrideType?: DiagramKind
): NovelaidrawDiagnostic[] {
  return analyzeNovelaidraw(input, undefined, overrideType).diagnostics;
}

/**
 * novelaidraw DSL テキストを構文解析し、Graph IR (中間表現) を構築する
 */
export function parseNovelaidraw(
  input: string,
  sharedEntities?: PersonNodeIR[],
  overrideType?: DiagramKind
): GraphIR {
  const { metadata, ast, plotIR, diagnostics } = analyzeNovelaidraw(
    input,
    sharedEntities,
    overrideType
  );
  if (diagnostics.length > 0) {
    throw new NovelaidrawError(diagnostics);
  }
  if (plotIR) {
    return plotIR;
  }
  if (!metadata || !ast) {
    throw new NovelaidrawError([
      createDiagnostic(
        input,
        'parser',
        1,
        1,
        '未対応のダイアグラム種別です。"relation"、"family"、"floor"、"plot"、"map"、"panel"、または "radar" を指定してください。'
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
  if (isMapDiagram(ast)) {
    return buildMapIR(ast.statements, metadata);
  }
  if (isPanelDiagram(ast)) {
    return buildPanelIR(ast.statements, metadata);
  }
  if (isRadarDiagram(ast)) {
    return buildRadarIR(ast.statements, metadata);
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

  // 第1パス：グループ・人物宣言・エイリアスを先にすべて登録（宣言順非依存の名寄せ）
  const walkDeclarations = (stmts: RelationStatement[], currentGroupId?: string) => {
    for (const stmt of stmts) {
      if (isGroupDecl(stmt)) {
        const decl = resolveDeclaredNames(stmt.names);
        const rawId = decl.explicitId ?? decl.displayName;
        const groupId = stripNovelSyntax(rawId);
        const attrs = extractAttributes(stmt.attrs, 'group');
        const label = decl.explicitId
          ? decl.displayName
          : (attrs.label ?? decl.displayName);

        let group = groupMap.get(groupId);
        if (!group) {
          group = {
            id: groupId,
            label,
            aliases: decl.aliases.length > 0 ? [...decl.aliases] : undefined,
            color: attrs.color,
            nodeIds: []
          };
          groupMap.set(groupId, group);
          groups.push(group);
        } else {
          if (decl.explicitId || decl.aliases.length > 0 || attrs.label !== undefined) {
            group.label = label;
          }
          if (attrs.color !== undefined) group.color = attrs.color;
          if (decl.aliases.length > 0) {
            const merged = new Set([...(group.aliases ?? []), ...decl.aliases]);
            group.aliases = Array.from(merged);
          }
        }
        walkDeclarations(stmt.statements, groupId);
      } else if (isWhoDecl(stmt) || (!isNoteDecl(stmt) && !stmt.arrow)) {
        const attrs = extractAttributes(stmt.attrs, 'person');
        const node = registry.registerDeclared(stmt.names, {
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
  };

  // 第2パス：関係矢印（エッジ）および注釈（note）を登録済みエイリアスを用いて解決
  const walkRelationsAndNotes = (stmts: RelationStatement[]) => {
    for (const stmt of stmts) {
      if (isGroupDecl(stmt)) {
        walkRelationsAndNotes(stmt.statements);
      } else if (isNoteDecl(stmt)) {
        notes.push(parseNoteDecl(stmt, () => noteSeq++, undefined, (t) => registry.resolveId(t)));
      } else if (!isWhoDecl(stmt) && stmt.arrow && stmt.target) {
        const fromNode = registry.ensure(stmt.names[0]);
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
      }
    }
  };

  walkDeclarations(statements, undefined);
  walkRelationsAndNotes(statements);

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

  // 第1パス：人物宣言とエイリアスを先に登録
  for (const stmt of statements) {
    if (isNoteDecl(stmt)) continue;
    if (isWhoDecl(stmt) || (!stmt.marriage && !stmt.childOp)) {
      const attrs = extractAttributes(stmt.attrs, 'person');
      registry.registerDeclared(stmt.names, { attrs });
    }
  }

  // 第2パス：婚姻・親子関係・注釈を解決
  for (const stmt of statements) {
    if (isNoteDecl(stmt)) {
      notes.push(parseNoteDecl(stmt, () => noteSeq++, undefined, (t) => registry.resolveId(t)));
      continue;
    }
    if (isWhoDecl(stmt)) continue;

    if (stmt.marriage && stmt.partner) {
      const p1 = registry.ensure(stmt.names[0]).id;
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
      const p1 = registry.ensure(stmt.names[0]).id;
      const children = stmt.children.map((c) => registry.ensure(c).id);
      unions.push({
        id: `u_${unionSeq++}`,
        partners: [p1],
        childKind: stmt.childOp as ParentChildKind,
        children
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
  let doorSeq = 1;
  let itemAutoSeq = 1;
  let connSeq = 1;
  let edgeSeq = 1;
  let noteSeq = 1;
  const geoTracker = { used: false };

  const resolveRoomId = (rawIdOrName: string): string => {
    const unquoted = normalizeAttrValue(rawIdOrName);
    if (roomMap.has(unquoted)) return unquoted;
    const byExact = roomByCanonical.get(unquoted);
    if (byExact) return byExact;
    const stripped = stripNovelSyntax(unquoted);
    if (roomMap.has(stripped)) return stripped;
    return roomByCanonical.get(stripped) ?? stripped;
  };

  const resolveFloorTargetId = (rawTarget: string): string => {
    const unquoted = normalizeAttrValue(rawTarget);
    const stripped = stripNovelSyntax(unquoted);
    if (registry.has(unquoted)) return registry.resolveId(unquoted);
    if (roomMap.has(stripped) || roomByCanonical.has(unquoted) || roomByCanonical.has(stripped)) {
      return resolveRoomId(unquoted);
    }
    if (itemIds.has(stripped) || itemByCanonical.has(unquoted) || itemByCanonical.has(stripped)) {
      return itemByCanonical.get(unquoted) ?? itemByCanonical.get(stripped) ?? stripped;
    }
    return registry.resolveId(unquoted);
  };

  const ensureRoom = (
    rawId: string,
    label?: string,
    attrs?: Record<string, string>,
    aliases?: string[]
  ): FloorRoomIR => {
    const unquotedRaw = normalizeAttrValue(rawId);
    const id = resolveRoomId(unquotedRaw);
    let room = roomMap.get(id);
    if (!room) {
      room = {
        id,
        label: label ?? attrs?.label ?? (unquotedRaw !== id ? unquotedRaw : id),
        aliases: aliases && aliases.length > 0 ? [...aliases] : undefined,
        gridW: 2,
        gridH: 2,
        windows: [],
        doors: [],
        items: [],
        personIds: [],
        attributes: {}
      };
      roomMap.set(id, room);
      roomByCanonical.set(unquotedRaw, id);
      roomByCanonical.set(stripNovelSyntax(id), id);
      rooms.push(room);
    } else {
      if (label !== undefined) {
        room.label = label;
      } else if (attrs?.label !== undefined) {
        room.label = attrs.label;
      } else if (!hasRubyOrBouten(room.label) && hasRubyOrBouten(unquotedRaw)) {
        room.label = unquotedRaw;
      }
      if (aliases && aliases.length > 0) {
        const merged = new Set([...(room.aliases ?? []), ...aliases]);
        room.aliases = Array.from(merged);
      }
    }

    if (room.label) {
      roomByCanonical.set(room.label, id);
      roomByCanonical.set(stripNovelSyntax(room.label), id);
    }
    if (aliases) {
      for (const alias of aliases) {
        if (!alias) continue;
        roomByCanonical.set(alias, id);
        roomByCanonical.set(stripNovelSyntax(alias), id);
      }
    }

    if (attrs) {
      Object.assign(room.attributes, attrs);
      if (attrs.color !== undefined) room.color = attrs.color;
      if (attrs.shape !== undefined) {
        const mappedRoomShape = ROOM_SHAPE_MAP[attrs.shape.toLowerCase()] ?? ROOM_SHAPE_MAP[attrs.shape];
        if (mappedRoomShape) room.shape = mappedRoomShape;
      }
      if (attrs.dir !== undefined) {
        const roomDir = normalizeCardinal(attrs.dir);
        if (roomDir) room.dir = roomDir;
      }
      if (attrs.flow !== undefined) {
        const roomFlow = STAIR_FLOW_EXPLICIT_MAP[attrs.flow.toLowerCase()] ?? STAIR_FLOW_EXPLICIT_MAP[attrs.flow];
        if (roomFlow) room.flow = roomFlow;
      }
      const rawRoomAlign = attrs.align ?? attrs.alignment ?? attrs.placement ?? attrs['配置'] ?? attrs['揃え'];
      if (rawRoomAlign !== undefined) {
        const mappedAlign = normalizeFloorAlign(rawRoomAlign);
        if (mappedAlign) room.align = mappedAlign;
      }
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
    rawNames: string[],
    attrs: Record<string, string>
  ) => {
    const targetRoomId = attrs.in ?? roomId;
    if (!targetRoomId) return;
    const room = ensureRoom(targetRoomId);
    const explicitWall = normalizeFloorDirection(attrs.at ?? attrs.wall);
    const wall: FloorDirection = explicitWall ?? 'N';

    let winId: string | undefined;
    let finalLabel: string | undefined = attrs.label;
    let aliases: string[] = [];

    if (rawNames.length > 0) {
      const decl = resolveDeclaredNames(rawNames);
      if (decl.explicitId) {
        winId = decl.explicitId;
        finalLabel = decl.displayName;
        aliases = decl.aliases;
      } else if (decl.isFirstQuoted && decl.isSingleToken) {
        // 引用符付き単独名（window "北窓"）はラベルとして扱い、ID は自動採番する
        winId = undefined;
        finalLabel = decl.displayName;
      } else {
        winId = stripNovelSyntax(decl.displayName);
        finalLabel = attrs.label ?? decl.displayName;
        aliases = decl.aliases;
      }
    }

    const win: FloorWindowIR = {
      id: winId ?? `win_${windowSeq++}`,
      roomId: room.id,
      label: finalLabel,
      aliases: aliases.length > 0 ? aliases : undefined,
      wall,
      explicitWall: Boolean(explicitWall),
      status: attrs.status,
      attributes: attrs
    };
    room.windows.push(win);
  };

  const attachExteriorDoor = (
    roomId: string | undefined,
    rawNames: string[],
    attrs: Record<string, string>
  ) => {
    const targetRoomId = attrs.in ?? roomId;
    if (!targetRoomId) return;
    const room = ensureRoom(targetRoomId);
    const explicitWall = normalizeFloorDirection(attrs.at ?? attrs.wall ?? attrs.dir);
    const wall: FloorDirection = explicitWall ?? 'S';

    let doorId: string | undefined;
    let finalLabel: string | undefined = attrs.label;
    let aliases: string[] = [];

    if (rawNames.length > 0) {
      const decl = resolveDeclaredNames(rawNames);
      if (decl.explicitId) {
        doorId = decl.explicitId;
        finalLabel = decl.displayName;
        aliases = decl.aliases;
      } else if (decl.isFirstQuoted && decl.isSingleToken) {
        doorId = undefined;
        finalLabel = decl.displayName;
      } else {
        doorId = stripNovelSyntax(decl.displayName);
        finalLabel = attrs.label ?? decl.displayName;
        aliases = decl.aliases;
      }
    }

    const rawKind = attrs.kind ?? attrs.type;
    const kind: FloorDoorKind =
      (rawKind ? (DOOR_KIND_MAP[rawKind.toLowerCase()] ?? DOOR_KIND_MAP[rawKind]) : undefined) ?? 'door';

    const door: FloorExteriorDoorIR = {
      id: doorId ?? `ext_door_${doorSeq++}`,
      roomId: room.id,
      label: finalLabel,
      aliases: aliases.length > 0 ? aliases : undefined,
      wall,
      explicitWall: Boolean(explicitWall),
      kind,
      open: attrs.open,
      status: attrs.status,
      attributes: attrs
    };
    if (!room.doors) room.doors = [];
    room.doors.push(door);
  };

  const attachItem = (
    roomId: string | undefined,
    rawNames: string[],
    attrs: Record<string, string>
  ) => {
    const targetRoomId = attrs.in ?? roomId;
    if (!targetRoomId || rawNames.length === 0) return;
    const room = ensureRoom(targetRoomId);
    const decl = resolveDeclaredNames(rawNames);
    const rawId = decl.explicitId ?? decl.displayName;
    const strippedId = stripNovelSyntax(rawId);
    const id = strippedId.length > 0 ? strippedId : `item_${itemAutoSeq++}`;
    const finalLabel = decl.explicitId
      ? decl.displayName
      : (attrs.label ?? decl.displayName);

    const rawShape = (attrs.shape ?? 'rect').toLowerCase();
    const mappedShape = ITEM_SHAPE_MAP[rawShape] ?? ITEM_SHAPE_MAP[attrs.shape ?? ''];
    const shape: FloorItemShape = mappedShape ?? 'rect';

    const rawOverlap = attrs.overlap?.trim().toLowerCase();
    const overlap =
      rawOverlap === 'true' || rawOverlap === 'yes' || rawOverlap === 'on' || rawOverlap === '1' || rawOverlap === 'はい'
        ? true
        : undefined;
    const rawZ = attrs.z !== undefined ? Number(attrs.z) : NaN;
    const z = Number.isFinite(rawZ) ? rawZ : undefined;

    const item: FloorItemIR = {
      id,
      roomId: room.id,
      label: finalLabel,
      aliases: decl.aliases.length > 0 ? decl.aliases : undefined,
      shape,
      at: normalizeCompass(attrs.at),
      dir: normalizeCompass(attrs.dir),
      flow: attrs.flow
        ? (STAIR_FLOW_EXPLICIT_MAP[attrs.flow.toLowerCase()] ?? STAIR_FLOW_EXPLICIT_MAP[attrs.flow])
        : undefined,
      overlap,
      z,
      color: attrs.color,
      attributes: attrs
    };
    itemIds.add(id);
    itemByCanonical.set(id, id);
    if (finalLabel.length > 0) {
      itemByCanonical.set(finalLabel, id);
      itemByCanonical.set(stripNovelSyntax(finalLabel), id);
    }
    for (const alias of decl.aliases) {
      if (!alias) continue;
      itemByCanonical.set(alias, id);
      itemByCanonical.set(stripNovelSyntax(alias), id);
    }
    room.items.push(item);
  };

  const attachPerson = (
    roomId: string | undefined,
    rawNames: string[],
    attrs: Record<string, string>
  ) => {
    const rawTargetRoom = attrs.in ?? roomId;
    const resolvedRoomId = rawTargetRoom ? resolveRoomId(rawTargetRoom) : undefined;
    const node = registry.registerDeclared(rawNames, {
      attrs,
      roomId: resolvedRoomId
    });
    const effectiveRoomId = node.roomId ? resolveRoomId(node.roomId) : resolvedRoomId;
    if (effectiveRoomId) {
      node.roomId = effectiveRoomId;
      const room = ensureRoom(effectiveRoomId);
      if (!room.personIds.includes(node.id)) {
        room.personIds.push(node.id);
      }
    }
  };

  // 第1パス（前半）：すべての room 宣言とエイリアスを先に登録（他要素の in: 解決のため）
  for (const stmt of statements) {
    if (!isRoomDecl(stmt)) continue;
    const attrs = extractAttributes(stmt.attrs, 'room', geoTracker);
    const decl = resolveDeclaredNames(stmt.names);
    const rawRoomId = decl.explicitId ?? decl.displayName;
    const roomLabel = decl.explicitId
      ? decl.displayName
      : (attrs.label ?? decl.displayName);
    ensureRoom(rawRoomId, roomLabel, attrs, decl.aliases);
  }

  // 第1パス（後半）：室内要素・トップレベル要素・人物宣言を順番に登録
  for (const stmt of statements) {
    if (isRoomDecl(stmt)) {
      const decl = resolveDeclaredNames(stmt.names);
      const roomId = resolveRoomId(decl.explicitId ?? decl.displayName);
      for (const inner of stmt.statements) {
        if (isDoorDecl(inner)) {
          attachExteriorDoor(roomId, inner.names, extractAttributes(inner.attrs, 'door', geoTracker));
        } else if (isWindowDecl(inner)) {
          attachWindow(roomId, inner.names, extractAttributes(inner.attrs, 'window', geoTracker));
        } else if (isItemDecl(inner)) {
          attachItem(roomId, inner.names, extractAttributes(inner.attrs, 'item', geoTracker));
        } else if (isPersonDecl(inner)) {
          attachPerson(roomId, inner.names, extractAttributes(inner.attrs, 'person', geoTracker));
        }
      }
    } else if (isDoorDecl(stmt)) {
      attachExteriorDoor(undefined, stmt.names, extractAttributes(stmt.attrs, 'door', geoTracker));
    } else if (isWindowDecl(stmt)) {
      attachWindow(undefined, stmt.names, extractAttributes(stmt.attrs, 'window', geoTracker));
    } else if (isItemDecl(stmt)) {
      attachItem(undefined, stmt.names, extractAttributes(stmt.attrs, 'item', geoTracker));
    } else if (isPersonDecl(stmt)) {
      attachPerson(undefined, stmt.names, extractAttributes(stmt.attrs, 'person', geoTracker));
    } else if (!isNoteDecl(stmt) && !stmt.target && !stmt.arrow) {
      // 短縮人物宣言
      attachPerson(undefined, stmt.names, extractAttributes(stmt.attrs, 'person', geoTracker));
    }
  }

  // 第2パス：吹き出し（note）・部屋接続（--）・人物動線（--> 等）を解決
  for (const stmt of statements) {
    if (isRoomDecl(stmt)) {
      const decl = resolveDeclaredNames(stmt.names);
      const roomId = resolveRoomId(decl.explicitId ?? decl.displayName);
      for (const inner of stmt.statements) {
        if (isNoteDecl(inner)) {
          const note = parseNoteDecl(inner, () => noteSeq++, roomId, resolveFloorTargetId, geoTracker);
          if (note.roomId) note.roomId = resolveRoomId(note.roomId);
          notes.push(note);
        }
      }
    } else if (isNoteDecl(stmt)) {
      const note = parseNoteDecl(stmt, () => noteSeq++, undefined, resolveFloorTargetId, geoTracker);
      if (note.roomId) {
        note.roomId = resolveRoomId(note.roomId);
      } else if (note.targetId) {
        const targetPerson = registry.get(note.targetId);
        if (targetPerson?.roomId) {
          note.roomId = targetPerson.roomId;
        } else {
          const itemRoom = rooms.find((r) => r.items.some((it) => it.id === note.targetId));
          if (itemRoom) note.roomId = itemRoom.id;
        }
      }
      notes.push(note);
    } else if (!isDoorDecl(stmt) && !isWindowDecl(stmt) && !isItemDecl(stmt) && !isPersonDecl(stmt)) {
      if (stmt.target && !stmt.arrow) {
        // 部屋同士の接続 (--): hall -- study : door [dir: N, open: in-left, status: locked]
        const edgeAttrs = extractAttributes(stmt.edgeAttrs, 'connection', geoTracker);
        const fromRoom = ensureRoom(stmt.names[0]);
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

        // open 属性の拡張解決（部屋ID/名前・方向指定を in/out または N/S/E/W へ正規化）
        let resolvedOpen = edgeAttrs.open;
        if (resolvedOpen && !OPEN_DIR_MAP[resolvedOpen.toLowerCase()] && !OPEN_DIR_MAP[resolvedOpen]) {
          const openRoomId = resolveRoomId(resolvedOpen);
          if (openRoomId === fromRoom.id) {
            resolvedOpen = 'out';
          } else if (openRoomId === toRoom.id) {
            resolvedOpen = 'in';
          } else {
            const openDirCardinal = normalizeCardinal(resolvedOpen);
            if (openDirCardinal) {
              resolvedOpen = openDirCardinal;
            }
          }
        }

        const rawEdgeLabel = stmt.edgeLabel !== undefined ? normalizeAttrValue(stmt.edgeLabel) : undefined;
        const rawRoute = edgeAttrs.route ?? edgeAttrs.curve ?? edgeAttrs.corridor ?? edgeAttrs['廊下'] ?? edgeAttrs['経路'];
        const connRoute = rawRoute ? normalizeFloorRoute(rawRoute) : undefined;
        const connDistance = edgeAttrs.distance ?? edgeAttrs.length ?? edgeAttrs['距離'] ?? edgeAttrs['長さ'];
        connections.push({
          id: `c_${connSeq++}`,
          from: fromRoom.id,
          to: toRoom.id,
          kind,
          dir: normalizeFloorDirection(edgeAttrs.dir),
          distance: connDistance,
          route: connRoute,
          open: resolvedOpen,
          status: edgeAttrs.status,
          label: rawEdgeLabel ?? edgeAttrs.label ?? fallbackConnLabel,
          attributes: edgeAttrs
        });
      } else if (stmt.arrow && stmt.target) {
        // 動線・視線矢印
        const edgeAttrs = extractAttributes(stmt.edgeAttrs, 'edge', geoTracker);
        const fromId = resolveFloorTargetId(stmt.names[0]);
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

  // size 未指定の部屋は室内要素数（重ね描き要素は床面積を消費しないため除外）に応じて最低限の大きさを確保
  for (const room of rooms) {
    if (explicitSizeRooms.has(room.id)) continue;
    const itemCount = room.items.filter((it) => !it.overlap).length;
    const personCount = room.personIds.filter((pid) => !registry.get(pid)?.overlap).length;
    const count = itemCount + personCount;
    if (count >= 6) {
      room.gridW = 3;
      room.gridH = 3;
    } else if (count >= 3) {
      room.gridW = 3;
      room.gridH = 2;
    }
  }

  // 方位コンパスの表示可否を決定（auto 時は東西南北表記の使用有無で自動判定）
  const showCompass =
    metadata.compass === true
      ? true
      : metadata.compass === false
        ? false
        : geoTracker.used;

  return {
    kind: 'floor',
    metadata,
    nodes: registry.toArray(),
    groups: [],
    edges,
    unions: [],
    rooms,
    connections,
    notes,
    showCompass
  };
}

const MAP_ROUTE_KIND_MAP: Record<string, MapRouteKind> = {
  road: 'road',
  '街道': 'road',
  '道': 'road',
  '道路': 'road',
  highway: 'highway',
  main: 'highway',
  '大街道': 'highway',
  '幹線': 'highway',
  '本線': 'highway',
  path: 'path',
  trail: 'path',
  '小道': 'path',
  '獣道': 'path',
  '山道': 'path',
  river: 'river',
  stream: 'river',
  '川': 'river',
  '河': 'river',
  '大河': 'river',
  '河川': 'river',
  sea: 'sea',
  route: 'sea',
  ship: 'sea',
  '航路': 'sea',
  '海路': 'sea',
  border: 'border',
  boundary: 'border',
  '国境': 'border',
  '境界': 'border',
  mountain: 'mountain',
  range: 'mountain',
  ridge: 'mountain',
  '山脈': 'mountain',
  '連峰': 'mountain',
  coast: 'coast',
  coastline: 'coast',
  '海岸': 'coast',
  '海岸線': 'coast'
};

const MAP_AREA_TERRAIN_MAP: Record<string, MapAreaTerrain> = {
  forest: 'forest',
  woods: 'forest',
  '森': 'forest',
  '森林': 'forest',
  '樹海': 'forest',
  mountain: 'mountain',
  mountains: 'mountain',
  '山': 'mountain',
  '山岳': 'mountain',
  '山地': 'mountain',
  highland: 'highland',
  plateau: 'highland',
  '高原': 'highland',
  '高地': 'highland',
  lake: 'lake',
  pond: 'lake',
  '湖': 'lake',
  '湖沼': 'lake',
  sea: 'sea',
  ocean: 'sea',
  bay: 'sea',
  water: 'sea',
  '海': 'sea',
  '海洋': 'sea',
  '湾': 'sea',
  desert: 'desert',
  wasteland: 'desert',
  '砂漠': 'desert',
  '荒野': 'desert',
  plain: 'plain',
  plains: 'plain',
  grassland: 'plain',
  '平原': 'plain',
  '草原': 'plain',
  island: 'island',
  '島': 'island',
  '諸島': 'island',
  territory: 'territory',
  kingdom: 'territory',
  empire: 'territory',
  region: 'territory',
  '領土': 'territory',
  '王国': 'territory',
  '帝国': 'territory',
  '地方': 'territory'
};

const MAP_PLACE_SIZE_MAP: Record<string, MapPlaceSize> = {
  large: 'large',
  major: 'large',
  big: 'large',
  lg: 'large',
  '大': 'large',
  medium: 'medium',
  normal: 'medium',
  md: 'medium',
  '中': 'medium',
  small: 'small',
  minor: 'small',
  sm: 'small',
  '小': 'small'
};

function resolveMapRouteKind(raw?: string): MapRouteKind | undefined {
  if (!raw) return undefined;
  return MAP_ROUTE_KIND_MAP[raw.trim().toLowerCase()] ?? MAP_ROUTE_KIND_MAP[raw.trim()];
}

function resolveMapAreaTerrain(raw?: string): MapAreaTerrain {
  if (!raw) return 'default';
  return MAP_AREA_TERRAIN_MAP[raw.trim().toLowerCase()] ?? MAP_AREA_TERRAIN_MAP[raw.trim()] ?? 'default';
}

function resolveMapPlaceSize(raw?: string): MapPlaceSize {
  if (!raw) return 'medium';
  return MAP_PLACE_SIZE_MAP[raw.trim().toLowerCase()] ?? MAP_PLACE_SIZE_MAP[raw.trim()] ?? 'medium';
}

function splitTargetList(raw: string): string[] {
  return raw
    .split(/[,、，\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function buildMapIR(statements: MapStatement[], metadata: DiagramMetadata): GraphIR {
  const places: MapPlaceIR[] = [];
  const placeMap = new Map<string, MapPlaceIR>();
  const placeByCanonical = new Map<string, string>();
  const areas: MapAreaIR[] = [];
  const areaMap = new Map<string, MapAreaIR>();
  const areaByCanonical = new Map<string, string>();
  const routes: MapRouteIR[] = [];
  const featurePaths: MapFeaturePathIR[] = [];
  const notes: NoteIR[] = [];

  let routeSeq = 1;
  let pathSeq = 1;
  let noteSeq = 1;

  const resolvePlaceId = (rawIdOrName: string): string => {
    const unquoted = normalizeAttrValue(rawIdOrName);
    if (placeMap.has(unquoted)) return unquoted;
    const byExact = placeByCanonical.get(unquoted);
    if (byExact) return byExact;
    const stripped = stripNovelSyntax(unquoted);
    if (placeMap.has(stripped)) return stripped;
    return placeByCanonical.get(stripped) ?? stripped;
  };

  const resolveAreaId = (rawIdOrName: string): string | undefined => {
    const unquoted = normalizeAttrValue(rawIdOrName);
    if (areaMap.has(unquoted)) return unquoted;
    const byExact = areaByCanonical.get(unquoted);
    if (byExact) return byExact;
    const stripped = stripNovelSyntax(unquoted);
    if (areaMap.has(stripped)) return stripped;
    return areaByCanonical.get(stripped);
  };

  const resolveMapTargetId = (rawTarget: string): string => {
    const unquoted = normalizeAttrValue(rawTarget);
    const stripped = stripNovelSyntax(unquoted);
    if (placeMap.has(unquoted) || placeByCanonical.has(unquoted) || placeByCanonical.has(stripped)) {
      return resolvePlaceId(unquoted);
    }
    const areaId = resolveAreaId(unquoted);
    if (areaId) return areaId;
    return resolvePlaceId(unquoted);
  };

  const registerPlace = (
    rawNames: string[],
    attrs?: Record<string, string>,
    areaStack: string[] = []
  ): MapPlaceIR => {
    const decl = resolveDeclaredNames(rawNames);
    const rawId = decl.explicitId ?? decl.displayName;
    const id = resolvePlaceId(rawId);
    const displayName = decl.explicitId
      ? decl.displayName
      : (attrs?.label ?? decl.displayName);

    let place = placeMap.get(id);
    if (!place) {
      place = {
        id,
        name: displayName,
        canonicalName: stripNovelSyntax(displayName),
        aliases: decl.aliases.length > 0 ? [...decl.aliases] : undefined,
        size: 'medium',
        areaIds: [],
        attributes: {}
      };
      placeMap.set(id, place);
      places.push(place);
      placeByCanonical.set(id, id);
      placeByCanonical.set(stripNovelSyntax(id), id);
    } else if (!hasRubyOrBouten(place.name) && hasRubyOrBouten(displayName)) {
      place.name = displayName;
    }

    placeByCanonical.set(displayName, id);
    placeByCanonical.set(stripNovelSyntax(displayName), id);
    for (const alias of decl.aliases) {
      if (!alias) continue;
      placeByCanonical.set(alias, id);
      placeByCanonical.set(stripNovelSyntax(alias), id);
      if (!place.aliases) place.aliases = [];
      if (!place.aliases.includes(alias)) place.aliases.push(alias);
    }

    if (attrs) {
      Object.assign(place.attributes, attrs);
      const rawIcon = attrs.icon ?? attrs.type;
      if (rawIcon !== undefined) place.icon = rawIcon;
      if (attrs.role !== undefined) place.role = attrs.role;
      if (attrs.color !== undefined) place.color = attrs.color;
      const rawSize = attrs.size ?? attrs.importance ?? attrs.rank;
      if (rawSize !== undefined) place.size = resolveMapPlaceSize(rawSize);

      // 緯度経度（latlng 文字列からの展開 → 明示的な lat / lng で上書き優先）
      const rawLatLng = attrs.latlng ?? attrs.lat_lng ?? attrs.coord ?? attrs.coords;
      if (rawLatLng !== undefined) {
        const parsed = parseLatLngString(rawLatLng);
        if (parsed) {
          place.lat = parsed.lat;
          place.lng = parsed.lng;
        }
      }
      const explicitLat = parseGeoNumber(attrs.lat ?? attrs.latitude);
      const explicitLng = parseGeoNumber(attrs.lng ?? attrs.long ?? attrs.longitude);
      if (explicitLat !== undefined) place.lat = explicitLat;
      if (explicitLng !== undefined) place.lng = explicitLng;
    }

    for (const areaId of areaStack) {
      if (!place.areaIds.includes(areaId)) {
        place.areaIds.push(areaId);
      }
      const area = areaMap.get(areaId);
      if (area && !area.placeIds.includes(id)) {
        area.placeIds.push(id);
      }
    }

    return place;
  };

  const ensurePlace = (rawIdOrName: string): MapPlaceIR => {
    const id = resolvePlaceId(rawIdOrName);
    const existing = placeMap.get(id);
    if (existing) return existing;
    return registerPlace([rawIdOrName]);
  };

  // 第1パス：全 group（エリア）と地点宣言を登録
  const walkDeclarations = (stmts: MapStatement[], areaStack: string[]) => {
    for (const stmt of stmts) {
      if (isMapGroupDecl(stmt)) {
        const attrs = extractAttributes(stmt.attrs, 'room');
        const decl = resolveDeclaredNames(stmt.names);
        const rawAreaId = decl.explicitId ?? decl.displayName;
        const id = stripNovelSyntax(rawAreaId);
        const label = decl.explicitId ? decl.displayName : (attrs.label ?? decl.displayName);
        let area = areaMap.get(id);
        if (!area) {
          area = {
            id,
            label,
            aliases: decl.aliases.length > 0 ? [...decl.aliases] : undefined,
            terrain: resolveMapAreaTerrain(attrs.terrain ?? attrs.type),
            color: attrs.color,
            dir: normalizeCompass(attrs.dir ?? attrs.at),
            placeIds: [],
            attributes: { ...attrs }
          };
          areaMap.set(id, area);
          areas.push(area);
        } else {
          Object.assign(area.attributes, attrs);
          if (attrs.terrain ?? attrs.type) area.terrain = resolveMapAreaTerrain(attrs.terrain ?? attrs.type);
          if (attrs.color) area.color = attrs.color;
          if (attrs.dir ?? attrs.at) area.dir = normalizeCompass(attrs.dir ?? attrs.at);
        }
        areaByCanonical.set(id, id);
        areaByCanonical.set(label, id);
        areaByCanonical.set(stripNovelSyntax(label), id);
        for (const alias of decl.aliases) {
          if (!alias) continue;
          areaByCanonical.set(alias, id);
          areaByCanonical.set(stripNovelSyntax(alias), id);
        }
        if (stmt.statements && stmt.statements.length > 0) {
          walkDeclarations(stmt.statements, [...areaStack, id]);
        }
      } else if (!isMapPathDecl(stmt) && !isNoteDecl(stmt)) {
        if (!stmt.arrow && (!stmt.targets || stmt.targets.length === 0)) {
          const attrs = extractAttributes(stmt.attrs, 'person');
          registerPlace(stmt.names, attrs, areaStack);
        }
      }
    }
  };

  walkDeclarations(statements, []);

  // 第2パス：経路（-- チェーン / 矢印）、独立 path、吹き出し（note）を解決
  const walkRelations = (stmts: MapStatement[]) => {
    for (const stmt of stmts) {
      if (isMapGroupDecl(stmt)) {
        if (stmt.statements && stmt.statements.length > 0) {
          walkRelations(stmt.statements);
        }
      } else if (isNoteDecl(stmt)) {
        notes.push(parseNoteDecl(stmt, () => noteSeq++, undefined, resolveMapTargetId));
      } else if (isMapPathDecl(stmt)) {
        const attrs = extractAttributes(stmt.attrs, 'connection');
        const decl = resolveDeclaredNames(stmt.names);
        const rawId = decl.explicitId ?? decl.displayName;
        const strippedId = stripNovelSyntax(rawId);
        const id = strippedId.length > 0 ? strippedId : `path_${pathSeq++}`;
        const label = decl.explicitId ? decl.displayName : (attrs.label ?? (decl.displayName || undefined));
        const kind = resolveMapRouteKind(attrs.type ?? attrs.kind) ?? 'river';

        let between: [string, string] | undefined;
        if (attrs.between) {
          const parts = splitTargetList(attrs.between).map(resolveMapTargetId);
          if (parts.length >= 2) {
            between = [parts[0], parts[1]];
          }
        }
        let via: string[] | undefined;
        if (attrs.via) {
          const parts = splitTargetList(attrs.via).map(resolveMapTargetId);
          if (parts.length > 0) via = parts;
        }
        const at = normalizeCardinal(attrs.at);
        const dir = normalizeCompass(attrs.dir ?? attrs.flow);

        featurePaths.push({
          id,
          label,
          kind,
          between,
          via,
          at,
          dir,
          color: attrs.color,
          attributes: attrs
        });
      } else if (stmt.targets && stmt.targets.length > 0) {
        // 接続・チェーン接続（A -- B または A -- B -- C）
        const edgeAttrs = extractAttributes(stmt.edgeAttrs, 'connection');
        const rawNodeChain = [stmt.names[0], ...stmt.targets];
        const nodeIds = rawNodeChain.map((raw) => {
          const areaId = resolveAreaId(raw);
          if (areaId) return areaId;
          return ensurePlace(raw).id;
        });

        let kind: MapRouteKind = 'road';
        let fallbackLabel: string | undefined;
        if (stmt.connType) {
          const matched = resolveMapRouteKind(stmt.connType);
          if (matched) {
            kind = matched;
          } else {
            fallbackLabel = stmt.connType;
          }
        }
        const attrKind = resolveMapRouteKind(edgeAttrs.type ?? edgeAttrs.kind);
        if (attrKind) kind = attrKind;

        const rawEdgeLabel = stmt.edgeLabel !== undefined ? normalizeAttrValue(stmt.edgeLabel) : undefined;
        const distance = edgeAttrs.distance;
        const label = rawEdgeLabel ?? edgeAttrs.label ?? fallbackLabel;

        routes.push({
          id: `r_${routeSeq++}`,
          nodes: nodeIds,
          kind,
          directed: false,
          dir: normalizeCompass(edgeAttrs.dir),
          distance,
          label,
          color: edgeAttrs.color,
          attributes: edgeAttrs
        });
      } else if (stmt.arrow && stmt.target) {
        // 向きのある関係（A --> B / A -.-> B / A --- B）
        const edgeAttrs = extractAttributes(stmt.edgeAttrs, 'edge');
        const fromId = resolveAreaId(stmt.names[0]) ?? ensurePlace(stmt.names[0]).id;
        const toId = resolveAreaId(stmt.target) ?? ensurePlace(stmt.target).id;
        const kind = resolveMapRouteKind(edgeAttrs.type ?? edgeAttrs.kind) ?? (stmt.arrow === '-.->' ? 'path' : 'road');
        const rawEdgeLabel = stmt.edgeLabel !== undefined ? normalizeAttrValue(stmt.edgeLabel) : undefined;

        routes.push({
          id: `r_${routeSeq++}`,
          nodes: [fromId, toId],
          kind,
          directed: stmt.arrow !== '---',
          arrow: stmt.arrow as RelationArrowKind,
          dir: normalizeCompass(edgeAttrs.dir),
          distance: edgeAttrs.distance,
          label: rawEdgeLabel ?? edgeAttrs.label,
          color: edgeAttrs.color,
          attributes: edgeAttrs
        });
      }
    }
  };

  walkRelations(statements);

  const showCompass = metadata.compass === false ? false : true;
  const hasAnyDistance = routes.some((r) => Boolean(r.distance));
  const geoPlaceCount = places.filter((p) => p.lat !== undefined && p.lng !== undefined).length;
  // 絶対位置が2地点以上あり明示 scale 未指定のときは簡易スケールバー側を表示する
  const scaleNote =
    metadata.scale !== undefined
      ? metadata.scale
      : geoPlaceCount >= 2
        ? undefined
        : hasAnyDistance
          ? (metadata.title ? `${metadata.title}（距離はおおよそ）` : '距離はおおよそ')
          : undefined;

  const mapIr: MapIR = {
    places,
    areas,
    routes,
    featurePaths,
    showCompass,
    scaleNote,
    planetRadiusKm: metadata.radius
  };

  return {
    kind: 'map',
    metadata,
    nodes: [],
    groups: [],
    edges: [],
    unions: [],
    rooms: [],
    connections: [],
    notes,
    map: mapIr,
    showCompass
  };
}

/**
 * パネル座標文字列（"1,4", "(0, 0)", "2 3" 等）を [a, b] の整数ペアへパースする
 */
function parsePanelCoord(raw?: string): [number, number] | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/[０-９－]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[、，]/g, ',')
    .replace(/^\s*[([（【]\s*/, '')
    .replace(/\s*[)\]）】]\s*$/, '')
    .trim();
  if (!cleaned) return undefined;
  const parts = cleaned.includes(',')
    ? cleaned.split(',').map((s) => s.trim()).filter((s) => s.length > 0)
    : cleaned.split(/\s+/).filter((s) => s.length > 0);
  if (parts.length < 2) return undefined;
  const a = Number(parts[0]);
  const b = Number(parts[1]);
  if (!Number.isInteger(a) || !Number.isInteger(b)) return undefined;
  return [a, b];
}

function buildPanelIR(statements: PanelStatement[], metadata: DiagramMetadata): GraphIR {
  const shape: PanelShape = metadata.shape ?? 'hex';
  const showGrid = metadata.grid !== false;

  let hexRings: number | undefined;
  let squareCols: number | undefined;
  let squareRows: number | undefined;
  if (metadata.size) {
    const s = metadata.size.trim().toLowerCase();
    const gridMatch = s.match(/^(\d+)\s*x\s*(\d+)$/);
    if (gridMatch) {
      squareCols = Math.max(1, Math.min(20, Number(gridMatch[1])));
      squareRows = Math.max(1, Math.min(20, Number(gridMatch[2])));
      if (shape === 'hex') {
        hexRings = Math.max(0, Math.min(10, Math.max(squareCols, squareRows)));
      }
    } else {
      const n = Number(s);
      if (Number.isInteger(n) && n >= 0) {
        if (shape === 'hex') {
          hexRings = Math.min(10, n);
        } else {
          squareCols = Math.max(1, Math.min(20, n));
          squareRows = Math.max(1, Math.min(20, n));
        }
      }
    }
  }

  const nodes: PanelNodeIR[] = [];
  const nodeMap = new Map<string, PanelNodeIR>();
  const nodeByCanonical = new Map<string, string>();
  const edges: PanelEdgeIR[] = [];
  const groups: PanelGroupIR[] = [];
  const groupMap = new Map<string, PanelGroupIR>();
  const notes: NoteIR[] = [];

  let edgeSeq = 1;
  let noteSeq = 1;

  const resolvePanelNodeId = (rawIdOrName: string): string => {
    const unquoted = normalizeAttrValue(rawIdOrName);
    if (nodeMap.has(unquoted)) return unquoted;
    const byExact = nodeByCanonical.get(unquoted);
    if (byExact) return byExact;
    const stripped = stripNovelSyntax(unquoted);
    if (nodeMap.has(stripped)) return stripped;
    return nodeByCanonical.get(stripped) ?? stripped;
  };

  const applyPanelNodeAttrs = (node: PanelNodeIR, attrs?: Record<string, string>, groupId?: string) => {
    if (groupId) {
      node.groupId = groupId;
      const g = groupMap.get(groupId);
      if (g && !g.nodeIds.includes(node.id)) g.nodeIds.push(node.id);
    }
    if (!attrs) return;
    Object.assign(node.attributes, attrs);
    const rawAt = attrs.at ?? attrs.pos ?? attrs.position;
    if (rawAt !== undefined) {
      const coord = parsePanelCoord(rawAt);
      if (coord) node.at = coord;
    }
    const rawIcon = attrs.icon ?? attrs.type;
    if (rawIcon !== undefined) node.icon = rawIcon;
    if (attrs.role !== undefined) node.role = attrs.role;
    if (attrs.status !== undefined) node.status = attrs.status;
    if (attrs.color !== undefined) node.color = attrs.color;
  };

  const registerPanelNode = (
    rawNames: string[],
    attrs?: Record<string, string>,
    groupId?: string
  ): PanelNodeIR => {
    const decl = resolveDeclaredNames(rawNames);
    const rawId = decl.explicitId ?? decl.displayName;
    const id = resolvePanelNodeId(rawId);
    const displayName = decl.explicitId ? decl.displayName : (attrs?.label ?? decl.displayName);

    let node = nodeMap.get(id);
    if (!node) {
      node = {
        id,
        name: displayName,
        canonicalName: stripNovelSyntax(displayName),
        aliases: decl.aliases.length > 0 ? [...decl.aliases] : undefined,
        attributes: {}
      };
      nodeMap.set(id, node);
      nodes.push(node);
      nodeByCanonical.set(id, id);
      nodeByCanonical.set(stripNovelSyntax(id), id);
    } else if (decl.explicitId && node.name === node.id && displayName !== node.id) {
      node.name = displayName;
      node.canonicalName = stripNovelSyntax(displayName);
    } else if (!hasRubyOrBouten(node.name) && hasRubyOrBouten(displayName)) {
      node.name = displayName;
    }

    nodeByCanonical.set(displayName, id);
    nodeByCanonical.set(stripNovelSyntax(displayName), id);
    for (const alias of decl.aliases) {
      if (!alias) continue;
      nodeByCanonical.set(alias, id);
      nodeByCanonical.set(stripNovelSyntax(alias), id);
      if (!node.aliases) node.aliases = [];
      if (!node.aliases.includes(alias)) node.aliases.push(alias);
    }

    applyPanelNodeAttrs(node, attrs, groupId);
    return node;
  };

  const ensurePanelNode = (rawId: string, inlineLabel?: string, groupId?: string): PanelNodeIR => {
    if (inlineLabel !== undefined) {
      return registerPanelNode([rawId, inlineLabel], undefined, groupId);
    }
    const id = resolvePanelNodeId(rawId);
    const existing = nodeMap.get(id);
    if (existing) {
      if (groupId && !existing.groupId) applyPanelNodeAttrs(existing, undefined, groupId);
      return existing;
    }
    return registerPanelNode([rawId], undefined, groupId);
  };

  // 第1パス：グループおよび明示的な項目宣言を登録
  const walkDeclarations = (stmts: PanelStatement[], activeGroupId?: string) => {
    for (const stmt of stmts) {
      if (isPanelGroupDecl(stmt)) {
        const attrs = extractAttributes(stmt.attrs, 'person');
        const decl = resolveDeclaredNames(stmt.names);
        const rawGid = decl.explicitId ?? decl.displayName;
        const gid = stripNovelSyntax(rawGid);
        const gLabel = decl.explicitId ? decl.displayName : (attrs.label ?? decl.displayName);
        let group = groupMap.get(gid);
        if (!group) {
          group = { id: gid, label: gLabel, color: attrs.color, nodeIds: [] };
          groupMap.set(gid, group);
          groups.push(group);
        } else if (attrs.color) {
          group.color = attrs.color;
        }
        walkDeclarations(stmt.statements, gid);
      } else if (!isNoteDecl(stmt) && !stmt.target) {
        const attrs = extractAttributes(stmt.attrs, 'person');
        registerPanelNode(stmt.names, attrs, activeGroupId);
      }
    }
  };

  walkDeclarations(statements);

  // 第2パス：依存・接続行（インライン右辺宣言含む）および吹き出しを解決
  const walkRelations = (stmts: PanelStatement[], activeGroupId?: string) => {
    for (const stmt of stmts) {
      if (isPanelGroupDecl(stmt)) {
        const decl = resolveDeclaredNames(stmt.names);
        const gid = stripNovelSyntax(decl.explicitId ?? decl.displayName);
        walkRelations(stmt.statements, gid);
      } else if (isNoteDecl(stmt)) {
        notes.push(parseNoteDecl(stmt, () => noteSeq++, undefined, resolvePanelNodeId));
      } else if (stmt.target) {
        const fromNode = ensurePanelNode(stmt.names[0], undefined, activeGroupId);
        const toNode = ensurePanelNode(stmt.target, stmt.targetLabel, activeGroupId);
        const edgeAttrs = extractAttributes(stmt.edgeAttrs, 'edge');

        // 依存行に at / pos / position / icon / status が書かれた場合は右辺ノード属性として適用
        const nodeAttrsOnEdge: Record<string, string> = {};
        for (const k of ['at', 'pos', 'position', 'icon', 'type', 'status', 'role']) {
          if (edgeAttrs[k] !== undefined) nodeAttrsOnEdge[k] = edgeAttrs[k];
        }
        if (Object.keys(nodeAttrsOnEdge).length > 0) {
          applyPanelNodeAttrs(toNode, nodeAttrsOnEdge, activeGroupId);
        }

        const rawEdgeLabel = stmt.edgeLabel !== undefined ? normalizeAttrValue(stmt.edgeLabel) : undefined;
        edges.push({
          id: `pe_${edgeSeq++}`,
          from: fromNode.id,
          to: toNode.id,
          arrow: (stmt.arrow as RelationArrowKind | undefined) ?? '--',
          label: rawEdgeLabel ?? edgeAttrs.label,
          color: edgeAttrs.color,
          attributes: edgeAttrs
        });
      }
    }
  };

  walkRelations(statements);

  const panelIr: PanelIR = {
    shape,
    showGrid,
    hexRings,
    squareCols,
    squareRows,
    nodes,
    edges,
    groups
  };

  return {
    kind: 'panel',
    metadata,
    nodes: [],
    groups: [],
    edges: [],
    unions: [],
    rooms: [],
    connections: [],
    notes,
    panel: panelIr
  };
}

function validateRadarAst(
  statements: RadarStatement[],
  fullInput: string,
  bodyStartLine: number
): NovelaidrawDiagnostic[] {
  let topAxisCount = 0;
  const groupAxisCounts: number[] = [];

  for (const stmt of statements) {
    if (isNoteDecl(stmt)) continue;
    if (isRadarExplicitGroupDecl(stmt)) {
      groupAxisCounts.push(stmt.axes.length);
    } else if (stmt.value !== undefined) {
      topAxisCount++;
    } else {
      groupAxisCounts.push(stmt.axes.length);
    }
  }

  const primaryAxisCount = topAxisCount > 0 ? topAxisCount : (groupAxisCounts[0] ?? 0);
  if (primaryAxisCount < 3) {
    return [
      createDiagnostic(
        fullInput,
        'semantic',
        bodyStartLine,
        1,
        `レーダーチャートには 3 つ以上の軸が必要です（現在 ${primaryAxisCount} 軸）。`,
        '「力: 9」「魔力: 10」「精神力: 10」のように 3 つ以上の項目を記述してください。'
      )
    ];
  }
  return [];
}

function buildRadarIR(
  statements: RadarStatement[],
  metadata: DiagramMetadata
): GraphIR {
  const series: RadarSeriesIR[] = [];
  const topAxes: RadarAxisIR[] = [];
  const notes: NoteIR[] = [];
  let noteSeq = 1;
  let axisSeq = 1;

  const convertAxis = (
    rawLabel: string,
    rawValue: string,
    attrsBlock?: Parameters<typeof extractAttributes>[0]
  ): RadarAxisIR => {
    const label = normalizeAttrValue(rawLabel);
    const canonicalLabel = stripNovelSyntax(label);
    const attrs = extractAttributes(attrsBlock, 'person');
    const numeric = Number(rawValue);
    return {
      id: `axis_${axisSeq++}`,
      label,
      canonicalLabel,
      value: Number.isFinite(numeric) ? numeric : 0,
      icon: attrs.icon,
      attributes: attrs
    };
  };

  const convertAxes = (decls: RadarAxisDecl[]): RadarAxisIR[] =>
    decls.map((d) => convertAxis(d.label, d.value, d.attrs));

  for (const stmt of statements) {
    if (isNoteDecl(stmt)) {
      notes.push(parseNoteDecl(stmt, () => noteSeq++));
      continue;
    }

    if (isRadarExplicitGroupDecl(stmt)) {
      const attrs = extractAttributes(stmt.attrs, 'person');
      const decl = resolveDeclaredNames(stmt.names);
      const id = stripNovelSyntax(decl.explicitId ?? decl.displayName);
      const name = decl.explicitId ? decl.displayName : (attrs.label ?? decl.displayName);
      series.push({
        id,
        name,
        canonicalName: stripNovelSyntax(name),
        aliases: decl.aliases.length > 0 ? decl.aliases : undefined,
        color: attrs.color,
        icon: attrs.icon,
        role: attrs.role,
        axes: convertAxes(stmt.axes),
        attributes: attrs
      });
      continue;
    }

    if (stmt.value !== undefined) {
      topAxes.push(convertAxis(stmt.names[0], stmt.value, stmt.axisAttrs));
    } else {
      const attrs = extractAttributes(stmt.groupAttrs, 'person');
      const decl = resolveDeclaredNames(stmt.names);
      const id = stripNovelSyntax(decl.explicitId ?? decl.displayName);
      const name = decl.explicitId ? decl.displayName : (attrs.label ?? decl.displayName);
      series.push({
        id,
        name,
        canonicalName: stripNovelSyntax(name),
        aliases: decl.aliases.length > 0 ? decl.aliases : undefined,
        color: attrs.color,
        icon: attrs.icon,
        role: attrs.role,
        axes: convertAxes(stmt.axes),
        attributes: attrs
      });
    }
  }

  if (topAxes.length > 0) {
    series.unshift({
      id: 'default',
      name: metadata.name,
      canonicalName: metadata.name ? stripNovelSyntax(metadata.name) : undefined,
      color: metadata.color,
      axes: topAxes,
      attributes: {}
    });
  }

  const radarIr: RadarIR = {
    series,
    min: metadata.min,
    max: metadata.max,
    ticks: metadata.ticks ?? 5
  };

  return {
    kind: 'radar',
    metadata,
    nodes: [],
    groups: [],
    edges: [],
    unions: [],
    rooms: [],
    connections: [],
    notes,
    radar: radarIr
  };
}
