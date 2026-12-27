import ELK from 'elkjs/lib/elk.bundled.js';
import type { DiagramDirection, GraphIR, PositionedGraph, RenderOptions } from '../types';
import { buildFamilyElkGraph, convertFamilyLayoutToPositioned } from './family-layout';
import { layoutFloorDiagram } from './floor-layout';
import { layoutMapDiagram } from './map-layout';
import { layoutPanelDiagram } from './panel-layout';
import { layoutPlotDiagram } from './plot-layout';
import { layoutRadarDiagram } from './radar-layout';
import { buildRelationElkGraph, convertRelationLayoutToPositioned } from './relation-layout';
import { layoutRelationOrganic } from './relation-organic-layout';

const elkInstance = new ELK();

/**
 * Graph IR に対して ELKjs レイアウト計算を実行し、確定座標付きの PositionedGraph を返す
 */
export async function layoutGraph(
  ir: GraphIR,
  options: RenderOptions = {}
): Promise<PositionedGraph> {
  const defaultDirection: DiagramDirection = ir.kind === 'family' ? 'DOWN' : 'RIGHT';
  const direction = options.direction ?? ir.metadata.direction ?? defaultDirection;
  const theme = options.theme ?? ir.metadata.theme ?? 'dark';
  const layout = options.layout ?? ir.metadata.layout ?? (ir.kind === 'plot' ? 'layered' : 'organic');
  const view = options.view ?? ir.metadata.view;
  const groupBy = options.groupBy ?? ir.metadata.groupBy;
  const order = options.order ?? ir.metadata.order;
  const title = options.title ?? ir.metadata.title;
  const padding = options.padding ?? ir.metadata.padding ?? 14;

  const effectiveIR: GraphIR = {
    ...ir,
    metadata: {
      ...ir.metadata,
      title,
      theme,
      direction,
      layout,
      view,
      groupBy,
      order,
      padding
    }
  };

  if (effectiveIR.kind === 'plot') {
    return await layoutPlotDiagram(effectiveIR, direction, padding, {
      view,
      groupBy,
      order,
      layout,
      elkInstance
    });
  }

  if (effectiveIR.kind === 'family') {
    const { elkGraph, generations } = buildFamilyElkGraph(effectiveIR, direction);
    const laidOut = await elkInstance.layout(elkGraph);
    return convertFamilyLayoutToPositioned(effectiveIR, laidOut, generations, direction, padding);
  }

  if (effectiveIR.kind === 'floor') {
    return layoutFloorDiagram(effectiveIR, direction, padding);
  }

  if (effectiveIR.kind === 'map') {
    return layoutMapDiagram(effectiveIR, direction, padding);
  }

  if (effectiveIR.kind === 'panel') {
    return layoutPanelDiagram(effectiveIR, direction, padding);
  }

  if (effectiveIR.kind === 'radar') {
    return layoutRadarDiagram(effectiveIR, direction, padding);
  }

  if (layout === 'layered') {
    const { elkGraph } = buildRelationElkGraph(effectiveIR, direction);
    const laidOut = await elkInstance.layout(elkGraph);
    return convertRelationLayoutToPositioned(effectiveIR, laidOut, direction, padding);
  }

  return layoutRelationOrganic(elkInstance, effectiveIR, direction, padding);
}
