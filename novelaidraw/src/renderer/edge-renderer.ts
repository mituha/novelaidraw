import type { Point2D, PositionedEdge } from '../types';
import { escapeXml, type ThemePalette } from './themes';

/**
 * 色文字列を安全な SVG ID 用サフィックスに変換する
 */
function colorToMarkerId(color: string, prefix: string): string {
  const sanitized = color.replace(/[^a-zA-Z0-9]/g, '_');
  return `${prefix}_${sanitized}`;
}

/**
 * エッジの色を決定する
 */
function resolveEdgeColor(edge: PositionedEdge, palette: ThemePalette): string {
  if (edge.color) return edge.color;
  if (edge.edgeType) {
    const preset = palette.edgePresets[edge.edgeType.toLowerCase()];
    if (preset) return preset;
  }
  return palette.edgeDefault;
}

/**
 * 点配列を SVG path の d 属性文字列に変換する
 */
function pointsToPathD(points: Point2D[]): string {
  if (points.length === 0) return '';
  return points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
}

/**
 * 直交・折れ線ポリラインを法線方向に平行移動した点列を生成する（婚姻二重線用）
 */
function offsetPolyline(points: Point2D[], offset: number): Point2D[] {
  if (points.length < 2) return points;

  const normals: Point2D[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const dx = points[i + 1].x - points[i].x;
    const dy = points[i + 1].y - points[i].y;
    const len = Math.hypot(dx, dy) || 1;
    normals.push({ x: -dy / len, y: dx / len });
  }

  const result: Point2D[] = [];
  for (let i = 0; i < points.length; i++) {
    if (i === 0) {
      result.push({
        x: points[0].x + normals[0].x * offset,
        y: points[0].y + normals[0].y * offset
      });
    } else if (i === points.length - 1) {
      const lastN = normals[normals.length - 1];
      result.push({
        x: points[i].x + lastN.x * offset,
        y: points[i].y + lastN.y * offset
      });
    } else {
      const n1 = normals[i - 1];
      const n2 = normals[i];
      result.push({
        x: points[i].x + (n1.x + n2.x) * offset,
        y: points[i].y + (n1.y + n2.y) * offset
      });
    }
  }
  return result;
}

/**
 * すべてのエッジで使用される矢印マーカー (<defs>) とエッジ SVG 要素を生成する
 */
export function renderEdges(
  edges: PositionedEdge[],
  palette: ThemePalette
): { defs: string; elements: string } {
  const markerMap = new Map<string, string>();
  const elements: string[] = [];

  const ensureMarker = (color: string, direction: 'end' | 'start'): string => {
    const id = colorToMarkerId(color, direction === 'end' ? 'nd_arrow_end' : 'nd_arrow_start');
    if (!markerMap.has(id)) {
      if (direction === 'end') {
        markerMap.set(
          id,
          `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
  <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="${escapeXml(color)}" />
</marker>`
        );
      } else {
        markerMap.set(
          id,
          `<marker id="${id}" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="7" markerHeight="7" orient="auto">
  <path d="M 10 1.5 L 1 5 L 10 8.5 z" fill="${escapeXml(color)}" />
</marker>`
        );
      }
    }
    return id;
  };

  for (const edge of edges) {
    if (edge.points.length < 2) continue;
    const color = resolveEdgeColor(edge, palette);

    if (edge.role === 'marriage') {
      if (edge.marriageKind === '=.=') {
        // 側室・事実婚・離婚など：破線
        const d = pointsToPathD(edge.points);
        elements.push(
          `<path class="nd-edge nd-marriage-sub" data-id="${escapeXml(edge.id)}" d="${d}" fill="none" stroke="${escapeXml(color)}" stroke-width="2" stroke-dasharray="5 4" />`
        );
      } else {
        // 正式な婚姻：二重線
        const line1 = pointsToPathD(offsetPolyline(edge.points, 2));
        const line2 = pointsToPathD(offsetPolyline(edge.points, -2));
        elements.push(
          `<g class="nd-edge nd-marriage" data-id="${escapeXml(edge.id)}">
  <path d="${line1}" fill="none" stroke="${escapeXml(color)}" stroke-width="1.6" />
  <path d="${line2}" fill="none" stroke="${escapeXml(color)}" stroke-width="1.6" />
</g>`
        );
      }
      continue;
    }

    if (edge.role === 'parent-child') {
      const d = pointsToPathD(edge.points);
      const dash = edge.childKind === '-.->' ? ' stroke-dasharray="5 4"' : '';
      elements.push(
        `<path class="nd-edge nd-parent-child" data-id="${escapeXml(edge.id)}" d="${d}" fill="none" stroke="${escapeXml(color)}" stroke-width="1.8"${dash} />`
      );
      continue;
    }

    // 人物相関図エッジ (relation)
    const d = pointsToPathD(edge.points);
    const arrow = edge.arrow ?? '-->';
    const strokeWidth = arrow === '==>' ? '2.8' : '1.8';
    const dash = arrow === '-.->' ? ' stroke-dasharray="6 4"' : '';

    let markerAttrs = '';
    if (arrow === '-->' || arrow === '==>' || arrow === '-.->') {
      const endId = ensureMarker(color, 'end');
      markerAttrs = ` marker-end="url(#${endId})"`;
    } else if (arrow === '<-->') {
      const startId = ensureMarker(color, 'start');
      const endId = ensureMarker(color, 'end');
      markerAttrs = ` marker-start="url(#${startId})" marker-end="url(#${endId})"`;
    }

    elements.push(
      `<path class="nd-edge nd-relation-edge" data-id="${escapeXml(edge.id)}" d="${d}" fill="none" stroke="${escapeXml(color)}" stroke-width="${strokeWidth}"${dash}${markerAttrs} />`
    );

    if (edge.label) {
      const lbl = edge.label;
      const cx = lbl.x + lbl.width / 2;
      const cy = lbl.y + lbl.height / 2 + 4;
      elements.push(
        `<g class="nd-edge-label" data-edge-id="${escapeXml(edge.id)}">
  <rect x="${lbl.x}" y="${lbl.y}" width="${lbl.width}" height="${lbl.height}" rx="6" ry="6" fill="${palette.edgeLabelBg}" stroke="${palette.edgeLabelBorder}" stroke-width="1" opacity="0.94" />
  <text x="${cx}" y="${cy}" text-anchor="middle" fill="${palette.textPrimary}" font-size="12">${escapeXml(lbl.text)}</text>
</g>`
      );
    }
  }

  return {
    defs: Array.from(markerMap.values()).join('\n'),
    elements: elements.join('\n')
  };
}
