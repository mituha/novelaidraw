import type { PositionedGroup, PositionedPersonNode, PositionedUnionNode } from '../types';
import { hasRubyOrBouten } from '../utils/novel-text';
import { renderRichTextSvg } from './rich-text';
import { escapeXml, type ThemePalette } from './themes';

/**
 * グループ枠を SVG 文字列として描画する
 */
export function renderGroupNode(groupPos: PositionedGroup, palette: ThemePalette): string {
  const { group, x, y, width, height } = groupPos;
  const stroke = group.color ?? palette.groupBorder;
  const titleY = hasRubyOrBouten(group.label) ? y + 27 : y + 24;
  const titleSvg = renderRichTextSvg(group.label, {
    x: x + 14,
    y: titleY,
    fill: palette.groupTitle,
    fontSize: 13,
    fontWeight: 700,
    rubyFill: palette.textSecondary
  });

  return `<g class="nd-group" data-id="${escapeXml(group.id)}">
  <rect x="${x}" y="${y}" width="${width}" height="${height}" rx="12" ry="12" fill="${palette.groupBg}" stroke="${escapeXml(stroke)}" stroke-width="1.5" stroke-dasharray="6 4" />
  ${titleSvg}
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
  const hasInlineNameRuby = hasRubyOrBouten(node.name);
  const hasRoleRuby = Boolean(node.role && hasRubyOrBouten(node.role));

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
    : hasInlineNameRuby
      ? (node.role ? y + 34 : y + height / 2 + 8)
      : (node.role ? y + 25 : y + height / 2 + 5);

  parts.push(
    renderRichTextSvg(displayName, {
      x: centerX,
      y: nameY,
      textAnchor: 'middle',
      fill: palette.textPrimary,
      fontSize: 15,
      fontWeight: 700,
      rubyFill: palette.textSecondary
    })
  );

  if (node.role) {
    const roleY = nameY + 13;
    const badgeHeight = hasRoleRuby ? 26 : 18;
    const badgeWidth = Math.min(width - 16, Math.max(46, width - 22));
    const badgeX = centerX - badgeWidth / 2;
    const roleTextY = hasRoleRuby ? roleY + 20 : roleY + 13;
    parts.push(
      `<rect x="${badgeX}" y="${roleY}" width="${badgeWidth}" height="${badgeHeight}" rx="9" ry="9" fill="${palette.badgeBg}" />`,
      renderRichTextSvg(node.role, {
        x: centerX,
        y: roleTextY,
        textAnchor: 'middle',
        fill: palette.badgeText,
        fontSize: 11,
        rubyFill: palette.textSecondary
      })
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
