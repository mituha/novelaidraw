import type {
  DiagramDirection,
  GraphIR,
  Point2D,
  PositionedGraph,
  PositionedNote,
  PositionedRadar,
  PositionedRadarAxis,
  PositionedRadarSeries
} from '../types';
import { THEME_PALETTES } from '../renderer/themes';
import { hasRubyOrBouten, splitDisplayLines, stripNovelSyntax } from '../utils/novel-text';

function estimateTextWidth(text: string, fontSize: number): number {
  const plain = stripNovelSyntax(text);
  let width = 0;
  for (const ch of plain) {
    width += ch.charCodeAt(0) > 0x7f ? fontSize * 0.98 : fontSize * 0.6;
  }
  return width;
}

function formatAxisValue(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Number(value.toFixed(2)));
}

/**
 * レーダーチャート (radar) のレイアウトを計算し、見切れのない PositionedGraph を返す
 */
export function layoutRadarDiagram(
  ir: GraphIR,
  direction: DiagramDirection,
  padding: number
): PositionedGraph {
  const theme = ir.metadata.theme ?? 'dark';
  const palette = THEME_PALETTES[theme] ?? THEME_PALETTES.dark;
  const radarIr = ir.radar;

  if (!radarIr || radarIr.series.length === 0) {
    return {
      kind: 'radar',
      title: ir.metadata.title,
      theme,
      direction,
      width: 320,
      height: 220,
      offsetY: 0,
      groups: [],
      nodes: [],
      unionNodes: [],
      edges: [],
      rooms: [],
      windows: [],
      doors: [],
      items: [],
      notes: []
    };
  }

  // 初期範囲では先頭 1 系列を描画対象とする
  const primary = radarIr.series[0];
  const axesIr = primary.axes;
  const n = axesIr.length;

  const rawTitle = ir.metadata.title;
  const seriesName = primary.name;
  const effectiveTitle = rawTitle ?? seriesName;
  const subtitle = rawTitle && seriesName ? seriesName : undefined;
  const titleOffset = effectiveTitle ? (hasRubyOrBouten(effectiveTitle) ? 46 : 38) : 0;
  const subtitleHeight = subtitle ? (hasRubyOrBouten(subtitle) ? 28 : 22) : 0;

  // スケール範囲の決定（Q1 案A: max 省略時はデータ最大値をそのまま使用）
  const values = axesIr.map((a) => a.value);
  const dataMin = Math.min(...values);
  const dataMax = Math.max(...values);
  const min = radarIr.min ?? (dataMin >= 0 ? 0 : dataMin);
  let max = radarIr.max ?? (dataMax > min ? dataMax : min + 1);
  if (max <= min) {
    max = min + 1;
  }
  const ticks = Math.max(2, Math.min(10, radarIr.ticks || 5));

  const radius = 128;
  const labelGap = 18;
  const labelFontSize = 14;
  const iconWidth = 18;

  // 原点 (0, 0) 基準で仮座標とバウンディングボックスを算出
  let minX = -radius;
  let maxX = radius;
  let minY = -radius;
  let maxY = radius;

  const rawAxes = axesIr.map((axis, i) => {
    const angleRad = -Math.PI / 2 + (2 * Math.PI * i) / n;
    const cos = Math.cos(angleRad);
    const sin = Math.sin(angleRad);
    const outerX = radius * cos;
    const outerY = radius * sin;

    const textAnchor: 'start' | 'middle' | 'end' =
      Math.abs(cos) < 0.2 ? 'middle' : cos > 0 ? 'start' : 'end';

    // 上下頂点ではルビの高さを考慮して少し余白を広げる
    const hasRuby = hasRubyOrBouten(axis.label);
    const extraY = sin < -0.5 ? (hasRuby ? 14 : 8) : sin > 0.5 ? 10 : 0;
    const labelX = (radius + labelGap) * cos;
    const labelY = (radius + labelGap + extraY) * sin + (Math.abs(sin) < 0.35 ? 4 : 0);

    const valueText = formatAxisValue(axis.value);
    const totalW =
      estimateTextWidth(`${axis.label} ${valueText}`, labelFontSize) +
      (axis.icon ? iconWidth : 0) +
      8;
    const topH = hasRuby ? 22 : 14;
    const botH = 8;

    const leftX =
      textAnchor === 'middle'
        ? labelX - totalW / 2
        : textAnchor === 'start'
          ? labelX
          : labelX - totalW;
    const rightX = leftX + totalW;

    minX = Math.min(minX, leftX);
    maxX = Math.max(maxX, rightX);
    minY = Math.min(minY, labelY - topH);
    maxY = Math.max(maxY, labelY + botH);

    return {
      axis,
      angleRad,
      outerX,
      outerY,
      labelX,
      labelY,
      textAnchor,
      valueText
    };
  });

  // タイトル・サブタイトルの横幅も考慮
  const titleEstW = effectiveTitle ? estimateTextWidth(effectiveTitle, 18) + padding * 2 : 0;
  const subEstW = subtitle ? estimateTextWidth(subtitle, 13) + padding * 2 : 0;

  const contentW = maxX - minX;
  const contentH = maxY - minY;
  const minCanvasW = Math.max(contentW + padding * 2, titleEstW, subEstW, 320);
  const extraShiftX = (minCanvasW - (contentW + padding * 2)) / 2;

  const cx = padding + extraShiftX - minX;
  const cy = padding + subtitleHeight - minY;

  // 同心多角形グリッド（内側から外側）
  const gridPolygons: Point2D[][] = [];
  for (let t = 1; t <= ticks; t++) {
    const r = (radius * t) / ticks;
    const poly: Point2D[] = [];
    for (let i = 0; i < n; i++) {
      const a = rawAxes[i].angleRad;
      poly.push({
        x: cx + r * Math.cos(a),
        y: cy + r * Math.sin(a)
      });
    }
    gridPolygons.push(poly);
  }

  const positionedAxes: PositionedRadarAxis[] = rawAxes.map((ra) => ({
    axis: ra.axis,
    angleRad: ra.angleRad,
    outerX: cx + ra.outerX,
    outerY: cy + ra.outerY,
    labelX: cx + ra.labelX,
    labelY: cy + ra.labelY,
    textAnchor: ra.textAnchor,
    valueText: ra.valueText
  }));

  // 系列ポリゴン（初期範囲では先頭 1 系列）
  const seriesColor = primary.color || palette.radarDefaultColor;
  const seriesPoints: Point2D[] = axesIr.map((axis, i) => {
    const rawRatio = (axis.value - min) / (max - min);
    const ratio = Math.max(0, Math.min(1, rawRatio));
    const r = radius * ratio;
    const a = rawAxes[i].angleRad;
    return {
      x: cx + r * Math.cos(a),
      y: cy + r * Math.sin(a)
    };
  });

  const positionedSeries: PositionedRadarSeries[] = [
    {
      series: primary,
      color: seriesColor,
      points: seriesPoints
    }
  ];

  // 吹き出し note は下部に配置
  const positionedNotes: PositionedNote[] = [];
  let notesExtraH = 0;
  if (ir.notes.length > 0) {
    let noteY = padding + subtitleHeight + contentH + 14;
    for (const note of ir.notes) {
      const lines = splitDisplayLines(note.text);
      const maxLineW = Math.max(
        100,
        ...lines.map((l) => estimateTextWidth(l, 12))
      );
      const noteW = Math.min(minCanvasW - padding * 2, maxLineW + 24);
      const noteH = lines.length * 18 + 16;
      positionedNotes.push({
        id: note.id,
        note,
        x: (minCanvasW - noteW) / 2,
        y: noteY,
        width: noteW,
        height: noteH
      });
      noteY += noteH + 10;
    }
    notesExtraH = noteY - (padding + subtitleHeight + contentH);
  }

  const width = Math.ceil(minCanvasW);
  const height = Math.ceil(titleOffset + padding + subtitleHeight + contentH + padding + notesExtraH);

  const positionedRadar: PositionedRadar = {
    cx,
    cy,
    radius,
    min,
    max,
    ticks,
    gridPolygons,
    axes: positionedAxes,
    series: positionedSeries,
    subtitle
  };

  return {
    kind: 'radar',
    title: effectiveTitle,
    theme,
    direction,
    width,
    height,
    offsetY: titleOffset,
    groups: [],
    nodes: [],
    unionNodes: [],
    edges: [],
    rooms: [],
    windows: [],
    doors: [],
    items: [],
    notes: positionedNotes,
    radar: positionedRadar
  };
}
