import { measureTextBlock } from '../layout/text-measure';
import type { Point2D, PositionedGraph, PositionedRadar } from '../types';
import { hasRubyOrBouten } from '../utils/novel-text';
import { renderNote } from './floor-renderer';
import { renderLucideIconSvg } from './lucide-icons';
import { renderRichTextSvg } from './rich-text';
import { escapeXml, type ThemePalette } from './themes';

function pointsAttr(pts: Point2D[]): string {
  return pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
}

/**
 * レーダーチャート (radar) の静的 SVG 本体を描画する
 */
export function renderRadarSvg(
  graph: PositionedGraph,
  radar: PositionedRadar,
  palette: ThemePalette
): string {
  const parts: string[] = [];

  // 1. サブタイトル（タイトルと系列名が両方ある場合、タイトル直下に表示）
  if (radar.subtitle) {
    const subY = hasRubyOrBouten(radar.subtitle) ? 16 : 12;
    const primaryColor = radar.series[0]?.color ?? palette.radarDefaultColor;
    parts.push(
      `<g class="nd-radar-subtitle">`,
      renderRichTextSvg(radar.subtitle, {
        x: graph.width / 2,
        y: subY,
        textAnchor: 'middle',
        fill: primaryColor,
        fontSize: 13,
        fontWeight: 600,
        rubyFill: palette.textSecondary
      }),
      `</g>`
    );
  }

  // 2. 同心多角形グリッド（直線ポリゴン）
  const gridLines: string[] = [];
  radar.gridPolygons.forEach((poly, idx) => {
    const isOuter = idx === radar.gridPolygons.length - 1;
    gridLines.push(
      `  <polygon points="${pointsAttr(poly)}" fill="none" stroke="${escapeXml(
        isOuter ? palette.radarAxisStroke : palette.radarGridStroke
      )}" stroke-width="${isOuter ? '1.4' : '1'}" />`
    );
  });
  parts.push(`<g class="nd-radar-grid">\n${gridLines.join('\n')}\n</g>`);

  // 3. 中心から各軸外周への直線（スポーク）
  const spokeLines = radar.axes.map(
    (ax) =>
      `  <line x1="${radar.cx.toFixed(1)}" y1="${radar.cy.toFixed(1)}" x2="${ax.outerX.toFixed(
        1
      )}" y2="${ax.outerY.toFixed(1)}" stroke="${escapeXml(palette.radarAxisStroke)}" stroke-width="1" />`
  );
  parts.push(`<g class="nd-radar-axes">\n${spokeLines.join('\n')}\n</g>`);

  // 4. 系列ポリゴン＆頂点マーカー
  const seriesBlocks: string[] = [];
  for (const s of radar.series) {
    const dots = s.points
      .map(
        (pt) =>
          `  <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.5" fill="${escapeXml(
            s.color
          )}" stroke="${escapeXml(palette.background)}" stroke-width="1.5" />`
      )
      .join('\n');
    seriesBlocks.push(
      `<g class="nd-radar-series" data-series-id="${escapeXml(s.series.id)}">
  <polygon points="${pointsAttr(s.points)}" fill="${escapeXml(s.color)}" fill-opacity="0.30" stroke="${escapeXml(
        s.color
      )}" stroke-width="2.5" stroke-linejoin="round" />
${dots}
</g>`
    );
  }
  parts.push(seriesBlocks.join('\n'));

  // 5. 各軸の外側ラベル（任意 Lucide アイコン ＋ 軸名 ＋ 値）
  const labelFontSize = 14;
  const iconSize = 14;
  const iconGap = 4;
  const axisLabelBlocks: string[] = [];

  for (const ax of radar.axes) {
    const combinedLabel = `${ax.axis.label} ${ax.valueText}`;
    const hasValidIcon = Boolean(
      ax.axis.icon &&
        renderLucideIconSvg(ax.axis.icon, {
          cx: 0,
          cy: 0,
          size: iconSize,
          stroke: palette.textSecondary,
          strokeWidth: 2
        })
    );

    if (hasValidIcon) {
      const textWidth = measureTextBlock(combinedLabel, labelFontSize).width;
      const totalWidth = iconSize + iconGap + textWidth;
      const startX =
        ax.textAnchor === 'middle'
          ? ax.labelX - totalWidth / 2
          : ax.textAnchor === 'start'
            ? ax.labelX
            : ax.labelX - totalWidth;
      const iconCx = startX + iconSize / 2;
      const iconCy = ax.labelY - iconSize / 2 + 2;
      const textX = startX + iconSize + iconGap;

      const positionedIcon = renderLucideIconSvg(ax.axis.icon!, {
        cx: iconCx,
        cy: iconCy,
        size: iconSize,
        stroke: palette.textSecondary,
        strokeWidth: 2
      });
      const textSvg = renderRichTextSvg(combinedLabel, {
        x: textX,
        y: ax.labelY,
        textAnchor: 'start',
        fill: palette.textPrimary,
        fontSize: labelFontSize,
        fontWeight: 600,
        rubyFill: palette.textSecondary
      });
      axisLabelBlocks.push(
        `<g class="nd-radar-axis-label" data-axis="${escapeXml(ax.axis.canonicalLabel)}">
  ${positionedIcon}
  ${textSvg}
</g>`
      );
    } else {
      const textSvg = renderRichTextSvg(combinedLabel, {
        x: ax.labelX,
        y: ax.labelY,
        textAnchor: ax.textAnchor,
        fill: palette.textPrimary,
        fontSize: labelFontSize,
        fontWeight: 600,
        rubyFill: palette.textSecondary
      });
      axisLabelBlocks.push(
        `<g class="nd-radar-axis-label" data-axis="${escapeXml(ax.axis.canonicalLabel)}">
  ${textSvg}
</g>`
      );
    }
  }
  parts.push(`<g class="nd-radar-labels">\n${axisLabelBlocks.join('\n')}\n</g>`);

  // 6. 吹き出し注釈
  if (graph.notes.length > 0) {
    const noteSvg = graph.notes.map((n) => renderNote(n, palette)).join('\n');
    parts.push(noteSvg);
  }

  return parts.join('\n');
}
