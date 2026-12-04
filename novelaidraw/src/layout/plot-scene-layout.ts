import { comparePlotTimes } from '../parser/plot-time';
import type {
  DiagramDirection,
  DiagramTheme,
  GraphIR,
  MergedPlotEvent,
  PlotEntityIR,
  PlotGroupBy,
  PlotOrderMode,
  PlotSceneIR,
  PlotTimeRange,
  PositionedGraph,
  PositionedPlot,
  PositionedPlotSceneGraph,
  PositionedPlotSceneLink,
  PositionedPlotSceneNode,
  PositionedPlotSceneParticipant
} from '../types';
import { stripNovelSyntax } from '../utils/novel-text';
import { estimateTextWidth, measureTextBlock } from './text-measure';

const DEFAULT_PARTICIPANT_COLORS = ['#38bdf8', '#22c55e', '#f97316', '#e879f9', '#facc15', '#fb7185'];
const DEFAULT_THREAD_COLORS = ['#a855f7', '#06b6d4', '#f59e0b', '#ec4899', '#10b981'];

interface SceneDraft {
  scene: PlotSceneIR;
  events: MergedPlotEvent[];
  repTime?: PlotTimeRange;
  minOrderIndex: number;
  timeLabel?: string;
  whereLabels: string[];
  threadLabels: string[];
  participantEntities: Array<{ entityId: string; kind: 'who' | 'flag'; label: string; color: string }>;
  hasConflict: boolean;
  accentColor?: string;
  width: number;
  height: number;
  /** カード内相対座標での参加ピル配置 */
  relParticipants: Array<{
    entityId: string;
    kind: 'who' | 'flag';
    label: string;
    color: string;
    rx: number;
    ry: number;
    width: number;
    height: number;
  }>;
}

/**
 * シーン図（view: 'scene'）の座標レイアウトを計算して PositionedGraph を返す
 */
export function layoutPlotSceneView(
  ir: GraphIR,
  opts: {
    theme: DiagramTheme;
    direction: DiagramDirection;
    groupBy: PlotGroupBy;
    order: PlotOrderMode;
    orientation: 'horizontal' | 'vertical';
    padding: number;
    title?: string;
    titleHeight: number;
  }
): PositionedGraph {
  const plot = ir.plot!;
  const entityMap = new Map<string, PlotEntityIR>(plot.entities.map((e) => [e.id, e]));

  // エンティティごとに安定したカラーを割り当て
  const entityColorMap = new Map<string, string>();
  let pColorIdx = 0;
  let tColorIdx = 0;
  for (const ent of plot.entities) {
    if (ent.color) {
      entityColorMap.set(ent.id, ent.color);
    } else if (ent.kind === 'who' || ent.kind === 'flag') {
      entityColorMap.set(ent.id, DEFAULT_PARTICIPANT_COLORS[pColorIdx++ % DEFAULT_PARTICIPANT_COLORS.length]);
    } else if (ent.kind === 'thread') {
      entityColorMap.set(ent.id, DEFAULT_THREAD_COLORS[tColorIdx++ % DEFAULT_THREAD_COLORS.length]);
    }
  }

  // 1. 各シーン（明示＋自動候補）に属するイベントを収集しドラフトを構築
  const drafts: SceneDraft[] = [];
  for (const scene of plot.scenes) {
    const memberEvents = plot.mergedEvents.filter((ev) => ev.sceneIds.includes(scene.id));
    if (memberEvents.length === 0) continue;

    memberEvents.sort((a, b) =>
      opts.order === 'appearance'
        ? a.orderIndex - b.orderIndex
        : comparePlotTimes(a.when, b.when, a.orderIndex, b.orderIndex)
    );

    const repTime = scene.when ?? memberEvents.find((ev) => ev.when)?.when;
    const minOrderIndex = Math.min(...memberEvents.map((ev) => ev.orderIndex));

    const whereSet = new Set<string>(scene.where);
    const threadSet = new Set<string>(scene.thread);
    const whoSet = new Set<string>(scene.who);
    const flagSet = new Set<string>(scene.flag);

    for (const ev of memberEvents) {
      for (const w of ev.where) whereSet.add(w);
      for (const t of ev.threads) threadSet.add(t);
      for (const p of ev.who) whoSet.add(p);
      for (const f of ev.flags) flagSet.add(f);
    }

    const whereLabels = Array.from(whereSet).map((id) => entityMap.get(id)?.name ?? id);
    const threadLabels = Array.from(threadSet).map((id) => entityMap.get(id)?.name ?? id);

    const participantEntities: SceneDraft['participantEntities'] = [];
    for (const pid of whoSet) {
      const ent = entityMap.get(pid);
      participantEntities.push({
        entityId: pid,
        kind: 'who',
        label: ent?.name ?? pid,
        color: entityColorMap.get(pid) ?? DEFAULT_PARTICIPANT_COLORS[0]
      });
    }
    for (const fid of flagSet) {
      const ent = entityMap.get(fid);
      participantEntities.push({
        entityId: fid,
        kind: 'flag',
        label: ent?.name ?? fid,
        color: entityColorMap.get(fid) ?? '#f59e0b'
      });
    }

    const hasConflict = memberEvents.some((ev) => ev.hasConflict);
    const firstThreadId = Array.from(threadSet)[0];
    const accentColor = firstThreadId ? entityColorMap.get(firstThreadId) : undefined;

    // カード幅・高さを計測
    const headerTitleW = estimateTextWidth(stripNovelSyntax(scene.name), 13.5) + (scene.isAuto ? 86 : 44);
    let cardW = Math.max(210, Math.min(310, headerTitleW + 24));

    // イベント行の必要幅
    for (const ev of memberEvents) {
      const title = ev.whats[0] ?? (ev.eventKey ? `#${ev.eventKey}` : '（イベント）');
      const tb = measureTextBlock(title, 12, 16);
      const extraTagW = (ev.eventKey ? estimateTextWidth(`#${ev.eventKey}`, 9.5) + 18 : 0) + (ev.hasConflict ? 48 : 0);
      cardW = Math.max(cardW, Math.min(320, tb.width + extraTagW + 34));
    }

    // 高さ計算
    let curY = 38; // ヘッダー帯（高さ 34 + 余白 4）

    // 時刻・場所・スレッドのメタチップ行
    const metaChips: string[] = [];
    if (repTime?.displayLabel) metaChips.push(repTime.displayLabel);
    for (const w of whereLabels) metaChips.push(`@${w}`);
    for (const t of threadLabels) metaChips.push(t);

    if (metaChips.length > 0) {
      let rowW = 0;
      let rows = 1;
      const maxRowW = cardW - 24;
      for (const ch of metaChips) {
        const cw = Math.ceil(estimateTextWidth(ch, 10) + 12);
        if (rowW > 0 && rowW + 4 + cw > maxRowW) {
          rows++;
          rowW = cw;
        } else {
          rowW = rowW === 0 ? cw : rowW + 4 + cw;
        }
      }
      curY += rows * 20 + 6;
    }

    // イベント一覧領域
    curY += 6; // 区切り線余白
    for (const ev of memberEvents) {
      const title = ev.whats[0] ?? (ev.eventKey ? `#${ev.eventKey}` : '（イベント）');
      const tb = measureTextBlock(title, 12, 16);
      curY += Math.max(22, tb.height + 6);
    }

    // 参加要素ピル領域
    const relParticipants: SceneDraft['relParticipants'] = [];
    if (participantEntities.length > 0) {
      curY += 10; // セクション区切り余白
      let px = 12;
      let py = curY;
      const pillH = 22;
      const maxRight = cardW - 12;

      for (const p of participantEntities) {
        const displayLabel = p.kind === 'flag' ? `⚑ ${stripNovelSyntax(p.label)}` : stripNovelSyntax(p.label);
        const pw = Math.ceil(estimateTextWidth(displayLabel, 10.5) + 22);
        if (px > 12 && px + pw > maxRight) {
          px = 12;
          py += pillH + 6;
        }
        relParticipants.push({
          entityId: p.entityId,
          kind: p.kind,
          label: p.label,
          color: p.color,
          rx: px,
          ry: py,
          width: pw,
          height: pillH
        });
        px += pw + 6;
      }
      curY = py + pillH + 12;
    } else {
      curY += 10;
    }

    drafts.push({
      scene,
      events: memberEvents,
      repTime,
      minOrderIndex,
      timeLabel: repTime?.displayLabel,
      whereLabels,
      threadLabels,
      participantEntities,
      hasConflict,
      accentColor,
      width: Math.ceil(cardW),
      height: Math.ceil(curY),
      relParticipants
    });
  }

  // 2. シーン順序の整列（time または appearance）
  drafts.sort((a, b) =>
    opts.order === 'appearance'
      ? a.minOrderIndex - b.minOrderIndex
      : comparePlotTimes(a.repTime, b.repTime, a.minOrderIndex, b.minOrderIndex)
  );
  if (opts.direction === 'LEFT' || opts.direction === 'UP') {
    drafts.reverse();
  }

  // 3. シーンノードの 2D 配置
  const isHoriz = opts.orientation === 'horizontal';
  const SCENE_GAP_X = 88;
  const SCENE_GAP_Y = 96;
  const maxPerRow = isHoriz ? Math.min(3, Math.max(1, drafts.length)) : 1;

  const sceneNodes: PositionedPlotSceneNode[] = [];
  const startX = opts.padding + 24;
  const startY = opts.padding + 36; // 上部を通る人物リンク曲線用の余白

  if (isHoriz) {
    // 行ごとに高さを揃えて配置
    const rows: SceneDraft[][] = [];
    for (let i = 0; i < drafts.length; i += maxPerRow) {
      rows.push(drafts.slice(i, i + maxPerRow));
    }

    let curY = startY;
    let globalIdx = 0;
    for (const row of rows) {
      const rowMaxH = Math.max(...row.map((d) => d.height));
      let curX = startX;
      for (const d of row) {
        globalIdx++;
        const nodeX = curX;
        const nodeY = curY;
        const participants: PositionedPlotSceneParticipant[] = d.relParticipants.map((rp) => ({
          entityId: rp.entityId,
          kind: rp.kind,
          label: rp.label,
          color: rp.color,
          x: nodeX + rp.rx,
          y: nodeY + rp.ry,
          width: rp.width,
          height: rp.height
        }));

        sceneNodes.push({
          sceneId: d.scene.id,
          name: d.scene.name,
          isAuto: Boolean(d.scene.isAuto),
          index: globalIdx,
          x: nodeX,
          y: nodeY,
          width: d.width,
          height: d.height,
          timeLabel: d.timeLabel,
          whereLabels: d.whereLabels,
          threadLabels: d.threadLabels,
          events: d.events.map((ev) => ({
            eventId: ev.id,
            title: ev.whats[0] ?? (ev.eventKey ? `#${ev.eventKey}` : '（イベント）'),
            timeLabel: ev.when?.displayLabel,
            eventKey: ev.eventKey,
            hasConflict: ev.hasConflict
          })),
          participants,
          hasConflict: d.hasConflict,
          accentColor: d.accentColor
        });

        curX += d.width + SCENE_GAP_X;
      }
      curY += rowMaxH + SCENE_GAP_Y;
    }
  } else {
    // 縦展開（1列に並べ、右側に曲線用チャンネルを確保）
    let curY = startY;
    drafts.forEach((d, idx) => {
      const nodeX = startX;
      const nodeY = curY;
      const participants: PositionedPlotSceneParticipant[] = d.relParticipants.map((rp) => ({
        entityId: rp.entityId,
        kind: rp.kind,
        label: rp.label,
        color: rp.color,
        x: nodeX + rp.rx,
        y: nodeY + rp.ry,
        width: rp.width,
        height: rp.height
      }));

      sceneNodes.push({
        sceneId: d.scene.id,
        name: d.scene.name,
        isAuto: Boolean(d.scene.isAuto),
        index: idx + 1,
        x: nodeX,
        y: nodeY,
        width: d.width,
        height: d.height,
        timeLabel: d.timeLabel,
        whereLabels: d.whereLabels,
        threadLabels: d.threadLabels,
        events: d.events.map((ev) => ({
          eventId: ev.id,
          title: ev.whats[0] ?? (ev.eventKey ? `#${ev.eventKey}` : '（イベント）'),
          timeLabel: ev.when?.displayLabel,
          eventKey: ev.eventKey,
          hasConflict: ev.hasConflict
        })),
        participants,
        hasConflict: d.hasConflict,
        accentColor: d.accentColor
      });

      curY += d.height + SCENE_GAP_Y;
    });
  }

  // 4. 隣接シーン間の時系列フロー矢印
  const flowArrows: PositionedPlotSceneGraph['flowArrows'] = [];
  for (let i = 0; i < sceneNodes.length - 1; i++) {
    const a = sceneNodes[i];
    const b = sceneNodes[i + 1];
    // 同じ行の横並びなら右辺→左辺、縦並びなら下辺→上辺
    if (Math.abs(a.y - b.y) < 10 && b.x > a.x) {
      const midY = a.y + Math.min(a.height, b.height) / 2;
      flowArrows.push({
        x1: a.x + a.width + 6,
        y1: midY,
        x2: b.x - 8,
        y2: midY
      });
    } else if (Math.abs(a.x - b.x) < 10 && b.y > a.y) {
      const midX = a.x + Math.min(a.width, b.width) / 2;
      flowArrows.push({
        x1: midX,
        y1: a.y + a.height + 6,
        x2: midX,
        y2: b.y - 8
      });
    }
  }

  // 5. 同一人物・フラグをシーン間で結ぶ相関図風スプライン曲線
  const scenesByEntity = new Map<
    string,
    Array<{ scene: PositionedPlotSceneNode; pill: PositionedPlotSceneParticipant }>
  >();

  for (const sn of sceneNodes) {
    for (const pill of sn.participants) {
      const arr = scenesByEntity.get(pill.entityId) ?? [];
      arr.push({ scene: sn, pill });
      scenesByEntity.set(pill.entityId, arr);
    }
  }

  const pairLinkCounter = new Map<string, number>();
  const links: PositionedPlotSceneLink[] = [];
  let verticalChannelIdx = 0;

  for (const [, appearances] of scenesByEntity) {
    if (appearances.length < 2) continue;

    for (let i = 0; i < appearances.length - 1; i++) {
      const from = appearances[i];
      const to = appearances[i + 1];
      const pairKey = `${from.scene.sceneId}->${to.scene.sceneId}`;
      const pairIdx = pairLinkCounter.get(pairKey) ?? 0;
      pairLinkCounter.set(pairKey, pairIdx + 1);

      const displayLabel =
        from.pill.kind === 'flag'
          ? `⚑ ${stripNovelSyntax(from.pill.label)}`
          : stripNovelSyntax(from.pill.label);
      const labelWidth = Math.ceil(estimateTextWidth(displayLabel, 10.5) + 16);
      const labelHeight = 18;

      let pathD: string;
      let labelX: number;
      let labelY: number;

      if (isHoriz) {
        // 下端ピル付近から下側または上側へ弧を描く2次ベジェ曲線
        const sameRow = Math.abs(from.scene.y - to.scene.y) < 10;
        const x1 = from.pill.x + from.pill.width / 2;
        const y1 = from.scene.y + from.scene.height;
        const x2 = to.pill.x + to.pill.width / 2;
        const y2 = sameRow ? to.scene.y + to.scene.height : to.scene.y;

        if (sameRow) {
          const span = Math.abs(x2 - x1);
          const arcDrop = 34 + pairIdx * 24 + Math.min(48, span * 0.08);
          const cx = (x1 + x2) / 2;
          const cy = Math.max(y1, y2) + arcDrop;
          pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          // t=0.5 での 2次ベジェ点
          labelX = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
          labelY = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
        } else {
          const cx = (x1 + x2) / 2 + (pairIdx % 2 === 0 ? 1 : -1) * (26 + pairIdx * 18);
          const cy = (y1 + y2) / 2;
          pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
          labelX = 0.25 * x1 + 0.5 * cx + 0.25 * x2;
          labelY = 0.25 * y1 + 0.5 * cy + 0.25 * y2;
        }
      } else {
        // 縦展開: シーン右辺から右側チャンネルへ弧を描く2次ベジェ曲線
        // ペアごとに十分な横オフセット＋ラベル Y 分散を与えて重なりを防止する
        const x1 = from.scene.x + from.scene.width;
        const y1 = from.pill.y + from.pill.height / 2;
        const x2 = to.scene.x + to.scene.width;
        const y2 = to.pill.y + to.pill.height / 2;
        const bulge = 96 + pairIdx * 76 + Math.min(40, verticalChannelIdx * 6);
        verticalChannelIdx++;
        const cx = Math.max(x1, x2) + bulge;
        const cy = (y1 + y2) / 2;
        pathD = `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        // 2本目以降は曲線上の t を少しずつずらしてラベル同士の衝突を回避
        const t = pairIdx === 0 ? 0.5 : pairIdx % 2 === 1 ? 0.36 : 0.64;
        const omt = 1 - t;
        labelX = omt * omt * x1 + 2 * omt * t * cx + t * t * x2;
        labelY = omt * omt * y1 + 2 * omt * t * cy + t * t * y2;
      }

      links.push({
        entityId: from.pill.entityId,
        kind: from.pill.kind,
        label: displayLabel,
        color: from.pill.color,
        fromSceneId: from.scene.sceneId,
        toSceneId: to.scene.sceneId,
        pathD,
        labelX,
        labelY,
        labelWidth,
        labelHeight
      });
    }
  }

  // 6. 全体のバウンディングボックスを算出（シーン・リンクラベルすべて包含）
  let maxRight = opts.padding + 320;
  let maxBottom = opts.padding + 160;

  for (const sn of sceneNodes) {
    maxRight = Math.max(maxRight, sn.x + sn.width + 24);
    maxBottom = Math.max(maxBottom, sn.y + sn.height + 24);
  }
  for (const lk of links) {
    maxRight = Math.max(maxRight, lk.labelX + lk.labelWidth / 2 + 24);
    maxBottom = Math.max(maxBottom, lk.labelY + lk.labelHeight / 2 + 24);
  }

  // 7. 矛盾・アリバイ警告フッターボックス
  let warningBox: PositionedPlot['warningBox'];
  if (plot.warnings.length > 0) {
    const uniqueMsgs = Array.from(new Set(plot.warnings.map((w) => `⚠ ${w.message}`)));
    const boxW = Math.max(maxRight - opts.padding, ...uniqueMsgs.map((m) => estimateTextWidth(m, 11.5) + 32));
    const boxH = 18 + uniqueMsgs.length * 19;
    warningBox = {
      x: opts.padding,
      y: maxBottom + 12,
      width: boxW,
      height: boxH,
      lines: uniqueMsgs
    };
    maxRight = Math.max(maxRight, opts.padding + boxW);
    maxBottom = warningBox.y + warningBox.height;
  }

  const totalWidth = Math.ceil(maxRight + opts.padding);
  const totalHeight = Math.ceil(maxBottom + opts.padding + opts.titleHeight);

  const sceneGraph: PositionedPlotSceneGraph = {
    scenes: sceneNodes,
    links,
    flowArrows
  };

  const positionedPlot: PositionedPlot = {
    view: 'scene',
    groupBy: opts.groupBy,
    order: opts.order,
    orientation: opts.orientation,
    headerRect: { x: opts.padding, y: opts.padding, width: 0, height: 0 },
    slots: [],
    lanes: [],
    sceneBands: [],
    cards: [],
    connectors: [],
    sceneGraph,
    warnings: plot.warnings,
    warningBox
  };

  return {
    kind: 'plot',
    title: opts.title,
    theme: opts.theme,
    direction: opts.direction,
    width: totalWidth,
    height: totalHeight,
    offsetY: opts.titleHeight,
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
