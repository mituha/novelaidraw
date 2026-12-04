import { estimateTextWidth, measureTextBlock } from '../layout/text-measure';
import type { PositionedPlot, PositionedPlotEventCard } from '../types';
import { renderRichTextSvg } from './rich-text';
import { escapeXml, type ThemePalette } from './themes';

const GROUP_BY_HEADER_LABEL: Record<PositionedPlot['groupBy'], string> = {
  who: '人物 / 時間',
  where: '場所 / 時間',
  thread: 'スレッド / 時間',
  flag: 'フラグ / 時間'
};

/**
 * プロット図イベントカード 1 枚を SVG 文字列として描画する
 */
function renderEventCard(card: PositionedPlotEventCard, palette: ThemePalette): string {
  const accent = card.hasConflict
    ? palette.plotWarningBorder
    : (card.accentColor ?? palette.cardAccent);
  const border = card.hasConflict ? palette.plotWarningBorder : palette.cardBorder;
  const bg = card.hasConflict ? palette.plotWarningBg : palette.cardBg;

  const parts: string[] = [];
  parts.push(`<g class="nd-plot-card${card.hasConflict ? ' nd-plot-conflict' : ''}" data-event-id="${escapeXml(card.eventId)}">`);

  // カード本体
  parts.push(
    `  <rect x="${card.x.toFixed(1)}" y="${card.y.toFixed(1)}" width="${card.width.toFixed(1)}" height="${card.height.toFixed(1)}" rx="8" ry="8" fill="${bg}" stroke="${border}" stroke-width="${card.hasConflict ? '2' : '1.2'}" />`
  );

  // 上部アクセントバー
  parts.push(
    `  <rect x="${(card.x + 1).toFixed(1)}" y="${(card.y + 1).toFixed(1)}" width="${(card.width - 2).toFixed(1)}" height="4" rx="2" ry="2" fill="${accent}" />`
  );

  // メイン本文（ルビ・傍点・/n 改行対応）
  const titleBlock = measureTextBlock(card.title, 13, 18);
  let curY = card.y + 12 + titleBlock.height / 2;
  parts.push(
    `  ${renderRichTextSvg(card.title, {
      x: card.x + 10,
      y: curY,
      textAnchor: 'start',
      fill: palette.textPrimary,
      fontSize: 13,
      fontWeight: 600,
      verticalAlign: 'middle',
      rubyFill: palette.textSecondary
    })}`
  );
  curY = card.y + 14 + titleBlock.height;

  // 追加行（別視点の what / why / how）
  for (const extra of card.extraLines) {
    const eb = measureTextBlock(extra, 11, 15);
    parts.push(
      `  ${renderRichTextSvg(extra, {
        x: card.x + 10,
        y: curY + eb.height / 2,
        textAnchor: 'start',
        fill: palette.textSecondary,
        fontSize: 11,
        fontWeight: 400,
        verticalAlign: 'middle',
        rubyFill: palette.textSecondary
      })}`
    );
    curY += eb.height + 3;
  }

  // 矛盾時刻などの補助時刻ラベル
  if (card.timeLabel) {
    parts.push(
      `  <text x="${(card.x + 10).toFixed(1)}" y="${(curY + 11).toFixed(1)}" fill="${card.hasConflict ? palette.plotWarningText : palette.textSecondary}" font-size="10.5" font-weight="600">${escapeXml(card.timeLabel)}</text>`
    );
    curY += 16;
  }

  // 下段メタチップ（@場所 / #イベント / ⚑フラグ / thread / ⚠矛盾）
  const chips: Array<{ text: string; bg: string; fg: string }> = [];
  for (const w of card.whereLabels) {
    chips.push({ text: `@${w}`, bg: palette.plotPlaceTagBg, fg: palette.plotPlaceTagText });
  }
  if (card.eventKey) {
    chips.push({ text: `#${card.eventKey}`, bg: palette.plotEventTagBg, fg: palette.plotEventTagText });
  }
  for (const f of card.flagLabels) {
    chips.push({ text: `⚑${f}`, bg: palette.badgeBg, fg: palette.badgeText });
  }
  for (const t of card.threadLabels) {
    chips.push({ text: t, bg: palette.badgeBg, fg: palette.badgeText });
  }
  if (card.hasConflict) {
    chips.push({ text: '⚠矛盾', bg: palette.plotWarningBorder, fg: '#ffffff' });
  }

  if (chips.length > 0) {
    let chipX = card.x + 10;
    let chipY = curY + 2;
    const maxRight = card.x + card.width - 8;

    for (const chip of chips) {
      const cw = Math.ceil(estimateTextWidth(chip.text, 10) + 12);
      if (chipX > card.x + 10 && chipX + cw > maxRight) {
        chipX = card.x + 10;
        chipY += 20;
      }
      parts.push(
        `  <rect x="${chipX.toFixed(1)}" y="${chipY.toFixed(1)}" width="${cw}" height="16" rx="4" ry="4" fill="${chip.bg}" />`,
        `  <text x="${(chipX + cw / 2).toFixed(1)}" y="${(chipY + 11.5).toFixed(1)}" text-anchor="middle" fill="${chip.fg}" font-size="10" font-weight="600">${escapeXml(chip.text)}</text>`
      );
      chipX += cw + 4;
    }
  }

  parts.push('</g>');
  return parts.join('\n');
}

/**
 * レイアウト確定済みの PositionedPlot を Pure SVG 要素群へ変換する
 */
export function renderPlotSvg(plot: PositionedPlot, palette: ThemePalette): string {
  const parts: string[] = [];

  // 1. レーン交互背景帯とグリッド線
  const isHoriz = plot.orientation === 'horizontal';
  const gridRight = isHoriz
    ? (plot.slots.length > 0 ? plot.slots[plot.slots.length - 1].x + plot.slots[plot.slots.length - 1].width : plot.headerRect.x + plot.headerRect.width)
    : (plot.lanes.length > 0 ? plot.lanes[plot.lanes.length - 1].x + plot.lanes[plot.lanes.length - 1].width : plot.headerRect.x + plot.headerRect.width);
  const gridBottom = isHoriz
    ? (plot.lanes.length > 0 ? plot.lanes[plot.lanes.length - 1].y + plot.lanes[plot.lanes.length - 1].height : plot.headerRect.y + plot.headerRect.height)
    : (plot.slots.length > 0 ? plot.slots[plot.slots.length - 1].y + plot.slots[plot.slots.length - 1].height : plot.headerRect.y + plot.headerRect.height);

  parts.push('<g class="nd-plot-grid">');
  // レーン背景
  plot.lanes.forEach((lane, idx) => {
    if (idx % 2 === 1) {
      if (isHoriz) {
        parts.push(
          `  <rect x="${plot.headerRect.x}" y="${lane.y}" width="${gridRight - plot.headerRect.x}" height="${lane.height}" fill="${palette.plotLaneAltBg}" />`
        );
      } else {
        parts.push(
          `  <rect x="${lane.x}" y="${plot.headerRect.y}" width="${lane.width}" height="${gridBottom - plot.headerRect.y}" fill="${palette.plotLaneAltBg}" />`
        );
      }
    }
  });

  // 左上コーナーヘッダー
  const cornerLabel = isHoriz
    ? GROUP_BY_HEADER_LABEL[plot.groupBy]
    : GROUP_BY_HEADER_LABEL[plot.groupBy].split(' / ').reverse().join(' / ');
  parts.push(
    `  <rect x="${plot.headerRect.x}" y="${plot.headerRect.y}" width="${plot.headerRect.width}" height="${plot.headerRect.height}" rx="6" ry="6" fill="${palette.plotHeaderBg}" stroke="${palette.plotGridLine}" stroke-width="1" />`,
    `  <text x="${(plot.headerRect.x + plot.headerRect.width / 2).toFixed(1)}" y="${(plot.headerRect.y + plot.headerRect.height / 2 + 4).toFixed(1)}" text-anchor="middle" fill="${palette.textSecondary}" font-size="11" font-weight="600">${escapeXml(cornerLabel)}</text>`
  );

  // 時間スロットヘッダー ＆ 罫線
  for (const slot of plot.slots) {
    parts.push(
      `  <rect class="nd-plot-slot-header" x="${slot.x}" y="${slot.y}" width="${slot.width}" height="${slot.height}" fill="${palette.plotHeaderBg}" stroke="${palette.plotGridLine}" stroke-width="1" />`,
      `  <text class="nd-plot-time-label" x="${(slot.x + slot.width / 2).toFixed(1)}" y="${(slot.y + slot.height / 2 + 4).toFixed(1)}" text-anchor="middle" fill="${palette.textPrimary}" font-size="12" font-weight="700">${escapeXml(slot.label)}</text>`
    );
    if (isHoriz) {
      parts.push(
        `  <line x1="${slot.x}" y1="${slot.y + slot.height}" x2="${slot.x}" y2="${gridBottom}" stroke="${palette.plotGridLine}" stroke-width="1" />`
      );
    } else {
      parts.push(
        `  <line x1="${slot.x + slot.width}" y1="${slot.y}" x2="${gridRight}" y2="${slot.y}" stroke="${palette.plotGridLine}" stroke-width="1" />`
      );
    }
  }

  // レーンヘッダー ＆ 罫線
  for (const lane of plot.lanes) {
    const accent = lane.color ?? palette.cardAccent;
    const displayName = lane.kind === 'flag' ? `⚑ ${lane.label}` : lane.label;
    parts.push(
      `  <rect class="nd-plot-lane-header" x="${lane.x}" y="${lane.y}" width="${lane.width}" height="${lane.height}" fill="${palette.plotHeaderBg}" stroke="${palette.plotGridLine}" stroke-width="1" />`
    );
    if (isHoriz) {
      parts.push(
        `  <rect x="${lane.x}" y="${lane.y + 4}" width="4" height="${Math.max(8, lane.height - 8)}" rx="2" fill="${accent}" />`,
        `  <line x1="${lane.x + lane.width}" y1="${lane.y}" x2="${gridRight}" y2="${lane.y}" stroke="${palette.plotGridLine}" stroke-width="1" />`
      );
    } else {
      parts.push(
        `  <rect x="${lane.x + 4}" y="${lane.y}" width="${Math.max(8, lane.width - 8)}" height="4" rx="2" fill="${accent}" />`,
        `  <line x1="${lane.x}" y1="${lane.y + lane.height}" x2="${lane.x}" y2="${gridBottom}" stroke="${palette.plotGridLine}" stroke-width="1" />`
      );
    }
    parts.push(
      `  ${renderRichTextSvg(displayName, {
        x: lane.x + lane.width / 2 + (isHoriz ? 2 : 0),
        y: lane.y + lane.height / 2 + (isHoriz ? 0 : 2),
        textAnchor: 'middle',
        fill: palette.textPrimary,
        fontSize: 13,
        fontWeight: 700,
        verticalAlign: 'middle',
        rubyFill: palette.textSecondary
      })}`
    );
  }

  // 外枠
  parts.push(
    `  <rect x="${plot.headerRect.x}" y="${plot.headerRect.y}" width="${gridRight - plot.headerRect.x}" height="${gridBottom - plot.headerRect.y}" rx="6" ry="6" fill="none" stroke="${palette.cardBorder}" stroke-width="1.2" />`
  );
  parts.push('</g>');

  // 2. 明示シーンの背景枠
  if (plot.sceneBands.length > 0) {
    parts.push('<g class="nd-plot-scenes">');
    for (const band of plot.sceneBands) {
      parts.push(
        `  <rect x="${band.x.toFixed(1)}" y="${band.y.toFixed(1)}" width="${band.width.toFixed(1)}" height="${band.height.toFixed(1)}" rx="8" ry="8" fill="${palette.plotSceneBg}" stroke="${palette.plotSceneBorder}" stroke-width="1.2" stroke-dasharray="5 3" />`,
        `  <text x="${(band.x + 8).toFixed(1)}" y="${(band.y + 13).toFixed(1)}" fill="${palette.plotSceneBorder}" font-size="10.5" font-weight="700">Scene: ${escapeXml(band.name)}</text>`
      );
    }
    parts.push('</g>');
  }

  // 3. 同一イベントのレーン間接続線
  if (plot.connectors.length > 0) {
    parts.push('<g class="nd-plot-connectors">');
    for (const conn of plot.connectors) {
      const stroke = conn.hasConflict ? palette.plotWarningBorder : (conn.color ?? palette.edgeDefault);
      parts.push(
        `  <line x1="${conn.x1.toFixed(1)}" y1="${conn.y1.toFixed(1)}" x2="${conn.x2.toFixed(1)}" y2="${conn.y2.toFixed(1)}" stroke="${stroke}" stroke-width="1.8" stroke-dasharray="4 3" opacity="0.75" />`
      );
    }
    parts.push('</g>');
  }

  // 4. イベントカード群
  parts.push('<g class="nd-plot-cards">');
  for (const card of plot.cards) {
    parts.push(renderEventCard(card, palette));
  }
  parts.push('</g>');

  // 5. 矛盾・アリバイ警告フッター
  if (plot.warningBox) {
    const wb = plot.warningBox;
    parts.push('<g class="nd-plot-warnings">');
    parts.push(
      `  <rect x="${wb.x}" y="${wb.y}" width="${wb.width}" height="${wb.height}" rx="8" ry="8" fill="${palette.plotWarningBg}" stroke="${palette.plotWarningBorder}" stroke-width="1.4" />`
    );
    wb.lines.forEach((line, idx) => {
      parts.push(
        `  <text x="${wb.x + 12}" y="${wb.y + 20 + idx * 19}" fill="${palette.plotWarningText}" font-size="11.5" font-weight="600">${escapeXml(line)}</text>`
      );
    });
    parts.push('</g>');
  }

  return parts.join('\n');
}
