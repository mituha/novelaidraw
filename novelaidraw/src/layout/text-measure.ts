import type { PersonNodeIR } from '../types';
import { hasRubyOrBouten, parseNovelRichText, splitDisplayLines } from '../utils/novel-text';

export interface TextBlockMetrics {
  lines: string[];
  width: number;
  height: number;
  lineBaselines: number[];
}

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
 * 1行分テキストの推定表示幅 (px) を計算する（カクヨム式ルビ・傍点が含まれる場合は親文字幅とルビ幅の大きい方を採用）
 */
export function estimateSingleLineWidth(text: string, fontSize: number): number {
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
 * テキスト（`/n` 改行含む）の推定最大行幅 (px) を計算する
 */
export function estimateTextWidth(text: string, fontSize: number): number {
  if (!text) return 0;
  const lines = splitDisplayLines(text);
  let maxWidth = 0;
  for (const line of lines) {
    const w = estimateSingleLineWidth(line, fontSize);
    if (w > maxWidth) maxWidth = w;
  }
  return maxWidth;
}

/**
 * 複数行（`/n`）・ルビ・傍点を含むテキストブロックの全体サイズと各行ベースライン Y を計測する
 */
export function measureTextBlock(text: string, fontSize: number, lineSpacing = 1.38): TextBlockMetrics {
  const lines = splitDisplayLines(text);
  let maxW = 0;
  const lineBaselines: number[] = [];
  let cursorTop = 0;
  const stepGap = Math.ceil(fontSize * (lineSpacing - 1));

  for (const line of lines) {
    const w = estimateSingleLineWidth(line, fontSize);
    if (w > maxW) maxW = w;

    const rubyExtra = hasRubyOrBouten(line) ? Math.ceil(fontSize * 0.68) : 0;
    const baseline = cursorTop + fontSize + rubyExtra;
    lineBaselines.push(baseline);
    cursorTop = baseline + stepGap;
  }

  const descender = Math.ceil(fontSize * 0.25);
  const totalHeight = lines.length > 0
    ? Math.max(fontSize, cursorTop - stepGap + descender)
    : fontSize;

  return {
    lines,
    width: maxW,
    height: totalHeight,
    lineBaselines
  };
}

/**
 * カクヨム式ルビ・傍点および既存の明示改行（`/n`・`\n`・実改行）を保持したまま、
 * 指定した最大表示幅 (px) を超える行を自動折り返しした文字列を返す
 */
export function wrapTextToWidth(text: string, fontSize: number, maxWidth: number): string {
  if (!text || maxWidth <= 0) return text;

  const rawLines = splitDisplayLines(text);
  const outLines: string[] = [];

  for (const rawLine of rawLines) {
    if (!rawLine || estimateSingleLineWidth(rawLine, fontSize) <= maxWidth) {
      outLines.push(rawLine);
      continue;
    }

    // ルビ・傍点は1塊のトークンとして分割禁止、通常テキストは1文字単位で扱う
    const tokens: string[] = [];
    for (const seg of parseNovelRichText(rawLine)) {
      if (seg.kind === 'ruby') {
        tokens.push(`|${seg.base}《${seg.ruby}》`);
      } else if (seg.kind === 'bouten') {
        tokens.push(`《《${seg.text}》》`);
      } else {
        for (const ch of seg.text) {
          tokens.push(ch);
        }
      }
    }

    let current = '';
    for (const tok of tokens) {
      if (!current && (tok === ' ' || tok === '　')) continue;
      const candidate = current + tok;
      if (current && estimateSingleLineWidth(candidate, fontSize) > maxWidth) {
        // 直前に空白区切りがあり、1行目が十分な幅を保てる場合は空白位置で綺麗に折り返す
        const lastSpace = Math.max(current.lastIndexOf(' '), current.lastIndexOf('　'));
        if (lastSpace > 0) {
          const head = current.slice(0, lastSpace).trimEnd();
          const tail = current.slice(lastSpace + 1);
          if (head && estimateSingleLineWidth(head, fontSize) >= maxWidth * 0.45) {
            outLines.push(head);
            current = (tail + tok).trimStart();
            continue;
          }
        }
        outLines.push(current.trimEnd());
        current = tok === ' ' || tok === '　' ? '' : tok;
      } else {
        current = candidate;
      }
    }
    if (current) {
      outLines.push(current.trimEnd());
    }
  }

  return outLines.join('\n');
}

/**
 * エッジ・グループラベルの推定サイズを算出する
 */
export function measureLabelSize(text: string, fontSize = 12): { width: number; height: number } {
  const metrics = measureTextBlock(text, fontSize);
  const singleHeight = Math.ceil(fontSize * 1.5) + 6;
  if (metrics.lines.length <= 1) {
    const annotationExtra = hasRubyOrBouten(text) ? 10 : 0;
    return {
      width: Math.max(24, metrics.width + 16),
      height: singleHeight + annotationExtra
    };
  }
  return {
    width: Math.max(24, metrics.width + 16),
    height: Math.max(singleHeight, metrics.height + 12)
  };
}

/**
 * 人物カードの表示サイズ (width, height) を算出する
 */
export function measurePersonCardSize(node: PersonNodeIR): { width: number; height: number } {
  const paddingX = 28;
  const minWidth = 126;

  const displayName = node.status === 'deceased' ? `† ${node.name}` : node.name;
  const nameMetrics = measureTextBlock(displayName, 15);
  const rubyWidth = node.ruby ? estimateTextWidth(node.ruby, 10) : 0;
  const roleMetrics = node.role ? measureTextBlock(node.role, 11) : undefined;
  const roleWidth = roleMetrics ? roleMetrics.width + 20 : 0;

  const contentWidth = Math.max(nameMetrics.width, rubyWidth, roleWidth);
  const width = Math.max(minWidth, contentWidth + paddingX);

  let height = 42; // 名前行と上下基本余白
  const nameHasRuby = hasRubyOrBouten(node.name);
  if (node.ruby || nameHasRuby) {
    height += 14;
  }
  if (nameMetrics.lines.length > 1) {
    const baseSingleNameH = nameHasRuby ? 31 : 19;
    height += Math.max(0, nameMetrics.height - baseSingleNameH);
  }
  if (roleMetrics && node.role) {
    const roleHasRuby = hasRubyOrBouten(node.role);
    const baseSingleRoleH = roleHasRuby ? 24 : 14;
    height += 24 + (roleHasRuby ? 8 : 0) + Math.max(0, roleMetrics.height - baseSingleRoleH);
  }

  return { width, height };
}
