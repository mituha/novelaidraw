import { estimateTextWidth } from '../layout/text-measure';
import { computeMonospaceColumnOffset } from '../parser/error-formatter';
import { detectThemeHint } from '../parser/frontmatter';
import type { DiagramTheme, NovelaidrawDiagnostic, RenderOptions } from '../types';
import { escapeXml, THEME_PALETTES } from './themes';

const MONO_FONT = "'JetBrains Mono', 'Consolas', 'BIZ UDGothic', 'MS Gothic', monospace";
const SANS_FONT = "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Yu Gothic UI', 'Meiryo', sans-serif";

interface ErrorThemeColors {
  headerBg: string;
  headerBorder: string;
  accentRed: string;
  codeBg: string;
  codeBorder: string;
  errorLineBg: string;
  hintBg: string;
  hintBorder: string;
  hintText: string;
}

const ERROR_THEME_COLORS: Record<DiagramTheme, ErrorThemeColors> = {
  dark: {
    headerBg: '#3b151c',
    headerBorder: '#ef4444',
    accentRed: '#f87171',
    codeBg: '#0b1120',
    codeBorder: '#334155',
    errorLineBg: 'rgba(239, 68, 68, 0.22)',
    hintBg: '#272012',
    hintBorder: '#f59e0b',
    hintText: '#fde68a'
  },
  light: {
    headerBg: '#fef2f2',
    headerBorder: '#dc2626',
    accentRed: '#b91c1c',
    codeBg: '#f1f5f9',
    codeBorder: '#cbd5e1',
    errorLineBg: 'rgba(239, 68, 68, 0.14)',
    hintBg: '#fffbeb',
    hintBorder: '#d97706',
    hintText: '#78350f'
  },
  sepia: {
    headerBg: '#f9e6e2',
    headerBorder: '#b91c1c',
    accentRed: '#b91c1c',
    codeBg: '#efe7da',
    codeBorder: '#c8b6a6',
    errorLineBg: 'rgba(185, 28, 28, 0.14)',
    hintBg: '#fdf6dc',
    hintBorder: '#b45309',
    hintText: '#5c3409'
  }
};

/**
 * 表示幅 (px) に収まるようテキストを指定最大幅で折り返す
 */
function wrapTextByWidth(text: string, fontSize: number, maxWidth: number): string[] {
  if (!text) return [''];
  const lines: string[] = [];
  for (const rawLine of text.split('\n')) {
    let current = '';
    for (const ch of rawLine) {
      const next = current + ch;
      if (current.length > 0 && estimateTextWidth(next, fontSize) > maxWidth) {
        lines.push(current);
        current = ch;
      } else {
        current = next;
      }
    }
    if (current.length > 0 || rawLine.length === 0) {
      lines.push(current);
    }
  }
  return lines;
}

/**
 * SVG 文字列が novelaidraw のエラー表示用 SVG かどうかを判定する
 */
export function isErrorSvg(svg: string): boolean {
  return svg.includes('data-error="true"') || svg.includes('nd-error-svg');
}

/**
 * 診断情報リストから小説執筆者向けの視覚的なエラー表示用 SVG を生成する
 */
export function renderErrorSvg(
  input: string,
  diagnostics: NovelaidrawDiagnostic[],
  options?: RenderOptions
): string {
  const theme: DiagramTheme = options?.theme ?? detectThemeHint(input) ?? 'dark';
  const palette = THEME_PALETTES[theme] ?? THEME_PALETTES.dark;
  const errColors = ERROR_THEME_COLORS[theme] ?? ERROR_THEME_COLORS.dark;

  const first: NovelaidrawDiagnostic = diagnostics[0] ?? {
    kind: 'parser',
    line: 1,
    column: 1,
    lineText: '',
    message: '構文エラーが発生しました。'
  };

  const normalizedLines = input.replace(/\r\n/g, '\n').split('\n');
  const startLine = Math.max(1, first.line - 1);
  const endLine = Math.min(normalizedLines.length, first.line + 1);
  const snippetLines: Array<{ num: number; text: string; isError: boolean }> = [];
  let maxSnippetWidth = 420;

  for (let ln = startLine; ln <= endLine; ln++) {
    const text = normalizedLines[ln - 1] ?? '';
    snippetLines.push({ num: ln, text, isError: ln === first.line });
    maxSnippetWidth = Math.max(maxSnippetWidth, estimateTextWidth(text, 13) + 120);
  }

  const cardWidth = Math.max(600, Math.min(860, maxSnippetWidth + 48));
  const innerWidth = cardWidth - 48;

  const msgLines = wrapTextByWidth(first.message, 14, innerWidth - 20);
  const hintLines = first.hint
    ? wrapTextByWidth(`💡 ヒント: ${first.hint}`, 12.5, innerWidth - 28)
    : [];

  // 各セクションの高さ計算
  const padY = 20;
  const headerH = 40;
  const msgTop = padY + headerH + 14;
  const msgLineH = 21;
  const msgBlockH = msgLines.length * msgLineH;

  const codeTop = msgTop + msgBlockH + 12;
  const codeLineH = 22;
  const pointerRowH = first.lineText.length > 0 ? 18 : 0;
  const codeBlockH = 16 + snippetLines.length * codeLineH + pointerRowH + 10;

  const hintTop = codeTop + codeBlockH + 14;
  const hintLineH = 19;
  const hintBlockH = hintLines.length > 0 ? 16 + hintLines.length * hintLineH : 0;

  const extraCount = Math.max(0, diagnostics.length - 1);
  const footerTop = (hintBlockH > 0 ? hintTop + hintBlockH : codeTop + codeBlockH) + 12;
  const footerH = extraCount > 0 ? 20 : 0;
  const totalHeight = Math.ceil(footerTop + footerH + 14);

  const parts: string[] = [];

  // 1. エラータイトルバー
  const headerTitle = `⚠ 文法エラーが見つかりました（${first.line}行目・${first.column}列目）`;
  parts.push(
    `<rect x="24" y="${padY}" width="${innerWidth}" height="${headerH}" rx="8" ry="8" fill="${errColors.headerBg}" stroke="${errColors.headerBorder}" stroke-width="1.5" />`,
    `<text x="40" y="${padY + 25}" fill="${errColors.accentRed}" font-size="15" font-weight="700">${escapeXml(headerTitle)}</text>`
  );

  // 2. 日本語メッセージ本文
  msgLines.forEach((line, idx) => {
    const y = msgTop + 14 + idx * msgLineH;
    parts.push(
      `<text x="28" y="${y}" fill="${palette.textPrimary}" font-size="14" font-weight="600">${escapeXml(line)}</text>`
    );
  });

  // 3. 該当コード抜粋と ^ ポインタ
  parts.push(
    `<rect x="24" y="${codeTop}" width="${innerWidth}" height="${codeBlockH}" rx="8" ry="8" fill="${errColors.codeBg}" stroke="${errColors.codeBorder}" stroke-width="1" />`
  );

  const lineNumDigits = Math.max(2, String(endLine).length);
  const codeX = 36 + lineNumDigits * 10 + 16;
  let cy = codeTop + 22;

  for (const sLine of snippetLines) {
    if (sLine.isError) {
      parts.push(
        `<rect x="25" y="${cy - 15}" width="${innerWidth - 2}" height="${codeLineH}" fill="${errColors.errorLineBg}" />`
      );
    }
    const lineNumPadded = String(sLine.num).padStart(lineNumDigits, ' ');
    parts.push(
      `<text x="36" y="${cy}" fill="${sLine.isError ? errColors.accentRed : palette.textSecondary}" font-size="12.5" font-family="${MONO_FONT}" font-weight="${sLine.isError ? '700' : '400'}" xml:space="preserve">${escapeXml(lineNumPadded)} |</text>`,
      `<text x="${codeX}" y="${cy}" fill="${palette.textPrimary}" font-size="13" font-family="${MONO_FONT}" xml:space="preserve">${escapeXml(sLine.text)}</text>`
    );
    cy += codeLineH;

    if (sLine.isError && first.lineText.length > 0) {
      const colOffset = computeMonospaceColumnOffset(sLine.text, first.column);
      const pointerWidth = Math.max(1, (first.endColumn ?? first.column + 1) - first.column);
      const caretX = codeX + colOffset * 7.8;
      const carets = '^'.repeat(Math.min(12, pointerWidth));
      parts.push(
        `<text x="${caretX.toFixed(1)}" y="${cy - 2}" fill="${errColors.accentRed}" font-size="13" font-family="${MONO_FONT}" font-weight="700">${caretX > cardWidth - 40 ? '^' : carets}</text>`
      );
      cy += pointerRowH;
    }
  }

  // 4. 修正ヒントボックス
  if (hintLines.length > 0) {
    parts.push(
      `<rect x="24" y="${hintTop}" width="${innerWidth}" height="${hintBlockH}" rx="8" ry="8" fill="${errColors.hintBg}" stroke="${errColors.hintBorder}" stroke-width="1" />`
    );
    hintLines.forEach((line, idx) => {
      const hy = hintTop + 22 + idx * hintLineH;
      parts.push(
        `<text x="38" y="${hy}" fill="${errColors.hintText}" font-size="12.5" font-weight="500">${escapeXml(line)}</text>`
      );
    });
  }

  // 5. 複数エラー時の補足件数
  if (extraCount > 0) {
    parts.push(
      `<text x="28" y="${footerTop + 12}" fill="${palette.textSecondary}" font-size="11.5">※ このほかに ${extraCount} 件の構文エラーが検出されています。</text>`
    );
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${cardWidth} ${totalHeight}" width="${cardWidth}" height="${totalHeight}" class="novelaidraw-svg nd-error-svg nd-theme-${theme}" data-error="true" style="max-width: 100%; height: auto; font-family: ${SANS_FONT};">
<rect x="0" y="0" width="${cardWidth}" height="${totalHeight}" rx="12" ry="12" fill="${palette.background}" />
${parts.join('\n')}
</svg>`;
}
