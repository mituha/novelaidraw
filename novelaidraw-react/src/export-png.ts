import { isErrorSvg } from 'novelaidraw';
import { prepareStandaloneSvg } from './svg-utils';

export interface PngExportOptions {
  /** 出力解像度倍率（既定: 2 = 高精細 PNG） */
  scale?: number;
  /** 背景塗りつぶし色（省略時は透過背景のまま SVG 内の角丸背景を描画） */
  backgroundColor?: string;
  /** Canvas 最大辺長の上限ガード（既定: 8192px。巨大図での空画像化を防止） */
  maxDimension?: number;
}

/**
 * オブジェクト URL の SVG を HTMLImageElement へ非同期読み込みする
 */
function loadSvgImage(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('SVG 画像の読み込みに失敗しました。'));
    img.src = objectUrl;
  });
}

/**
 * SVG 文字列をブラウザ標準 Canvas API 経由で高解像度 PNG Blob へ変換する
 */
export async function svgToPngBlob(
  svg: string,
  options?: PngExportOptions
): Promise<Blob> {
  if (!svg || !svg.trim()) {
    throw new Error('出力対象の SVG が空です。');
  }
  if (isErrorSvg(svg)) {
    throw new Error('文法エラー表示中の SVG は PNG として出力できません。');
  }
  if (
    typeof document === 'undefined' ||
    typeof Image === 'undefined' ||
    typeof URL === 'undefined'
  ) {
    throw new Error('PNG 出力はブラウザ環境でのみ利用できます。');
  }

  const requestedScale = options?.scale ?? 2;
  if (!Number.isFinite(requestedScale) || requestedScale <= 0) {
    throw new Error('scale は 0 より大きい有限数で指定してください。');
  }

  const maxDimension = options?.maxDimension ?? 8192;
  if (!Number.isFinite(maxDimension) || maxDimension < 1) {
    throw new Error('maxDimension は 1 以上の数値で指定してください。');
  }

  const { svg: standaloneSvg, width, height } = prepareStandaloneSvg(svg);
  const maxSide = Math.max(width, height);
  const effectiveScale =
    maxSide * requestedScale > maxDimension
      ? maxDimension / maxSide
      : requestedScale;

  const pixelWidth = Math.max(1, Math.round(width * effectiveScale));
  const pixelHeight = Math.max(1, Math.round(height * effectiveScale));

  const svgBlob = new Blob([standaloneSvg], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(svgBlob);

  try {
    const img = await loadSvgImage(objectUrl);

    const canvas = document.createElement('canvas');
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D コンテキストを取得できませんでした。');
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (options?.backgroundColor) {
      ctx.fillStyle = options.backgroundColor;
      ctx.fillRect(0, 0, pixelWidth, pixelHeight);
    }

    ctx.drawImage(img, 0, 0, pixelWidth, pixelHeight);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error('PNG バイナリの生成に失敗しました。'));
        }
      }, 'image/png');
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * SVG 文字列を高解像度 PNG の Data URL (`data:image/png;base64,...`) へ変換する
 */
export async function svgToPngDataUrl(
  svg: string,
  options?: PngExportOptions
): Promise<string> {
  const blob = await svgToPngBlob(svg, options);
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('PNG Data URL の変換に失敗しました。'));
      }
    };
    reader.onerror = () => reject(new Error('PNG Data URL の読み込みに失敗しました。'));
    reader.readAsDataURL(blob);
  });
}

/**
 * SVG 文字列を PNG 画像に変換してブラウザからダウンロード保存する
 */
export async function downloadPng(
  svg: string,
  filename = 'novelaidraw.png',
  options?: PngExportOptions
): Promise<void> {
  const blob = await svgToPngBlob(svg, options);
  const safeFilename = /\.png$/i.test(filename) ? filename : `${filename}.png`;
  const url = URL.createObjectURL(blob);

  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = safeFilename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    // ブラウザ側のダウンロード開始処理を待ってからオブジェクトURLを解放する
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
  }
}

/**
 * SVG 文字列を高解像度 PNG 画像に変換し、クリップボードへ書き込む
 */
export async function copyPngToClipboard(
  svg: string,
  options?: PngExportOptions
): Promise<void> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.clipboard?.write ||
    typeof ClipboardItem === 'undefined'
  ) {
    throw new Error('このブラウザ環境は PNG 画像のクリップボードコピーに対応していません。');
  }

  const blob = await svgToPngBlob(svg, options);
  await navigator.clipboard.write([
    new ClipboardItem({ 'image/png': blob })
  ]);
}
