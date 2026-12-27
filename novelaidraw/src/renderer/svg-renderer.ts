import type { PositionedGraph } from '../types';
import { hasRubyOrBouten } from '../utils/novel-text';
import { renderEdges } from './edge-renderer';
import {
  renderCompass,
  renderCorridorFloor,
  renderCorridorWall,
  renderDoor,
  renderFloorItem,
  renderFloorPerson,
  renderNote,
  renderRoom,
  renderWindow
} from './floor-renderer';
import { renderGroupNode, renderPersonNode, renderUnionNode } from './node-renderer';
import { renderMapSvg } from './map-renderer';
import { renderPanelSvg } from './panel-renderer';
import { renderPlotSvg } from './plot-renderer';
import { renderRadarSvg } from './radar-renderer';
import { renderRichTextSvg } from './rich-text';
import { THEME_PALETTES } from './themes';

/**
 * レイアウト確定済みの PositionedGraph から自己完結した SVG 文字列を生成する
 */
export function renderSvgFromLayout(graph: PositionedGraph): string {
  const palette = THEME_PALETTES[graph.theme] ?? THEME_PALETTES.dark;
  const { width, height, offsetY } = graph;

  const { defs, elements: edgeSvg } = renderEdges(graph.edges, palette);
  const noteSvg = graph.notes.map((n) => renderNote(n, palette)).join('\n');

  let bodySvg = '';
  if (graph.kind === 'plot' && graph.plot) {
    bodySvg = renderPlotSvg(graph.plot, palette);
  } else if (graph.kind === 'map' && graph.map) {
    bodySvg = renderMapSvg(graph, graph.map, palette);
  } else if (graph.kind === 'panel' && graph.panel) {
    bodySvg = renderPanelSvg(graph, graph.panel, palette);
  } else if (graph.kind === 'radar' && graph.radar) {
    bodySvg = renderRadarSvg(graph, graph.radar, palette);
  } else if (graph.kind === 'floor') {
    const corridorWallSvg = (graph.corridors ?? []).map((c) => renderCorridorWall(c, palette)).join('\n');
    const roomSvg = graph.rooms.map((r) => renderRoom(r, palette)).join('\n');
    const corridorFloorSvg = (graph.corridors ?? []).map((c) => renderCorridorFloor(c, palette)).join('\n');
    const windowSvg = graph.windows.map((w) => renderWindow(w, palette)).join('\n');
    const doorSvg = graph.doors.map((d) => renderDoor(d, palette)).join('\n');
    const itemSvg = graph.items.map((it) => renderFloorItem(it, palette)).join('\n');
    const personSvg = graph.nodes.map((n) => renderFloorPerson(n, palette)).join('\n');
    const compassSvg = graph.showCompass ? renderCompass(width, palette) : '';

    bodySvg = [corridorWallSvg, roomSvg, corridorFloorSvg, windowSvg, itemSvg, doorSvg, edgeSvg, personSvg, noteSvg, compassSvg]
      .filter((s) => s.length > 0)
      .join('\n');
  } else {
    const groupSvg = graph.groups.map((g) => renderGroupNode(g, palette)).join('\n');
    const unionSvg = graph.unionNodes.map((u) => renderUnionNode(u, palette)).join('\n');
    const nodeSvg = graph.nodes.map((n) => renderPersonNode(n, palette)).join('\n');

    bodySvg = [groupSvg, edgeSvg, unionSvg, nodeSvg, noteSvg]
      .filter((s) => s.length > 0)
      .join('\n');
  }

  const titleSvg = graph.title
    ? renderRichTextSvg(graph.title, {
        x: width / 2,
        y: hasRubyOrBouten(graph.title) ? 31 : 25,
        textAnchor: 'middle',
        fill: palette.titleColor,
        fontSize: 18,
        fontWeight: 700,
        className: 'nd-title',
        rubyFill: palette.textSecondary
      })
    : '';

  const contentTransform = offsetY > 0 ? ` transform="translate(0, ${offsetY})"` : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="novelaidraw-svg nd-theme-${graph.theme}" style="max-width: 100%; height: auto; font-family: 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Yu Gothic UI', 'Meiryo', sans-serif;">
<defs>
${defs}
</defs>
<rect x="0" y="0" width="${width}" height="${height}" rx="12" ry="12" fill="${palette.background}" />
${titleSvg}
<g class="nd-canvas"${contentTransform}>
${bodySvg}
</g>
</svg>`;
}
