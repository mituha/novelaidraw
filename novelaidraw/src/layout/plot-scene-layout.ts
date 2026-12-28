import ELK from 'elkjs/lib/elk.bundled.js';
import type { ELK as ElkApi, ElkNode } from 'elkjs/lib/elk-api';
import { comparePlotTimes, doPlotTimesOverlap, getNumericInterval } from '../parser/plot-time';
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
  PlotWarning,
  PositionedGraph,
  PositionedPlot,
  PositionedPlotSceneGraph,
  PositionedPlotSceneLink,
  PositionedPlotSceneNode,
  PositionedPlotSceneParticipant,
  RelationLayoutMode
} from '../types';
import { stripNovelSyntax } from '../utils/novel-text';
import { estimateTextWidth, measureTextBlock, wrapTextToWidth } from './text-measure';

const DEFAULT_PARTICIPANT_COLORS = ['#38bdf8', '#22c55e', '#f97316', '#e879f9', '#facc15', '#fb7185'];
const DEFAULT_THREAD_COLORS = ['#a855f7', '#06b6d4', '#f59e0b', '#ec4899', '#10b981'];

interface SceneDraft {
  scene: PlotSceneIR;
  events: MergedPlotEvent[];
  repTime?: PlotTimeRange;
  minOrderIndex: number;
  timeLabel?: string;
  whereIds: Set<string>;
  whereLabels: string[];
  threadLabels: string[];
  participantEntities: Array<{ entityId: string; kind: 'who' | 'flag'; label: string; color: string }>;
  hasConflict: boolean;
  isIsolated: boolean;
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

interface SceneEdgeSpec {
  id: string;
  entityId: string;
  kind: 'who' | 'flag' | 'time';
  label: string;
  color: string;
  fromSceneId: string;
  toSceneId: string;
  isConflict: boolean;
}

/**
 * 矩形中心 (cx, cy) からターゲット (tx, ty) へ向かう半直線と矩形外縁の交点を返す
 */
function clipToRectEdge(
  rect: { x: number; y: number; width: number; height: number },
  targetX: number,
  targetY: number,
  margin = 0
): { x: number; y: number } {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const dx = targetX - cx;
  const dy = targetY - cy;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) {
    return { x: cx, y: cy };
  }
  const hw = rect.width / 2 + margin;
  const hh = rect.height / 2 + margin;
  const scaleX = Math.abs(dx) > 1e-6 ? hw / Math.abs(dx) : Number.POSITIVE_INFINITY;
  const scaleY = Math.abs(dy) > 1e-6 ? hh / Math.abs(dy) : Number.POSITIVE_INFINITY;
  const t = Math.min(scaleX, scaleY);
  return {
    x: cx + dx * t,
    y: cy + dy * t
  };
}

/**
 * organic 配置等で万一ノード矩形が重なった場合に押し広げて解消する
 */
function resolveNodeOverlaps(
  nodes: Array<{ id: string; x: number; y: number; width: number; height: number }>,
  gap = 40
): void {
  for (let iter = 0; iter < 30; iter++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const acx = a.x + a.width / 2;
        const acy = a.y + a.height / 2;
        const bcx = b.x + b.width / 2;
        const bcy = b.y + b.height / 2;

        const overlapX = (a.width + b.width) / 2 + gap - Math.abs(bcx - acx);
        const overlapY = (a.height + b.height) / 2 + gap - Math.abs(bcy - acy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapX < overlapY) {
            const push = overlapX / 2 + 1;
            const dir = bcx >= acx ? 1 : -1;
            a.x -= dir * push;
            b.x += dir * push;
          } else {
            const push = overlapY / 2 + 1;
            const dir = bcy >= acy ? 1 : -1;
            a.y -= dir * push;
            b.y += dir * push;
          }
        }
      }
    }
    if (!moved) break;
  }
}

/**
 * シーン図（view: 'scene'）の依存関係ベースレイアウトを計算して PositionedGraph を返す
 *
 * - Stage 1: 共有要素（who / flag）による有向依存エッジを構築（時間は矢印の向き決定のみに使用）
 * - Stage 2: 孤立シーンがある場合のみ時間順のフォールバック接続を試行
 * - Stage 3: それでも接続不能な孤立シーンには isolated-scene 警告を付与
 * - ELKjs により layered（既定：並列配置＋矢印向きに沿った展開）または organic（全方位）で配置
 */
export async function layoutPlotSceneView(
  ir: GraphIR,
  opts: {
    theme: DiagramTheme;
    direction: DiagramDirection;
    groupBy: PlotGroupBy;
    order: PlotOrderMode;
    layoutMode: RelationLayoutMode;
    orientation: 'horizontal' | 'vertical';
    padding: number;
    title?: string;
    titleHeight: number;
    elkInstance?: ElkApi;
  }
): Promise<PositionedGraph> {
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

  // 1. 各シーン（明示＋自動候補）のドラフトを構築（明示シーンはイベント 0 件でも表示する）
  const drafts: SceneDraft[] = [];
  for (const scene of plot.scenes) {
    const memberEvents = plot.mergedEvents.filter((ev) => ev.sceneIds.includes(scene.id));
    if (memberEvents.length === 0 && scene.isAuto) continue;

    memberEvents.sort((a, b) =>
      opts.order === 'appearance'
        ? a.orderIndex - b.orderIndex
        : comparePlotTimes(a.when, b.when, a.orderIndex, b.orderIndex)
    );

    const repTime = scene.when ?? memberEvents.find((ev) => ev.when)?.when;
    const minOrderIndex =
      memberEvents.length > 0
        ? Math.min(...memberEvents.map((ev) => ev.orderIndex))
        : scene.orderIndex;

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

    drafts.push({
      scene,
      events: memberEvents,
      repTime,
      minOrderIndex,
      timeLabel: repTime?.displayLabel,
      whereIds: whereSet,
      whereLabels,
      threadLabels,
      participantEntities,
      hasConflict,
      isIsolated: false,
      accentColor,
      width: 220,
      height: 120,
      relParticipants: []
    });
  }

  // シーンの論理順序（インデックス番号付けおよび共有要素エッジの向き決定基準）
  drafts.sort((a, b) =>
    opts.order === 'appearance'
      ? a.minOrderIndex - b.minOrderIndex
      : comparePlotTimes(a.repTime, b.repTime, a.minOrderIndex, b.minOrderIndex)
  );

  // 2. Stage 1: 共有要素（who / flag）による有向依存エッジを構築
  // 各シーン内で「そのエンティティ自身が関与するイベントの実時刻・場所」を使って向きと重複を判定する
  const edgeSpecs: SceneEdgeSpec[] = [];
  let edgeSeq = 0;

  interface EntitySceneAppearance {
    draft: SceneDraft;
    entityId: string;
    kind: 'who' | 'flag';
    label: string;
    color: string;
    entityTime?: PlotTimeRange;
    entityOrderIndex: number;
    entityWhereIds: Set<string>;
  }

  const appearancesByEntity = new Map<string, EntitySceneAppearance[]>();

  for (const d of drafts) {
    for (const p of d.participantEntities) {
      const relevantEvents = d.events.filter((ev) =>
        p.kind === 'who' ? ev.who.includes(p.entityId) : ev.flags.includes(p.entityId)
      );
      const sortedRelevant = [...relevantEvents].sort((a, b) =>
        opts.order === 'appearance'
          ? a.orderIndex - b.orderIndex
          : comparePlotTimes(a.when, b.when, a.orderIndex, b.orderIndex)
      );
      const entityTime = sortedRelevant.find((ev) => ev.when)?.when ?? d.repTime;
      const entityOrderIndex =
        sortedRelevant.length > 0
          ? Math.min(...sortedRelevant.map((ev) => ev.orderIndex))
          : d.minOrderIndex;
      const entityWhereIds = new Set<string>();
      for (const ev of relevantEvents) {
        for (const w of ev.where) entityWhereIds.add(w);
      }
      if (entityWhereIds.size === 0) {
        for (const w of d.whereIds) entityWhereIds.add(w);
      }

      const mapKey = `${p.kind}:${p.entityId}`;
      const arr = appearancesByEntity.get(mapKey) ?? [];
      arr.push({
        draft: d,
        entityId: p.entityId,
        kind: p.kind,
        label: p.label,
        color: p.color,
        entityTime,
        entityOrderIndex,
        entityWhereIds
      });
      appearancesByEntity.set(mapKey, arr);
    }
  }

  for (const appearances of appearancesByEntity.values()) {
    if (appearances.length < 2) continue;

    // エンティティ自身の関与時刻順（appearance 指定時は出現順）で通過順を決定
    appearances.sort((a, b) =>
      opts.order === 'appearance'
        ? a.entityOrderIndex - b.entityOrderIndex
        : comparePlotTimes(a.entityTime, b.entityTime, a.entityOrderIndex, b.entityOrderIndex)
    );

    for (let i = 0; i < appearances.length - 1; i++) {
      const from = appearances[i];
      const to = appearances[i + 1];

      // 同時間帯かつ別場所の場合はアリバイ／要素矛盾リンクとしてマーク
      const aCoarse =
        from.entityTime?.start.granularity === 'year' ||
        from.entityTime?.start.granularity === 'month';
      const bCoarse =
        to.entityTime?.start.granularity === 'year' ||
        to.entityTime?.start.granularity === 'month';
      const overlaps =
        !aCoarse &&
        !bCoarse &&
        doPlotTimesOverlap(from.entityTime, to.entityTime);
      const hasBothPlaces = from.entityWhereIds.size > 0 && to.entityWhereIds.size > 0;
      const sharesPlace = Array.from(from.entityWhereIds).some((p) => to.entityWhereIds.has(p));
      const isConflict = overlaps && hasBothPlaces && !sharesPlace;

      const displayLabel =
        from.kind === 'flag'
          ? `⚑ ${stripNovelSyntax(from.label)}`
          : stripNovelSyntax(from.label);

      edgeSpecs.push({
        id: `se_${edgeSeq++}`,
        entityId: from.entityId,
        kind: from.kind,
        label: displayLabel,
        color: from.color,
        fromSceneId: from.draft.scene.id,
        toSceneId: to.draft.scene.id,
        isConflict
      });
    }
  }

  // 3. Stage 2: 独立（孤立）シーンがある場合のみ時間順によるフォールバック接続を試行
  const warnings: PlotWarning[] = [...plot.warnings];
  const connectedSceneIds = new Set<string>();
  for (const e of edgeSpecs) {
    connectedSceneIds.add(e.fromSceneId);
    connectedSceneIds.add(e.toSceneId);
  }

  if (drafts.length >= 2) {
    for (const d of drafts) {
      if (connectedSceneIds.has(d.scene.id)) continue;

      const myInterval = getNumericInterval(d.repTime);
      let fallbackTarget: { fromId: string; toId: string } | null = null;

      if (myInterval) {
        // 厳密に直前（u.end < d.start）で最も時間差が小さいシーンを探索
        let bestPrev: { draft: SceneDraft; gap: number } | null = null;
        for (const other of drafts) {
          if (other.scene.id === d.scene.id) continue;
          const oi = getNumericInterval(other.repTime);
          if (!oi || oi.calendar !== myInterval.calendar) continue;
          if (oi.end < myInterval.start) {
            const gap = myInterval.start - oi.end;
            if (!bestPrev || gap < bestPrev.gap) {
              bestPrev = { draft: other, gap };
            }
          }
        }

        if (bestPrev) {
          fallbackTarget = { fromId: bestPrev.draft.scene.id, toId: d.scene.id };
        } else {
          // 直前が無ければ厳密に直後（d.end < v.start）で最も近いシーンを探索
          let bestNext: { draft: SceneDraft; gap: number } | null = null;
          for (const other of drafts) {
            if (other.scene.id === d.scene.id) continue;
            const oi = getNumericInterval(other.repTime);
            if (!oi || oi.calendar !== myInterval.calendar) continue;
            if (myInterval.end < oi.start) {
              const gap = oi.start - myInterval.end;
              if (!bestNext || gap < bestNext.gap) {
                bestNext = { draft: other, gap };
              }
            }
          }
          if (bestNext) {
            fallbackTarget = { fromId: d.scene.id, toId: bestNext.draft.scene.id };
          }
        }
      }

      if (fallbackTarget) {
        edgeSpecs.push({
          id: `se_${edgeSeq++}`,
          entityId: '__time__',
          kind: 'time',
          label: '時間経過',
          color: '#94a3b8',
          fromSceneId: fallbackTarget.fromId,
          toSceneId: fallbackTarget.toId,
          isConflict: false
        });
        connectedSceneIds.add(fallbackTarget.fromId);
        connectedSceneIds.add(fallbackTarget.toId);
      } else {
        // 4. Stage 3: 共有要素でも時間フォールバックでも接続不能 → 定義不足／孤立警告
        d.isIsolated = true;
        warnings.push({
          kind: 'isolated-scene',
          message: `定義不足/孤立: シーン "${stripNovelSyntax(d.scene.name)}" は他シーンとの人物・要素・時間のつながりが確定できません`,
          eventIds: d.events.map((ev) => ev.id),
          lines: [d.scene.line]
        });
      }
    }
  }

  // 5. 各シーンカードの幅・高さ・参加ピル相対座標を計測（isIsolated バッジも考慮）
  const wrappedEventTitlesByScene = new Map<string, Map<string, string>>();
  for (const d of drafts) {
    const badgeExtraW = (d.scene.isAuto ? 54 : 0) + (d.isIsolated ? 46 : 0);
    const headerTitleW = estimateTextWidth(stripNovelSyntax(d.scene.name), 13.5) + 46 + badgeExtraW;
    let cardW = Math.max(216, Math.min(320, headerTitleW + 24));

    const eventExtraTagW = new Map<string, number>();
    const rawEventTitle = new Map<string, string>();
    for (const ev of d.events) {
      const title = ev.whats.length > 0 ? ev.whats.join('\n') : (ev.eventKey ? `#${ev.eventKey}` : '（イベント）');
      rawEventTitle.set(ev.id, title);
      const tb = measureTextBlock(title, 12);
      const extraTagW = (ev.eventKey ? estimateTextWidth(`#${ev.eventKey}`, 9.5) + 18 : 0) + (ev.hasConflict ? 48 : 0);
      eventExtraTagW.set(ev.id, extraTagW);
      cardW = Math.max(cardW, Math.min(320, tb.width + extraTagW + 38));
    }

    const wrappedMap = new Map<string, string>();
    wrappedEventTitlesByScene.set(d.scene.id, wrappedMap);
    for (const ev of d.events) {
      const raw = rawEventTitle.get(ev.id) ?? '（イベント）';
      const extraTagW = eventExtraTagW.get(ev.id) ?? 0;
      const maxTextW = Math.max(110, cardW - 36 - extraTagW);
      wrappedMap.set(ev.id, wrapTextToWidth(raw, 12, maxTextW));
    }

    let curY = 38;

    const metaChips: string[] = [];
    metaChips.push(d.timeLabel ?? '? 時間未定');
    if (d.whereLabels.length > 0) {
      for (const w of d.whereLabels) metaChips.push(`@${w}`);
    } else {
      metaChips.push('? @場所未定');
    }
    for (const t of d.threadLabels) metaChips.push(t);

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

    curY += 6;
    if (d.events.length === 0) {
      curY += 22;
    } else {
      for (const ev of d.events) {
        const title = wrappedMap.get(ev.id) ?? (ev.eventKey ? `#${ev.eventKey}` : '（イベント）');
        const tb = measureTextBlock(title, 12);
        curY += Math.max(22, tb.height + 6);
      }
    }

    const relParticipants: SceneDraft['relParticipants'] = [];
    if (d.participantEntities.length > 0) {
      curY += 10;
      let px = 12;
      let py = curY;
      const pillH = 22;
      const maxRight = cardW - 12;

      for (const p of d.participantEntities) {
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

    d.width = Math.ceil(cardW);
    d.height = Math.ceil(curY);
    d.relParticipants = relParticipants;
  }

  // 6. ELKjs による依存関係ベース 2D 配置（layered 既定 / organic 全方位）
  const elk = opts.elkInstance ?? new ELK();
  const elkEdges = edgeSpecs
    .filter((e) => !e.isConflict) // 同時間帯矛盾エッジは並列配置を壊さないよう ELK 階層制約から除外
    .map((e) => ({
      id: e.id,
      sources: [e.fromSceneId],
      targets: [e.toSceneId]
    }));

  const isOrganic = opts.layoutMode === 'organic';
  const elkGraph: ElkNode = {
    id: 'plot_scene_root',
    layoutOptions: isOrganic
      ? {
          'elk.algorithm': 'stress',
          'elk.stress.desiredEdgeLength': '320',
          'elk.spacing.nodeNode': '64',
          'elk.padding': '[top=0,left=0,bottom=0,right=0]'
        }
      : {
          'elk.algorithm': 'layered',
          'elk.direction': opts.direction,
          'elk.spacing.nodeNode': '56',
          'elk.layered.spacing.nodeNodeBetweenLayers': '96',
          'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
          'elk.padding': '[top=0,left=0,bottom=0,right=0]'
        },
    children: drafts.map((d) => ({
      id: d.scene.id,
      width: d.width,
      height: d.height
    })),
    edges: elkEdges
  };

  const laidOut = await elk.layout(elkGraph);
  const posList = (laidOut.children ?? []).map((c) => ({
    id: c.id,
    x: c.x ?? 0,
    y: c.y ?? 0,
    width: c.width ?? 220,
    height: c.height ?? 120
  }));

  if (isOrganic && posList.length > 1) {
    resolveNodeOverlaps(posList, 56);
  }

  // 最小座標を padding に正規化
  const minX = posList.length > 0 ? Math.min(...posList.map((p) => p.x)) : 0;
  const minY = posList.length > 0 ? Math.min(...posList.map((p) => p.y)) : 0;
  const posById = new Map<string, { x: number; y: number }>();
  for (const p of posList) {
    posById.set(p.id, {
      x: Math.round(p.x - minX + opts.padding),
      y: Math.round(p.y - minY + opts.padding)
    });
  }

  // 7. PositionedPlotSceneNode 構築
  const sceneNodes: PositionedPlotSceneNode[] = drafts.map((d, idx) => {
    const pt = posById.get(d.scene.id) ?? { x: opts.padding, y: opts.padding };
    const participants: PositionedPlotSceneParticipant[] = d.relParticipants.map((rp) => ({
      entityId: rp.entityId,
      kind: rp.kind,
      label: rp.label,
      color: rp.color,
      x: pt.x + rp.rx,
      y: pt.y + rp.ry,
      width: rp.width,
      height: rp.height
    }));

    return {
      sceneId: d.scene.id,
      name: d.scene.name,
      isAuto: Boolean(d.scene.isAuto),
      isIsolated: d.isIsolated,
      index: idx + 1,
      x: pt.x,
      y: pt.y,
      width: d.width,
      height: d.height,
      timeLabel: d.timeLabel,
      whereLabels: d.whereLabels,
      threadLabels: d.threadLabels,
      events: d.events.map((ev) => ({
        eventId: ev.id,
        title:
          wrappedEventTitlesByScene.get(d.scene.id)?.get(ev.id) ??
          (ev.whats.length > 0 ? ev.whats.join('\n') : (ev.eventKey ? `#${ev.eventKey}` : '（イベント）')),
        timeLabel: ev.when?.displayLabel,
        eventKey: ev.eventKey,
        hasConflict: ev.hasConflict
      })),
      participants,
      hasConflict: d.hasConflict,
      accentColor: d.accentColor
    };
  });

  const nodeById = new Map<string, PositionedPlotSceneNode>(sceneNodes.map((n) => [n.sceneId, n]));

  // 8. 依存エッジの曲線パス・矢印先端・ラベル座標を算出（複数並行リンクは法線方向へ分散）
  const pairGroups = new Map<string, SceneEdgeSpec[]>();
  for (const e of edgeSpecs) {
    const pairKey = e.fromSceneId < e.toSceneId
      ? `${e.fromSceneId}|${e.toSceneId}`
      : `${e.toSceneId}|${e.fromSceneId}`;
    const arr = pairGroups.get(pairKey) ?? [];
    arr.push(e);
    pairGroups.set(pairKey, arr);
  }

  const links: PositionedPlotSceneLink[] = [];

  for (const group of pairGroups.values()) {
    const total = group.length;
    group.forEach((e, idx) => {
      const fromNode = nodeById.get(e.fromSceneId);
      const toNode = nodeById.get(e.toSceneId);
      if (!fromNode || !toNode) return;

      const fcx = fromNode.x + fromNode.width / 2;
      const fcy = fromNode.y + fromNode.height / 2;
      const tcx = toNode.x + toNode.width / 2;
      const tcy = toNode.y + toNode.height / 2;

      const p1 = clipToRectEdge(fromNode, tcx, tcy, 2);
      const p2 = clipToRectEdge(toNode, fcx, fcy, 4);

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;

      // 同一ペアに複数エッジがある場合は法線方向へ綺麗に分散させる（縦向きエッジはラベル幅分広めに確保）
      const centeredIdx = idx - (total - 1) / 2;
      const isSteep = Math.abs(dy) > Math.abs(dx);
      const stepOffset = isSteep ? 68 : 48;
      const arcOffset = total === 1 ? 0 : centeredIdx * stepOffset;

      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      const cx = mx + nx * arcOffset;
      const cy = my + ny * arcOffset;

      const pathD =
        Math.abs(arcOffset) < 1
          ? `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
          : `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;

      // 2次ベジェ曲線上のラベル位置（縦向き複数エッジは t も少しずらして衝突回避）
      const t = total > 1 && isSteep ? (idx % 2 === 0 ? 0.42 : 0.58) : 0.5;
      const omt = 1 - t;
      const labelX = omt * omt * p1.x + 2 * omt * t * cx + t * t * p2.x;
      const labelY = omt * omt * p1.y + 2 * omt * t * cy + t * t * p2.y;

      // 終端の接線角度（矢じり向き）
      const tanX = p2.x - cx;
      const tanY = p2.y - cy;
      const angle = Math.atan2(
        Math.abs(tanY) < 1e-4 && Math.abs(tanX) < 1e-4 ? dy : tanY,
        Math.abs(tanY) < 1e-4 && Math.abs(tanX) < 1e-4 ? dx : tanX
      );

      const labelWidth = Math.ceil(estimateTextWidth(e.label, 10) + 16);
      const labelHeight = 18;

      links.push({
        entityId: e.entityId,
        kind: e.kind,
        label: e.label,
        color: e.color,
        fromSceneId: e.fromSceneId,
        toSceneId: e.toSceneId,
        pathD,
        arrowEnd: { x: p2.x, y: p2.y, angle },
        isConflict: e.isConflict,
        labelX,
        labelY,
        labelWidth,
        labelHeight
      });
    });
  }

  // 9. 全体のバウンディングボックスを算出（負座標への張り出しがあればシフト補正）
  let boundMinX = opts.padding;
  let boundMinY = opts.padding;
  for (const sn of sceneNodes) {
    boundMinX = Math.min(boundMinX, sn.x);
    boundMinY = Math.min(boundMinY, sn.y);
  }
  for (const lk of links) {
    boundMinX = Math.min(boundMinX, lk.labelX - lk.labelWidth / 2);
    boundMinY = Math.min(boundMinY, lk.labelY - lk.labelHeight / 2);
  }

  const shiftX = boundMinX < opts.padding ? Math.ceil(opts.padding - boundMinX) : 0;
  const shiftY = boundMinY < opts.padding ? Math.ceil(opts.padding - boundMinY) : 0;

  if (shiftX > 0 || shiftY > 0) {
    for (const sn of sceneNodes) {
      sn.x += shiftX;
      sn.y += shiftY;
      for (const p of sn.participants) {
        p.x += shiftX;
        p.y += shiftY;
      }
    }
    for (const lk of links) {
      lk.labelX += shiftX;
      lk.labelY += shiftY;
      if (lk.arrowEnd) {
        lk.arrowEnd.x += shiftX;
        lk.arrowEnd.y += shiftY;
      }
      // pathD 内の全座標ペアもシフト
      lk.pathD = lk.pathD.replace(
        /([MLQ])\s*([-\d.]+)\s+([-\d.]+)(?:\s+([-\d.]+)\s+([-\d.]+))?/g,
        (_, cmd: string, x1: string, y1: string, x2?: string, y2?: string) => {
          const nx1 = (Number(x1) + shiftX).toFixed(1);
          const ny1 = (Number(y1) + shiftY).toFixed(1);
          if (x2 !== undefined && y2 !== undefined) {
            return `${cmd} ${nx1} ${ny1} ${(Number(x2) + shiftX).toFixed(1)} ${(Number(y2) + shiftY).toFixed(1)}`;
          }
          return `${cmd} ${nx1} ${ny1}`;
        }
      );
    }
  }

  let maxRight = opts.padding + 260;
  let maxBottom = opts.padding + 140;
  for (const sn of sceneNodes) {
    maxRight = Math.max(maxRight, sn.x + sn.width);
    maxBottom = Math.max(maxBottom, sn.y + sn.height);
  }
  for (const lk of links) {
    maxRight = Math.max(maxRight, lk.labelX + lk.labelWidth / 2 + 8);
    maxBottom = Math.max(maxBottom, lk.labelY + lk.labelHeight / 2 + 8);
  }

  // 10. 矛盾・孤立警告フッターボックス
  let warningBox: PositionedPlot['warningBox'];
  if (warnings.length > 0) {
    const uniqueMsgs = Array.from(new Set(warnings.map((w) => `⚠ ${w.message}`)));
    const boxW = Math.max(maxRight - opts.padding, ...uniqueMsgs.map((m) => estimateTextWidth(m, 11.5) + 32));
    const boxH = 18 + uniqueMsgs.length * 19;
    warningBox = {
      x: opts.padding,
      y: maxBottom + 14,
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
    links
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
    warnings,
    warningBox
  };

  return {
    kind: 'plot',
    title: opts.title,
    theme: opts.theme,
    direction: opts.direction,
    layoutMode: opts.layoutMode,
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
