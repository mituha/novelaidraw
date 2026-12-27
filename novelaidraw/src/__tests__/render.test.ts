import { describe, expect, it } from 'vitest';
import { isErrorSvg, layout, NovelaidrawError, parse, render, renderResult } from '../index';
import { clipRayToRect, computeObstacleDetour, resolveRectOverlaps } from '../layout/relation-organic-layout';
import { buildRelationSpline, simplifyWaypoints } from '../renderer/spline';

describe('novelaidraw render integration', () => {
  it('人物相関図 (relation) のDSLから既定の全方位レイアウトで有効なSVGを生成できる', async () => {
    const dsl = `---
title: 勇者一行と魔王軍の相関図
theme: dark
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

    const ir = parse(dsl);
    const positioned = await layout(ir);
    expect(positioned.layoutMode).toBe('organic');

    // 全人物カード同士が重ならないこと
    for (let i = 0; i < positioned.nodes.length; i++) {
      for (let j = i + 1; j < positioned.nodes.length; j++) {
        const a = positioned.nodes[i];
        const b = positioned.nodes[j];
        const overlap =
          a.x < b.x + b.width &&
          a.x + a.width > b.x &&
          a.y < b.y + b.height &&
          a.y + a.height > b.y;
        expect(overlap).toBe(false);
      }
    }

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

    // 全方位モードでは双方向ペア(alice<->bob)が3次ベジェ(C)、障害物のない単独線が直線(L)または迂回曲線(C)で出力される
    const relationPaths = Array.from(
      svg.matchAll(/<path class="nd-edge nd-relation-edge"[^>]*\sd="([^"]+)"/g)
    ).map((m) => m[1]);
    expect(relationPaths).toHaveLength(4);
    for (const d of relationPaths) {
      expect(d).toMatch(/^M\s+[\d.-]+\s+[\d.-]+\s+(?:C|L)\s+/);
    }
    expect(relationPaths.some((d) => d.includes(' C '))).toBe(true);
    expect(relationPaths.some((d) => d.includes(' L '))).toBe(true);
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

  it('間取り図 (floor) のDSLから部屋隣接・ドア開閉アーク・窓・家具図形・人物・吹き出しを描画できる', async () => {
    const dsl = `---
title: 紅蓮館 2階犯行現場（見取り図）
theme: sepia
---
floor

room study "書斎（密室）" [size: 2x2] {
  window "北窓" [at: N, status: locked]
  item desk "執務机" [at: N, shape: rect]
  item bookshelf "本棚" [at: W]
  item table "丸テーブル" [at: E, shape: circle]
  item weapon "燭台" [at: C, shape: mark, color: "#ef4444"]
  person lord "館の主人" [at: C, status: deceased, role: "被害者"]
  note for lord "後頭部に打撲痕"
}

room bedroom "隣室（客間）" [size: 2x2] {
  window "北窓" [at: N]
  item bed "ベッド" [at: NE, shape: rounded]
  person butler "執事" [at: S, role: "第一発見者"]
}

room hall "2階廊下" [size: 4x1] {
  person alice "アリス" [at: W, role: "探偵", color: "#38bdf8"]
  note for alice "22:05 廊下に到着"
}

hall -- study : door [dir: N, open: in-left, status: locked, label: "内側から施錠"]
hall -- bedroom : door [dir: N, open: in-right]
study -- bedroom : secret [dir: E, label: "本棚裏の隠し通路"]

alice -.-> study : "扉の隙間から確認" [type: rival]
`;

    const ir = parse(dsl);
    const pos = await layout(ir);

    const study = pos.rooms.find((r) => r.id === 'study')!;
    const bedroom = pos.rooms.find((r) => r.id === 'bedroom')!;
    const hall = pos.rooms.find((r) => r.id === 'hall')!;

    // 部屋同士が壁を接して隣接配置されていること
    expect(study.x + study.width).toBe(bedroom.x);
    expect(study.y + study.height).toBe(hall.y);
    expect(pos.doors).toHaveLength(3);

    const svg = await render(dsl);
    expect(svg).toContain('nd-floor-room');
    expect(svg).toContain('nd-floor-window');
    expect(svg).toContain('nd-door-arc');
    expect(svg).toContain('nd-door-secret');
    expect(svg).toContain('nd-shape-circle');
    expect(svg).toContain('nd-shape-mark');
    expect(svg).toContain('nd-floor-person');
    expect(svg).toContain('nd-note');
    expect(svg).toContain('内側から施錠');
    expect(svg).toContain('後頭部に打撲痕');
  });

  it('人物相関図でも共通吹き出し note を描画できる', async () => {
    const dsl = `relation
alice "アリス"
note for alice "記憶喪失"
`;
    const svg = await render(dsl);
    expect(svg).toContain('nd-note');
    expect(svg).toContain('記憶喪失');
  });

  it('文法エラー時に errorMode と renderResult で例外送出とエラー表示SVGを切り替えられる', async () => {
    const invalid = `---
theme: sepia
---
relation
alice "アリス"
alice === <bob>`;

    // 既定の errorMode: 'throw' は diagnostics を持つ NovelaidrawError をスロー
    await expect(render(invalid)).rejects.toBeInstanceOf(NovelaidrawError);

    // errorMode: 'svg' では例外を投げずにエラー表示用 SVG を返す
    const errSvg = await render(invalid, { errorMode: 'svg' });
    expect(isErrorSvg(errSvg)).toBe(true);
    expect(errSvg).toContain('nd-theme-sepia');
    expect(errSvg).toContain('nd-error-svg');
    expect(errSvg).toContain('6行目');
    expect(errSvg).toContain('💡 ヒント:');
    expect(errSvg).toContain('&lt;bob&gt;');

    // renderResult() で例外なしに hasError / diagnostics / svg を同時に判別可能
    const res = await renderResult(invalid);
    expect(res.hasError).toBe(true);
    expect(res.diagnostics.length).toBeGreaterThanOrEqual(1);
    expect(res.diagnostics[0].line).toBe(6);
    expect(isErrorSvg(res.svg)).toBe(true);

    // 正常コードに対する renderResult() は hasError: false かつ通常の図 SVG を返す
    const ok = await renderResult('relation\nalice "アリス"');
    expect(ok.hasError).toBe(false);
    expect(ok.diagnostics).toEqual([]);
    expect(isErrorSvg(ok.svg)).toBe(false);
    expect(ok.svg).toContain('アリス');
  });

  it('カクヨム記法のルビ・傍点を純粋SVG(.nd-ruby/.nd-bouten)として描画でき、生記号を残さない', async () => {
    const dsl = `---
title: "|物語《ストーリー》の相関図"
---
relation
wanta "猫乃《ねこの》わん太" [role: "|相棒《バディ》"]
alice "|有栖川《ありすがわ》アリス" [role: "《《探偵》》"]
alice --> "猫乃わん太" : "《《信頼》》の絆"
`;
    const svg = await render(dsl);
    expect(svg).toContain('class="nd-ruby"');
    expect(svg).toContain('class="nd-bouten"');
    expect(svg).toContain('ねこの');
    expect(svg).toContain('ありすがわ');
    expect(svg).toContain('バディ');
    expect(svg).toContain('ストーリー');
    expect(svg).toContain('﹅');
    expect(svg).not.toContain('《');
    expect(svg).not.toContain('》');
  });

  it('ID・引用符・属性キーを省略した簡略DSLからもそのままSVGを描画できる', async () => {
    const dsl = `relation
有栖川《ありすがわ》アリス [名探偵]
猫乃《ねこの》わん太 [|相棒《バディ》]
有栖川アリス --> 猫乃わん太 : 信頼 [ally]
note for 猫乃わん太 : 主人公の相棒
`;
    const svg = await render(dsl);
    expect(svg).toContain('<svg');
    expect(svg).toContain('ありすがわ');
    expect(svg).toContain('名探偵');
    expect(svg).toContain('バディ');
    expect(svg).toContain('信頼');
    expect(svg).toContain('主人公の相棒');
    expect(svg).toContain('nd-note');
  });

  it('エイリアス結合および /n 複数行テキストを人物カード・エッジ・note でSVG描画できる', async () => {
    const dsl = `relation
wanta "猫乃《ねこの》わん太" わん太 [role: "|相棒《バディ》"]
alice "有栖川《ありすがわ》アリス" アリス [名探偵]
アリス --> わん太 : "信頼の/n《《強い》》絆" [ally]
note for わん太 : "魚に目がない/n《《特にマグロ》》が大好物"
`;
    const ir = parse(dsl);
    const pos = await layout(ir);
    expect(pos.notes[0].height).toBeGreaterThan(38);

    const svg = await render(dsl);
    expect(svg).toContain('class="nd-rich-text nd-multiline"');
    expect(svg).toContain('信頼の');
    expect(svg).toContain('強い');
    expect(svg).toContain('魚に目がない');
    expect(svg).toContain('特にマグロ');
    expect(svg).not.toContain('/n');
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

describe('relation organic layout (360° network)', () => {
  it('複数人ハブ＋複数グループ＋孤立キャラで人物・グループが重ならず全方位に配置される', async () => {
    const dsl = `---
title: 多人数相関図テスト
---
relation

group hero "勇者一行" {
  alice "アリス" [勇者]
  bob "ボブ" [魔法使い]
  charlie "チャーリー" [僧侶]
}

group enemy "魔王軍" {
  carol "キャロル" [魔王]
  dave "デイブ" [将軍]
}

wanta "わん太" [相棒]
rei "神崎レイ" [情報屋]
mentor "師匠" [隠者]
lone "謎の旅人"

alice --> bob : 信頼
bob ==> alice : 片想い
alice --> charlie : 仲間
alice <--> carol : 宿敵
alice --> wanta : 相棒
alice -.-> rei : 調査依頼
alice --> mentor : 師弟
bob -.-> carol : 元師弟
carol --> dave : 命令
rei -.-> dave : 追跡
wanta --> mentor : 懐く
note for alice : "中心人物"
`;

    const ir = parse(dsl);
    const positioned = await layout(ir);
    expect(positioned.layoutMode).toBe('organic');
    expect(positioned.nodes).toHaveLength(9);
    expect(positioned.groups).toHaveLength(2);
    expect(positioned.edges).toHaveLength(11);

    // 全人物カード同士に重なりがないこと
    for (let i = 0; i < positioned.nodes.length; i++) {
      for (let j = i + 1; j < positioned.nodes.length; j++) {
        const a = positioned.nodes[i];
        const b = positioned.nodes[j];
        const overlaps =
          a.x < b.x + b.width &&
          a.x + a.width > b.x &&
          a.y < b.y + b.height &&
          a.y + a.height > b.y;
        expect(overlaps, `Nodes overlap: ${a.id} and ${b.id}`).toBe(false);
      }
    }

    // グループ枠同士に重なりがないこと
    const [g1, g2] = positioned.groups;
    const gOverlaps =
      g1.x < g2.x + g2.width &&
      g1.x + g1.width > g2.x &&
      g1.y < g2.y + g2.height &&
      g1.y + g1.height > g2.y;
    expect(gOverlaps).toBe(false);

    // X / Y 双方向に広がっていること（極端な帯状にならないこと）
    const xs = positioned.nodes.map((n) => n.x);
    const ys = positioned.nodes.map((n) => n.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(200);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(200);

    // すべてのエッジの端点およびラベル座標が有効範囲に収まっていること
    for (const edge of positioned.edges) {
      expect(edge.points.length).toBeGreaterThanOrEqual(2);
      for (const p of edge.points) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeGreaterThanOrEqual(0);
      }
      if (edge.label) {
        expect(edge.labelPlaced).toBe(true);
        expect(edge.label.x).toBeGreaterThanOrEqual(0);
        expect(edge.label.y).toBeGreaterThanOrEqual(0);
      }
    }

    const svg = await render(dsl);
    expect(svg).toContain('<svg');
    expect(svg).toContain('謎の旅人');
    expect(svg).toContain('宿敵');
  });

  it('layout: layered を明示した場合は従来の階層配置と全エッジスプラインで描画される', async () => {
    const dsl = `---
layout: layered
direction: RIGHT
---
relation

group g1 "陣営" {
  a "A"
  b "B"
}
c "C"
a --> b : 信頼
b --> c : 対峙
`;
    const ir = parse(dsl);
    const positioned = await layout(ir);
    expect(positioned.layoutMode).toBe('layered');

    const svg = await render(dsl);
    const relationPaths = Array.from(
      svg.matchAll(/<path class="nd-edge nd-relation-edge"[^>]*\sd="([^"]+)"/g)
    ).map((m) => m[1]);
    expect(relationPaths).toHaveLength(2);
    for (const d of relationPaths) {
      expect(d).toMatch(/^M\s+[\d.-]+\s+[\d.-]+\s+C\s+/);
      expect(d).not.toMatch(/\sL\s/);
    }
  });

  it('障害物カード回避・360°外周クリップ・矩形重なり解消ヘルパーが正しく機能する', () => {
    // 1. resolveRectOverlaps
    const overlapping = [
      { id: 'a', x: 0, y: 0, width: 100, height: 60 },
      { id: 'b', x: 40, y: 20, width: 100, height: 60 }
    ];
    const resolved = resolveRectOverlaps(overlapping, 40);
    const [ra, rb] = resolved;
    const stillOverlaps =
      ra.x < rb.x + rb.width &&
      ra.x + ra.width > rb.x &&
      ra.y < rb.y + rb.height &&
      ra.y + ra.height > rb.y;
    expect(stillOverlaps).toBe(false);

    // 2. clipRayToRect（右斜め上方向への外周交点）
    const rect = { x: 100, y: 100, width: 100, height: 50 };
    const hit = clipRayToRect({ x: 150, y: 125 }, { x: 250, y: 125 }, rect);
    expect(hit.x).toBeCloseTo(200, 3);
    expect(hit.y).toBeCloseTo(125, 3);

    // 3. computeObstacleDetour（一直線上に他カードが挟まる場合は3点迂回して曲線化）
    const fromBox = { x: 0, y: 100, width: 100, height: 50 };
    const midBox = { x: 180, y: 100, width: 120, height: 50 };
    const toBox = { x: 380, y: 100, width: 100, height: 50 };
    const pts = computeObstacleDetour({ x: 50, y: 125 }, { x: 430, y: 125 }, fromBox, toBox, [midBox]);
    expect(pts).toHaveLength(3);
    expect(Math.abs(pts[1].y - 125)).toBeGreaterThan(30);

    const spline = buildRelationSpline(pts, { curveStyle: 'organic' });
    expect(spline.pathD).toContain(' C ');
    expect(spline.segments.length).toBeGreaterThanOrEqual(2);
  });
});

describe('floor Phase 1: TBLR directions, compass control, exterior doors, and wall kind', () => {
  it('TBLR / 上下左右のみの指定では compass: auto によりコンパスが自動非表示になる', async () => {
    const dsl = `floor
room hall "ホール" [2x2] {
  door "玄関" [at: B, open: in, status: locked]
  window "上窓" [at: T]
  item "ソファ" [at: TL]
  person "アリス" [at: BR]
}
room study "書斎" [2x2]
hall -- study : door [dir: R, open: study]
`;
    const ir = parse(dsl);
    expect(ir.showCompass).toBe(false);
    expect(ir.rooms[0].doors).toHaveLength(1);
    expect(ir.rooms[0].doors![0]).toMatchObject({ label: '玄関', wall: 'S', open: 'in', status: 'locked' });
    expect(ir.connections[0]).toMatchObject({ dir: 'E', open: 'in' });

    const svg = await render(dsl);
    expect(svg).not.toContain('nd-floor-compass');
    expect(svg).toContain('玄関');
    expect(svg).toContain('nd-door-door');
  });

  it('東西南北表記を含む場合または compass: true でコンパスが表示され、compass: false で強制非表示になる', async () => {
    const geoDsl = `floor
room hall "ホール" [2x2]
room study "書斎" [2x2]
hall -- study : door [dir: N]
`;
    expect(await render(geoDsl)).toContain('nd-floor-compass');

    const forceOff = `---
compass: false
---
${geoDsl}`;
    expect(await render(forceOff)).not.toContain('nd-floor-compass');

    const forceOn = `---
compass: true
---
floor
room hall "ホール" [2x2] {
  door "玄関" [at: B]
}
`;
    expect(await render(forceOn)).toContain('nd-floor-compass');
  });

  it('open: <部屋名>・open: T/B/L/R で開き方向を制御でき、kind: wall はドアを描画しない', async () => {
    const dsl = `floor
room hall "ホール" [2x2]
room study "書斎" [2x2]
room storage "物置" [2x2]
hall -- study : door [dir: T, open: hall]
hall -- storage : wall [dir: R]
`;
    const ir = parse(dsl);
    expect(ir.connections[0].open).toBe('out');
    const pos = await layout(ir);
    // hall -- study のみドア化され、wall はドア化されない
    expect(pos.doors).toHaveLength(1);
    expect(pos.doors[0].swingDir).toBe('S');

    const svg = await render(dsl);
    expect(svg).not.toContain('nd-door-wall');
  });
});

describe('floor Phase 2: circular room & unified circumferential slot radial layout', () => {
  it('円形ホール＋接続部屋4室＋窓1＋玄関ドア1の計6スロットを均等角度（60°刻み）で配置し文字・室内要素は水平維持する', async () => {
    const dsl = `---
title: 円形館の見取り図
---
floor
room hall "中央ホール" [circle, 2x2] {
  door "玄関" [at: B, open: in, status: locked]
  window "ステンドグラス" [at: T]
  item "噴水" [at: C, circle]
  person "探偵アリス" [at: L]
}
room study "書斎" [2x2] {
  item "執務机" [at: C]
}
room salon "応接間" [2x2]
room dining "食堂" [2x2]
room library "図書室" [2x2]

hall -- study : door
hall -- salon : door
hall -- dining : door
hall -- library : door
`;
    const ir = parse(dsl);
    expect(ir.showCompass).toBe(false);
    expect(ir.rooms[0].shape).toBe('circle');

    const pos = await layout(ir);
    const hub = pos.rooms.find((r) => r.id === 'hall')!;
    expect(hub.shape).toBe('circle');
    expect(hub.radius).toBeGreaterThanOrEqual(116);

    // 4つの接続部屋 + 玄関ドア = 計5ドア、窓1つ
    expect(pos.doors).toHaveLength(5);
    expect(pos.windows).toHaveLength(1);

    // 6スロット（60°刻み）なので、上下（T/B）に窓と玄関がアンカーされ、周囲4部屋は斜め角度に回転配置される
    const rotatedRooms = pos.rooms.filter((r) => r.id !== 'hall' && Math.abs(r.rotationDeg ?? 0) > 1);
    expect(rotatedRooms).toHaveLength(4);

    // 窓は上 (-90°)、玄関は下 (90°) にアンカーされていること
    expect(pos.windows[0].outwardAngleDeg).toBeCloseTo(-90, 1);
    const entrance = pos.doors.find((d) => d.connection.label === '玄関')!;
    expect(entrance.y).toBeGreaterThan(hub.cy!);

    const svg = await render(dsl);
    expect(svg).toContain('nd-floor-room-circle');
    expect(svg).toContain('nd-floor-room-rotated');
    expect(svg).not.toContain('nd-floor-compass');
    // 室内要素（家具・人物）自体は回転 transform を持たず水平であること
    expect(svg).toMatch(/<g class="nd-floor-item[^"]*" data-id="執務机">/);
    expect(svg).toMatch(/<g class="nd-floor-person[^"]*" data-id="探偵アリス">/);
  });

  it('円形ホール＋重複なし明示直交4スロット以下の場合は部屋を傾けずに直交配置する', async () => {
    const dsl = `floor
room hall "円形ホール" [circle] {
  door "玄関" [at: B]
  window "上窓" [at: T]
}
room leftRoom "左の部屋"
room rightRoom "右の部屋"
hall -- leftRoom : door [dir: L]
hall -- rightRoom : door [dir: R]
`;
    const ir = parse(dsl);
    const pos = await layout(ir);
    const nonHub = pos.rooms.filter((r) => r.id !== 'hall');
    expect(nonHub).toHaveLength(2);
    for (const r of nonHub) {
      expect(r.rotationDeg ?? 0).toBe(0);
    }
  });
});

describe('floor stairs, half-grid sizes, architectural fixtures & mystery crime icons', () => {
  it('0.5刻みサイズ・階段4種（部屋＆室内）・昇降方向(up/down)が正しくパース・描画される', async () => {
    const dsl = `floor
room ld "LD" [size: 2x2] {
  item spiral1 "螺旋階段" [at: C, shape: spiral, flow: up]
  item lStair "L字" [at: BR, shape: stairs-l, flow: down]
}
room stairRoom "階段" [size: 0.5x2, shape: stairs, dir: T, flow: up]
room extStair "外階段" [size: 0.5x2, shape: stairs-u, dir: B, flow: down]
room wc "トイレ" [size: 1x0.5] {
  item t1 "" [at: C, shape: toilet]
}
ld -- stairRoom : opening [dir: L]
ld -- extStair : door [dir: R]
ld -- wc : door [dir: T]
`;
    const ir = parse(dsl);
    expect(ir.rooms.find((r) => r.id === 'stairRoom')).toMatchObject({ gridW: 0.5, gridH: 2, shape: 'stairs', flow: 'up' });
    expect(ir.rooms.find((r) => r.id === 'wc')).toMatchObject({ gridW: 1, gridH: 0.5 });

    const pos = await layout(ir);
    expect(pos.rooms.find((r) => r.id === 'stairRoom')!.width).toBe(90);
    expect(pos.rooms.find((r) => r.id === 'wc')!.height).toBe(71);

    const svg = await render(dsl);
    expect(svg).toContain('nd-floor-room-stairs');
    expect(svg).toContain('nd-floor-room-stairs-u');
    expect(svg).toContain('nd-shape-spiral');
    expect(svg).toContain('nd-shape-stairs-l');
    expect(svg).toContain('nd-shape-toilet');
    expect(svg).toContain('>U<');
    expect(svg).toContain('>D<');
  });

  it('建築設備アイコン7種およびミステリー現場アイコン6種が専用クラスで描画される', async () => {
    const dsl = `floor
room apt "1LDK" [size: 3x2] {
  item i1 "トイレ" [at: TL, shape: toilet]
  item i2 "風呂" [at: T, shape: bath]
  item i3 "洗面" [at: TR, shape: sink]
  item i4 "キッチン" [at: L, shape: kitchen]
  item i5 "洗濯機" [at: C, shape: washer]
  item i6 "ベッド" [at: R, shape: bed]
  item i7 "収納" [at: B, shape: closet]
}
room crime "犯行現場" [size: 3x2] {
  item m1 "発見位置" [at: C, shape: body]
  item m2 "立入禁止" [at: B, shape: caution]
  item m3 "1" [at: BL, shape: evidence]
  item m4 "血痕" [at: BR, shape: blood]
  item m5 "防犯カメラ" [at: TL, shape: camera, dir: SE]
  item m6 "足跡" [at: R, shape: footprint, dir: N]
  item m7 "凶器" [at: TR, shape: バッテン]
}
apt -- crime : door [dir: R]
`;
    const svg = await render(dsl);
    for (const cls of [
      'nd-shape-toilet', 'nd-shape-bath', 'nd-shape-sink', 'nd-shape-kitchen',
      'nd-shape-washer', 'nd-shape-bed', 'nd-shape-closet',
      'nd-shape-body', 'nd-shape-caution', 'nd-shape-evidence',
      'nd-shape-blood', 'nd-shape-camera', 'nd-shape-footprint', 'nd-shape-mark'
    ]) {
      expect(svg).toContain(cls);
    }
  });

  it('間取り図: overlap: true で直前アイテム同位置重ね（向き自動継承・空ラベル安全化）および z 描画順が動作する', async () => {
    const dsl = `---
title: 重ね描きテスト
---
floor

room 寝室 [size: 2x2] {
  item "" [shape: bed, at: N, dir: S]
  item 遺体 [shape: body, overlap: true]
  item 血痕 [shape: blood, at: C, overlap: true, z: -1]
  item 規制線 [shape: caution, at: C, overlap: true, z: 10]
  item 証拠 [shape: evidence, at: C, overlap: true, z: 5]
}
`;
    const ir = parse(dsl);
    const graph = await layout(ir);
    const svg = await render(dsl);

    const bedPos = graph.items.find((it) => it.item.shape === 'bed');
    const bodyPos = graph.items.find((it) => it.item.shape === 'body');
    expect(bedPos).toBeDefined();
    expect(bodyPos).toBeDefined();
    // 空ラベルでも自動IDが付与される
    expect(bedPos!.id.length).toBeGreaterThan(0);
    // 水平中心が直前ベッドと一致し、向き dir: S を自動継承する
    expect(Math.abs((bedPos!.x + bedPos!.width / 2) - (bodyPos!.x + bodyPos!.width / 2))).toBeLessThan(0.5);
    expect(bodyPos!.item.dir).toBe('S');
    // z 昇順（blood:-1 -> bed:0 -> body:0 -> evidence:5 -> caution:10）で描画される
    const idxBlood = svg.indexOf('nd-shape-blood');
    const idxBed = svg.indexOf('nd-shape-bed');
    const idxBody = svg.indexOf('nd-shape-body');
    const idxEvidence = svg.indexOf('nd-shape-evidence');
    const idxCaution = svg.indexOf('nd-shape-caution');
    expect(idxBlood).toBeGreaterThan(-1);
    expect(idxBlood).toBeLessThan(idxBed);
    expect(idxBed).toBeLessThan(idxBody);
    expect(idxBody).toBeLessThan(idxEvidence);
    expect(idxEvidence).toBeLessThan(idxCaution);
  });

  it('間取り図: 円形部屋内でも overlap: true で直前アイテムに重ね配置できる', async () => {
    const dsl = `floor
room ホール [shape: circle, size: 2x2] {
  item "" [shape: bed, at: C]
  item 遺体 [shape: body, overlap: true]
}
`;
    const ir = parse(dsl);
    const graph = await layout(ir);
    const bedPos = graph.items.find((it) => it.item.shape === 'bed');
    const bodyPos = graph.items.find((it) => it.item.shape === 'body');
    expect(bedPos).toBeDefined();
    expect(bodyPos).toBeDefined();
    expect(Math.abs((bedPos!.x + bedPos!.width / 2) - (bodyPos!.x + bodyPos!.width / 2))).toBeLessThan(0.5);
  });

  it('円形広間＋東西通路＋通路南北の店舗部屋（商店街構造）が重なりなく直交配置され、共有壁に開口部が乗る', async () => {
    const dsl = `floor

room center "中央の丸い広間" [size: 3x3, shape: circle] {}
room w1 "西通路" [size: 2x1] {}
room w2 "西通路" [size: 2x1] {}
room e1 "東通路" [size: 2x1] {}
room e2 "東通路" [size: 2x1] {}
room w1n "店舗" [size: 1x1] {}
room w1s "店舗" [size: 1x1] {}
room e1n "店舗" [size: 1x1] {}
room e1s "店舗" [size: 1x1] {}

center -- w1 : opening [dir: L]
w1 -- w2 : opening [dir: L]
center -- e1 : opening [dir: R]
e1 -- e2 : opening [dir: R]
w1 -- w1n : opening [dir: T]
w1 -- w1s : opening [dir: B]
e1 -- e1n : opening [dir: T]
e1 -- e1s : opening [dir: B]
`;
    const ir = parse(dsl);
    const pos = await layout(ir);
    const byId = new Map(pos.rooms.map((r) => [r.id, r]));

    const center = byId.get('center')!;
    const w1 = byId.get('w1')!;
    const w2 = byId.get('w2')!;
    const e1 = byId.get('e1')!;
    const e2 = byId.get('e2')!;
    const w1n = byId.get('w1n')!;
    const w1s = byId.get('w1s')!;
    const e1n = byId.get('e1n')!;
    const e1s = byId.get('e1s')!;

    // 東西通路の順序: w2 < w1 < center < e1 < e2
    expect(w2.x + w2.width).toBeCloseTo(w1.x, 1);
    expect(w1.x + w1.width).toBeCloseTo(center.cx! - center.radius!, 1);
    expect(e1.x).toBeCloseTo(center.cx! + center.radius!, 1);
    expect(e2.x).toBeCloseTo(e1.x + e1.width, 1);

    // 南北店舗が通路の上下にぴったり接していること
    expect(w1n.y + w1n.height).toBeCloseTo(w1.y, 1);
    expect(w1s.y).toBeCloseTo(w1.y + w1.height, 1);
    expect(e1n.y + e1n.height).toBeCloseTo(e1.y, 1);
    expect(e1s.y).toBeCloseTo(e1.y + e1.height, 1);

    // 全部屋が直交維持（rotationDeg === 0）で互いに重ならないこと
    for (const r of pos.rooms) {
      expect(r.rotationDeg ?? 0).toBe(0);
    }
    const rectRooms = pos.rooms.filter((r) => r.shape !== 'circle');
    for (let i = 0; i < rectRooms.length; i++) {
      for (let j = i + 1; j < rectRooms.length; j++) {
        const a = rectRooms[i];
        const b = rectRooms[j];
        const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
        expect(overlapX > 1 && overlapY > 1).toBe(false);
      }
    }

    // w1 -- w1n の開口部が共有壁 (y === w1.y) 上の中央にあること
    const w1nDoor = pos.doors.find(
      (d) => (d.connection.from === 'w1' && d.connection.to === 'w1n') || (d.connection.from === 'w1n' && d.connection.to === 'w1')
    )!;
    expect(w1nDoor).toBeDefined();
    expect(w1nDoor.y).toBeCloseTo(w1.y, 1);
    expect(w1nDoor.x).toBeCloseTo(w1n.x + w1n.width / 2, 1);
  });

  it('円形広間先の 2x1 通路の北側に 1x1 店舗を 2 軒並列接続しても重ならず横並びになる', async () => {
    const dsl = `floor
room center "中央広場" [size: 3x3, shape: circle]
room w1 "西通路" [size: 2x1]
room shopA "パン屋" [size: 1x1]
room shopB "花屋" [size: 1x1]

center -- w1 : opening [dir: L]
w1 -- shopA : door [dir: T]
w1 -- shopB : door [dir: T]
`;
    const ir = parse(dsl);
    const pos = await layout(ir);
    const w1 = pos.rooms.find((r) => r.id === 'w1')!;
    const shopA = pos.rooms.find((r) => r.id === 'shopA')!;
    const shopB = pos.rooms.find((r) => r.id === 'shopB')!;

    expect(shopA.y + shopA.height).toBeCloseTo(w1.y, 1);
    expect(shopB.y + shopB.height).toBeCloseTo(w1.y, 1);
    expect(shopA.x).toBeCloseTo(w1.x, 1);
    expect(shopB.x).toBeCloseTo(shopA.x + shopA.width, 1);
    expect(shopB.x + shopB.width).toBeCloseTo(w1.x + w1.width, 1);
  });

  it('円形広間から斜め方向へ伸びる通路の両側に店舗が同一回転角で追随し、共有壁中央に開口部が乗る', async () => {
    const dsl = `floor
room center "中央の丸い広間" [size: 3x3, shape: circle] {
  door "南口" [at: B]
  window "北窓" [at: T]
}
room diagNE "右上通路" [size: 3x1]
room diagSE "右下通路" [size: 2x1]
room diagSW "左下通路" [size: 2x1]
room diagNW "左上通路" [size: 2x1]
room shopL1 "左上店舗1" [size: 1x1]
room shopL2 "左上店舗2" [size: 1x1]
room shopR "右下店舗" [size: 1x1]

center -- diagNE : opening
center -- diagSE : opening
center -- diagSW : opening
center -- diagNW : opening
diagNE -- shopL1 : opening [dir: T]
diagNE -- shopL2 : opening [dir: T]
diagNE -- shopR : opening [dir: B]
`;
    const ir = parse(dsl);
    const pos = await layout(ir);
    const diagNE = pos.rooms.find((r) => r.id === 'diagNE')!;
    const shopL1 = pos.rooms.find((r) => r.id === 'shopL1')!;
    const shopL2 = pos.rooms.find((r) => r.id === 'shopL2')!;
    const shopR = pos.rooms.find((r) => r.id === 'shopR')!;

    // 6スロット均等配置のため diagNE は斜め（-30°）に回転していること
    expect(Math.abs(diagNE.rotationDeg ?? 0)).toBeGreaterThan(10);
    // 両側店舗が親通路と完全に同一の回転角を継承していること
    expect(shopL1.rotationDeg).toBeCloseTo(diagNE.rotationDeg!, 2);
    expect(shopL2.rotationDeg).toBeCloseTo(diagNE.rotationDeg!, 2);
    expect(shopR.rotationDeg).toBeCloseTo(diagNE.rotationDeg!, 2);

    // 親のローカル座標系へ逆回転すると、shopL1/shopL2 は上壁 (-lh/2) に隙間なく横並び、shopR は下壁 (+lh/2) に接すること
    const rad = (-(diagNE.rotationDeg ?? 0) * Math.PI) / 180;
    const toLocal = (r: typeof shopL1) => {
      const dx = r.cx! - diagNE.cx!;
      const dy = r.cy! - diagNE.cy!;
      return {
        x: dx * Math.cos(rad) - dy * Math.sin(rad),
        y: dx * Math.sin(rad) + dy * Math.cos(rad)
      };
    };
    const l1 = toLocal(shopL1);
    const l2 = toLocal(shopL2);
    const sr = toLocal(shopR);
    const expectedTopY = -(diagNE.localHeight! / 2 + shopL1.localHeight! / 2);
    const expectedBotY = diagNE.localHeight! / 2 + shopR.localHeight! / 2;

    expect(l1.y).toBeCloseTo(expectedTopY, 1);
    expect(l2.y).toBeCloseTo(expectedTopY, 1);
    expect(Math.abs(l2.x - l1.x)).toBeCloseTo(shopL1.localWidth!, 1);
    expect(sr.y).toBeCloseTo(expectedBotY, 1);
    expect(sr.x).toBeCloseTo(0, 1);

    // diagNE -- shopR の開口部が斜め共有壁の中央に乗っていること
    const doorR = pos.doors.find(
      (d) => (d.connection.from === 'diagNE' && d.connection.to === 'shopR') || (d.connection.from === 'shopR' && d.connection.to === 'diagNE')
    )!;
    expect(doorR).toBeDefined();
    expect(doorR.angleDeg).toBeCloseTo(diagNE.rotationDeg!, 1);
    const localDoorR = {
      x: (doorR.x - diagNE.cx!) * Math.cos(rad) - (doorR.y - diagNE.cy!) * Math.sin(rad),
      y: (doorR.x - diagNE.cx!) * Math.sin(rad) + (doorR.y - diagNE.cy!) * Math.cos(rad)
    };
    expect(localDoorR.y).toBeCloseTo(diagNE.localHeight! / 2, 1);
    expect(localDoorR.x).toBeCloseTo(0, 1);
  });

  it('円形広間で向き指定ありの東西本通りは支路数に関わらず完全水平に固定され、未指定支路のみが空き弧へ配置される（Issue #8）', async () => {
    const dsl = `floor
room center "中央の丸い広間" [size: 3x3, shape: circle] {}
room west "西通路" [size: 3x1] {}
room east "東通路" [size: 3x1] {}
room branch1 "支路1" [size: 2x1] {}
room branch2 "支路2" [size: 2x1] {}
room branch3 "支路3" [size: 2x1] {}
room branch4 "支路4" [size: 2x1] {}
room branch5 "支路5" [size: 2x1] {}

center -- west : opening [dir: L, label: "東西本通り"]
center -- east : opening [dir: R, label: "東西本通り"]
center -- branch1 : opening
center -- branch2 : opening
center -- branch3 : opening
center -- branch4 : opening
center -- branch5 : opening
`;
    const ir = parse(dsl);
    const pos = await layout(ir);
    const center = pos.rooms.find((r) => r.id === 'center')!;
    const west = pos.rooms.find((r) => r.id === 'west')!;
    const east = pos.rooms.find((r) => r.id === 'east')!;

    // 支路が5本あっても東西本通りは一切傾かず完全水平固定
    expect(west.rotationDeg ?? 0).toBe(0);
    expect(east.rotationDeg ?? 0).toBe(0);
    expect(west.cy).toBeCloseTo(center.cy!, 1);
    expect(east.cy).toBeCloseTo(center.cy!, 1);
    expect(west.cx!).toBeLessThan(center.cx!);
    expect(east.cx!).toBeGreaterThan(center.cx!);
  });

  it('16方位（NNW / NW / NNE 等）の角度順序が厳密に保たれ、同一向き複数は許容範囲内に収まり、超過時はエラーとなる', async () => {
    const dsl16 = `floor
room center "中央広場" [size: 3x3, shape: circle]
room rW "西" [size: 1x1]
room rNW "北西" [size: 1x1]
room rNNW "北北西" [size: 1x1]
room rN "北" [size: 1x1]
room rNNE "北北東" [size: 1x1]
room rE "東" [size: 1x1]

center -- rW : opening [dir: W]
center -- rNW : opening [dir: NW]
center -- rNNW : opening [dir: NNW]
center -- rN : opening [dir: N]
center -- rNNE : opening [dir: NNE]
center -- rE : opening [dir: E]
`;
    const ir16 = parse(dsl16);
    expect(ir16.showCompass).toBe(true);
    const pos16 = await layout(ir16);
    const hub = pos16.rooms.find((r) => r.id === 'center')!;
    const angleOf = (id: string) => {
      const r = pos16.rooms.find((rm) => rm.id === id)!;
      const deg = (Math.atan2(r.cy! - hub.cy!, r.cx! - hub.cx!) * 180) / Math.PI;
      return deg < -175 ? deg + 360 : deg;
    };
    expect(angleOf('rNW')).toBeCloseTo(-135, 1);
    expect(angleOf('rNNW')).toBeCloseTo(-112.5, 1);
    expect(angleOf('rN')).toBeCloseTo(-90, 1);
    expect(angleOf('rNNE')).toBeCloseTo(-67.5, 1);
    expect(angleOf('rE')).toBeCloseTo(0, 1);

    // 同一向き複数（NW に2室）が N(-90°) と W(-180°) の間に収まること
    const dslSameDir = `floor
room center "中央広場" [size: 3x3, shape: circle]
room nw1 "北西1" [size: 1x1]
room nw2 "北西2" [size: 1x1]
room rN "北" [size: 1x1]
room rW "西" [size: 1x1]

center -- rN : opening [dir: N]
center -- rW : opening [dir: W]
center -- nw1 : opening [dir: NW]
center -- nw2 : opening [dir: NW]
`;
    const posSame = await layout(parse(dslSameDir));
    const hubS = posSame.rooms.find((r) => r.id === 'center')!;
    const aNw1 = (Math.atan2(posSame.rooms.find((r) => r.id === 'nw1')!.cy! - hubS.cy!, posSame.rooms.find((r) => r.id === 'nw1')!.cx! - hubS.cx!) * 180) / Math.PI;
    const aNw2 = (Math.atan2(posSame.rooms.find((r) => r.id === 'nw2')!.cy! - hubS.cy!, posSame.rooms.find((r) => r.id === 'nw2')!.cx! - hubS.cx!) * 180) / Math.PI;
    expect(aNw1).toBeGreaterThan(-180);
    expect(aNw1).toBeLessThan(-90);
    expect(aNw2).toBeGreaterThan(-180);
    expect(aNw2).toBeLessThan(-90);
    expect(Math.abs(aNw2 - aNw1)).toBeGreaterThan(5);

    // 同一向きに収まりきらないほど接続するとエラーを返すこと
    const dslOverflow = `floor
room center "中央広場" [size: 2x2, shape: circle]
room a "A" [size: 2x2]
room b "B" [size: 2x2]
room c "C" [size: 2x2]
room d "D" [size: 2x2]
room e "E" [size: 2x2]
center -- a : door [dir: NNW]
center -- b : door [dir: NNW]
center -- c : door [dir: NNW]
center -- d : door [dir: NNW]
center -- e : door [dir: NNW]
`;
    const resErr = await renderResult(dslOverflow);
    expect(resErr.hasError).toBe(true);
    expect(resErr.diagnostics[0].message).toContain('NNW');
  });

  it('align（center / start / end / even）で非円形直交壁沿いの複数部屋の配置揃えを切り替えられる', async () => {
    const buildRectDsl = (align: string) => `---
align: ${align}
---
floor
room hall "大廊下" [size: 4x1]
room s1 "店舗1" [size: 1x1]
room s2 "店舗2" [size: 1x1]
hall -- s1 : door [dir: T]
hall -- s2 : door [dir: T]
`;
    const posStart = await layout(parse(buildRectDsl('start')));
    const hStart = posStart.rooms.find((r) => r.id === 'hall')!;
    const s1Start = posStart.rooms.find((r) => r.id === 's1')!;
    const s2Start = posStart.rooms.find((r) => r.id === 's2')!;
    expect(s1Start.x).toBeCloseTo(hStart.x, 1);
    expect(s2Start.x).toBeCloseTo(s1Start.x + s1Start.width, 1);

    const posEnd = await layout(parse(buildRectDsl('end')));
    const hEnd = posEnd.rooms.find((r) => r.id === 'hall')!;
    const s2End = posEnd.rooms.find((r) => r.id === 's2')!;
    expect(s2End.x + s2End.width).toBeCloseTo(hEnd.x + hEnd.width, 1);

    const posEven = await layout(parse(buildRectDsl('even')));
    const hEven = posEven.rooms.find((r) => r.id === 'hall')!;
    const s1Even = posEven.rooms.find((r) => r.id === 's1')!;
    const s2Even = posEven.rooms.find((r) => r.id === 's2')!;
    expect(s1Even.x).toBeGreaterThan(hEven.x);
    expect(s2Even.x).toBeGreaterThan(s1Even.x + s1Even.width);
  });

  it('Issue #9: 複数の円形広場を斜め支路の先に連結でき、子部屋群も円周展開されて点線にならない', async () => {
    const dsl = `---
title: 円形広場の複数連結テスト
theme: dark
---
floor
room center "中央広間" [size: 3x3, shape: circle] {}
room west "西通路" [size: 4x1] {}
room wn1 "店舗" [size: 1x1] {}
room ws1 "店舗" [size: 1x1] {}
room east "東通路" [size: 4x1] {}
room en1 "店舗" [size: 1x1] {}
room es1 "店舗" [size: 1x1] {}
room north "北支路" [size: 1x3] {}
room nw1 "店舗" [size: 1x1] {}
room ne1 "店舗" [size: 1x1] {}
room south "南支路" [size: 1x3] {}
room sw1 "店舗" [size: 1x1] {}
room se1 "店舗" [size: 1x1] {}
room branch1 "北東支路" [size: 2x1] {}
room b1s "店舗" [size: 1x1] {}
room branch2 "北西支路" [size: 2x1] {}
room b2s "店舗" [size: 1x1] {}
room branch3 "南東支路" [size: 2x1] {}
room b3s "店舗" [size: 1x1] {}
room branch4 "南西支路" [size: 2x1] {}
room b4s "店舗" [size: 1x1] {}

room plaza_ne "北東の小広場" [size: 2x2, shape: circle] {}
room pne1 "店舗" [size: 1x1] {}
room pne2 "店舗" [size: 1x1] {}
room pne3 "小通路" [size: 2x1] {}
room pne4 "店舗" [size: 1x1] {}

center -- branch4 : opening [dir: SW]
center -- branch3 : opening [dir: SE]
center -- branch2 : opening [dir: NW]
center -- branch1 : opening [dir: NE]
center -- south : opening [dir: S]
center -- north : opening [dir: N]
center -- east : opening [dir: E, label: "東西本通り"]
center -- west : opening [dir: W, label: "東西本通り"]
west -- wn1 : opening [dir: T]
west -- ws1 : opening [dir: B]
east -- en1 : opening [dir: T]
east -- es1 : opening [dir: B]
north -- nw1 : opening [dir: L]
north -- ne1 : opening [dir: R]
south -- sw1 : opening [dir: L]
south -- se1 : opening [dir: R]
branch1 -- b1s : opening [dir: T]
branch2 -- b2s : opening [dir: T]
branch3 -- b3s : opening [dir: T]
branch4 -- b4s : opening [dir: T]
branch1 -- plaza_ne : opening [dir: R]
plaza_ne -- pne1 : opening [dir: NE]
plaza_ne -- pne2 : opening [dir: E]
plaza_ne -- pne3 : opening [dir: N]
pne3 -- pne4 : opening [dir: T]
`;
    const ir = parse(dsl);
    const pos = await layout(ir);

    // 点線フォールバックエッジが発生しないこと
    expect(pos.edges.length).toBe(0);

    const branch1 = pos.rooms.find((r) => r.id === 'branch1')!;
    const plazaNe = pos.rooms.find((r) => r.id === 'plaza_ne')!;
    const pne1 = pos.rooms.find((r) => r.id === 'pne1')!;
    const pne2 = pos.rooms.find((r) => r.id === 'pne2')!;
    const pne3 = pos.rooms.find((r) => r.id === 'pne3')!;
    const pne4 = pos.rooms.find((r) => r.id === 'pne4')!;

    expect(plazaNe).toBeDefined();
    expect(pne1).toBeDefined();
    expect(pne2).toBeDefined();
    expect(pne3).toBeDefined();
    expect(pne4).toBeDefined();

    // plaza_ne は branch1 の先端（北東方向）に密着配置されること
    const expectedDist = branch1.width / 2 + Math.min(plazaNe.width, plazaNe.height) / 2;
    const actualDist = Math.hypot(plazaNe.cx! - branch1.cx!, plazaNe.cy! - branch1.cy!);
    expect(actualDist).toBeLessThan(expectedDist + 40);
    expect(plazaNe.cx!).toBeGreaterThan(branch1.cx!);
    expect(plazaNe.cy!).toBeLessThan(branch1.cy!);

    // plaza_ne の子部屋がそれぞれの指定方位に配置されること
    expect(pne2.cx!).toBeGreaterThan(plazaNe.cx!);
    expect(pne3.cy!).toBeLessThan(plazaNe.cy!);
    expect(pne1.cx!).toBeGreaterThan(plazaNe.cx!);
    expect(pne1.cy!).toBeLessThan(plazaNe.cy!);

    const svg = await render(dsl);
    expect(svg).toContain('北東の小広場');
  });

  it('dir 省略の複数円形部屋連結と、distance / route (curved / ortho) による建築廊下を描画できる', async () => {
    const dungeonDsl = `---
title: 洞窟ダンジョン廊下テスト
distance: 1
route: curved
---
floor
room start "入口の広間" [size: 2x2, shape: circle]
room caveA "鍾乳洞" [size: 2x2, shape: circle]
room boss "最奥の間" [size: 2x2]
room sub "隠し部屋" [size: 1x1]

start -- caveA : opening
caveA -- boss : opening [dir: E]
caveA -- sub : door [dir: N, route: ortho, distance: 1]
`;
    const ir = parse(dungeonDsl);
    expect(String(ir.metadata.distance)).toBe('1');
    expect(ir.metadata.route).toBe('curved');

    const pos = await layout(ir);
    expect(pos.edges.length).toBe(0);
    expect(pos.corridors && pos.corridors.length).toBeGreaterThanOrEqual(3);
    expect(pos.corridors!.some((c) => c.curved)).toBe(true);
    expect(pos.corridors!.some((c) => !c.curved)).toBe(true);

    const svg = await render(dungeonDsl);
    expect(svg).toContain('floor-corridor-wall');
    expect(svg).toContain('floor-corridor-floor');
    expect(svg).toMatch(/d="M[^"]+C[^"]+"/);

    // 接続属性でのキー省略 [curved] が矩形間でも有効に機能すること
    const rectCurvedDsl = `floor
room a "部屋A" [size: 2x1]
room b "部屋B" [size: 2x1]
a -- b : opening [dir: R, distance: 1, curved]
`;
    const posRect = await layout(parse(rectCurvedDsl));
    expect(posRect.edges.length).toBe(0);
    expect(posRect.corridors?.length).toBe(1);
    expect(posRect.corridors![0].curved).toBe(true);
  });
});
