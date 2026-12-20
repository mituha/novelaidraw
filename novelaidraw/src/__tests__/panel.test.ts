import { describe, expect, it } from 'vitest';
import {
  enumerateHexRing,
  hexAxialDistance,
  hexAxialToRingSlot,
  hexRingSlotToAxial,
  layout,
  parse,
  render
} from '../index';

describe('均一パネル図 (panel) 機能', () => {
  it('Hex 時計盤スロット規約: 奇数リングは11時が0/6r・1時が1、偶数リングは12時が0/6r、双方向一致', () => {
    // 中心
    expect(hexRingSlotToAxial(0, 0)).toEqual([0, 0]);
    expect(hexAxialToRingSlot(0, 0)).toEqual([0, 0]);

    // リング 1 (6マス): 0 と 6 が同一(11時: [0,-1])、1 が 1時([1,-1])
    expect(enumerateHexRing(1).length).toBe(6);
    expect(hexRingSlotToAxial(1, 0)).toEqual([0, -1]);
    expect(hexRingSlotToAxial(1, 6)).toEqual([0, -1]);
    expect(hexRingSlotToAxial(1, 1)).toEqual([1, -1]);
    expect(hexRingSlotToAxial(1, 5)).toEqual([-1, 0]);

    // リング 2 (12マス): 0 と 12 が同一(真上12時: [1,-2])、1 が 1時([2,-2])
    expect(enumerateHexRing(2).length).toBe(12);
    expect(hexRingSlotToAxial(2, 0)).toEqual([1, -2]);
    expect(hexRingSlotToAxial(2, 12)).toEqual([1, -2]);
    expect(hexRingSlotToAxial(2, 1)).toEqual([2, -2]);

    // リング 1〜3 全マスの双方向一致と距離検証
    for (let ring = 1; ring <= 3; ring++) {
      const cells = enumerateHexRing(ring);
      expect(cells.length).toBe(6 * ring);
      cells.forEach(([q, r], slot) => {
        expect(hexAxialDistance([0, 0], [q, r])).toBe(ring);
        expect(hexRingSlotToAxial(ring, slot)).toEqual([q, r]);
        expect(hexAxialToRingSlot(q, r)).toEqual([ring, slot]);
      });
    }
  });

  it('Issue #3 スキルパネル（13ノード・3つの複数前提）: 依存指定のみで全依存ペアが隣接配置される', async () => {
    const dsl = `---
title: スキルパネル
shape: hex
grid: true
size: 3
---
panel

skill "スキル" [at: "0,0"]
nuigurumi "ぬいぐるみ" [at: "1,6"]
saihou "裁縫" [at: "1,5"]
mokkou "木工"
random "ランダム"
ryouri "料理"
fuyuu "浮遊"
mahoujin "魔法陣"
jikosaisei "自己再生"

skill --> nuigurumi
skill --> saihou
skill --> mokkou
skill --> random
skill --> ryouri
skill --> fuyuu
ryouri --> kaitai "解体"
nuigurumi --> jikosaisei
saihou --> jikosaisei
fuyuu --> maryoku "魔力操作"
maryoku --> tsutsuki "憑啄木鳥"
fuyuu --> tsutsuki
maryoku --> mahoujin
saihou --> mahoujin
mahoujin --> kii "奇異鳥怨霊"
note for jikosaisei "ぬいぐるみと裁縫の両方が必要"
`;
    const ir = parse(dsl);
    expect(ir.kind).toBe('panel');
    expect(ir.panel!.nodes.length).toBe(13);

    const graph = await layout(ir);
    const panel = graph.panel!;
    expect(panel.cells.length).toBe(13);
    // 全 15 本の依存エッジすべてが隣接マス（Hex 距離 1）に収まること！
    expect(panel.edges.length).toBe(15);
    for (const edge of panel.edges) {
      expect(edge.isAdjacent).toBe(true);
    }
    // 空白グリッドマス（リング 0〜3 全 37 マス - 13 項目 = 24 マス）
    expect(panel.emptyCells.length).toBe(24);

    // 決定論的再現性
    const svg1 = await render(dsl);
    const svg2 = await render(dsl);
    expect(svg1).toBe(svg2);
    expect(svg1).toContain('nd-panel-cell');
    expect(svg1).toContain('nd-panel-empty');
    expect(svg1).toContain('奇異鳥怨霊');
    expect(svg1).toContain('ぬいぐるみと裁縫の両方が必要');
  });

  it('事前定義なしの依存指定のみでも全隣接配置が成立する', async () => {
    const dsl = `panel

スキル --> ぬいぐるみ
スキル --> 裁縫
裁縫 --> 魔法陣
ぬいぐるみ --> 自己再生
裁縫 --> 自己再生
`;
    const ir = parse(dsl);
    const graph = await layout(ir);
    expect(graph.panel!.cells.length).toBe(5);
    for (const edge of graph.panel!.edges) {
      expect(edge.isAdjacent).toBe(true);
    }
  });

  it('Square 盤面（ビンゴカード 5x5）・grid: false・Lucide アイコン・status・group 色分け', async () => {
    const dsl = `---
title: 冒険者ビンゴ
shape: square
size: 3x3
theme: sepia
---
panel

group main "達成済" [color: "#2e7d32"] {
  c1 "初依頼" [at: "0,0", icon: Scroll, status: active]
  c2 "魔物討伐" [at: "1,0", icon: Swords]
}
free "FREE" [at: "1,1", icon: Star, color: "#d97706"]
c3 "未解放ミッション" [at: "2,2", icon: Lock, status: locked]
`;
    const ir = parse(dsl);
    const graph = await layout(ir);
    expect(graph.panel!.shape).toBe('square');
    expect(graph.panel!.cells.length).toBe(4);
    expect(graph.panel!.emptyCells.length).toBe(5); // 3x3=9 - 4 = 5

    const svg = await render(dsl);
    expect(svg).toContain('nd-panel-active');
    expect(svg).toContain('nd-panel-locked');
    expect(svg).toContain('nd-panel-empty');

    const noGridDsl = dsl.replace('theme: sepia', 'theme: sepia\ngrid: false');
    const svgNoGrid = await render(noGridDsl);
    expect(svgNoGrid).not.toContain('nd-panel-empty');
  });
});
