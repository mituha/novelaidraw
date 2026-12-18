import { measureTextBlock } from '../layout/text-measure';
import { formatGeoDistanceKm } from '../parser/map-geo';
import type {
  DiagramTheme,
  MapAreaTerrain,
  PositionedGraph,
  PositionedMap,
  PositionedMapArea,
  PositionedMapLine,
  PositionedMapPlace
} from '../types';
import { renderCompass, renderNote } from './floor-renderer';
import { renderLucideIconSvg } from './lucide-icons';
import { renderRichTextSvg } from './rich-text';
import { escapeXml, type ThemePalette } from './themes';

interface TerrainStyle {
  fill: string;
  stroke: string;
  text: string;
  stampIcon?: string;
}

function getTerrainStyle(terrain: MapAreaTerrain, theme: DiagramTheme, palette: ThemePalette): TerrainStyle {
  const isDark = theme === 'dark';
  const isSepia = theme === 'sepia';

  switch (terrain) {
    case 'forest':
      return {
        fill: isDark ? 'rgba(34, 197, 94, 0.16)' : isSepia ? 'rgba(134, 168, 98, 0.36)' : 'rgba(134, 239, 172, 0.35)',
        stroke: isDark ? '#4ade80' : isSepia ? '#5c7a3e' : '#15803d',
        text: isDark ? '#86efac' : isSepia ? '#435b2d' : '#166534',
        stampIcon: 'TreePine'
      };
    case 'mountain':
    case 'highland':
      return {
        fill: isDark ? 'rgba(148, 163, 184, 0.18)' : isSepia ? 'rgba(182, 198, 134, 0.42)' : 'rgba(203, 213, 225, 0.42)',
        stroke: isDark ? '#94a3b8' : isSepia ? '#7f8f58' : '#64748b',
        text: isDark ? '#cbd5e1' : isSepia ? '#556338' : '#334155',
        stampIcon: 'Mountain'
      };
    case 'sea':
    case 'lake':
      return {
        fill: isDark ? 'rgba(14, 165, 233, 0.22)' : isSepia ? 'rgba(111, 168, 201, 0.34)' : 'rgba(125, 211, 252, 0.36)',
        stroke: isDark ? '#38bdf8' : isSepia ? '#4d82a3' : '#0284c7',
        text: isDark ? '#7dd3fc' : isSepia ? '#2f5a75' : '#0369a1',
        stampIcon: 'Waves'
      };
    case 'desert':
      return {
        fill: isDark ? 'rgba(245, 158, 11, 0.16)' : isSepia ? 'rgba(224, 186, 120, 0.42)' : 'rgba(253, 230, 138, 0.44)',
        stroke: isDark ? '#fbbf24' : isSepia ? '#b07d38' : '#d97706',
        text: isDark ? '#fde68a' : isSepia ? '#7c531c' : '#92400e',
        stampIcon: 'Sun'
      };
    case 'island':
      return {
        fill: isDark ? 'rgba(56, 189, 248, 0.14)' : isSepia ? 'rgba(198, 190, 142, 0.42)' : 'rgba(167, 243, 208, 0.34)',
        stroke: isDark ? '#38bdf8' : isSepia ? '#7a7b4f' : '#0d9488',
        text: isDark ? '#99f6e4' : isSepia ? '#545534' : '#115e59'
      };
    case 'territory':
      return {
        fill: isDark ? 'rgba(168, 85, 247, 0.14)' : isSepia ? 'rgba(196, 148, 120, 0.26)' : 'rgba(196, 181, 253, 0.28)',
        stroke: isDark ? '#c084fc' : isSepia ? '#9c5d43' : '#7c3aed',
        text: isDark ? '#d8b4fe' : isSepia ? '#733e29' : '#5b21b6'
      };
    case 'plain':
    case 'default':
    default:
      return {
        fill: palette.mapAreaFill,
        stroke: palette.mapAreaStroke,
        text: isDark ? '#cbd5e1' : isSepia ? '#5c6b3c' : '#334155'
      };
  }
}

function renderMapArea(areaPos: PositionedMapArea, theme: DiagramTheme, palette: ThemePalette): string {
  const { area, pathD, labelX, labelY, stamps } = areaPos;
  const style = getTerrainStyle(area.terrain, theme, palette);
  const fill = area.color ? `${escapeXml(area.color)}` : style.fill;
  const fillOp = area.color ? ' fill-opacity="0.22"' : '';
  const stroke = area.color ?? style.stroke;
  const dash = area.terrain === 'sea' || area.terrain === 'lake' ? '6 4' : '4 5';

  const stampsSvg =
    style.stampIcon && stamps.length > 0
      ? stamps
          .map((st) =>
            renderLucideIconSvg(style.stampIcon, {
              cx: st.x,
              cy: st.y,
              size: 16 * st.scale,
              stroke,
              strokeWidth: 1.7,
              opacity: theme === 'dark' ? 0.34 : 0.42
            })
          )
          .join('\n  ')
      : '';

  const labelSvg = area.label
    ? renderRichTextSvg(area.label, {
        x: Number(labelX.toFixed(1)),
        y: Number(labelY.toFixed(1)),
        textAnchor: 'middle',
        fill: area.color ?? style.text,
        fontSize: 13.5,
        fontWeight: 700,
        rubyFill: palette.textSecondary
      })
    : '';

  return `<g class="nd-map-area nd-terrain-${escapeXml(area.terrain)}" data-id="${escapeXml(area.id)}">
  <path d="${pathD}" fill="${fill}"${fillOp} stroke="${escapeXml(stroke)}" stroke-width="1.8" stroke-dasharray="${dash}" stroke-linejoin="round" />
  ${stampsSvg}
  ${labelSvg}
</g>`;
}

function renderMapLine(line: PositionedMapLine, palette: ThemePalette): string {
  const { kind, pathD, label, labelX, labelY, color, arrowEnd, samplePoints } = line;

  let stroke = color ?? palette.mapRoad;
  let strokeWidth = 2.6;
  let dash = '7 6';
  let opacity = 0.92;
  let extraPaths = '';

  switch (kind) {
    case 'river':
      stroke = color ?? palette.mapRiver;
      strokeWidth = 7.5;
      dash = '';
      opacity = 0.72;
      break;
    case 'sea':
      stroke = color ?? palette.mapSea;
      strokeWidth = 2.4;
      dash = '5 6';
      opacity = 0.85;
      break;
    case 'coast':
      stroke = color ?? palette.mapSea;
      strokeWidth = 3.2;
      dash = '';
      opacity = 0.78;
      extraPaths = `<path d="${pathD}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="7.5" stroke-linecap="round" opacity="0.22" />`;
      break;
    case 'highway':
      stroke = color ?? palette.mapRoad;
      strokeWidth = 3.8;
      dash = '';
      opacity = 0.95;
      break;
    case 'path':
      stroke = color ?? palette.mapRoad;
      strokeWidth = 1.8;
      dash = '3 4';
      opacity = 0.82;
      break;
    case 'border':
      stroke = color ?? palette.mapBorder;
      strokeWidth = 2.2;
      dash = '10 4 2 4';
      opacity = 0.85;
      break;
    case 'mountain':
      stroke = color ?? palette.mapMountain;
      strokeWidth = 1.6;
      dash = '2 4';
      opacity = 0.55;
      if (samplePoints && samplePoints.length > 0) {
        extraPaths = samplePoints
          .map(
            (pt) =>
              `<path d="M ${(pt.x - 7).toFixed(1)} ${(pt.y + 4).toFixed(1)} L ${pt.x.toFixed(1)} ${(pt.y - 6).toFixed(1)} L ${(pt.x + 7).toFixed(1)} ${(pt.y + 4).toFixed(1)}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity="0.88" />`
          )
          .join('\n  ');
      }
      break;
    case 'road':
    default:
      stroke = color ?? palette.mapRoad;
      strokeWidth = 2.6;
      dash = '7 6';
      opacity = 0.92;
      break;
  }

  const dashAttr = dash ? ` stroke-dasharray="${dash}"` : '';

  let arrowSvg = '';
  if (arrowEnd) {
    const aLen = 10;
    const aHalf = 0.48;
    const x1 = arrowEnd.x - Math.cos(arrowEnd.angle - aHalf) * aLen;
    const y1 = arrowEnd.y - Math.sin(arrowEnd.angle - aHalf) * aLen;
    const x2 = arrowEnd.x - Math.cos(arrowEnd.angle + aHalf) * aLen;
    const y2 = arrowEnd.y - Math.sin(arrowEnd.angle + aHalf) * aLen;
    arrowSvg = `<polygon points="${arrowEnd.x.toFixed(1)},${arrowEnd.y.toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}" fill="${escapeXml(stroke)}" />`;
  }

  let labelSvg = '';
  if (label && label.trim().length > 0) {
    const metrics = measureTextBlock(label, 11);
    const pillW = Math.max(36, metrics.width + 14);
    const pillH = Math.max(20, metrics.height + 6);
    const pillStroke = kind === 'river' || kind === 'sea' || kind === 'coast' ? stroke : palette.mapFrameBorder;
    const textFill = kind === 'river' || kind === 'sea' || kind === 'coast' ? stroke : palette.textPrimary;
    labelSvg = `<g class="nd-map-line-label">
    <rect x="${(labelX - pillW / 2).toFixed(1)}" y="${(labelY - pillH / 2).toFixed(1)}" width="${pillW.toFixed(1)}" height="${pillH.toFixed(1)}" rx="10" fill="${palette.edgeLabelBg}" fill-opacity="0.92" stroke="${escapeXml(pillStroke)}" stroke-width="1.1" />
    ${renderRichTextSvg(label, {
      x: Number(labelX.toFixed(1)),
      y: Number(labelY.toFixed(1)),
      textAnchor: 'middle',
      verticalAlign: 'middle',
      fill: textFill,
      fontSize: 11,
      fontWeight: 600,
      rubyFill: palette.textSecondary
    })}
  </g>`;
  }

  return `<g class="nd-map-line nd-route-${escapeXml(kind)}" data-id="${escapeXml(line.id)}">
  <path d="${pathD}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"${dashAttr} opacity="${opacity}" />
  ${extraPaths}
  ${arrowSvg}
  ${labelSvg}
</g>`;
}

function renderMapPlace(placePos: PositionedMapPlace, palette: ThemePalette): string {
  const { place, cx, cy, radius } = placePos;
  const accent = place.color ?? palette.mapMarkerStroke;
  const iconSize = place.size === 'large' ? 22 : place.size === 'small' ? 14 : 18;
  const fontSize = place.size === 'large' ? 14 : place.size === 'small' ? 11.5 : 13;
  const labelY = cy + radius + 16;

  const iconSvg = renderLucideIconSvg(place.icon, {
    cx,
    cy,
    size: iconSize,
    stroke: accent,
    strokeWidth: place.size === 'large' ? 2.1 : 2
  });

  // 背景ハロー付きラベル（経路やエリア線に重なってもくっきり読める）
  const nameHalo = `<g stroke="${escapeXml(palette.mapLabelHalo)}" stroke-width="4" stroke-linejoin="round" paint-order="stroke">
    ${renderRichTextSvg(place.name, {
      x: Number(cx.toFixed(1)),
      y: Number(labelY.toFixed(1)),
      textAnchor: 'middle',
      fill: palette.textPrimary,
      fontSize,
      fontWeight: 700,
      rubyFill: palette.textSecondary
    })}
  </g>`;

  const roleSvg = place.role
    ? `<g stroke="${escapeXml(palette.mapLabelHalo)}" stroke-width="3" stroke-linejoin="round" paint-order="stroke">
    ${renderRichTextSvg(place.role, {
      x: Number(cx.toFixed(1)),
      y: Number((labelY + 13).toFixed(1)),
      textAnchor: 'middle',
      fill: palette.textSecondary,
      fontSize: 10,
      fontWeight: 500
    })}
  </g>`
    : '';

  const geoAttrs =
    place.lat !== undefined && place.lng !== undefined
      ? ` data-lat="${escapeXml(String(place.lat))}" data-lng="${escapeXml(String(place.lng))}"`
      : '';

  return `<g class="nd-map-place nd-place-${escapeXml(place.size)}" data-id="${escapeXml(place.id)}"${geoAttrs}>
  <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${radius}" fill="${palette.mapMarkerBg}" stroke="${escapeXml(accent)}" stroke-width="${place.size === 'large' ? 2.6 : 2.1}" />
  ${iconSvg}
  ${nameHalo}
  ${roleSvg}
</g>`;
}

/**
 * レイアウト確定済みの簡易地図（PositionedMap）を SVG 文字列へ描画する
 */
export function renderMapSvg(graph: PositionedGraph, map: PositionedMap, palette: ThemePalette): string {
  const innerH = Math.max(120, graph.height - graph.offsetY);
  const frameSvg = `<rect x="8" y="8" width="${(graph.width - 16).toFixed(1)}" height="${(innerH - 16).toFixed(1)}" rx="14" fill="${palette.mapPaperBg}" stroke="${palette.mapFrameBorder}" stroke-width="1.4" />`;

  const areaSvg = map.areas.map((a) => renderMapArea(a, graph.theme, palette)).join('\n');
  const lineSvg = map.lines.map((ln) => renderMapLine(ln, palette)).join('\n');
  const placeSvg = map.places.map((p) => renderMapPlace(p, palette)).join('\n');
  const noteSvg = graph.notes.map((n) => renderNote(n, palette)).join('\n');
  const compassSvg = map.showCompass ? renderCompass(graph.width, palette) : '';

  let scaleSvg = '';
  if (map.scaleNote) {
    scaleSvg = `<text x="22" y="${(innerH - 18).toFixed(1)}" fill="${palette.textSecondary}" font-size="11.5" font-weight="500" opacity="0.88">${escapeXml(map.scaleNote)}</text>`;
  } else if (map.geoMeta?.scaleBarKm !== undefined && map.geoMeta.scaleBarPx !== undefined) {
    const sx = 24;
    const sy = innerH - 20;
    const sw = map.geoMeta.scaleBarPx;
    const barLabel = formatGeoDistanceKm(map.geoMeta.scaleBarKm);
    scaleSvg = `<g class="nd-map-scalebar" opacity="0.88">
  <path d="M ${sx} ${(sy - 5).toFixed(1)} L ${sx} ${sy.toFixed(1)} L ${(sx + sw).toFixed(1)} ${sy.toFixed(1)} L ${(sx + sw).toFixed(1)} ${(sy - 5).toFixed(1)}" fill="none" stroke="${palette.textSecondary}" stroke-width="1.6" stroke-linecap="square" />
  <text x="${(sx + sw / 2).toFixed(1)}" y="${(sy - 7).toFixed(1)}" text-anchor="middle" fill="${palette.textSecondary}" font-size="10.5" font-weight="600">${escapeXml(barLabel)}</text>
</g>`;
  }

  const innerContent = [frameSvg, areaSvg, lineSvg, placeSvg, noteSvg, compassSvg, scaleSvg]
    .filter((s) => s.length > 0)
    .join('\n');

  if (map.geoMeta) {
    return `<g class="nd-map-root" data-geo-center-lat="${escapeXml(String(map.geoMeta.centerLat))}" data-geo-center-lng="${escapeXml(String(map.geoMeta.centerLng))}" data-geo-px-per-km="${escapeXml(map.geoMeta.pxPerKm.toFixed(6))}">\n${innerContent}\n</g>`;
  }
  return innerContent;
}
