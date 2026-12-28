import type { ELK } from 'elkjs/lib/elk-api';
import { comparePlotTimes, getNumericInterval } from '../parser/plot-time';
import type {
  DiagramDirection,
  GraphIR,
  MergedPlotEvent,
  PlotEntityIR,
  PlotGroupBy,
  PlotOrderMode,
  PlotTimeRange,
  PlotViewMode,
  PositionedGraph,
  PositionedPlot,
  PositionedPlotConnector,
  PositionedPlotEventCard,
  PositionedPlotLane,
  PositionedPlotSceneBand,
  PositionedPlotSlot,
  RelationLayoutMode
} from '../types';
import { hasRubyOrBouten } from '../utils/novel-text';
import { layoutPlotSceneView } from './plot-scene-layout';
import { estimateTextWidth, measureTextBlock, wrapTextToWidth } from './text-measure';

interface TimeSlotSpec {
  id: string;
  label: string;
  range?: PlotTimeRange;
  orderIndex: number;
}

interface LaneSpec {
  id: string;
  kind: 'who' | 'flag' | 'thread' | 'where';
  label: string;
  color?: string;
}

interface CardDraft {
  event: MergedPlotEvent;
  laneId: string;
  startSlotIdx: number;
  endSlotIdx: number;
  title: string;
  extraLines: string[];
  timeLabel?: string;
  whereLabels: string[];
  eventKey?: string;
  threadLabels: string[];
  flagLabels: string[];
  accentColor?: string;
  cardWidth: number;
  cardHeight: number;
}

const DEFAULT_THREAD_COLORS = ['#a855f7', '#06b6d4', '#f59e0b', '#ec4899', '#10b981'];
const DEFAULT_LANE_COLORS = ['#38bdf8', '#22c55e', '#f97316', '#e879f9', '#facc15', '#fb7185'];

/**
 * 2つの時間指定が同じスロットへまとまるべきかを判定するキー
 */
function slotKeyOf(range?: PlotTimeRange): string {
  if (!range) return '__unspecified__';
  const interval = getNumericInterval(range);
  if (interval) {
    return `${interval.calendar}:${interval.start}:${interval.end}`;
  }
  return `custom:${range.displayLabel}`;
}

/**
 * 1枚のイベントカードの必要幅・高さをテキスト計測ベースで算出する
 */
function measureEventCard(
  title: string,
  extraLines: string[],
  timeLabel: string | undefined,
  whereLabels: string[],
  eventKey: string | undefined,
  threadLabels: string[],
  flagLabels: string[],
  hasConflict: boolean
): { width: number; height: number } {
  const titleBlock = measureTextBlock(title, 13);
  let contentW = Math.max(132, Math.min(260, titleBlock.width + 24));
  let contentH = 14 + titleBlock.height;

  for (const extra of extraLines) {
    const eb = measureTextBlock(extra, 11);
    contentW = Math.max(contentW, Math.min(260, eb.width + 24));
    contentH += eb.height + 3;
  }

  if (timeLabel) {
    const tw = estimateTextWidth(timeLabel, 10.5) + 24;
    contentW = Math.max(contentW, Math.min(260, tw));
    contentH += 16;
  }

  // 下段のメタチップ（@場所 / #イベント / ⚑フラグ / thread / ⚠）の行数見積もり
  const chipWidths: number[] = [];
  for (const w of whereLabels) chipWidths.push(estimateTextWidth(`@${w}`, 10) + 14);
  if (eventKey) chipWidths.push(estimateTextWidth(`#${eventKey}`, 10) + 14);
  for (const f of flagLabels) chipWidths.push(estimateTextWidth(`⚑${f}`, 10) + 14);
  for (const t of threadLabels) chipWidths.push(estimateTextWidth(t, 10) + 14);
  if (hasConflict) chipWidths.push(estimateTextWidth('⚠矛盾', 10) + 14);

  if (chipWidths.length > 0) {
    const maxChipRowW = Math.max(contentW - 16, 140);
    let rowW = 0;
    let rows = 1;
    for (const cw of chipWidths) {
      if (rowW > 0 && rowW + 4 + cw > maxChipRowW) {
        rows++;
        rowW = cw;
      } else {
        rowW = rowW === 0 ? cw : rowW + 4 + cw;
      }
      contentW = Math.max(contentW, Math.min(270, cw + 24));
    }
    contentH += rows * 20 + 4;
  }

  return {
    width: Math.ceil(contentW),
    height: Math.ceil(contentH + 8)
  };
}

/**
 * プロット図（plot）のスイムレーン（横軸・縦軸両対応）レイアウトを計算する
 */
export async function layoutPlotDiagram(
  ir: GraphIR,
  direction: DiagramDirection = 'RIGHT',
  padding = 24,
  options?: {
    view?: PlotViewMode;
    groupBy?: PlotGroupBy;
    order?: PlotOrderMode;
    layout?: RelationLayoutMode;
    elkInstance?: ELK;
  }
): Promise<PositionedGraph> {
  const plot = ir.plot;
  const theme = ir.metadata.theme ?? 'dark';
  const title = ir.metadata.title;
  const view: PlotViewMode = options?.view ?? ir.metadata.view ?? 'swimlane';
  const groupBy: PlotGroupBy = options?.groupBy ?? ir.metadata.groupBy ?? 'who';
  const order: PlotOrderMode = options?.order ?? ir.metadata.order ?? 'time';
  const layoutMode: RelationLayoutMode = options?.layout ?? ir.metadata.layout ?? 'layered';
  const orientation: 'horizontal' | 'vertical' =
    direction === 'DOWN' || direction === 'UP' ? 'vertical' : 'horizontal';

  const titleHeight = title ? (hasRubyOrBouten(title) ? 36 : 28) : 0;

  const hasExplicitScenes = view === 'scene' && Boolean(plot && plot.scenes.some((s) => !s.isAuto));

  if (!plot || (plot.mergedEvents.length === 0 && !hasExplicitScenes)) {
    const emptyW = 520;
    const emptyH = 180 + titleHeight;
    return {
      kind: 'plot',
      title,
      theme,
      direction,
      width: emptyW,
      height: emptyH,
      offsetY: titleHeight,
      groups: [],
      nodes: [],
      unionNodes: [],
      edges: [],
      rooms: [],
      windows: [],
      doors: [],
      items: [],
      notes: [],
      plot: {
        view,
        groupBy,
        order,
        orientation,
        headerRect: { x: padding, y: padding, width: emptyW - padding * 2, height: 36 },
        slots: [],
        lanes: [],
        sceneBands: [],
        cards: [],
        connectors: [],
        warnings: plot?.warnings ?? []
      }
    };
  }

  // シーン図（view: 'scene'）は依存関係ベース専用レイアウトへ委譲
  if (view === 'scene') {
    return await layoutPlotSceneView(ir, {
      theme,
      direction,
      groupBy,
      order,
      layoutMode,
      orientation,
      padding,
      title,
      titleHeight,
      elkInstance: options?.elkInstance
    });
  }

  const entityMap = new Map<string, PlotEntityIR>();
  for (const e of plot.entities) {
    entityMap.set(e.id, e);
  }

  // スレッド色の自動割り当て
  const threadColorMap = new Map<string, string>();
  let threadColorIdx = 0;
  for (const e of plot.entities) {
    if (e.kind === 'thread') {
      threadColorMap.set(e.id, e.color ?? DEFAULT_THREAD_COLORS[threadColorIdx++ % DEFAULT_THREAD_COLORS.length]);
    }
  }

  // 1. イベントを並び替え
  const sortedEvents = [...plot.mergedEvents].sort((a, b) => {
    if (order === 'appearance') {
      return a.orderIndex - b.orderIndex;
    }
    return comparePlotTimes(a.when, b.when, a.orderIndex, b.orderIndex);
  });

  // 2. 時間スロット一覧を構築
  const slotMap = new Map<string, TimeSlotSpec>();
  const slotsSpec: TimeSlotSpec[] = [];

  for (const ev of sortedEvents) {
    const key = slotKeyOf(ev.when);
    if (!slotMap.has(key)) {
      const spec: TimeSlotSpec = {
        id: key,
        label: ev.when ? ev.when.displayLabel : '（時間未指定）',
        range: ev.when,
        orderIndex: ev.orderIndex
      };
      slotMap.set(key, spec);
      slotsSpec.push(spec);
    }
  }

  if (order === 'time') {
    slotsSpec.sort((a, b) => comparePlotTimes(a.range, b.range, a.orderIndex, b.orderIndex));
  }
  if (direction === 'LEFT' || direction === 'UP') {
    slotsSpec.reverse();
  }

  const slotIndexByKey = new Map<string, number>();
  slotsSpec.forEach((s, idx) => slotIndexByKey.set(s.id, idx));

  // 3. レーン一覧を構築（who 既定時は who + 追跡対象 flag を並べる）
  const lanesSpec: LaneSpec[] = [];
  const laneIdSet = new Set<string>();
  let laneColorIdx = 0;

  const ensureLane = (id: string, kind: LaneSpec['kind'], fallbackLabel?: string) => {
    if (laneIdSet.has(id)) return;
    laneIdSet.add(id);
    const entity = entityMap.get(id);
    const label = entity?.name ?? fallbackLabel ?? id;
    const color =
      entity?.color ??
      (kind === 'thread'
        ? threadColorMap.get(id)
        : DEFAULT_LANE_COLORS[laneColorIdx++ % DEFAULT_LANE_COLORS.length]);
    lanesSpec.push({ id, kind, label, color });
  };

  if (groupBy === 'who') {
    // 登場する人物（who）
    for (const ev of sortedEvents) {
      for (const whoId of ev.who) ensureLane(whoId, 'who');
    }
    // 追跡対象のフラグ（flag）も who と並ぶレーンとして追加
    for (const ev of sortedEvents) {
      for (const flagId of ev.flags) ensureLane(flagId, 'flag');
    }
  } else if (groupBy === 'where') {
    for (const ev of sortedEvents) {
      for (const whereId of ev.where) ensureLane(whereId, 'where');
    }
  } else if (groupBy === 'thread') {
    for (const ev of sortedEvents) {
      for (const threadId of ev.threads) ensureLane(threadId, 'thread');
    }
  } else if (groupBy === 'flag') {
    for (const ev of sortedEvents) {
      for (const flagId of ev.flags) ensureLane(flagId, 'flag');
    }
  }

  const getEventLaneIds = (ev: MergedPlotEvent): string[] => {
    if (groupBy === 'who') {
      const ids = [...ev.who, ...ev.flags];
      return ids.length > 0 ? ids : ['__other__'];
    }
    if (groupBy === 'where') return ev.where.length > 0 ? ev.where : ['__other__'];
    if (groupBy === 'thread') return ev.threads.length > 0 ? ev.threads : ['__other__'];
    return ev.flags.length > 0 ? ev.flags : ['__other__'];
  };

  for (const ev of sortedEvents) {
    if (getEventLaneIds(ev).includes('__other__')) {
      ensureLane('__other__', groupBy === 'where' ? 'where' : 'who', '（その他）');
    }
  }

  const laneIndexById = new Map<string, number>();
  lanesSpec.forEach((l, idx) => laneIndexById.set(l.id, idx));

  // 4. 各イベントから配置カードドラフトを生成
  const drafts: CardDraft[] = [];
  for (const ev of sortedEvents) {
    const baseSlotIdx = slotIndexByKey.get(slotKeyOf(ev.when)) ?? 0;
    let startSlotIdx = baseSlotIdx;
    let endSlotIdx = baseSlotIdx;

    // 期間イベント（例: Day1 21:00-23:00, 2027/12）が複数スロットに跨る場合はスパンを広げる
    const evInterval = getNumericInterval(ev.when);
    if (evInterval && evInterval.end > evInterval.start) {
      const covered: number[] = [];
      slotsSpec.forEach((s, idx) => {
        const si = getNumericInterval(s.range);
        if (si && si.calendar === evInterval.calendar && si.start >= evInterval.start && si.end <= evInterval.end) {
          covered.push(idx);
        }
      });
      if (covered.length > 1) {
        startSlotIdx = Math.min(...covered);
        endSlotIdx = Math.max(...covered);
      }
    }

    const rawTitleText =
      ev.whats.length > 0
        ? ev.whats.join('\n')
        : ev.eventKey
          ? `#${ev.eventKey}`
          : '（内容未記入）';
    const titleText = wrapTextToWidth(rawTitleText, 13, 236);
    const extraLines: string[] = [];
    if (ev.whys.length > 0) {
      extraLines.push(wrapTextToWidth(`理由: ${ev.whys.join(' / ')}`, 11, 236));
    }
    if (ev.hows.length > 0) {
      extraLines.push(wrapTextToWidth(`手段: ${ev.hows.join(' / ')}`, 11, 236));
    }

    const timeLabel =
      ev.conflictingWhens.length > 0 && ev.when
        ? `${ev.when.displayLabel} / ⚠${ev.conflictingWhens.map((w) => w.displayLabel).join(', ')}`
        : undefined;

    const whereLabels = ev.where.map((id) => entityMap.get(id)?.name ?? id);
    const threadLabels = ev.threads.map((id) => entityMap.get(id)?.name ?? id);
    const flagLabels = ev.flags.map((id) => entityMap.get(id)?.name ?? id);
    const threadAccent = ev.threads.length > 0 ? threadColorMap.get(ev.threads[0]) : undefined;

    const targetLaneIds = getEventLaneIds(ev);
    for (const laneId of targetLaneIds) {
      const lane = lanesSpec[laneIndexById.get(laneId) ?? 0];
      const shownFlags = lane?.kind === 'flag' ? [] : flagLabels;
      const shownWheres = groupBy === 'where' ? [] : whereLabels;
      const shownThreads = groupBy === 'thread' ? [] : threadLabels;

      const measured = measureEventCard(
        titleText,
        extraLines,
        timeLabel,
        shownWheres,
        ev.eventKey,
        shownThreads,
        shownFlags,
        ev.hasConflict
      );

      drafts.push({
        event: ev,
        laneId,
        startSlotIdx,
        endSlotIdx,
        title: titleText,
        extraLines,
        timeLabel,
        whereLabels: shownWheres,
        eventKey: ev.eventKey,
        threadLabels: shownThreads,
        flagLabels: shownFlags,
        accentColor: threadAccent ?? lane?.color,
        cardWidth: measured.width,
        cardHeight: measured.height
      });
    }
  }

  // セル（slotIdx, laneIdx）ごとに複数カードが重ならないようグループ化
  const cellDrafts = new Map<string, CardDraft[]>();
  for (const d of drafts) {
    const laneIdx = laneIndexById.get(d.laneId) ?? 0;
    const key = `${d.startSlotIdx}:${laneIdx}`;
    const arr = cellDrafts.get(key) ?? [];
    arr.push(d);
    cellDrafts.set(key, arr);
  }

  const explicitScenes = plot.scenes.filter((s) => !s.isAuto);
  const CELL_PAD_X = 14;
  const CELL_PAD_TOP = explicitScenes.length > 0 ? 26 : 12;
  const CELL_PAD_BOTTOM = 14;
  const STACK_GAP = 10;

  let positionedSlots: PositionedPlotSlot[] = [];
  let positionedLanes: PositionedPlotLane[] = [];
  let cards: PositionedPlotEventCard[] = [];
  let headerRect = { x: padding, y: padding, width: 120, height: 42 };
  let gridTotalW = 0;
  let gridTotalH = 0;

  if (orientation === 'horizontal') {
    // 横軸 = 時間スロット、縦軸 = レーン
    const laneHeaderW = Math.max(
      132,
      Math.min(
        210,
        ...lanesSpec.map((l) => estimateTextWidth(l.kind === 'flag' ? `⚑ ${l.label}` : l.label, 13) + 34)
      )
    );
    const slotHeaderH = 44;

    const colWidths = slotsSpec.map((s) => Math.max(168, estimateTextWidth(s.label, 12) + 28));
    const rowHeights = lanesSpec.map(() => 84);

    for (const [key, list] of cellDrafts.entries()) {
      const [sIdxStr, lIdxStr] = key.split(':');
      const sIdx = Number(sIdxStr);
      const lIdx = Number(lIdxStr);

      let maxW = 0;
      let totalH = CELL_PAD_TOP + CELL_PAD_BOTTOM;
      list.forEach((d, idx) => {
        if (d.startSlotIdx === d.endSlotIdx) {
          maxW = Math.max(maxW, d.cardWidth + CELL_PAD_X * 2);
        }
        totalH += d.cardHeight + (idx > 0 ? STACK_GAP : 0);
      });
      if (maxW > colWidths[sIdx]) colWidths[sIdx] = maxW;
      if (totalH > rowHeights[lIdx]) rowHeights[lIdx] = totalH;
    }

    const colX: number[] = [];
    let cx = padding + laneHeaderW;
    for (const w of colWidths) {
      colX.push(cx);
      cx += w;
    }
    const totalW = cx;

    const rowY: number[] = [];
    let cy = padding + slotHeaderH;
    for (const h of rowHeights) {
      rowY.push(cy);
      cy += h;
    }
    const totalH = cy;

    headerRect = { x: padding, y: padding, width: laneHeaderW, height: slotHeaderH };

    positionedSlots = slotsSpec.map((s, idx) => ({
      id: s.id,
      label: s.label,
      x: colX[idx],
      y: padding,
      width: colWidths[idx],
      height: slotHeaderH
    }));

    positionedLanes = lanesSpec.map((l, idx) => ({
      id: l.id,
      kind: l.kind,
      label: l.label,
      color: l.color,
      x: padding,
      y: rowY[idx],
      width: laneHeaderW,
      height: rowHeights[idx]
    }));

    // カード座標を確定
    for (const [key, list] of cellDrafts.entries()) {
      const [sIdxStr, lIdxStr] = key.split(':');
      const sIdx = Number(sIdxStr);
      const lIdx = Number(lIdxStr);

      const totalStackH =
        list.reduce((sum, d) => sum + d.cardHeight, 0) + Math.max(0, list.length - 1) * STACK_GAP;
      const freeV = rowHeights[lIdx] - CELL_PAD_TOP - CELL_PAD_BOTTOM - totalStackH;
      let curY = rowY[lIdx] + CELL_PAD_TOP + Math.max(0, freeV / 2);

      list.forEach((d, i) => {
        const spanW =
          colX[d.endSlotIdx] + colWidths[d.endSlotIdx] - colX[d.startSlotIdx] - CELL_PAD_X * 2;
        const cardW = d.endSlotIdx > d.startSlotIdx ? Math.max(d.cardWidth, spanW) : Math.min(spanW, Math.max(d.cardWidth, spanW));
        const cardX = colX[sIdx] + CELL_PAD_X + Math.max(0, (spanW - cardW) / 2);

        cards.push({
          id: `${d.event.id}@${d.laneId}#${i}`,
          eventId: d.event.id,
          laneId: d.laneId,
          x: cardX,
          y: curY,
          width: cardW,
          height: d.cardHeight,
          title: d.title,
          extraLines: d.extraLines,
          timeLabel: d.timeLabel,
          whereLabels: d.whereLabels,
          eventKey: d.eventKey,
          threadLabels: d.threadLabels,
          flagLabels: d.flagLabels,
          accentColor: d.accentColor,
          hasConflict: d.event.hasConflict,
          warningMessages: d.event.warningMessages
        });
        curY += d.cardHeight + STACK_GAP;
      });
    }

    gridTotalW = totalW;
    gridTotalH = totalH;
  } else {
    // 縦軸 = 時間スロット（上→下）、横軸 = レーン（左→右）
    const slotHeaderW = Math.max(
      148,
      Math.min(230, ...slotsSpec.map((s) => estimateTextWidth(s.label, 12) + 28))
    );
    const laneHeaderH = 46;

    const colWidths = lanesSpec.map((l) =>
      Math.max(176, estimateTextWidth(l.kind === 'flag' ? `⚑ ${l.label}` : l.label, 13) + 34)
    );
    const rowHeights = slotsSpec.map(() => 84);

    for (const [key, list] of cellDrafts.entries()) {
      const [sIdxStr, lIdxStr] = key.split(':');
      const sIdx = Number(sIdxStr);
      const lIdx = Number(lIdxStr);

      let maxW = 0;
      let totalH = CELL_PAD_TOP + CELL_PAD_BOTTOM;
      list.forEach((d, idx) => {
        maxW = Math.max(maxW, d.cardWidth + CELL_PAD_X * 2);
        totalH += d.cardHeight + (idx > 0 ? STACK_GAP : 0);
      });
      if (maxW > colWidths[lIdx]) colWidths[lIdx] = maxW;
      if (totalH > rowHeights[sIdx]) rowHeights[sIdx] = totalH;
    }

    const colX: number[] = [];
    let cx = padding + slotHeaderW;
    for (const w of colWidths) {
      colX.push(cx);
      cx += w;
    }
    const totalW = cx;

    const rowY: number[] = [];
    let cy = padding + laneHeaderH;
    for (const h of rowHeights) {
      rowY.push(cy);
      cy += h;
    }
    const totalH = cy;

    headerRect = { x: padding, y: padding, width: slotHeaderW, height: laneHeaderH };

    positionedLanes = lanesSpec.map((l, idx) => ({
      id: l.id,
      kind: l.kind,
      label: l.label,
      color: l.color,
      x: colX[idx],
      y: padding,
      width: colWidths[idx],
      height: laneHeaderH
    }));

    positionedSlots = slotsSpec.map((s, idx) => ({
      id: s.id,
      label: s.label,
      x: padding,
      y: rowY[idx],
      width: slotHeaderW,
      height: rowHeights[idx]
    }));

    for (const [key, list] of cellDrafts.entries()) {
      const [sIdxStr, lIdxStr] = key.split(':');
      const sIdx = Number(sIdxStr);
      const lIdx = Number(lIdxStr);

      const cellW = colWidths[lIdx] - CELL_PAD_X * 2;
      const totalStackH =
        list.reduce((sum, d) => sum + d.cardHeight, 0) + Math.max(0, list.length - 1) * STACK_GAP;
      const freeV = rowHeights[sIdx] - CELL_PAD_TOP - CELL_PAD_BOTTOM - totalStackH;
      let curY = rowY[sIdx] + CELL_PAD_TOP + Math.max(0, freeV / 2);

      list.forEach((d, i) => {
        const spanH =
          rowY[d.endSlotIdx] + rowHeights[d.endSlotIdx] - rowY[d.startSlotIdx] - (CELL_PAD_TOP + CELL_PAD_BOTTOM);
        const cardH = d.endSlotIdx > d.startSlotIdx ? Math.max(d.cardHeight, spanH) : d.cardHeight;
        const cardW = Math.max(d.cardWidth, cellW);
        const cardX = colX[lIdx] + CELL_PAD_X + Math.max(0, (cellW - cardW) / 2);

        cards.push({
          id: `${d.event.id}@${d.laneId}#${i}`,
          eventId: d.event.id,
          laneId: d.laneId,
          x: cardX,
          y: curY,
          width: cardW,
          height: cardH,
          title: d.title,
          extraLines: d.extraLines,
          timeLabel: d.timeLabel,
          whereLabels: d.whereLabels,
          eventKey: d.eventKey,
          threadLabels: d.threadLabels,
          flagLabels: d.flagLabels,
          accentColor: d.accentColor,
          hasConflict: d.event.hasConflict,
          warningMessages: d.event.warningMessages
        });
        curY += cardH + STACK_GAP;
      });
    }

    gridTotalW = totalW;
    gridTotalH = totalH;
  }

  // 5. 同一イベントが複数レーンに跨る場合の接続線を生成
  const connectors: PositionedPlotConnector[] = [];
  const cardsByEvent = new Map<string, PositionedPlotEventCard[]>();
  for (const c of cards) {
    const arr = cardsByEvent.get(c.eventId) ?? [];
    arr.push(c);
    cardsByEvent.set(c.eventId, arr);
  }
  for (const [eventId, evCards] of cardsByEvent.entries()) {
    if (evCards.length < 2) continue;
    const ordered = [...evCards].sort((a, b) =>
      orientation === 'horizontal' ? a.y - b.y : a.x - b.x
    );
    for (let i = 0; i < ordered.length - 1; i++) {
      const a = ordered[i];
      const b = ordered[i + 1];
      if (orientation === 'horizontal') {
        const midX = (a.x + a.width / 2 + b.x + b.width / 2) / 2;
        connectors.push({
          eventId,
          x1: midX,
          y1: a.y + a.height,
          x2: midX,
          y2: b.y,
          color: a.accentColor,
          hasConflict: a.hasConflict
        });
      } else {
        const midY = (a.y + a.height / 2 + b.y + b.height / 2) / 2;
        connectors.push({
          eventId,
          x1: a.x + a.width,
          y1: midY,
          x2: b.x,
          y2: midY,
          color: a.accentColor,
          hasConflict: a.hasConflict
        });
      }
    }
  }

  // 6. 明示シーンの背景枠（メンバーカードを包含する破線バンド）を算出
  const sceneBands: PositionedPlotSceneBand[] = [];
  for (const scene of explicitScenes) {
    const memberEventIds = new Set(
      plot.mergedEvents.filter((ev) => ev.sceneIds.includes(scene.id)).map((ev) => ev.id)
    );
    const memberCards = cards.filter((c) => memberEventIds.has(c.eventId));
    if (memberCards.length === 0) continue;

    const minX = Math.min(...memberCards.map((c) => c.x)) - 7;
    const minY = Math.min(...memberCards.map((c) => c.y)) - 20;
    const maxX = Math.max(...memberCards.map((c) => c.x + c.width)) + 7;
    const maxY = Math.max(...memberCards.map((c) => c.y + c.height)) + 7;

    sceneBands.push({
      id: scene.id,
      name: scene.name,
      x: minX,
      y: Math.max(padding + (orientation === 'horizontal' ? headerRect.height : headerRect.height) + 2, minY),
      width: maxX - minX,
      height: Math.max(28, maxY - Math.max(padding + headerRect.height + 2, minY))
    });
  }

  // 7. 矛盾・アリバイ警告フッターボックス
  let warningBox: PositionedPlot['warningBox'];
  let finalBottom = gridTotalH;
  if (plot.warnings.length > 0) {
    const uniqueMsgs = Array.from(new Set(plot.warnings.map((w) => `⚠ ${w.message}`)));
    const boxW = Math.max(gridTotalW - padding, ...uniqueMsgs.map((m) => estimateTextWidth(m, 11.5) + 32));
    const boxH = 18 + uniqueMsgs.length * 19;
    warningBox = {
      x: padding,
      y: gridTotalH + 14,
      width: boxW,
      height: boxH,
      lines: uniqueMsgs
    };
    gridTotalW = Math.max(gridTotalW, padding + boxW);
    finalBottom = warningBox.y + warningBox.height;
  }

  const totalWidth = Math.ceil(gridTotalW + padding);
  const totalHeight = Math.ceil(finalBottom + padding + titleHeight);

  const positionedPlot: PositionedPlot = {
    view,
    groupBy,
    order,
    orientation,
    headerRect,
    slots: positionedSlots,
    lanes: positionedLanes,
    sceneBands,
    cards,
    connectors,
    warnings: plot.warnings,
    warningBox
  };

  return {
    kind: 'plot',
    title,
    theme,
    direction,
    width: totalWidth,
    height: totalHeight,
    offsetY: titleHeight,
    groups: [],
    nodes: [],
    unionNodes: [],
    edges: [],
    rooms: [],
    windows: [],
    doors: [],
    items: [],
    notes: [],
    plot: positionedPlot
  };
}
