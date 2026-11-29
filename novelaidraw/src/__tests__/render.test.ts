import { describe, expect, it } from 'vitest';
import { isErrorSvg, layout, NovelaidrawError, parse, render, renderResult } from '../index';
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
