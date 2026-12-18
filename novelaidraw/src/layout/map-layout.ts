import { parseMapDistanceHours, resolveMapEdgeLength } from '../parser/map-distance';
import {
  computeGeoDistanceKm,
  EARTH_RADIUS_KM,
  formatGeoDistanceKm,
  projectGeoPoints,
  type ProjectedGeoResult
} from '../parser/map-geo';
import type {
  CompassPosition,
  DiagramDirection,
  GraphIR,
  MapAreaIR,
  MapFeaturePathIR,
  MapPlaceIR,
  Point2D,
  PositionedGraph,
  PositionedMap,
  PositionedMapArea,
  PositionedMapLine,
  PositionedMapPlace
} from '../types';
import { hasRubyOrBouten } from '../utils/novel-text';
import { layoutNotes, type BoxRect } from './note-layout';
import { resolveRectOverlaps } from './relation-organic-layout';
import { measureTextBlock } from './text-measure';

const COMPASS_VEC: Record<CompassPosition, [number, number]> = {
  N: [0, -1],
  NE: [Math.SQRT1_2, -Math.SQRT1_2],
  E: [1, 0],
  SE: [Math.SQRT1_2, Math.SQRT1_2],
  S: [0, 1],
  SW: [-Math.SQRT1_2, Math.SQRT1_2],
  W: [-1, 0],
  NW: [-Math.SQRT1_2, -Math.SQRT1_2],
  C: [0, 0]
};

const GOLDEN_ANGLE = (137.507764 * Math.PI) / 180;
const DIR_DEADZONE_RAD = Math.PI / 4; // ±45° 扇形内はペナルティなし

interface SimNode {
  id: string;
  isAreaVirtual: boolean;
  place?: MapPlaceIR;
  area?: MapAreaIR;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fx: number;
  fy: number;
  radius: number;
  boxW: number;
  boxH: number;
  areaIds: string[];
  order: number;
  /** 絶対位置（緯度経度）により座標が固定されているか */
  pinned: boolean;
}

interface SimEdge {
  a: string;
  b: string;
  targetLen: number;
  dir?: CompassPosition;
}

function normalizeAngleRad(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function placeRadius(size: MapPlaceIR['size']): number {
  if (size === 'large') return 22;
  if (size === 'small') return 14;
  return 18;
}

function measurePlaceBox(place: MapPlaceIR): { radius: number; width: number; height: number } {
  const radius = placeRadius(place.size);
  const fontSize = place.size === 'large' ? 14 : place.size === 'small' ? 11.5 : 13;
  const nameMetrics = measureTextBlock(place.name, fontSize);
  const roleMetrics = place.role ? measureTextBlock(place.role, 10) : undefined;
  const rubyExtra = hasRubyOrBouten(place.name) ? 8 : 0;
  const labelW = Math.max(nameMetrics.width, roleMetrics?.width ?? 0) + 12;
  const labelH = nameMetrics.height + rubyExtra + (roleMetrics ? roleMetrics.height + 3 : 0);
  return {
    radius,
    width: Math.max(radius * 2 + 12, labelW),
    height: radius * 2 + 8 + labelH
  };
}

/**
 * 凸包（Andrew's monotone chain）
 */
function convexHull(points: Point2D[]): Point2D[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length <= 2) return pts;
  const cross = (o: Point2D, a: Point2D, b: Point2D) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Point2D[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Point2D[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * 閉ポリゴンを滑らかな二次ベジェ閉曲線（SVG d属性）へ変換する
 */
function buildSmoothClosedPath(pts: Point2D[]): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) {
    const p = pts[0];
    return `M ${(p.x - 40).toFixed(1)} ${p.y.toFixed(1)} A 40 30 0 1 0 ${(p.x + 40).toFixed(1)} ${p.y.toFixed(1)} A 40 30 0 1 0 ${(p.x - 40).toFixed(1)} ${p.y.toFixed(1)} Z`;
  }
  const n = pts.length;
  const mid = (i: number) => {
    const a = pts[i % n];
    const b = pts[(i + 1) % n];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const start = mid(n - 1);
  const segs: string[] = [`M ${start.x.toFixed(1)} ${start.y.toFixed(1)}`];
  for (let i = 0; i < n; i++) {
    const ctrl = pts[i];
    const m = mid(i);
    segs.push(`Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${m.x.toFixed(1)} ${m.y.toFixed(1)}`);
  }
  segs.push('Z');
  return segs.join(' ');
}

/**
 * 点が多角形内部にあるか（レイキャスティング法）
 */
function pointInPolygon(pt: Point2D, poly: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * 複数点を通る滑らかな開曲線（二次ベジェ連結）と中点・サンプリング点列を生成
 */
function buildSmoothOpenCurve(pts: Point2D[]): {
  pathD: string;
  mid: Point2D;
  endAngle: number;
  samples: Point2D[];
} {
  if (pts.length === 0) {
    return { pathD: '', mid: { x: 0, y: 0 }, endAngle: 0, samples: [] };
  }
  if (pts.length === 1) {
    return {
      pathD: `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`,
      mid: pts[0],
      endAngle: 0,
      samples: [pts[0]]
    };
  }
  if (pts.length === 2) {
    const [a, b] = pts;
    const pathD = `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const endAngle = Math.atan2(b.y - a.y, b.x - a.x);
    const samples = samplePolyline(pts, 18);
    return { pathD, mid, endAngle, samples };
  }

  const segs: string[] = [`M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`];
  const dense: Point2D[] = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const ctrl = pts[i];
    const next = pts[i + 1];
    const end = i === pts.length - 2 ? next : { x: (ctrl.x + next.x) / 2, y: (ctrl.y + next.y) / 2 };
    const start = dense[dense.length - 1];
    segs.push(`Q ${ctrl.x.toFixed(1)} ${ctrl.y.toFixed(1)} ${end.x.toFixed(1)} ${end.y.toFixed(1)}`);
    for (let t = 0.25; t <= 1.001; t += 0.25) {
      const mt = 1 - t;
      dense.push({
        x: mt * mt * start.x + 2 * mt * t * ctrl.x + t * t * end.x,
        y: mt * mt * start.y + 2 * mt * t * ctrl.y + t * t * end.y
      });
    }
  }

  const midIdx = Math.floor(dense.length / 2);
  const mid = dense[midIdx] ?? pts[Math.floor(pts.length / 2)];
  const last = dense[dense.length - 1];
  const prev = dense[Math.max(0, dense.length - 2)];
  const endAngle = Math.atan2(last.y - prev.y, last.x - prev.x);

  return {
    pathD: segs.join(' '),
    mid,
    endAngle,
    samples: samplePolyline(dense, 18)
  };
}

function samplePolyline(pts: Point2D[], stepPx: number): Point2D[] {
  if (pts.length < 2) return pts;
  const out: Point2D[] = [];
  let accum = stepPx * 0.6;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 0.01) continue;
    let dist = accum;
    while (dist < segLen) {
      const t = dist / segLen;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      dist += stepPx;
    }
    accum = dist - segLen;
  }
  return out;
}

/**
 * 簡易地図（map）の決定論的レイアウトを実行し、PositionedGraph を返す
 */
export function layoutMapDiagram(
  ir: GraphIR,
  direction: DiagramDirection,
  padding: number
): PositionedGraph {
  const mapIr = ir.map!;
  const titleOffsetY = ir.metadata.title ? 46 : 0;

  // 1. シミュレーションノード構築（地点 + 経路接続されている空エリア）
  const simNodes: SimNode[] = [];
  const simNodeMap = new Map<string, SimNode>();
  const planetRadiusKm = mapIr.planetRadiusKm ?? EARTH_RADIUS_KM;

  const geoPlaces = mapIr.places.filter(
    (p): p is MapPlaceIR & { lat: number; lng: number } => p.lat !== undefined && p.lng !== undefined
  );
  const geoProj: ProjectedGeoResult | undefined =
    geoPlaces.length > 0 ? projectGeoPoints(geoPlaces, planetRadiusKm) : undefined;
  const hasGeoScale = geoPlaces.length >= 2 && geoProj !== undefined;

  mapIr.places.forEach((p, idx) => {
    const m = measurePlaceBox(p);
    const projPt = geoProj?.coords.get(p.id);
    const node: SimNode = {
      id: p.id,
      isAreaVirtual: false,
      place: p,
      x: projPt ? projPt.x : 0,
      y: projPt ? projPt.y : 0,
      vx: 0,
      vy: 0,
      fx: 0,
      fy: 0,
      radius: m.radius,
      boxW: m.width,
      boxH: m.height,
      areaIds: p.areaIds,
      order: idx,
      pinned: projPt !== undefined
    };
    simNodes.push(node);
    simNodeMap.set(node.id, node);
  });

  // 経路で参照されている空エリアを仮想ノード化
  const referencedInRoutes = new Set<string>();
  for (const r of mapIr.routes) {
    for (const nid of r.nodes) referencedInRoutes.add(nid);
  }
  const isolatedEmptyAreas: MapAreaIR[] = [];
  mapIr.areas.forEach((a, idx) => {
    if (a.placeIds.length > 0) return;
    if (referencedInRoutes.has(a.id)) {
      const node: SimNode = {
        id: a.id,
        isAreaVirtual: true,
        area: a,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        fx: 0,
        fy: 0,
        radius: 44,
        boxW: 110,
        boxH: 80,
        areaIds: [],
        order: mapIr.places.length + idx,
        pinned: false
      };
      simNodes.push(node);
      simNodeMap.set(node.id, node);
    } else {
      isolatedEmptyAreas.push(a);
    }
  });

  // 2. 経路をシミュレーション用エッジペアへ展開
  const simEdges: SimEdge[] = [];
  const adj = new Map<string, Array<{ to: string; len: number; dir?: CompassPosition; reverse: boolean }>>();
  for (const n of simNodes) adj.set(n.id, []);

  for (const r of mapIr.routes) {
    const totalSegs = Math.max(1, r.nodes.length - 1);
    let baseLen = resolveMapEdgeLength(r.distance);
    // 絶対位置2地点以上から実縮尺が求まっている場合、相対距離(徒歩換算km)を同じ縮尺へ連動（安全クランプ付き）
    if (hasGeoScale && geoProj && r.distance) {
      const hours = parseMapDistanceHours(r.distance);
      if (hours !== undefined) {
        const km = hours * 4;
        baseLen = Math.round(Math.max(85, Math.min(320, km * geoProj.pxPerKm)));
      }
    }
    const segLen = totalSegs > 1 ? Math.max(100, Math.round(baseLen * 0.85)) : baseLen;
    for (let i = 0; i < r.nodes.length - 1; i++) {
      const a = r.nodes[i];
      const b = r.nodes[i + 1];
      if (!simNodeMap.has(a) || !simNodeMap.has(b) || a === b) continue;
      simEdges.push({ a, b, targetLen: segLen, dir: r.dir });
      adj.get(a)!.push({ to: b, len: segLen, dir: r.dir, reverse: false });
      adj.get(b)!.push({ to: a, len: segLen, dir: r.dir, reverse: true });
    }
  }

  // 3. 連結成分に分割し、成分ごとに決定論的初期配置＋バネ＆±45°扇形方角バイアス緩和
  const visited = new Set<string>();
  const components: SimNode[][] = [];

  for (const n of simNodes) {
    if (visited.has(n.id)) continue;
    const comp: SimNode[] = [];
    const queue = [n];
    visited.add(n.id);
    while (queue.length > 0) {
      const cur = queue.shift()!;
      comp.push(cur);
      for (const edge of adj.get(cur.id) ?? []) {
        if (!visited.has(edge.to)) {
          visited.add(edge.to);
          const next = simNodeMap.get(edge.to);
          if (next) queue.push(next);
        }
      }
    }
    components.push(comp);
  }

  // 最大成分を先頭にする（同サイズは先頭宣言順）
  components.sort((a, b) => b.length - a.length || a[0].order - b[0].order);

  for (const comp of components) {
    const pinnedInComp = comp.filter((n) => n.pinned);
    if (comp.length === 1) {
      if (!comp[0].pinned) {
        comp[0].x = 0;
        comp[0].y = 0;
      }
      continue;
    }

    // 成分内の全ノードが絶対位置で固定されている場合はシミュレーション不要
    if (pinnedInComp.length === comp.length) {
      continue;
    }

    const compIds = new Set(comp.map((n) => n.id));
    const compEdges = simEdges.filter((e) => compIds.has(e.a) && compIds.has(e.b));

    // BFS 初期配置：絶対位置ノードがあればそれらを起点に、なければ次数最大ノードを原点に展開
    const placed = new Set<string>();
    const bfsQ: SimNode[] = [];
    if (pinnedInComp.length > 0) {
      for (const pn of pinnedInComp) {
        placed.add(pn.id);
        bfsQ.push(pn);
      }
    } else {
      const root = [...comp].sort(
        (a, b) => (adj.get(b.id)?.length ?? 0) - (adj.get(a.id)?.length ?? 0) || a.order - b.order
      )[0];
      root.x = 0;
      root.y = 0;
      placed.add(root.id);
      bfsQ.push(root);
    }
    let angleCursor = 0;

    while (bfsQ.length > 0) {
      const cur = bfsQ.shift()!;
      for (const edge of adj.get(cur.id) ?? []) {
        if (placed.has(edge.to)) continue;
        const target = simNodeMap.get(edge.to);
        if (!target) continue;
        let ux: number;
        let uy: number;
        if (edge.dir && edge.dir !== 'C') {
          const [dx, dy] = COMPASS_VEC[edge.dir];
          ux = edge.reverse ? -dx : dx;
          uy = edge.reverse ? -dy : dy;
        } else {
          const ang = angleCursor * GOLDEN_ANGLE - Math.PI / 4;
          angleCursor++;
          ux = Math.cos(ang);
          uy = Math.sin(ang);
        }
        target.x = cur.x + ux * edge.len;
        target.y = cur.y + uy * edge.len;
        placed.add(target.id);
        bfsQ.push(target);
      }
    }

    // 同一グループ内ペアを事前抽出
    const sameAreaPairs: Array<[SimNode, SimNode]> = [];
    for (let i = 0; i < comp.length; i++) {
      for (let j = i + 1; j < comp.length; j++) {
        if (comp[i].areaIds.some((aid) => comp[j].areaIds.includes(aid))) {
          sameAreaPairs.push([comp[i], comp[j]]);
        }
      }
    }

    // バネ＋±45°扇形方角バイアス反復緩和（完全決定論的）
    const steps = 480;
    for (let step = 0; step < steps; step++) {
      const cooling = 1 - (step / steps) * 0.55;
      for (const n of comp) {
        n.fx = 0;
        n.fy = 0;
      }

      // ノード間斥力
      for (let i = 0; i < comp.length; i++) {
        for (let j = i + 1; j < comp.length; j++) {
          const a = comp[i];
          const b = comp[j];
          let dx = b.x - a.x;
          let dy = b.y - a.y;
          let d = Math.hypot(dx, dy);
          if (d < 0.01) {
            // 同一点に重なった場合も決定論的オフセットで分離
            const ang = ((a.order + 1) * GOLDEN_ANGLE) % (Math.PI * 2);
            dx = Math.cos(ang);
            dy = Math.sin(ang);
            d = 1;
          }
          const minSep = (a.boxW + b.boxW) * 0.36 + 32;
          const clampedD = Math.max(24, d);
          let f = 6500 / (clampedD * clampedD);
          if (d < minSep) {
            f += (minSep - d) * 0.06;
          }
          const nx = dx / d;
          const ny = dy / d;
          a.fx -= nx * f;
          a.fy -= ny * f;
          b.fx += nx * f;
          b.fy += ny * f;
        }
      }

      // エッジバネ力 + ±45°扇形方角バイアス
      for (const e of compEdges) {
        const a = simNodeMap.get(e.a)!;
        const b = simNodeMap.get(e.b)!;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        const d = Math.max(1, Math.hypot(dx, dy));
        const ux = dx / d;
        const uy = dy / d;

        // 距離バネ力
        const springF = (d - e.targetLen) * 0.03;
        a.fx += ux * springF;
        a.fy += uy * springF;
        b.fx -= ux * springF;
        b.fy -= uy * springF;

        // ゆるい方角バイアス（±45°扇形内はペナルティ 0、外れた分だけ接線方向へ復元）
        if (e.dir && e.dir !== 'C') {
          const [dirX, dirY] = COMPASS_VEC[e.dir];
          const targetAngle = Math.atan2(dirY, dirX);
          const curAngle = Math.atan2(dy, dx);
          const diff = normalizeAngleRad(curAngle - targetAngle);
          const absDiff = Math.abs(diff);
          if (absDiff > DIR_DEADZONE_RAD) {
            const excess = absDiff - DIR_DEADZONE_RAD;
            // 目標角方向へ回転させる接線ベクトル
            const rotSign = diff > 0 ? -1 : 1;
            const tx = -uy * rotSign;
            const ty = ux * rotSign;
            const tangF = excess * 6.5;
            b.fx += tx * tangF;
            b.fy += ty * tangF;
            a.fx -= tx * tangF * 0.4;
            a.fy -= ty * tangF * 0.4;

            // 逆方向（120°超）のときは目標座標への弱い直接誘導も併用
            if (absDiff > (Math.PI * 2) / 3) {
              const goalX = a.x + dirX * e.targetLen;
              const goalY = a.y + dirY * e.targetLen;
              b.fx += (goalX - b.x) * 0.015;
              b.fy += (goalY - b.y) * 0.015;
            }
          }
        }
      }

      // 同一グループ凝集力（緩め）
      for (const [a, b] of sameAreaPairs) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 155) {
          const pull = (d - 155) * 0.005;
          a.fx += (dx / d) * pull;
          a.fy += (dy / d) * pull;
          b.fx -= (dx / d) * pull;
          b.fy -= (dy / d) * pull;
        }
      }

      // 積分＋減衰（絶対位置ピン留めノードは一切動かさない）
      for (const n of comp) {
        if (n.pinned) {
          n.vx = 0;
          n.vy = 0;
          continue;
        }
        n.vx = (n.vx + n.fx * cooling) * 0.78;
        n.vy = (n.vy + n.fy * cooling) * 0.78;
        const maxSpeed = 16 * cooling + 1.5;
        const speed = Math.hypot(n.vx, n.vy);
        if (speed > maxSpeed) {
          n.vx = (n.vx / speed) * maxSpeed;
          n.vy = (n.vy / speed) * maxSpeed;
        }
        n.x += n.vx;
        n.y += n.vy;
      }
    }
  }

  // 4. 複数連結成分・孤立地点を重ならないようパッキング
  // 絶対位置ノードを含む成分はジオメトリ維持のため動かさず、純粋な相対成分のみ空き領域へ配置
  if (components.length > 1) {
    const hasAnyPinned = simNodes.some((n) => n.pinned);
    const anchoredNodes = hasAnyPinned
      ? components.filter((c) => c.some((n) => n.pinned)).flat()
      : components[0];
    const floatingComps = hasAnyPinned
      ? components.filter((c) => c.every((n) => !n.pinned))
      : components.slice(1);

    if (floatingComps.length > 0 && anchoredNodes.length > 0) {
      const mainBounds = computeNodesBounds(anchoredNodes);
      let cursorX = mainBounds.maxX + 95;
      let cursorY = mainBounds.minY + 30;
      for (const comp of floatingComps) {
        const b = computeNodesBounds(comp);
        const w = b.maxX - b.minX;
        const h = b.maxY - b.minY;
        const dx = cursorX - b.minX;
        const dy = cursorY - b.minY;
        for (const n of comp) {
          n.x += dx;
          n.y += dy;
        }
        cursorY += Math.max(h, 90) + 52;
        if (cursorY > mainBounds.maxY + 60) {
          cursorY = mainBounds.minY + 30;
          cursorX += Math.max(w, 110) + 80;
        }
      }
    }
  }

  // 5. 地点ノード同士の最終重なり解消（ラベル含むバウンディングボックス基準）
  // 絶対位置ピン留めノードがある場合は pinned ノードを一切動かさず、相対ノードのみ押し出す
  if (simNodes.length > 1) {
    const hasAnyPinned = simNodes.some((n) => n.pinned);
    if (!hasAnyPinned) {
      const rects = simNodes.map((n) => ({
        id: n.id,
        x: n.x - n.boxW / 2,
        y: n.y - n.radius - 4,
        width: n.boxW,
        height: n.boxH
      }));
      const resolved = resolveRectOverlaps(rects, 20, 60);
      for (const r of resolved) {
        const node = simNodeMap.get(r.id);
        if (node) {
          node.x = r.x + r.width / 2;
          node.y = r.y + node.radius + 4;
        }
      }
    } else {
      resolveOverlapsKeepingPinned(simNodes, 20, 60);
    }
  }

  // 6. 孤立した独立エリア（空 group）の配置座標を決定
  const allNodeBounds = simNodes.length > 0
    ? computeNodesBounds(simNodes)
    : { minX: -120, minY: -80, maxX: 120, maxY: 80 };
  const areaAnchorMap = new Map<string, Point2D>();
  isolatedEmptyAreas.forEach((a, idx) => {
    const midX = (allNodeBounds.minX + allNodeBounds.maxX) / 2;
    const midY = (allNodeBounds.minY + allNodeBounds.maxY) / 2;
    if (a.dir && a.dir !== 'C') {
      const [ux, uy] = COMPASS_VEC[a.dir];
      const rx = (allNodeBounds.maxX - allNodeBounds.minX) / 2 + 105;
      const ry = (allNodeBounds.maxY - allNodeBounds.minY) / 2 + 85;
      areaAnchorMap.set(a.id, { x: midX + ux * rx, y: midY + uy * ry });
    } else {
      areaAnchorMap.set(a.id, {
        x: allNodeBounds.maxX + 105,
        y: allNodeBounds.minY + 60 + idx * 120
      });
    }
  });

  // 7. 面要素（PositionedMapArea）のポリゴン・滑らか閉曲線・地形スタンプ算出
  const rawAreas: PositionedMapArea[] = [];
  const areaCenterMap = new Map<string, Point2D>();
  const rawAreaPolys: Point2D[][] = [];

  for (const area of mapIr.areas) {
    const memberNodes = area.placeIds
      .map((pid) => simNodeMap.get(pid))
      .filter((n): n is SimNode => Boolean(n));

    let poly: Point2D[];
    let cx: number;
    let cy: number;

    if (memberNodes.length === 0) {
      const virtualNode = simNodeMap.get(area.id);
      const anchor = virtualNode ? { x: virtualNode.x, y: virtualNode.y } : (areaAnchorMap.get(area.id) ?? { x: 0, y: 0 });
      cx = anchor.x;
      cy = anchor.y;
      poly = buildOrganicOval(cx, cy, 78, 52, hashString(area.id));
    } else if (memberNodes.length === 1) {
      cx = memberNodes[0].x;
      cy = memberNodes[0].y + 8;
      poly = buildOrganicOval(cx, cy, 76, 56, hashString(area.id));
    } else if (memberNodes.length === 2) {
      const [n1, n2] = memberNodes;
      cx = (n1.x + n2.x) / 2;
      cy = (n1.y + n2.y) / 2;
      const dx = n2.x - n1.x;
      const dy = n2.y - n1.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      const ux = dx / d;
      const uy = dy / d;
      const nx = -uy;
      const ny = ux;
      const pad = 62;
      poly = [
        { x: n1.x - ux * pad, y: n1.y - uy * pad },
        { x: n1.x + nx * pad, y: n1.y + ny * pad },
        { x: n2.x + nx * pad, y: n2.y + ny * pad },
        { x: n2.x + ux * pad, y: n2.y + uy * pad },
        { x: n2.x - nx * pad, y: n2.y - ny * pad },
        { x: n1.x - nx * pad, y: n1.y - ny * pad }
      ];
    } else {
      cx = memberNodes.reduce((s, n) => s + n.x, 0) / memberNodes.length;
      cy = memberNodes.reduce((s, n) => s + n.y, 0) / memberNodes.length;
      const expanded: Point2D[] = [];
      for (const n of memberNodes) {
        const dx = n.x - cx;
        const dy = n.y - cy;
        const d = Math.max(1, Math.hypot(dx, dy));
        const pad = 66;
        expanded.push({ x: n.x + (dx / d) * pad, y: n.y + (dy / d) * pad });
        // 側面の丸みを確保するため左右にも少し展開点を追加
        const nx = -dy / d;
        const ny = dx / d;
        expanded.push({ x: n.x + nx * 52, y: n.y + ny * 52 });
        expanded.push({ x: n.x - nx * 52, y: n.y - ny * 52 });
      }
      poly = convexHull(expanded);
    }

    const minY = Math.min(...poly.map((p) => p.y));
    const maxY = Math.max(...poly.map((p) => p.y));
    const minX = Math.min(...poly.map((p) => p.x));
    const maxX = Math.max(...poly.map((p) => p.x));
    const labelY = memberNodes.length === 0 ? cy + 5 : minY + 24;

    // 地形シンボル散布（決定論的・地点アイコンを避ける）
    const stamps: Array<{ x: number; y: number; scale: number }> = [];
    if (area.terrain !== 'default' && area.terrain !== 'territory' && area.terrain !== 'plain') {
      const seed = hashString(area.id);
      const step = 44;
      let idx = 0;
      for (let gx = minX + 24; gx <= maxX - 24; gx += step) {
        for (let gy = minY + 34; gy <= maxY - 22; gy += step) {
          const jx = (((seed + idx * 37) % 19) - 9) * 1.2;
          const jy = (((seed + idx * 53) % 19) - 9) * 1.2;
          idx++;
          const pt = { x: gx + jx, y: gy + jy };
          if (!pointInPolygon(pt, poly)) continue;
          const tooCloseToNode = simNodes.some((n) => Math.hypot(n.x - pt.x, n.y - pt.y) < n.radius + 26);
          if (tooCloseToNode) continue;
          const tooCloseToLabel = Math.hypot(cx - pt.x, labelY - pt.y) < 34;
          if (tooCloseToLabel) continue;
          stamps.push({ x: pt.x, y: pt.y, scale: 0.85 + ((seed + idx) % 4) * 0.08 });
          if (stamps.length >= 9) break;
        }
        if (stamps.length >= 9) break;
      }
    }

    areaCenterMap.set(area.id, { x: cx, y: cy });
    rawAreaPolys.push(poly);
    rawAreas.push({
      id: area.id,
      area,
      pathD: buildSmoothClosedPath(poly),
      labelX: cx,
      labelY,
      cx,
      cy,
      stamps
    });
  }

  // 8. 全体バウンディングボックスを算出して独立 path 用の外縁参照範囲を確定
  let rawMinX = Infinity;
  let rawMinY = Infinity;
  let rawMaxX = -Infinity;
  let rawMaxY = -Infinity;
  for (const n of simNodes) {
    rawMinX = Math.min(rawMinX, n.x - n.boxW / 2 - 20);
    rawMaxX = Math.max(rawMaxX, n.x + n.boxW / 2 + 20);
    rawMinY = Math.min(rawMinY, n.y - n.radius - 24);
    rawMaxY = Math.max(rawMaxY, n.y + n.boxH - n.radius + 20);
  }
  for (const poly of rawAreaPolys) {
    for (const p of poly) {
      rawMinX = Math.min(rawMinX, p.x - 16);
      rawMaxX = Math.max(rawMaxX, p.x + 16);
      rawMinY = Math.min(rawMinY, p.y - 16);
      rawMaxY = Math.max(rawMaxY, p.y + 16);
    }
  }
  if (!Number.isFinite(rawMinX)) {
    rawMinX = -160;
    rawMaxX = 160;
    rawMinY = -120;
    rawMaxY = 120;
  }

  const getTargetPoint = (id: string): Point2D | undefined => {
    const n = simNodeMap.get(id);
    if (n) return { x: n.x, y: n.y };
    return areaCenterMap.get(id);
  };

  // 9. 線状要素（routes + featurePaths）の制御点・曲線生成
  const rawLines: PositionedMapLine[] = [];

  // 同一ペアの重複経路に曲率オフセットを振る
  const pairCount = new Map<string, number>();
  const pairSeen = new Map<string, number>();
  for (const r of mapIr.routes) {
    if (r.nodes.length === 2) {
      const key = [r.nodes[0], r.nodes[1]].sort().join('::');
      pairCount.set(key, (pairCount.get(key) ?? 0) + 1);
    }
  }

  for (const r of mapIr.routes) {
    const pts = r.nodes.map(getTargetPoint).filter((p): p is Point2D => Boolean(p));
    if (pts.length < 2) continue;

    let controlPts = pts;
    if (pts.length === 2) {
      const [a, b] = pts;
      const key = [r.nodes[0], r.nodes[1]].sort().join('::');
      const total = pairCount.get(key) ?? 1;
      const idx = pairSeen.get(key) ?? 0;
      pairSeen.set(key, idx + 1);

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;

      const isCurvy = r.kind === 'river' || r.kind === 'sea' || r.kind === 'coast' || total > 1;
      if (isCurvy) {
        const sign = idx % 2 === 0 ? 1 : -1;
        const mag = total > 1 ? 0.16 * (Math.floor(idx / 2) + 1) : 0.16;
        const qx = mx - dy * mag * sign;
        const qy = my + dx * mag * sign;
        controlPts = [a, { x: qx, y: qy }, b];
      }
    }

    const curve = buildSmoothOpenCurve(controlPts);
    // 表示優先順位: label > distance > 両端(全経由点)が絶対位置のときの自動計算距離
    let autoGeoLabel: string | undefined;
    if (!r.label && !r.distance) {
      const geoCoords: Array<{ lat: number; lng: number }> = [];
      let allHaveGeo = true;
      for (const nid of r.nodes) {
        const pl = simNodeMap.get(nid)?.place;
        if (pl && pl.lat !== undefined && pl.lng !== undefined) {
          geoCoords.push({ lat: pl.lat, lng: pl.lng });
        } else {
          allHaveGeo = false;
          break;
        }
      }
      if (allHaveGeo && geoCoords.length >= 2) {
        let totalKm = 0;
        for (let i = 0; i < geoCoords.length - 1; i++) {
          totalKm += computeGeoDistanceKm(geoCoords[i], geoCoords[i + 1], planetRadiusKm);
        }
        autoGeoLabel = formatGeoDistanceKm(totalKm);
      }
    }
    const displayLabel = r.label ?? r.distance ?? autoGeoLabel;

    // 矢印先端を相手マーカー円の外縁まで少し手前に引く
    let arrowEnd: { x: number; y: number; angle: number } | undefined;
    if (r.directed) {
      const lastNodeId = r.nodes[r.nodes.length - 1];
      const lastNode = simNodeMap.get(lastNodeId);
      const shrink = (lastNode?.radius ?? 18) + 4;
      const endPt = controlPts[controlPts.length - 1];
      arrowEnd = {
        x: endPt.x - Math.cos(curve.endAngle) * shrink,
        y: endPt.y - Math.sin(curve.endAngle) * shrink,
        angle: curve.endAngle
      };
    }

    rawLines.push({
      id: r.id,
      kind: r.kind,
      pathD: curve.pathD,
      directed: r.directed,
      arrow: r.arrow,
      arrowEnd,
      label: displayLabel,
      labelX: curve.mid.x,
      labelY: curve.mid.y,
      color: r.color,
      samplePoints: curve.samples
    });
  }

  // 独立 path 宣言（始点・終点ランドマークなし：隙間を縫う川・国境・山脈・海岸線）
  for (const fp of mapIr.featurePaths) {
    const pts = buildFeaturePathPoints(fp, getTargetPoint, {
      minX: rawMinX,
      maxX: rawMaxX,
      minY: rawMinY,
      maxY: rawMaxY
    });
    if (pts.length < 2) continue;
    const curve = buildSmoothOpenCurve(pts);
    rawLines.push({
      id: fp.id,
      kind: fp.kind,
      pathD: curve.pathD,
      label: fp.label,
      labelX: curve.mid.x,
      labelY: curve.mid.y,
      color: fp.color,
      isFeaturePath: true,
      samplePoints: curve.samples
    });
    for (const p of pts) {
      rawMinX = Math.min(rawMinX, p.x - 16);
      rawMaxX = Math.max(rawMaxX, p.x + 16);
      rawMinY = Math.min(rawMinY, p.y - 16);
      rawMaxY = Math.max(rawMaxY, p.y + 16);
    }
  }

  // 10. キャンバス座標系への平行移動（コンパス・縮尺注記/スケールバーの余白も確保）
  const extraRight = mapIr.showCompass ? 64 : 16;
  const extraBottom = mapIr.scaleNote || hasGeoScale ? 40 : 16;
  const shiftX = padding + 24 - rawMinX;
  const shiftY = padding + 20 - rawMinY;

  const places: PositionedMapPlace[] = [];
  const targetBoxes = new Map<string, BoxRect>();
  const occupiedBoxes: BoxRect[] = [];

  for (const n of simNodes) {
    if (n.isAreaVirtual || !n.place) continue;
    const cx = n.x + shiftX;
    const cy = n.y + shiftY;
    const box: BoxRect = {
      x: cx - n.boxW / 2,
      y: cy - n.radius - 4,
      width: n.boxW,
      height: n.boxH
    };
    places.push({
      id: n.id,
      place: n.place,
      cx,
      cy,
      radius: n.radius,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height
    });
    targetBoxes.set(n.id, box);
    occupiedBoxes.push(box);
  }

  // 面要素と線状要素の座標も平行移動
  const areas: PositionedMapArea[] = rawAreas.map((a, i) => {
    const shiftedPoly = rawAreaPolys[i].map((p) => ({ x: p.x + shiftX, y: p.y + shiftY }));
    const box: BoxRect = {
      x: Math.min(...shiftedPoly.map((p) => p.x)),
      y: Math.min(...shiftedPoly.map((p) => p.y)),
      width: Math.max(...shiftedPoly.map((p) => p.x)) - Math.min(...shiftedPoly.map((p) => p.x)),
      height: Math.max(...shiftedPoly.map((p) => p.y)) - Math.min(...shiftedPoly.map((p) => p.y))
    };
    if (!targetBoxes.has(a.id)) targetBoxes.set(a.id, box);
    return {
      ...a,
      pathD: buildSmoothClosedPath(shiftedPoly),
      labelX: a.labelX + shiftX,
      labelY: a.labelY + shiftY,
      cx: a.cx + shiftX,
      cy: a.cy + shiftY,
      stamps: a.stamps.map((st) => ({ ...st, x: st.x + shiftX, y: st.y + shiftY }))
    };
  });

  const lines: PositionedMapLine[] = rawLines.map((ln) => ({
    ...ln,
    pathD: shiftSvgPath(ln.pathD, shiftX, shiftY),
    labelX: ln.labelX + shiftX,
    labelY: ln.labelY + shiftY,
    arrowEnd: ln.arrowEnd
      ? { x: ln.arrowEnd.x + shiftX, y: ln.arrowEnd.y + shiftY, angle: ln.arrowEnd.angle }
      : undefined,
    samplePoints: ln.samplePoints?.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY }))
  }));

  // 線ラベルが地点マーカー・エリア名・他の線ラベルと重なる場合は曲線上の空き位置へ自動退避
  const labelObstacles: BoxRect[] = [
    ...occupiedBoxes,
    ...areas.map((a) => ({ x: a.labelX - 42, y: a.labelY - 12, width: 84, height: 22 }))
  ];
  for (const ln of lines) {
    if (!ln.label || ln.label.trim().length === 0) continue;
    const m = measureTextBlock(ln.label, 11);
    const pw = Math.max(36, m.width + 14);
    const ph = Math.max(20, m.height + 6);
    const candidates: Point2D[] = [{ x: ln.labelX, y: ln.labelY }];
    if (ln.samplePoints && ln.samplePoints.length >= 3) {
      const n = ln.samplePoints.length;
      for (const frac of [0.32, 0.68, 0.22, 0.78, 0.42, 0.58]) {
        const pt = ln.samplePoints[Math.max(0, Math.min(n - 1, Math.floor(n * frac)))];
        if (pt) candidates.push(pt);
      }
    }
    candidates.push(
      { x: ln.labelX, y: ln.labelY - 26 },
      { x: ln.labelX, y: ln.labelY + 26 },
      { x: ln.labelX + 38, y: ln.labelY },
      { x: ln.labelX - 38, y: ln.labelY },
      { x: ln.labelX + 42, y: ln.labelY - 22 },
      { x: ln.labelX - 42, y: ln.labelY + 22 },
      { x: ln.labelX + 52, y: ln.labelY + 14 },
      { x: ln.labelX - 52, y: ln.labelY - 14 }
    );
    const overlapsAny = (cx: number, cy: number) => {
      const box: BoxRect = { x: cx - pw / 2, y: cy - ph / 2, width: pw, height: ph };
      return labelObstacles.some(
        (o) =>
          !(
            box.x + box.width + 4 <= o.x ||
            o.x + o.width + 4 <= box.x ||
            box.y + box.height + 4 <= o.y ||
            o.y + o.height + 4 <= box.y
          )
      );
    };
    const chosen = candidates.find((c) => !overlapsAny(c.x, c.y)) ?? candidates[0];
    ln.labelX = chosen.x;
    ln.labelY = chosen.y;
    labelObstacles.push({ x: chosen.x - pw / 2, y: chosen.y - ph / 2, width: pw, height: ph });
  }

  // 11. 吹き出し（note for）の衝突回避配置
  const contentWidth = Math.max(360, rawMaxX - rawMinX + 48 + extraRight);
  const contentHeight = Math.max(260, rawMaxY - rawMinY + 40 + extraBottom);
  const { notes, maxWidth: noteMaxW, maxHeight: noteMaxH } = layoutNotes(
    ir,
    targetBoxes,
    occupiedBoxes,
    [],
    padding
  );

  const finalMaxX = Math.max(padding + contentWidth, noteMaxW);
  const finalMaxY = Math.max(padding + contentHeight, noteMaxH);

  const positionedMap: PositionedMap = {
    places,
    areas,
    lines,
    showCompass: mapIr.showCompass,
    scaleNote: mapIr.scaleNote,
    geoMeta: geoProj
      ? {
          centerLat: geoProj.centerLat,
          centerLng: geoProj.centerLng,
          pxPerKm: geoProj.pxPerKm,
          scaleBarKm: hasGeoScale ? geoProj.scaleBarKm : undefined,
          scaleBarPx: hasGeoScale ? geoProj.scaleBarPx : undefined
        }
      : undefined
  };

  return {
    kind: 'map',
    title: ir.metadata.title,
    theme: ir.metadata.theme ?? 'dark',
    direction,
    width: Math.ceil(finalMaxX),
    height: Math.ceil(finalMaxY + titleOffsetY),
    offsetY: titleOffsetY,
    groups: [],
    nodes: [],
    unionNodes: [],
    edges: [],
    rooms: [],
    windows: [],
    doors: [],
    items: [],
    notes,
    map: positionedMap,
    showCompass: mapIr.showCompass
  };
}

function resolveOverlapsKeepingPinned(nodes: SimNode[], gap: number, maxIter: number): void {
  for (let iter = 0; iter < maxIter; iter++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        if (a.pinned && b.pinned) continue;
        const acx = a.x;
        const acy = a.y - a.radius - 4 + a.boxH / 2;
        const bcx = b.x;
        const bcy = b.y - b.radius - 4 + b.boxH / 2;
        const dx = bcx - acx;
        const dy = bcy - acy;
        const minDx = (a.boxW + b.boxW) / 2 + gap;
        const minDy = (a.boxH + b.boxH) / 2 + gap;
        const overlapX = minDx - Math.abs(dx);
        const overlapY = minDy - Math.abs(dy);
        if (overlapX <= 0 || overlapY <= 0) continue;

        let pushX = 0;
        let pushY = 0;
        if (overlapX < overlapY) {
          pushX = (dx >= 0 ? 1 : -1) * (overlapX + 1);
        } else {
          pushY = (dy >= 0 ? 1 : -1) * (overlapY + 1);
        }
        if (a.pinned && !b.pinned) {
          b.x += pushX;
          b.y += pushY;
        } else if (!a.pinned && b.pinned) {
          a.x -= pushX;
          a.y -= pushY;
        } else {
          a.x -= pushX / 2;
          a.y -= pushY / 2;
          b.x += pushX / 2;
          b.y += pushY / 2;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }
}

function computeNodesBounds(nodes: SimNode[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of nodes) {
    minX = Math.min(minX, n.x - n.boxW / 2);
    maxX = Math.max(maxX, n.x + n.boxW / 2);
    minY = Math.min(minY, n.y - n.radius);
    maxY = Math.max(maxY, n.y + n.boxH - n.radius);
  }
  return { minX, minY, maxX, maxY };
}

function buildOrganicOval(cx: number, cy: number, rx: number, ry: number, seed: number): Point2D[] {
  const pts: Point2D[] = [];
  const count = 8;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2;
    const wobble = 0.88 + (((seed + i * 29) % 25) / 100);
    pts.push({
      x: cx + Math.cos(ang) * rx * wobble,
      y: cy + Math.sin(ang) * ry * wobble
    });
  }
  return pts;
}

function buildFeaturePathPoints(
  fp: MapFeaturePathIR,
  getTargetPoint: (id: string) => Point2D | undefined,
  bounds: { minX: number; maxX: number; minY: number; maxY: number }
): Point2D[] {
  const seed = hashString(fp.id);
  const w = Math.max(200, bounds.maxX - bounds.minX);
  const h = Math.max(160, bounds.maxY - bounds.minY);
  const span = Math.hypot(w, h) * 0.42;

  // 1. between: "A, B" — 2地点・2エリアの中点を通り直交方向へうねって抜ける
  if (fp.between) {
    const p1 = getTargetPoint(fp.between[0]);
    const p2 = getTargetPoint(fp.between[1]);
    if (p1 && p2) {
      const mx = (p1.x + p2.x) / 2;
      const my = (p1.y + p2.y) / 2;
      let ux: number;
      let uy: number;
      if (fp.dir && fp.dir !== 'C') {
        [ux, uy] = COMPASS_VEC[fp.dir];
      } else {
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const d = Math.max(1, Math.hypot(dx, dy));
        ux = -dy / d;
        uy = dx / d;
      }
      const nx = -uy;
      const ny = ux;
      const wave = 22;
      return [
        { x: mx - ux * span + nx * wave * 0.7, y: my - uy * span + ny * wave * 0.7 },
        { x: mx - ux * (span * 0.45) - nx * wave, y: my - uy * (span * 0.45) - ny * wave },
        { x: mx, y: my },
        { x: mx + ux * (span * 0.45) + nx * wave, y: my + uy * (span * 0.45) + ny * wave },
        { x: mx + ux * span - nx * wave * 0.6, y: my + uy * span - ny * wave * 0.6 }
      ];
    }
  }

  // 2. via: "A, B, ..." — 指定地点の脇をオフセットしつつ滑らかに縫い、両端を外へ延長
  if (fp.via && fp.via.length > 0) {
    const rawPts = fp.via.map(getTargetPoint).filter((p): p is Point2D => Boolean(p));
    if (rawPts.length >= 2) {
      const side = seed % 2 === 0 ? 1 : -1;
      const offsetDist = 36;
      const offsetPts: Point2D[] = rawPts.map((pt, i) => {
        const prev = rawPts[Math.max(0, i - 1)];
        const next = rawPts[Math.min(rawPts.length - 1, i + 1)];
        const dx = next.x - prev.x;
        const dy = next.y - prev.y;
        const d = Math.max(1, Math.hypot(dx, dy));
        const nx = (-dy / d) * side;
        const ny = (dx / d) * side;
        return { x: pt.x + nx * offsetDist, y: pt.y + ny * offsetDist };
      });
      // 始点・終点を少し外へ延長
      const first = offsetPts[0];
      const second = offsetPts[1];
      const fdx = first.x - second.x;
      const fdy = first.y - second.y;
      const fd = Math.max(1, Math.hypot(fdx, fdy));
      const last = offsetPts[offsetPts.length - 1];
      const prevLast = offsetPts[offsetPts.length - 2];
      const ldx = last.x - prevLast.x;
      const ldy = last.y - prevLast.y;
      const ld = Math.max(1, Math.hypot(ldx, ldy));
      return [
        { x: first.x + (fdx / fd) * 48, y: first.y + (fdy / fd) * 48 },
        ...offsetPts,
        { x: last.x + (ldx / ld) * 48, y: last.y + (ldy / ld) * 48 }
      ];
    }
  }

  // 3. at: N | S | E | W — 地図の外縁に沿って走る
  const side = fp.at ?? 'N';
  const margin = 24;
  if (side === 'N' || side === 'S') {
    const yBase = side === 'N' ? bounds.minY - margin : bounds.maxY + margin;
    const x0 = bounds.minX;
    const x1 = bounds.maxX;
    return [
      { x: x0, y: yBase + 8 },
      { x: x0 + (x1 - x0) * 0.28, y: yBase - 12 },
      { x: x0 + (x1 - x0) * 0.55, y: yBase + 10 },
      { x: x0 + (x1 - x0) * 0.8, y: yBase - 9 },
      { x: x1, y: yBase + 6 }
    ];
  }
  const xBase = side === 'W' ? bounds.minX - margin : bounds.maxX + margin;
  const y0 = bounds.minY;
  const y1 = bounds.maxY;
  return [
    { x: xBase + 8, y: y0 },
    { x: xBase - 12, y: y0 + (y1 - y0) * 0.3 },
    { x: xBase + 10, y: y0 + (y1 - y0) * 0.6 },
    { x: xBase - 8, y: y0 + (y1 - y0) * 0.85 },
    { x: xBase + 6, y: y1 }
  ];
}

function shiftSvgPath(d: string, dx: number, dy: number): string {
  // M x y / L x y / Q cx cy x y のペア座標を平行移動する
  return d.replace(/([MLQ])\s*([-\d.]+)\s+([-\d.]+)(?:\s+([-\d.]+)\s+([-\d.]+))?/g, (_, cmd, x1, y1, x2, y2) => {
    const nx1 = (Number(x1) + dx).toFixed(1);
    const ny1 = (Number(y1) + dy).toFixed(1);
    if (x2 !== undefined && y2 !== undefined) {
      const nx2 = (Number(x2) + dx).toFixed(1);
      const ny2 = (Number(y2) + dy).toFixed(1);
      return `${cmd} ${nx1} ${ny1} ${nx2} ${ny2}`;
    }
    return `${cmd} ${nx1} ${ny1}`;
  });
}
