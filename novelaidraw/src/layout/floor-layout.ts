import type {
  CardinalDirection,
  CompassPosition,
  DiagramDirection,
  FloorConnectionIR,
  FloorItemIR,
  FloorRoomIR,
  GraphIR,
  Point2D,
  PositionedEdge,
  PositionedFloorDoor,
  PositionedFloorItem,
  PositionedFloorWindow,
  PositionedGraph,
  PositionedPersonNode,
  PositionedRoom
} from '../types';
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

/**
 * 基準部屋に対して指定方角へ接する配置候補グリッド座標の列を生成する
 */
function findAdjacentGridPlacement(
  anchor: GridRect,
  gw: number,
  gh: number,
  dir: CardinalDirection,
  placedRects: GridRect[]
): GridRect | undefined {
  const candidates: GridRect[] = [];

  if (dir === 'N') {
    const gy = anchor.gy - gh;
    for (let dx = 0; dx <= anchor.gw + gw; dx++) {
      candidates.push({ gx: anchor.gx + dx, gy, gw, gh });
      if (dx > 0) candidates.push({ gx: anchor.gx - dx, gy, gw, gh });
    }
  } else if (dir === 'S') {
    const gy = anchor.gy + anchor.gh;
    for (let dx = 0; dx <= anchor.gw + gw; dx++) {
      candidates.push({ gx: anchor.gx + dx, gy, gw, gh });
      if (dx > 0) candidates.push({ gx: anchor.gx - dx, gy, gw, gh });
    }
  } else if (dir === 'E') {
    const gx = anchor.gx + anchor.gw;
    for (let dy = 0; dy <= anchor.gh + gh; dy++) {
      candidates.push({ gx, gy: anchor.gy + dy, gw, gh });
      if (dy > 0) candidates.push({ gx, gy: anchor.gy - dy, gw, gh });
    }
  } else {
    const gx = anchor.gx - gw;
    for (let dy = 0; dy <= anchor.gh + gh; dy++) {
      candidates.push({ gx, gy: anchor.gy + dy, gw, gh });
      if (dy > 0) candidates.push({ gx, gy: anchor.gy - dy, gw, gh });
    }
  }

  for (const cand of candidates) {
    // 少なくとも基準部屋と壁を 1 ユニット以上共有することを確認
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
  connections: FloorConnectionIR[]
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

      if (fromRect && !toRect) {
        const targetRoom = roomMap.get(conn.to)!;
        const dirs: CardinalDirection[] = conn.dir
          ? [conn.dir, 'E', 'S', 'N', 'W']
          : ['E', 'S', 'N', 'W'];
        for (const d of dirs) {
          const rect = findAdjacentGridPlacement(
            fromRect,
            toHalfGrid(targetRoom.gridW),
            toHalfGrid(targetRoom.gridH),
            d,
            Array.from(placed.values())
          );
          if (rect) {
            placed.set(targetRoom.id, rect);
            progress = true;
            break;
          }
        }
      } else if (toRect && !fromRect) {
        const sourceRoom = roomMap.get(conn.from)!;
        const rev = conn.dir ? oppositeDir(conn.dir) : undefined;
        const dirs: CardinalDirection[] = rev
          ? [rev, 'W', 'N', 'S', 'E']
          : ['W', 'N', 'S', 'E'];
        for (const d of dirs) {
          const rect = findAdjacentGridPlacement(
            toRect,
            toHalfGrid(sourceRoom.gridW),
            toHalfGrid(sourceRoom.gridH),
            d,
            Array.from(placed.values())
          );
          if (rect) {
            placed.set(sourceRoom.id, rect);
            progress = true;
            break;
          }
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
        preferredDir?: CardinalDirection;
        angleDeg: number;
      }
    | {
        kind: 'door';
        extDoor: NonNullable<FloorRoomIR['doors']>[number];
        preferredDir?: CardinalDirection;
        angleDeg: number;
      }
    | {
        kind: 'window';
        win: FloorRoomIR['windows'][number];
        preferredDir?: CardinalDirection;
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
          preferredDir: conn.dir ? oppositeDir(conn.dir) : undefined,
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

  // 円周スロットの角度を決定（4スロット以下の重複なし明示直交なら直交維持、それ以外は360°/M均等配置）
  const M = slots.length;
  if (M > 0) {
    const allHaveDir = slots.every((s) => s.preferredDir !== undefined);
    const uniqueDirs = new Set(slots.map((s) => s.preferredDir).filter(Boolean));
    if (M <= 4 && allHaveDir && uniqueDirs.size === M) {
      for (const s of slots) {
        s.angleDeg = dirToAngleDeg(s.preferredDir!);
      }
    } else {
      const step = 360 / M;
      const candidateAngles = Array.from({ length: M }, (_, k) => normalizeDeg180(-90 + step * k));
      const usedIndices = new Set<number>();

      // まず方向明示スロットを最も近い等分スロットへアンカー
      for (const s of slots) {
        if (!s.preferredDir) continue;
        const target = dirToAngleDeg(s.preferredDir);
        let bestIdx = -1;
        let bestDist = Infinity;
        for (let i = 0; i < candidateAngles.length; i++) {
          if (usedIndices.has(i)) continue;
          const dist = angularDistDeg(target, candidateAngles[i]);
          if (dist < bestDist) {
            bestDist = dist;
            bestIdx = i;
          }
        }
        if (bestIdx >= 0) {
          usedIndices.add(bestIdx);
          s.angleDeg = candidateAngles[bestIdx];
        }
      }
      // 残りの未指定スロットを宣言順で空いている等分スロットへ配置
      for (const s of slots) {
        if (s.preferredDir) continue;
        for (let i = 0; i < candidateAngles.length; i++) {
          if (!usedIndices.has(i)) {
            usedIndices.add(i);
            s.angleDeg = candidateAngles[i];
            break;
          }
        }
      }
    }
  }

  // 直交・斜め共通の比例グリッドサイズ
  const ORTHO_HALF_W = 68;
  const ORTHO_HALF_H = 56;
  const orthoRoomSize = (r: FloorRoomIR): { w: number; h: number } => ({
    w: toHalfGrid(r.gridW) * ORTHO_HALF_W,
    h: toHalfGrid(r.gridH) * ORTHO_HALF_H
  });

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

  // 円形ハブの半径を自動算出（隣接する周囲部屋同士が重ならない最小半径を確保）
  const baseR = Math.max(116, Math.max(hub.gridW, hub.gridH) * 66);
  let neededR = baseR;
  const roomSlots = slots
    .filter((s): s is Extract<CircumSlot, { kind: 'room' }> => s.kind === 'room')
    .sort((a, b) => a.angleDeg - b.angleDeg);
  if (roomSlots.length >= 2) {
    for (let i = 0; i < roomSlots.length; i++) {
      const a = roomSlots[i];
      const b = roomSlots[(i + 1) % roomSlots.length];
      let diff = b.angleDeg - a.angleDeg;
      if (diff <= 0) diff += 360;
      const diffRad = (diff * Math.PI) / 180;
      if (diffRad > 0.05 && diffRad < Math.PI - 0.05) {
        // 接線方向の幅（斜め・東西は localH、南北は localW）
        const normA = normalizeDeg180(a.angleDeg);
        const normB = normalizeDeg180(b.angleDeg);
        const isVertA = Math.abs(normA - 90) < 0.5 || Math.abs(normA + 90) < 0.5;
        const isVertB = Math.abs(normB - 90) < 0.5 || Math.abs(normB + 90) < 0.5;
        const sa = orthoRoomSize(a.room);
        const sb = orthoRoomSize(b.room);
        const spanA = isVertA ? sa.w : sa.h;
        const spanB = isVertB ? sb.w : sb.h;
        const chordNeed = (spanA / 2 + spanB / 2 + 18) / (2 * Math.sin(diffRad / 2));
        neededR = Math.max(neededR, chordNeed);
      }
    }
  }
  const hubR = Math.min(380, Math.ceil(neededR));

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
    innerDist: number
  ): PositionedRoom => {
    const rad = (angleDeg * Math.PI) / 180;
    const normA = normalizeDeg180(angleDeg);
    const isRightAngle =
      Math.abs(normA) < 0.5 ||
      Math.abs(normA - 90) < 0.5 ||
      Math.abs(normA + 90) < 0.5 ||
      Math.abs(Math.abs(normA) - 180) < 0.5;

    let pos: PositionedRoom;
    if (isRightAngle) {
      // 90°倍数の方向は傾けずに比例グリッドサイズの直交矩形として接点に配置
      const { w: effW, h: effH } = orthoRoomSize(roomIr);
      const isHorizRadial = Math.abs(normA) < 0.5 || Math.abs(Math.abs(normA) - 180) < 0.5;
      const distCenter = innerDist + (isHorizRadial ? effW / 2 : effH / 2);
      const cx = Math.cos(rad) * distCenter;
      const cy = Math.sin(rad) * distCenter;
      pos = {
        id: roomIr.id,
        room: roomIr,
        x: cx - effW / 2,
        y: cy - effH / 2,
        width: effW,
        height: effH,
        shape: roomIr.shape === 'circle' ? 'circle' : 'rect',
        cx,
        cy,
        radius: roomIr.shape === 'circle' ? Math.min(effW, effH) / 2 : undefined,
        rotationDeg: 0,
        localWidth: effW,
        localHeight: effH
      };
    } else {
      const { w: localW, h: localH } = orthoRoomSize(roomIr);
      // 斜め方向はローカル X 軸（localW）が放射方向へ伸びるよう回転角を決定（-90° < rot <= 90°）
      const rotDeg = normalizeRot90(angleDeg);
      const distCenter = innerDist + localW / 2;
      const cx = Math.cos(rad) * distCenter;
      const cy = Math.sin(rad) * distCenter;
      const bbox = rotatedRectBBox(localW, localH, rotDeg);
      pos = {
        id: roomIr.id,
        room: roomIr,
        x: cx - bbox.width / 2,
        y: cy - bbox.height / 2,
        width: bbox.width,
        height: bbox.height,
        shape: roomIr.shape === 'circle' ? 'circle' : 'rect',
        cx,
        cy,
        radius: roomIr.shape === 'circle' ? Math.min(localW, localH) / 2 : undefined,
        rotationDeg: roomIr.shape === 'circle' ? 0 : rotDeg,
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
      placeRadialRoom(s.room, s.angleDeg, hubR);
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

  // 親部屋のローカル座標系（回転角 rot を継承）で指定方角の壁に接する OBB 配置候補を探索
  const findLocalAdjacentPlacement = (
    anchor: PositionedRoom,
    lw: number,
    lh: number,
    dir: CardinalDirection,
    preferredLocalOffset?: number
  ): ObbRect | undefined => {
    const rot = anchor.rotationDeg ?? 0;
    const acx = anchor.cx ?? (anchor.x + anchor.width / 2);
    const acy = anchor.cy ?? (anchor.y + anchor.height / 2);
    const alw = anchor.localWidth ?? anchor.width;
    const alh = anchor.localHeight ?? anchor.height;

    const localCandidates: Array<{ dx: number; dy: number }> = [];
    if (dir === 'N' || dir === 'S') {
      const dy = dir === 'N' ? -(alh / 2 + lh / 2) : (alh / 2 + lh / 2);
      const baseDx = preferredLocalOffset ?? 0;
      localCandidates.push({ dx: baseDx, dy });
      const maxSteps = Math.ceil((alw + lw) / ORTHO_HALF_W) + 2;
      for (let s = 1; s <= maxSteps; s++) {
        localCandidates.push({ dx: baseDx + s * ORTHO_HALF_W, dy });
        localCandidates.push({ dx: baseDx - s * ORTHO_HALF_W, dy });
      }
    } else {
      const dx = dir === 'W' ? -(alw / 2 + lw / 2) : (alw / 2 + lw / 2);
      const baseDy = preferredLocalOffset ?? 0;
      localCandidates.push({ dx, dy: baseDy });
      const maxSteps = Math.ceil((alh + lh) / ORTHO_HALF_H) + 2;
      for (let s = 1; s <= maxSteps; s++) {
        localCandidates.push({ dx, dy: baseDy + s * ORTHO_HALF_H });
        localCandidates.push({ dx, dy: baseDy - s * ORTHO_HALF_H });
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
        return cand;
      }
    }
    return undefined;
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
  let extProgress = true;
  while (extProgress && roomPosMap.size < ir.rooms.length) {
    extProgress = false;

    for (const conn of ir.connections) {
      const pFrom = roomPosMap.get(conn.from);
      const pTo = roomPosMap.get(conn.to);
      if ((!pFrom && !pTo) || (pFrom && pTo)) continue;

      const anchor = pFrom ?? pTo!;
      const targetId = pFrom ? conn.to : conn.from;
      const targetRoom = roomMap.get(targetId);
      if (!targetRoom || roomPosMap.has(targetId)) continue;

      const explicitDir: CardinalDirection | undefined = pFrom
        ? conn.dir
        : (conn.dir ? oppositeDir(conn.dir) : undefined);

      const fallbackDir = resolveLocalFallbackDir(anchor);
      const primaryDir = explicitDir ?? fallbackDir;

      // 同じ親・同じ目標ローカル方角に接続する未配置の兄弟部屋を収集
      const siblings: FloorRoomIR[] = [];
      const seenSibIds = new Set<string>();
      for (const c2 of ir.connections) {
        const f2 = roomPosMap.get(c2.from);
        const t2 = roomPosMap.get(c2.to);
        if ((!f2 && !t2) || (f2 && t2)) continue;
        const anc2 = f2 ?? t2!;
        if (anc2.id !== anchor.id) continue;
        const tid2 = f2 ? c2.to : c2.from;
        if (roomPosMap.has(tid2) || seenSibIds.has(tid2)) continue;
        const dir2: CardinalDirection =
          (f2 ? c2.dir : (c2.dir ? oppositeDir(c2.dir) : undefined)) ?? fallbackDir;
        if (dir2 !== primaryDir) continue;
        const r2 = roomMap.get(tid2);
        if (r2) {
          seenSibIds.add(tid2);
          siblings.push(r2);
        }
      }

      if (siblings.length > 0) {
        const sizes = siblings.map((r) => orthoRoomSize(r));
        const isNS = primaryDir === 'N' || primaryDir === 'S';
        const totalSpan = sizes.reduce((acc, s) => acc + (isNS ? s.w : s.h), 0);
        // ローカル座標系（親中心 0 基準）での開始位置
        let localEdgeCursor = -totalSpan / 2;

        const dirOrder: CardinalDirection[] = [
          primaryDir,
          ...(['E', 'W', 'N', 'S'] as CardinalDirection[]).filter((d) => d !== primaryDir)
        ];

        for (let idx = 0; idx < siblings.length; idx++) {
          const sib = siblings[idx];
          const sz = sizes[idx];
          const span = isNS ? sz.w : sz.h;
          const preferredCenterOffset = localEdgeCursor + span / 2;

          let placedObb = findLocalAdjacentPlacement(anchor, sz.w, sz.h, primaryDir, preferredCenterOffset);
          if (!placedObb) {
            for (const altDir of dirOrder.slice(1)) {
              placedObb = findLocalAdjacentPlacement(anchor, sz.w, sz.h, altDir);
              if (placedObb) break;
            }
          }
          if (placedObb) {
            registerObbRoom(sib, placedObb);
            // 延長先の部屋も親と同じ放射角を引き継ぐ（さらに先へ繋ぐ際のフォールバック用）
            const parentRad = roomRadialAngle.get(anchor.id);
            if (parentRad !== undefined && Math.abs(placedObb.rotDeg) > 0.5) {
              roomRadialAngle.set(sib.id, parentRad);
            }
            extProgress = true;
          }
          localEdgeCursor += span;
        }
      }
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

  // ドア・窓の仮配置（ハブ原点座標系）
  const windows: PositionedFloorWindow[] = [];
  const doors: PositionedFloorDoor[] = [];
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
      const list = byWall.get(w.wall) ?? [];
      list.push({ kind: 'window', win: w });
      byWall.set(w.wall, list);
    }
    for (const d of rPos.room.doors ?? []) {
      const list = byWall.get(d.wall) ?? [];
      list.push({ kind: 'door', extDoor: d });
      byWall.set(d.wall, list);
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
    const maxTouch = Math.max(rFrom.width, rFrom.height) / 2 + Math.max(rTo.width, rTo.height) / 2 + 24;

    if (dist <= maxTouch && dist > 1) {
      const mx = (fc.x + tc.x) / 2;
      const my = (fc.y + tc.y) / 2;
      const toAngle = (Math.atan2(dy, dx) * 180) / Math.PI;
      const tangentDeg = normalizeDeg180(toAngle + 90);
      const swingAngleDeg = chooseRadialSwingAngle(conn.open, toAngle, normalizeDeg180(toAngle + 180));
      const doorWidth = conn.kind === 'double' ? 44 : 34;
      const hingeSide: 'start' | 'end' = conn.open?.includes('right') ? 'end' : 'start';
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
    } else {
      extraEdges.push({
        id: conn.id,
        role: 'relation',
        from: conn.from,
        to: conn.to,
        arrow: '-.->',
        points: [fc, tc]
      });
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
  const gridRects = layoutRoomGrid(ir.rooms, ir.connections);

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
      const list = byWall.get(w.wall) ?? [];
      list.push({ kind: 'window', win: w });
      byWall.set(w.wall, list);
    }
    for (const d of rPos.room.doors ?? []) {
      const list = byWall.get(d.wall) ?? [];
      list.push({ kind: 'door', extDoor: d });
      byWall.set(d.wall, list);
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
      // 離れた部屋同士の接続は破線通路エッジにフォールバック
      extraEdges.push({
        id: conn.id,
        role: 'relation',
        from: conn.from,
        to: conn.to,
        arrow: '-.->',
        points: [
          { x: rFrom.x + rFrom.width / 2, y: rFrom.y + rFrom.height / 2 },
          { x: rTo.x + rTo.width / 2, y: rTo.y + rTo.height / 2 }
        ]
      });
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
    items,
    notes,
    showCompass
  };
}
