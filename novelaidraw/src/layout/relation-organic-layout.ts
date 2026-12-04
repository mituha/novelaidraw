import type ELK from 'elkjs/lib/elk.bundled.js';
import type { ElkExtendedEdge, ElkNode } from 'elkjs';
import { buildRelationSpline } from '../renderer/spline';
import type {
  DiagramDirection,
  GraphIR,
  GroupNodeIR,
  PersonNodeIR,
  Point2D,
  PositionedEdge,
  PositionedGraph,
  PositionedGroup,
  PositionedPersonNode
} from '../types';
import { layoutNotes, type BoxRect } from './note-layout';
import { measureLabelSize, measurePersonCardSize } from './text-measure';

type ElkInstance = InstanceType<typeof ELK>;

interface SizedRect extends BoxRect {
  id: string;
}

interface GroupLayoutResult {
  group: GroupNodeIR;
  labelSize: { width: number; height: number };
  width: number;
  height: number;
  padding: { top: number; left: number; bottom: number; right: number };
  members: SizedRect[];
}

interface PendingEdgeRoute {
  edgeIr: GraphIR['edges'][number];
  fromId: string;
  toId: string;
  fromBox: BoxRect;
  toBox: BoxRect;
  points: Point2D[];
  arcOffset: number;
  refNormal?: Point2D;
}

function intersectionArea(a: BoxRect, b: BoxRect): number {
  const ix = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return ix * iy;
}

function inflateRect(r: BoxRect, margin: number): BoxRect {
  return {
    x: r.x - margin,
    y: r.y - margin,
    width: r.width + margin * 2,
    height: r.height + margin * 2
  };
}

function rectCenter(r: BoxRect): Point2D {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
}

function clampInsideRect(pt: Point2D, rect: BoxRect, margin = 3): Point2D {
  const mx = Math.min(margin, Math.max(0.5, rect.width / 4));
  const my = Math.min(margin, Math.max(0.5, rect.height / 4));
  return {
    x: Math.max(rect.x + mx, Math.min(rect.x + rect.width - mx, pt.x)),
    y: Math.max(rect.y + my, Math.min(rect.y + rect.height - my, pt.y))
  };
}

/**
 * 矩形同士の重なりを最小移動で解消し、指定余白 (gap) 以上を確保する
 */
export function resolveRectOverlaps<T extends BoxRect>(
  rects: T[],
  gap = 48,
  maxIter = 80
): T[] {
  if (rects.length <= 1) {
    return rects.map((r) => ({ ...r, x: 0, y: 0 }));
  }

  const items = rects.map((r) => ({
    orig: r,
    cx: r.x + r.width / 2,
    cy: r.y + r.height / 2,
    width: r.width,
    height: r.height
  }));

  for (let iter = 0; iter < maxIter; iter++) {
    let moved = false;
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i];
        const b = items[j];
        const dx = b.cx - a.cx;
        const dy = b.cy - a.cy;
        const minDx = (a.width + b.width) / 2 + gap;
        const minDy = (a.height + b.height) / 2 + gap;
        const ox = minDx - Math.abs(dx);
        const oy = minDy - Math.abs(dy);

        if (ox > 0 && oy > 0) {
          moved = true;
          if (ox < oy) {
            const sign = dx === 0 ? (i < j ? 1 : -1) : Math.sign(dx);
            const push = ox / 2 + 0.5;
            a.cx -= sign * push;
            b.cx += sign * push;
          } else {
            const sign = dy === 0 ? (i < j ? 1 : -1) : Math.sign(dy);
            const push = oy / 2 + 0.5;
            a.cy -= sign * push;
            b.cy += sign * push;
          }
        }
      }
    }
    if (!moved) break;
  }

  let minX = Infinity;
  let minY = Infinity;
  const shifted = items.map((it) => {
    const x = it.cx - it.width / 2;
    const y = it.cy - it.height / 2;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    return { ...it.orig, x, y };
  });

  for (const r of shifted) {
    r.x -= minX;
    r.y -= minY;
  }
  return shifted;
}

/**
 * 矩形内の基準点 fromPt から targetPt へ向かう半直線が矩形外周と交わる点を算出する
 */
export function clipRayToRect(fromPt: Point2D, targetPt: Point2D, rect: BoxRect): Point2D {
  const start = clampInsideRect(fromPt, rect, 2);
  const dx = targetPt.x - start.x;
  const dy = targetPt.y - start.y;
  if (Math.hypot(dx, dy) < 1e-6) {
    return { x: rect.x + rect.width, y: rect.y + rect.height / 2 };
  }

  let bestT = Infinity;
  if (dx > 1e-6) bestT = Math.min(bestT, (rect.x + rect.width - start.x) / dx);
  else if (dx < -1e-6) bestT = Math.min(bestT, (rect.x - start.x) / dx);

  if (dy > 1e-6) bestT = Math.min(bestT, (rect.y + rect.height - start.y) / dy);
  else if (dy < -1e-6) bestT = Math.min(bestT, (rect.y - start.y) / dy);

  if (!Number.isFinite(bestT) || bestT <= 0) {
    return start;
  }
  return {
    x: start.x + dx * bestT,
    y: start.y + dy * bestT
  };
}

/**
 * 線分 (a -> b) が矩形 rect の内部と交差するか判定する（スラブ法）
 */
export function segmentIntersectsRect(a: Point2D, b: Point2D, rect: BoxRect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;

  const clip = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-9) {
      return q >= 0;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };

  if (
    clip(-dx, a.x - rect.x) &&
    clip(dx, rect.x + rect.width - a.x) &&
    clip(-dy, a.y - rect.y) &&
    clip(dy, rect.y + rect.height - a.y)
  ) {
    return t0 < t1;
  }
  return false;
}

/**
 * エッジがない矩形群をコンパクトな格子状に並べる
 */
function layoutCompactGrid<T extends { width: number; height: number }>(
  items: T[],
  hGap = 36,
  vGap = 32
): Array<T & { x: number; y: number }> {
  if (items.length === 0) return [];
  const cols = Math.ceil(Math.sqrt(items.length));
  const rows = Math.ceil(items.length / cols);

  const colWidths = new Array<number>(cols).fill(0);
  const rowHeights = new Array<number>(rows).fill(0);
  for (let idx = 0; idx < items.length; idx++) {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    colWidths[c] = Math.max(colWidths[c], items[idx].width);
    rowHeights[r] = Math.max(rowHeights[r], items[idx].height);
  }

  const colX: number[] = [];
  let curX = 0;
  for (let c = 0; c < cols; c++) {
    colX.push(curX);
    curX += colWidths[c] + hGap;
  }

  const rowY: number[] = [];
  let curY = 0;
  for (let r = 0; r < rows; r++) {
    rowY.push(curY);
    curY += rowHeights[r] + vGap;
  }

  return items.map((item, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    return {
      ...item,
      x: colX[c] + (colWidths[c] - item.width) / 2,
      y: rowY[r] + (rowHeights[r] - item.height) / 2
    };
  });
}

function dedupeUndirectedEdges(
  pairs: Array<{ id: string; source: string; target: string }>
): ElkExtendedEdge[] {
  const seen = new Set<string>();
  const out: ElkExtendedEdge[] = [];
  for (const p of pairs) {
    if (p.source === p.target) continue;
    const key = p.source <= p.target ? `${p.source}::${p.target}` : `${p.target}::${p.source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: p.id, sources: [p.source], targets: [p.target] });
  }
  return out;
}

/**
 * グループ内部のメンバー配置を計算する
 */
export async function layoutGroupMembers(
  elk: ElkInstance,
  group: GroupNodeIR,
  personMap: Map<string, PersonNodeIR>,
  personSizeMap: Map<string, { width: number; height: number }>,
  edges: GraphIR['edges'],
  groupedNodeIds: Set<string>
): Promise<GroupLayoutResult> {
  const labelSize = measureLabelSize(group.label, 13);
  const pad = { top: 42, left: 22, bottom: 22, right: 22 };
  const minGroupWidth = Math.max(160, labelSize.width + 36);

  const memberSizes: Array<{ id: string; width: number; height: number }> = [];
  for (const nid of group.nodeIds) {
    const p = personMap.get(nid);
    if (!p || groupedNodeIds.has(nid)) continue;
    groupedNodeIds.add(nid);
    const sz = personSizeMap.get(nid)!;
    memberSizes.push({ id: nid, width: sz.width, height: sz.height });
  }

  if (memberSizes.length === 0) {
    return {
      group,
      labelSize,
      width: minGroupWidth,
      height: 90,
      padding: pad,
      members: []
    };
  }

  const memberIdSet = new Set(memberSizes.map((m) => m.id));
  const intraEdges = dedupeUndirectedEdges(
    edges
      .filter((e) => memberIdSet.has(e.from) && memberIdSet.has(e.to))
      .map((e) => ({ id: `intra_${e.id}`, source: e.from, target: e.to }))
  );

  let arranged: SizedRect[];
  if (memberSizes.length >= 2 && intraEdges.length > 0) {
    const avgDiag =
      memberSizes.reduce((sum, m) => sum + Math.hypot(m.width, m.height), 0) / memberSizes.length;
    const desired = Math.round(Math.max(215, avgDiag * 1.42));
    const subGraph: ElkNode = {
      id: `sub_${group.id}`,
      layoutOptions: {
        'elk.algorithm': 'stress',
        'elk.stress.desiredEdgeLength': String(desired),
        'elk.separateConnectedComponents': 'true',
        'elk.spacing.nodeNode': '56',
        'elk.padding': '[top=0,left=0,bottom=0,right=0]'
      },
      children: memberSizes.map((m) => ({ id: m.id, width: m.width, height: m.height })),
      edges: intraEdges
    };
    const laidOut = await elk.layout(subGraph);
    const rawMembers: SizedRect[] = (laidOut.children ?? []).map((c) => ({
      id: c.id,
      x: c.x ?? 0,
      y: c.y ?? 0,
      width: c.width ?? 126,
      height: c.height ?? 50
    }));
    arranged = resolveRectOverlaps(rawMembers, 68);
  } else {
    arranged = layoutCompactGrid(memberSizes, 56, 40).map((m) => ({
      id: m.id,
      x: m.x,
      y: m.y,
      width: m.width,
      height: m.height
    }));
  }

  const contentW = Math.max(...arranged.map((m) => m.x + m.width));
  const contentH = Math.max(...arranged.map((m) => m.y + m.height));
  const totalWidth = Math.max(minGroupWidth, contentW + pad.left + pad.right);
  const totalHeight = Math.max(90, contentH + pad.top + pad.bottom);

  // 最小グループ幅で拡張された場合は内部メンバーを左右中央へ寄せる
  const extraX = (totalWidth - (contentW + pad.left + pad.right)) / 2;
  const members: SizedRect[] = arranged.map((m) => ({
    ...m,
    x: m.x + pad.left + extraX,
    y: m.y + pad.top
  }));

  return {
    group,
    labelSize,
    width: totalWidth,
    height: totalHeight,
    padding: pad,
    members
  };
}

/**
 * グループ内メンバー配置の X/Y 反転（4通り）を評価し、クロスエッジ総距離を最小化する
 */
function optimizeGroupOrientations(
  ir: GraphIR,
  groupLayouts: GroupLayoutResult[],
  macroBoxes: Map<string, BoxRect>,
  nodeToGroup: Map<string, string>
): Map<string, BoxRect> {
  const personBoxes = new Map<string, BoxRect>();

  const applyFlip = (gl: GroupLayoutResult, gp: BoxRect, flipX: boolean, flipY: boolean): SizedRect[] => {
    const innerW = gl.width - gl.padding.left - gl.padding.right;
    const innerH = gl.height - gl.padding.top - gl.padding.bottom;
    return gl.members.map((m) => {
      const relX = m.x - gl.padding.left;
      const relY = m.y - gl.padding.top;
      return {
        id: m.id,
        x: gp.x + gl.padding.left + (flipX ? innerW - relX - m.width : relX),
        y: gp.y + gl.padding.top + (flipY ? innerH - relY - m.height : relY),
        width: m.width,
        height: m.height
      };
    });
  };

  // 初期座標を登録
  for (const gl of groupLayouts) {
    const gp = macroBoxes.get(`group_${gl.group.id}`)!;
    for (const m of applyFlip(gl, gp, false, false)) {
      personBoxes.set(m.id, m);
    }
  }
  for (const node of ir.nodes) {
    if (!nodeToGroup.has(node.id)) {
      const b = macroBoxes.get(node.id);
      if (b) personBoxes.set(node.id, b);
    }
  }

  // 相互接続されるグループ間の向きも整合させるため2パス最適化
  for (let pass = 0; pass < 2; pass++) {
    for (const gl of groupLayouts) {
      if (gl.members.length <= 1) continue;
      const gp = macroBoxes.get(`group_${gl.group.id}`)!;
      const memberSet = new Set(gl.members.map((m) => m.id));

      let bestScore = Infinity;
      let bestPlaced = applyFlip(gl, gp, false, false);

      for (const fx of [false, true]) {
        for (const fy of [false, true]) {
          const cand = applyFlip(gl, gp, fx, fy);
          const candMap = new Map(cand.map((m) => [m.id, m]));
          let score = 0;

          for (const e of ir.edges) {
            const fromIn = memberSet.has(e.from);
            const toIn = memberSet.has(e.to);
            if (fromIn === toIn) continue;

            const innerBox = candMap.get(fromIn ? e.from : e.to);
            const outerId = fromIn ? e.to : e.from;
            const outerBox =
              personBoxes.get(outerId) ??
              macroBoxes.get(nodeToGroup.has(outerId) ? `group_${nodeToGroup.get(outerId)}` : outerId);
            if (!innerBox || !outerBox) continue;

            const ic = rectCenter(innerBox);
            const oc = rectCenter(outerBox);
            score += Math.hypot(oc.x - ic.x, oc.y - ic.y);
          }

          if (score < bestScore) {
            bestScore = score;
            bestPlaced = cand;
          }
        }
      }

      for (const m of bestPlaced) {
        personBoxes.set(m.id, m);
      }
    }
  }

  return personBoxes;
}

/**
 * 障害物カードを回避するウェイポイントを算出する
 */
export function computeObstacleDetour(
  fromBase: Point2D,
  toBase: Point2D,
  fromBox: BoxRect,
  toBox: BoxRect,
  obstacles: BoxRect[]
): Point2D[] {
  const startPt = clipRayToRect(fromBase, toBase, fromBox);
  const endPt = clipRayToRect(toBase, fromBase, toBox);

  const hitBoxes = obstacles.filter((obs) => segmentIntersectsRect(startPt, endPt, inflateRect(obs, 14)));
  if (hitBoxes.length === 0) {
    return [startPt, endPt];
  }

  // 交差した障害物群の合成バウンディングボックス
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const h of hitBoxes) {
    minX = Math.min(minX, h.x);
    minY = Math.min(minY, h.y);
    maxX = Math.max(maxX, h.x + h.width);
    maxY = Math.max(maxY, h.y + h.height);
  }
  const obsCenter: Point2D = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  const obsW = maxX - minX;
  const obsH = maxY - minY;

  const dx = endPt.x - startPt.x;
  const dy = endPt.y - startPt.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const halfProj = (Math.abs(nx) * obsW + Math.abs(ny) * obsH) / 2;

  const margins = [26, 50, 74];
  let bestFallbackWp: Point2D | undefined;
  let bestFallbackLen = Infinity;

  for (const margin of margins) {
    const ext = halfProj + margin;
    const candidates: Point2D[] = [
      { x: obsCenter.x + nx * ext, y: obsCenter.y + ny * ext },
      { x: obsCenter.x - nx * ext, y: obsCenter.y - ny * ext }
    ];

    let chosenWp: Point2D | undefined;
    let chosenLen = Infinity;

    for (const wp of candidates) {
      const sPt = clipRayToRect(fromBase, wp, fromBox);
      const ePt = clipRayToRect(toBase, wp, toBox);
      const totalLen = Math.hypot(wp.x - sPt.x, wp.y - sPt.y) + Math.hypot(ePt.x - wp.x, ePt.y - wp.y);

      if (totalLen < bestFallbackLen) {
        bestFallbackLen = totalLen;
        bestFallbackWp = wp;
      }

      const blocked = obstacles.some((obs) => {
        const inf = inflateRect(obs, 10);
        return segmentIntersectsRect(sPt, wp, inf) || segmentIntersectsRect(wp, ePt, inf);
      });
      if (!blocked && totalLen < chosenLen) {
        chosenLen = totalLen;
        chosenWp = wp;
      }
    }

    if (chosenWp) {
      return [
        clipRayToRect(fromBase, chosenWp, fromBox),
        chosenWp,
        clipRayToRect(toBase, chosenWp, toBox)
      ];
    }
  }

  if (bestFallbackWp) {
    return [
      clipRayToRect(fromBase, bestFallbackWp, fromBox),
      bestFallbackWp,
      clipRayToRect(toBase, bestFallbackWp, toBox)
    ];
  }
  return [startPt, endPt];
}

function pairKey(a: string, b: string): string {
  return a <= b ? `${a}::${b}` : `${b}::${a}`;
}

/**
 * 同一ノードの近接角度エッジに対して微小なポート分散オフセットを計算する
 */
function computeSingleEdgePortShifts(
  singleEdges: GraphIR['edges'],
  entityBoxes: Map<string, BoxRect>
): Map<string, { fromOffset: Point2D; toOffset: Point2D }> {
  const result = new Map<string, { fromOffset: Point2D; toOffset: Point2D }>();
  for (const e of singleEdges) {
    result.set(e.id, { fromOffset: { x: 0, y: 0 }, toOffset: { x: 0, y: 0 } });
  }

  // ノードごとに接続方向ベクトルを集計
  const byNode = new Map<string, Array<{ edgeId: string; isFrom: boolean; angle: number; nx: number; ny: number }>>();
  for (const e of singleEdges) {
    if (e.from === e.to) continue;
    const fb = entityBoxes.get(e.from);
    const tb = entityBoxes.get(e.to);
    if (!fb || !tb) continue;

    const fc = rectCenter(fb);
    const tc = rectCenter(tb);
    const dx = tc.x - fc.x;
    const dy = tc.y - fc.y;
    const len = Math.hypot(dx, dy) || 1;

    const listF = byNode.get(e.from) ?? [];
    listF.push({ edgeId: e.id, isFrom: true, angle: Math.atan2(dy, dx), nx: -dy / len, ny: dx / len });
    byNode.set(e.from, listF);

    const listT = byNode.get(e.to) ?? [];
    listT.push({ edgeId: e.id, isFrom: false, angle: Math.atan2(-dy, -dx), nx: dy / len, ny: -dx / len });
    byNode.set(e.to, listT);
  }

  const angleThreshold = (16 * Math.PI) / 180;
  for (const [nodeId, list] of byNode.entries()) {
    if (list.length <= 1) continue;
    const box = entityBoxes.get(nodeId);
    if (!box) continue;
    list.sort((a, b) => a.angle - b.angle);

    // 近接角度クラスタごとに分散
    let cluster: typeof list = [list[0]];
    const flushCluster = (cl: typeof list) => {
      if (cl.length <= 1) return;
      const maxShift = Math.min(10, Math.min(box.width, box.height) * 0.22);
      for (let i = 0; i < cl.length; i++) {
        const cIdx = i - (cl.length - 1) / 2;
        const shift = Math.max(-maxShift, Math.min(maxShift, cIdx * 8));
        const entry = result.get(cl[i].edgeId)!;
        const off = { x: cl[i].nx * shift, y: cl[i].ny * shift };
        if (cl[i].isFrom) entry.fromOffset = off;
        else entry.toOffset = off;
      }
    };

    for (let i = 1; i < list.length; i++) {
      if (list[i].angle - list[i - 1].angle <= angleThreshold) {
        cluster.push(list[i]);
      } else {
        flushCluster(cluster);
        cluster = [list[i]];
      }
    }
    flushCluster(cluster);
  }

  return result;
}

/**
 * 全エッジについて360°外周クリップ・ポート分散・障害物迂回ルーティングを実行する
 */
function routeOrganicEdges(
  edges: GraphIR['edges'],
  entityBoxes: Map<string, BoxRect>,
  personBoxes: Map<string, BoxRect>
): PendingEdgeRoute[] {
  const routes: PendingEdgeRoute[] = [];
  const pairGroups = new Map<string, GraphIR['edges']>();
  const singleEdges: GraphIR['edges'] = [];

  for (const e of edges) {
    const k = pairKey(e.from, e.to);
    const list = pairGroups.get(k) ?? [];
    list.push(e);
    pairGroups.set(k, list);
  }

  for (const group of pairGroups.values()) {
    if (group.length === 1) {
      singleEdges.push(group[0]);
      continue;
    }

    const first = group[0];
    const fb = entityBoxes.get(first.from);
    const tb = entityBoxes.get(first.to);
    if (!fb || !tb) continue;

    if (first.from === first.to) {
      for (const e of group) {
        const ptTop: Point2D = { x: fb.x + fb.width * 0.35, y: fb.y };
        const ptEnd: Point2D = { x: fb.x + fb.width * 0.65, y: fb.y };
        routes.push({
          edgeIr: e,
          fromId: e.from,
          toId: e.to,
          fromBox: fb,
          toBox: tb,
          points: [
            ptTop,
            { x: fb.x + fb.width * 0.2, y: fb.y - 42 },
            { x: fb.x + fb.width * 0.8, y: fb.y - 42 },
            ptEnd
          ],
          arcOffset: 0
        });
      }
      continue;
    }

    const fc = rectCenter(fb);
    const tc = rectCenter(tb);
    const canonicalForward = first.from <= first.to;
    const dx = canonicalForward ? tc.x - fc.x : fc.x - tc.x;
    const dy = canonicalForward ? tc.y - fc.y : fc.y - tc.y;
    const len = Math.hypot(dx, dy) || 1;
    const refNormal: Point2D = { x: -dy / len, y: dx / len };

    const n = group.length;
    for (let i = 0; i < n; i++) {
      const e = group[i];
      const efb = entityBoxes.get(e.from);
      const etb = entityBoxes.get(e.to);
      if (!efb || !etb) continue;

      const efc = rectCenter(efb);
      const etc = rectCenter(etb);
      const centeredIdx = i - (n - 1) / 2;
      const maxShiftF = Math.min(efb.width, efb.height) * 0.28;
      const maxShiftT = Math.min(etb.width, etb.height) * 0.28;
      const shiftF = Math.max(-maxShiftF, Math.min(maxShiftF, centeredIdx * 16));
      const shiftT = Math.max(-maxShiftT, Math.min(maxShiftT, centeredIdx * 16));

      const fromBase = clampInsideRect(
        { x: efc.x + refNormal.x * shiftF, y: efc.y + refNormal.y * shiftF },
        efb,
        3
      );
      const toBase = clampInsideRect(
        { x: etc.x + refNormal.x * shiftT, y: etc.y + refNormal.y * shiftT },
        etb,
        3
      );

      routes.push({
        edgeIr: e,
        fromId: e.from,
        toId: e.to,
        fromBox: efb,
        toBox: etb,
        points: [
          clipRayToRect(fromBase, toBase, efb),
          clipRayToRect(toBase, fromBase, etb)
        ],
        arcOffset: centeredIdx * 42,
        refNormal
      });
    }
  }

  const singlePortOffsets = computeSingleEdgePortShifts(singleEdges, entityBoxes);
  for (const e of singleEdges) {
    const fb = entityBoxes.get(e.from);
    const tb = entityBoxes.get(e.to);
    if (!fb || !tb) continue;

    if (e.from === e.to) {
      routes.push({
        edgeIr: e,
        fromId: e.from,
        toId: e.to,
        fromBox: fb,
        toBox: tb,
        points: [
          { x: fb.x + fb.width * 0.35, y: fb.y },
          { x: fb.x + fb.width * 0.2, y: fb.y - 42 },
          { x: fb.x + fb.width * 0.8, y: fb.y - 42 },
          { x: fb.x + fb.width * 0.65, y: fb.y }
        ],
        arcOffset: 0
      });
      continue;
    }

    const fc = rectCenter(fb);
    const tc = rectCenter(tb);
    const portOff = singlePortOffsets.get(e.id);
    const fromBase = clampInsideRect(
      { x: fc.x + (portOff?.fromOffset.x ?? 0), y: fc.y + (portOff?.fromOffset.y ?? 0) },
      fb,
      3
    );
    const toBase = clampInsideRect(
      { x: tc.x + (portOff?.toOffset.x ?? 0), y: tc.y + (portOff?.toOffset.y ?? 0) },
      tb,
      3
    );

    const obstacles: BoxRect[] = [];
    for (const [pid, box] of personBoxes.entries()) {
      if (pid === e.from || pid === e.to) continue;
      obstacles.push(box);
    }

    const points = computeObstacleDetour(fromBase, toBase, fb, tb, obstacles);
    routes.push({
      edgeIr: e,
      fromId: e.from,
      toId: e.to,
      fromBox: fb,
      toBox: tb,
      points,
      arcOffset: 0
    });
  }

  return routes;
}

/**
 * 曲線・直線の実際の軌道上に他要素と重ならないエッジラベル位置を決定する
 */
function placeOrganicEdgeLabels(
  routes: PendingEdgeRoute[],
  personBoxes: BoxRect[],
  groups: PositionedGroup[]
): PositionedEdge[] {
  const placedLabels: BoxRect[] = [];
  const groupHeadingBoxes: BoxRect[] = groups.map((g) => ({
    x: g.x,
    y: g.y,
    width: g.width,
    height: 36
  }));

  // 先にすべての軌道サンプル点を事前計算し、他エッジ線との交差・近接ペナルティに利用
  const routeSplines = routes.map((r) => {
    const spline = buildRelationSpline(r.points, {
      curveStyle: 'organic',
      arcOffset: r.arcOffset,
      refNormal: r.refNormal
    });
    const curvePts: Point2D[] = [];
    for (let s = 1; s <= 15; s++) {
      curvePts.push(spline.sampleAt(s / 16));
    }
    return { route: r, spline, curvePts };
  });

  const tCandidates = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74];
  const nCandidates = [0, 14, -14, 24, -24];

  const out: PositionedEdge[] = [];

  for (let idx = 0; idx < routeSplines.length; idx++) {
    const { route, spline } = routeSplines[idx];
    const edgeIr = route.edgeIr;
    let positionedLabel: PositionedEdge['label'];
    let labelPlaced = false;

    if (edgeIr.label) {
      const sz = measureLabelSize(edgeIr.label, 12);
      let bestBox: BoxRect | undefined;
      let bestScore = Infinity;

      for (const t of tCandidates) {
        const anchorPt = spline.sampleAt(t);
        const dt = 0.03;
        const pPrev = spline.sampleAt(Math.max(0, t - dt));
        const pNext = spline.sampleAt(Math.min(1, t + dt));
        const tx = pNext.x - pPrev.x;
        const ty = pNext.y - pPrev.y;
        const tLen = Math.hypot(tx, ty) || 1;
        const nx = -ty / tLen;
        const ny = tx / tLen;

        for (const nOff of nCandidates) {
          const cx = anchorPt.x + nx * nOff;
          const cy = anchorPt.y + ny * nOff;
          const box: BoxRect = {
            x: cx - sz.width / 2,
            y: cy - sz.height / 2,
            width: sz.width,
            height: sz.height
          };

          let penalty = Math.abs(t - 0.5) * 4 + Math.abs(nOff) * 0.08;
          for (const pb of personBoxes) {
            const area = intersectionArea(box, inflateRect(pb, 6));
            if (area > 0) penalty += area * 120;
          }
          for (const lb of placedLabels) {
            const area = intersectionArea(box, inflateRect(lb, 6));
            if (area > 0) penalty += area * 90;
          }
          for (const gh of groupHeadingBoxes) {
            const area = intersectionArea(box, inflateRect(gh, 4));
            if (area > 0) penalty += area * 60;
          }
          // 他エッジ線上のサンプル点との交差・近接ペナルティ
          const infBox = inflateRect(box, 5);
          for (let j = 0; j < routeSplines.length; j++) {
            if (j === idx) continue;
            let hitCount = 0;
            for (const sp of routeSplines[j].curvePts) {
              if (
                sp.x >= infBox.x &&
                sp.x <= infBox.x + infBox.width &&
                sp.y >= infBox.y &&
                sp.y <= infBox.y + infBox.height
              ) {
                hitCount++;
              }
            }
            if (hitCount > 0) {
              penalty += 180 + hitCount * 40;
            }
          }

          if (penalty < bestScore) {
            bestScore = penalty;
            bestBox = box;
          }
        }
      }

      if (bestBox) {
        placedLabels.push(bestBox);
        positionedLabel = {
          text: edgeIr.label,
          x: bestBox.x,
          y: bestBox.y,
          width: bestBox.width,
          height: bestBox.height
        };
        labelPlaced = true;
      }
    }

    out.push({
      id: edgeIr.id,
      role: 'relation',
      from: edgeIr.from,
      to: edgeIr.to,
      arrow: edgeIr.arrow,
      edgeType: edgeIr.type,
      color: edgeIr.color,
      points: route.points,
      label: positionedLabel,
      curveStyle: 'organic',
      arcOffset: route.arcOffset,
      refNormal: route.refNormal,
      labelPlaced
    });
  }

  return out;
}

/**
 * 人物相関図 (relation) の 360° 全方位レイアウトを実行する（2段階 stress ＋ Pure TS 全方位ルーティング）
 */
export async function layoutRelationOrganic(
  elk: ElkInstance,
  ir: GraphIR,
  direction: DiagramDirection,
  padding = 24
): Promise<PositionedGraph> {
  const titleOffset = ir.metadata.title ? 28 : 0;

  if (ir.nodes.length === 0 && ir.groups.length === 0) {
    return {
      kind: 'relation',
      title: ir.metadata.title,
      theme: ir.metadata.theme ?? 'dark',
      direction,
      layoutMode: 'organic',
      width: 400,
      height: 240 + titleOffset,
      offsetY: titleOffset,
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

  const personMap = new Map(ir.nodes.map((n) => [n.id, n]));
  const personSizeMap = new Map<string, { width: number; height: number }>();
  for (const node of ir.nodes) {
    personSizeMap.set(node.id, measurePersonCardSize(node));
  }

  // 1. グループ内部レイアウト
  const groupedNodeIds = new Set<string>();
  const groupLayouts: GroupLayoutResult[] = [];
  for (const g of ir.groups) {
    groupLayouts.push(await layoutGroupMembers(elk, g, personMap, personSizeMap, ir.edges, groupedNodeIds));
  }

  const nodeToGroup = new Map<string, string>();
  for (const gl of groupLayouts) {
    for (const m of gl.members) {
      nodeToGroup.set(m.id, gl.group.id);
    }
  }

  // 2. ルート層マクロノードとマクロエッジ構築
  const macroItems: SizedRect[] = [];
  for (const gl of groupLayouts) {
    macroItems.push({
      id: `group_${gl.group.id}`,
      x: 0,
      y: 0,
      width: gl.width,
      height: gl.height
    });
  }
  for (const node of ir.nodes) {
    if (!groupedNodeIds.has(node.id)) {
      const sz = personSizeMap.get(node.id)!;
      macroItems.push({
        id: node.id,
        x: 0,
        y: 0,
        width: sz.width,
        height: sz.height
      });
    }
  }

  const macroPairList = ir.edges.map((e) => ({
    id: `macro_${e.id}`,
    source: nodeToGroup.has(e.from) ? `group_${nodeToGroup.get(e.from)}` : e.from,
    target: nodeToGroup.has(e.to) ? `group_${nodeToGroup.get(e.to)}` : e.to
  }));
  const macroEdges = dedupeUndirectedEdges(macroPairList);

  let rawMacros: SizedRect[];
  if (macroItems.length >= 2 && macroEdges.length > 0) {
    const avgDiag =
      macroItems.reduce((sum, m) => sum + Math.hypot(m.width, m.height), 0) / macroItems.length;
    const desired = Math.round(Math.max(195, avgDiag * 1.05));

    const macroGraph: ElkNode = {
      id: 'root',
      layoutOptions: {
        'elk.algorithm': 'stress',
        'elk.stress.desiredEdgeLength': String(desired),
        'elk.separateConnectedComponents': 'true',
        'elk.spacing.nodeNode': '48',
        'elk.padding': '[top=0,left=0,bottom=0,right=0]'
      },
      children: macroItems.map((m) => ({ id: m.id, width: m.width, height: m.height })),
      edges: macroEdges
    };

    const laidOut = await elk.layout(macroGraph);
    rawMacros = (laidOut.children ?? []).map((c) => ({
      id: c.id,
      x: c.x ?? 0,
      y: c.y ?? 0,
      width: c.width ?? 140,
      height: c.height ?? 60
    }));

    // 縦長に広がった場合は中心座標をX/Y転置し、横長画面・1ビューポートへ自然に収める
    if (rawMacros.length >= 2) {
      let bx0 = Infinity;
      let by0 = Infinity;
      let bx1 = -Infinity;
      let by1 = -Infinity;
      for (const m of rawMacros) {
        bx0 = Math.min(bx0, m.x);
        by0 = Math.min(by0, m.y);
        bx1 = Math.max(bx1, m.x + m.width);
        by1 = Math.max(by1, m.y + m.height);
      }
      const spanW = bx1 - bx0;
      const spanH = by1 - by0;
      if (spanH > spanW * 1.05) {
        rawMacros = rawMacros.map((m) => {
          const cx = m.x + m.width / 2;
          const cy = m.y + m.height / 2;
          return {
            ...m,
            x: cy - m.width / 2,
            y: cx - m.height / 2
          };
        });
      }
    }
  } else {
    rawMacros = layoutCompactGrid(macroItems, 48, 40).map((m) => ({
      id: m.id,
      x: m.x,
      y: m.y,
      width: m.width,
      height: m.height
    }));
  }

  // 矩形重なり解消（余白 48px 保証）＋ padding 適用
  const separatedMacros = resolveRectOverlaps(rawMacros, 48);
  const macroBoxes = new Map<string, BoxRect>();
  for (const m of separatedMacros) {
    macroBoxes.set(m.id, {
      x: m.x + padding,
      y: m.y + padding,
      width: m.width,
      height: m.height
    });
  }

  // 3. グループ内メンバー向き最適化
  const personBoxes = optimizeGroupOrientations(ir, groupLayouts, macroBoxes, nodeToGroup);

  const groups: PositionedGroup[] = groupLayouts.map((gl) => {
    const gp = macroBoxes.get(`group_${gl.group.id}`)!;
    return {
      id: gl.group.id,
      group: gl.group,
      x: gp.x,
      y: gp.y,
      width: gp.width,
      height: gp.height
    };
  });

  const nodes: PositionedPersonNode[] = ir.nodes.map((node) => {
    const pb = personBoxes.get(node.id) ?? {
      x: padding,
      y: padding,
      ...(personSizeMap.get(node.id) ?? { width: 126, height: 50 })
    };
    return {
      id: node.id,
      node,
      x: pb.x,
      y: pb.y,
      width: pb.width,
      height: pb.height
    };
  });

  // 人物・グループ両方への接続に対応したボックスマップ
  const entityBoxes = new Map<string, BoxRect>();
  for (const g of groups) {
    entityBoxes.set(g.id, { x: g.x, y: g.y, width: g.width, height: g.height });
  }
  for (const n of nodes) {
    entityBoxes.set(n.id, { x: n.x, y: n.y, width: n.width, height: n.height });
  }

  // 4. 全方位エッジルーティング ＋ 5. 衝突回避ラベル配置
  const routes = routeOrganicEdges(ir.edges, entityBoxes, personBoxes);
  const edges = placeOrganicEdgeLabels(
    routes,
    nodes.map((n) => ({ x: n.x, y: n.y, width: n.width, height: n.height })),
    groups
  );

  // 6. 共通吹き出し note の配置（人物カード＋エッジラベルを障害物として登録）
  const occupied: BoxRect[] = nodes.map((n) => ({ x: n.x, y: n.y, width: n.width, height: n.height }));
  for (const edge of edges) {
    if (edge.label) {
      occupied.push({
        x: edge.label.x,
        y: edge.label.y,
        width: edge.label.width,
        height: edge.label.height
      });
    }
  }

  const { notes } = layoutNotes(ir, entityBoxes, occupied, [], padding);

  // 7. 負座標や余白不足を防ぐため全体バウンディングボックスで正規化
  let minX = Infinity;
  let minY = Infinity;
  let maxX = 0;
  let maxY = 0;

  const trackBox = (b: BoxRect) => {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  };
  const trackPt = (p: Point2D) => {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  };

  for (const g of groups) trackBox(g);
  for (const n of nodes) trackBox(n);
  for (const e of edges) {
    for (const p of e.points) trackPt(p);
    if (e.label) trackBox(e.label);
  }
  for (const nt of notes) {
    trackBox(nt);
    if (nt.anchor) trackPt(nt.anchor);
  }

  const shiftX = Number.isFinite(minX) && minX < padding ? padding - minX : 0;
  const shiftY = Number.isFinite(minY) && minY < padding ? padding - minY : 0;

  if (shiftX > 0 || shiftY > 0) {
    for (const g of groups) {
      g.x += shiftX;
      g.y += shiftY;
    }
    for (const n of nodes) {
      n.x += shiftX;
      n.y += shiftY;
    }
    for (const e of edges) {
      for (const p of e.points) {
        p.x += shiftX;
        p.y += shiftY;
      }
      if (e.label) {
        e.label.x += shiftX;
        e.label.y += shiftY;
      }
    }
    for (const nt of notes) {
      nt.x += shiftX;
      nt.y += shiftY;
      if (nt.anchor) {
        nt.anchor.x += shiftX;
        nt.anchor.y += shiftY;
      }
    }
    maxX += shiftX;
    maxY += shiftY;
  }

  const contentWidth = Math.max(240, maxX + padding);
  const contentHeight = Math.max(160, maxY + padding) + titleOffset;

  return {
    kind: 'relation',
    title: ir.metadata.title,
    theme: ir.metadata.theme ?? 'dark',
    direction,
    layoutMode: 'organic',
    width: Math.ceil(contentWidth),
    height: Math.ceil(contentHeight),
    offsetY: titleOffset,
    groups,
    nodes,
    unionNodes: [],
    edges,
    rooms: [],
    windows: [],
    doors: [],
    items: [],
    notes
  };
}
