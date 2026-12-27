import type {
  CardinalDirection,
  CompassPosition,
  DiagramDirection,
  FloorAlignMode,
  FloorConnectionIR,
  FloorCorridorRoute,
  FloorDirection,
  FloorItemIR,
  FloorRoomIR,
  GraphIR,
  Point2D,
  PositionedEdge,
  PositionedFloorCorridor,
  PositionedFloorDoor,
  PositionedFloorItem,
  PositionedFloorWindow,
  PositionedGraph,
  PositionedPersonNode,
  PositionedRoom
} from '../types';
import { createDiagnostic, NovelaidrawError } from '../parser/error-formatter';
import { hasRubyOrBouten } from '../utils/novel-text';
import { layoutNotes, type BoxRect } from './note-layout';
import { measureTextBlock } from './text-measure';

const CELL_W = 180;
const CELL_H = 142;
/** 0.5 グリッド単位のサブセル寸法（整数指定時は2倍＝従来と完全同一サイズ） */
const HALF_CELL_W = CELL_W / 2;
const HALF_CELL_H = CELL_H / 2;

function toHalfGrid(units: number): number {
  return Math.max(1, Math.round(units * 2));
}

function boxesOverlap(a: BoxRect, b: BoxRect, margin = 4): boolean {
  return !(
    a.x + a.width + margin <= b.x ||
    b.x + b.width + margin <= a.x ||
    a.y + a.height + margin <= b.y ||
    b.y + b.height + margin <= a.y
  );
}

interface GridRect {
  gx: number;
  gy: number;
  gw: number;
  gh: number;
}

function gridOverlaps(a: GridRect, b: GridRect): boolean {
  return !(
    a.gx + a.gw <= b.gx ||
    b.gx + b.gw <= a.gx ||
    a.gy + a.gh <= b.gy ||
    b.gy + b.gh <= a.gy
  );
}

function oppositeDir(dir: CardinalDirection): CardinalDirection {
  switch (dir) {
    case 'N': return 'S';
    case 'S': return 'N';
    case 'E': return 'W';
    case 'W': return 'E';
  }
}

const FLOOR_DIR_ANGLES: Record<FloorDirection, number> = {
  N: -90,
  NNE: -67.5,
  NE: -45,
  ENE: -22.5,
  E: 0,
  ESE: 22.5,
  SE: 45,
  SSE: 67.5,
  S: 90,
  SSW: 112.5,
  SW: 135,
  WSW: 157.5,
  W: 180,
  WNW: -157.5,
  NW: -135,
  NNW: -112.5
};

const OPPOSITE_FLOOR_DIR: Record<FloorDirection, FloorDirection> = {
  N: 'S', NNE: 'SSW', NE: 'SW', ENE: 'WSW',
  E: 'W', ESE: 'WNW', SE: 'NW', SSE: 'NNW',
  S: 'N', SSW: 'NNE', SW: 'NE', WSW: 'ENE',
  W: 'E', WNW: 'ESE', NW: 'SE', NNW: 'SSE'
};

const INTERMEDIATE_16_DIRS = new Set<FloorDirection>([
  'NNE', 'ENE', 'ESE', 'SSE', 'SSW', 'WSW', 'WNW', 'NNW'
]);

function oppositeFloorDir(dir: FloorDirection): FloorDirection {
  return OPPOSITE_FLOOR_DIR[dir];
}

function floorDirToAngleDeg(dir: FloorDirection): number {
  return FLOOR_DIR_ANGLES[dir];
}

function floorDirToCardinal(dir: FloorDirection): CardinalDirection {
  const deg = FLOOR_DIR_ANGLES[dir];
  if (deg >= -45 && deg < 45) return 'E';
  if (deg >= 45 && deg < 135) return 'S';
  if (deg >= -135 && deg < -45) return 'N';
  return 'W';
}

function sectorHalfWidthDeg(dir: FloorDirection): number {
  return INTERMEDIATE_16_DIRS.has(dir) ? 22.5 : 45;
}

/**
 * 間取り図の distance 指定（グリッド単位数値 / 定性表現 / 物理距離）を px 単位の廊下長へ換算する
 * 省略時・"0" は 0px（壁密着）
 */
function parseFloorCorridorDistancePx(raw?: string, defaultRaw?: string): number {
  const text = (raw ?? defaultRaw)?.trim();
  if (!text) return 0;
  const lower = text.toLowerCase();
  if (lower === '0' || lower === 'none' || lower === 'なし' || lower === '密着') return 0;

  // 純数値（グリッド単位: 1 = 120px, 0.5 = 60px）
  if (/^[0-9]+(?:\.[0-9]+)?$/.test(text)) {
    const val = Number(text);
    return Number.isFinite(val) && val > 0 ? Math.min(360, Math.round(val * 120)) : 0;
  }

  // 定性表現
  if (['すぐ近く', 'ごく短い', '極短', 'short'].includes(lower)) return 64;
  if (['短い', '近い', 'near', 'close'].includes(lower)) return 72;
  if (['普通', '中', 'medium', 'normal'].includes(lower)) return 112;
  if (['長い', '遠い', 'long', 'far'].includes(lower)) return 180;
  if (['とても長い', 'かなり長い', 'はるか遠く', 'very long'].includes(lower)) return 240;

  // 物理距離（m / 歩 / km 等）
  const numMatch = text.match(/([0-9]+(?:\.[0-9]+)?)/);
  if (numMatch) {
    const n = Number(numMatch[1]);
    if (Number.isFinite(n) && n > 0) {
      const meters = /km|キロ/i.test(text) ? n * 1000 : /歩/.test(text) ? n * 0.7 : n;
      const px = Math.round(52 + Math.log10(Math.max(1, meters)) * 70);
      return Math.max(56, Math.min(280, px));
    }
  }
  return 96;
}

/**
 * 部屋の指定方向側外壁ポート座標と外向き単位法線ベクトルを求める
 */
function getRoomWallPort(
  room: PositionedRoom,
  toward: Point2D
): { pt: Point2D; normal: Point2D } {
  const cx = room.cx ?? (room.x + room.width / 2);
  const cy = room.cy ?? (room.y + room.height / 2);
  const dx = toward.x - cx;
  const dy = toward.y - cy;
  const len = Math.hypot(dx, dy) || 1;

  if (room.shape === 'circle' && room.radius !== undefined) {
    const nx = dx / len;
    const ny = dy / len;
    return {
      pt: { x: cx + nx * room.radius, y: cy + ny * room.radius },
      normal: { x: nx, y: ny }
    };
  }

  const rot = room.rotationDeg ?? 0;
  const lw = room.localWidth ?? room.width;
  const lh = room.localHeight ?? room.height;
  const rel = rotatePoint(dx, dy, -rot);
  // ローカル座標系で最も向いている壁を選択
  const ax = Math.abs(rel.x) / Math.max(1, lw / 2);
  const ay = Math.abs(rel.y) / Math.max(1, lh / 2);

  let localPt: Point2D;
  let localNormal: Point2D;
  if (ax >= ay) {
    const s = rel.x >= 0 ? 1 : -1;
    localPt = { x: s * (lw / 2), y: Math.max(-lh / 2 + 24, Math.min(lh / 2 - 24, rel.y)) };
    localNormal = { x: s, y: 0 };
  } else {
    const s = rel.y >= 0 ? 1 : -1;
    localPt = { x: Math.max(-lw / 2 + 24, Math.min(lw / 2 - 24, rel.x)), y: s * (lh / 2) };
    localNormal = { x: 0, y: s };
  }

  const wPt = rotatePoint(localPt.x, localPt.y, rot);
  const wNorm = rotatePoint(localNormal.x, localNormal.y, rot);
  return {
    pt: { x: cx + wPt.x, y: cy + wPt.y },
    normal: wNorm
  };
}

/**
 * 離れた2部屋を結ぶ建築廊下（直線 / 直角折れ L・コの字 / 洞窟風ベジェカーブ）を生成する
 */
function buildFloorCorridor(
  conn: FloorConnectionIR,
  rFrom: PositionedRoom,
  rTo: PositionedRoom,
  defaultRoute?: FloorCorridorRoute
): PositionedFloorCorridor {
  const fc = { x: rFrom.cx ?? (rFrom.x + rFrom.width / 2), y: rFrom.cy ?? (rFrom.y + rFrom.height / 2) };
  const tc = { x: rTo.cx ?? (rTo.x + rTo.width / 2), y: rTo.cy ?? (rTo.y + rTo.height / 2) };
  const portA = getRoomWallPort(rFrom, tc);
  const portB = getRoomWallPort(rTo, fc);

  // 壁の太さ (4px) を貫通してシームレスに床が繋がるよう、両端を部屋内側へ 6px 差し込む
  const inset = 6;
  const p1: Point2D = {
    x: portA.pt.x - portA.normal.x * inset,
    y: portA.pt.y - portA.normal.y * inset
  };
  const p2: Point2D = {
    x: portB.pt.x - portB.normal.x * inset,
    y: portB.pt.y - portB.normal.y * inset
  };

  const routeMode: FloorCorridorRoute = conn.route ?? defaultRoute ?? 'auto';
  const width = conn.kind === 'double' ? 42 : 34;

  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const dist = Math.hypot(dx, dy) || 1;

  if (routeMode === 'curved') {
    // 洞窟風の滑らかな3次ベジェカーブ（一直線配置でも適度に S 字へうねらせる）
    const perpX = -dy / dist;
    const perpY = dx / dist;
    const wave = Math.max(18, Math.min(44, dist * 0.24));
    // 接続 ID ベースの決定論的符号で自然な変化を付与
    const sign = (conn.id.charCodeAt(conn.id.length - 1) % 2 === 0) ? 1 : -1;
    const c1: Point2D = {
      x: p1.x + dx * 0.33 + perpX * wave * sign,
      y: p1.y + dy * 0.33 + perpY * wave * sign
    };
    const c2: Point2D = {
      x: p1.x + dx * 0.67 - perpX * wave * sign,
      y: p1.y + dy * 0.67 - perpY * wave * sign
    };
    return {
      id: `cor_${conn.id}`,
      connection: conn,
      points: [p1, c1, c2, p2],
      width,
      curved: true
    };
  }

  if (routeMode === 'straight') {
    return {
      id: `cor_${conn.id}`,
      connection: conn,
      points: [p1, p2],
      width
    };
  }

  // 'ortho' または 'auto'
  const isNearlyHorizontal = Math.abs(dy) <= 14;
  const isNearlyVertical = Math.abs(dx) <= 14;
  // auto で両ポートの法線が一直線に対向している場合（斜め直線上も含む）は直線廊下
  const dotDirect =
    (portA.normal.x * (dx / dist) + portA.normal.y * (dy / dist)) +
    (-portB.normal.x * (dx / dist) - portB.normal.y * (dy / dist));

  if (routeMode === 'auto' && (isNearlyHorizontal || isNearlyVertical || dotDirect > 1.88)) {
    return {
      id: `cor_${conn.id}`,
      connection: conn,
      points: [p1, p2],
      width
    };
  }

  if (isNearlyHorizontal || isNearlyVertical) {
    return {
      id: `cor_${conn.id}`,
      connection: conn,
      points: [p1, p2],
      width
    };
  }

  // 直角折れ（L字またはコの字）
  const startHoriz = Math.abs(portA.normal.x) >= Math.abs(portA.normal.y);
  const endHoriz = Math.abs(portB.normal.x) >= Math.abs(portB.normal.y);

  if (startHoriz !== endHoriz) {
    // L 字折れ（1回曲がり）
    const corner: Point2D = startHoriz ? { x: p2.x, y: p1.y } : { x: p1.x, y: p2.y };
    return {
      id: `cor_${conn.id}`,
      connection: conn,
      points: [p1, corner, p2],
      width
    };
  }

  // クランク／コの字（2回曲がり）
  if (startHoriz) {
    const midX = (p1.x + p2.x) / 2;
    return {
      id: `cor_${conn.id}`,
      connection: conn,
      points: [p1, { x: midX, y: p1.y }, { x: midX, y: p2.y }, p2],
      width
    };
  }
  const midY = (p1.y + p2.y) / 2;
  return {
    id: `cor_${conn.id}`,
    connection: conn,
    points: [p1, { x: p1.x, y: midY }, { x: p2.x, y: midY }, p2],
    width
  };
}

/**
 * 基準部屋に対して指定方角へ接する配置候補グリッド座標の列を生成する
 */
function findAdjacentGridPlacement(
  anchor: GridRect,
  gw: number,
  gh: number,
  dir: CardinalDirection,
  placedRects: GridRect[],
  preferredOffset?: number,
  gapCells = 0
): GridRect | undefined {
  const candidates: GridRect[] = [];

  if (dir === 'N') {
    const gy = anchor.gy - gh - gapCells;
    const baseX = preferredOffset ?? anchor.gx;
    for (let dx = 0; dx <= anchor.gw + gw; dx++) {
      candidates.push({ gx: baseX + dx, gy, gw, gh });
      if (dx > 0) candidates.push({ gx: baseX - dx, gy, gw, gh });
    }
  } else if (dir === 'S') {
    const gy = anchor.gy + anchor.gh + gapCells;
    const baseX = preferredOffset ?? anchor.gx;
    for (let dx = 0; dx <= anchor.gw + gw; dx++) {
      candidates.push({ gx: baseX + dx, gy, gw, gh });
      if (dx > 0) candidates.push({ gx: baseX - dx, gy, gw, gh });
    }
  } else if (dir === 'E') {
    const gx = anchor.gx + anchor.gw + gapCells;
    const baseY = preferredOffset ?? anchor.gy;
    for (let dy = 0; dy <= anchor.gh + gh; dy++) {
      candidates.push({ gx, gy: baseY + dy, gw, gh });
      if (dy > 0) candidates.push({ gx, gy: baseY - dy, gw, gh });
    }
  } else {
    const gx = anchor.gx - gw - gapCells;
    const baseY = preferredOffset ?? anchor.gy;
    for (let dy = 0; dy <= anchor.gh + gh; dy++) {
      candidates.push({ gx, gy: baseY + dy, gw, gh });
      if (dy > 0) candidates.push({ gx, gy: baseY - dy, gw, gh });
    }
  }

  for (const cand of candidates) {
    // gapCells === 0 のときは壁を 1 ユニット以上共有、gapCells > 0 のときは正面投影が 1 ユニット以上重なること
    const sharesWall =
      dir === 'N' || dir === 'S'
        ? Math.min(anchor.gx + anchor.gw, cand.gx + cand.gw) - Math.max(anchor.gx, cand.gx) >= 1
        : Math.min(anchor.gy + anchor.gh, cand.gy + cand.gh) - Math.max(anchor.gy, cand.gy) >= 1;

    if (sharesWall && !placedRects.some((r) => gridOverlaps(cand, r))) {
      return cand;
    }
  }
  return undefined;
}

/**
 * 部屋の接続トポロジーから全部屋の直交グリッド座標を算出する
 */
function layoutRoomGrid(
  rooms: FloorRoomIR[],
  connections: FloorConnectionIR[],
  defaultAlign?: FloorAlignMode,
  defaultDistance?: string
): Map<string, GridRect> {
  const placed = new Map<string, GridRect>();
  if (rooms.length === 0) return placed;

  const roomMap = new Map(rooms.map((r) => [r.id, r]));
  const degreeMap = new Map<string, number>();
  for (const r of rooms) degreeMap.set(r.id, 0);
  for (const c of connections) {
    degreeMap.set(c.from, (degreeMap.get(c.from) ?? 0) + 1);
    degreeMap.set(c.to, (degreeMap.get(c.to) ?? 0) + 1);
  }

  // 接続次数最大の部屋（タイの場合は先頭）を原点 (0, 0) に配置
  const sortedByDeg = [...rooms].sort(
    (a, b) => (degreeMap.get(b.id) ?? 0) - (degreeMap.get(a.id) ?? 0)
  );

  const root = sortedByDeg[0];
  placed.set(root.id, { gx: 0, gy: 0, gw: toHalfGrid(root.gridW), gh: toHalfGrid(root.gridH) });

  // 接続トポロジーを反復走査して隣接配置
  let progress = true;
  while (progress && placed.size < rooms.length) {
    progress = false;
    for (const conn of connections) {
      const fromRect = placed.get(conn.from);
      const toRect = placed.get(conn.to);
      if ((!fromRect && !toRect) || (fromRect && toRect)) continue;

      const anchorId = fromRect ? conn.from : conn.to;
      const anchorRect = fromRect ?? toRect!;
      const anchorRoom = roomMap.get(anchorId);
      const targetId = fromRect ? conn.to : conn.from;
      const targetRoom = roomMap.get(targetId);
      if (!targetRoom || placed.has(targetId)) continue;

      const rawDir = fromRect
        ? conn.dir
        : (conn.dir ? oppositeFloorDir(conn.dir) : undefined);
      const primaryDir: CardinalDirection | undefined = rawDir ? floorDirToCardinal(rawDir) : undefined;
      const effectiveAlign = anchorRoom?.align ?? defaultAlign;
      const connGapPx = parseFloorCorridorDistancePx(conn.distance, defaultDistance);
      const connGapCells = connGapPx > 0 ? Math.max(1, Math.round(connGapPx / HALF_CELL_W)) : 0;

      // align 明示時（center / start / end / even）は同じ親・同じ壁の兄弟部屋をまとめて揃え配置
      if (effectiveAlign && primaryDir) {
        const siblings: FloorRoomIR[] = [];
        const seen = new Set<string>();
        for (const c2 of connections) {
          const f2 = placed.get(c2.from);
          const t2 = placed.get(c2.to);
          if ((!f2 && !t2) || (f2 && t2)) continue;
          const aId2 = f2 ? c2.from : c2.to;
          if (aId2 !== anchorId) continue;
          const tId2 = f2 ? c2.to : c2.from;
          if (placed.has(tId2) || seen.has(tId2)) continue;
          const d2Raw = f2 ? c2.dir : (c2.dir ? oppositeFloorDir(c2.dir) : undefined);
          const d2 = d2Raw ? floorDirToCardinal(d2Raw) : undefined;
          if (d2 !== primaryDir) continue;
          const r2 = roomMap.get(tId2);
          if (r2) {
            seen.add(tId2);
            siblings.push(r2);
          }
        }

        if (siblings.length > 0) {
          const isNS = primaryDir === 'N' || primaryDir === 'S';
          const parentSpan = isNS ? anchorRect.gw : anchorRect.gh;
          const parentStart = isNS ? anchorRect.gx : anchorRect.gy;
          const sibSpans = siblings.map((s) => (isNS ? toHalfGrid(s.gridW) : toHalfGrid(s.gridH)));
          const totalSpan = sibSpans.reduce((a, b) => a + b, 0);
          const freeSpace = Math.max(0, parentSpan - totalSpan);

          let cursor = parentStart;
          let gap = 0;
          if (effectiveAlign === 'center') {
            cursor = parentStart + Math.floor(freeSpace / 2);
          } else if (effectiveAlign === 'end') {
            cursor = parentStart + parentSpan - totalSpan;
          } else if (effectiveAlign === 'even') {
            gap = Math.floor(freeSpace / (siblings.length + 1));
            cursor = parentStart + gap;
          }

          const dirs: CardinalDirection[] = [
            primaryDir,
            ...(['E', 'S', 'N', 'W'] as CardinalDirection[]).filter((d) => d !== primaryDir)
          ];

          for (let i = 0; i < siblings.length; i++) {
            const sib = siblings[i];
            const gw = toHalfGrid(sib.gridW);
            const gh = toHalfGrid(sib.gridH);
            let rect = findAdjacentGridPlacement(
              anchorRect,
              gw,
              gh,
              primaryDir,
              Array.from(placed.values()),
              cursor,
              connGapCells
            );
            if (!rect) {
              for (const alt of dirs.slice(1)) {
                rect = findAdjacentGridPlacement(
                  anchorRect,
                  gw,
                  gh,
                  alt,
                  Array.from(placed.values()),
                  undefined,
                  connGapCells
                );
                if (rect) break;
              }
            }
            if (rect) {
              placed.set(sib.id, rect);
              progress = true;
            }
            cursor += sibSpans[i] + gap;
          }
          continue;
        }
      }

      const fallbackDirs: CardinalDirection[] = fromRect ? ['E', 'S', 'N', 'W'] : ['W', 'N', 'S', 'E'];
      const dirs: CardinalDirection[] = primaryDir ? [primaryDir, ...fallbackDirs] : fallbackDirs;
      for (const d of dirs) {
        const rect = findAdjacentGridPlacement(
          anchorRect,
          toHalfGrid(targetRoom.gridW),
          toHalfGrid(targetRoom.gridH),
          d,
          Array.from(placed.values()),
          undefined,
          connGapCells
        );
        if (rect) {
          placed.set(targetRoom.id, rect);
          progress = true;
          break;
        }
      }
    }

    // まだ未配置の独立コンポーネントがある場合、既存の右横に新しい基点を置く（1フルグリッド=2サブユニット間隔）
    if (!progress && placed.size < rooms.length) {
      const nextUnplaced = sortedByDeg.find((r) => !placed.has(r.id));
      if (nextUnplaced) {
        let maxGx = 0;
        let minGy = 0;
        for (const r of placed.values()) {
          maxGx = Math.max(maxGx, r.gx + r.gw);
          minGy = Math.min(minGy, r.gy);
        }
        placed.set(nextUnplaced.id, {
          gx: maxGx + 2,
          gy: minGy,
          gw: toHalfGrid(nextUnplaced.gridW),
          gh: toHalfGrid(nextUnplaced.gridH)
        });
        progress = true;
      }
    }
  }

  return placed;
}

/**
 * 家具アイテムの表示サイズを算出する
 */
function measureItemBox(label: string, shape: string): { width: number; height: number } {
  const metrics = measureTextBlock(label, 11);
  const singleExtra = hasRubyOrBouten(label) ? 10 : 0;
  const extraH = metrics.lines.length > 1
    ? Math.max(singleExtra, metrics.height - 12)
    : singleExtra;

  if (shape === 'mark') {
    return { width: Math.max(48, metrics.width + 12), height: 42 + extraH };
  }
  if (shape === 'circle') {
    const d = Math.max(44, Math.min(82, Math.max(metrics.width, metrics.height) + 18));
    return { width: d, height: d };
  }
  if (shape === 'stairs') {
    return { width: Math.max(82, metrics.width + 20), height: 42 + extraH };
  }
  if (shape === 'stairs-u' || shape === 'stairs-l') {
    return { width: Math.max(76, metrics.width + 18), height: 64 + extraH };
  }
  if (shape === 'spiral') {
    const d = Math.max(58, Math.min(82, metrics.width + 22));
    return { width: d, height: d + (label ? 14 : 0) };
  }
  const hasLbl = label.trim().length > 0;
  const lblExtraH = hasLbl ? 14 + extraH : 0;
  if (shape === 'toilet') {
    return { width: Math.max(42, hasLbl ? metrics.width + 10 : 42), height: 38 + lblExtraH };
  }
  if (shape === 'bath') {
    return { width: Math.max(76, hasLbl ? metrics.width + 16 : 76), height: 48 + lblExtraH };
  }
  if (shape === 'sink') {
    return { width: Math.max(52, hasLbl ? metrics.width + 12 : 52), height: 34 + lblExtraH };
  }
  if (shape === 'kitchen') {
    return { width: Math.max(88, hasLbl ? metrics.width + 16 : 88), height: 38 + lblExtraH };
  }
  if (shape === 'washer') {
    return { width: Math.max(42, hasLbl ? metrics.width + 10 : 42), height: 38 + lblExtraH };
  }
  if (shape === 'bed') {
    return { width: Math.max(76, hasLbl ? metrics.width + 18 : 76), height: 46 + lblExtraH };
  }
  if (shape === 'closet') {
    return { width: Math.max(82, hasLbl ? metrics.width + 16 : 82), height: 34 + lblExtraH };
  }
  if (shape === 'body') {
    return { width: Math.max(76, hasLbl ? metrics.width + 16 : 76), height: 42 + lblExtraH };
  }
  if (shape === 'caution') {
    return { width: Math.max(92, hasLbl ? metrics.width + 26 : 92), height: 26 + extraH };
  }
  if (shape === 'evidence') {
    return { width: Math.max(44, hasLbl ? metrics.width + 12 : 44), height: 36 + lblExtraH };
  }
  if (shape === 'blood') {
    return { width: Math.max(52, hasLbl ? metrics.width + 12 : 52), height: 38 + lblExtraH };
  }
  if (shape === 'camera') {
    return { width: Math.max(58, hasLbl ? metrics.width + 14 : 58), height: 46 + lblExtraH };
  }
  if (shape === 'footprint') {
    return { width: Math.max(44, hasLbl ? metrics.width + 12 : 44), height: 38 + lblExtraH };
  }
  return { width: Math.max(74, metrics.width + 22), height: 34 + extraH };
}

const BOTTOM_LABEL_ITEM_SHAPES = new Set([
  'spiral', 'toilet', 'bath', 'sink', 'kitchen', 'washer', 'bed', 'closet',
  'body', 'evidence', 'blood', 'camera', 'footprint'
]);

/**
 * アイテムのアイコン実体中心の Y オフセット（下部ラベル帯を持つシェイプでアイコン中心同士を揃えるため）
 */
function itemIconCenterOffsetY(item: FloorItemIR, height: number): number {
  if (BOTTOM_LABEL_ITEM_SHAPES.has(item.shape) && item.label.trim().length > 0) {
    return (height - 14) / 2;
  }
  return height / 2;
}

/**
 * フロアプラン上の人物ピンサイズを算出する
 */
function measureFloorPersonBox(name: string, role?: string, status?: string): { width: number; height: number } {
  const displayName = status === 'deceased' ? `† ${name}` : name;
  const nameMetrics = measureTextBlock(displayName, 12);
  const roleMetrics = role ? measureTextBlock(role, 10) : undefined;
  const nameHasRuby = hasRubyOrBouten(name);
  const nameExtra = nameMetrics.lines.length > 1
    ? Math.max(nameHasRuby ? 10 : 0, nameMetrics.height - 15)
    : (nameHasRuby ? 10 : 0);
  const roleHasRuby = Boolean(role && hasRubyOrBouten(role));
  const roleExtra = roleMetrics
    ? (roleMetrics.lines.length > 1
      ? Math.max(roleHasRuby ? 6 : 0, roleMetrics.height - 12)
      : (roleHasRuby ? 6 : 0))
    : 0;
  return {
    width: Math.max(82, Math.max(nameMetrics.width, roleMetrics?.width ?? 0) + 34),
    height: (role ? 40 : 28) + nameExtra + roleExtra
  };
}

/**
 * 9方位ゾーン名から基準相対中心 (0..1, 0..1) を返す
 */
function compassAnchor(pos: CompassPosition): { rx: number; ry: number } {
  switch (pos) {
    case 'NW': return { rx: 0.18, ry: 0.18 };
    case 'N':  return { rx: 0.50, ry: 0.18 };
    case 'NE': return { rx: 0.82, ry: 0.18 };
    case 'W':  return { rx: 0.18, ry: 0.50 };
    case 'C':  return { rx: 0.50, ry: 0.50 };
    case 'E':  return { rx: 0.82, ry: 0.50 };
    case 'SW': return { rx: 0.18, ry: 0.82 };
    case 'S':  return { rx: 0.50, ry: 0.82 };
    case 'SE': return { rx: 0.82, ry: 0.82 };
  }
}

const FALLBACK_COMPASS_ORDER: CompassPosition[] = ['C', 'N', 'E', 'W', 'S', 'NE', 'NW', 'SE', 'SW'];

function dirToAngleDeg(dir: CardinalDirection): number {
  switch (dir) {
    case 'N': return -90;
    case 'E': return 0;
    case 'S': return 90;
    case 'W': return 180;
  }
}

function normalizeDeg180(deg: number): number {
  let d = ((deg % 360) + 360) % 360;
  if (d > 180) d -= 360;
  return d;
}

function angularDistDeg(a: number, b: number): number {
  return Math.abs(normalizeDeg180(a - b));
}

function rotatePoint(dx: number, dy: number, deg: number): Point2D {
  const rad = (deg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

function rotatedRectBBox(w: number, h: number, deg: number): { width: number; height: number } {
  const rad = (deg * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return {
    width: w * c + h * s,
    height: w * s + h * c
  };
}

/**
 * 円形部屋（shape: 'circle'）を含む間取り図の放射状ハイブリッドレイアウト
 * 接続部屋・窓・外部ドアを同一の円周スロットへ統合して均等配置し、文字・室内要素は常に水平維持する。
 */
function layoutCircularFloorDiagram(
  ir: GraphIR,
  direction: DiagramDirection,
  padding: number
): PositionedGraph {
  const roomMap = new Map(ir.rooms.map((r) => [r.id, r]));
  const degreeMap = new Map<string, number>();
  for (const r of ir.rooms) degreeMap.set(r.id, 0);
  for (const c of ir.connections) {
    degreeMap.set(c.from, (degreeMap.get(c.from) ?? 0) + 1);
    degreeMap.set(c.to, (degreeMap.get(c.to) ?? 0) + 1);
  }

  // 接続次数最大の円形部屋を中心ハブに選定
  const circleRooms = ir.rooms
    .filter((r) => r.shape === 'circle')
    .sort((a, b) => (degreeMap.get(b.id) ?? 0) - (degreeMap.get(a.id) ?? 0));
  const hub = circleRooms[0];

  // ハブの円周上に並べる全スロット（接続部屋・外部ドア・窓）を統合収集
  type CircumSlot =
    | {
        kind: 'room';
        room: FloorRoomIR;
        conn: FloorConnectionIR;
        preferredDir?: FloorDirection;
        angleDeg: number;
      }
    | {
        kind: 'door';
        extDoor: NonNullable<FloorRoomIR['doors']>[number];
        preferredDir?: FloorDirection;
        angleDeg: number;
      }
    | {
        kind: 'window';
        win: FloorRoomIR['windows'][number];
        preferredDir?: FloorDirection;
        angleDeg: number;
      };

  const slots: CircumSlot[] = [];
  const hubConnectedRoomIds = new Set<string>();
  const hubConnections = new Set<string>();

  for (const conn of ir.connections) {
    if (conn.from === hub.id && conn.to !== hub.id && !hubConnectedRoomIds.has(conn.to)) {
      const target = roomMap.get(conn.to);
      if (target) {
        hubConnectedRoomIds.add(target.id);
        hubConnections.add(conn.id);
        slots.push({ kind: 'room', room: target, conn, preferredDir: conn.dir, angleDeg: 0 });
      }
    } else if (conn.to === hub.id && conn.from !== hub.id && !hubConnectedRoomIds.has(conn.from)) {
      const source = roomMap.get(conn.from);
      if (source) {
        hubConnectedRoomIds.add(source.id);
        hubConnections.add(conn.id);
        slots.push({
          kind: 'room',
          room: source,
          conn,
          preferredDir: conn.dir ? oppositeFloorDir(conn.dir) : undefined,
          angleDeg: 0
        });
      }
    }
  }
  for (const extDoor of hub.doors ?? []) {
    slots.push({
      kind: 'door',
      extDoor,
      preferredDir: extDoor.explicitWall ? extDoor.wall : undefined,
      angleDeg: 0
    });
  }
  for (const win of hub.windows) {
    slots.push({
      kind: 'window',
      win,
      preferredDir: win.explicitWall ? win.wall : undefined,
      angleDeg: 0
    });
  }

  // 直交・斜め共通の比例グリッドサイズ
  const ORTHO_HALF_W = 68;
  const ORTHO_HALF_H = 56;
  const orthoRoomSize = (r: FloorRoomIR): { w: number; h: number } => ({
    w: toHalfGrid(r.gridW) * ORTHO_HALF_W,
    h: toHalfGrid(r.gridH) * ORTHO_HALF_H
  });

  // 各スロットが円周接線方向に占める幅（px）
  const slotTangentSpan = (s: CircumSlot, angleDegHint?: number): number => {
    if (s.kind !== 'room') return 48;
    const sz = orthoRoomSize(s.room);
    if (angleDegHint !== undefined) {
      const norm = normalizeDeg180(angleDegHint);
      if (Math.abs(norm - 90) < 0.5 || Math.abs(norm + 90) < 0.5) {
        return sz.w;
      }
    }
    return sz.h;
  };

  // 指定ハブ半径 r 上でスロットが重ならないために必要な半角（度）
  const slotHalfAngleDeg = (s: CircumSlot, radius: number, angleDegHint?: number): number => {
    const halfChord = slotTangentSpan(s, angleDegHint) / 2 + 8;
    const ratio = Math.min(0.999, halfChord / Math.max(1, radius));
    return (Math.asin(ratio) * 180) / Math.PI;
  };

  const toAngle360 = (deg: number): number => ((deg % 360) + 360) % 360;

  const slotLabel = (s: CircumSlot): string =>
    s.kind === 'room'
      ? (s.room.label || s.room.id)
      : s.kind === 'door'
        ? (s.extDoor.label || s.extDoor.id)
        : (s.win.label || s.win.id);

  const hubExplicitAlign = hub.align ?? ir.metadata.align;
  // 空き弧の未指定スロット配分は既定 'even'（明示 align 指定時はそれに従う）
  const freeSlotAlign: FloorAlignMode = hubExplicitAlign ?? 'even';
  // 同一向き複数固定スロットの詰め揃えは既定 'center'
  const sameDirAlign: FloorAlignMode = hubExplicitAlign ?? 'center';

  interface SolveResult {
    ok: boolean;
    angles?: Map<CircumSlot, number>;
    errorMessage?: string;
    errorHint?: string;
  }

  // 指定半径 r で全スロット（固定優先・同一向き許容範囲詰め・空き弧配分）の非重複配置を試行
  const trySolveHubAngles = (radius: number): SolveResult => {
    const solved = new Map<CircumSlot, number>();
    const fixedSlots = slots.filter((s) => s.preferredDir !== undefined);
    const freeSlots = slots.filter((s) => s.preferredDir === undefined);

    // 1. 固定スロットを 16 方位ごとにグルーピングして配置
    const fixedByDir = new Map<FloorDirection, CircumSlot[]>();
    for (const s of fixedSlots) {
      const d = s.preferredDir!;
      const list = fixedByDir.get(d) ?? [];
      list.push(s);
      fixedByDir.set(d, list);
    }

    for (const [dir, group] of fixedByDir.entries()) {
      const centerAngle = floorDirToAngleDeg(dir);
      const halfLimit = sectorHalfWidthDeg(dir);

      if (group.length === 1) {
        solved.set(group[0], centerAngle);
        continue;
      }

      const halfAngles = group.map((s) => slotHalfAngleDeg(s, radius, centerAngle));
      const steps: number[] = [];
      for (let i = 0; i < group.length - 1; i++) {
        steps.push(halfAngles[i] + halfAngles[i + 1]);
      }
      const totalCenterSpan = steps.reduce((acc, v) => acc + v, 0);
      const totalOuterSpan = totalCenterSpan + halfAngles[0] + halfAngles[group.length - 1];
      const maxSectorSpan = halfLimit * 2;

      if (totalOuterSpan > maxSectorSpan - 0.5) {
        return {
          ok: false,
          errorMessage: `円形部屋「${hub.label || hub.id}」の方角 ${dir} に ${group.length} 件の接続が収まりません（許容範囲 ±${halfLimit}° を超過）。`,
          errorHint: '部屋サイズを小さくする、別の方角へ分散する、または接続数を減らしてください。'
        };
      }

      let startCenter: number;
      let extraGap = 0;
      if (sameDirAlign === 'start') {
        startCenter = centerAngle - halfLimit + halfAngles[0] + 0.5;
      } else if (sameDirAlign === 'end') {
        startCenter = centerAngle + halfLimit - halfAngles[group.length - 1] - totalCenterSpan - 0.5;
      } else if (sameDirAlign === 'even') {
        const freeArc = Math.max(0, maxSectorSpan - totalOuterSpan);
        extraGap = freeArc / (group.length + 1);
        startCenter = centerAngle - halfLimit + extraGap + halfAngles[0];
      } else {
        // 'center'（既定：基準角を中心に最小間隔で対称詰め）
        startCenter = centerAngle - totalCenterSpan / 2;
      }

      let cur = startCenter;
      for (let i = 0; i < group.length; i++) {
        const ang = normalizeDeg180(cur);
        // 許容範囲 (centerAngle - halfLimit, centerAngle + halfLimit) 内にあることを厳密検証
        if (cur - halfAngles[i] < centerAngle - halfLimit - 0.1 || cur + halfAngles[i] > centerAngle + halfLimit + 0.1) {
          return {
            ok: false,
            errorMessage: `円形部屋「${hub.label || hub.id}」の方角 ${dir} の配置が隣の方角の範囲（±${halfLimit}°）を超えました。`,
            errorHint: '部屋サイズを小さくする、または別の方角（例: NNW / WNW 等）へ分けて指定してください。'
          };
        }
        solved.set(group[i], ang);
        if (i < steps.length) {
          cur += steps[i] + extraGap;
        }
      }
    }

    // 2. すべての固定スロット同士が重なっていないか検証
    const fixedOrdered = fixedSlots
      .map((s) => {
        const ang = solved.get(s)!;
        return { slot: s, angleDeg: ang, angle360: toAngle360(ang), ha: slotHalfAngleDeg(s, radius, ang) };
      })
      .sort((a, b) => a.angle360 - b.angle360);

    if (fixedOrdered.length >= 2) {
      for (let i = 0; i < fixedOrdered.length; i++) {
        const a = fixedOrdered[i];
        const b = fixedOrdered[(i + 1) % fixedOrdered.length];
        const gapDeg = i + 1 < fixedOrdered.length
          ? b.angle360 - a.angle360
          : b.angle360 + 360 - a.angle360;
        if (gapDeg < a.ha + b.ha - 0.2) {
          return {
            ok: false,
            errorMessage: `円形部屋「${hub.label || hub.id}」の固定接続「${slotLabel(a.slot)}」(${a.slot.preferredDir}) と「${slotLabel(b.slot)}」(${b.slot.preferredDir}) が重なって配置できません。`,
            errorHint: '隣接する方角の部屋サイズを小さくするか、方角の間隔を空けてください。'
          };
        }
      }
    }

    // 3. 未指定スロットを固定スロット間の空き弧へ配分
    if (freeSlots.length > 0) {
      if (fixedOrdered.length === 0) {
        const haList = freeSlots.map((s) => slotHalfAngleDeg(s, radius));
        const totalNeed = haList.reduce((acc, ha) => acc + ha * 2, 0);
        if (totalNeed > 360 - 0.5) {
          return {
            ok: false,
            errorMessage: `円形部屋「${hub.label || hub.id}」への接続数が多すぎて周囲に重なりなく配置できません（${freeSlots.length} 件）。`,
            errorHint: '接続数を減らすか、部屋サイズを小さくしてください。'
          };
        }
        if (freeSlotAlign === 'even') {
          const step = 360 / freeSlots.length;
          for (let i = 0; i < freeSlots.length; i++) {
            solved.set(freeSlots[i], normalizeDeg180(-90 + step * i));
          }
        } else {
          const totalCenter = totalNeed - haList[0] - haList[haList.length - 1];
          let cur = freeSlotAlign === 'start'
            ? -90 + haList[0]
            : freeSlotAlign === 'end'
              ? 270 - haList[haList.length - 1] - totalCenter
              : -90 - totalCenter / 2;
          for (let i = 0; i < freeSlots.length; i++) {
            solved.set(freeSlots[i], normalizeDeg180(cur));
            if (i < freeSlots.length - 1) {
              cur += haList[i] + haList[i + 1];
            }
          }
        }
      } else {
        interface FreeArc {
          startLimit: number;
          endLimit: number;
          usable: number;
          assigned: Array<{ slot: CircumSlot; ha: number }>;
          usedWidth: number;
        }

        const arcs: FreeArc[] = [];
        for (let i = 0; i < fixedOrdered.length; i++) {
          const a = fixedOrdered[i];
          const b = fixedOrdered[(i + 1) % fixedOrdered.length];
          const startLimit = a.angle360 + a.ha;
          const endLimit = (i + 1 < fixedOrdered.length ? b.angle360 : b.angle360 + 360) - b.ha;
          const usable = Math.max(0, endLimit - startLimit);
          arcs.push({ startLimit, endLimit, usable, assigned: [], usedWidth: 0 });
        }

        // 各未指定スロットを残余有効幅が最も大きい空き弧へ貪欲割当
        for (const fs of freeSlots) {
          const ha = slotHalfAngleDeg(fs, radius);
          const needW = ha * 2;
          let bestArc: FreeArc | undefined;
          let bestRem = -Infinity;
          for (const arc of arcs) {
            const rem = arc.usable - arc.usedWidth - needW;
            if (rem > bestRem) {
              bestRem = rem;
              bestArc = arc;
            }
          }
          if (!bestArc || bestRem < -0.2) {
            return {
              ok: false,
              errorMessage: `円形部屋「${hub.label || hub.id}」の空き角度に「${slotLabel(fs)}」を重なりなく配置できません。`,
              errorHint: '接続数を減らす、部屋サイズを小さくする、または固定接続の配置を見直してください。'
            };
          }
          bestArc.assigned.push({ slot: fs, ha });
          bestArc.usedWidth += needW;
        }

        // 各空き弧内で align に従って角度を確定
        for (const arc of arcs) {
          if (arc.assigned.length === 0) continue;
          const freeSpace = Math.max(0, arc.usable - arc.usedWidth);
          let cur: number;
          let extraGap = 0;
          if (freeSlotAlign === 'start') {
            cur = arc.startLimit + arc.assigned[0].ha;
          } else if (freeSlotAlign === 'end') {
            cur = arc.endLimit - arc.usedWidth + arc.assigned[0].ha;
          } else if (freeSlotAlign === 'center') {
            cur = arc.startLimit + freeSpace / 2 + arc.assigned[0].ha;
          } else {
            // 'even'（均等分散）
            extraGap = freeSpace / (arc.assigned.length + 1);
            cur = arc.startLimit + extraGap + arc.assigned[0].ha;
          }

          for (let i = 0; i < arc.assigned.length; i++) {
            const item = arc.assigned[i];
            solved.set(item.slot, normalizeDeg180(cur));
            if (i < arc.assigned.length - 1) {
              cur += item.ha + arc.assigned[i + 1].ha + extraGap;
            }
          }
        }
      }
    }

    // 4. 全スロット（固定＋未指定）の確定角度における最終非重複チェック
    const allOrdered = slots
      .map((s) => {
        const ang = solved.get(s) ?? 0;
        return { slot: s, angle360: toAngle360(ang), ha: slotHalfAngleDeg(s, radius, ang) };
      })
      .sort((a, b) => a.angle360 - b.angle360);

    if (allOrdered.length >= 2) {
      for (let i = 0; i < allOrdered.length; i++) {
        const a = allOrdered[i];
        const b = allOrdered[(i + 1) % allOrdered.length];
        const gapDeg = i + 1 < allOrdered.length
          ? b.angle360 - a.angle360
          : b.angle360 + 360 - a.angle360;
        if (gapDeg < a.ha + b.ha - 0.2) {
          return {
            ok: false,
            errorMessage: `円形部屋「${hub.label || hub.id}」の周囲で「${slotLabel(a.slot)}」と「${slotLabel(b.slot)}」が重なって配置できません。`,
            errorHint: '部屋サイズを小さくする、または接続数を減らしてください。'
          };
        }
      }
    }

    return { ok: true, angles: solved };
  };

  // ハブ半径を最小値から上限 480px まで自動拡大しながら非重複・範囲内の解を探索
  const baseR = Math.max(116, Math.max(hub.gridW, hub.gridH) * 66);
  const MAX_HUB_R = 480;
  let hubR = baseR;
  let finalSolve: SolveResult = { ok: true, angles: new Map() };

  if (slots.length > 0) {
    let found = false;
    for (let r = baseR; r <= MAX_HUB_R; r += 24) {
      const res = trySolveHubAngles(r);
      finalSolve = res;
      if (res.ok) {
        hubR = r;
        found = true;
        break;
      }
    }
    if (!found) {
      const lastTry = trySolveHubAngles(MAX_HUB_R);
      finalSolve = lastTry;
      if (lastTry.ok) {
        hubR = MAX_HUB_R;
        found = true;
      }
    }
    if (!found) {
      throw new NovelaidrawError([
        createDiagnostic(
          '',
          'semantic',
          1,
          1,
          finalSolve.errorMessage ?? `円形部屋「${hub.label || hub.id}」の周囲に接続を重なりなく配置できません。`,
          finalSolve.errorHint ?? '部屋サイズを小さくするか、接続数・方角を調整してください。'
        )
      ]);
    }
    for (const s of slots) {
      s.angleDeg = finalSolve.angles!.get(s) ?? 0;
    }
  }

  // 回転角を -90° < deg <= 90° に正規化（部屋の上下反転を防ぐ）
  const normalizeRot90 = (deg: number): number => {
    const n = normalizeDeg180(deg);
    if (n > 90) return n - 180;
    if (n <= -90) return n + 180;
    return n;
  };

  interface ObbRect {
    cx: number;
    cy: number;
    lw: number;
    lh: number;
    rotDeg: number;
  }

  const getObbCorners = (obb: ObbRect): Point2D[] => {
    const hw = obb.lw / 2;
    const hh = obb.lh / 2;
    const locals: Point2D[] = [
      { x: -hw, y: -hh },
      { x: hw, y: -hh },
      { x: hw, y: hh },
      { x: -hw, y: hh }
    ];
    return locals.map((p) => {
      const rp = rotatePoint(p.x, p.y, obb.rotDeg);
      return { x: obb.cx + rp.x, y: obb.cy + rp.y };
    });
  };

  // 2D 分離軸定理（SAT）による OBB 同士の実質的重なり判定（1px 以上の重複のみ衝突扱い）
  const obbOverlapsObb = (a: ObbRect, b: ObbRect): boolean => {
    const cornersA = getObbCorners(a);
    const cornersB = getObbCorners(b);
    const radA = (a.rotDeg * Math.PI) / 180;
    const radB = (b.rotDeg * Math.PI) / 180;
    const axes: Point2D[] = [
      { x: Math.cos(radA), y: Math.sin(radA) },
      { x: -Math.sin(radA), y: Math.cos(radA) },
      { x: Math.cos(radB), y: Math.sin(radB) },
      { x: -Math.sin(radB), y: Math.cos(radB) }
    ];
    for (const axis of axes) {
      let minA = Infinity;
      let maxA = -Infinity;
      for (const c of cornersA) {
        const proj = c.x * axis.x + c.y * axis.y;
        if (proj < minA) minA = proj;
        if (proj > maxA) maxA = proj;
      }
      let minB = Infinity;
      let maxB = -Infinity;
      for (const c of cornersB) {
        const proj = c.x * axis.x + c.y * axis.y;
        if (proj < minB) minB = proj;
        if (proj > maxB) maxB = proj;
      }
      if (maxA - 1 <= minB || maxB - 1 <= minA) {
        return false;
      }
    }
    return true;
  };

  // 円 vs OBB の厳密な衝突判定（円中心を OBB ローカル座標系へ逆回転して最近接点距離を計測）
  const circleOverlapsObb = (
    circleCx: number,
    circleCy: number,
    radius: number,
    obb: ObbRect
  ): boolean => {
    const rel = rotatePoint(circleCx - obb.cx, circleCy - obb.cy, -obb.rotDeg);
    const hw = obb.lw / 2;
    const hh = obb.lh / 2;
    const closestX = Math.max(-hw, Math.min(hw, rel.x));
    const closestY = Math.max(-hh, Math.min(hh, rel.y));
    return Math.hypot(rel.x - closestX, rel.y - closestY) < radius - 1;
  };

  // 円 vs 円の厳密な衝突判定（1px 以上の重複のみ衝突扱い）
  const circleOverlapsCircle = (
    c1x: number,
    c1y: number,
    r1: number,
    c2x: number,
    c2y: number,
    r2: number
  ): boolean => Math.hypot(c1x - c2x, c1y - c2y) < r1 + r2 - 1;

  // 候補の円形部屋が既存の全配置済み部屋と重なるか厳密判定
  const overlapsAnyCircle = (
    cx: number,
    cy: number,
    radius: number,
    placedRooms: PositionedRoom[],
    ignoreId?: string
  ): boolean => {
    for (const r of placedRooms) {
      if (ignoreId && r.id === ignoreId) continue;
      if (r.shape === 'circle' && r.radius !== undefined && r.cx !== undefined && r.cy !== undefined) {
        if (circleOverlapsCircle(cx, cy, radius, r.cx, r.cy, r.radius)) return true;
      } else {
        const otherObb: ObbRect = {
          cx: r.cx ?? (r.x + r.width / 2),
          cy: r.cy ?? (r.y + r.height / 2),
          lw: r.localWidth ?? r.width,
          lh: r.localHeight ?? r.height,
          rotDeg: r.rotationDeg ?? 0
        };
        if (circleOverlapsObb(cx, cy, radius, otherObb)) return true;
      }
    }
    return false;
  };

  // 円形部屋・回転矩形・直交矩形を問わず既存配置部屋との実質的な重なりを判定
  const overlapsAnyObb = (cand: ObbRect, placedRooms: PositionedRoom[]): boolean => {
    for (const r of placedRooms) {
      if (r.shape === 'circle' && r.radius !== undefined && r.cx !== undefined && r.cy !== undefined) {
        if (circleOverlapsObb(r.cx, r.cy, r.radius, cand)) return true;
      } else {
        const otherObb: ObbRect = {
          cx: r.cx ?? (r.x + r.width / 2),
          cy: r.cy ?? (r.y + r.height / 2),
          lw: r.localWidth ?? r.width,
          lh: r.localHeight ?? r.height,
          rotDeg: r.rotationDeg ?? 0
        };
        if (obbOverlapsObb(cand, otherObb)) return true;
      }
    }
    return false;
  };

  // 原点 (0, 0) をハブ中心として部屋を仮配置
  const rooms: PositionedRoom[] = [];
  const roomPosMap = new Map<string, PositionedRoom>();
  const roomRadialAngle = new Map<string, number>();

  const hubPos: PositionedRoom = {
    id: hub.id,
    room: hub,
    x: -hubR,
    y: -hubR,
    width: hubR * 2,
    height: hubR * 2,
    shape: 'circle',
    cx: 0,
    cy: 0,
    radius: hubR
  };
  rooms.push(hubPos);
  roomPosMap.set(hub.id, hubPos);

  const placeRadialRoom = (
    roomIr: FloorRoomIR,
    angleDeg: number,
    innerDist: number,
    originX = 0,
    originY = 0
  ): PositionedRoom => {
    const rad = (angleDeg * Math.PI) / 180;
    const normA = normalizeDeg180(angleDeg);
    const isRightAngle =
      Math.abs(normA) < 0.5 ||
      Math.abs(normA - 90) < 0.5 ||
      Math.abs(normA + 90) < 0.5 ||
      Math.abs(Math.abs(normA) - 180) < 0.5;

    let pos: PositionedRoom;
    if (roomIr.shape === 'circle') {
      const sz = orthoRoomSize(roomIr);
      const childR = Math.max(72, Math.min(sz.w, sz.h) / 2);
      const distCenter = innerDist + childR;
      const cx = originX + Math.cos(rad) * distCenter;
      const cy = originY + Math.sin(rad) * distCenter;
      pos = {
        id: roomIr.id,
        room: roomIr,
        x: cx - childR,
        y: cy - childR,
        width: childR * 2,
        height: childR * 2,
        shape: 'circle',
        cx,
        cy,
        radius: childR,
        rotationDeg: 0,
        localWidth: childR * 2,
        localHeight: childR * 2
      };
    } else if (isRightAngle) {
      // 90°倍数の方向は傾けずに比例グリッドサイズの直交矩形として接点に配置
      const { w: effW, h: effH } = orthoRoomSize(roomIr);
      const isHorizRadial = Math.abs(normA) < 0.5 || Math.abs(Math.abs(normA) - 180) < 0.5;
      const distCenter = innerDist + (isHorizRadial ? effW / 2 : effH / 2);
      const cx = originX + Math.cos(rad) * distCenter;
      const cy = originY + Math.sin(rad) * distCenter;
      pos = {
        id: roomIr.id,
        room: roomIr,
        x: cx - effW / 2,
        y: cy - effH / 2,
        width: effW,
        height: effH,
        shape: 'rect',
        cx,
        cy,
        rotationDeg: 0,
        localWidth: effW,
        localHeight: effH
      };
    } else {
      const { w: localW, h: localH } = orthoRoomSize(roomIr);
      // 斜め方向はローカル X 軸（localW）が放射方向へ伸びるよう回転角を決定（-90° < rot <= 90°）
      const rotDeg = normalizeRot90(angleDeg);
      const distCenter = innerDist + localW / 2;
      const cx = originX + Math.cos(rad) * distCenter;
      const cy = originY + Math.sin(rad) * distCenter;
      const bbox = rotatedRectBBox(localW, localH, rotDeg);
      pos = {
        id: roomIr.id,
        room: roomIr,
        x: cx - bbox.width / 2,
        y: cy - bbox.height / 2,
        width: bbox.width,
        height: bbox.height,
        shape: 'rect',
        cx,
        cy,
        rotationDeg: rotDeg,
        localWidth: localW,
        localHeight: localH
      };
    }
    rooms.push(pos);
    roomPosMap.set(roomIr.id, pos);
    roomRadialAngle.set(roomIr.id, angleDeg);
    return pos;
  };

  for (const s of slots) {
    if (s.kind === 'room') {
      const distPx = parseFloorCorridorDistancePx(s.conn.distance, ir.metadata.distance);
      placeRadialRoom(s.room, s.angleDeg, hubR + distPx, 0, 0);
    }
  }

  const angleToCardinalQuick = (deg: number): CardinalDirection => {
    const n = normalizeDeg180(deg);
    if (n >= -45 && n < 45) return 'E';
    if (n >= 45 && n < 135) return 'S';
    if (n >= -135 && n < -45) return 'N';
    return 'W';
  };

  const registerObbRoom = (roomIr: FloorRoomIR, obb: ObbRect): PositionedRoom => {
    const rot = roomIr.shape === 'circle' ? 0 : obb.rotDeg;
    const bbox = Math.abs(rot) > 0.5 ? rotatedRectBBox(obb.lw, obb.lh, rot) : { width: obb.lw, height: obb.lh };
    const pos: PositionedRoom = {
      id: roomIr.id,
      room: roomIr,
      x: obb.cx - bbox.width / 2,
      y: obb.cy - bbox.height / 2,
      width: bbox.width,
      height: bbox.height,
      shape: roomIr.shape === 'circle' ? 'circle' : 'rect',
      cx: obb.cx,
      cy: obb.cy,
      radius: roomIr.shape === 'circle' ? Math.min(obb.lw, obb.lh) / 2 : undefined,
      rotationDeg: rot,
      localWidth: obb.lw,
      localHeight: obb.lh
    };
    rooms.push(pos);
    roomPosMap.set(roomIr.id, pos);
    return pos;
  };

  const registerCircleRoom = (roomIr: FloorRoomIR, cx: number, cy: number, radius: number): PositionedRoom => {
    const pos: PositionedRoom = {
      id: roomIr.id,
      room: roomIr,
      x: cx - radius,
      y: cy - radius,
      width: radius * 2,
      height: radius * 2,
      shape: 'circle',
      cx,
      cy,
      radius,
      rotationDeg: 0,
      localWidth: radius * 2,
      localHeight: radius * 2
    };
    rooms.push(pos);
    roomPosMap.set(roomIr.id, pos);
    return pos;
  };

  // 親部屋のローカル座標系（回転角 rot を継承）で指定方角の壁に接する（または gapPx 離れた）OBB 配置候補を探索
  const findLocalAdjacentPlacement = (
    anchor: PositionedRoom,
    lw: number,
    lh: number,
    dir: CardinalDirection,
    preferredLocalOffset?: number,
    gapPx = 0
  ): ObbRect | undefined => {
    const rot = anchor.rotationDeg ?? 0;
    const acx = anchor.cx ?? (anchor.x + anchor.width / 2);
    const acy = anchor.cy ?? (anchor.y + anchor.height / 2);
    const alw = anchor.localWidth ?? anchor.width;
    const alh = anchor.localHeight ?? anchor.height;

    const localCandidates: Array<{ dx: number; dy: number }> = [];
    const slideStep = 24;
    if (dir === 'N' || dir === 'S') {
      const dy = dir === 'N' ? -(alh / 2 + lh / 2 + gapPx) : (alh / 2 + lh / 2 + gapPx);
      const baseDx = preferredLocalOffset ?? 0;
      localCandidates.push({ dx: baseDx, dy });
      const maxSteps = Math.ceil((alw + lw) / slideStep) + 1;
      for (let s = 1; s <= maxSteps; s++) {
        localCandidates.push({ dx: baseDx + s * slideStep, dy });
        localCandidates.push({ dx: baseDx - s * slideStep, dy });
      }
    } else {
      const dx = dir === 'W' ? -(alw / 2 + lw / 2 + gapPx) : (alw / 2 + lw / 2 + gapPx);
      const baseDy = preferredLocalOffset ?? 0;
      localCandidates.push({ dx, dy: baseDy });
      const maxSteps = Math.ceil((alh + lh) / slideStep) + 1;
      for (let s = 1; s <= maxSteps; s++) {
        localCandidates.push({ dx, dy: baseDy + s * slideStep });
        localCandidates.push({ dx, dy: baseDy - s * slideStep });
      }
    }

    for (const lc of localCandidates) {
      const sharesWall =
        dir === 'N' || dir === 'S'
          ? Math.min(alw / 2, lc.dx + lw / 2) - Math.max(-alw / 2, lc.dx - lw / 2) >= 24
          : Math.min(alh / 2, lc.dy + lh / 2) - Math.max(-alh / 2, lc.dy - lh / 2) >= 24;
      if (!sharesWall) continue;
      const worldOffset = rotatePoint(lc.dx, lc.dy, rot);
      const cand: ObbRect = {
        cx: acx + worldOffset.x,
        cy: acy + worldOffset.y,
        lw,
        lh,
        rotDeg: rot
      };
      if (!overlapsAnyObb(cand, rooms)) {
        // 距離を空けて配置する場合、親との間を結ぶ廊下経路が他の既存部屋を貫通しないか確認
        if (gapPx > 0) {
          let blocked = false;
          const pLocal =
            dir === 'N'
              ? { x: Math.max(-alw / 2, Math.min(alw / 2, lc.dx)), y: -alh / 2 }
              : dir === 'S'
                ? { x: Math.max(-alw / 2, Math.min(alw / 2, lc.dx)), y: alh / 2 }
                : dir === 'W'
                  ? { x: -alw / 2, y: Math.max(-alh / 2, Math.min(alh / 2, lc.dy)) }
                  : { x: alw / 2, y: Math.max(-alh / 2, Math.min(alh / 2, lc.dy)) };
          const cLocal =
            dir === 'N'
              ? { x: lc.dx, y: lc.dy + lh / 2 }
              : dir === 'S'
                ? { x: lc.dx, y: lc.dy - lh / 2 }
                : dir === 'W'
                  ? { x: lc.dx + lw / 2, y: lc.dy }
                  : { x: lc.dx - lw / 2, y: lc.dy };
          for (const t of [0.25, 0.5, 0.75]) {
            const mx = pLocal.x + (cLocal.x - pLocal.x) * t;
            const my = pLocal.y + (cLocal.y - pLocal.y) * t;
            const wm = rotatePoint(mx, my, rot);
            if (overlapsAnyCircle(acx + wm.x, acy + wm.y, 16, rooms, anchor.id)) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;
        }
        return cand;
      }
    }
    return undefined;
  };

  // 矩形親部屋の指定壁から子円形部屋（厳密な円衝突判定）を配置する
  const findCircleChildFromRect = (
    anchor: PositionedRoom,
    childR: number,
    dir: CardinalDirection,
    preferredLocalOffset?: number,
    baseGapPx = 0,
    strictGapOnly = false
  ): { cx: number; cy: number } | undefined => {
    const rot = anchor.rotationDeg ?? 0;
    const acx = anchor.cx ?? (anchor.x + anchor.width / 2);
    const acy = anchor.cy ?? (anchor.y + anchor.height / 2);
    const alw = anchor.localWidth ?? anchor.width;
    const alh = anchor.localHeight ?? anchor.height;

    const gapTries = strictGapOnly
      ? [baseGapPx]
      : (baseGapPx > 0 ? [baseGapPx, baseGapPx + 48, baseGapPx + 96, baseGapPx + 144] : [0, 48, 96, 144, 192]);
    for (const gap of gapTries) {
      const localCands: Array<{ dx: number; dy: number }> = [];
      if (dir === 'N' || dir === 'S') {
        const dy = dir === 'N' ? -(alh / 2 + childR + gap) : (alh / 2 + childR + gap);
        const baseDx = preferredLocalOffset ?? 0;
        localCands.push({ dx: baseDx, dy });
        localCands.push({ dx: baseDx + ORTHO_HALF_W, dy }, { dx: baseDx - ORTHO_HALF_W, dy });
      } else {
        const dx = dir === 'W' ? -(alw / 2 + childR + gap) : (alw / 2 + childR + gap);
        const baseDy = preferredLocalOffset ?? 0;
        localCands.push({ dx, dy: baseDy });
        localCands.push({ dx, dy: baseDy + ORTHO_HALF_H }, { dx, dy: baseDy - ORTHO_HALF_H });
      }
      for (const lc of localCands) {
        const wOff = rotatePoint(lc.dx, lc.dy, rot);
        const cx = acx + wOff.x;
        const cy = acy + wOff.y;
        if (!overlapsAnyCircle(cx, cy, childR, rooms)) {
          return { cx, cy };
        }
      }
    }
    return undefined;
  };

  // 2つ目以降の円形部屋から子部屋を16方位円周配置（親接続角を予約回避・衝突時は距離延長/空き角探索）
  const placeChildFromCircleRoom = (
    circleAnchor: PositionedRoom,
    childIr: FloorRoomIR,
    explicitDir?: FloorDirection,
    baseGapPx = 0,
    strictOnly = false
  ): boolean => {
    const acx = circleAnchor.cx!;
    const acy = circleAnchor.cy!;
    const ar = circleAnchor.radius!;

    const usedAngles: number[] = [];
    for (const c of ir.connections) {
      const otherId = c.from === circleAnchor.id ? c.to : (c.to === circleAnchor.id ? c.from : undefined);
      if (!otherId) continue;
      const otherPos = roomPosMap.get(otherId);
      if (!otherPos) continue;
      const ox = otherPos.cx ?? (otherPos.x + otherPos.width / 2);
      const oy = otherPos.cy ?? (otherPos.y + otherPos.height / 2);
      usedAngles.push((Math.atan2(oy - acy, ox - acx) * 180) / Math.PI);
    }

    const candidateAngles: number[] = [];
    if (explicitDir) {
      const base = floorDirToAngleDeg(explicitDir);
      candidateAngles.push(base);
      for (let delta = 15; delta <= 180; delta += 15) {
        candidateAngles.push(normalizeDeg180(base + delta));
        candidateAngles.push(normalizeDeg180(base - delta));
      }
    } else {
      const all16 = Array.from({ length: 16 }, (_, k) => normalizeDeg180(-90 + k * 22.5));
      all16.sort((a, b) => {
        const minA = usedAngles.length > 0 ? Math.min(...usedAngles.map((u) => angularDistDeg(a, u))) : 180;
        const minB = usedAngles.length > 0 ? Math.min(...usedAngles.map((u) => angularDistDeg(b, u))) : 180;
        return minB - minA;
      });
      candidateAngles.push(...all16);
    }

    const gapTries = strictOnly
      ? [baseGapPx]
      : (baseGapPx > 0 ? [baseGapPx, baseGapPx + 48, baseGapPx + 96] : [0, 48, 96, 144]);

    const tryAngleAndGap = (ang: number, gap: number): boolean => {
      const rad = (ang * Math.PI) / 180;
      const sz = orthoRoomSize(childIr);
      if (childIr.shape === 'circle') {
        const childR = Math.max(72, Math.min(sz.w, sz.h) / 2);
        const cx = acx + Math.cos(rad) * (ar + gap + childR);
        const cy = acy + Math.sin(rad) * (ar + gap + childR);
        if (!overlapsAnyCircle(cx, cy, childR, rooms)) {
          registerCircleRoom(childIr, cx, cy, childR);
          roomRadialAngle.set(childIr.id, ang);
          return true;
        }
        return false;
      }

      const normA = normalizeDeg180(ang);
      const isRightAngle =
        Math.abs(normA) < 0.5 ||
        Math.abs(normA - 90) < 0.5 ||
        Math.abs(normA + 90) < 0.5 ||
        Math.abs(Math.abs(normA) - 180) < 0.5;
      const isHoriz = Math.abs(normA) < 0.5 || Math.abs(Math.abs(normA) - 180) < 0.5;
      const rotDeg = isRightAngle ? 0 : normalizeRot90(ang);
      const radialHalf = isRightAngle ? (isHoriz ? sz.w / 2 : sz.h / 2) : sz.w / 2;
      const distCenter = ar + gap + radialHalf;
      const candObb: ObbRect = {
        cx: acx + Math.cos(rad) * distCenter,
        cy: acy + Math.sin(rad) * distCenter,
        lw: sz.w,
        lh: sz.h,
        rotDeg
      };
      if (!overlapsAnyObb(candObb, rooms)) {
        registerObbRoom(childIr, candObb);
        roomRadialAngle.set(childIr.id, ang);
        return true;
      }
      return false;
    };

    if (explicitDir) {
      for (const gap of gapTries) {
        if (tryAngleAndGap(candidateAngles[0], gap)) return true;
      }
      if (strictOnly) return false;
      for (const ang of candidateAngles.slice(1)) {
        for (const gap of gapTries) {
          if (tryAngleAndGap(ang, gap)) return true;
        }
      }
    } else {
      for (const gap of gapTries) {
        for (const ang of candidateAngles) {
          if (tryAngleAndGap(ang, gap)) return true;
        }
      }
    }
    return false;
  };

  // 親部屋から向き省略時のローカル既定拡張方向を決定（斜め部屋はハブの外側方向）
  const resolveLocalFallbackDir = (anchor: PositionedRoom): CardinalDirection => {
    const rot = anchor.rotationDeg ?? 0;
    const radial = roomRadialAngle.get(anchor.id);
    if (radial === undefined) return 'E';
    if (Math.abs(rot) > 0.5) {
      const diffRad = ((radial - rot) * Math.PI) / 180;
      return Math.cos(diffRad) >= 0 ? 'E' : 'W';
    }
    return angleToCardinalQuick(radial);
  };

  // ハブの先の部屋（2ホップ目以降）を親部屋のローカル座標系（回転角継承・OBB）で展開
  // 2パス方式: Pass 1 (strictOnly=true) で指定方向・指定距離のまま置ける部屋を優先確定し、
  // 他部屋の明示 dir 席をフォールバック配置で奪わないようにする。
  const runExtensionPass = (strictOnly: boolean): boolean => {
    let progressed = false;

    for (const conn of ir.connections) {
      const pFrom = roomPosMap.get(conn.from);
      const pTo = roomPosMap.get(conn.to);
      if ((!pFrom && !pTo) || (pFrom && pTo)) continue;

      const anchor = pFrom ?? pTo!;
      const targetId = pFrom ? conn.to : conn.from;
      const targetRoom = roomMap.get(targetId);
      if (!targetRoom || roomPosMap.has(targetId)) continue;

      const explicitRaw = pFrom
        ? conn.dir
        : (conn.dir ? oppositeFloorDir(conn.dir) : undefined);
      const connGapPx = parseFloorCorridorDistancePx(conn.distance, ir.metadata.distance);

      // 2つ目以降の円形部屋から接続される子部屋は 16 方位円周スロットで再帰展開
      if (anchor.shape === 'circle' && anchor.radius !== undefined) {
        if (placeChildFromCircleRoom(anchor, targetRoom, explicitRaw, connGapPx, strictOnly)) {
          progressed = true;
        }
        continue;
      }

      const explicitDir: CardinalDirection | undefined = explicitRaw
        ? floorDirToCardinal(explicitRaw)
        : undefined;

      const fallbackDir = resolveLocalFallbackDir(anchor);
      const primaryDir = explicitDir ?? fallbackDir;

      // 矩形親部屋から子円形部屋を接続する場合は厳密な円衝突判定で配置
      if (targetRoom.shape === 'circle') {
        const sz = orthoRoomSize(targetRoom);
        const childR = Math.max(72, Math.min(sz.w, sz.h) / 2);
        const dirOrder: CardinalDirection[] = [
          primaryDir,
          ...(['E', 'W', 'N', 'S'] as CardinalDirection[]).filter((d) => d !== primaryDir)
        ];
        let placedCenter = findCircleChildFromRect(anchor, childR, primaryDir, 0, connGapPx, strictOnly);
        if (!placedCenter && !strictOnly) {
          for (const altDir of dirOrder.slice(1)) {
            placedCenter = findCircleChildFromRect(anchor, childR, altDir, 0, connGapPx, false);
            if (placedCenter) break;
          }
        }
        if (placedCenter) {
          registerCircleRoom(targetRoom, placedCenter.cx, placedCenter.cy, childR);
          const parentRad = roomRadialAngle.get(anchor.id);
          if (parentRad !== undefined) {
            roomRadialAngle.set(targetRoom.id, parentRad);
          }
          progressed = true;
        }
        continue;
      }

      // 同じ親・同じ目標ローカル方角に接続する未配置の矩形兄弟部屋を収集
      const siblings: Array<{ room: FloorRoomIR; gapPx: number }> = [];
      const seenSibIds = new Set<string>();
      for (const c2 of ir.connections) {
        const f2 = roomPosMap.get(c2.from);
        const t2 = roomPosMap.get(c2.to);
        if ((!f2 && !t2) || (f2 && t2)) continue;
        const anc2 = f2 ?? t2!;
        if (anc2.id !== anchor.id) continue;
        const tid2 = f2 ? c2.to : c2.from;
        if (roomPosMap.has(tid2) || seenSibIds.has(tid2)) continue;
        const raw2 = f2 ? c2.dir : (c2.dir ? oppositeFloorDir(c2.dir) : undefined);
        const dir2: CardinalDirection = (raw2 ? floorDirToCardinal(raw2) : undefined) ?? fallbackDir;
        if (dir2 !== primaryDir) continue;
        const r2 = roomMap.get(tid2);
        if (r2 && r2.shape !== 'circle') {
          seenSibIds.add(tid2);
          siblings.push({
            room: r2,
            gapPx: parseFloorCorridorDistancePx(c2.distance, ir.metadata.distance)
          });
        }
      }

      if (siblings.length > 0) {
        const sizes = siblings.map((s) => orthoRoomSize(s.room));
        const isNS = primaryDir === 'N' || primaryDir === 'S';
        const parentSpan = isNS ? (anchor.localWidth ?? anchor.width) : (anchor.localHeight ?? anchor.height);
        const totalSpan = sizes.reduce((acc, s) => acc + (isNS ? s.w : s.h), 0);
        const wallAlign: FloorAlignMode = anchor.room.align ?? ir.metadata.align ?? 'center';
        const freeSpace = Math.max(0, parentSpan - totalSpan);

        let localEdgeCursor = -totalSpan / 2;
        let gapSpan = 0;
        if (wallAlign === 'start') {
          localEdgeCursor = -parentSpan / 2;
        } else if (wallAlign === 'end') {
          localEdgeCursor = parentSpan / 2 - totalSpan;
        } else if (wallAlign === 'even') {
          gapSpan = freeSpace / (siblings.length + 1);
          localEdgeCursor = -parentSpan / 2 + gapSpan;
        }

        const dirOrder: CardinalDirection[] = [
          primaryDir,
          ...(['E', 'W', 'N', 'S'] as CardinalDirection[]).filter((d) => d !== primaryDir)
        ];

        for (let idx = 0; idx < siblings.length; idx++) {
          const sib = siblings[idx].room;
          const sibGap = siblings[idx].gapPx;
          const sz = sizes[idx];
          const span = isNS ? sz.w : sz.h;
          const preferredCenterOffset = localEdgeCursor + span / 2;

          let placedObb = findLocalAdjacentPlacement(anchor, sz.w, sz.h, primaryDir, preferredCenterOffset, sibGap);
          if (!placedObb && !strictOnly) {
            for (const extraGap of [32, 64, 96, 144]) {
              placedObb = findLocalAdjacentPlacement(anchor, sz.w, sz.h, primaryDir, preferredCenterOffset, sibGap + extraGap);
              if (placedObb) break;
            }
          }
          if (!placedObb && !strictOnly) {
            for (const extraGap of [0, 32, 64, 96]) {
              for (const altDir of dirOrder.slice(1)) {
                placedObb = findLocalAdjacentPlacement(anchor, sz.w, sz.h, altDir, undefined, sibGap + extraGap);
                if (placedObb) break;
              }
              if (placedObb) break;
            }
          }
          if (placedObb) {
            registerObbRoom(sib, placedObb);
            const parentRad = roomRadialAngle.get(anchor.id);
            if (parentRad !== undefined && Math.abs(placedObb.rotDeg) > 0.5) {
              roomRadialAngle.set(sib.id, parentRad);
            }
            progressed = true;
          }
          localEdgeCursor += span + gapSpan;
        }
      }
    }

    return progressed;
  };

  let extProgress = true;
  while (extProgress && roomPosMap.size < ir.rooms.length) {
    extProgress = runExtensionPass(true);
    if (!extProgress) {
      extProgress = runExtensionPass(false);
    }

    // 独立コンポーネントが残っていれば右外側へ配置
    if (!extProgress && roomPosMap.size < ir.rooms.length) {
      const unplaced = ir.rooms.find((r) => !roomPosMap.has(r.id));
      if (unplaced) {
        let maxRx = hubR;
        for (const r of rooms) maxRx = Math.max(maxRx, r.x + r.width);
        const { w, h } = orthoRoomSize(unplaced);
        registerObbRoom(unplaced, { cx: maxRx + 36 + w / 2, cy: 0, lw: w, lh: h, rotDeg: 0 });
        extProgress = true;
      }
    }
  }

  // ドア・窓・建築廊下の仮配置（ハブ原点座標系）
  const windows: PositionedFloorWindow[] = [];
  const doors: PositionedFloorDoor[] = [];
  const corridors: PositionedFloorCorridor[] = [];
  const doorPointByRoomPair = new Map<string, Point2D>();
  const extraEdges: PositionedEdge[] = [];
  const doorArcBoxes: BoxRect[] = [];

  const chooseRadialSwingAngle = (
    open: string | undefined,
    inwardAngleDeg: number,
    outwardAngleDeg: number
  ): number => {
    if (open === 'N' || open === 'S' || open === 'E' || open === 'W') {
      const targetAngle = dirToAngleDeg(open);
      return angularDistDeg(targetAngle, outwardAngleDeg) <= angularDistDeg(targetAngle, inwardAngleDeg)
        ? outwardAngleDeg
        : inwardAngleDeg;
    }
    return open?.startsWith('out') ? outwardAngleDeg : inwardAngleDeg;
  };

  const angleToCardinal = (deg: number): CardinalDirection => {
    const n = normalizeDeg180(deg);
    if (n >= -45 && n < 45) return 'E';
    if (n >= 45 && n < 135) return 'S';
    if (n >= -135 && n < -45) return 'N';
    return 'W';
  };

  // ハブ円周スロットのドア・窓を生成
  for (const s of slots) {
    const rad = (s.angleDeg * Math.PI) / 180;
    const px = Math.cos(rad) * hubR;
    const py = Math.sin(rad) * hubR;
    const tangentDeg = normalizeDeg180(s.angleDeg + 90);
    const outwardDeg = normalizeDeg180(s.angleDeg);
    const inwardDeg = normalizeDeg180(s.angleDeg + 180);

    if (s.kind === 'room') {
      const conn = s.conn;
      if (conn.kind === 'wall') continue;
      const distPx = parseFloorCorridorDistancePx(conn.distance, ir.metadata.distance);
      if (distPx > 0) {
        const rFrom = roomPosMap.get(conn.from);
        const rTo = roomPosMap.get(conn.to);
        if (rFrom && rTo) {
          corridors.push(buildFloorCorridor(conn, rFrom, rTo, ir.metadata.route));
        }
        continue;
      }
      const doorWidth = conn.kind === 'double' ? 44 : 34;
      const hingeSide: 'start' | 'end' = conn.open?.includes('right') ? 'end' : 'start';
      // from === hub のとき、in は外側（接続先部屋）、out は内側（ハブ側）
      const defaultIn = conn.from === hub.id ? outwardDeg : inwardDeg;
      const defaultOut = conn.from === hub.id ? inwardDeg : outwardDeg;
      const swingAngleDeg = chooseRadialSwingAngle(conn.open, defaultIn, defaultOut);
      const door: PositionedFloorDoor = {
        id: conn.id,
        connection: conn,
        x: px,
        y: py,
        width: doorWidth,
        orientation: Math.abs(Math.cos((tangentDeg * Math.PI) / 180)) >= 0.5 ? 'H' : 'V',
        swingDir: angleToCardinal(swingAngleDeg),
        hingeSide,
        angleDeg: tangentDeg,
        swingAngleDeg
      };
      doors.push(door);
      doorPointByRoomPair.set(`${conn.from}::${conn.to}`, { x: px, y: py });
      doorPointByRoomPair.set(`${conn.to}::${conn.from}`, { x: px, y: py });
    } else if (s.kind === 'door') {
      const ext = s.extDoor;
      if (ext.kind === 'wall') continue;
      const doorWidth = ext.kind === 'double' ? 44 : 34;
      const hingeSide: 'start' | 'end' = ext.open?.includes('right') ? 'end' : 'start';
      // 外部ドアは既定 (in) で円形部屋内側へ、out で建物外側へ開く
      const swingAngleDeg = chooseRadialSwingAngle(ext.open, inwardDeg, outwardDeg);
      doors.push({
        id: ext.id,
        connection: {
          id: ext.id,
          from: hub.id,
          to: '__outside__',
          kind: ext.kind,
          dir: angleToCardinal(outwardDeg),
          open: ext.open,
          status: ext.status,
          label: ext.label,
          attributes: ext.attributes
        },
        x: px,
        y: py,
        width: doorWidth,
        orientation: Math.abs(Math.cos((tangentDeg * Math.PI) / 180)) >= 0.5 ? 'H' : 'V',
        swingDir: angleToCardinal(swingAngleDeg),
        hingeSide,
        angleDeg: tangentDeg,
        swingAngleDeg
      });
    } else {
      const w = s.win;
      const len = 42;
      windows.push({
        id: w.id,
        window: w,
        x: px - len / 2,
        y: py,
        length: len,
        wall: angleToCardinal(outwardDeg),
        cx: px,
        cy: py,
        angleDeg: tangentDeg,
        outwardAngleDeg: outwardDeg
      });
    }
  }

  // ハブ以外の部屋の窓・外部ドアをローカル壁座標から回転配置
  for (const rPos of rooms) {
    if (rPos.id === hub.id) continue;
    const rot = rPos.rotationDeg ?? 0;
    const lw = rPos.localWidth ?? rPos.width;
    const lh = rPos.localHeight ?? rPos.height;
    const rcx = rPos.cx ?? (rPos.x + rPos.width / 2);
    const rcy = rPos.cy ?? (rPos.y + rPos.height / 2);

    type LocalFixture =
      | { kind: 'window'; win: FloorRoomIR['windows'][number] }
      | { kind: 'door'; extDoor: NonNullable<FloorRoomIR['doors']>[number] };
    const byWall = new Map<CardinalDirection, LocalFixture[]>();
    for (const w of rPos.room.windows) {
      const cw = floorDirToCardinal(w.wall);
      const list = byWall.get(cw) ?? [];
      list.push({ kind: 'window', win: w });
      byWall.set(cw, list);
    }
    for (const d of rPos.room.doors ?? []) {
      const cw = floorDirToCardinal(d.wall);
      const list = byWall.get(cw) ?? [];
      list.push({ kind: 'door', extDoor: d });
      byWall.set(cw, list);
    }

    for (const [wall, list] of byWall.entries()) {
      for (let i = 0; i < list.length; i++) {
        const ratio = (i + 1) / (list.length + 1);
        let localX = 0;
        let localY = 0;
        let localTangent = 0;
        let localOutward = -90;
        if (wall === 'N') {
          localX = -lw / 2 + lw * ratio;
          localY = -lh / 2;
          localTangent = 0;
          localOutward = -90;
        } else if (wall === 'S') {
          localX = -lw / 2 + lw * ratio;
          localY = lh / 2;
          localTangent = 0;
          localOutward = 90;
        } else if (wall === 'E') {
          localX = lw / 2;
          localY = -lh / 2 + lh * ratio;
          localTangent = 90;
          localOutward = 0;
        } else {
          localX = -lw / 2;
          localY = -lh / 2 + lh * ratio;
          localTangent = 90;
          localOutward = 180;
        }

        const rotated = rotatePoint(localX, localY, rot);
        const wx = rcx + rotated.x;
        const wy = rcy + rotated.y;
        const worldTangent = normalizeDeg180(localTangent + rot);
        const worldOutward = normalizeDeg180(localOutward + rot);
        const worldInward = normalizeDeg180(worldOutward + 180);
        const fixture = list[i];

        if (fixture.kind === 'window') {
          const w = fixture.win;
          const len = 42;
          windows.push({
            id: w.id,
            window: w,
            x: wx - len / 2,
            y: wy,
            length: len,
            wall: angleToCardinal(worldOutward),
            cx: wx,
            cy: wy,
            angleDeg: worldTangent,
            outwardAngleDeg: worldOutward
          });
        } else {
          const ext = fixture.extDoor;
          if (ext.kind === 'wall') continue;
          const doorWidth = ext.kind === 'double' ? 44 : 34;
          const hingeSide: 'start' | 'end' = ext.open?.includes('right') ? 'end' : 'start';
          const swingAngleDeg = chooseRadialSwingAngle(ext.open, worldInward, worldOutward);
          doors.push({
            id: ext.id,
            connection: {
              id: ext.id,
              from: rPos.id,
              to: '__outside__',
              kind: ext.kind,
              dir: angleToCardinal(worldOutward),
              open: ext.open,
              status: ext.status,
              label: ext.label,
              attributes: ext.attributes
            },
            x: wx,
            y: wy,
            width: doorWidth,
            orientation: Math.abs(Math.cos((worldTangent * Math.PI) / 180)) >= 0.5 ? 'H' : 'V',
            swingDir: angleToCardinal(swingAngleDeg),
            hingeSide,
            angleDeg: worldTangent,
            swingAngleDeg
          });
        }
      }
    }
  }

  // ハブ以外の部屋間接続（周囲部屋同士の接続や外側延長接続）
  for (const conn of ir.connections) {
    if (hubConnections.has(conn.id) || conn.kind === 'wall') continue;
    const rFrom = roomPosMap.get(conn.from);
    const rTo = roomPosMap.get(conn.to);
    if (!rFrom || !rTo) continue;

    // 同一回転角の矩形部屋同士（直交 0° 同士・斜め回転同士共通）はローカル座標系で共有壁中点を算出
    const rotFrom = rFrom.rotationDeg ?? 0;
    const rotTo = rTo.rotationDeg ?? 0;
    const sameAngleRect =
      Math.abs(normalizeDeg180(rotFrom - rotTo)) < 0.5 &&
      rFrom.shape !== 'circle' &&
      rTo.shape !== 'circle';

    if (sameAngleRect) {
      const doorWidth = conn.kind === 'double' ? 44 : 34;
      const hingeSide: 'start' | 'end' = conn.open?.includes('right') ? 'end' : 'start';
      const fc = { x: rFrom.cx ?? (rFrom.x + rFrom.width / 2), y: rFrom.cy ?? (rFrom.y + rFrom.height / 2) };
      const tc = { x: rTo.cx ?? (rTo.x + rTo.width / 2), y: rTo.cy ?? (rTo.y + rTo.height / 2) };
      const rel = rotatePoint(tc.x - fc.x, tc.y - fc.y, -rotFrom);
      const fw = rFrom.localWidth ?? rFrom.width;
      const fh = rFrom.localHeight ?? rFrom.height;
      const tw = rTo.localWidth ?? rTo.width;
      const th = rTo.localHeight ?? rTo.height;

      // ローカル水平共有壁（上下隣接）
      const toBelow = Math.abs(rel.y - (fh / 2 + th / 2)) <= 4;
      const toAbove = Math.abs(rel.y + (fh / 2 + th / 2)) <= 4;
      if (toBelow || toAbove) {
        const ovStart = Math.max(-fw / 2, rel.x - tw / 2);
        const ovEnd = Math.min(fw / 2, rel.x + tw / 2);
        if (ovEnd - ovStart >= 24) {
          const localMx = (ovStart + ovEnd) / 2;
          const localMy = toBelow ? fh / 2 : -fh / 2;
          const worldPt = rotatePoint(localMx, localMy, rotFrom);
          const mx = fc.x + worldPt.x;
          const my = fc.y + worldPt.y;
          const tangentDeg = normalizeDeg180(rotFrom);
          const toAngle = normalizeDeg180((toBelow ? 90 : -90) + rotFrom);
          const swingAngleDeg = chooseRadialSwingAngle(conn.open, toAngle, normalizeDeg180(toAngle + 180));
          doors.push({
            id: conn.id,
            connection: conn,
            x: mx,
            y: my,
            width: doorWidth,
            orientation: Math.abs(Math.cos((tangentDeg * Math.PI) / 180)) >= 0.5 ? 'H' : 'V',
            swingDir: angleToCardinal(swingAngleDeg),
            hingeSide,
            angleDeg: tangentDeg,
            swingAngleDeg
          });
          doorPointByRoomPair.set(`${conn.from}::${conn.to}`, { x: mx, y: my });
          doorPointByRoomPair.set(`${conn.to}::${conn.from}`, { x: mx, y: my });
          continue;
        }
      }

      // ローカル垂直共有壁（左右隣接）
      const toRight = Math.abs(rel.x - (fw / 2 + tw / 2)) <= 4;
      const toLeft = Math.abs(rel.x + (fw / 2 + tw / 2)) <= 4;
      if (toRight || toLeft) {
        const ovStart = Math.max(-fh / 2, rel.y - th / 2);
        const ovEnd = Math.min(fh / 2, rel.y + th / 2);
        if (ovEnd - ovStart >= 24) {
          const localMx = toRight ? fw / 2 : -fw / 2;
          const localMy = (ovStart + ovEnd) / 2;
          const worldPt = rotatePoint(localMx, localMy, rotFrom);
          const mx = fc.x + worldPt.x;
          const my = fc.y + worldPt.y;
          const tangentDeg = normalizeDeg180(90 + rotFrom);
          const toAngle = normalizeDeg180((toRight ? 0 : 180) + rotFrom);
          const swingAngleDeg = chooseRadialSwingAngle(conn.open, toAngle, normalizeDeg180(toAngle + 180));
          doors.push({
            id: conn.id,
            connection: conn,
            x: mx,
            y: my,
            width: doorWidth,
            orientation: Math.abs(Math.cos((tangentDeg * Math.PI) / 180)) >= 0.5 ? 'H' : 'V',
            swingDir: angleToCardinal(swingAngleDeg),
            hingeSide,
            angleDeg: tangentDeg,
            swingAngleDeg
          });
          doorPointByRoomPair.set(`${conn.from}::${conn.to}`, { x: mx, y: my });
          doorPointByRoomPair.set(`${conn.to}::${conn.from}`, { x: mx, y: my });
          continue;
        }
      }
    }

    const fc = { x: rFrom.cx ?? (rFrom.x + rFrom.width / 2), y: rFrom.cy ?? (rFrom.y + rFrom.height / 2) };
    const tc = { x: rTo.cx ?? (rTo.x + rTo.width / 2), y: rTo.cy ?? (rTo.y + rTo.height / 2) };
    const dx = tc.x - fc.x;
    const dy = tc.y - fc.y;
    const dist = Math.hypot(dx, dy);

    // どちらかが円形部屋で密着している場合は円周接点へドア／開口部を配置
    const circleTouching = (() => {
      if (rFrom.shape === 'circle' && rFrom.radius !== undefined) {
        const otherPort = getRoomWallPort(rTo, fc);
        const dPort = Math.hypot(otherPort.pt.x - fc.x, otherPort.pt.y - fc.y);
        if (Math.abs(dPort - rFrom.radius) <= 10) {
          const ang = (Math.atan2(otherPort.pt.y - fc.y, otherPort.pt.x - fc.x) * 180) / Math.PI;
          return {
            mx: fc.x + Math.cos((ang * Math.PI) / 180) * rFrom.radius,
            my: fc.y + Math.sin((ang * Math.PI) / 180) * rFrom.radius,
            toAngle: ang
          };
        }
      }
      if (rTo.shape === 'circle' && rTo.radius !== undefined) {
        const otherPort = getRoomWallPort(rFrom, tc);
        const dPort = Math.hypot(otherPort.pt.x - tc.x, otherPort.pt.y - tc.y);
        if (Math.abs(dPort - rTo.radius) <= 10) {
          const angFromTo = (Math.atan2(tc.y - otherPort.pt.y, tc.x - otherPort.pt.x) * 180) / Math.PI;
          const angToFrom = normalizeDeg180(angFromTo + 180);
          return {
            mx: tc.x + Math.cos((angToFrom * Math.PI) / 180) * rTo.radius,
            my: tc.y + Math.sin((angToFrom * Math.PI) / 180) * rTo.radius,
            toAngle: angFromTo
          };
        }
      }
      return undefined;
    })();

    if (circleTouching) {
      const tangentDeg = normalizeDeg180(circleTouching.toAngle + 90);
      const swingAngleDeg = chooseRadialSwingAngle(
        conn.open,
        circleTouching.toAngle,
        normalizeDeg180(circleTouching.toAngle + 180)
      );
      const doorWidth = conn.kind === 'double' ? 44 : 34;
      const hingeSide: 'start' | 'end' = conn.open?.includes('right') ? 'end' : 'start';
      doors.push({
        id: conn.id,
        connection: conn,
        x: circleTouching.mx,
        y: circleTouching.my,
        width: doorWidth,
        orientation: Math.abs(Math.cos((tangentDeg * Math.PI) / 180)) >= 0.5 ? 'H' : 'V',
        swingDir: angleToCardinal(swingAngleDeg),
        hingeSide,
        angleDeg: tangentDeg,
        swingAngleDeg
      });
      doorPointByRoomPair.set(`${conn.from}::${conn.to}`, { x: circleTouching.mx, y: circleTouching.my });
      doorPointByRoomPair.set(`${conn.to}::${conn.from}`, { x: circleTouching.mx, y: circleTouching.my });
    } else if (dist > 1) {
      // 離れた部屋間・距離指定・ループ接続は点線ではなく建築廊下（二重壁＋床塗り）で接続
      const cor = buildFloorCorridor(conn, rFrom, rTo, ir.metadata.route);
      corridors.push(cor);
      const midPt = cor.points[Math.floor(cor.points.length / 2)];
      doorPointByRoomPair.set(`${conn.from}::${conn.to}`, midPt);
      doorPointByRoomPair.set(`${conn.to}::${conn.from}`, midPt);
    }
  }

  // 全要素の最小座標からキャンバス原点 (padding + 28, padding + 28) へ平行移動
  let minX = Infinity;
  let minY = Infinity;
  for (const r of rooms) {
    minX = Math.min(minX, r.x);
    minY = Math.min(minY, r.y);
  }
  for (const d of doors) {
    minX = Math.min(minX, d.x - d.width - 12);
    minY = Math.min(minY, d.y - d.width - 12);
  }
  for (const w of windows) {
    const wx = w.cx ?? w.x;
    const wy = w.cy ?? w.y;
    minX = Math.min(minX, wx - 36);
    minY = Math.min(minY, wy - 24);
  }
  for (const cor of corridors) {
    for (const pt of cor.points) {
      minX = Math.min(minX, pt.x - cor.width);
      minY = Math.min(minY, pt.y - cor.width);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
  }
  const shiftX = padding + 20 - minX;
  const shiftY = padding + 20 - minY;

  for (const r of rooms) {
    r.x += shiftX;
    r.y += shiftY;
    if (r.cx !== undefined) r.cx += shiftX;
    if (r.cy !== undefined) r.cy += shiftY;
  }
  for (const w of windows) {
    w.x += shiftX;
    w.y += shiftY;
    if (w.cx !== undefined) w.cx += shiftX;
    if (w.cy !== undefined) w.cy += shiftY;
  }
  for (const d of doors) {
    d.x += shiftX;
    d.y += shiftY;
    doorArcBoxes.push({
      x: d.x - d.width,
      y: d.y - d.width,
      width: d.width * 2,
      height: d.width * 2
    });
  }
  for (const [k, pt] of doorPointByRoomPair.entries()) {
    doorPointByRoomPair.set(k, { x: pt.x + shiftX, y: pt.y + shiftY });
  }
  for (const e of extraEdges) {
    e.points = e.points.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY }));
  }
  for (const cor of corridors) {
    cor.points = cor.points.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY }));
  }

  // 室内要素（家具・人物）の水平パッキング（回転部屋・円形部屋の両方で常に水平 0° 維持）
  const items: PositionedFloorItem[] = [];
  const nodes: PositionedPersonNode[] = [];
  const personMap = new Map(ir.nodes.map((n) => [n.id, n]));
  const targetBoxes = new Map<string, BoxRect>();
  const occupiedBoxes: BoxRect[] = [];

  for (const rPos of rooms) {
    targetBoxes.set(rPos.id, { x: rPos.x, y: rPos.y, width: rPos.width, height: rPos.height });

    interface RoomElementEntry {
      kind: 'item' | 'person';
      id: string;
      at?: CompassPosition;
      overlap?: boolean;
      dir?: CompassPosition;
      iconCenterOffsetY: number;
      prevId?: string;
      width: number;
      height: number;
      itemIdx?: number;
      personId?: string;
    }

    const entries: RoomElementEntry[] = [];
    let lastEntryId: string | undefined;
    rPos.room.items.forEach((it, idx) => {
      const sz = measureItemBox(it.label, it.shape);
      entries.push({
        kind: 'item',
        id: it.id,
        at: it.at,
        overlap: it.overlap,
        dir: it.dir,
        iconCenterOffsetY: itemIconCenterOffsetY(it, sz.height),
        prevId: lastEntryId,
        width: sz.width,
        height: sz.height,
        itemIdx: idx
      });
      lastEntryId = it.id;
    });
    for (const pid of rPos.room.personIds) {
      const p = personMap.get(pid);
      if (!p) continue;
      const sz = measureFloorPersonBox(p.name, p.role, p.status);
      entries.push({
        kind: 'person',
        id: p.id,
        at: p.at,
        overlap: p.overlap,
        iconCenterOffsetY: sz.height / 2,
        prevId: lastEntryId,
        width: sz.width,
        height: sz.height,
        personId: p.id
      });
      lastEntryId = p.id;
    }

    const normalEntries = entries.filter((e) => !e.overlap);
    const overlapEntries = entries.filter((e) => e.overlap);

    const usedSlots = new Set<CompassPosition>();
    for (const e of normalEntries) if (e.at) usedSlots.add(e.at);
    const slotGroups = new Map<CompassPosition, RoomElementEntry[]>();
    for (const e of normalEntries) {
      let slot = e.at;
      if (!slot) {
        slot = FALLBACK_COMPASS_ORDER.find((c) => !usedSlots.has(c)) ?? 'C';
        usedSlots.add(slot);
      }
      const list = slotGroups.get(slot) ?? [];
      list.push(e);
      slotGroups.set(slot, list);
    }

    const rcx = rPos.cx ?? (rPos.x + rPos.width / 2);
    const rcy = rPos.cy ?? (rPos.y + rPos.height / 2);
    const rot = rPos.rotationDeg ?? 0;
    const roomLocalBoxes: BoxRect[] = [];
    const placedCenterById = new Map<string, { cx: number; iconCy: number; dir?: CompassPosition }>();

    const resolveRadialSlotAnchor = (slot: CompassPosition): Point2D => {
      if (rPos.shape === 'circle' && rPos.radius !== undefined) {
        const innerR = rPos.radius * 0.52;
        if (slot === 'C') {
          return { x: rcx, y: rcy };
        }
        const slotDegMap: Record<Exclude<CompassPosition, 'C'>, number> = {
          N: -90, NE: -45, E: 0, SE: 45, S: 90, SW: 135, W: 180, NW: -135
        };
        const sRad = (slotDegMap[slot] * Math.PI) / 180;
        return {
          x: rcx + Math.cos(sRad) * innerR,
          y: rcy + Math.sin(sRad) * innerR + (slot === 'N' ? 14 : 0)
        };
      }
      const lw = rPos.localWidth ?? rPos.width;
      const lh = rPos.localHeight ?? rPos.height;
      const anchor = compassAnchor(slot);
      const localDx = (anchor.rx - 0.5) * Math.max(40, lw - 52);
      const localDy = (anchor.ry - 0.5) * Math.max(36, lh - 56) + 8;
      const rotPt = rotatePoint(localDx, localDy, rot);
      const radialDeg = roomRadialAngle.get(rPos.id);
      const outShift = radialDeg !== undefined && slot === 'C' ? 12 : 0;
      const outRad = ((radialDeg ?? 0) * Math.PI) / 180;
      return {
        x: rcx + rotPt.x + Math.cos(outRad) * outShift,
        y: rcy + rotPt.y + Math.sin(outRad) * outShift
      };
    };

    // この部屋の内側へ開くドアの開閉アーク領域を簡易回避ボックスとして登録
    for (const d of doors) {
      if (d.connection.from !== rPos.id && d.connection.to !== rPos.id) continue;
      const sRad = ((d.swingAngleDeg ?? 0) * Math.PI) / 180;
      const arcCx = d.x + Math.cos(sRad) * (d.width * 0.55);
      const arcCy = d.y + Math.sin(sRad) * (d.width * 0.55);
      const halfArc = d.width * 0.45;
      roomLocalBoxes.push({
        x: arcCx - halfArc,
        y: arcCy - halfArc,
        width: halfArc * 2,
        height: halfArc * 2
      });
    }

    for (const [slot, list] of slotGroups.entries()) {
      const anchorWorld = resolveRadialSlotAnchor(slot);
      const totalH = list.reduce((sum, e) => sum + e.height, 0) + Math.max(0, list.length - 1) * 6;
      let cursorY = anchorWorld.y - totalH / 2;

      for (const e of list) {
        let bx = anchorWorld.x - e.width / 2;
        let by = cursorY;

        for (let attempt = 0; attempt < 4; attempt++) {
          const hit = roomLocalBoxes.find((other) => boxesOverlap({ x: bx, y: by, width: e.width, height: e.height }, other, 4));
          if (!hit) break;
          by = hit.y + hit.height + 6;
        }

        const finalBox: BoxRect = { x: bx, y: by, width: e.width, height: e.height };
        roomLocalBoxes.push(finalBox);
        targetBoxes.set(e.id, finalBox);
        occupiedBoxes.push(finalBox);
        placedCenterById.set(e.id, {
          cx: bx + e.width / 2,
          iconCy: by + e.iconCenterOffsetY,
          dir: e.dir
        });

        if (e.kind === 'item' && e.itemIdx !== undefined) {
          const itemIr = rPos.room.items[e.itemIdx];
          items.push({ id: itemIr.id, item: itemIr, x: bx, y: by, width: e.width, height: e.height });
        } else if (e.kind === 'person' && e.personId) {
          const personIr = personMap.get(e.personId)!;
          nodes.push({ id: personIr.id, node: personIr, x: bx, y: by, width: e.width, height: e.height });
        }
        cursorY += e.height + 6;
      }
    }

    // 重ね描き要素（overlap: true）：衝突回避を行わず、at 省略時は直前要素の中心へ重ね配置
    for (const e of overlapEntries) {
      let bx: number;
      let by: number;
      let inheritedDir = e.dir;
      const prevInfo = !e.at && e.prevId ? placedCenterById.get(e.prevId) : undefined;
      if (prevInfo) {
        bx = prevInfo.cx - e.width / 2;
        by = prevInfo.iconCy - e.iconCenterOffsetY;
        if (!inheritedDir && prevInfo.dir) inheritedDir = prevInfo.dir;
      } else {
        const anchorWorld = resolveRadialSlotAnchor(e.at ?? 'C');
        bx = anchorWorld.x - e.width / 2;
        by = anchorWorld.y - e.height / 2;
      }

      const finalBox: BoxRect = { x: bx, y: by, width: e.width, height: e.height };
      targetBoxes.set(e.id, finalBox);
      occupiedBoxes.push(finalBox);
      placedCenterById.set(e.id, {
        cx: bx + e.width / 2,
        iconCy: by + e.iconCenterOffsetY,
        dir: inheritedDir
      });

      if (e.kind === 'item' && e.itemIdx !== undefined) {
        const rawItemIr = rPos.room.items[e.itemIdx];
        const itemIr = inheritedDir && !rawItemIr.dir ? { ...rawItemIr, dir: inheritedDir } : rawItemIr;
        items.push({ id: itemIr.id, item: itemIr, x: bx, y: by, width: e.width, height: e.height });
      } else if (e.kind === 'person' && e.personId) {
        const personIr = personMap.get(e.personId)!;
        nodes.push({ id: personIr.id, node: personIr, x: bx, y: by, width: e.width, height: e.height });
      }
    }
  }

  // Z-order ソート（z 昇順、同一 z は記述順を維持）
  items.sort((a, b) => (a.item.z ?? 0) - (b.item.z ?? 0));
  nodes.sort((a, b) => (a.node.z ?? 0) - (b.node.z ?? 0));

  // 部屋に属さない人物を右外側に配置
  let maxRoomX = 0;
  let maxRoomY = 0;
  for (const r of rooms) {
    maxRoomX = Math.max(maxRoomX, r.x + r.width);
    maxRoomY = Math.max(maxRoomY, r.y + r.height);
  }
  let strayY = padding + 20;
  const strayX = maxRoomX + 24;
  for (const p of ir.nodes) {
    if (targetBoxes.has(p.id)) continue;
    const sz = measureFloorPersonBox(p.name, p.role, p.status);
    const box: BoxRect = { x: strayX, y: strayY, width: sz.width, height: sz.height };
    targetBoxes.set(p.id, box);
    occupiedBoxes.push(box);
    nodes.push({ id: p.id, node: p, x: box.x, y: box.y, width: box.width, height: box.height });
    strayY += sz.height + 16;
  }

  // ドアラベル衝突回避
  occupiedBoxes.push(...doorArcBoxes);
  for (const d of doors) {
    if (!d.connection.label) continue;
    const doorLblMetrics = measureTextBlock(d.connection.label, 10);
    const lw = doorLblMetrics.width + 12;
    const lh = Math.max(18, doorLblMetrics.height + 6);
    const sRad = ((d.swingAngleDeg ?? 0) * Math.PI) / 180;
    const oppX = -Math.cos(sRad);
    const oppY = -Math.sin(sRad);
    const cands: BoxRect[] = [
      { x: d.x + oppX * 26 - lw / 2, y: d.y + oppY * 26 - lh / 2, width: lw, height: lh },
      { x: d.x - oppX * (d.width + 16) - lw / 2, y: d.y - oppY * (d.width + 16) - lh / 2, width: lw, height: lh },
      { x: d.x - lw / 2, y: d.y - lh - 14, width: lw, height: lh },
      { x: d.x - lw / 2, y: d.y + 14, width: lw, height: lh }
    ];
    const chosen = cands.find((c) => !occupiedBoxes.some((u) => boxesOverlap(c, u, 3))) ?? cands[0];
    d.labelBox = chosen;
    occupiedBoxes.push(chosen);
  }

  // 動線・視線矢印エッジ生成
  const edges: PositionedEdge[] = [...extraEdges];
  for (const edge of ir.edges) {
    const fromBox = targetBoxes.get(edge.from);
    const toBox = targetBoxes.get(edge.to);
    if (!fromBox || !toBox) continue;
    const pFrom: Point2D = { x: fromBox.x + fromBox.width / 2, y: fromBox.y + fromBox.height / 2 };
    const pTo: Point2D = { x: toBox.x + toBox.width / 2, y: toBox.y + toBox.height / 2 };
    const fromPerson = personMap.get(edge.from);
    const toPerson = personMap.get(edge.to);
    const fromRoomId = fromPerson?.roomId ?? (roomPosMap.has(edge.from) ? edge.from : undefined);
    const toRoomId = toPerson?.roomId ?? (roomPosMap.has(edge.to) ? edge.to : undefined);
    const viaDoor = fromRoomId && toRoomId ? doorPointByRoomPair.get(`${fromRoomId}::${toRoomId}`) : undefined;

    const anchorTo = viaDoor ?? pFrom;
    const dx = pTo.x - anchorTo.x;
    const dy = pTo.y - anchorTo.y;
    const dLen = Math.hypot(dx, dy) || 1;
    const shrink = roomPosMap.has(edge.to) ? Math.min(dLen * 0.28, 36) : Math.min(dLen * 0.35, toBox.width * 0.48);
    const adjustedTo: Point2D = { x: pTo.x - (dx / dLen) * shrink, y: pTo.y - (dy / dLen) * shrink };
    const points: Point2D[] = viaDoor ? [pFrom, viaDoor, adjustedTo] : [pFrom, adjustedTo];

    let labelPos: PositionedEdge['label'];
    if (edge.label) {
      const edgeLblMetrics = measureTextBlock(edge.label, 12);
      const lw = edgeLblMetrics.width + 16;
      const lh = Math.max(22, edgeLblMetrics.height + 8);
      const mid = viaDoor ?? { x: (pFrom.x + adjustedTo.x) / 2, y: (pFrom.y + adjustedTo.y) / 2 };
      const chosenBox: BoxRect = {
        x: Math.max(padding, mid.x - lw / 2),
        y: Math.max(padding, mid.y - lh / 2 - 14),
        width: lw,
        height: lh
      };
      occupiedBoxes.push(chosenBox);
      labelPos = { text: edge.label, ...chosenBox };
    }

    edges.push({
      id: edge.id,
      role: 'relation',
      from: edge.from,
      to: edge.to,
      arrow: edge.arrow,
      edgeType: edge.type,
      color: edge.color,
      points,
      label: labelPos
    });
  }

  const { notes, maxWidth: noteMaxW, maxHeight: noteMaxH } = layoutNotes(
    ir,
    targetBoxes,
    occupiedBoxes,
    rooms,
    padding
  );

  const showCompass = ir.showCompass ?? false;
  const compassRightExtra = showCompass ? 44 : 0;
  let maxX = Math.max(360, noteMaxW, maxRoomX + padding + 24 + compassRightExtra);
  let maxY = Math.max(280, noteMaxH, maxRoomY + padding + 24);
  for (const d of doors) {
    maxX = Math.max(maxX, d.x + d.width + padding + 12);
    maxY = Math.max(maxY, d.y + d.width + padding + 12);
    if (d.labelBox) {
      maxX = Math.max(maxX, d.labelBox.x + d.labelBox.width + padding + 8);
      maxY = Math.max(maxY, d.labelBox.y + d.labelBox.height + padding + 8);
    }
  }
  for (const w of windows) {
    const wx = w.cx ?? w.x;
    const wy = w.cy ?? w.y;
    maxX = Math.max(maxX, wx + 48 + padding);
    maxY = Math.max(maxY, wy + 28 + padding);
  }
  for (const n of nodes) {
    maxX = Math.max(maxX, n.x + n.width + padding);
    maxY = Math.max(maxY, n.y + n.height + padding);
  }
  for (const cor of corridors) {
    for (const pt of cor.points) {
      maxX = Math.max(maxX, pt.x + cor.width + padding);
      maxY = Math.max(maxY, pt.y + cor.width + padding);
    }
  }

  const titleOffset = ir.metadata.title ? 28 : 0;

  return {
    kind: 'floor',
    title: ir.metadata.title,
    theme: ir.metadata.theme ?? 'dark',
    direction,
    width: Math.ceil(maxX),
    height: Math.ceil(maxY + titleOffset),
    offsetY: titleOffset,
    groups: [],
    nodes,
    unionNodes: [],
    edges,
    rooms,
    windows,
    doors,
    corridors,
    items,
    notes,
    showCompass
  };
}

/**
 * 間取り図 (floor) の GraphIR を確定座標の PositionedGraph に変換する
 */
export function layoutFloorDiagram(
  ir: GraphIR,
  direction: DiagramDirection,
  padding: number
): PositionedGraph {
  if (ir.rooms.some((r) => r.shape === 'circle')) {
    return layoutCircularFloorDiagram(ir, direction, padding);
  }
  const gridRects = layoutRoomGrid(ir.rooms, ir.connections, ir.metadata.align, ir.metadata.distance);

  // 最小グリッド座標を (0, 0) に正規化
  let minGx = Infinity;
  let minGy = Infinity;
  let maxGx = -Infinity;
  let maxGy = -Infinity;
  for (const r of gridRects.values()) {
    minGx = Math.min(minGx, r.gx);
    minGy = Math.min(minGy, r.gy);
    maxGx = Math.max(maxGx, r.gx + r.gw);
    maxGy = Math.max(maxGy, r.gy + r.gh);
  }
  if (!Number.isFinite(minGx)) {
    minGx = 0; minGy = 0; maxGx = 2; maxGy = 2;
  }

  // 上部にコンパスや余白を確保
  const originX = padding + 8;
  const originY = padding + 8;

  const rooms: PositionedRoom[] = [];
  const roomPosMap = new Map<string, PositionedRoom>();

  for (const roomIr of ir.rooms) {
    const gr = gridRects.get(roomIr.id);
    if (!gr) continue;
    const x = originX + (gr.gx - minGx) * HALF_CELL_W;
    const y = originY + (gr.gy - minGy) * HALF_CELL_H;
    const width = gr.gw * HALF_CELL_W;
    const height = gr.gh * HALF_CELL_H;
    const pos: PositionedRoom = { id: roomIr.id, room: roomIr, x, y, width, height, shape: roomIr.shape };
    rooms.push(pos);
    roomPosMap.set(roomIr.id, pos);
  }

  // 窓・外部ドア配置（各部屋・各壁で複数ある場合は窓と外部ドアをまとめて均等割り）
  const windows: PositionedFloorWindow[] = [];
  const doors: PositionedFloorDoor[] = [];
  const corridors: PositionedFloorCorridor[] = [];
  const doorPointByRoomPair = new Map<string, Point2D>();
  const extraEdges: PositionedEdge[] = [];
  const roomDoorWalls = new Map<string, Set<CardinalDirection>>();
  const doorArcBoxes: BoxRect[] = [];

  const markDoorWall = (roomId: string, wall: CardinalDirection) => {
    const set = roomDoorWalls.get(roomId) ?? new Set<CardinalDirection>();
    set.add(wall);
    roomDoorWalls.set(roomId, set);
  };

  const resolveSwingDir = (
    open: string | undefined,
    orientation: 'H' | 'V',
    defaultInward: CardinalDirection,
    defaultOutward: CardinalDirection
  ): CardinalDirection => {
    if (orientation === 'H' && (open === 'N' || open === 'S')) return open;
    if (orientation === 'V' && (open === 'E' || open === 'W')) return open;
    return open?.startsWith('out') ? defaultOutward : defaultInward;
  };

  const pushDoorArcBox = (door: PositionedFloorDoor) => {
    const arcBox: BoxRect =
      door.orientation === 'H'
        ? {
            x: door.x - door.width / 2 - 4,
            y: door.swingDir === 'N' ? door.y - door.width - 4 : door.y - 4,
            width: door.width + 8,
            height: door.width + 8
          }
        : {
            x: door.swingDir === 'W' ? door.x - door.width - 4 : door.x - 4,
            y: door.y - door.width / 2 - 4,
            width: door.width + 8,
            height: door.width + 8
          };
    doorArcBoxes.push(arcBox);
  };

  for (const rPos of rooms) {
    type WallFixture =
      | { kind: 'window'; win: typeof rPos.room.windows[number] }
      | { kind: 'door'; extDoor: NonNullable<typeof rPos.room.doors>[number] };
    const byWall = new Map<CardinalDirection, WallFixture[]>();
    for (const w of rPos.room.windows) {
      const cw = floorDirToCardinal(w.wall);
      const list = byWall.get(cw) ?? [];
      list.push({ kind: 'window', win: w });
      byWall.set(cw, list);
    }
    for (const d of rPos.room.doors ?? []) {
      const cw = floorDirToCardinal(d.wall);
      const list = byWall.get(cw) ?? [];
      list.push({ kind: 'door', extDoor: d });
      byWall.set(cw, list);
    }

    for (const [wall, list] of byWall.entries()) {
      for (let i = 0; i < list.length; i++) {
        const ratio = (i + 1) / (list.length + 1);
        const item = list[i];
        if (item.kind === 'window') {
          const w = item.win;
          const len = 42;
          if (wall === 'N' || wall === 'S') {
            const wx = rPos.x + rPos.width * ratio - len / 2;
            const wy = wall === 'N' ? rPos.y : rPos.y + rPos.height;
            windows.push({ id: w.id, window: w, x: wx, y: wy, length: len, wall });
          } else {
            const wx = wall === 'W' ? rPos.x : rPos.x + rPos.width;
            const wy = rPos.y + Math.max(46, rPos.height * ratio) - len / 2;
            windows.push({ id: w.id, window: w, x: wx, y: wy, length: len, wall });
          }
        } else {
          const ext = item.extDoor;
          if (ext.kind === 'wall') continue;
          const doorWidth = ext.kind === 'double' ? 44 : 34;
          const orientation: 'H' | 'V' = wall === 'N' || wall === 'S' ? 'H' : 'V';
          const hingeSide: 'start' | 'end' = ext.open?.includes('right') ? 'end' : 'start';
          const swingDir = resolveSwingDir(ext.open, orientation, oppositeDir(wall), wall);
          const dx = orientation === 'H'
            ? rPos.x + rPos.width * ratio
            : (wall === 'W' ? rPos.x : rPos.x + rPos.width);
          const dy = orientation === 'H'
            ? (wall === 'N' ? rPos.y : rPos.y + rPos.height)
            : rPos.y + Math.max(52, rPos.height * ratio);

          if (swingDir === oppositeDir(wall)) {
            markDoorWall(rPos.id, wall);
          }
          const door: PositionedFloorDoor = {
            id: ext.id,
            connection: {
              id: ext.id,
              from: rPos.id,
              to: '__outside__',
              kind: ext.kind,
              dir: wall,
              open: ext.open,
              status: ext.status,
              label: ext.label,
              attributes: ext.attributes
            },
            x: dx,
            y: dy,
            width: doorWidth,
            orientation,
            swingDir,
            hingeSide
          };
          doors.push(door);
          pushDoorArcBox(door);
        }
      }
    }
  }

  // 共有壁検出と部屋間ドア配置
  for (const conn of ir.connections) {
    if (conn.kind === 'wall') continue;
    const rFrom = roomPosMap.get(conn.from);
    const rTo = roomPosMap.get(conn.to);
    if (!rFrom || !rTo) continue;

    const eps = 1;
    let door: PositionedFloorDoor | undefined;
    const doorWidth = conn.kind === 'double' ? 44 : 34;

    const hingeSide: 'start' | 'end' =
      conn.open?.includes('right') ? 'end' : 'start';

    // 水平共有壁（上または下）
    const overlapXStart = Math.max(rFrom.x, rTo.x);
    const overlapXEnd = Math.min(rFrom.x + rFrom.width, rTo.x + rTo.width);
    if (overlapXEnd - overlapXStart >= 40) {
      if (Math.abs(rFrom.y - (rTo.y + rTo.height)) < eps) {
        // rTo が rFrom の北 (N)
        markDoorWall(rFrom.id, 'N');
        markDoorWall(rTo.id, 'S');
        door = {
          id: conn.id,
          connection: conn,
          x: (overlapXStart + overlapXEnd) / 2,
          y: rFrom.y,
          width: doorWidth,
          orientation: 'H',
          swingDir: resolveSwingDir(conn.open, 'H', 'N', 'S'),
          hingeSide
        };
      } else if (Math.abs((rFrom.y + rFrom.height) - rTo.y) < eps) {
        // rTo が rFrom の南 (S)
        markDoorWall(rFrom.id, 'S');
        markDoorWall(rTo.id, 'N');
        door = {
          id: conn.id,
          connection: conn,
          x: (overlapXStart + overlapXEnd) / 2,
          y: rTo.y,
          width: doorWidth,
          orientation: 'H',
          swingDir: resolveSwingDir(conn.open, 'H', 'S', 'N'),
          hingeSide
        };
      }
    }

    // 垂直共有壁（左または右）
    if (!door) {
      const overlapYStart = Math.max(rFrom.y, rTo.y);
      const overlapYEnd = Math.min(rFrom.y + rFrom.height, rTo.y + rTo.height);
      if (overlapYEnd - overlapYStart >= 40) {
        const midY = Math.max(overlapYStart + 52, (overlapYStart + overlapYEnd) / 2);
        const clampedMidY = Math.min(overlapYEnd - 24, midY);
        if (Math.abs((rFrom.x + rFrom.width) - rTo.x) < eps) {
          // rTo が rFrom の東 (E)
          markDoorWall(rFrom.id, 'E');
          markDoorWall(rTo.id, 'W');
          door = {
            id: conn.id,
            connection: conn,
            x: rTo.x,
            y: clampedMidY,
            width: doorWidth,
            orientation: 'V',
            swingDir: resolveSwingDir(conn.open, 'V', 'E', 'W'),
            hingeSide
          };
        } else if (Math.abs(rFrom.x - (rTo.x + rTo.width)) < eps) {
          // rTo が rFrom の西 (W)
          markDoorWall(rFrom.id, 'W');
          markDoorWall(rTo.id, 'E');
          door = {
            id: conn.id,
            connection: conn,
            x: rFrom.x,
            y: clampedMidY,
            width: doorWidth,
            orientation: 'V',
            swingDir: resolveSwingDir(conn.open, 'V', 'W', 'E'),
            hingeSide
          };
        }
      }
    }

    if (door) {
      doors.push(door);
      doorPointByRoomPair.set(`${conn.from}::${conn.to}`, { x: door.x, y: door.y });
      doorPointByRoomPair.set(`${conn.to}::${conn.from}`, { x: door.x, y: door.y });
      pushDoorArcBox(door);
    } else {
      // 離れた部屋同士・distance 指定・ループ接続は建築廊下（二重壁＋床塗り）で接続
      const cor = buildFloorCorridor(conn, rFrom, rTo, ir.metadata.route);
      corridors.push(cor);
      const midPt = cor.points[Math.floor(cor.points.length / 2)];
      doorPointByRoomPair.set(`${conn.from}::${conn.to}`, midPt);
      doorPointByRoomPair.set(`${conn.to}::${conn.from}`, midPt);
    }
  }

  // 室内9方位パッキング (家具・任意図形 & 人物)
  const items: PositionedFloorItem[] = [];
  const nodes: PositionedPersonNode[] = [];
  const personMap = new Map(ir.nodes.map((n) => [n.id, n]));
  const targetBoxes = new Map<string, BoxRect>();
  const occupiedBoxes: BoxRect[] = [];

  for (const rPos of rooms) {
    targetBoxes.set(rPos.id, {
      x: rPos.x,
      y: rPos.y,
      width: rPos.width,
      height: rPos.height
    });

    // タイトル領域とドア開閉クリアランスを除いた室内安全配置領域（狭小部屋では余白を自動縮小）
    const doorWalls = roomDoorWalls.get(rPos.id);
    const isNarrowW = rPos.width < 130;
    const isNarrowH = rPos.height < 100;
    const padLeft = isNarrowW ? 8 : (doorWalls?.has('W') ? 42 : 18);
    const padRight = isNarrowW ? 8 : (doorWalls?.has('E') ? 42 : 18);
    const padTop = isNarrowH ? 24 : (doorWalls?.has('N') ? 48 : 44);
    const padBottom = isNarrowH ? 8 : (doorWalls?.has('S') ? 44 : 18);
    const innerX = rPos.x + padLeft;
    const innerY = rPos.y + padTop;
    const innerW = Math.max(36, rPos.width - padLeft - padRight);
    const innerH = Math.max(32, rPos.height - padTop - padBottom);

    interface RoomElementEntry {
      kind: 'item' | 'person';
      id: string;
      at?: CompassPosition;
      overlap?: boolean;
      dir?: CompassPosition;
      iconCenterOffsetY: number;
      prevId?: string;
      width: number;
      height: number;
      itemIdx?: number;
      personId?: string;
    }

    const entries: RoomElementEntry[] = [];
    let lastEntryId: string | undefined;
    rPos.room.items.forEach((it, idx) => {
      const sz = measureItemBox(it.label, it.shape);
      entries.push({
        kind: 'item',
        id: it.id,
        at: it.at,
        overlap: it.overlap,
        dir: it.dir,
        iconCenterOffsetY: itemIconCenterOffsetY(it, sz.height),
        prevId: lastEntryId,
        width: sz.width,
        height: sz.height,
        itemIdx: idx
      });
      lastEntryId = it.id;
    });
    for (const pid of rPos.room.personIds) {
      const p = personMap.get(pid);
      if (!p) continue;
      const sz = measureFloorPersonBox(p.name, p.role, p.status);
      entries.push({
        kind: 'person',
        id: p.id,
        at: p.at,
        overlap: p.overlap,
        iconCenterOffsetY: sz.height / 2,
        prevId: lastEntryId,
        width: sz.width,
        height: sz.height,
        personId: p.id
      });
      lastEntryId = p.id;
    }

    const normalEntries = entries.filter((e) => !e.overlap);
    const overlapEntries = entries.filter((e) => e.overlap);

    // 方位スロット割り当て（通常要素のみ）
    const usedSlots = new Set<CompassPosition>();
    for (const e of normalEntries) {
      if (e.at) usedSlots.add(e.at);
    }

    const slotGroups = new Map<CompassPosition, RoomElementEntry[]>();
    for (const e of normalEntries) {
      let slot = e.at;
      if (!slot) {
        slot = FALLBACK_COMPASS_ORDER.find((c) => !usedSlots.has(c)) ?? 'C';
        usedSlots.add(slot);
      }
      const list = slotGroups.get(slot) ?? [];
      list.push(e);
      slotGroups.set(slot, list);
    }

    const roomLocalBoxes: BoxRect[] = [];
    const placedCenterById = new Map<string, { cx: number; iconCy: number; dir?: CompassPosition }>();

    for (const [slot, list] of slotGroups.entries()) {
      const anchor = compassAnchor(slot);
      const totalH = list.reduce((sum, e) => sum + e.height, 0) + Math.max(0, list.length - 1) * 8;
      let cursorY = innerY + anchor.ry * innerH - totalH / 2;

      for (const e of list) {
        let bx = innerX + anchor.rx * innerW - e.width / 2;
        let by = cursorY;

        // 部屋内部にクランプ
        bx = Math.max(innerX, Math.min(innerX + innerW - e.width, bx));
        by = Math.max(innerY, Math.min(innerY + innerH - e.height, by));

        // 同室内の既配置要素と重なる場合は上下左右に軽くずらす
        for (let attempt = 0; attempt < 4; attempt++) {
          const hit = roomLocalBoxes.find(
            (other) =>
              !(
                bx + e.width + 6 <= other.x ||
                other.x + other.width + 6 <= bx ||
                by + e.height + 6 <= other.y ||
                other.y + other.height + 6 <= by
              )
          );
          if (!hit) break;
          if (hit.y + hit.height + 8 + e.height <= innerY + innerH) {
            by = hit.y + hit.height + 8;
          } else if (hit.x + hit.width + 8 + e.width <= innerX + innerW) {
            bx = hit.x + hit.width + 8;
          } else {
            break;
          }
        }

        const finalBox: BoxRect = { x: bx, y: by, width: e.width, height: e.height };
        roomLocalBoxes.push(finalBox);
        targetBoxes.set(e.id, finalBox);
        occupiedBoxes.push(finalBox);
        placedCenterById.set(e.id, {
          cx: bx + e.width / 2,
          iconCy: by + e.iconCenterOffsetY,
          dir: e.dir
        });

        if (e.kind === 'item' && e.itemIdx !== undefined) {
          const itemIr = rPos.room.items[e.itemIdx];
          items.push({
            id: itemIr.id,
            item: itemIr,
            x: bx,
            y: by,
            width: e.width,
            height: e.height
          });
        } else if (e.kind === 'person' && e.personId) {
          const personIr = personMap.get(e.personId)!;
          nodes.push({
            id: personIr.id,
            node: personIr,
            x: bx,
            y: by,
            width: e.width,
            height: e.height
          });
        }

        cursorY += e.height + 8;
      }
    }

    // 重ね描き要素（overlap: true）：衝突回避を行わず、at 省略時は直前要素の中心へ重ね配置
    for (const e of overlapEntries) {
      let bx: number;
      let by: number;
      let inheritedDir = e.dir;
      const prevInfo = !e.at && e.prevId ? placedCenterById.get(e.prevId) : undefined;
      if (prevInfo) {
        bx = prevInfo.cx - e.width / 2;
        by = prevInfo.iconCy - e.iconCenterOffsetY;
        if (!inheritedDir && prevInfo.dir) inheritedDir = prevInfo.dir;
      } else {
        const anchor = compassAnchor(e.at ?? 'C');
        bx = innerX + anchor.rx * innerW - e.width / 2;
        by = innerY + anchor.ry * innerH - e.height / 2;
        bx = Math.max(innerX, Math.min(innerX + innerW - e.width, bx));
        by = Math.max(innerY, Math.min(innerY + innerH - e.height, by));
      }

      const finalBox: BoxRect = { x: bx, y: by, width: e.width, height: e.height };
      targetBoxes.set(e.id, finalBox);
      occupiedBoxes.push(finalBox);
      placedCenterById.set(e.id, {
        cx: bx + e.width / 2,
        iconCy: by + e.iconCenterOffsetY,
        dir: inheritedDir
      });

      if (e.kind === 'item' && e.itemIdx !== undefined) {
        const rawItemIr = rPos.room.items[e.itemIdx];
        const itemIr = inheritedDir && !rawItemIr.dir ? { ...rawItemIr, dir: inheritedDir } : rawItemIr;
        items.push({
          id: itemIr.id,
          item: itemIr,
          x: bx,
          y: by,
          width: e.width,
          height: e.height
        });
      } else if (e.kind === 'person' && e.personId) {
        const personIr = personMap.get(e.personId)!;
        nodes.push({
          id: personIr.id,
          node: personIr,
          x: bx,
          y: by,
          width: e.width,
          height: e.height
        });
      }
    }
  }

  // Z-order ソート（z 昇順、同一 z は記述順を維持）
  items.sort((a, b) => (a.item.z ?? 0) - (b.item.z ?? 0));
  nodes.sort((a, b) => (a.node.z ?? 0) - (b.node.z ?? 0));

  // 部屋に属さない人物（例：動線参照のみの人物）があれば右外側に並べる
  let strayY = originY + 20;
  const strayX = originX + (maxGx - minGx) * HALF_CELL_W + 24;
  for (const p of ir.nodes) {
    if (targetBoxes.has(p.id)) continue;
    const sz = measureFloorPersonBox(p.name, p.role, p.status);
    const box: BoxRect = { x: strayX, y: strayY, width: sz.width, height: sz.height };
    targetBoxes.set(p.id, box);
    occupiedBoxes.push(box);
    nodes.push({ id: p.id, node: p, x: box.x, y: box.y, width: box.width, height: box.height });
    strayY += sz.height + 16;
  }

  // ドアアーク領域を占有登録したうえで、衝突しない位置へドアラベルを配置
  occupiedBoxes.push(...doorArcBoxes);
  for (const d of doors) {
    if (!d.connection.label) continue;
    const doorLblMetrics = measureTextBlock(d.connection.label, 10);
    const lw = doorLblMetrics.width + 12;
    const lh = Math.max(18, doorLblMetrics.height + 6);
    const cands: BoxRect[] =
      d.orientation === 'H'
        ? d.swingDir === 'N'
          ? [
              { x: d.x - lw / 2, y: d.y + 12, width: lw, height: lh },
              { x: d.x - lw / 2, y: d.y - d.width - lh - 6, width: lw, height: lh },
              { x: d.x + d.width / 2 + 8, y: d.y + 10, width: lw, height: lh },
              { x: d.x - d.width / 2 - lw - 8, y: d.y + 10, width: lw, height: lh }
            ]
          : [
              { x: d.x - lw / 2, y: d.y - lh - 12, width: lw, height: lh },
              { x: d.x - lw / 2, y: d.y + d.width + 6, width: lw, height: lh },
              { x: d.x + d.width / 2 + 8, y: d.y - lh - 10, width: lw, height: lh },
              { x: d.x - d.width / 2 - lw - 8, y: d.y - lh - 10, width: lw, height: lh }
            ]
        : d.swingDir === 'E'
          ? [
              { x: d.x + 8, y: d.y - d.width / 2 - lh - 6, width: lw, height: lh },
              { x: d.x + d.width + 8, y: d.y - lh / 2, width: lw, height: lh },
              { x: d.x + 8, y: d.y + d.width / 2 + 6, width: lw, height: lh },
              { x: d.x - lw - 10, y: d.y - lh / 2, width: lw, height: lh }
            ]
          : [
              { x: d.x - lw - 8, y: d.y - d.width / 2 - lh - 6, width: lw, height: lh },
              { x: d.x - d.width - lw - 8, y: d.y - lh / 2, width: lw, height: lh },
              { x: d.x - lw - 8, y: d.y + d.width / 2 + 6, width: lw, height: lh },
              { x: d.x + 10, y: d.y - lh / 2, width: lw, height: lh }
            ];
    const chosen = cands.find((c) => !occupiedBoxes.some((u) => boxesOverlap(c, u, 3))) ?? cands[0];
    d.labelBox = chosen;
    occupiedBoxes.push(chosen);
  }

  // 動線・視線矢印エッジ生成
  const edges: PositionedEdge[] = [...extraEdges];
  for (const edge of ir.edges) {
    const fromBox = targetBoxes.get(edge.from);
    const toBox = targetBoxes.get(edge.to);
    if (!fromBox || !toBox) continue;

    const pFrom: Point2D = {
      x: fromBox.x + fromBox.width / 2,
      y: fromBox.y + fromBox.height / 2
    };
    const pTo: Point2D = {
      x: toBox.x + toBox.width / 2,
      y: toBox.y + toBox.height / 2
    };

    // 始点・終点の所属部屋間にドアがある場合はそのドア座標を経由させる
    const fromPerson = personMap.get(edge.from);
    const toPerson = personMap.get(edge.to);
    const fromRoomId = fromPerson?.roomId ?? (roomPosMap.has(edge.from) ? edge.from : undefined);
    const toRoomId = toPerson?.roomId ?? (roomPosMap.has(edge.to) ? edge.to : undefined);
    const viaDoor =
      fromRoomId && toRoomId
        ? doorPointByRoomPair.get(`${fromRoomId}::${toRoomId}`)
        : undefined;

    // カード端付近へ終点を少し手前に寄せて矢印が見えやすいようにする
    const anchorTo = viaDoor ?? pFrom;
    const dx = pTo.x - anchorTo.x;
    const dy = pTo.y - anchorTo.y;
    const dLen = Math.hypot(dx, dy) || 1;
    const shrink = roomPosMap.has(edge.to) ? Math.min(dLen * 0.28, 36) : Math.min(dLen * 0.35, toBox.width * 0.48);
    const adjustedTo: Point2D = {
      x: pTo.x - (dx / dLen) * shrink,
      y: pTo.y - (dy / dLen) * shrink
    };

    const points: Point2D[] = viaDoor ? [pFrom, viaDoor, adjustedTo] : [pFrom, adjustedTo];

    let labelPos: PositionedEdge['label'];
    if (edge.label) {
      const edgeLblMetrics = measureTextBlock(edge.label, 12);
      const lw = edgeLblMetrics.width + 16;
      const lh = Math.max(22, edgeLblMetrics.height + 8);
      const labelCands: Point2D[] = viaDoor
        ? [
            { x: (viaDoor.x + adjustedTo.x) / 2, y: (viaDoor.y + adjustedTo.y) / 2 },
            { x: (viaDoor.x + adjustedTo.x) / 2 - lw * 0.45, y: (viaDoor.y + adjustedTo.y) / 2 },
            { x: (viaDoor.x + adjustedTo.x) / 2 + lw * 0.45, y: (viaDoor.y + adjustedTo.y) / 2 },
            { x: (pFrom.x + viaDoor.x) / 2, y: (pFrom.y + viaDoor.y) / 2 },
            { x: viaDoor.x - lw * 0.65 - 12, y: viaDoor.y - 24 },
            { x: viaDoor.x + lw * 0.65 + 12, y: viaDoor.y - 24 },
            { x: viaDoor.x, y: viaDoor.y - lh / 2 - 14 }
          ]
        : [
            { x: (pFrom.x + adjustedTo.x) / 2, y: (pFrom.y + adjustedTo.y) / 2 - 14 },
            { x: (pFrom.x + adjustedTo.x) / 2, y: (pFrom.y + adjustedTo.y) / 2 + 14 }
          ];
      let chosenBox: BoxRect | undefined;
      for (const pt of labelCands) {
        const cand: BoxRect = { x: pt.x - lw / 2, y: pt.y - lh / 2, width: lw, height: lh };
        if (cand.x >= padding && cand.y >= padding && !occupiedBoxes.some((u) => boxesOverlap(cand, u, 3))) {
          chosenBox = cand;
          break;
        }
      }
      if (!chosenBox) {
        const fallbackMid = viaDoor ?? {
          x: (pFrom.x + adjustedTo.x) / 2,
          y: (pFrom.y + adjustedTo.y) / 2
        };
        chosenBox = {
          x: Math.max(padding, fallbackMid.x - lw / 2),
          y: Math.max(padding, fallbackMid.y - lh / 2 - 14),
          width: lw,
          height: lh
        };
      }
      occupiedBoxes.push(chosenBox);
      labelPos = {
        text: edge.label,
        x: chosenBox.x,
        y: chosenBox.y,
        width: chosenBox.width,
        height: chosenBox.height
      };
    }

    edges.push({
      id: edge.id,
      role: 'relation',
      from: edge.from,
      to: edge.to,
      arrow: edge.arrow,
      edgeType: edge.type,
      color: edge.color,
      points,
      label: labelPos
    });
  }

  // 家具・人物・ドア・ラベルの占有リストをもとに吹き出し (note) の位置を決定
  // (部屋外縁自体は layoutNotes 内の outerObstacles で扱うため occupiedBoxes へは混ぜない)
  const { notes, maxWidth: noteMaxW, maxHeight: noteMaxH } = layoutNotes(
    ir,
    targetBoxes,
    occupiedBoxes,
    rooms,
    padding
  );

  const showCompass = ir.showCompass ?? false;
  // 右上コンパス表示用の最低幅余白も考慮
  const compassRightExtra = showCompass ? 40 : 0;
  let maxX = Math.max(360, noteMaxW, originX + (maxGx - minGx) * HALF_CELL_W + padding + compassRightExtra);
  let maxY = Math.max(240, noteMaxH, originY + (maxGy - minGy) * HALF_CELL_H + padding);

  for (const d of doors) {
    maxX = Math.max(maxX, d.x + 60);
    maxY = Math.max(maxY, d.y + 60);
    if (d.labelBox) {
      maxX = Math.max(maxX, d.labelBox.x + d.labelBox.width + padding);
      maxY = Math.max(maxY, d.labelBox.y + d.labelBox.height + padding);
    }
  }
  for (const cor of corridors) {
    for (const pt of cor.points) {
      maxX = Math.max(maxX, pt.x + cor.width + padding);
      maxY = Math.max(maxY, pt.y + cor.width + padding);
    }
  }

  const titleOffset = ir.metadata.title ? 28 : 0;

  return {
    kind: 'floor',
    title: ir.metadata.title,
    theme: ir.metadata.theme ?? 'dark',
    direction,
    width: Math.ceil(maxX),
    height: Math.ceil(maxY + titleOffset),
    offsetY: titleOffset,
    groups: [],
    nodes,
    unionNodes: [],
    edges,
    rooms,
    windows,
    doors,
    corridors,
    items,
    notes,
    showCompass
  };
}
