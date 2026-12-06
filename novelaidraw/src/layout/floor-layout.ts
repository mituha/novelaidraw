import type {
  CardinalDirection,
  CompassPosition,
  DiagramDirection,
  FloorConnectionIR,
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
  placed.set(root.id, { gx: 0, gy: 0, gw: root.gridW, gh: root.gridH });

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
            targetRoom.gridW,
            targetRoom.gridH,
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
            sourceRoom.gridW,
            sourceRoom.gridH,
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

    // まだ未配置の独立コンポーネントがある場合、既存の右横に新しい基点を置く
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
          gx: maxGx + 1,
          gy: minGy,
          gw: nextUnplaced.gridW,
          gh: nextUnplaced.gridH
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
    return { width: Math.max(76, metrics.width + 20), height: 40 + extraH };
  }
  return { width: Math.max(74, metrics.width + 22), height: 34 + extraH };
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

/**
 * 間取り図 (floor) の GraphIR を確定座標の PositionedGraph に変換する
 */
export function layoutFloorDiagram(
  ir: GraphIR,
  direction: DiagramDirection,
  padding: number
): PositionedGraph {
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
    const x = originX + (gr.gx - minGx) * CELL_W;
    const y = originY + (gr.gy - minGy) * CELL_H;
    const width = gr.gw * CELL_W;
    const height = gr.gh * CELL_H;
    const pos: PositionedRoom = { id: roomIr.id, room: roomIr, x, y, width, height };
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

    // タイトル領域とドア開閉クリアランスを除いた室内安全配置領域
    const doorWalls = roomDoorWalls.get(rPos.id);
    const padLeft = doorWalls?.has('W') ? 42 : 18;
    const padRight = doorWalls?.has('E') ? 42 : 18;
    const padTop = doorWalls?.has('N') ? 48 : 44;
    const padBottom = doorWalls?.has('S') ? 44 : 18;
    const innerX = rPos.x + padLeft;
    const innerY = rPos.y + padTop;
    const innerW = Math.max(60, rPos.width - padLeft - padRight);
    const innerH = Math.max(44, rPos.height - padTop - padBottom);

    interface RoomElementEntry {
      kind: 'item' | 'person';
      id: string;
      at?: CompassPosition;
      width: number;
      height: number;
      itemIdx?: number;
      personId?: string;
    }

    const entries: RoomElementEntry[] = [];
    rPos.room.items.forEach((it, idx) => {
      const sz = measureItemBox(it.label, it.shape);
      entries.push({ kind: 'item', id: it.id, at: it.at, width: sz.width, height: sz.height, itemIdx: idx });
    });
    for (const pid of rPos.room.personIds) {
      const p = personMap.get(pid);
      if (!p) continue;
      const sz = measureFloorPersonBox(p.name, p.role, p.status);
      entries.push({ kind: 'person', id: p.id, at: p.at, width: sz.width, height: sz.height, personId: p.id });
    }

    // 方位スロット割り当て
    const usedSlots = new Set<CompassPosition>();
    for (const e of entries) {
      if (e.at) usedSlots.add(e.at);
    }

    const slotGroups = new Map<CompassPosition, RoomElementEntry[]>();
    for (const e of entries) {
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
  }

  // 部屋に属さない人物（例：動線参照のみの人物）があれば右外側に並べる
  let strayY = originY + 20;
  const strayX = originX + (maxGx - minGx) * CELL_W + 24;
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
  let maxX = Math.max(360, noteMaxW, originX + (maxGx - minGx) * CELL_W + padding + compassRightExtra);
  let maxY = Math.max(240, noteMaxH, originY + (maxGy - minGy) * CELL_H + padding);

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
