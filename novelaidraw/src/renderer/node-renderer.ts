import type { PositionedGroup, PositionedPersonNode, PositionedUnionNode } from '../types';
import { escapeXml, type ThemePalette } from './themes';

/**
 * グループ枠を SVG 文字列として描画する
 */
export function renderGroupNode(groupPos: PositionedGroup, palette: ThemePalette): string {
  const { group, x, y, width, height } = groupPos;
  const stroke = group.color ?? palette.groupBorder;

  return `<g class="nd-group" data-id="${escapeXml(group.id)}">
  <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="12" ry="12" fill="${palette.groupBg}" stroke="${escapeXml(stroke)}" stroke-width="1.5" stroke-dasharray="6 4" />
  <text x="${x + 14}" y="${y + 24}" fill="${palette.groupTitle}" font-size="13" font-weight="700">${escapeXml(group.label)}</text>
</g>`;
}

/**
 * 人物カードを SVG 文字列として描画する
 */
export function renderPersonNode(nodePos: PositionedPersonNode, palette: ThemePalette): string {
  const { node, x, y, width, height } = nodePos;
  const isDeceased = node.status === 'deceased';
  const accentColor = node.color ?? (isDeceased ? palette.cardDeceasedBorder : palette.cardAccent);
  const borderColor = isDeceased ? palette.cardDeceasedBorder : (node.color ?? palette.cardBorder);
  const cardOpacity = isDeceased ? '0.82' : '1';
  const strokeDash = isDeceased ? ' stroke-dasharray="4 3"' : '';

  const centerX = x + width / 2;
  const displayName = isDeceased ? `† ${node.name}` : node.name;

  // 各行の縦位置をルビ・肩書の有無に応じてバランスよく配置
  let cursorY = y + 14;
  const parts: string[] = [];

  if (node.ruby) {
    parts.push(
      `<text x="${centerX}" y="${cursorY + 2}" text-anchor="middle" fill="${palette.textSecondary}" font-size="10">${escapeXml(node.ruby)}</text>`
    );
    cursorY += 16;
  }

  const nameY = node.ruby
    ? cursorY + 13
    : (node.role ? y + 25 : y + height / 2 + 5);

  parts.push(
    `<text x="${centerX}" y="${nameY}" text-anchor="middle" fill="${palette.textPrimary}" font-size="15" font-weight="700">${escapeXml(displayName)}</text>`
  );

  if (node.role) {
    const roleY = nameY + 14;
    const badgeWidth = Math.min(width - 16, Math.max(46, width - 22));
    const badgeX = centerX - badgeWidth / 2;
    parts.push(
      `<rect x="${badgeX}" y="${roleY}" width="${badgeWidth}" height="18" rx="9" ry="9" fill="${palette.badgeBg}" />`,
      `<text x="${centerX}" y="${roleY + 13}" text-anchor="middle" fill="${palette.badgeText}" font-size="11">${escapeXml(node.role)}</text>`
    );
  }

  return `<g class="nd-person${isDeceased ? ' nd-deceased' : ''}" data-id="${escapeXml(node.id)}" opacity="${cardOpacity}">
  <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="8" ry="8" fill="${palette.cardBg}" stroke="${escapeXml(borderColor)}" stroke-width="1.5"${strokeDash} />
  <rect x="${x + 1}" y="${y + 1}" width="${Math.max(0, width - 2)}" height="4" rx="4" ry="4" fill="${escapeXml(accentColor)}" />
  ${parts.join('\n  ')}
</g>`;
}

/**
 * 家系図の婚姻結合ドットを描画する
 */
export function renderUnionNode(unionPos: PositionedUnionNode, palette: ThemePalette): string {
  const cx = unionPos.x + unionPos.width / 2;
  const cy = unionPos.y + unionPos.height / 2;
  return `<circle class="nd-union-dot" data-id="${escapeXml(unionPos.id)}" cx="${cx}" cy="${cy}" r="3.5" fill="${palette.unionDotFill}" />`;
}
