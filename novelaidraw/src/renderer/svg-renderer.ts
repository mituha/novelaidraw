import type { PositionedGraph } from '../types';
import { renderEdges } from './edge-renderer';
import { renderGroupNode, renderPersonNode, renderUnionNode } from './node-renderer';
import { escapeXml, THEME_PALETTES } from './themes';

/**
 * レイアウト確定済みの PositionedGraph から自己完結した SVG 文字列を生成する
 */
export function renderSvgFromLayout(graph: PositionedGraph): string {
  const palette = THEME_PALETTES[graph.theme] ?? THEME_PALETTES.dark;
  const { width, height, offsetY } = graph;

  const groupSvg = graph.groups
    .map((g) => renderGroupNode(g, palette))
    .join('\n');

  const { defs, elements: edgeSvg } = renderEdges(graph.edges, palette);

  const unionSvg = graph.unionNodes
    .map((u) => renderUnionNode(u, palette))
    .join('\n');

  const nodeSvg = graph.nodes
    .map((n) => renderPersonNode(n, palette))
    .join('\n');

  const titleSvg = graph.title
    ? `<text class="nd-title" x="${width / 2}" y="30" text-anchor="middle" fill="${palette.titleColor}" font-size="18" font-weight="700">${escapeXml(graph.title)}</text>`
    : '';

  const contentTransform = offsetY > 0 ? ` transform="translate(0, ${offsetY})"` : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" class="novelaidraw-svg nd-theme-${graph.theme}" style="max-width: 100%; height: auto; font-family: 'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Yu Gothic UI', 'Meiryo', sans-serif;">
<defs>
${defs}
</defs>
<rect x="0" y="0" width="${width}" height="${height}" rx="12" ry="12" fill="${palette.background}" />
${titleSvg}
<g class="nd-canvas"${contentTransform}>
${groupSvg}
${edgeSvg}
${unionSvg}
${nodeSvg}
</g>
</svg>`;
}
