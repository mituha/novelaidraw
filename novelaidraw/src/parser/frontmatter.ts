import { parse as parseYaml } from 'yaml';
import type {
  DiagramDirection,
  DiagramKind,
  DiagramMetadata,
  DiagramTheme,
  FloorAlignMode,
  FloorCorridorRoute,
  PlotGroupBy,
  PlotOrderMode,
  PlotViewMode,
  RelationLayoutMode
} from '../types';
import { createDiagnostic, NovelaidrawError } from './error-formatter';

export interface FrontmatterResult {
  metadata: DiagramMetadata;
  body: string;
  bodyStartLine: number;
}

const VALID_THEMES = new Set<string>(['light', 'dark', 'sepia']);
const VALID_DIRECTIONS = new Set<string>(['DOWN', 'RIGHT', 'UP', 'LEFT']);
const DIAGRAM_KIND_ALIAS_MAP: Record<string, DiagramKind> = {
  relation: 'relation',
  '人物相関図': 'relation',
  '相関図': 'relation',
  family: 'family',
  '家系図': 'family',
  floor: 'floor',
  '間取り': 'floor',
  '間取り図': 'floor',
  plot: 'plot',
  'プロット': 'plot',
  'プロット図': 'plot',
  map: 'map',
  '地図': 'map',
  '簡易地図': 'map',
  panel: 'panel',
  'パネル': 'panel',
  'パネル図': 'panel',
  radar: 'radar',
  'レーダー': 'radar',
  'レーダーチャート': 'radar'
};

/**
 * 文字列を図種 (DiagramKind) へ正規化する（英語・日本語エイリアス両対応）
 */
export function normalizeDiagramKind(raw: string): DiagramKind | undefined {
  const key = raw.trim().toLowerCase();
  return DIAGRAM_KIND_ALIAS_MAP[key];
}
const LAYOUT_ALIAS_MAP: Record<string, RelationLayoutMode> = {
  organic: 'organic',
  auto: 'organic',
  free: 'organic',
  network: 'organic',
  '全方位': 'organic',
  '自動': 'organic',
  '自由': 'organic',
  layered: 'layered',
  flow: 'layered',
  fixed: 'layered',
  hierarchical: 'layered',
  '階層': 'layered',
  '固定': 'layered'
};
const VIEW_ALIAS_MAP: Record<string, PlotViewMode> = {
  swimlane: 'swimlane',
  lane: 'swimlane',
  timeline: 'swimlane',
  'スイムレーン': 'swimlane',
  scene: 'scene',
  'シーン': 'scene',
  'シーン図': 'scene'
};
const GROUP_BY_ALIAS_MAP: Record<string, PlotGroupBy> = {
  who: 'who',
  person: 'who',
  character: 'who',
  '人物': 'who',
  where: 'where',
  place: 'where',
  location: 'where',
  '場所': 'where',
  thread: 'thread',
  'スレッド': 'thread',
  flag: 'flag',
  item: 'flag',
  'フラグ': 'flag'
};
const ORDER_ALIAS_MAP: Record<string, PlotOrderMode> = {
  time: 'time',
  chronological: 'time',
  '時系列': 'time',
  appearance: 'appearance',
  order: 'appearance',
  '出現順': 'appearance'
};
const FLOOR_ALIGN_ALIAS_MAP: Record<string, FloorAlignMode> = {
  center: 'center',
  middle: 'center',
  packed: 'center',
  pack: 'center',
  tight: 'center',
  compact: 'center',
  '中央': 'center',
  '詰め': 'center',
  '詰める': 'center',
  start: 'start',
  left: 'start',
  top: 'start',
  '左': 'start',
  '上': 'start',
  '始端': 'start',
  '左寄せ': 'start',
  '上寄せ': 'start',
  end: 'end',
  right: 'end',
  bottom: 'end',
  '右': 'end',
  '下': 'end',
  '終端': 'end',
  '右寄せ': 'end',
  '下寄せ': 'end',
  even: 'even',
  spread: 'even',
  uniform: 'even',
  distribute: 'even',
  'space-evenly': 'even',
  '均等': 'even',
  '分散': 'even'
};

/**
 * 文字列を間取り図の配置揃えモード (FloorAlignMode) へ正規化する
 */
export function normalizeFloorAlign(raw: string): FloorAlignMode | undefined {
  const key = raw.trim().toLowerCase();
  return FLOOR_ALIGN_ALIAS_MAP[key];
}

const FLOOR_ROUTE_ALIAS_MAP: Record<string, FloorCorridorRoute> = {
  auto: 'auto',
  '自動': 'auto',
  straight: 'straight',
  line: 'straight',
  direct: 'straight',
  '直線': 'straight',
  ortho: 'ortho',
  orthogonal: 'ortho',
  bent: 'ortho',
  elbow: 'ortho',
  l: 'ortho',
  '直角': 'ortho',
  '折れ': 'ortho',
  '直角折れ': 'ortho',
  curved: 'curved',
  curve: 'curved',
  cave: 'curved',
  winding: 'curved',
  organic: 'curved',
  '曲線': 'curved',
  'カーブ': 'curved',
  '洞窟': 'curved'
};

/**
 * 文字列を間取り図の廊下経路形状 (FloorCorridorRoute) へ正規化する
 */
export function normalizeFloorRoute(raw: string): FloorCorridorRoute | undefined {
  const key = raw.trim().toLowerCase();
  return FLOOR_ROUTE_ALIAS_MAP[key];
}

/**
 * YAMLテキスト内から特定キーを含む行の1始まりオフセットを検索する
 */
function findYamlKeyLine(yamlText: string, keys: string[], yamlStartLine: number): number {
  const lines = yamlText.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trimStart();
    if (keys.some((k) => trimmed.startsWith(`${k}:`) || trimmed.startsWith(`${k} :`))) {
      return yamlStartLine + i;
    }
  }
  return yamlStartLine;
}

/**
 * 入力文字列の先頭から YAML フロントマター (--- ... ---) を抽出し、
 * メタデータと DSL 本体に分離する。
 */
export function extractFrontmatter(input: string): FrontmatterResult {
  const normalized = input.replace(/\r\n/g, '\n');
  const match = normalized.match(/^(\s*)---\n([\s\S]*?)\n---(?:\n|$)/);

  if (!match) {
    return {
      metadata: {},
      body: normalized,
      bodyStartLine: 1
    };
  }

  const leadingLines = match[1].split('\n').length - 1;
  const frontmatterOpenLine = 1 + leadingLines;
  const yamlStartLine = frontmatterOpenLine + 1;
  const yamlText = match[2];
  const fullMatch = match[0];
  const body = normalized.slice(fullMatch.length);
  const bodyStartLine = fullMatch.split('\n').length;

  let parsed: unknown = {};
  if (yamlText.trim().length > 0) {
    try {
      parsed = parseYaml(yamlText) ?? {};
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const linePos = (error as { linePos?: Array<{ line: number; col: number }> })?.linePos?.[0];
      const errLine = yamlStartLine + (linePos ? linePos.line - 1 : 0);
      const errCol = linePos?.col ?? 1;
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          errLine,
          errCol,
          `YAMLフロントマターの解析に失敗しました: ${msg}`,
          '先頭の --- と --- の間に「title: タイトル」「theme: dark」「direction: RIGHT」の形式で記述してください。',
          undefined,
          msg
        )
      ]);
    }
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new NovelaidrawError([
      createDiagnostic(
        input,
        'frontmatter',
        yamlStartLine,
        1,
        'YAMLフロントマターはキーと値のマップ形式である必要があります。',
        '例: title: 物語の相関図 / theme: sepia のように「キー: 値」で記述してください。'
      )
    ]);
  }

  const record = parsed as Record<string, unknown>;
  const metadata: DiagramMetadata = {};

  const rawType = record.type ?? record.kind ?? record['図種'] ?? record['タイプ'];
  if (rawType !== undefined && rawType !== null) {
    const normalizedType = normalizeDiagramKind(String(rawType));
    if (!normalizedType) {
      const typeLine = findYamlKeyLine(yamlText, ['type', 'kind', '図種', 'タイプ'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          typeLine,
          1,
          `未対応の図種 (type) 指定です: "${String(rawType)}"`,
          'type には relation / family / floor / plot / map / panel / radar（または 人物相関図 / 家系図 / 間取り図 / プロット / 地図 / パネル / レーダー）のいずれかを指定してください。'
        )
      ]);
    }
    metadata.type = normalizedType;
  }

  const rawTitle = record.title ?? record['タイトル'];
  if (rawTitle !== undefined && rawTitle !== null) {
    metadata.title = String(rawTitle);
  }

  const rawTheme = record.theme ?? record['テーマ'];
  if (rawTheme !== undefined && rawTheme !== null) {
    const themeStr = String(rawTheme).trim().toLowerCase();
    if (VALID_THEMES.has(themeStr)) {
      metadata.theme = themeStr as DiagramTheme;
    } else {
      const themeLine = findYamlKeyLine(yamlText, ['theme', 'テーマ'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          themeLine,
          1,
          `未対応のテーマ指定です: "${String(rawTheme)}"`,
          'theme には light / dark / sepia のいずれかを指定してください。'
        )
      ]);
    }
  }

  const rawDirection = record.direction ?? record['向き'];
  if (rawDirection !== undefined && rawDirection !== null) {
    const dirStr = String(rawDirection).trim().toUpperCase();
    if (VALID_DIRECTIONS.has(dirStr)) {
      metadata.direction = dirStr as DiagramDirection;
    } else {
      const dirLine = findYamlKeyLine(yamlText, ['direction', '向き'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          dirLine,
          1,
          `未対応の向き指定です: "${String(rawDirection)}"`,
          'direction には DOWN / RIGHT / UP / LEFT のいずれかを指定してください。'
        )
      ]);
    }
  }

  const rawLayout = record.layout ?? record['レイアウト'];
  if (rawLayout !== undefined && rawLayout !== null) {
    const layoutKey = String(rawLayout).trim().toLowerCase();
    const resolvedLayout = LAYOUT_ALIAS_MAP[layoutKey];
    if (resolvedLayout) {
      metadata.layout = resolvedLayout;
    } else {
      const layoutLine = findYamlKeyLine(yamlText, ['layout', 'レイアウト'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          layoutLine,
          1,
          `未対応のレイアウト指定です: "${String(rawLayout)}"`,
          'layout には organic（全方位）または layered（階層）を指定してください。'
        )
      ]);
    }
  }

  const rawView = record.view ?? record['表示'];
  if (rawView !== undefined && rawView !== null) {
    const viewKey = String(rawView).trim().toLowerCase();
    const resolvedView = VIEW_ALIAS_MAP[viewKey];
    if (resolvedView) {
      metadata.view = resolvedView;
    } else {
      const viewLine = findYamlKeyLine(yamlText, ['view', '表示'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          viewLine,
          1,
          `未対応の view 指定です: "${String(rawView)}"`,
          'view には swimlane または scene を指定してください。'
        )
      ]);
    }
  }

  const rawGroupBy = record.groupBy ?? record.group_by ?? record['分類'];
  if (rawGroupBy !== undefined && rawGroupBy !== null) {
    const groupKey = String(rawGroupBy).trim().toLowerCase();
    const resolvedGroupBy = GROUP_BY_ALIAS_MAP[groupKey];
    if (resolvedGroupBy) {
      metadata.groupBy = resolvedGroupBy;
    } else {
      const groupLine = findYamlKeyLine(yamlText, ['groupBy', 'group_by', '分類'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          groupLine,
          1,
          `未対応の groupBy 指定です: "${String(rawGroupBy)}"`,
          'groupBy には who / where / thread / flag のいずれかを指定してください。'
        )
      ]);
    }
  }

  const rawOrder = record.order ?? record['並び順'];
  if (rawOrder !== undefined && rawOrder !== null) {
    const orderKey = String(rawOrder).trim().toLowerCase();
    const resolvedOrder = ORDER_ALIAS_MAP[orderKey];
    if (resolvedOrder) {
      metadata.order = resolvedOrder;
    } else {
      const orderLine = findYamlKeyLine(yamlText, ['order', '並び順'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          orderLine,
          1,
          `未対応の order 指定です: "${String(rawOrder)}"`,
          'order には time（時系列順）または appearance（出現順）を指定してください。'
        )
      ]);
    }
  }

  const rawPadding = record.padding ?? record['余白'];
  if (rawPadding !== undefined && rawPadding !== null) {
    const paddingPresets: Record<string, number> = {
      compact: 8,
      tight: 8,
      normal: 14,
      wide: 24,
      relaxed: 24
    };
    const strVal = String(rawPadding).trim().toLowerCase();
    const numeric = strVal in paddingPresets ? paddingPresets[strVal] : Number(strVal);
    if (Number.isFinite(numeric) && numeric >= 0 && numeric <= 120) {
      metadata.padding = Math.round(numeric);
    } else {
      const paddingLine = findYamlKeyLine(yamlText, ['padding', '余白'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          paddingLine,
          1,
          `未対応の padding 指定です: "${String(rawPadding)}"`,
          'padding には 0〜120 の数値、または compact / normal / wide を指定してください。'
        )
      ]);
    }
  }

  const rawCompass = record.compass ?? record['方位'] ?? record['コンパス'];
  if (rawCompass !== undefined && rawCompass !== null) {
    if (typeof rawCompass === 'boolean') {
      metadata.compass = rawCompass;
    } else {
      const compassKey = String(rawCompass).trim().toLowerCase();
      if (compassKey === 'auto' || compassKey === '自動') {
        metadata.compass = 'auto';
      } else if (['true', 'on', 'show', 'yes', '表示'].includes(compassKey)) {
        metadata.compass = true;
      } else if (['false', 'off', 'hide', 'none', 'no', '非表示'].includes(compassKey)) {
        metadata.compass = false;
      } else {
        const compassLine = findYamlKeyLine(yamlText, ['compass', '方位', 'コンパス'], yamlStartLine);
        throw new NovelaidrawError([
          createDiagnostic(
            input,
            'frontmatter',
            compassLine,
            1,
            `未対応の compass 指定です: "${String(rawCompass)}"`,
            'compass には auto（自動）/ true（表示）/ false（非表示）のいずれかを指定してください。'
          )
        ]);
      }
    }
  }

  const rawScale = record.scale ?? record['縮尺'];
  if (rawScale !== undefined && rawScale !== null) {
    metadata.scale = String(rawScale);
  }

  const rawRadius = record.radius ?? record['惑星半径'];
  if (rawRadius !== undefined && rawRadius !== null) {
    const rNum = Number(String(rawRadius).trim());
    if (Number.isFinite(rNum) && rNum > 0) {
      metadata.radius = rNum;
    } else {
      const radiusLine = findYamlKeyLine(yamlText, ['radius', '惑星半径'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          radiusLine,
          1,
          `未対応の radius 指定です: "${String(rawRadius)}"`,
          'radius には正の数値（km 単位、例: 6371）を指定してください。'
        )
      ]);
    }
  }

  const rawShape = record.shape ?? record['形状'];
  if (rawShape !== undefined && rawShape !== null) {
    const shapeKey = String(rawShape).trim().toLowerCase();
    if (['hex', 'hexagon', '六角', '六角形'].includes(shapeKey)) {
      metadata.shape = 'hex';
    } else if (['square', 'rect', 'grid', 'bingo', '四角', '四角形', '格子', 'ビンゴ'].includes(shapeKey)) {
      metadata.shape = 'square';
    } else {
      const shapeLine = findYamlKeyLine(yamlText, ['shape', '形状'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          shapeLine,
          1,
          `未対応の shape 指定です: "${String(rawShape)}"`,
          'shape には hex（六角形）または square（四角形）を指定してください。'
        )
      ]);
    }
  }

  const rawGrid = record.grid ?? record['グリッド'];
  if (rawGrid !== undefined && rawGrid !== null) {
    if (typeof rawGrid === 'boolean') {
      metadata.grid = rawGrid;
    } else {
      const gridKey = String(rawGrid).trim().toLowerCase();
      if (['true', 'on', 'show', 'yes', '表示'].includes(gridKey)) {
        metadata.grid = true;
      } else if (['false', 'off', 'hide', 'no', '非表示'].includes(gridKey)) {
        metadata.grid = false;
      } else {
        const gridLine = findYamlKeyLine(yamlText, ['grid', 'グリッド'], yamlStartLine);
        throw new NovelaidrawError([
          createDiagnostic(
            input,
            'frontmatter',
            gridLine,
            1,
            `未対応の grid 指定です: "${String(rawGrid)}"`,
            'grid には true または false を指定してください。'
          )
        ]);
      }
    }
  }

  const rawSize = record.size ?? record['サイズ'];
  if (rawSize !== undefined && rawSize !== null) {
    metadata.size = String(rawSize).trim();
  }

  const rawName = record.name ?? record['名前'];
  if (rawName !== undefined && rawName !== null) {
    const trimmedName = String(rawName).trim();
    if (trimmedName.length > 0) {
      metadata.name = trimmedName;
    }
  }

  const rawColor = record.color ?? record['色'];
  if (rawColor !== undefined && rawColor !== null) {
    const trimmedColor = String(rawColor).trim();
    if (trimmedColor.length > 0) {
      metadata.color = trimmedColor;
    }
  }

  const rawMin = record.min ?? record['最小'];
  if (rawMin !== undefined && rawMin !== null && String(rawMin).trim() !== '') {
    const numMin = Number(rawMin);
    if (!Number.isFinite(numMin)) {
      const minLine = findYamlKeyLine(yamlText, ['min', '最小'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          minLine,
          1,
          `未対応の min 指定です: "${String(rawMin)}"`,
          'min には数値（例: 0）を指定してください。'
        )
      ]);
    }
    metadata.min = numMin;
  }

  const rawMax = record.max ?? record['最大'];
  if (rawMax !== undefined && rawMax !== null && String(rawMax).trim() !== '') {
    const numMax = Number(rawMax);
    if (!Number.isFinite(numMax)) {
      const maxLine = findYamlKeyLine(yamlText, ['max', '最大'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          maxLine,
          1,
          `未対応の max 指定です: "${String(rawMax)}"`,
          'max には数値（例: 10 や 100）を指定してください。'
        )
      ]);
    }
    metadata.max = numMax;
  }

  if (metadata.min !== undefined && metadata.max !== undefined && metadata.min >= metadata.max) {
    const maxLine = findYamlKeyLine(yamlText, ['max', '最大', 'min', '最小'], yamlStartLine);
    throw new NovelaidrawError([
      createDiagnostic(
        input,
        'frontmatter',
        maxLine,
        1,
        `min (${metadata.min}) は max (${metadata.max}) より小さい値である必要があります。`,
        '例: min: 0, max: 10 のように min < max を満たす数値を指定してください。'
      )
    ]);
  }

  const rawTicks = record.ticks ?? record['目盛り'] ?? record['段数'];
  if (rawTicks !== undefined && rawTicks !== null && String(rawTicks).trim() !== '') {
    const numTicks = Number(rawTicks);
    if (!Number.isInteger(numTicks) || numTicks < 2 || numTicks > 10) {
      const ticksLine = findYamlKeyLine(yamlText, ['ticks', '目盛り', '段数'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          ticksLine,
          1,
          `未対応の ticks 指定です: "${String(rawTicks)}"`,
          'ticks には 2〜10 の整数（例: 5）を指定してください。'
        )
      ]);
    }
    metadata.ticks = numTicks;
  }

  const rawAlign =
    record.align ?? record.alignment ?? record.placement ?? record['配置'] ?? record['揃え'];
  if (rawAlign !== undefined && rawAlign !== null && String(rawAlign).trim() !== '') {
    const normalizedAlign = normalizeFloorAlign(String(rawAlign));
    if (!normalizedAlign) {
      const alignLine = findYamlKeyLine(
        yamlText,
        ['align', 'alignment', 'placement', '配置', '揃え'],
        yamlStartLine
      );
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          alignLine,
          1,
          `未対応の align 指定です: "${String(rawAlign)}"`,
          'align には center（詰め）/ start（左・上寄せ）/ end（右・下寄せ）/ even（均等）のいずれかを指定してください。'
        )
      ]);
    }
    metadata.align = normalizedAlign;
  }

  const rawDistance =
    record.distance ?? record.length ?? record['距離'] ?? record['長さ'];
  if (rawDistance !== undefined && rawDistance !== null && String(rawDistance).trim() !== '') {
    metadata.distance = String(rawDistance).trim();
  }

  const rawRoute =
    record.route ?? record.curve ?? record.corridor ?? record['廊下'] ?? record['経路'];
  if (rawRoute !== undefined && rawRoute !== null && String(rawRoute).trim() !== '') {
    const normalizedRoute = normalizeFloorRoute(String(rawRoute));
    if (!normalizedRoute) {
      const routeLine = findYamlKeyLine(
        yamlText,
        ['route', 'curve', 'corridor', '廊下', '経路'],
        yamlStartLine
      );
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          routeLine,
          1,
          `未対応の route 指定です: "${String(rawRoute)}"`,
          'route には auto / straight（直線）/ ortho（直角折れ）/ curved（カーブ・洞窟）のいずれかを指定してください。'
        )
      ]);
    }
    metadata.route = normalizedRoute;
  }

  return {
    metadata,
    body,
    bodyStartLine
  };
}

/**
 * フロントマターから図種名だけを軽量・安全に推測する（エディター・補完用）
 */
export function detectTypeHint(input: string): DiagramKind | undefined {
  const normalized = input.replace(/\r\n/g, '\n');
  const match = normalized.match(/^\s*---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) return undefined;
  const typeLineMatch = match[1].match(
    /^(?:type|kind|図種|タイプ)\s*:\s*["']?([^\s"'#\r\n]+)["']?/m
  );
  if (!typeLineMatch) return undefined;
  return normalizeDiagramKind(typeLineMatch[1]);
}

/**
 * フロントマターからテーマ名だけを軽量・安全に推測する（エラー表示SVGの配色用）
 */
export function detectThemeHint(input: string): DiagramTheme | undefined {
  const normalized = input.replace(/\r\n/g, '\n');
  const match = normalized.match(/^\s*---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) return undefined;
  const themeLineMatch = match[1].match(/^(?:theme|テーマ)\s*:\s*["']?([a-zA-Z]+)["']?/m);
  if (!themeLineMatch) return undefined;
  const candidate = themeLineMatch[1].trim().toLowerCase();
  return VALID_THEMES.has(candidate) ? (candidate as DiagramTheme) : undefined;
}
