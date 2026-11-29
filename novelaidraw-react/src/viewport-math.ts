export interface ViewportTransform {
  scale: number;
  x: number;
  y: number;
}

export interface FitTransformOptions {
  /** ビューポート内側の余白（px, 既定: 24） */
  padding?: number;
  /** 最小倍率（既定: 0.2） */
  minScale?: number;
  /** 最大倍率（既定: 4） */
  maxScale?: number;
  /** フィット時の上限倍率（既定: 1 = 小さい図を勝手に拡大しない） */
  maxFitScale?: number;
}

/**
 * 拡大率を指定の最小・最大範囲内へ丸め込む
 */
export function clampScale(
  scale: number,
  minScale: number,
  maxScale: number
): number {
  const safeMin = Math.min(minScale, maxScale);
  const safeMax = Math.max(minScale, maxScale);
  if (!Number.isFinite(scale)) return safeMin;
  return Math.min(safeMax, Math.max(safeMin, scale));
}

/**
 * 指定したビューポート内座標 (anchorX, anchorY) のコンテンツ位置を保ったまま拡大縮小する
 */
export function zoomAroundPoint(
  current: ViewportTransform,
  nextScale: number,
  anchorX: number,
  anchorY: number,
  minScale: number,
  maxScale: number
): ViewportTransform {
  const clamped = clampScale(nextScale, minScale, maxScale);
  const currentScale = current.scale > 0 ? current.scale : 1;
  const worldX = (anchorX - current.x) / currentScale;
  const worldY = (anchorY - current.y) / currentScale;

  return {
    scale: clamped,
    x: anchorX - worldX * clamped,
    y: anchorY - worldY * clamped
  };
}

/**
 * コンテンツ全体がビューポート内に収まり、中央に配置される変換座標を算出する
 */
export function computeFitTransform(
  viewportWidth: number,
  viewportHeight: number,
  contentWidth: number,
  contentHeight: number,
  options?: FitTransformOptions
): ViewportTransform {
  const padding = options?.padding ?? 24;
  const minScale = options?.minScale ?? 0.2;
  const maxScale = options?.maxScale ?? 4;
  const maxFitScale = options?.maxFitScale ?? 1;

  if (
    viewportWidth <= 0 ||
    viewportHeight <= 0 ||
    contentWidth <= 0 ||
    contentHeight <= 0
  ) {
    return { scale: clampScale(1, minScale, maxScale), x: 0, y: 0 };
  }

  const availW = Math.max(1, viewportWidth - padding * 2);
  const availH = Math.max(1, viewportHeight - padding * 2);
  const rawScale = Math.min(availW / contentWidth, availH / contentHeight, maxFitScale);
  const scale = clampScale(rawScale, minScale, maxScale);

  return computeCenterAtScale(
    viewportWidth,
    viewportHeight,
    contentWidth,
    contentHeight,
    scale
  );
}

/**
 * 指定倍率でコンテンツをビューポート中央に配置する変換座標を算出する
 */
export function computeCenterAtScale(
  viewportWidth: number,
  viewportHeight: number,
  contentWidth: number,
  contentHeight: number,
  scale: number
): ViewportTransform {
  return {
    scale,
    x: (viewportWidth - contentWidth * scale) / 2,
    y: (viewportHeight - contentHeight * scale) / 2
  };
}
