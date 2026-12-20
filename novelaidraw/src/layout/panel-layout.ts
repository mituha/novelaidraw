import type {
  DiagramDirection,
  GraphIR,
  PanelNodeIR,
  Point2D,
  PositionedGraph,
  PositionedPanel,
  PositionedPanelCell,
  PositionedPanelEdge
} from '../types';
import { layoutNotes, type BoxRect } from './note-layout';

/** Pointy-top Hex の描画半径と中心間隔 */
const HEX_RADIUS = 46;
const HEX_STEP = 50;
/** Square マスの描画サイズと中心間隔 */
const SQUARE_SIZE = 88;
const SQUARE_STEP = 96;

/** Pointy-top Hex の 6 隣接方向（時計回り：右上→右→右下→左下→左→左上） */
const HEX_DIRS: ReadonlyArray<[number, number]> = [
  [1, -1],
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1]
];

/** リング外周を時計回りに歩く 6 辺の進行方向（上辺 E → SE → SW → W → NW → NE） */
const HEX_RING_WALK_DIRS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1]
];

/** Square 格子の 4 隣接方向（上→右→下→左） */
const SQUARE_DIRS: ReadonlyArray<[number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0]
];

function coordKey(q: number, r: number): string {
  return `${q},${r}`;
}

/**
 * Hex の 2 点間の軸座標距離（1 なら隣接）
 */
export function hexAxialDistance(a: [number, number], b: [number, number]): number {
  const dq = a[0] - b[0];
  const dr = a[1] - b[1];
  const ds = -dq - dr;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds));
}

/**
 * 指定リング r (>= 1) の全 6r マスを時計盤スロット順（slot 0 = 基準点、mod 6r）で列挙する
 * - 偶数リング: 12時方向 (r/2, -r) が slot 0 (= 6r)
 * - 奇数リング: 11時方向 ((r-1)/2, -r) が slot 0 (= 6r)、1時方向が slot 1
 */
export function enumerateHexRing(ring: number): Array<[number, number]> {
  if (ring <= 0) return [[0, 0]];
  const raw: Array<[number, number]> = [];
  let q = 0;
  let r = -ring;
  for (let side = 0; side < 6; side++) {
    const [dq, dr] = HEX_RING_WALK_DIRS[side];
    for (let step = 0; step < ring; step++) {
      raw.push([q, r]);
      q += dq;
      r += dr;
    }
  }
  const offset = Math.floor(ring / 2);
  return [...raw.slice(offset), ...raw.slice(0, offset)];
}

/**
 * Hex の時計盤座標 (ring, slot) を Pointy-top 軸座標 (q, r) へ変換する
 */
export function hexRingSlotToAxial(ring: number, slot: number): [number, number] {
  if (ring <= 0) return [0, 0];
  const total = 6 * ring;
  const normSlot = ((slot % total) + total) % total;
  const cells = enumerateHexRing(ring);
  return cells[normSlot];
}

/**
 * Pointy-top 軸座標 (q, r) を時計盤座標 (ring, slot) へ逆変換する
 * （奇数リングの基準点 slot=0 は内部的に 0 を返す。mod 6r で 6r と同一）
 */
export function hexAxialToRingSlot(q: number, r: number): [number, number] {
  const ring = hexAxialDistance([0, 0], [q, r]);
  if (ring === 0) return [0, 0];
  const cells = enumerateHexRing(ring);
  const idx = cells.findIndex(([cq, cr]) => cq === q && cr === r);
  return [ring, idx >= 0 ? idx : 0];
}

function hexAxialToPixel(q: number, r: number): Point2D {
  return {
    x: HEX_STEP * Math.sqrt(3) * (q + r / 2),
    y: HEX_STEP * 1.5 * r
  };
}

function hexPolygonPoints(cx: number, cy: number, radius: number): Point2D[] {
  const pts: Point2D[] = [];
  for (let i = 0; i < 6; i++) {
    // Pointy-top: -90°, -30°, 30°, 90°, 150°, 210°
    const deg = 60 * i - 30;
    const rad = (deg * Math.PI) / 180;
    pts.push({
      x: cx + radius * Math.cos(rad),
      y: cy + radius * Math.sin(rad)
    });
  }
  return pts;
}

function squareToPixel(x: number, y: number): Point2D {
  return {
    x: x * SQUARE_STEP,
    y: y * SQUARE_STEP
  };
}

function squarePolygonPoints(cx: number, cy: number, size: number): Point2D[] {
  const h = size / 2;
  return [
    { x: cx - h, y: cy - h },
    { x: cx + h, y: cy - h },
    { x: cx + h, y: cy + h },
    { x: cx - h, y: cy + h }
  ];
}

/**
 * 均一パネル図（panel）の決定論的レイアウトを実行し、PositionedGraph を返す
 */
export function layoutPanelDiagram(
  ir: GraphIR,
  direction: DiagramDirection,
  padding: number
): PositionedGraph {
  const panelIr = ir.panel!;
  const isHex = panelIr.shape === 'hex';
  const titleOffsetY = ir.metadata.title ? 46 : 0;

  const nodeOrder = new Map(panelIr.nodes.map((n, i) => [n.id, i]));
  const groupColorMap = new Map(panelIr.groups.map((g) => [g.id, g.color]));

  // 無向隣接マップ＆入出次数
  const adj = new Map<string, Set<string>>();
  const inDeg = new Map<string, number>();
  const outDeg = new Map<string, number>();
  for (const n of panelIr.nodes) {
    adj.set(n.id, new Set());
    inDeg.set(n.id, 0);
    outDeg.set(n.id, 0);
  }
  for (const e of panelIr.edges) {
    if (e.from === e.to) continue;
    if (!adj.has(e.from) || !adj.has(e.to)) continue;
    adj.get(e.from)!.add(e.to);
    adj.get(e.to)!.add(e.from);
    outDeg.set(e.from, (outDeg.get(e.from) ?? 0) + 1);
    inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
  }

  // 共通の隣接ノード（複数前提）を共有するペアの親和度スコア
  const sharedChildPairs = new Set<string>();
  for (const n of panelIr.nodes) {
    const parents = panelIr.edges.filter((e) => e.to === n.id).map((e) => e.from);
    if (parents.length >= 2) {
      for (let i = 0; i < parents.length; i++) {
        for (let j = i + 1; j < parents.length; j++) {
          const key = [parents[i], parents[j]].sort().join('::');
          sharedChildPairs.add(key);
        }
      }
    }
  }

  // Square のデフォルト盤面サイズ決定
  const defaultSqCols =
    panelIr.squareCols ??
    Math.max(1, Math.ceil(Math.sqrt(Math.max(1, panelIr.nodes.length))));
  const defaultSqRows =
    panelIr.squareRows ??
    Math.max(1, Math.ceil(panelIr.nodes.length / defaultSqCols));

  const getNeighbors = (c: [number, number]): Array<[number, number]> => {
    const dirs = isHex ? HEX_DIRS : SQUARE_DIRS;
    return dirs.map(([dq, dr]) => [c[0] + dq, c[1] + dr]);
  };

  const gridDist = (a: [number, number], b: [number, number]): number => {
    if (isHex) return hexAxialDistance(a, b);
    return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
  };

  // 1. 明示 at 指定ノードを固定配置
  const fixedCoords = new Map<string, [number, number]>();
  const fixedOccupied = new Set<string>();
  for (const n of panelIr.nodes) {
    if (!n.at) continue;
    const coord: [number, number] = isHex
      ? hexRingSlotToAxial(Math.max(0, n.at[0]), n.at[1])
      : [n.at[0], n.at[1]];
    const key = coordKey(coord[0], coord[1]);
    if (!fixedOccupied.has(key)) {
      fixedCoords.set(n.id, coord);
      fixedOccupied.add(key);
    }
  }

  const placedCoords = new Map<string, [number, number]>(fixedCoords);
  const occupied = new Set<string>(fixedOccupied);

  const hasEdges = panelIr.edges.length > 0;

  if (!hasEdges) {
    // 2A. 依存関係なし（ビンゴカード等）：決定論的ラスタ順 / 渦巻き順で空きマスへ順次配置
    const unplaced = panelIr.nodes.filter((n) => !placedCoords.has(n.id));
    if (isHex) {
      let ring = 0;
      const pool: Array<[number, number]> = [];
      for (const n of unplaced) {
        while (pool.length === 0) {
          for (const c of enumerateHexRing(ring)) {
            if (!occupied.has(coordKey(c[0], c[1]))) pool.push(c);
          }
          ring++;
        }
        const chosen = pool.shift()!;
        placedCoords.set(n.id, chosen);
        occupied.add(coordKey(chosen[0], chosen[1]));
      }
    } else {
      let cursor = 0;
      for (const n of unplaced) {
        while (true) {
          const x = cursor % defaultSqCols;
          const y = Math.floor(cursor / defaultSqCols);
          cursor++;
          const key = coordKey(x, y);
          if (!occupied.has(key)) {
            placedCoords.set(n.id, [x, y]);
            occupied.add(key);
            break;
          }
        }
      }
    }
  } else {
    // 2B. 依存関係あり：複数前提の隣接制約を満たす決定論的バックトラッキング探索
    // 固定ノードが 1 つもない場合はルート候補を中心に配置
    if (placedCoords.size === 0 && panelIr.nodes.length > 0) {
      const root = [...panelIr.nodes].sort((a, b) => {
        const inA = inDeg.get(a.id) ?? 0;
        const inB = inDeg.get(b.id) ?? 0;
        if (inA === 0 && inB !== 0) return -1;
        if (inB === 0 && inA !== 0) return 1;
        const degDiff = (adj.get(b.id)?.size ?? 0) - (adj.get(a.id)?.size ?? 0);
        if (degDiff !== 0) return degDiff;
        return (nodeOrder.get(a.id) ?? 0) - (nodeOrder.get(b.id) ?? 0);
      })[0];
      const rootCoord: [number, number] = isHex
        ? [0, 0]
        : [Math.floor(defaultSqCols / 2), Math.floor(defaultSqRows / 2)];
      placedCoords.set(root.id, rootCoord);
      occupied.add(coordKey(rootCoord[0], rootCoord[1]));
    }

    // ルートからの BFS 深さを算出（配置優先度用）
    const depthMap = new Map<string, number>();
    const bfsQ: string[] = [];
    for (const id of placedCoords.keys()) {
      depthMap.set(id, 0);
      bfsQ.push(id);
    }
    while (bfsQ.length > 0) {
      const cur = bfsQ.shift()!;
      const d = depthMap.get(cur) ?? 0;
      for (const nb of adj.get(cur) ?? []) {
        if (!depthMap.has(nb)) {
          depthMap.set(nb, d + 1);
          bfsQ.push(nb);
        }
      }
    }

    // 連結ノード（少なくとも 1 本の隣接エッジを持つ未配置ノード）を対象に厳密バックトラッキング
    const connectedUnplaced = panelIr.nodes
      .filter((n) => !placedCoords.has(n.id) && (adj.get(n.id)?.size ?? 0) > 0)
      .map((n) => n.id);

    const exactResult = solveAdjacentPlacement(
      connectedUnplaced,
      placedCoords,
      occupied,
      adj,
      depthMap,
      sharedChildPairs,
      nodeOrder,
      getNeighbors,
      isHex,
      25000
    );

    if (exactResult) {
      placedCoords.clear();
      occupied.clear();
      for (const [id, c] of exactResult.entries()) {
        placedCoords.set(id, c);
        occupied.add(coordKey(c[0], c[1]));
      }
    } else {
      // 厳密解が存在しない場合（7隣接以上や離れた at 固定等）は距離和最小の空きマスへ決定論的フォールバック
      const remaining = [...connectedUnplaced].sort((a, b) => {
        const da = depthMap.get(a) ?? 999;
        const db = depthMap.get(b) ?? 999;
        if (da !== db) return da - db;
        return (nodeOrder.get(a) ?? 0) - (nodeOrder.get(b) ?? 0);
      });

      while (remaining.length > 0) {
        // 配置済み隣接が最も多いノードを優先選択
        remaining.sort((a, b) => {
          const pa = [...(adj.get(a) ?? [])].filter((nb) => placedCoords.has(nb)).length;
          const pb = [...(adj.get(b) ?? [])].filter((nb) => placedCoords.has(nb)).length;
          if (pb !== pa) return pb - pa;
          const da = depthMap.get(a) ?? 999;
          const db = depthMap.get(b) ?? 999;
          if (da !== db) return da - db;
          return (nodeOrder.get(a) ?? 0) - (nodeOrder.get(b) ?? 0);
        });
        const nextId = remaining.shift()!;
        const placedNbs = [...(adj.get(nextId) ?? [])]
          .map((nb) => placedCoords.get(nb))
          .filter((c): c is [number, number] => Boolean(c));
        const chosen = findBestFallbackCell(placedNbs, occupied, getNeighbors, gridDist, isHex);
        placedCoords.set(nextId, chosen);
        occupied.add(coordKey(chosen[0], chosen[1]));
      }
    }

    // 孤立ノード（エッジを持たない未配置ノード）を空きマスへ配置
    const isolated = panelIr.nodes.filter((n) => !placedCoords.has(n.id));
    for (const n of isolated) {
      const chosen = findBestFallbackCell([], occupied, getNeighbors, gridDist, isHex);
      placedCoords.set(n.id, chosen);
      occupied.add(coordKey(chosen[0], chosen[1]));
    }
  }

  // 3. 盤面全体のセル座標・空白グリッドマスを構築
  const centerCoord: [number, number] = isHex
    ? [0, 0]
    : [Math.floor(defaultSqCols / 2), Math.floor(defaultSqRows / 2)];

  const rawCells: PositionedPanelCell[] = [];
  const rawEmptyCells: PositionedPanelCell[] = [];

  const makeCell = (coord: [number, number], node?: PanelNodeIR): PositionedPanelCell => {
    const pt = isHex ? hexAxialToPixel(coord[0], coord[1]) : squareToPixel(coord[0], coord[1]);
    const pts = isHex
      ? hexPolygonPoints(pt.x, pt.y, HEX_RADIUS)
      : squarePolygonPoints(pt.x, pt.y, SQUARE_SIZE);
    const [ring, slot] = isHex
      ? hexAxialToRingSlot(coord[0], coord[1])
      : [gridDist(centerCoord, coord), coord[1]];
    const halfW = isHex ? (HEX_RADIUS * Math.sqrt(3)) / 2 : SQUARE_SIZE / 2;
    const halfH = isHex ? HEX_RADIUS : SQUARE_SIZE / 2;
    const fillColor = node
      ? (node.color ?? (node.groupId ? groupColorMap.get(node.groupId) : undefined))
      : undefined;

    return {
      node,
      coord,
      ring,
      slot,
      cx: pt.x,
      cy: pt.y,
      points: pts,
      fillColor,
      x: pt.x - halfW,
      y: pt.y - halfH,
      width: halfW * 2,
      height: halfH * 2
    };
  };

  for (const n of panelIr.nodes) {
    const coord = placedCoords.get(n.id);
    if (!coord) continue;
    rawCells.push(makeCell(coord, n));
  }

  if (panelIr.showGrid) {
    if (isHex) {
      const maxPlacedRing = rawCells.reduce((m, c) => Math.max(m, c.ring), 0);
      const maxRing = Math.max(panelIr.hexRings ?? 0, maxPlacedRing);
      for (let r = 0; r <= maxRing; r++) {
        for (const c of enumerateHexRing(r)) {
          if (!occupied.has(coordKey(c[0], c[1]))) {
            rawEmptyCells.push(makeCell(c, undefined));
          }
        }
      }
    } else {
      let minX = 0;
      let minY = 0;
      let maxX = defaultSqCols - 1;
      let maxY = defaultSqRows - 1;
      for (const c of rawCells) {
        minX = Math.min(minX, c.coord[0]);
        maxX = Math.max(maxX, c.coord[0]);
        minY = Math.min(minY, c.coord[1]);
        maxY = Math.max(maxY, c.coord[1]);
      }
      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          if (!occupied.has(coordKey(x, y))) {
            rawEmptyCells.push(makeCell([x, y], undefined));
          }
        }
      }
    }
  }

  // 4. バウンディングボックス計算とキャンバス原点への平行移動
  const allCells = [...rawCells, ...rawEmptyCells];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of allCells) {
    minX = Math.min(minX, c.x);
    minY = Math.min(minY, c.y);
    maxX = Math.max(maxX, c.x + c.width);
    maxY = Math.max(maxY, c.y + c.height);
  }
  if (!Number.isFinite(minX)) {
    minX = -60;
    maxX = 60;
    minY = -60;
    maxY = 60;
  }

  const shiftX = padding + 18 - minX;
  const shiftY = padding + 18 - minY;

  const shiftCell = (c: PositionedPanelCell): PositionedPanelCell => ({
    ...c,
    cx: c.cx + shiftX,
    cy: c.cy + shiftY,
    x: c.x + shiftX,
    y: c.y + shiftY,
    points: c.points.map((p) => ({ x: p.x + shiftX, y: p.y + shiftY }))
  });

  const cells = rawCells.map(shiftCell);
  const emptyCells = rawEmptyCells.map(shiftCell);

  const cellById = new Map<string, PositionedPanelCell>();
  const targetBoxes = new Map<string, BoxRect>();
  const occupiedBoxes: BoxRect[] = [];
  for (const c of cells) {
    if (!c.node) continue;
    cellById.set(c.node.id, c);
    const box: BoxRect = { x: c.x, y: c.y, width: c.width, height: c.height };
    targetBoxes.set(c.node.id, box);
    occupiedBoxes.push(box);
  }

  // 5. 接続線（PositionedPanelEdge）構築
  const edges: PositionedPanelEdge[] = [];
  for (const e of panelIr.edges) {
    const cFrom = cellById.get(e.from);
    const cTo = cellById.get(e.to);
    if (!cFrom || !cTo) continue;
    edges.push({
      id: e.id,
      from: e.from,
      to: e.to,
      x1: cFrom.cx,
      y1: cFrom.cy,
      x2: cTo.cx,
      y2: cTo.cy,
      isAdjacent: gridDist(cFrom.coord, cTo.coord) === 1,
      directed: e.arrow !== '--' && e.arrow !== '---',
      arrow: e.arrow,
      label: e.label,
      color: e.color
    });
  }

  // 6. 吹き出し（note for）の衝突回避配置
  const contentW = Math.max(240, maxX - minX + (padding + 18) * 2);
  const contentH = Math.max(200, maxY - minY + (padding + 18) * 2);
  const { notes, maxWidth: noteMaxW, maxHeight: noteMaxH } = layoutNotes(
    ir,
    targetBoxes,
    occupiedBoxes,
    [],
    padding
  );

  const positionedPanel: PositionedPanel = {
    shape: panelIr.shape,
    showGrid: panelIr.showGrid,
    cellRadius: isHex ? HEX_RADIUS : SQUARE_SIZE / 2,
    cells,
    emptyCells,
    edges
  };

  return {
    kind: 'panel',
    title: ir.metadata.title,
    theme: ir.metadata.theme ?? 'dark',
    direction,
    width: Math.ceil(Math.max(contentW, noteMaxW)),
    height: Math.ceil(Math.max(contentH, noteMaxH) + titleOffsetY),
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
    panel: positionedPanel
  };
}

/**
 * 複数前提の隣接制約をすべて満たす配置を MRV + 決定論的バックトラッキングで探索する
 */
function solveAdjacentPlacement(
  unplacedIds: string[],
  initialPlaced: Map<string, [number, number]>,
  initialOccupied: Set<string>,
  adj: Map<string, Set<string>>,
  depthMap: Map<string, number>,
  sharedChildPairs: Set<string>,
  nodeOrder: Map<string, number>,
  getNeighbors: (c: [number, number]) => Array<[number, number]>,
  isHex: boolean,
  maxSteps: number
): Map<string, [number, number]> | undefined {
  const placed = new Map<string, [number, number]>(initialPlaced);
  const occupied = new Set<string>(initialOccupied);
  const remaining = new Set<string>(unplacedIds);
  let steps = 0;

  const getValidCandidates = (id: string): Array<[number, number]> => {
    const placedNbs: Array<[number, number]> = [];
    for (const nb of adj.get(id) ?? []) {
      const c = placed.get(nb);
      if (c) placedNbs.push(c);
    }
    if (placedNbs.length === 0) return [];

    // 最初の配置済み隣接の空き隣接マスから、他のすべての配置済み隣接にも隣接するマスを抽出
    let cands = getNeighbors(placedNbs[0]).filter((c) => !occupied.has(coordKey(c[0], c[1])));
    for (let i = 1; i < placedNbs.length && cands.length > 0; i++) {
      const nbSet = new Set(getNeighbors(placedNbs[i]).map((c) => coordKey(c[0], c[1])));
      cands = cands.filter((c) => nbSet.has(coordKey(c[0], c[1])));
    }

    // 候補の並び順：共通子孫を共有する配置済み兄弟と隣接するマスを優先 → リングが小さい順 → スロット順
    const affinityNeighbors: Array<[number, number]> = [];
    for (const [pid, pCoord] of placed.entries()) {
      const pairKey = [id, pid].sort().join('::');
      if (sharedChildPairs.has(pairKey)) {
        affinityNeighbors.push(pCoord);
      }
    }

    cands.sort((a, b) => {
      if (affinityNeighbors.length > 0) {
        const adjA = affinityNeighbors.filter((p) => (isHex ? hexAxialDistance(a, p) === 1 : Math.abs(a[0] - p[0]) + Math.abs(a[1] - p[1]) === 1)).length;
        const adjB = affinityNeighbors.filter((p) => (isHex ? hexAxialDistance(b, p) === 1 : Math.abs(b[0] - p[0]) + Math.abs(b[1] - p[1]) === 1)).length;
        if (adjB !== adjA) return adjB - adjA;
      }
      if (isHex) {
        const [ra, sa] = hexAxialToRingSlot(a[0], a[1]);
        const [rb, sb] = hexAxialToRingSlot(b[0], b[1]);
        if (ra !== rb) return ra - rb;
        return sa - sb;
      }
      if (a[1] !== b[1]) return a[1] - b[1];
      return a[0] - b[0];
    });

    return cands;
  };

  const dfs = (): boolean => {
    if (remaining.size === 0) return true;
    steps++;
    if (steps > maxSteps) return false;

    // 次に配置するノードを MRV（配置済み隣接あり・候補数最小・複数前提優先）で選択
    let chosenId: string | undefined;
    let chosenCands: Array<[number, number]> = [];
    let bestScore = Infinity;

    for (const id of remaining) {
      let placedNbCount = 0;
      for (const nb of adj.get(id) ?? []) {
        if (placed.has(nb)) placedNbCount++;
      }
      if (placedNbCount === 0) continue;

      const cands = getValidCandidates(id);
      if (cands.length === 0) {
        // この時点で既に詰んでいるため即座に枝刈りバックトラック
        return false;
      }
      // 複数前提 (placedNbCount >= 2) と候補数の少なさ (cands.length) を最優先
      const depth = depthMap.get(id) ?? 99;
      const order = nodeOrder.get(id) ?? 0;
      const score = cands.length * 10000 - placedNbCount * 2000 + depth * 100 + order * 0.01;
      if (score < bestScore) {
        bestScore = score;
        chosenId = id;
        chosenCands = cands;
      }
    }

    // 連結成分が分離している場合は、未配置のうち先頭を空きマスに置いて続行
    if (!chosenId) {
      const firstId = [...remaining].sort((a, b) => (nodeOrder.get(a) ?? 0) - (nodeOrder.get(b) ?? 0))[0];
      const fallback = findBestFallbackCell(
        [],
        occupied,
        getNeighbors,
        (a, b) => (isHex ? hexAxialDistance(a, b) : Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])),
        isHex
      );
      placed.set(firstId, fallback);
      occupied.add(coordKey(fallback[0], fallback[1]));
      remaining.delete(firstId);
      const ok = dfs();
      if (ok) return true;
      placed.delete(firstId);
      occupied.delete(coordKey(fallback[0], fallback[1]));
      remaining.add(firstId);
      return false;
    }

    remaining.delete(chosenId);
    for (const cand of chosenCands) {
      const key = coordKey(cand[0], cand[1]);
      placed.set(chosenId, cand);
      occupied.add(key);
      if (dfs()) return true;
      placed.delete(chosenId);
      occupied.delete(key);
      if (steps > maxSteps) break;
    }
    remaining.add(chosenId);
    return false;
  };

  return dfs() ? placed : undefined;
}

function findBestFallbackCell(
  placedNeighbors: Array<[number, number]>,
  occupied: Set<string>,
  getNeighbors: (c: [number, number]) => Array<[number, number]>,
  gridDist: (a: [number, number], b: [number, number]) => number,
  isHex: boolean
): [number, number] {
  // 既存配置済み隣接の周囲 1〜2 歩以内の空きマスを候補化
  const candMap = new Map<string, [number, number]>();
  for (const nb of placedNeighbors) {
    for (const c1 of getNeighbors(nb)) {
      const k1 = coordKey(c1[0], c1[1]);
      if (!occupied.has(k1)) candMap.set(k1, c1);
      for (const c2 of getNeighbors(c1)) {
        const k2 = coordKey(c2[0], c2[1]);
        if (!occupied.has(k2)) candMap.set(k2, c2);
      }
    }
  }

  if (candMap.size > 0 && placedNeighbors.length > 0) {
    const cands = [...candMap.values()];
    cands.sort((a, b) => {
      const sumA = placedNeighbors.reduce((s, p) => s + gridDist(a, p), 0);
      const sumB = placedNeighbors.reduce((s, p) => s + gridDist(b, p), 0);
      if (sumA !== sumB) return sumA - sumB;
      if (isHex) {
        const [ra, sa] = hexAxialToRingSlot(a[0], a[1]);
        const [rb, sb] = hexAxialToRingSlot(b[0], b[1]);
        return ra !== rb ? ra - rb : sa - sb;
      }
      return a[1] !== b[1] ? a[1] - b[1] : a[0] - b[0];
    });
    return cands[0];
  }

  // 盤面中心から外向きに最初の空きマスを探索
  if (isHex) {
    for (let r = 0; r <= 12; r++) {
      for (const c of enumerateHexRing(r)) {
        if (!occupied.has(coordKey(c[0], c[1]))) return c;
      }
    }
    return [0, 0];
  }

  for (let radius = 0; radius <= 16; radius++) {
    for (let y = 0; y <= radius; y++) {
      for (let x = 0; x <= radius; x++) {
        if (!occupied.has(coordKey(x, y))) return [x, y];
      }
    }
  }
  return [0, 0];
}
