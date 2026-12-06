import type {
  Point2D,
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

/**
 * 部屋（床面・建築壁・タイトルラベル）を SVG として描画する
 */
export function renderRoom(roomPos: PositionedRoom, palette: ThemePalette): string {
  const { room, x, y, width, height, shape, cx, cy, radius, rotationDeg, localWidth, localHeight } = roomPos;
  const fill = room.color ?? palette.floorRoomBg;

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
    case 'stairs': {
      const stepLines: string[] = [];
      for (let sx = x + 10; sx < x + width - 6; sx += 10) {
        stepLines.push(
          `<line x1="${sx}" y1="${y + 2}" x2="${sx}" y2="${y + height - 2}" stroke="${escapeXml(stroke)}" stroke-width="1" opacity="0.55" />`
        );
      }
      return `<g class="nd-floor-item nd-shape-stairs" data-id="${escapeXml(item.id)}">
  <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="3" ry="3" fill="${fill}" stroke="${escapeXml(stroke)}" stroke-width="1.5" />
  ${stepLines.join('\n  ')}
  <rect x="${cx - 20}" y="${cy - 8}" width="40" height="16" rx="4" fill="${fill}" opacity="0.9" />
  ${renderRichTextSvg(item.label, { x: cx, y: cy, textAnchor: 'middle', verticalAlign: 'middle', fill: palette.textPrimary, fontSize: 11, fontWeight: 600, rubyFill: palette.textSecondary })}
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
