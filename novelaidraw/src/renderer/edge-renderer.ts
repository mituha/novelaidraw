import type { Point2D, PositionedEdge } from '../types';
import { renderRichTextSvg } from './rich-text';
import { buildRelationSpline, type RelationSplineOptions } from './spline';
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
 * 点配列を SVG path の d 属性文字列に変換する（家系図の直交ポリライン用）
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
 * 無向のノードペアキーを生成する
 */
function pairKey(a: string, b: string): string {
  return a <= b ? `${a}::${b}` : `${b}::${a}`;
}

/**
 * 元のポリライン上で指定点に最も近い線分上の点を求める
 */
function closestPointOnPolyline(points: Point2D[], target: Point2D): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];

  let best = points[0];
  let bestDistSq = Infinity;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const lenSq = abx * abx + aby * aby;
    const t = lenSq > 1e-6
      ? Math.max(0, Math.min(1, ((target.x - a.x) * abx + (target.y - a.y) * aby) / lenSq))
      : 0;
    const proj = { x: a.x + abx * t, y: a.y + aby * t };
    const dSq = (proj.x - target.x) ** 2 + (proj.y - target.y) ** 2;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = proj;
    }
  }
  return best;
}

/**
 * 同一ペア間の複数エッジ（双方向・並列）に対して、互いに交差せず外側へ膨らむ
 * スプラインオプションマップを算出する
 */
function computeRelationSplineOptionsMap(
  edges: PositionedEdge[]
): Map<string, RelationSplineOptions> {
  const result = new Map<string, RelationSplineOptions>();
  const groups = new Map<string, PositionedEdge[]>();

  for (const edge of edges) {
    if (edge.role !== 'relation' || edge.curveStyle === 'organic' || edge.points.length < 2) continue;
    const key = pairKey(edge.from, edge.to);
    const list = groups.get(key) ?? [];
    list.push(edge);
    groups.set(key, list);
  }

  for (const group of groups.values()) {
    if (group.length <= 1) continue;

    // グループ先頭エッジの始終点から基準法線ベクトルを作成
    const firstPts = group[0].points;
    const pStart = firstPts[0];
    const pEnd = firstPts[firstPts.length - 1];
    const dirFactor = group[0].from <= group[0].to ? 1 : -1;
    const dx = (pEnd.x - pStart.x) * dirFactor;
    const dy = (pEnd.y - pStart.y) * dirFactor;
    const len = Math.hypot(dx, dy) || 1;
    const refNormal: Point2D = { x: -dy / len, y: dx / len };

    // 各エッジの中点を refNormal へ射影した値で並べて外側に広げる
    const withProj = group.map((edge, idx) => {
      const mid = edge.points[Math.floor(edge.points.length / 2)];
      const proj = mid.x * refNormal.x + mid.y * refNormal.y;
      return { edge, proj, idx };
    });
    withProj.sort((a, b) => a.proj - b.proj || a.idx - b.idx);

    const n = withProj.length;
    for (let i = 0; i < n; i++) {
      // 中央から外側へ向けて ±18px ずつオフセット（交差しない紡錘カーブ）
      const centeredIndex = i - (n - 1) / 2;
      const arcOffset = centeredIndex * 32;
      result.set(withProj[i].edge.id, { arcOffset, refNormal });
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
  const relationOptionsMap = computeRelationSplineOptionsMap(edges);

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

    // 人物相関図エッジ (relation)：organic / layered それぞれのスタイルに応じて曲線・直線を描画
    const splineOpts: RelationSplineOptions | undefined = edge.curveStyle === 'organic'
      ? { curveStyle: 'organic', arcOffset: edge.arcOffset, refNormal: edge.refNormal }
      : relationOptionsMap.get(edge.id);
    const spline = buildRelationSpline(edge.points, splineOpts);
    const d = spline.pathD;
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
      let newCx: number;
      let newCy: number;
      let boxX: number;
      let boxY: number;

      if (edge.labelPlaced) {
        boxX = lbl.x;
        boxY = lbl.y;
        newCx = lbl.x + lbl.width / 2;
        newCy = lbl.y + lbl.height / 2;
      } else {
        const origCenter: Point2D = {
          x: lbl.x + lbl.width / 2,
          y: lbl.y + lbl.height / 2
        };
        // 元のポリラインに対するラベルのオフセット方向を保ったまま、スプライン曲線軌道へ追従させる
        const origOnLine = closestPointOnPolyline(edge.points, origCenter);
        const deltaX = Math.max(-20, Math.min(20, origCenter.x - origOnLine.x));
        const deltaY = Math.max(-20, Math.min(20, origCenter.y - origOnLine.y));
        const splineAnchor = spline.nearestPoint(origCenter);

        newCx = splineAnchor.x + deltaX;
        newCy = splineAnchor.y + deltaY;
        boxX = newCx - lbl.width / 2;
        boxY = newCy - lbl.height / 2;
      }

      elements.push(
        `<g class="nd-edge-label" data-edge-id="${escapeXml(edge.id)}">
  <rect x="${boxX.toFixed(1)}" y="${boxY.toFixed(1)}" width="${lbl.width}" height="${lbl.height}" rx="6" ry="6" fill="${palette.edgeLabelBg}" stroke="${palette.edgeLabelBorder}" stroke-width="1" opacity="0.94" />
  ${renderRichTextSvg(lbl.text, {
    x: Number(newCx.toFixed(1)),
    y: Number(newCy.toFixed(1)),
    textAnchor: 'middle',
    verticalAlign: 'middle',
    fill: palette.textPrimary,
    fontSize: 12,
    rubyFill: palette.textSecondary
  })}
</g>`
      );
    }
  }

  return {
    defs: Array.from(markerMap.values()).join('\n'),
    elements: elements.join('\n')
  };
}
