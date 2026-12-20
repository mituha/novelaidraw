import { measureTextBlock } from '../layout/text-measure';
import type {
  PositionedGraph,
  PositionedPanel,
  PositionedPanelCell,
  PositionedPanelEdge
} from '../types';
import { hasLineBreak, hasRubyOrBouten } from '../utils/novel-text';
import { renderNote } from './floor-renderer';
import { renderLucideIconSvg } from './lucide-icons';
import { renderRichTextSvg } from './rich-text';
import { escapeXml, type ThemePalette } from './themes';

function pointsAttr(pts: Array<{ x: number; y: number }>): string {
  return pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

/**
 * 固定サイズのパネルマスに収まるよう、必要に応じて自動改行・フォントサイズ縮小を行う
 */
function fitPanelLabel(
  rawLabel: string,
  maxWidth: number,
  hasIcon: boolean
): { text: string; fontSize: number } {
  // ルビ・傍点または明示改行がある場合は自動分割せずフォントサイズのみ調整
  if (hasLineBreak(rawLabel) || hasRubyOrBouten(rawLabel)) {
    const baseSize = hasIcon ? 11.5 : 13;
    const m = measureTextBlock(rawLabel, baseSize);
    if (m.width <= maxWidth) return { text: rawLabel, fontSize: baseSize };
    const ratio = maxWidth / Math.max(1, m.width);
    return { text: rawLabel, fontSize: Math.max(9, Math.floor(baseSize * ratio * 10) / 10) };
  }

  const startSize = hasIcon ? 11.5 : 13;
  if (measureTextBlock(rawLabel, startSize).width <= maxWidth) {
    return { text: rawLabel, fontSize: startSize };
  }

  // やや縮小して 1 行で収まればそのまま
  const midSize = hasIcon ? 10.5 : 11.5;
  if (measureTextBlock(rawLabel, midSize).width <= maxWidth) {
    return { text: rawLabel, fontSize: midSize };
  }

  // 2〜3 行へ文字単位で自動折り返し
  const wrapSize = hasIcon ? 9.5 : 10.5;
  const chars = Array.from(rawLabel);
  const lines: string[] = [];
  let cur = '';
  for (const ch of chars) {
    const next = cur + ch;
    if (cur.length > 0 && measureTextBlock(next, wrapSize).width > maxWidth) {
      lines.push(cur);
      cur = ch;
    } else {
      cur = next;
    }
  }
  if (cur.length > 0) lines.push(cur);

  // 最大 3 行まで（それ以上はさらに縮小）
  const wrapped = lines.slice(0, 3).join('/n');
  const maxLineW = Math.max(...lines.slice(0, 3).map((l) => measureTextBlock(l, wrapSize).width));
  const finalSize =
    maxLineW > maxWidth ? Math.max(8.5, Math.floor((wrapSize * maxWidth) / maxLineW * 10) / 10) : wrapSize;
  return { text: wrapped, fontSize: finalSize };
}

function renderPanelShapeSvg(
  cell: PositionedPanelCell,
  shape: 'hex' | 'square',
  fill: string,
  stroke: string,
  strokeWidth: number,
  extraAttrs = ''
): string {
  if (shape === 'square') {
    return `<rect x="${cell.x.toFixed(1)}" y="${cell.y.toFixed(1)}" width="${cell.width.toFixed(1)}" height="${cell.height.toFixed(1)}" rx="10" ry="10" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}"${extraAttrs} />`;
  }
  return `<polygon points="${pointsAttr(cell.points)}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linejoin="round"${extraAttrs} />`;
}

function renderPanelEdge(edge: PositionedPanelEdge, palette: ThemePalette): string {
  const stroke = edge.color ?? palette.panelEdgeStroke;
  const dash = !edge.isAdjacent || edge.arrow === '-.->' ? ' stroke-dasharray="5 4"' : '';
  const width = edge.arrow === '==>' ? 3.8 : 2.6;
  return `<line class="nd-panel-edge" data-from="${escapeXml(edge.from)}" data-to="${escapeXml(edge.to)}" x1="${edge.x1.toFixed(1)}" y1="${edge.y1.toFixed(1)}" x2="${edge.x2.toFixed(1)}" y2="${edge.y2.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="${width}" stroke-linecap="round"${dash} />`;
}

function renderPanelCell(
  cell: PositionedPanelCell,
  shape: 'hex' | 'square',
  palette: ThemePalette
): string {
  const node = cell.node!;
  const statusLower = (node.status ?? '').trim().toLowerCase();
  const isLocked = ['locked', 'unacquired', '未取得', '未解放', '施錠'].includes(statusLower);
  const isActive = ['active', 'acquired', '取得済', '解放', '強調'].includes(statusLower);
  const isDeceased = ['deceased', 'disabled', '無効', '故人'].includes(statusLower);

  const defaultFill =
    cell.ring === 0
      ? palette.panelCenterFill
      : palette.panelRingFills[(cell.ring - 1) % palette.panelRingFills.length];
  const fill = cell.fillColor ?? defaultFill;
  const stroke = isActive ? '#facc15' : palette.panelStroke;
  const strokeWidth = isActive ? 2.6 : 1.5;
  const extraAttrs =
    isLocked || isDeceased
      ? ' fill-opacity="0.38" stroke-dasharray="4 3"'
      : '';

  const textColor = isLocked || isDeceased ? palette.textSecondary : palette.panelTextOnFill;
  const hasIcon = Boolean(node.icon);
  const maxLabelW = shape === 'hex' ? 68 : 74;
  const fitted = fitPanelLabel(node.name, maxLabelW, hasIcon);

  const iconSvg = hasIcon
    ? renderLucideIconSvg(node.icon, {
        cx: cell.cx,
        cy: cell.cy - 13,
        size: 18,
        stroke: textColor,
        strokeWidth: 2
      })
    : '';

  const labelCy = hasIcon ? cell.cy + 12 : cell.cy;
  const labelSvg = renderRichTextSvg(fitted.text, {
    x: Number(cell.cx.toFixed(1)),
    y: Number(labelCy.toFixed(1)),
    textAnchor: 'middle',
    verticalAlign: 'middle',
    fill: textColor,
    fontSize: fitted.fontSize,
    fontWeight: 700,
    rubyFill: textColor
  });

  const roleSvg = node.role
    ? renderRichTextSvg(node.role, {
        x: Number(cell.cx.toFixed(1)),
        y: Number((cell.cy + (hasIcon ? 26 : 22)).toFixed(1)),
        textAnchor: 'middle',
        fill: textColor,
        fontSize: 9,
        fontWeight: 500
      })
    : '';

  const statusClass = isLocked ? ' nd-panel-locked' : isActive ? ' nd-panel-active' : '';
  return `<g class="nd-panel-cell${statusClass}" data-id="${escapeXml(node.id)}" data-ring="${cell.ring}" data-slot="${cell.slot}">
  ${renderPanelShapeSvg(cell, shape, fill, stroke, strokeWidth, extraAttrs)}
  ${iconSvg}
  ${labelSvg}
  ${roleSvg}
</g>`;
}

/**
 * レイアウト確定済みの均一パネル図（PositionedPanel）を SVG 文字列へ描画する
 */
export function renderPanelSvg(graph: PositionedGraph, panel: PositionedPanel, palette: ThemePalette): string {
  const emptySvg = panel.showGrid
    ? panel.emptyCells
        .map(
          (c) =>
            `<g class="nd-panel-empty" data-ring="${c.ring}" data-slot="${c.slot}">${renderPanelShapeSvg(c, panel.shape, 'none', palette.panelGridStroke, 1.3, ' opacity="0.65"')}</g>`
        )
        .join('\n')
    : '';

  const edgeSvg = panel.edges.map((e) => renderPanelEdge(e, palette)).join('\n');
  const cellSvg = panel.cells.map((c) => renderPanelCell(c, panel.shape, palette)).join('\n');
  const noteSvg = graph.notes.map((n) => renderNote(n, palette)).join('\n');

  return [emptySvg, edgeSvg, cellSvg, noteSvg].filter((s) => s.length > 0).join('\n');
}
