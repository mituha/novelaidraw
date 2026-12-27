import type {
  CardinalDirection,
  CompassPosition,
  FloorStairFlow,
  Point2D,
  PositionedFloorCorridor,
  PositionedFloorDoor,
  PositionedFloorItem,
  PositionedFloorWindow,
  PositionedNote,
  PositionedPersonNode,
  PositionedRoom
} from '../types';
import { measureTextBlock } from '../layout/text-measure';
import { hasRubyOrBouten } from '../utils/novel-text';
import { renderRichTextSvg } from './rich-text';
import { escapeXml, type ThemePalette } from './themes';

/**
 * 右上に方位コンパス記号 (N ↑) を描画する
 */
export function renderCompass(canvasWidth: number, palette: ThemePalette): string {
  const cx = canvasWidth - 34;
  const cy = 34;
  return `<g class="nd-floor-compass" transform="translate(${cx}, ${cy})">
  <circle cx="0" cy="0" r="16" fill="${palette.cardBg}" stroke="${palette.floorWallStroke}" stroke-width="1.2" opacity="0.9" />
  <path d="M 0 -10 L 4 2 L 0 -1 L -4 2 Z" fill="${palette.floorDoorColor}" />
  <text x="0" y="12" text-anchor="middle" fill="${palette.textPrimary}" font-size="9" font-weight="700">N</text>
</g>`;
}

type StairKind = 'stairs' | 'stairs-u' | 'stairs-l' | 'spiral';

function isStairShape(shape?: string): shape is StairKind {
  return shape === 'stairs' || shape === 'stairs-u' || shape === 'stairs-l' || shape === 'spiral';
}

function compassToAngleDeg(dir?: CompassPosition): number {
  switch (dir) {
    case 'N': return -90;
    case 'NE': return -45;
    case 'E': return 0;
    case 'SE': return 45;
    case 'S': return 90;
    case 'SW': return 135;
    case 'W': return 180;
    case 'NW': return -135;
    default: return 0;
  }
}

/**
 * 矢印の先端（V字ヘッド）SVG パスを生成する
 */
function buildArrowHeadPath(tipX: number, tipY: number, dirAngleRad: number, size = 6): string {
  const a1 = dirAngleRad + Math.PI * 0.78;
  const a2 = dirAngleRad - Math.PI * 0.78;
  const x1 = tipX + Math.cos(a1) * size;
  const y1 = tipY + Math.sin(a1) * size;
  const x2 = tipX + Math.cos(a2) * size;
  const y2 = tipY + Math.sin(a2) * size;
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${tipX.toFixed(1)} ${tipY.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/**
 * 4種類の階段（直階段 / 折り返しU字 / L字 / 螺旋）の建築記号 SVG を生成する（部屋・室内アイテム共通）
 */
function renderStairsGraphic(
  x: number,
  y: number,
  width: number,
  height: number,
  kind: StairKind,
  dir: CompassPosition | undefined,
  flow: FloorStairFlow | undefined,
  stroke: string,
  fill: string,
  palette: ThemePalette
): string {
  const parts: string[] = [];
  const cx = x + width / 2;
  const cy = y + height / 2;
  const flowBadge = flow === 'up' ? 'U' : (flow === 'down' ? 'D' : undefined);
  const arrowColor = palette.floorDoorColor;

  if (kind === 'spiral') {
    const r = Math.max(16, Math.min(width, height) / 2 - 4);
    const innerR = Math.max(4, r * 0.18);
    parts.push(
      `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r.toFixed(1)}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="1.5" />`
    );
    const treadCount = 10;
    for (let i = 0; i < treadCount; i++) {
      const rad = (i * 2 * Math.PI) / treadCount;
      const x1 = cx + Math.cos(rad) * innerR;
      const y1 = cy + Math.sin(rad) * innerR;
      const x2 = cx + Math.cos(rad) * r;
      const y2 = cy + Math.sin(rad) * r;
      parts.push(
        `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1" opacity="0.65" />`
      );
    }
    parts.push(
      `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${innerR.toFixed(1)}" fill="${escapeXml(stroke)}" opacity="0.85" />`
    );
    // 進行方向を示す円弧矢印（up: 反時計回り / down: 時計回り）
    const arcR = r * 0.62;
    const isDown = flow === 'down';
    const startRad = isDown ? -Math.PI * 0.6 : Math.PI * 0.6;
    const endRad = isDown ? Math.PI * 0.55 : -Math.PI * 0.55;
    const sx = cx + Math.cos(startRad) * arcR;
    const sy = cy + Math.sin(startRad) * arcR;
    const ex = cx + Math.cos(endRad) * arcR;
    const ey = cy + Math.sin(endRad) * arcR;
    const sweep = isDown ? 1 : 0;
    parts.push(
      `<path d="M ${sx.toFixed(1)} ${sy.toFixed(1)} A ${arcR.toFixed(1)} ${arcR.toFixed(1)} 0 0 ${sweep} ${ex.toFixed(1)} ${ey.toFixed(1)}" fill="none" stroke="${arrowColor}" stroke-width="1.6" />`
    );
    const tangentRad = endRad + (isDown ? Math.PI / 2 : -Math.PI / 2);
    parts.push(
      `<path d="${buildArrowHeadPath(ex, ey, tangentRad, 5.5)}" fill="none" stroke="${arrowColor}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />`
    );
    if (flowBadge) {
      parts.push(
        `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="7" fill="${palette.floorRoomBg}" stroke="${arrowColor}" stroke-width="1" />`,
        `<text x="${sx.toFixed(1)}" y="${(sy + 3.5).toFixed(1)}" text-anchor="middle" fill="${arrowColor}" font-size="9" font-weight="700">${flowBadge}</text>`
      );
    }
    return parts.join('\n  ');
  }

  // 直階段・折り返し階段・L字階段の外枠
  parts.push(
    `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="2" ry="2" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="1.4" />`
  );

  // 基準の進行方向を決定（省略時は縦長なら N=上向き、横長なら E=右向き）
  const effDir: CardinalDirection =
    dir === 'N' || dir === 'S' || dir === 'E' || dir === 'W'
      ? dir
      : (height >= width ? 'N' : 'E');

  if (kind === 'stairs-u') {
    const isVert = effDir === 'N' || effDir === 'S';
    if (isVert) {
      const landingH = Math.max(16, height * 0.28);
      const landingTop = effDir === 'N';
      const treadY1 = landingTop ? y + landingH : y + 2;
      const treadY2 = landingTop ? y + height - 2 : y + height - landingH;
      // 踊り場区切りと中央仕切り
      const splitY = landingTop ? y + landingH : y + height - landingH;
      parts.push(
        `<line x1="${(x + 2).toFixed(1)}" y1="${splitY.toFixed(1)}" x2="${(x + width - 2).toFixed(1)}" y2="${splitY.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1.2" opacity="0.7" />`,
        `<line x1="${cx.toFixed(1)}" y1="${treadY1.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${treadY2.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1.5" />`
      );
      for (let sy = treadY1 + 8; sy < treadY2 - 4; sy += 9) {
        parts.push(
          `<line x1="${(x + 2).toFixed(1)}" y1="${sy.toFixed(1)}" x2="${(x + width - 2).toFixed(1)}" y2="${sy.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1" opacity="0.55" />`
        );
      }
      // U字矢印
      const lx = x + width * 0.26;
      const rx = x + width * 0.74;
      const startY = landingTop ? y + height - 8 : y + 8;
      const turnY = landingTop ? y + landingH * 0.5 : y + height - landingH * 0.5;
      parts.push(
        `<path d="M ${lx.toFixed(1)} ${startY.toFixed(1)} L ${lx.toFixed(1)} ${turnY.toFixed(1)} L ${rx.toFixed(1)} ${turnY.toFixed(1)} L ${rx.toFixed(1)} ${startY.toFixed(1)}" fill="none" stroke="${arrowColor}" stroke-width="1.6" stroke-linejoin="round" />`,
        `<path d="${buildArrowHeadPath(rx, startY, landingTop ? Math.PI / 2 : -Math.PI / 2, 5.5)}" fill="none" stroke="${arrowColor}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />`
      );
      if (flowBadge) {
        parts.push(
          `<circle cx="${lx.toFixed(1)}" cy="${startY.toFixed(1)}" r="6.5" fill="${palette.floorRoomBg}" stroke="${arrowColor}" stroke-width="1" />`,
          `<text x="${lx.toFixed(1)}" y="${(startY + 3.2).toFixed(1)}" text-anchor="middle" fill="${arrowColor}" font-size="8.5" font-weight="700">${flowBadge}</text>`
        );
      }
    } else {
      const landingW = Math.max(16, width * 0.28);
      const landingRight = effDir === 'E';
      const treadX1 = landingRight ? x + 2 : x + landingW;
      const treadX2 = landingRight ? x + width - landingW : x + width - 2;
      const splitX = landingRight ? x + width - landingW : x + landingW;
      parts.push(
        `<line x1="${splitX.toFixed(1)}" y1="${(y + 2).toFixed(1)}" x2="${splitX.toFixed(1)}" y2="${(y + height - 2).toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1.2" opacity="0.7" />`,
        `<line x1="${treadX1.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${treadX2.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1.5" />`
      );
      for (let sx = treadX1 + 8; sx < treadX2 - 4; sx += 9) {
        parts.push(
          `<line x1="${sx.toFixed(1)}" y1="${(y + 2).toFixed(1)}" x2="${sx.toFixed(1)}" y2="${(y + height - 2).toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1" opacity="0.55" />`
        );
      }
      const ty = y + height * 0.28;
      const by = y + height * 0.72;
      const startX = landingRight ? x + 8 : x + width - 8;
      const turnX = landingRight ? x + width - landingW * 0.5 : x + landingW * 0.5;
      parts.push(
        `<path d="M ${startX.toFixed(1)} ${ty.toFixed(1)} L ${turnX.toFixed(1)} ${ty.toFixed(1)} L ${turnX.toFixed(1)} ${by.toFixed(1)} L ${startX.toFixed(1)} ${by.toFixed(1)}" fill="none" stroke="${arrowColor}" stroke-width="1.6" stroke-linejoin="round" />`,
        `<path d="${buildArrowHeadPath(startX, by, landingRight ? Math.PI : 0, 5.5)}" fill="none" stroke="${arrowColor}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />`
      );
      if (flowBadge) {
        parts.push(
          `<circle cx="${startX.toFixed(1)}" cy="${ty.toFixed(1)}" r="6.5" fill="${palette.floorRoomBg}" stroke="${arrowColor}" stroke-width="1" />`,
          `<text x="${startX.toFixed(1)}" y="${(ty + 3.2).toFixed(1)}" text-anchor="middle" fill="${arrowColor}" font-size="8.5" font-weight="700">${flowBadge}</text>`
        );
      }
    }
    return parts.join('\n  ');
  }

  if (kind === 'stairs-l') {
    // 左上コーナーを踊り場とし、下→上→右へ折れ曲がる L 字表現（dir が W/S の場合は左右/上下反転）
    const cornerW = Math.max(18, width * 0.36);
    const cornerH = Math.max(18, height * 0.38);
    const flipX = effDir === 'W';
    const flipY = effDir === 'S';
    const lx1 = flipX ? x + width - cornerW : x;
    const ly1 = flipY ? y + height - cornerH : y;
    parts.push(
      `<rect x="${lx1.toFixed(1)}" y="${ly1.toFixed(1)}" width="${cornerW.toFixed(1)}" height="${cornerH.toFixed(1)}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="1.1" opacity="0.7" />`
    );
    // 縦区間段板
    const vTop = flipY ? y + 2 : y + cornerH;
    const vBot = flipY ? y + height - cornerH : y + height - 2;
    for (let sy = vTop + 7; sy < vBot - 3; sy += 9) {
      parts.push(
        `<line x1="${(lx1 + 2).toFixed(1)}" y1="${sy.toFixed(1)}" x2="${(lx1 + cornerW - 2).toFixed(1)}" y2="${sy.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1" opacity="0.55" />`
      );
    }
    // 横区間段板
    const hLeft = flipX ? x + 2 : x + cornerW;
    const hRight = flipX ? x + width - cornerW : x + width - 2;
    for (let sx = hLeft + 7; sx < hRight - 3; sx += 9) {
      parts.push(
        `<line x1="${sx.toFixed(1)}" y1="${(ly1 + 2).toFixed(1)}" x2="${sx.toFixed(1)}" y2="${(ly1 + cornerH - 2).toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1" opacity="0.55" />`
      );
    }
    // L字矢印
    const px0 = lx1 + cornerW / 2;
    const py0 = flipY ? y + 8 : y + height - 8;
    const px1 = px0;
    const py1 = ly1 + cornerH / 2;
    const px2 = flipX ? x + 8 : x + width - 8;
    const py2 = py1;
    parts.push(
      `<path d="M ${px0.toFixed(1)} ${py0.toFixed(1)} L ${px1.toFixed(1)} ${py1.toFixed(1)} L ${px2.toFixed(1)} ${py2.toFixed(1)}" fill="none" stroke="${arrowColor}" stroke-width="1.6" stroke-linejoin="round" />`,
      `<path d="${buildArrowHeadPath(px2, py2, flipX ? Math.PI : 0, 5.5)}" fill="none" stroke="${arrowColor}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />`
    );
    if (flowBadge) {
      parts.push(
        `<circle cx="${px0.toFixed(1)}" cy="${py0.toFixed(1)}" r="6.5" fill="${palette.floorRoomBg}" stroke="${arrowColor}" stroke-width="1" />`,
        `<text x="${px0.toFixed(1)}" y="${(py0 + 3.2).toFixed(1)}" text-anchor="middle" fill="${arrowColor}" font-size="8.5" font-weight="700">${flowBadge}</text>`
      );
    }
    return parts.join('\n  ');
  }

  // デフォルト: 直階段 ('stairs')
  const isVert = effDir === 'N' || effDir === 'S';
  if (isVert) {
    for (let sy = y + 9; sy < y + height - 5; sy += 9) {
      parts.push(
        `<line x1="${(x + 2).toFixed(1)}" y1="${sy.toFixed(1)}" x2="${(x + width - 2).toFixed(1)}" y2="${sy.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1" opacity="0.55" />`
      );
    }
    const startY = effDir === 'N' ? y + height - 9 : y + 9;
    const endY = effDir === 'N' ? y + 9 : y + height - 9;
    parts.push(
      `<line x1="${cx.toFixed(1)}" y1="${startY.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${endY.toFixed(1)}" stroke="${arrowColor}" stroke-width="1.7" />`,
      `<path d="${buildArrowHeadPath(cx, endY, effDir === 'N' ? -Math.PI / 2 : Math.PI / 2, 6)}" fill="none" stroke="${arrowColor}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />`
    );
    if (flowBadge) {
      parts.push(
        `<circle cx="${cx.toFixed(1)}" cy="${startY.toFixed(1)}" r="7" fill="${palette.floorRoomBg}" stroke="${arrowColor}" stroke-width="1.1" />`,
        `<text x="${cx.toFixed(1)}" y="${(startY + 3.3).toFixed(1)}" text-anchor="middle" fill="${arrowColor}" font-size="9" font-weight="700">${flowBadge}</text>`
      );
    }
  } else {
    for (let sx = x + 9; sx < x + width - 5; sx += 9) {
      parts.push(
        `<line x1="${sx.toFixed(1)}" y1="${(y + 2).toFixed(1)}" x2="${sx.toFixed(1)}" y2="${(y + height - 2).toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1" opacity="0.55" />`
      );
    }
    const startX = effDir === 'E' ? x + 9 : x + width - 9;
    const endX = effDir === 'E' ? x + width - 9 : x + 9;
    parts.push(
      `<line x1="${startX.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${endX.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="${arrowColor}" stroke-width="1.7" />`,
      `<path d="${buildArrowHeadPath(endX, cy, effDir === 'E' ? 0 : Math.PI, 6)}" fill="none" stroke="${arrowColor}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" />`
    );
    if (flowBadge) {
      parts.push(
        `<circle cx="${startX.toFixed(1)}" cy="${cy.toFixed(1)}" r="7" fill="${palette.floorRoomBg}" stroke="${arrowColor}" stroke-width="1.1" />`,
        `<text x="${startX.toFixed(1)}" y="${(cy + 3.3).toFixed(1)}" text-anchor="middle" fill="${arrowColor}" font-size="9" font-weight="700">${flowBadge}</text>`
      );
    }
  }
  return parts.join('\n  ');
}

/**
 * 建築廊下の中心線パス文字列 (SVG path d属性) を生成する
 */
function buildCorridorPathD(corridor: PositionedFloorCorridor): string {
  const pts = corridor.points;
  if (pts.length < 2) return '';
  if (corridor.curved && pts.length === 4) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} C ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}, ${pts[2].x.toFixed(1)} ${pts[2].y.toFixed(1)}, ${pts[3].x.toFixed(1)} ${pts[3].y.toFixed(1)}`;
  }
  return pts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
}

/**
 * 建築廊下の外壁レイヤーを描画する（部屋の背面へ配置）
 */
export function renderCorridorWall(
  corridor: PositionedFloorCorridor,
  palette: ThemePalette
): string {
  const d = buildCorridorPathD(corridor);
  if (!d) return '';
  const wallStrokeW = corridor.width + 8;
  return `<g class="nd-floor-corridor nd-floor-corridor-wall" data-id="${escapeXml(corridor.id)}" data-from="${escapeXml(corridor.connection.from)}" data-to="${escapeXml(corridor.connection.to)}">
  <path d="${d}" fill="none" stroke="${palette.floorWallStroke}" stroke-width="${wallStrokeW}" stroke-linecap="butt" stroke-linejoin="round" />
</g>`;
}

/**
 * 建築廊下の床塗り＆内壁細線レイヤーを描画する（部屋の壁を貫通してシームレスに接続）
 */
export function renderCorridorFloor(
  corridor: PositionedFloorCorridor,
  palette: ThemePalette
): string {
  const d = buildCorridorPathD(corridor);
  if (!d) return '';
  const floorW = corridor.width;
  const innerLineW = Math.max(4, corridor.width - 4);
  const parts: string[] = [
    `<path d="${d}" fill="none" stroke="${palette.floorRoomBg}" stroke-width="${floorW}" stroke-linecap="butt" stroke-linejoin="round" />`,
    `<path d="${d}" fill="none" stroke="${palette.floorWallStroke}" stroke-width="${innerLineW}" stroke-linecap="butt" stroke-linejoin="round" opacity="0.12" />`,
    `<path d="${d}" fill="none" stroke="${palette.floorRoomBg}" stroke-width="${Math.max(2, innerLineW - 2)}" stroke-linecap="butt" stroke-linejoin="round" />`
  ];
  if (corridor.connection.label) {
    const pts = corridor.points;
    let mx: number;
    let my: number;
    if (corridor.curved && pts.length === 4) {
      // 3次ベジェ t = 0.5 の中点
      mx = 0.125 * pts[0].x + 0.375 * pts[1].x + 0.375 * pts[2].x + 0.125 * pts[3].x;
      my = 0.125 * pts[0].y + 0.375 * pts[1].y + 0.375 * pts[2].y + 0.125 * pts[3].y;
    } else {
      const midIdx = Math.floor(pts.length / 2);
      const pA = pts[Math.max(0, midIdx - 1)];
      const pB = pts[midIdx];
      mx = (pA.x + pB.x) / 2;
      my = (pA.y + pB.y) / 2;
    }
    parts.push(
      renderRichTextSvg(corridor.connection.label, {
        x: Number(mx.toFixed(1)),
        y: Number((my - corridor.width / 2 - 6).toFixed(1)),
        textAnchor: 'middle',
        fill: palette.floorDoorColor,
        fontSize: 10,
        fontWeight: 600
      })
    );
  }
  return `<g class="nd-floor-corridor-floor" data-id="${escapeXml(corridor.id)}">
  ${parts.join('\n  ')}
</g>`;
}

/**
 * 部屋（床面・建築壁・タイトルラベル）を SVG として描画する
 */
export function renderRoom(roomPos: PositionedRoom, palette: ThemePalette): string {
  const { room, x, y, width, height, shape, cx, cy, radius, rotationDeg, localWidth, localHeight } = roomPos;
  const fill = room.color ?? palette.floorRoomBg;

  if (isStairShape(shape ?? room.shape)) {
    const stairKind = (shape ?? room.shape) as StairKind;
    const headerH = room.label ? 24 : 4;
    const stairSvg = renderStairsGraphic(
      x + 6,
      y + headerH + 2,
      Math.max(24, width - 12),
      Math.max(24, height - headerH - 8),
      stairKind,
      room.dir,
      room.flow,
      palette.floorItemBorder,
      palette.floorItemBg,
      palette
    );
    const labelSvg = room.label
      ? renderRichTextSvg(room.label, {
          x: x + width / 2,
          y: hasRubyOrBouten(room.label) ? y + 20 : y + 18,
          textAnchor: 'middle',
          fill: palette.textPrimary,
          fontSize: 12,
          fontWeight: 700,
          rubyFill: palette.textSecondary
        })
      : '';
    return `<g class="nd-floor-room nd-floor-room-${stairKind}" data-id="${escapeXml(room.id)}">
  <rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${escapeXml(fill)}" stroke="${palette.floorWallStroke}" stroke-width="4" />
  <rect x="${x + 3}" y="${y + 3}" width="${Math.max(0, width - 6)}" height="${Math.max(0, height - 6)}" fill="none" stroke="${palette.floorWallStroke}" stroke-width="0.8" opacity="0.5" />
  ${stairSvg}
  ${labelSvg}
</g>`;
  }

  if (shape === 'circle' && cx !== undefined && cy !== undefined && radius !== undefined) {
    const labelY = cy - radius + (hasRubyOrBouten(room.label) ? 28 : 24);
    const labelSvg = renderRichTextSvg(room.label, {
      x: cx,
      y: labelY,
      textAnchor: 'middle',
      fill: palette.textPrimary,
      fontSize: 13,
      fontWeight: 700,
      rubyFill: palette.textSecondary
    });
    return `<g class="nd-floor-room nd-floor-room-circle" data-id="${escapeXml(room.id)}">
  <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${radius.toFixed(1)}" fill="${escapeXml(fill)}" stroke="${palette.floorWallStroke}" stroke-width="4" />
  <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${Math.max(0, radius - 3).toFixed(1)}" fill="none" stroke="${palette.floorWallStroke}" stroke-width="0.8" opacity="0.5" />
  ${labelSvg}
</g>`;
  }

  if (rotationDeg && Math.abs(rotationDeg) > 0.01 && cx !== undefined && cy !== undefined && localWidth && localHeight) {
    const lx = cx - localWidth / 2;
    const ly = cy - localHeight / 2;
    const labelY = cy - Math.min(localWidth, localHeight) * 0.34 + (hasRubyOrBouten(room.label) ? 4 : 0);
    const labelSvg = renderRichTextSvg(room.label, {
      x: cx,
      y: labelY,
      textAnchor: 'middle',
      fill: palette.textPrimary,
      fontSize: 13,
      fontWeight: 700,
      rubyFill: palette.textSecondary
    });
    return `<g class="nd-floor-room nd-floor-room-rotated" data-id="${escapeXml(room.id)}">
  <g transform="rotate(${rotationDeg.toFixed(2)}, ${cx.toFixed(1)}, ${cy.toFixed(1)})">
    <rect x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" width="${localWidth.toFixed(1)}" height="${localHeight.toFixed(1)}" fill="${escapeXml(fill)}" stroke="${palette.floorWallStroke}" stroke-width="4" />
    <rect x="${(lx + 3).toFixed(1)}" y="${(ly + 3).toFixed(1)}" width="${Math.max(0, localWidth - 6).toFixed(1)}" height="${Math.max(0, localHeight - 6).toFixed(1)}" fill="none" stroke="${palette.floorWallStroke}" stroke-width="0.8" opacity="0.5" />
  </g>
  ${labelSvg}
</g>`;
  }

  const labelSvg = renderRichTextSvg(room.label, {
    x: x + 12,
    y: hasRubyOrBouten(room.label) ? y + 24 : y + 21,
    fill: palette.textPrimary,
    fontSize: 13,
    fontWeight: 700,
    rubyFill: palette.textSecondary
  });

  return `<g class="nd-floor-room" data-id="${escapeXml(room.id)}">
  <rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${escapeXml(fill)}" stroke="${palette.floorWallStroke}" stroke-width="4" />
  <rect x="${x + 3}" y="${y + 3}" width="${Math.max(0, width - 6)}" height="${Math.max(0, height - 6)}" fill="none" stroke="${palette.floorWallStroke}" stroke-width="0.8" opacity="0.5" />
  <rect x="${x + 4}" y="${y + 4}" width="${Math.max(0, width - 8)}" height="26" fill="${palette.floorHeaderBg}" opacity="0.85" />
  ${labelSvg}
</g>`;
}

/**
 * 部屋の壁上の窓を描画する
 */
export function renderWindow(winPos: PositionedFloorWindow, palette: ThemePalette): string {
  const { window: win, x, y, length, wall, cx, cy, angleDeg, outwardAngleDeg } = winPos;
  const color = palette.floorWindowColor;
  const parts: string[] = [];

  if (angleDeg !== undefined && cx !== undefined && cy !== undefined) {
    const half = length / 2;
    parts.push(
      `<g transform="rotate(${angleDeg.toFixed(2)}, ${cx.toFixed(1)}, ${cy.toFixed(1)})">`,
      `  <rect x="${(cx - half).toFixed(1)}" y="${(cy - 4).toFixed(1)}" width="${length}" height="8" fill="${palette.floorRoomBg}" stroke="${color}" stroke-width="1.5" />`,
      `  <line x1="${(cx - half).toFixed(1)}" y1="${cy.toFixed(1)}" x2="${(cx + half).toFixed(1)}" y2="${cy.toFixed(1)}" stroke="${color}" stroke-width="1.2" />`,
      `</g>`
    );

    if (win.label) {
      const outRad = ((outwardAngleDeg ?? (angleDeg - 90)) * Math.PI) / 180;
      const cosO = Math.cos(outRad);
      const sinO = Math.sin(outRad);
      const lx = cx + cosO * 16;
      const ly = cy + sinO * 16 + 3;
      const anchor = Math.abs(cosO) < 0.35 ? 'middle' : (cosO > 0 ? 'start' : 'end');
      const text = win.status === 'locked' ? `${win.label}(鍵)` : win.label;
      parts.push(
        renderRichTextSvg(text, {
          x: Number(lx.toFixed(1)),
          y: Number(ly.toFixed(1)),
          textAnchor: anchor,
          fill: palette.textSecondary,
          fontSize: 10
        })
      );
    }

    return `<g class="nd-floor-window" data-id="${escapeXml(win.id)}">
  ${parts.join('\n  ')}
</g>`;
  }

  const isHorizontal = wall === 'N' || wall === 'S';

  if (isHorizontal) {
    parts.push(
      `<rect x="${x}" y="${y - 4}" width="${length}" height="8" fill="${palette.floorRoomBg}" stroke="${color}" stroke-width="1.5" />`,
      `<line x1="${x}" y1="${y}" x2="${x + length}" y2="${y}" stroke="${color}" stroke-width="1.2" />`
    );
  } else {
    parts.push(
      `<rect x="${x - 4}" y="${y}" width="8" height="${length}" fill="${palette.floorRoomBg}" stroke="${color}" stroke-width="1.5" />`,
      `<line x1="${x}" y1="${y}" x2="${x}" y2="${y + length}" stroke="${color}" stroke-width="1.2" />`
    );
  }

  if (win.label) {
    const lx = isHorizontal ? x + length / 2 : (wall === 'W' ? x - 8 : x + 8);
    const ly = isHorizontal ? (wall === 'N' ? y - 9 : y + 17) : y + length / 2 + 3;
    const anchor = isHorizontal ? 'middle' : (wall === 'W' ? 'end' : 'start');
    const text = win.status === 'locked' ? `${win.label}(鍵)` : win.label;
    parts.push(
      renderRichTextSvg(text, {
        x: lx,
        y: ly,
        textAnchor: anchor,
        fill: palette.textSecondary,
        fontSize: 10
      })
    );
  }

  return `<g class="nd-floor-window" data-id="${escapeXml(win.id)}">
  ${parts.join('\n  ')}
</g>`;
}

/**
 * ドア1枚分のパネル実線と90度四分円開閉アークの SVG パスを生成する
 */
function buildSwingDoorSvg(
  hinge: Point2D,
  tipClosed: Point2D,
  tipOpen: Point2D,
  radius: number,
  color: string,
  isSecret: boolean
): string {
  const vClosed = { x: tipClosed.x - hinge.x, y: tipClosed.y - hinge.y };
  const vOpen = { x: tipOpen.x - hinge.x, y: tipOpen.y - hinge.y };
  // 外積の符号で SVG 座標系における時計回り (1) / 反時計回り (0) を決定
  const cross = vClosed.x * vOpen.y - vClosed.y * vOpen.x;
  const sweepFlag = cross > 0 ? 1 : 0;

  const arcD = `M ${tipClosed.x.toFixed(1)} ${tipClosed.y.toFixed(1)} A ${radius.toFixed(1)} ${radius.toFixed(1)} 0 0 ${sweepFlag} ${tipOpen.x.toFixed(1)} ${tipOpen.y.toFixed(1)}`;
  const panelDash = isSecret ? ' stroke-dasharray="4 3"' : '';

  return `<path class="nd-door-arc" d="${arcD}" fill="none" stroke="${escapeXml(color)}" stroke-width="1.3" stroke-dasharray="3 3" opacity="0.9" />
  <line class="nd-door-leaf" x1="${hinge.x.toFixed(1)}" y1="${hinge.y.toFixed(1)}" x2="${tipOpen.x.toFixed(1)}" y2="${tipOpen.y.toFixed(1)}" stroke="${escapeXml(color)}" stroke-width="2.4"${panelDash} />`;
}

/**
 * 共有壁上のドア（開き戸・両開き・引き戸・隠し扉・開口・施錠）を描画する
 */
export function renderDoor(doorPos: PositionedFloorDoor, palette: ThemePalette): string {
  const { connection: conn, x, y, width, orientation, swingDir, hingeSide, angleDeg, swingAngleDeg } = doorPos;
  if (conn.kind === 'wall') return '';
  const isSecret = conn.kind === 'secret';
  const isLocked = conn.status === 'locked';
  const color = isSecret ? palette.floorSecretColor : palette.floorDoorColor;
  const half = width / 2;

  const parts: string[] = [];

  if (angleDeg !== undefined && swingAngleDeg !== undefined) {
    // 任意角度壁上のドア描画（接線ベクトル t と法線ベクトル n で厳密計算）
    const tRad = (angleDeg * Math.PI) / 180;
    const nRad = (swingAngleDeg * Math.PI) / 180;
    const tx = Math.cos(tRad);
    const ty = Math.sin(tRad);
    const nx = Math.cos(nRad);
    const ny = Math.sin(nRad);
    const pStart: Point2D = { x: x - tx * half, y: y - ty * half };
    const pEnd: Point2D = { x: x + tx * half, y: y + ty * half };

    // 1. 壁の開口切り抜き
    parts.push(
      `<line x1="${pStart.x.toFixed(1)}" y1="${pStart.y.toFixed(1)}" x2="${pEnd.x.toFixed(1)}" y2="${pEnd.y.toFixed(1)}" stroke="${palette.floorRoomBg}" stroke-width="6.5" />`
    );

    // 2. ドア種別ごとの記号
    if (conn.kind === 'sliding') {
      const off = 2;
      parts.push(
        `<line x1="${(pStart.x - nx * off).toFixed(1)}" y1="${(pStart.y - ny * off).toFixed(1)}" x2="${(x + tx * 4 - nx * off).toFixed(1)}" y2="${(y + ty * 4 - ny * off).toFixed(1)}" stroke="${escapeXml(color)}" stroke-width="2.4" />`,
        `<line x1="${(x - tx * 4 + nx * off).toFixed(1)}" y1="${(y - ty * 4 + ny * off).toFixed(1)}" x2="${(pEnd.x + nx * off).toFixed(1)}" y2="${(pEnd.y + ny * off).toFixed(1)}" stroke="${escapeXml(color)}" stroke-width="2.4" />`
      );
    } else if (conn.kind === 'double') {
      const r = half;
      const mid: Point2D = { x, y };
      parts.push(
        buildSwingDoorSvg(pStart, mid, { x: pStart.x + nx * r, y: pStart.y + ny * r }, r, color, isSecret),
        buildSwingDoorSvg(pEnd, mid, { x: pEnd.x + nx * r, y: pEnd.y + ny * r }, r, color, isSecret)
      );
    } else if (conn.kind !== 'opening') {
      const r = width;
      const hinge = hingeSide === 'start' ? pStart : pEnd;
      const tipClosed = hingeSide === 'start' ? pEnd : pStart;
      const tipOpen: Point2D = { x: hinge.x + nx * r, y: hinge.y + ny * r };
      parts.push(buildSwingDoorSvg(hinge, tipClosed, tipOpen, r, color, isSecret));
    }
  } else {
    // 1. 壁の開口切り抜き（床色で壁線を覆う）
    if (orientation === 'H') {
      parts.push(
        `<line x1="${x - half}" y1="${y}" x2="${x + half}" y2="${y}" stroke="${palette.floorRoomBg}" stroke-width="6.5" />`
      );
    } else {
      parts.push(
        `<line x1="${x}" y1="${y - half}" x2="${x}" y2="${y + half}" stroke="${palette.floorRoomBg}" stroke-width="6.5" />`
      );
    }

    // 2. ドア種別ごとの記号
    if (conn.kind === 'sliding') {
      if (orientation === 'H') {
        parts.push(
          `<line x1="${x - half}" y1="${y - 2}" x2="${x + 4}" y2="${y - 2}" stroke="${escapeXml(color)}" stroke-width="2.4" />`,
          `<line x1="${x - 4}" y1="${y + 2}" x2="${x + half}" y2="${y + 2}" stroke="${escapeXml(color)}" stroke-width="2.4" />`
        );
      } else {
        parts.push(
          `<line x1="${x - 2}" y1="${y - half}" x2="${x - 2}" y2="${y + 4}" stroke="${escapeXml(color)}" stroke-width="2.4" />`,
          `<line x1="${x + 2}" y1="${y - 4}" x2="${x + 2}" y2="${y + half}" stroke="${escapeXml(color)}" stroke-width="2.4" />`
        );
      }
    } else if (conn.kind === 'double') {
      const r = half;
      if (orientation === 'H') {
        const dy = swingDir === 'N' ? -r : r;
        parts.push(
          buildSwingDoorSvg({ x: x - half, y }, { x, y }, { x: x - half, y: y + dy }, r, color, isSecret),
          buildSwingDoorSvg({ x: x + half, y }, { x, y }, { x: x + half, y: y + dy }, r, color, isSecret)
        );
      } else {
        const dx = swingDir === 'W' ? -r : r;
        parts.push(
          buildSwingDoorSvg({ x, y: y - half }, { x, y }, { x: x + dx, y: y - half }, r, color, isSecret),
          buildSwingDoorSvg({ x, y: y + half }, { x, y }, { x: x + dx, y: y + half }, r, color, isSecret)
        );
      }
    } else if (conn.kind !== 'opening') {
      // 通常の開き戸 ('door') または隠し扉 ('secret')
      const r = width;
      if (orientation === 'H') {
        const hinge: Point2D = hingeSide === 'start' ? { x: x - half, y } : { x: x + half, y };
        const tipClosed: Point2D = hingeSide === 'start' ? { x: x + half, y } : { x: x - half, y };
        const dy = swingDir === 'N' ? -r : r;
        const tipOpen: Point2D = { x: hinge.x, y: y + dy };
        parts.push(buildSwingDoorSvg(hinge, tipClosed, tipOpen, r, color, isSecret));
      } else {
        const hinge: Point2D = hingeSide === 'start' ? { x, y: y - half } : { x, y: y + half };
        const tipClosed: Point2D = hingeSide === 'start' ? { x, y: y + half } : { x, y: y - half };
        const dx = swingDir === 'W' ? -r : r;
        const tipOpen: Point2D = { x: x + dx, y: hinge.y };
        parts.push(buildSwingDoorSvg(hinge, tipClosed, tipOpen, r, color, isSecret));
      }
    }
  }

  // 3. 施錠インジケータとラベル
  if (isLocked) {
    parts.push(
      `<circle cx="${x}" cy="${y}" r="8" fill="${palette.floorLockedColor}" />`,
      `<rect x="${x - 3.5}" y="${y - 1}" width="7" height="5" rx="1" fill="#ffffff" />`,
      `<path d="M ${x - 2.2} ${y - 1} V ${y - 3} A 2.2 2.2 0 0 1 ${x + 2.2} ${y - 3} V ${y - 1}" fill="none" stroke="#ffffff" stroke-width="1.3" />`
    );
  }

  if (conn.label) {
    const badgeColor = isLocked ? palette.floorLockedColor : color;
    if (doorPos.labelBox) {
      const { x: bx, y: by, width: bw, height: bh } = doorPos.labelBox;
      parts.push(
        `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw}" height="${bh}" rx="4" ry="4" fill="${palette.floorRoomBg}" opacity="0.92" />`,
        renderRichTextSvg(conn.label, {
          x: Number((bx + bw / 2).toFixed(1)),
          y: Number((by + bh / 2).toFixed(1)),
          textAnchor: 'middle',
          verticalAlign: 'middle',
          fill: badgeColor,
          fontSize: 10,
          fontWeight: 700
        })
      );
    } else {
      let lx = x;
      let ly = y;
      if (orientation === 'H') {
        ly = swingDir === 'N' ? y + 18 : y - 14;
      } else {
        lx = swingDir === 'W' ? x + 48 : x - 48;
        ly = y + 4;
      }
      parts.push(
        renderRichTextSvg(conn.label, {
          x: lx,
          y: ly,
          textAnchor: 'middle',
          fill: badgeColor,
          fontSize: 10,
          fontWeight: 700
        })
      );
    }
  }

  return `<g class="nd-floor-door nd-door-${escapeXml(conn.kind)}" data-id="${escapeXml(conn.id)}">
  ${parts.join('\n  ')}
</g>`;
}

/**
 * 室内の家具・任意図形を描画する
 */
export function renderFloorItem(itemPos: PositionedFloorItem, palette: ThemePalette): string {
  const { item, x, y, width, height } = itemPos;
  const fill = palette.floorItemBg;
  const stroke = item.color ?? palette.floorItemBorder;
  const cx = x + width / 2;
  const cy = y + height / 2;

  switch (item.shape) {
    case 'circle': {
      const r = Math.min(width, height) / 2 - 2;
      return `<g class="nd-floor-item nd-shape-circle" data-id="${escapeXml(item.id)}">
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.5" />
  ${renderRichTextSvg(item.label, { x: cx, y: cy, textAnchor: 'middle', verticalAlign: 'middle', fill: palette.textPrimary, fontSize: 11, rubyFill: palette.textSecondary })}
</g>`;
    }
    case 'diamond': {
      const pts = `${cx},${y + 2} ${x + width - 2},${cy} ${cx},${y + height - 2} ${x + 2},${cy}`;
      return `<g class="nd-floor-item nd-shape-diamond" data-id="${escapeXml(item.id)}">
  <polygon points="${pts}" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.5" />
  ${renderRichTextSvg(item.label, { x: cx, y: cy, textAnchor: 'middle', verticalAlign: 'middle', fill: palette.textPrimary, fontSize: 11, rubyFill: palette.textSecondary })}
</g>`;
    }
    case 'mark': {
      const mc = item.color ?? palette.floorLockedColor;
      const my = y + 12;
      const labelCenterY = Number(((y + 24 + y + height) / 2).toFixed(1));
      return `<g class="nd-floor-item nd-shape-mark" data-id="${escapeXml(item.id)}">
  <circle cx="${cx}" cy="${my}" r="10" fill="${escapeXml(mc)}" opacity="0.2" />
  <line x1="${cx - 6}" y1="${my - 6}" x2="${cx + 6}" y2="${my + 6}" stroke="${escapeXml(mc)}" stroke-width="2.4" stroke-linecap="round" />
  <line x1="${cx + 6}" y1="${my - 6}" x2="${cx - 6}" y2="${my + 6}" stroke="${escapeXml(mc)}" stroke-width="2.4" stroke-linecap="round" />
  ${renderRichTextSvg(item.label, { x: cx, y: labelCenterY, textAnchor: 'middle', verticalAlign: 'middle', fill: mc, fontSize: 11, fontWeight: 700 })}
</g>`;
    }
    case 'stairs':
    case 'stairs-u':
    case 'stairs-l':
    case 'spiral': {
      const hasLabel = item.label.trim().length > 0;
      const graphicH = item.shape === 'spiral' && hasLabel ? height - 14 : height;
      const stairSvg = renderStairsGraphic(
        x,
        y,
        width,
        graphicH,
        item.shape,
        item.dir,
        item.flow,
        stroke,
        fill,
        palette
      );
      const labelEl = hasLabel
        ? item.shape === 'spiral'
          ? renderRichTextSvg(item.label, {
              x: cx,
              y: y + height - 4,
              textAnchor: 'middle',
              fill: palette.textPrimary,
              fontSize: 10,
              fontWeight: 600,
              rubyFill: palette.textSecondary
            })
          : `<rect x="${(cx - Math.min(width * 0.45, Math.max(20, measureTextBlock(item.label, 10).width / 2 + 6))).toFixed(1)}" y="${(cy - 8).toFixed(1)}" width="${(Math.min(width * 0.9, Math.max(40, measureTextBlock(item.label, 10).width + 12))).toFixed(1)}" height="16" rx="4" fill="${fill}" opacity="0.88" />
  ${renderRichTextSvg(item.label, { x: cx, y: cy, textAnchor: 'middle', verticalAlign: 'middle', fill: palette.textPrimary, fontSize: 10, fontWeight: 600, rubyFill: palette.textSecondary })}`
        : '';
      return `<g class="nd-floor-item nd-shape-${escapeXml(item.shape)}" data-id="${escapeXml(item.id)}">
  ${stairSvg}
  ${labelEl}
</g>`;
    }
    case 'toilet': {
      // 背面タンク＋楕円便座の建築平面図記号（dir で向き回転可、既定は上壁付け＝S向き）
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const rot = item.dir ? compassToAngleDeg(item.dir) - 90 : 0;
      const rotAttr = rot !== 0 ? ` transform="rotate(${rot.toFixed(1)}, ${cx.toFixed(1)}, ${icy.toFixed(1)})"` : '';
      const labelEl = hasLbl
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: palette.textPrimary, fontSize: 10, rubyFill: palette.textSecondary })
        : '';
      return `<g class="nd-floor-item nd-shape-toilet" data-id="${escapeXml(item.id)}">
  <g${rotAttr}>
    <rect x="${(cx - 11).toFixed(1)}" y="${(icy - 15).toFixed(1)}" width="22" height="8" rx="2" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.4" />
    <ellipse cx="${cx.toFixed(1)}" cy="${(icy + 4).toFixed(1)}" rx="9.5" ry="11.5" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.4" />
    <ellipse cx="${cx.toFixed(1)}" cy="${(icy + 5).toFixed(1)}" rx="6" ry="7.5" fill="none" stroke="${escapeXml(stroke)}" stroke-width="1" opacity="0.65" />
  </g>
  ${labelEl}
</g>`;
    }
    case 'bath': {
      // 浴室外枠＋角丸バスタブ＋排水口＋蛇口（洗い場付き）
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const bw = Math.min(width - 4, 72);
      const bh = Math.min(iconH - 4, 42);
      const bx = cx - bw / 2;
      const by = icy - bh / 2;
      const tubW = bw * 0.62;
      const rot = item.dir ? compassToAngleDeg(item.dir) : 0;
      const rotAttr = rot !== 0 ? ` transform="rotate(${rot.toFixed(1)}, ${cx.toFixed(1)}, ${icy.toFixed(1)})"` : '';
      const labelEl = hasLbl
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: palette.textPrimary, fontSize: 10, rubyFill: palette.textSecondary })
        : '';
      return `<g class="nd-floor-item nd-shape-bath" data-id="${escapeXml(item.id)}">
  <g${rotAttr}>
    <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="3" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.4" />
    <rect x="${(bx + 3).toFixed(1)}" y="${(by + 4).toFixed(1)}" width="${tubW.toFixed(1)}" height="${(bh - 8).toFixed(1)}" rx="8" fill="${palette.floorRoomBg}" stroke="${escapeXml(stroke)}" stroke-width="1.3" />
    <circle cx="${(bx + 11).toFixed(1)}" cy="${icy.toFixed(1)}" r="2.2" fill="none" stroke="${escapeXml(stroke)}" stroke-width="1.1" />
    <line x1="${(bx + 3).toFixed(1)}" y1="${icy.toFixed(1)}" x2="${(bx + 8).toFixed(1)}" y2="${icy.toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1.5" />
    <circle cx="${(bx + bw - 9).toFixed(1)}" cy="${icy.toFixed(1)}" r="2" fill="${escapeXml(stroke)}" opacity="0.5" />
  </g>
  ${labelEl}
</g>`;
    }
    case 'sink': {
      // 洗面台カウンター＋楕円ボウル＋蛇口
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const sw = Math.min(width - 4, 48);
      const sh = Math.min(iconH - 4, 28);
      const sx = cx - sw / 2;
      const sy = icy - sh / 2;
      const rot = item.dir ? compassToAngleDeg(item.dir) - 90 : 0;
      const rotAttr = rot !== 0 ? ` transform="rotate(${rot.toFixed(1)}, ${cx.toFixed(1)}, ${icy.toFixed(1)})"` : '';
      const labelEl = hasLbl
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: palette.textPrimary, fontSize: 10, rubyFill: palette.textSecondary })
        : '';
      return `<g class="nd-floor-item nd-shape-sink" data-id="${escapeXml(item.id)}">
  <g${rotAttr}>
    <rect x="${sx.toFixed(1)}" y="${sy.toFixed(1)}" width="${sw.toFixed(1)}" height="${sh.toFixed(1)}" rx="3" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.4" />
    <ellipse cx="${cx.toFixed(1)}" cy="${(icy + 1.5).toFixed(1)}" rx="${(sw * 0.34).toFixed(1)}" ry="${(sh * 0.32).toFixed(1)}" fill="${palette.floorRoomBg}" stroke="${escapeXml(stroke)}" stroke-width="1.2" />
    <line x1="${cx.toFixed(1)}" y1="${(sy + 2).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${(sy + 8).toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1.6" />
  </g>
  ${labelEl}
</g>`;
    }
    case 'kitchen': {
      // 調理台＋シンク＋2口コンロ丸記号
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const kw = Math.min(width - 4, 84);
      const kh = Math.min(iconH - 4, 32);
      const kx = cx - kw / 2;
      const ky = icy - kh / 2;
      const rot = item.dir ? compassToAngleDeg(item.dir) : 0;
      const rotAttr = rot !== 0 ? ` transform="rotate(${rot.toFixed(1)}, ${cx.toFixed(1)}, ${icy.toFixed(1)})"` : '';
      const labelEl = hasLbl
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: palette.textPrimary, fontSize: 10, rubyFill: palette.textSecondary })
        : '';
      return `<g class="nd-floor-item nd-shape-kitchen" data-id="${escapeXml(item.id)}">
  <g${rotAttr}>
    <rect x="${kx.toFixed(1)}" y="${ky.toFixed(1)}" width="${kw.toFixed(1)}" height="${kh.toFixed(1)}" rx="2" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.4" />
    <rect x="${(kx + 4).toFixed(1)}" y="${(ky + 4).toFixed(1)}" width="${(kw * 0.36).toFixed(1)}" height="${(kh - 8).toFixed(1)}" rx="3" fill="${palette.floorRoomBg}" stroke="${escapeXml(stroke)}" stroke-width="1.1" />
    <circle cx="${(kx + 4 + kw * 0.18).toFixed(1)}" cy="${icy.toFixed(1)}" r="2" fill="none" stroke="${escapeXml(stroke)}" stroke-width="1" />
    <circle cx="${(kx + kw - 26).toFixed(1)}" cy="${(icy - 4).toFixed(1)}" r="5" fill="none" stroke="${escapeXml(stroke)}" stroke-width="1.2" />
    <circle cx="${(kx + kw - 12).toFixed(1)}" cy="${(icy + 4).toFixed(1)}" r="4.5" fill="none" stroke="${escapeXml(stroke)}" stroke-width="1.2" />
  </g>
  ${labelEl}
</g>`;
    }
    case 'washer': {
      // 洗濯パン＋ドラム円
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const d = Math.min(width - 6, iconH - 4, 32);
      const wx = cx - d / 2;
      const wy = icy - d / 2;
      const labelEl = hasLbl
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: palette.textPrimary, fontSize: 10, rubyFill: palette.textSecondary })
        : '';
      return `<g class="nd-floor-item nd-shape-washer" data-id="${escapeXml(item.id)}">
  <rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="${d.toFixed(1)}" height="${d.toFixed(1)}" rx="3" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.4" />
  <circle cx="${cx.toFixed(1)}" cy="${icy.toFixed(1)}" r="${(d * 0.32).toFixed(1)}" fill="${palette.floorRoomBg}" stroke="${escapeXml(stroke)}" stroke-width="1.2" />
  <circle cx="${cx.toFixed(1)}" cy="${icy.toFixed(1)}" r="${(d * 0.14).toFixed(1)}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="0.9" opacity="0.65" />
  ${labelEl}
</g>`;
    }
    case 'bed': {
      // ベッド枠＋枕＋掛け布団折り返し
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const bw = Math.min(width - 4, 72);
      const bh = Math.min(iconH - 4, 40);
      const bx = cx - bw / 2;
      const by = icy - bh / 2;
      const rot = item.dir ? compassToAngleDeg(item.dir) : 0;
      const rotAttr = rot !== 0 ? ` transform="rotate(${rot.toFixed(1)}, ${cx.toFixed(1)}, ${icy.toFixed(1)})"` : '';
      const labelEl = hasLbl
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: palette.textPrimary, fontSize: 10, rubyFill: palette.textSecondary })
        : '';
      return `<g class="nd-floor-item nd-shape-bed" data-id="${escapeXml(item.id)}">
  <g${rotAttr}>
    <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.4" />
    <rect x="${(bx + 4).toFixed(1)}" y="${(by + 5).toFixed(1)}" width="12" height="${(bh - 10).toFixed(1)}" rx="3" fill="${palette.floorRoomBg}" stroke="${escapeXml(stroke)}" stroke-width="1.1" />
    <line x1="${(bx + 22).toFixed(1)}" y1="${by.toFixed(1)}" x2="${(bx + 22).toFixed(1)}" y2="${(by + bh).toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="1.1" opacity="0.7" />
    <line x1="${(bx + 27).toFixed(1)}" y1="${by.toFixed(1)}" x2="${(bx + 27).toFixed(1)}" y2="${(by + bh).toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="0.9" stroke-dasharray="3 2" opacity="0.55" />
  </g>
  ${labelEl}
</g>`;
    }
    case 'closet': {
      // クローゼット・収納（折れ戸の連続半円アーク記号）
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const cw = Math.min(width - 4, 78);
      const ch = Math.min(iconH - 4, 28);
      const cx0 = cx - cw / 2;
      const cy0 = icy - ch / 2;
      const seg = cw / 4;
      const arcY = cy0 + ch;
      const arcs = [0, 1, 2, 3]
        .map((i) => {
          const ax1 = cx0 + i * seg;
          const ax2 = ax1 + seg;
          return `M ${ax1.toFixed(1)} ${arcY.toFixed(1)} Q ${((ax1 + ax2) / 2).toFixed(1)} ${(arcY - 7).toFixed(1)} ${ax2.toFixed(1)} ${arcY.toFixed(1)}`;
        })
        .join(' ');
      const rot = item.dir ? compassToAngleDeg(item.dir) - 90 : 0;
      const rotAttr = rot !== 0 ? ` transform="rotate(${rot.toFixed(1)}, ${cx.toFixed(1)}, ${icy.toFixed(1)})"` : '';
      const labelEl = hasLbl
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: palette.textPrimary, fontSize: 10, rubyFill: palette.textSecondary })
        : '';
      return `<g class="nd-floor-item nd-shape-closet" data-id="${escapeXml(item.id)}">
  <g${rotAttr}>
    <rect x="${cx0.toFixed(1)}" y="${cy0.toFixed(1)}" width="${cw.toFixed(1)}" height="${ch.toFixed(1)}" rx="1" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.3" />
    <line x1="${(cx0 + 4).toFixed(1)}" y1="${(cy0 + ch * 0.36).toFixed(1)}" x2="${(cx0 + cw - 4).toFixed(1)}" y2="${(cy0 + ch * 0.36).toFixed(1)}" stroke="${escapeXml(stroke)}" stroke-width="0.9" stroke-dasharray="3 2" opacity="0.55" />
    <path d="${arcs}" fill="none" stroke="${escapeXml(stroke)}" stroke-width="1.2" />
  </g>
  ${labelEl}
</g>`;
    }
    case 'body': {
      // チョークアウトラインの横たわる人型シルエット（破線チョーク風、dir で向き回転可）
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const chalkColor = item.color ?? palette.textPrimary;
      const rot = item.dir ? compassToAngleDeg(item.dir) : 0;
      const rotAttr = rot !== 0 ? ` transform="rotate(${rot.toFixed(1)}, ${cx.toFixed(1)}, ${icy.toFixed(1)})"` : '';
      const labelEl = hasLbl
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: palette.textSecondary, fontSize: 10, fontWeight: 600, rubyFill: palette.textSecondary })
        : '';
      // 原点 (cx, icy) 中心に左=頭・右=足の横たわりアウトライン
      const ox = cx;
      const oy = icy;
      const bodyPath = [
        `M ${(ox - 16).toFixed(1)} ${(oy - 4).toFixed(1)}`,
        `L ${(ox - 10).toFixed(1)} ${(oy - 13).toFixed(1)}`,
        `L ${(ox - 5).toFixed(1)} ${(oy - 10).toFixed(1)}`,
        `L ${(ox - 9).toFixed(1)} ${(oy - 5).toFixed(1)}`,
        `L ${(ox + 6).toFixed(1)} ${(oy - 5).toFixed(1)}`,
        `L ${(ox + 26).toFixed(1)} ${(oy - 10).toFixed(1)}`,
        `L ${(ox + 28).toFixed(1)} ${(oy - 5).toFixed(1)}`,
        `L ${(ox + 10).toFixed(1)} ${oy.toFixed(1)}`,
        `L ${(ox + 28).toFixed(1)} ${(oy + 6).toFixed(1)}`,
        `L ${(ox + 25).toFixed(1)} ${(oy + 11).toFixed(1)}`,
        `L ${(ox + 5).toFixed(1)} ${(oy + 5).toFixed(1)}`,
        `L ${(ox - 9).toFixed(1)} ${(oy + 5).toFixed(1)}`,
        `L ${(ox - 4).toFixed(1)} ${(oy + 12).toFixed(1)}`,
        `L ${(ox - 9).toFixed(1)} ${(oy + 14).toFixed(1)}`,
        `L ${(ox - 16).toFixed(1)} ${(oy + 4).toFixed(1)} Z`
      ].join(' ');
      return `<g class="nd-floor-item nd-shape-body" data-id="${escapeXml(item.id)}">
  <g${rotAttr}>
    <circle cx="${(ox - 23).toFixed(1)}" cy="${oy.toFixed(1)}" r="6" fill="none" stroke="${escapeXml(chalkColor)}" stroke-width="1.8" stroke-dasharray="3.2 2.2" opacity="0.92" />
    <path d="${bodyPath}" fill="${escapeXml(chalkColor)}" fill-opacity="0.08" stroke="${escapeXml(chalkColor)}" stroke-width="1.8" stroke-dasharray="3.5 2.3" stroke-linejoin="round" opacity="0.92" />
  </g>
  ${labelEl}
</g>`;
    }
    case 'caution': {
      // 黄×黒ストライプの規制線テープ（KEEP OUT / 任意ラベル）
      const tapeH = 22;
      const ty = cy - tapeH / 2;
      const tw = width;
      const tx = x;
      const yellow = item.color ?? '#facc15';
      const stripePolys: string[] = [];
      for (let sx = tx - 8; sx < tx + tw; sx += 16) {
        const x1 = Math.max(tx, sx);
        const x2 = Math.min(tx + tw, sx + 7);
        const x3 = Math.min(tx + tw, sx + 13);
        const x4 = Math.max(tx, sx + 6);
        if (x2 > x1) {
          stripePolys.push(
            `<polygon points="${x1.toFixed(1)},${(ty + tapeH).toFixed(1)} ${x2.toFixed(1)},${(ty + tapeH).toFixed(1)} ${x3.toFixed(1)},${ty.toFixed(1)} ${x4.toFixed(1)},${ty.toFixed(1)}" fill="#18181b" opacity="0.88" />`
          );
        }
      }
      const badgeText = item.label.trim().length > 0 ? item.label : 'KEEP OUT';
      const badgeW = Math.min(tw - 10, Math.max(46, measureTextBlock(badgeText, 9.5).width + 12));
      return `<g class="nd-floor-item nd-shape-caution" data-id="${escapeXml(item.id)}">
  <rect x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" width="${tw.toFixed(1)}" height="${tapeH}" rx="2" fill="${escapeXml(yellow)}" stroke="#18181b" stroke-width="1.3" />
  ${stripePolys.join('\n  ')}
  <rect x="${(cx - badgeW / 2).toFixed(1)}" y="${(cy - 7.5).toFixed(1)}" width="${badgeW.toFixed(1)}" height="15" rx="2" fill="${escapeXml(yellow)}" stroke="#18181b" stroke-width="0.9" />
  ${renderRichTextSvg(badgeText, { x: cx, y: cy, textAnchor: 'middle', verticalAlign: 'middle', fill: '#18181b', fontSize: 9.5, fontWeight: 700 })}
</g>`;
    }
    case 'evidence': {
      // 刑事ドラマ定番の黄色い三角テント型・鑑識ナンバープレート
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const evColor = item.color ?? '#facc15';
      const shortMark = item.label.trim().length > 0 && item.label.trim().length <= 2 ? item.label.trim() : '!';
      const pts = `${cx.toFixed(1)},${(icy - 13).toFixed(1)} ${(cx + 14).toFixed(1)},${(icy + 12).toFixed(1)} ${(cx - 14).toFixed(1)},${(icy + 12).toFixed(1)}`;
      const labelEl = hasLbl && item.label.trim().length > 2
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: palette.textPrimary, fontSize: 10, fontWeight: 600, rubyFill: palette.textSecondary })
        : '';
      return `<g class="nd-floor-item nd-shape-evidence" data-id="${escapeXml(item.id)}">
  <polygon points="${pts}" fill="${escapeXml(evColor)}" stroke="#18181b" stroke-width="1.4" stroke-linejoin="round" />
  <text x="${cx.toFixed(1)}" y="${(icy + 8).toFixed(1)}" text-anchor="middle" fill="#18181b" font-size="11" font-weight="800">${escapeXml(shortMark)}</text>
  ${labelEl}
</g>`;
    }
    case 'blood': {
      // 血だまり＋飛沫ドット
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const bc = item.color ?? '#dc2626';
      const ox = cx;
      const oy = icy;
      const poolPath = `M ${(ox - 13).toFixed(1)} ${(oy - 2).toFixed(1)} C ${(ox - 15).toFixed(1)} ${(oy - 11).toFixed(1)}, ${(ox - 2).toFixed(1)} ${(oy - 14).toFixed(1)}, ${(ox + 6).toFixed(1)} ${(oy - 8).toFixed(1)} C ${(ox + 15).toFixed(1)} ${(oy - 6).toFixed(1)}, ${(ox + 16).toFixed(1)} ${(oy + 5).toFixed(1)}, ${(ox + 7).toFixed(1)} ${(oy + 9).toFixed(1)} C ${(ox - 1).toFixed(1)} ${(oy + 13).toFixed(1)}, ${(ox - 14).toFixed(1)} ${(oy + 8).toFixed(1)}, ${(ox - 13).toFixed(1)} ${(oy - 2).toFixed(1)} Z`;
      const labelEl = hasLbl
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: bc, fontSize: 10, fontWeight: 700, rubyFill: palette.textSecondary })
        : '';
      return `<g class="nd-floor-item nd-shape-blood" data-id="${escapeXml(item.id)}">
  <path d="${poolPath}" fill="${escapeXml(bc)}" opacity="0.72" />
  <circle cx="${(ox + 16).toFixed(1)}" cy="${(oy - 8).toFixed(1)}" r="2.6" fill="${escapeXml(bc)}" opacity="0.75" />
  <circle cx="${(ox - 16).toFixed(1)}" cy="${(oy + 7).toFixed(1)}" r="2" fill="${escapeXml(bc)}" opacity="0.7" />
  <circle cx="${(ox + 13).toFixed(1)}" cy="${(oy + 11).toFixed(1)}" r="1.6" fill="${escapeXml(bc)}" opacity="0.65" />
  ${labelEl}
</g>`;
    }
    case 'camera': {
      // 監視カメラ本体＋視野コーン（dir で8方位回転可、既定 SE=45°）
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const camColor = item.color ?? palette.floorDoorColor;
      const rot = item.dir ? compassToAngleDeg(item.dir) : 45;
      const rotAttr = ` transform="rotate(${rot.toFixed(1)}, ${cx.toFixed(1)}, ${icy.toFixed(1)})"`;
      const labelEl = hasLbl
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: palette.textPrimary, fontSize: 10, rubyFill: palette.textSecondary })
        : '';
      return `<g class="nd-floor-item nd-shape-camera" data-id="${escapeXml(item.id)}">
  <g${rotAttr}>
    <path d="M ${cx.toFixed(1)} ${icy.toFixed(1)} L ${(cx + 22).toFixed(1)} ${(icy - 13).toFixed(1)} A 25 25 0 0 1 ${(cx + 22).toFixed(1)} ${(icy + 13).toFixed(1)} Z" fill="${escapeXml(camColor)}" opacity="0.22" />
    <path d="M ${cx.toFixed(1)} ${icy.toFixed(1)} L ${(cx + 22).toFixed(1)} ${(icy - 13).toFixed(1)} M ${cx.toFixed(1)} ${icy.toFixed(1)} L ${(cx + 22).toFixed(1)} ${(icy + 13).toFixed(1)}" stroke="${escapeXml(camColor)}" stroke-width="1" stroke-dasharray="2.5 2" opacity="0.7" />
    <rect x="${(cx - 10).toFixed(1)}" y="${(icy - 5.5).toFixed(1)}" width="13" height="11" rx="2" fill="${fill}" stroke="${escapeXml(camColor)}" stroke-width="1.5" />
    <polygon points="${(cx + 3).toFixed(1)},${(icy - 3.5).toFixed(1)} ${(cx + 9).toFixed(1)},${(icy - 6).toFixed(1)} ${(cx + 9).toFixed(1)},${(icy + 6).toFixed(1)} ${(cx + 3).toFixed(1)},${(icy + 3.5).toFixed(1)}" fill="${escapeXml(camColor)}" />
  </g>
  ${labelEl}
</g>`;
    }
    case 'footprint': {
      // 左右の足跡シルエット（dir で8方位進行方向回転可、既定 N=-90°）
      const hasLbl = item.label.trim().length > 0;
      const iconH = hasLbl ? height - 14 : height;
      const icy = y + iconH / 2;
      const fpColor = item.color ?? palette.textSecondary;
      const rot = item.dir ? compassToAngleDeg(item.dir) + 90 : 0;
      const rotAttr = rot !== 0 ? ` transform="rotate(${rot.toFixed(1)}, ${cx.toFixed(1)}, ${icy.toFixed(1)})"` : '';
      const labelEl = hasLbl
        ? renderRichTextSvg(item.label, { x: cx, y: y + height - 3, textAnchor: 'middle', fill: palette.textSecondary, fontSize: 10, rubyFill: palette.textSecondary })
        : '';
      return `<g class="nd-floor-item nd-shape-footprint" data-id="${escapeXml(item.id)}">
  <g${rotAttr}>
    <ellipse cx="${(cx - 5.5).toFixed(1)}" cy="${(icy - 6).toFixed(1)}" rx="3.4" ry="5.5" fill="${escapeXml(fpColor)}" opacity="0.82" />
    <ellipse cx="${(cx - 5.2).toFixed(1)}" cy="${(icy + 2.5).toFixed(1)}" rx="2.6" ry="3.2" fill="${escapeXml(fpColor)}" opacity="0.82" />
    <ellipse cx="${(cx + 5.5).toFixed(1)}" cy="${(icy - 1).toFixed(1)}" rx="3.4" ry="5.5" fill="${escapeXml(fpColor)}" opacity="0.82" />
    <ellipse cx="${(cx + 5.2).toFixed(1)}" cy="${(icy + 7.5).toFixed(1)}" rx="2.6" ry="3.2" fill="${escapeXml(fpColor)}" opacity="0.82" />
  </g>
  ${labelEl}
</g>`;
    }
    case 'rounded':
    case 'rect':
    default: {
      const rx = item.shape === 'rounded' ? 10 : 2;
      return `<g class="nd-floor-item nd-shape-${escapeXml(item.shape)}" data-id="${escapeXml(item.id)}">
  <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${rx}" ry="${rx}" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.5" />
  ${renderRichTextSvg(item.label, { x: cx, y: cy, textAnchor: 'middle', verticalAlign: 'middle', fill: palette.textPrimary, fontSize: 11, rubyFill: palette.textSecondary })}
</g>`;
    }
  }
}

/**
 * 間取り図内の人物ピンを描画する
 */
export function renderFloorPerson(nodePos: PositionedPersonNode, palette: ThemePalette): string {
  const { node, x, y, width, height } = nodePos;
  const isDeceased = node.status === 'deceased';
  const accent = node.color ?? (isDeceased ? palette.floorLockedColor : palette.cardAccent);
  const border = isDeceased ? palette.floorLockedColor : accent;
  const strokeDash = isDeceased ? ' stroke-dasharray="3 2"' : '';

  const iconCx = x + 15;
  const iconCy = y + height / 2;
  const textX = x + 28;
  const displayName = isDeceased ? `† ${node.name}` : node.name;
  const nameRubyExtra = hasRubyOrBouten(node.name) ? 7 : 0;

  const iconSvg = isDeceased
    ? `<circle cx="${iconCx}" cy="${iconCy}" r="9" fill="${escapeXml(accent)}" opacity="0.22" />
  <text x="${iconCx}" y="${iconCy + 4}" text-anchor="middle" fill="${escapeXml(accent)}" font-size="12" font-weight="700">†</text>`
    : `<circle cx="${iconCx}" cy="${iconCy}" r="9" fill="${escapeXml(accent)}" />
  <circle cx="${iconCx}" cy="${iconCy - 2.2}" r="2.8" fill="#ffffff" />
  <path d="M ${iconCx - 4.5} ${iconCy + 5.5} A 4.5 4.5 0 0 1 ${iconCx + 4.5} ${iconCy + 5.5}" fill="#ffffff" />`;

  const nameMetrics = measureTextBlock(displayName, 12);
  const roleMetrics = node.role ? measureTextBlock(node.role, 10) : undefined;
  const roleTopY = roleMetrics ? y + height - roleMetrics.height - 4 : y + height;

  const roleSvg = node.role && roleMetrics
    ? renderRichTextSvg(node.role, {
        x: textX,
        y: Number((roleTopY + (roleMetrics.lineBaselines[0] ?? 10)).toFixed(1)),
        fill: palette.textSecondary,
        fontSize: 10
      })
    : '';

  const nameY = nameMetrics.lines.length > 1
    ? Number((y + 6 + (nameMetrics.lineBaselines[0] ?? 12)).toFixed(1))
    : (node.role
      ? y + 16 + nameRubyExtra
      : y + height / 2 + 4 + (nameRubyExtra > 0 ? 4 : 0));

  return `<g class="nd-floor-person${isDeceased ? ' nd-deceased' : ''}" data-id="${escapeXml(node.id)}">
  <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="14" ry="14" fill="${palette.cardBg}" stroke="${escapeXml(border)}" stroke-width="1.6"${strokeDash} />
  ${iconSvg}
  ${renderRichTextSvg(displayName, {
    x: textX,
    y: nameY,
    fill: palette.textPrimary,
    fontSize: 12,
    fontWeight: 700,
    rubyFill: palette.textSecondary
  })}
  ${roleSvg}
</g>`;
}

/**
 * 全ダイアグラム共通の吹き出し・注釈 (PositionedNote) を描画する
 */
export function renderNote(notePos: PositionedNote, palette: ThemePalette): string {
  const { note, x, y, width, height, anchor } = notePos;
  const bg = note.color ?? palette.noteBg;
  const border = palette.noteBorder;
  const cx = x + width / 2;
  const cy = y + height / 2;

  let leaderSvg = '';
  if (anchor) {
    // 吹き出しの最も近い辺の方向へ引き出し線を伸ばす
    const sx = anchor.x < x ? x : (anchor.x > x + width ? x + width : cx);
    const sy = anchor.y < y ? y : (anchor.y > y + height ? y + height : cy);
    leaderSvg = `<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${anchor.x.toFixed(1)}" y2="${anchor.y.toFixed(1)}" stroke="${escapeXml(border)}" stroke-width="1.3" stroke-dasharray="3 2" />
  <circle cx="${anchor.x.toFixed(1)}" cy="${anchor.y.toFixed(1)}" r="2.5" fill="${escapeXml(border)}" />`;
  }

  return `<g class="nd-note" data-id="${escapeXml(note.id)}">
  ${leaderSvg}
  <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width}" height="${height}" rx="6" ry="6" fill="${escapeXml(bg)}" stroke="${escapeXml(border)}" stroke-width="1.2" />
  ${renderRichTextSvg(note.text, {
    x: Number(cx.toFixed(1)),
    y: Number(cy.toFixed(1)),
    textAnchor: 'middle',
    verticalAlign: 'middle',
    fill: palette.noteText,
    fontSize: 11,
    fontWeight: 600
  })}
</g>`;
}
