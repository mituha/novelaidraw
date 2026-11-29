import { estimatePlainTextWidth, measureTextBlock } from '../layout/text-measure';
import { parseNovelRichText, splitDisplayLines } from '../utils/novel-text';
import { escapeXml } from './themes';

export interface RichTextSvgOptions {
  x: number;
  y: number;
  fill: string;
  fontSize: number;
  fontWeight?: string | number;
  textAnchor?: 'start' | 'middle' | 'end';
  rubyFill?: string;
  className?: string;
  /** 'baseline': y は1行目のベースライン (既定) / 'middle': y はテキストブロック全体の上下中央 */
  verticalAlign?: 'baseline' | 'middle';
}

/**
 * 1行分のカクヨム式ルビ・傍点（《《...》》）を解析して純粋 SVG 要素として描画する
 */
function renderSingleLineRichTextSvg(text: string, opts: RichTextSvgOptions): string {
  const {
    x,
    y,
    fill,
    fontSize,
    fontWeight,
    textAnchor = 'start',
    rubyFill = fill,
    className
  } = opts;

  const weightAttr = fontWeight !== undefined ? ` font-weight="${fontWeight}"` : '';
  const anchorAttr = textAnchor !== 'start' ? ` text-anchor="${textAnchor}"` : '';
  const clsAttr = className ? ` class="${escapeXml(className)}"` : '';

  const segments = parseNovelRichText(text);
  const hasRich = segments.some((s) => s.kind === 'ruby' || s.kind === 'bouten');

  if (!hasRich) {
    return `<text${clsAttr} x="${x}" y="${y}"${anchorAttr} fill="${escapeXml(fill)}" font-size="${fontSize}"${weightAttr}>${escapeXml(text)}</text>`;
  }

  const rubyFontSize = Math.max(8, Math.round(fontSize * 0.64));
  const boutenFontSize = Math.max(8, Math.round(fontSize * 0.6));

  interface MeasuredSegment {
    seg: (typeof segments)[number];
    slotW: number;
    baseW: number;
  }

  const measured: MeasuredSegment[] = segments.map((seg) => {
    if (seg.kind === 'ruby') {
      const baseW = estimatePlainTextWidth(seg.base, fontSize);
      const rubyW = estimatePlainTextWidth(seg.ruby, rubyFontSize);
      return { seg, baseW, slotW: Math.max(baseW, rubyW + 2) };
    }
    const baseW = estimatePlainTextWidth(seg.text, fontSize);
    return { seg, baseW, slotW: baseW };
  });

  const totalW = measured.reduce((acc, m) => acc + m.slotW, 0);
  let cursorX = x;
  if (textAnchor === 'middle') {
    cursorX = x - totalW / 2;
  } else if (textAnchor === 'end') {
    cursorX = x - totalW;
  }

  const innerParts: string[] = [];
  const rubyY = (y - fontSize * 0.92).toFixed(1);
  const boutenY = (y - fontSize * 0.88).toFixed(1);

  for (const { seg, slotW, baseW } of measured) {
    const segCx = (cursorX + slotW / 2).toFixed(1);

    if (seg.kind === 'text') {
      innerParts.push(
        `<text x="${segCx}" y="${y}" text-anchor="middle" fill="${escapeXml(fill)}" font-size="${fontSize}"${weightAttr} xml:space="preserve">${escapeXml(seg.text)}</text>`
      );
    } else if (seg.kind === 'ruby') {
      innerParts.push(
        `<text class="nd-ruby" x="${segCx}" y="${rubyY}" text-anchor="middle" fill="${escapeXml(rubyFill)}" font-size="${rubyFontSize}">${escapeXml(seg.ruby)}</text>`,
        `<text x="${segCx}" y="${y}" text-anchor="middle" fill="${escapeXml(fill)}" font-size="${fontSize}"${weightAttr}>${escapeXml(seg.base)}</text>`
      );
    } else {
      // 傍点（《《...》》）：親文字を描画し、1文字ずつの中心真上に「﹅」を配置
      innerParts.push(
        `<text x="${segCx}" y="${y}" text-anchor="middle" fill="${escapeXml(fill)}" font-size="${fontSize}"${weightAttr}>${escapeXml(seg.text)}</text>`
      );
      let charX = cursorX + (slotW - baseW) / 2;
      for (const ch of seg.text) {
        const cw = estimatePlainTextWidth(ch, fontSize);
        const dotX = (charX + cw / 2).toFixed(1);
        innerParts.push(
          `<text class="nd-bouten" x="${dotX}" y="${boutenY}" text-anchor="middle" fill="${escapeXml(rubyFill)}" font-size="${boutenFontSize}">﹅</text>`
        );
        charX += cw;
      }
    }

    cursorX += slotW;
  }

  const groupClass = className ? `nd-rich-text ${escapeXml(className)}` : 'nd-rich-text';
  return `<g class="${groupClass}">\n  ${innerParts.join('\n  ')}\n</g>`;
}

/**
 * インラインのカクヨム式ルビ・傍点および `/n` 複数行を解析し、
 * 自己完結した純粋 SVG 要素として描画する
 */
export function renderRichTextSvg(text: string, opts: RichTextSvgOptions): string {
  const lines = splitDisplayLines(text);
  const verticalAlign = opts.verticalAlign ?? 'baseline';

  if (lines.length <= 1 && verticalAlign === 'baseline') {
    return renderSingleLineRichTextSvg(lines[0] ?? '', opts);
  }

  const metrics = measureTextBlock(text, opts.fontSize);
  const topY =
    verticalAlign === 'middle'
      ? opts.y - metrics.height / 2
      : opts.y - (metrics.lineBaselines[0] ?? opts.fontSize);

  if (lines.length <= 1) {
    const lineY = Number((topY + (metrics.lineBaselines[0] ?? opts.fontSize)).toFixed(1));
    return renderSingleLineRichTextSvg(lines[0] ?? '', { ...opts, y: lineY });
  }

  const renderedLines = lines.map((line, i) => {
    const lineY = Number((topY + (metrics.lineBaselines[i] ?? opts.fontSize)).toFixed(1));
    return renderSingleLineRichTextSvg(line, { ...opts, y: lineY, className: undefined });
  });

  const groupClass = opts.className
    ? `nd-rich-text nd-multiline ${escapeXml(opts.className)}`
    : 'nd-rich-text nd-multiline';
  return `<g class="${groupClass}">\n  ${renderedLines.join('\n  ')}\n</g>`;
}
