export type {
  CardinalDirection,
  CompassPosition,
  DiagramDirection,
  DiagramKind,
  DiagramMetadata,
  DiagramTheme,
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
  Point2D,
  PositionedEdge,
  PositionedEdgeRole,
  PositionedFloorDoor,
  PositionedFloorItem,
  PositionedFloorWindow,
  PositionedGraph,
  PositionedGroup,
  PositionedLabel,
  PositionedNote,
  PositionedPersonNode,
  PositionedRoom,
  PositionedUnionNode,
  RelationArrowKind,
  RelationEdgeIR,
  RenderOptions
} from './types';

import { layoutGraph } from './layout/index';
import { parseNovelaidraw } from './parser/ast-to-ir';
import { renderSvgFromLayout } from './renderer/svg-renderer';
import type { GraphIR, PositionedGraph, RenderOptions } from './types';

/**
 * novelaidraw DSL 文字列を構文解析し、Graph IR (中間表現) を返す
 */
export function parse(code: string): GraphIR {
  return parseNovelaidraw(code);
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
 * novelaidraw DSL 文字列をパース・レイアウトし、SVG 文字列として出力する
 */
export async function render(
  code: string,
  options?: RenderOptions
): Promise<string> {
  const ir = parse(code);
  const positioned = await layout(ir, options);
  return renderSvgFromLayout(positioned);
}
