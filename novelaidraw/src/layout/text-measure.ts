import type { PersonNodeIR } from '../types';
import { hasRubyOrBouten, parseNovelRichText } from '../utils/novel-text';

/**
 * 1文字あたりの表示幅係数を判定する（DOM非依存のEast Asian Width簡易推定）
 */
function getCharWidthFactor(codePoint: number): number {
  // ASCII 印字文字
  if (codePoint >= 0x20 && codePoint <= 0x7e) {
    // 細めの文字
    if (codePoint === 0x69 || codePoint === 0x6c || codePoint === 0x49 || codePoint === 0x20 || codePoint === 0x2e || codePoint === 0x2c) {
      return 0.42;
    }
    return 0.6;
  }
  // 半角カタカナ
  if (codePoint >= 0xff61 && codePoint <= 0xff9f) {
    return 0.58;
  }
  // 日本語全角文字・漢字・全角記号等
  return 1.02;
}

/**
 * 装飾記号を含まないプレーンテキストの推定表示幅 (px) を計算する
 */
export function estimatePlainTextWidth(text: string, fontSize: number): number {
  if (!text) return 0;
  let totalFactor = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0x20;
    totalFactor += getCharWidthFactor(cp);
  }
  return Math.ceil(totalFactor * fontSize);
}

/**
 * テキストの推定表示幅 (px) を計算する（カクヨム式ルビ・傍点が含まれる場合は親文字幅とルビ幅の大きい方を採用）
 */
export function estimateTextWidth(text: string, fontSize: number): number {
  if (!text) return 0;
  if (!text.includes('《')) {
    return estimatePlainTextWidth(text, fontSize);
  }

  const rubyFontSize = Math.max(8, Math.round(fontSize * 0.64));
  let totalWidth = 0;
  for (const seg of parseNovelRichText(text)) {
    if (seg.kind === 'ruby') {
      const baseW = estimatePlainTextWidth(seg.base, fontSize);
      const rubyW = estimatePlainTextWidth(seg.ruby, rubyFontSize);
      totalWidth += Math.max(baseW, rubyW + 2);
    } else {
      totalWidth += estimatePlainTextWidth(seg.text, fontSize);
    }
  }
  return Math.ceil(totalWidth);
}

/**
 * エッジ・グループラベルの推定サイズを算出する
 */
export function measureLabelSize(text: string, fontSize = 12): { width: number; height: number } {
  const textWidth = estimateTextWidth(text, fontSize);
  const annotationExtra = hasRubyOrBouten(text) ? 10 : 0;
  return {
    width: Math.max(24, textWidth + 16),
    height: Math.ceil(fontSize * 1.5) + 6 + annotationExtra
  };
}

/**
 * 人物カードの表示サイズ (width, height) を算出する
 */
export function measurePersonCardSize(node: PersonNodeIR): { width: number; height: number } {
  const paddingX = 28;
  const minWidth = 126;

  const displayName = node.status === 'deceased' ? `† ${node.name}` : node.name;
  const nameWidth = estimateTextWidth(displayName, 15);
  const rubyWidth = node.ruby ? estimateTextWidth(node.ruby, 10) : 0;
  const roleWidth = node.role ? estimateTextWidth(node.role, 11) + 20 : 0;

  const contentWidth = Math.max(nameWidth, rubyWidth, roleWidth);
  const width = Math.max(minWidth, contentWidth + paddingX);

  let height = 42; // 名前行と上下基本余白
  if (node.ruby || hasRubyOrBouten(node.name)) {
    height += 14;
  }
  if (node.role) {
    height += 24 + (hasRubyOrBouten(node.role) ? 8 : 0);
  }

  return { width, height };
}
