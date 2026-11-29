import { estimatePlainTextWidth } from '../layout/text-measure';
import { parseNovelRichText } from '../utils/novel-text';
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
}

/**
 * インラインのカクヨム式ルビ・傍点（《《...》》）を解析し、
 * 自己完結した純粋 SVG 要素（またはプレーンな単一 <text>）として描画する
 */
export function renderRichTextSvg(text: string, opts: RichTextSvgOptions): string {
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
