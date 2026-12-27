export type {
  CardinalDirection,
  CompassPosition,
  DiagramDirection,
  DiagramKind,
  DiagramMetadata,
  DiagramTheme,
  FamilyUnionIR,
  FloorAlignMode,
  FloorConnectionIR,
  FloorCorridorRoute,
  FloorDirection,
  FloorDoorKind,
  FloorItemIR,
  FloorItemShape,
  FloorRoomIR,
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
  MergedPlotEvent,
  NoteIR,
  NovelaidrawDiagnostic,
  PanelEdgeIR,
  PanelGroupIR,
  PanelIR,
  PanelNodeIR,
  PanelShape,
  ParentChildKind,
  ParseOptions,
  PersonNodeIR,
  PlotEntityIR,
  PlotFragmentIR,
  PlotGroupBy,
  PlotIR,
  PlotOrderMode,
  PlotSceneIR,
  PlotTimeCalendar,
  PlotTimeGranularity,
  PlotTimeParts,
  PlotTimePoint,
  PlotTimeRange,
  PlotViewMode,
  PlotWarning,
  Point2D,
  PositionedEdge,
  PositionedEdgeRole,
  PositionedFloorCorridor,
  PositionedFloorDoor,
  PositionedFloorItem,
  PositionedFloorWindow,
  PositionedGraph,
  PositionedGroup,
  PositionedLabel,
  PositionedMap,
  PositionedMapArea,
  PositionedMapLine,
  PositionedMapPlace,
  PositionedNote,
  PositionedPanel,
  PositionedPanelCell,
  PositionedPanelEdge,
  PositionedPersonNode,
  PositionedPlot,
  PositionedPlotConnector,
  PositionedPlotEventCard,
  PositionedPlotLane,
  PositionedPlotSceneBand,
  PositionedPlotSlot,
  PositionedRadar,
  PositionedRadarAxis,
  PositionedRadarSeries,
  PositionedRoom,
  PositionedUnionNode,
  RadarAxisIR,
  RadarIR,
  RadarSeriesIR,
  RelationArrowKind,
  RelationEdgeIR,
  RelationLayoutMode,
  RenderOptions,
  RenderResult
} from './types';

import { layoutGraph } from './layout/index';
import { parseNovelaidraw, validateNovelaidraw } from './parser/ast-to-ir';
import { createDiagnostic, NovelaidrawError } from './parser/error-formatter';
import { parsePlotTimePoint, parsePlotTimeRange } from './parser/plot-time';
import { isErrorSvg, renderErrorSvg } from './renderer/error-renderer';
import { renderSvgFromLayout } from './renderer/svg-renderer';
import type {
  GraphIR,
  NovelaidrawDiagnostic,
  ParseOptions,
  PersonNodeIR,
  PositionedGraph,
  RenderOptions,
  RenderResult
} from './types';

export { NovelaidrawError, isErrorSvg, parsePlotTimePoint, parsePlotTimeRange, renderErrorSvg };
export {
  SYNTAX_CHEATSHEET,
  detectDiagramKind,
  type CheatsheetItem,
  type CheatsheetKeywordEntry,
  type CheatsheetKeywordGroup,
  type CheatsheetKind,
  type CheatsheetSection
} from './cheatsheet';
export {
  NOVELAIDRAW_CODE_BLOCK_LANGUAGES,
  diagnosticsToMonacoMarkers,
  extractSymbols,
  findNovelaidrawBlockAtLine,
  findNovelaidrawBlocksInMarkdown,
  getCompletions,
  getHoverInfo,
  getMarkdownCompletions,
  getMarkdownHoverInfo,
  validateMarkdown,
  type CompletionKind,
  type MarkdownCodeBlock,
  type MarkdownNovelaidrawDiagnostic,
  type MonacoMarkerData,
  type NovelaidrawCompletionItem,
  type NovelaidrawHoverInfo,
  type NovelaidrawSymbol,
  type NovelaidrawSymbolKind
} from './intellisense';
export {
  NOVELAIDRAW_FILE_EXTENSIONS,
  NOVELAIDRAW_LANGUAGE_CONFIGURATION,
  NOVELAIDRAW_LANGUAGE_ID,
  NOVELAIDRAW_MONARCH_LANGUAGE,
  type MonacoAutoClosingPair,
  type MonacoLanguageConfiguration,
  type MonarchLanguageDefinition
} from './monarch';
export { preprocessDsl } from './parser/preprocess';
export { formatPlotTimeDiff } from './parser/plot-time';
export { parseMapDistanceHours, resolveMapEdgeLength } from './parser/map-distance';
export {
  EARTH_RADIUS_KM,
  computeGeoDistanceKm,
  formatGeoDistanceKm,
  parseLatLngString,
  projectGeoPoints,
  type GeoCoord,
  type ProjectedGeoResult
} from './parser/map-geo';
export { CURATED_LUCIDE_ICON_NAMES, resolveLucideIcon } from './renderer/lucide-icons';
export {
  enumerateHexRing,
  hexAxialDistance,
  hexAxialToRingSlot,
  hexRingSlotToAxial
} from './layout/panel-layout';
export {
  hasLineBreak,
  hasRubyOrBouten,
  parseNovelRichText,
  splitDisplayLines,
  stripNovelSyntax,
  type RichTextSegment
} from './utils/novel-text';

/**
 * novelaidraw DSL 文字列を構文検証し、構造化診断情報配列を返す
 */
export function validate(
  code: string,
  options?: Pick<ParseOptions, 'type'>
): NovelaidrawDiagnostic[] {
  return validateNovelaidraw(code, options?.type);
}

/**
 * novelaidraw DSL 文字列を構文解析し、Graph IR (中間表現) を返す
 */
export function parse(
  code: string,
  optionsOrSharedEntities?: ParseOptions | PersonNodeIR[]
): GraphIR {
  if (Array.isArray(optionsOrSharedEntities)) {
    return parseNovelaidraw(code, optionsOrSharedEntities);
  }
  return parseNovelaidraw(
    code,
    optionsOrSharedEntities?.sharedEntities,
    optionsOrSharedEntities?.type
  );
}

/**
 * Graph IR に対してレイアウト計算を実行し、座標確定済みグラフ構造を返す
 */
export async function layout(
  ir: GraphIR,
  options?: RenderOptions
): Promise<PositionedGraph> {
  return layoutGraph(ir, options);
}

/**
 * 座標確定済みグラフ構造から SVG 文字列を生成する
 */
export { renderSvgFromLayout };

/**
 * 例外を投げずに描画結果（正常 SVG またはエラー表示 SVG）と診断情報を返す
 */
export async function renderResult(
  code: string,
  options?: RenderOptions
): Promise<RenderResult> {
  try {
    const ir = parse(code, {
      type: options?.type,
      sharedEntities: options?.sharedEntities
    });
    const positioned = await layout(ir, options);
    return {
      svg: renderSvgFromLayout(positioned),
      hasError: false,
      diagnostics: [],
      warnings: positioned.plot?.warnings ?? ir.plot?.warnings
    };
  } catch (err) {
    const diagnostics: NovelaidrawDiagnostic[] =
      err instanceof NovelaidrawError
        ? err.diagnostics
        : [
            createDiagnostic(
              code,
              'semantic',
              1,
              1,
              err instanceof Error ? err.message : String(err)
            )
          ];
    return {
      svg: renderErrorSvg(code, diagnostics, options),
      hasError: true,
      diagnostics
    };
  }
}

/**
 * novelaidraw DSL 文字列をパース・レイアウトし、SVG 文字列として出力する
 */
export async function render(
  code: string,
  options?: RenderOptions
): Promise<string> {
  if (options?.errorMode === 'svg') {
    const result = await renderResult(code, options);
    return result.svg;
  }
  const ir = parse(code, {
    type: options?.type,
    sharedEntities: options?.sharedEntities
  });
  const positioned = await layout(ir, options);
  return renderSvgFromLayout(positioned);
}
