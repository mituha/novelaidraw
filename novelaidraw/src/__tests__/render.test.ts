import { describe, expect, it } from 'vitest';
import { layout, parse, render } from '../index';
import { buildRelationSpline, simplifyWaypoints } from '../renderer/spline';

describe('novelaidraw render integration', () => {
  it('人物相関図 (relation) のDSLから有効なSVGを生成できる', async () => {
    const dsl = `---
title: 勇者一行と魔王軍の相関図
theme: dark
direction: RIGHT
---
relation

group hero_party "勇者一行" {
  alice "アリス" [ruby: "ありす", role: "勇者", color: "#38bdf8"]
  bob "ボブ" [role: "魔法使い"]
}

carol "キャロル" [role: "魔王", color: "#ef4444"]

alice --> bob : "信頼" [type: ally]
bob ==> alice : "片想い" [type: love]
alice <--> carol : "宿敵" [type: rival]
bob -.-> carol : "かつての師弟"
`;

    const svg = await render(dsl);
    expect(svg).toContain('<svg');
    expect(svg).toContain('</svg>');
    expect(svg).toContain('勇者一行と魔王軍の相関図');
    expect(svg).toContain('勇者一行');
    expect(svg).toContain('アリス');
    expect(svg).toContain('ありす');
    expect(svg).toContain('勇者');
    expect(svg).toContain('片想い');
    expect(svg).toContain('marker-end="url(#');
    expect(svg).toContain('marker-start="url(#');
    // 人物相関図の接続線は直線(L)ではなく3次ベジェスプライン(C)で出力されること
    const relationPaths = Array.from(
      svg.matchAll(/<path class="nd-edge nd-relation-edge"[^>]*\sd="([^"]+)"/g)
    ).map((m) => m[1]);
    expect(relationPaths.length).toBeGreaterThanOrEqual(4);
    for (const d of relationPaths) {
      expect(d).toMatch(/^M\s+[\d.-]+\s+[\d.-]+\s+C\s+/);
      expect(d).not.toMatch(/\sL\s/);
    }
  });

  it('家系図 (family) のDSLから夫婦同世代のSVGと婚姻二重線・T字親子線を描画できる', async () => {
    const dsl = `---
title: アルフレッド王家 家系図
theme: sepia
---
family

alfred "アルフレッド王" [role: "初代国王", status: deceased]
elizabeth "エリザベス王妃" [role: "正室", status: deceased]
rosa "ローザ" [role: "側室"]

edward "エドワード" [role: "第一王子"]
mary "メアリー" [role: "第一王女"]
richard "リチャード" [role: "第二王子"]
sophia "ソフィア" [role: "公爵令嬢"]
george "ジョージ" [role: "王太孫"]

alfred === elizabeth -> edward, mary
alfred =.= rosa -> richard
edward === sophia -> george
`;

    const ir = parse(dsl);
    const positioned = await layout(ir);

    const alfred = positioned.nodes.find((n) => n.id === 'alfred')!;
    const elizabeth = positioned.nodes.find((n) => n.id === 'elizabeth')!;
    const rosa = positioned.nodes.find((n) => n.id === 'rosa')!;
    const edward = positioned.nodes.find((n) => n.id === 'edward')!;
    const sophia = positioned.nodes.find((n) => n.id === 'sophia')!;
    const george = positioned.nodes.find((n) => n.id === 'george')!;

    // 初代世代（alfred, elizabeth, rosa）は同じY座標（同世代）
    expect(alfred.y).toBe(elizabeth.y);
    expect(alfred.y).toBe(rosa.y);

    // 子世代（edward と配偶者 sophia）も同じY座標で、親世代より下
    expect(edward.y).toBe(sophia.y);
    expect(edward.y).toBeGreaterThan(alfred.y);

    // 孫世代（george）はさらに下
    expect(george.y).toBeGreaterThan(edward.y);

    const svg = await render(dsl);
    expect(svg).toContain('nd-theme-sepia');
    expect(svg).toContain('nd-marriage');
    expect(svg).toContain('nd-marriage-sub');
    expect(svg).toContain('nd-parent-child');
    expect(svg).toContain('† アルフレッド王');
  });

  it('XML特殊文字が安全にエスケープされる', async () => {
    const dsl = `relation
a "A & <B>" [role: "\\"魔王\\""]
b "C > D"
a --> b : "<関係>"
`;
    const svg = await render(dsl);
    expect(svg).toContain('A &amp; &lt;B&gt;');
    expect(svg).toContain('C &gt; D');
    expect(svg).toContain('&lt;関係&gt;');
  });

  it('options引数でテーマを上書きできる', async () => {
    const dsl = `---
theme: dark
---
relation
a "アリス"
`;
    const svg = await render(dsl, { theme: 'light' });
    expect(svg).toContain('nd-theme-light');
  });
});

describe('relation spline helper', () => {
  it('微小段差のある4点ポリラインを2点へ簡約化しS字3次ベジェに変換できる', () => {
    const raw = [
      { x: 194, y: 135.8 },
      { x: 312, y: 135.8 },
      { x: 312, y: 125.7 },
      { x: 357, y: 125.7 }
    ];
    const simplified = simplifyWaypoints(raw);
    expect(simplified).toHaveLength(2);
    expect(simplified[0]).toEqual(raw[0]);
    expect(simplified[1]).toEqual(raw[3]);

    const spline = buildRelationSpline(raw);
    expect(spline.segments).toHaveLength(1);
    expect(spline.pathD).toMatch(/^M\s+194\.0\s+135\.8\s+C\s+/);
  });

  it('他ノードを迂回する長距離ポリラインは迂回ウェイポイントを保ち複数ベジェセグメントで滑らかに補間する', () => {
    const detour = [
      { x: 194, y: 119.3 },
      { x: 204, y: 119.3 },
      { x: 204, y: 88 },
      { x: 588, y: 88 },
      { x: 678, y: 88 },
      { x: 759.6, y: 102.5 }
    ];
    const simplified = simplifyWaypoints(detour);
    // 先頭スタブ (204, 119.3) と同一直線上の点 (588, 88) が除去され、迂回アーチ点は残る
    expect(simplified.length).toBeGreaterThanOrEqual(3);
    expect(simplified.some((p) => p.y === 88)).toBe(true);

    const spline = buildRelationSpline(detour);
    expect(spline.segments.length).toBeGreaterThanOrEqual(2);
    expect(spline.pathD).toContain(' C ');
    expect(spline.midpoint.y).toBeLessThan(110);
  });
});
