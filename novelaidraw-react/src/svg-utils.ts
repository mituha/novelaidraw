export interface SvgDimensions {
  width: number;
  height: number;
}

/**
 * SVG の開始タグ文字列から属性値を取得する（大文字・小文字を区別しない）
 */
function extractSvgTagAttribute(svgOpenTag: string, attrName: string): string | null {
  const regex = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = svgOpenTag.match(regex);
  if (!match) return null;
  return (match[1] ?? match[2] ?? '').trim();
}

/**
 * 数値または px 表記から正の有限数値を抽出する（% や auto は null）
 */
function parsePositivePx(value: string | null): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.endsWith('%')) return null;
  const match = trimmed.match(/^([+-]?(?:\d+\.?\d*|\.\d+))(?:px)?$/i);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isFinite(num) && num > 0 ? num : null;
}

/**
 * SVG 文字列のルート <svg> タグから固有の幅・高さ（px相当）を取得する。
 * viewBox を優先し、存在しない場合は width / height 数値属性へフォールバックする。
 */
export function parseSvgDimensions(svg: string): SvgDimensions | null {
  if (!svg) return null;
  const tagMatch = svg.match(/<svg\b[^>]*>/i);
  if (!tagMatch) return null;

  const openTag = tagMatch[0];
  const viewBoxRaw = extractSvgTagAttribute(openTag, 'viewBox');
  if (viewBoxRaw) {
    const parts = viewBoxRaw.split(/[\s,]+/).filter(Boolean).map(Number);
    if (
      parts.length === 4 &&
      parts.every((n) => Number.isFinite(n)) &&
      parts[2] > 0 &&
      parts[3] > 0
    ) {
      return { width: parts[2], height: parts[3] };
    }
  }

  const width = parsePositivePx(extractSvgTagAttribute(openTag, 'width'));
  const height = parsePositivePx(extractSvgTagAttribute(openTag, 'height'));
  if (width !== null && height !== null) {
    return { width, height };
  }

  return null;
}

/**
 * SVG 文字列を Canvas ラスタライズ向けに自己完結した固定サイズ SVG へ正規化する
 */
export function prepareStandaloneSvg(svg: string): {
  svg: string;
  width: number;
  height: number;
} {
  const dims = parseSvgDimensions(svg);
  if (!dims) {
    throw new Error('SVG の寸法（viewBox または width / height）を取得できませんでした。');
  }

  const tagMatch = svg.match(/<svg\b[^>]*>/i);
  if (!tagMatch || tagMatch.index === undefined) {
    throw new Error('有効な <svg> 要素が見つかりませんでした。');
  }

  const originalTag = tagMatch[0];
  let attrs = originalTag.slice(4, -1); // '<svg' と末尾 '>' を除去

  // xmlns が未指定なら SVG 名前空間を補完
  if (!/\bxmlns\s*=/i.test(attrs)) {
    attrs += ' xmlns="http://www.w3.org/2000/svg"';
  }

  // width / height 属性を数値に固定して Canvas 読み込み時のサイズ解釈ブレを防止
  if (/\bwidth\s*=/i.test(attrs)) {
    attrs = attrs.replace(/\bwidth\s*=\s*(?:"[^"]*"|'[^']*')/i, `width="${dims.width}"`);
  } else {
    attrs += ` width="${dims.width}"`;
  }

  if (/\bheight\s*=/i.test(attrs)) {
    attrs = attrs.replace(/\bheight\s*=\s*(?:"[^"]*"|'[^']*')/i, `height="${dims.height}"`);
  } else {
    attrs += ` height="${dims.height}"`;
  }

  // style 属性からレスポンシブ縮小指示（max-width: 100%, height: auto）のみを除去し font-family 等を維持
  attrs = attrs.replace(
    /\bstyle\s*=\s*("([^"]*)"|'([^']*)')/i,
    (_full, _quoted, dbl, sgl) => {
      const styleBody = String(dbl ?? sgl ?? '');
      const filteredDeclarations = styleBody
        .split(';')
        .map((decl) => decl.trim())
        .filter((decl) => {
          if (!decl) return false;
          const lower = decl.toLowerCase().replace(/\s+/g, '');
          return lower !== 'max-width:100%' && lower !== 'height:auto';
        });
      if (filteredDeclarations.length === 0) {
        return '';
      }
      return `style="${filteredDeclarations.join('; ')};"`;
    }
  );

  const normalizedTag = `<svg${attrs.replace(/\s{2,}/g, ' ').trimEnd()}>`;
  const normalizedSvg =
    svg.slice(0, tagMatch.index) +
    normalizedTag +
    svg.slice(tagMatch.index + originalTag.length);

  return {
    svg: normalizedSvg,
    width: dims.width,
    height: dims.height
  };
}
