import type { PersonNodeIR } from '../types';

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
 * テキストの推定表示幅 (px) を計算する
 */
export function estimateTextWidth(text: string, fontSize: number): number {
  if (!text) return 0;
  let totalFactor = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0x20;
    totalFactor += getCharWidthFactor(cp);
  }
  return Math.ceil(totalFactor * fontSize);
}

/**
 * エッジ・グループラベルの推定サイズを算出する
 */
export function measureLabelSize(text: string, fontSize = 12): { width: number; height: number } {
  const textWidth = estimateTextWidth(text, fontSize);
  return {
    width: Math.max(24, textWidth + 16),
    height: Math.ceil(fontSize * 1.5) + 6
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
  if (node.ruby) {
    height += 14;
  }
  if (node.role) {
    height += 24;
  }

  return { width, height };
}
