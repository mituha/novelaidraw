import type { GraphIR, Point2D, PositionedNote, PositionedRoom } from '../types';
import { hasRubyOrBouten } from '../utils/novel-text';
import { measureTextBlock } from './text-measure';

export interface BoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rectsOverlap(a: BoxRect, b: BoxRect, margin = 6): boolean {
  return !(
    a.x + a.width + margin <= b.x ||
    b.x + b.width + margin <= a.x ||
    a.y + a.height + margin <= b.y ||
    b.y + b.height + margin <= a.y
  );
}

/**
 * targetRect の外周境界線上で toward 中心方向に最も近いアンカー座標を求める
 */
function edgeAnchorToward(rect: BoxRect, toward: BoxRect): Point2D {
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const tx = toward.x + toward.width / 2;
  const ty = toward.y + toward.height / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };

  const hw = rect.width / 2;
  const hh = rect.height / 2;
  const scaleX = dx !== 0 ? hw / Math.abs(dx) : Infinity;
  const scaleY = dy !== 0 ? hh / Math.abs(dy) : Infinity;
  const t = Math.min(scaleX, scaleY);
  return { x: cx + dx * t, y: cy + dy * t };
}

/**
 * 全ダイアグラム共通の吹き出し・注釈 (NoteIR) の配置を計算する
 */
export function layoutNotes(
  ir: GraphIR,
  targetBoxes: Map<string, BoxRect>,
  occupiedBoxes: BoxRect[],
  rooms: PositionedRoom[] = [],
  padding = 24
): {
  notes: PositionedNote[];
  maxWidth: number;
  maxHeight: number;
} {
  const notes: PositionedNote[] = [];
  const usedBoxes = [...occupiedBoxes];
  const roomMap = new Map(rooms.map((r) => [r.id, r]));

  let maxWidth = 0;
  let maxHeight = 0;
  for (const box of occupiedBoxes) {
    maxWidth = Math.max(maxWidth, box.x + box.width + padding);
    maxHeight = Math.max(maxHeight, box.y + box.height + padding);
  }

  let fallbackCursorY = padding;

  for (const noteIr of ir.notes) {
    const metrics = measureTextBlock(noteIr.text, 11);
    const width = Math.max(88, Math.min(260, metrics.width + 24));
    const singleHeight = hasRubyOrBouten(noteIr.text) ? 38 : 28;
    const height = metrics.lines.length > 1
      ? Math.max(singleHeight, metrics.height + 14)
      : singleHeight;

    let anchor: Point2D | undefined;
    let placed: BoxRect | undefined;

    const targetRect = noteIr.targetId ? targetBoxes.get(noteIr.targetId) : undefined;
    const containingRoom = noteIr.roomId ? roomMap.get(noteIr.roomId) : undefined;
    const allRoomBoxes: BoxRect[] = rooms.map((r) => ({ x: r.x, y: r.y, width: r.width, height: r.height }));

    if (targetRect) {
      // ターゲット周辺の候補位置（右横、左横、斜め下、下、上、斜め上）を順に試行
      const candidates: BoxRect[] = [
        { x: targetRect.x + targetRect.width + 14, y: targetRect.y + (targetRect.height - height) / 2, width, height },
        { x: targetRect.x - width - 14, y: targetRect.y + (targetRect.height - height) / 2, width, height },
        { x: targetRect.x - width - 10, y: targetRect.y + targetRect.height + 10, width, height },
        { x: targetRect.x + targetRect.width + 10, y: targetRect.y + targetRect.height + 10, width, height },
        { x: targetRect.x + (targetRect.width - width) / 2, y: targetRect.y + targetRect.height + 14, width, height },
        { x: targetRect.x + (targetRect.width - width) / 2, y: targetRect.y - height - 14, width, height },
        { x: targetRect.x - width - 10, y: targetRect.y - height - 10, width, height },
        { x: targetRect.x + targetRect.width + 10, y: targetRect.y - height - 10, width, height }
      ];

      // 部屋が分かっている場合、まず部屋内部の空き領域（家具・人物・ドア・他注釈に非重複）を優先探索
      if (containingRoom) {
        const insideRoom = (c: BoxRect) =>
          c.x >= containingRoom.x + 8 &&
          c.y >= containingRoom.y + 32 &&
          c.x + c.width <= containingRoom.x + containingRoom.width - 8 &&
          c.y + c.height <= containingRoom.y + containingRoom.height - 8;

        for (const c of candidates) {
          if (insideRoom(c) && !usedBoxes.some((u) => rectsOverlap(c, u, 4))) {
            placed = c;
            break;
          }
        }

        // 近傍候補が埋まっている場合は部屋内の隅（SW/SE/NW/NE）を探索
        if (!placed) {
          const cornerCandidates: BoxRect[] = [
            { x: containingRoom.x + 12, y: containingRoom.y + containingRoom.height - height - 12, width, height },
            { x: containingRoom.x + containingRoom.width - width - 12, y: containingRoom.y + containingRoom.height - height - 12, width, height },
            { x: containingRoom.x + 12, y: containingRoom.y + 36, width, height },
            { x: containingRoom.x + containingRoom.width - width - 12, y: containingRoom.y + 36, width, height }
          ];
          for (const c of cornerCandidates) {
            if (insideRoom(c) && !usedBoxes.some((u) => rectsOverlap(c, u, 4))) {
              placed = c;
              break;
            }
          }
        }
      }

      // 部屋内に収まらなければ部屋外側を含め全体の中で重ならない位置を選択
      if (!placed) {
        const outerObstacles = [...usedBoxes, ...allRoomBoxes];
        for (const c of candidates) {
          const clamped: BoxRect = {
            ...c,
            x: Math.max(padding, c.x),
            y: Math.max(padding, c.y)
          };
          if (!outerObstacles.some((u) => rectsOverlap(clamped, u, 4))) {
            placed = clamped;
            break;
          }
        }
      }

      if (!placed) {
        // いずれも衝突する場合は、ターゲット下側に十分距離をとって配置
        placed = {
          x: Math.max(padding, targetRect.x + (targetRect.width - width) / 2),
          y: targetRect.y + targetRect.height + 24,
          width,
          height
        };
      }

      anchor = edgeAnchorToward(targetRect, placed);
    } else if (containingRoom) {
      // target なし・room 内配置（at 方位があれば利用）
      const at = noteIr.at ?? 'SE';
      const padX = 14;
      const padTop = 34;
      const padBottom = 14;
      let cx = containingRoom.x + padX;
      let cy = containingRoom.y + containingRoom.height - height - padBottom;

      if (at.includes('E')) cx = containingRoom.x + containingRoom.width - width - padX;
      else if (at === 'N' || at === 'S' || at === 'C') cx = containingRoom.x + (containingRoom.width - width) / 2;

      if (at.includes('N')) cy = containingRoom.y + padTop;
      else if (at === 'W' || at === 'E' || at === 'C') cy = containingRoom.y + (containingRoom.height - height) / 2;

      placed = { x: cx, y: cy, width, height };
      if (usedBoxes.some((u) => rectsOverlap(placed!, u, 4))) {
        placed = {
          x: Math.max(padding, containingRoom.x + (containingRoom.width - width) / 2),
          y: containingRoom.y + containingRoom.height + 14,
          width,
          height
        };
      }
    } else {
      // 完全独立メモ
      placed = {
        x: Math.max(padding, maxWidth - width - padding),
        y: fallbackCursorY,
        width,
        height
      };
      fallbackCursorY += height + 10;
    }

    usedBoxes.push(placed);
    maxWidth = Math.max(maxWidth, placed.x + placed.width + padding);
    maxHeight = Math.max(maxHeight, placed.y + placed.height + padding);

    notes.push({
      id: noteIr.id,
      note: noteIr,
      x: placed.x,
      y: placed.y,
      width: placed.width,
      height: placed.height,
      anchor
    });
  }

  return { notes, maxWidth, maxHeight };
}
