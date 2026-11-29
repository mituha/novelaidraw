import { describe, expect, it } from 'vitest';
import { parseSvgDimensions, prepareStandaloneSvg } from '../svg-utils';
import {
  clampScale,
  computeCenterAtScale,
  computeFitTransform,
  zoomAroundPoint
} from '../viewport-math';

describe('svg-utils', () => {
  it('viewBox 属性を優先して SVG 寸法を取得する', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840.5 520" width="100%" height="auto"></svg>';
    expect(parseSvgDimensions(svg)).toEqual({ width: 840.5, height: 520 });
  });

  it('カンマ区切り viewBox や width/height フォールバックからも寸法を取得できる', () => {
    const commaSvg = '<svg viewBox="0,0,640,480"></svg>';
    expect(parseSvgDimensions(commaSvg)).toEqual({ width: 640, height: 480 });

    const attrOnlySvg = '<svg width="320px" height="240"></svg>';
    expect(parseSvgDimensions(attrOnlySvg)).toEqual({ width: 320, height: 240 });

    expect(parseSvgDimensions('<svg width="100%" height="auto"></svg>')).toBeNull();
    expect(parseSvgDimensions('not an svg')).toBeNull();
  });

  it('prepareStandaloneSvg で xmlns 補完・固定寸法・レスポンシブ style 除去を行う', () => {
    const rawSvg = `<svg viewBox="0 0 600 400" width="100%" style="max-width: 100%; height: auto; font-family: 'Noto Sans JP', sans-serif;"><rect width="600" height="400" /></svg>`;
    const result = prepareStandaloneSvg(rawSvg);

    expect(result.width).toBe(600);
    expect(result.height).toBe(400);
    expect(result.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(result.svg).toContain('width="600"');
    expect(result.svg).toContain('height="400"');
    expect(result.svg).not.toContain('max-width');
    expect(result.svg).not.toContain('height: auto');
    expect(result.svg).toContain("font-family: 'Noto Sans JP', sans-serif");
  });
});

describe('viewport-math', () => {
  it('clampScale が最小・最大倍率内に収める', () => {
    expect(clampScale(0.05, 0.2, 4)).toBe(0.2);
    expect(clampScale(10, 0.2, 4)).toBe(4);
    expect(clampScale(1.5, 0.2, 4)).toBe(1.5);
    expect(clampScale(Number.NaN, 0.2, 4)).toBe(0.2);
  });

  it('zoomAroundPoint でアンカー座標のワールド位置が不変に保たれる', () => {
    const current = { scale: 1, x: 50, y: 30 };
    const anchorX = 250;
    const anchorY = 180;
    const worldXBefore = (anchorX - current.x) / current.scale;
    const worldYBefore = (anchorY - current.y) / current.scale;

    const next = zoomAroundPoint(current, 2.5, anchorX, anchorY, 0.2, 4);
    const worldXAfter = (anchorX - next.x) / next.scale;
    const worldYAfter = (anchorY - next.y) / next.scale;

    expect(next.scale).toBe(2.5);
    expect(worldXAfter).toBeCloseTo(worldXBefore, 6);
    expect(worldYAfter).toBeCloseTo(worldYBefore, 6);
  });

  it('computeFitTransform が大きい図は縮小フィット、小さい図は 100% 中央配置にする', () => {
    // ビューポート 800x600（余白24 -> 有効 752x552）に対して大きい図 1504x800
    const largeFit = computeFitTransform(800, 600, 1504, 800, {
      padding: 24,
      minScale: 0.2,
      maxScale: 4,
      maxFitScale: 1
    });
    expect(largeFit.scale).toBeCloseTo(0.5, 5);
    expect(largeFit.x).toBeCloseTo((800 - 1504 * 0.5) / 2, 5);
    expect(largeFit.y).toBeCloseTo((600 - 800 * 0.5) / 2, 5);

    // ビューポートより小さい図 400x300 は maxFitScale=1 で拡大されない
    const smallFit = computeFitTransform(800, 600, 400, 300);
    expect(smallFit.scale).toBe(1);
    expect(smallFit.x).toBe(200);
    expect(smallFit.y).toBe(150);
  });

  it('computeCenterAtScale が指定倍率で中央配置を算出する', () => {
    expect(computeCenterAtScale(1000, 600, 500, 400, 1)).toEqual({
      scale: 1,
      x: 250,
      y: 100
    });
  });
});
