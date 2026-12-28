import { describe, expect, it } from 'vitest';
import {
  detectDiagramKind,
  formatPlotTimeDiff,
  isErrorSvg,
  layout,
  parse,
  parsePlotTimePoint,
  parsePlotTimeRange,
  render,
  renderResult,
  validate
} from '../index';

describe('plot-time: 緩い日時解析と曜日自動付与', () => {
  it('年月日が揃った実日付には自動で曜日を追記し、年なし・月のみ・独自暦には追記しない', () => {
    const d1 = parsePlotTimePoint('2026/12/04');
    expect(d1.granularity).toBe('day');
    expect(d1.weekday).toBe('金');
    expect(d1.displayLabel).toBe('2026/12/04(金)');

    const d2 = parsePlotTimePoint('2027/12/04 18:41');
    expect(d2.granularity).toBe('datetime');
    expect(d2.weekday).toBe('土');
    expect(d2.displayLabel).toBe('2027/12/04(土) 18:41');

    // すでに曜日が書かれている場合は二重付与しない
    const d3 = parsePlotTimePoint('2026/12/04(金)');
    expect(d3.displayLabel).toBe('2026/12/04(金)');

    // 年なし・月のみは粒度そのまま保持し、曜日を付けない
    const md = parsePlotTimePoint('12/03');
    expect(md.calendar).toBe('month-day');
    expect(md.weekday).toBeUndefined();
    expect(md.displayLabel).toBe('12/03');

    const ym = parsePlotTimePoint('2027/12');
    expect(ym.granularity).toBe('month');
    expect(ym.weekday).toBeUndefined();
    expect(ym.displayLabel).toBe('2027/12');

    // 相対表現・独自暦
    const day = parsePlotTimePoint('Day1 21:00');
    expect(day.granularity).toBe('relative-time');
    expect(day.datePrefix).toBe('Day1');

    const week = parsePlotTimePoint('Week1');
    expect(week.granularity).toBe('relative-week');

    const custom = parsePlotTimePoint('帝国暦302年・霜月');
    expect(custom.granularity).toBe('label');
    expect(custom.calendar).toBe('custom');
    expect(custom.displayLabel).toBe('帝国暦302年・霜月');
  });

  it('実在しない日付（2026/02/30）を自動繰上せず不正日付として検出する', () => {
    const invalid = parsePlotTimePoint('2026/02/30');
    expect(invalid.isInvalidDate).toBe(true);
    expect(invalid.calendar).toBe('custom');
  });

  it('親シーンの日付/Day を子イベントの時刻のみ指定へ引き継げる', () => {
    const parent = parsePlotTimeRange('Day1 21:00-23:00');
    const child = parsePlotTimeRange('22:30', parent);
    expect(child.displayLabel).toBe('Day1 22:30');
    expect(child.start.calendar).toBe('relative');
    expect(child.start.startValue).toBe(22 * 60 + 30);
  });
});

describe('plot-parser & plot-merger: パース・統合・矛盾チェック', () => {
  const sampleDsl = `---
title: 館の事件・プロット
theme: dark
---

plot

// シーン定義（共通項目を継承）
scene 書斎の夜 {
  when: Day1 21:00-23:00
  who: carol
  where: @書斎
  thread: 謎

  "手紙を読む" #手紙
  "鍵が消えている" when: 22:30 flag: 鍵
}

carol {
  Day1 21:00 @書斎 "手紙を読む" #手紙
}

bob {
  Day1 21:05 @港 "アリスと会う" #合流
  Day1 22:00 @書斎 "手紙を隠す"
}

thread 謎 {
  #手紙
  #合流
}
`;

  it('detectDiagramKind と validate が plot 図種を正しく判定・検証できる', () => {
    expect(detectDiagramKind(sampleDsl)).toBe('plot');
    expect(validate(sampleDsl)).toEqual([]);
  });

  it('同一 #イベント を和集合マージし、親シーン区間＋具体時刻の精緻化と thread 付与を行う', () => {
    const ir = parse(sampleDsl);
    expect(ir.kind).toBe('plot');
    expect(ir.plot).toBeDefined();

    const plot = ir.plot!;
    // 断片は 5 件だが #手紙 が統合されるため 4 イベントになる
    expect(plot.fragments).toHaveLength(5);
    expect(plot.mergedEvents).toHaveLength(4);
    expect(plot.warnings).toHaveLength(0);

    const letter = plot.mergedEvents.find((e) => e.eventKey === '手紙')!;
    expect(letter).toBeDefined();
    expect(letter.who).toEqual(['carol']);
    expect(letter.where).toEqual(['書斎']);
    expect(letter.threads).toContain('謎');
    // Day1 21:00-23:00 のシーン内断片と carol の Day1 21:00 が矛盾せず Day1 21:00 に精緻化される
    expect(letter.when?.displayLabel).toBe('Day1 21:00');
    expect(letter.hasConflict).toBe(false);

    const missingKey = plot.mergedEvents.find((e) => e.whats.includes('鍵が消えている'))!;
    expect(missingKey.when?.displayLabel).toBe('Day1 22:30');
    expect(missingKey.flags).toContain('鍵');

    const meeting = plot.mergedEvents.find((e) => e.eventKey === '合流')!;
    expect(meeting.threads).toContain('謎');
  });

  it('同一 #イベント の時刻・場所の食い違いを上書きせず矛盾警告し、アリバイ破綻も検出する', () => {
    const conflictDsl = `plot
carol {
  Day1 21:00 @書斎 "手紙を読む" #手紙
  Day1 21:00 @港 "密談する" #密談
}
bob {
  Day1 22:30 @応接間 "手紙を目撃" #手紙
}
`;
    const ir = parse(conflictDsl);
    const plot = ir.plot!;

    const kinds = plot.warnings.map((w) => w.kind);
    expect(kinds).toContain('time-conflict');
    expect(kinds).toContain('where-conflict');
    expect(kinds).toContain('alibi-conflict');

    const letter = plot.mergedEvents.find((e) => e.eventKey === '手紙')!;
    expect(letter.hasConflict).toBe(true);
    expect(letter.where).toEqual(['書斎', '応接間']);
    expect(letter.conflictingWhens.length).toBe(1);
  });

  it('[] を使わない複数値列挙と、相関図の sharedEntities（別名・ルビ・色）流用ができる', () => {
    const relIr = parse(`relation
alice "有栖川《ありすがわ》アリス" アリス [role: "探偵", color: "#38bdf8"]
`);
    const plotDsl = `plot
2026/12/04 18:41 @駅前 "待ち合わせ" who: アリス, ボブ #合流
`;
    const plotIr = parse(plotDsl, relIr.nodes);
    const alice = plotIr.plot!.entities.find((e) => e.id === 'alice')!;
    expect(alice).toBeDefined();
    expect(alice.name).toBe('有栖川《ありすがわ》アリス');
    expect(alice.color).toBe('#38bdf8');

    const ev = plotIr.plot!.mergedEvents[0];
    expect(ev.who).toEqual(['alice', 'ボブ']);
    expect(ev.when?.displayLabel).toBe('2026/12/04(金) 18:41');
  });

  it('閉じ括弧不足などの構文エラーで日本語診断およびエラー表示SVGを返す', async () => {
    const brokenDsl = `plot
scene 未閉鎖 {
  "テスト"
`;
    const diags = validate(brokenDsl);
    expect(diags.length).toBeGreaterThan(0);
    expect(diags[0].message).toContain('閉じ括弧');

    const res = await renderResult(brokenDsl);
    expect(res.hasError).toBe(true);
    expect(isErrorSvg(res.svg)).toBe(true);
  });
});

describe('plot-layout & plot-renderer: 横軸・縦軸スイムレーン SVG 描画', () => {
  const multiViewDsl = `---
title: 館の事件・プロット
theme: dark
---
plot

who carol "キャロル" color: "#ef4444"
who bob "ボブ" color: "#38bdf8"

scene 書斎の夜 {
  when: Day1 21:00-23:00
  who: carol
  where: @書斎
  thread: 謎

  "手紙を読む" #手紙
  "鍵が消えている" when: 22:30 flag: 鍵
}

carol {
  Day1 21:00 @書斎 "手紙を読む" #手紙
}

bob {
  Day1 21:05 @港 "アリスと会う" #合流
  Day1 22:00 @書斎 "手紙を隠す"
}

thread 謎 {
  #手紙
  #合流
}
`;

  it('横時間軸 (direction: RIGHT) と縦時間軸 (direction: DOWN) の両方で有効な SVG を生成できる', async () => {
    const ir = parse(multiViewDsl);

    const horizPos = await layout(ir, { direction: 'RIGHT' });
    expect(horizPos.plot?.orientation).toBe('horizontal');
    expect(horizPos.plot?.slots.length).toBe(4);
    expect(horizPos.plot?.lanes.map((l) => l.id)).toEqual(['carol', 'bob', '鍵']);

    const vertPos = await layout(ir, { direction: 'DOWN' });
    expect(vertPos.plot?.orientation).toBe('vertical');
    expect(vertPos.plot?.slots.length).toBe(4);
    expect(vertPos.plot?.lanes.map((l) => l.id)).toEqual(['carol', 'bob', '鍵']);
    // 縦軸モードではスロットが Y 方向に増え、レーンが X 方向に並ぶ
    expect(vertPos.plot!.slots[1].y).toBeGreaterThan(vertPos.plot!.slots[0].y);
    expect(vertPos.plot!.lanes[1].x).toBeGreaterThan(vertPos.plot!.lanes[0].x);

    const svgHoriz = await render(multiViewDsl, { direction: 'RIGHT', theme: 'dark' });
    expect(svgHoriz).toContain('<svg');
    expect(svgHoriz).toContain('nd-plot-card');
    expect(svgHoriz).toContain('Scene: 書斎の夜');
    expect(svgHoriz).toContain('#手紙');
    expect(svgHoriz).toContain('@書斎');

    const svgVert = await render(multiViewDsl, { direction: 'DOWN', theme: 'sepia' });
    expect(svgVert).toContain('nd-theme-sepia');
    expect(svgVert).toContain('nd-plot-card');
  });

  it('矛盾がある場合は図を壊さずに警告フッター付き SVG と warnings を返す', async () => {
    const dsl = `---
title: アリバイ検証
theme: light
---
plot
carol {
  2026/12/04 21:00 @書斎 "手紙を読む" #手紙
  2026/12/04 21:00 @港 "密談する" #密談
}
`;
    const res = await renderResult(dsl);
    expect(res.hasError).toBe(false);
    expect(res.warnings && res.warnings.length).toBeGreaterThan(0);
    expect(res.svg).toContain('2026/12/04(金) 21:00');
    expect(res.svg).toContain('nd-plot-warnings');
    expect(res.svg).toContain('アリバイ矛盾');
  });

  it('明示シーン未所属のイベントを時刻近接・場所一致から自動シーン候補へまとめ、明示シーンを優先維持する', () => {
    const dsl = `plot
scene 書斎の夜 {
  when: 2026/12/04 21:00-23:00
  who: carol
  where: @書斎
  "手紙を読む" #手紙
}
bob {
  2026/12/04 21:05 @港 "アリスと会う" #合流
  2026/12/04 21:30 @港 "密書を受け取る" #密書
  2026/12/04 23:30 @書斎 "手紙を隠す"
}
`;
    const ir = parse(dsl);
    const explicit = ir.plot!.scenes.filter((s) => !s.isAuto);
    const auto = ir.plot!.scenes.filter((s) => s.isAuto);

    expect(explicit).toHaveLength(1);
    expect(explicit[0].name).toBe('書斎の夜');
    // 21:05 と 21:30 の @港 は 25 分差＋同一場所なので 1 つの自動候補にまとまり、23:30 @書斎 は別候補になる
    expect(auto).toHaveLength(2);
    expect(auto.map((s) => s.name)).toContain('@港');
    expect(auto.map((s) => s.name)).toContain('@書斎');
  });

  it('シーン図（view: scene）でシーンカード・参加ピル・同一人物／フラグの曲線リンクを横・縦両対応で描画できる', async () => {
    const dsl = `---
title: 館の事件・シーン図
theme: dark
view: scene
---
plot
who carol "キャロル" color: "#ef4444"
who bob "ボブ" color: "#38bdf8"
flag 鍵 color: "#f59e0b"

scene 書斎の夜 {
  when: 2026/12/04 21:00-23:00
  who: carol
  where: @書斎
  thread: 謎
  "手紙を読む" #手紙
  "鍵が消えている" when: 22:30 flag: 鍵
}

scene 港の密談 {
  when: 2026/12/04 21:05
  who: bob, carol
  where: @港
  thread: 謎
  "密談する" #合流 flag: 鍵
}

bob {
  2026/12/04 23:10 @書斎 "手紙を隠す"
}
`;
    const ir = parse(dsl);
    const posHoriz = await layout(ir, { view: 'scene', direction: 'RIGHT' });
    expect(posHoriz.plot?.view).toBe('scene');
    expect(posHoriz.plot?.sceneGraph?.scenes.length).toBe(3);
    // carol / bob / 鍵 のシーン間リンクが生成される
    expect(posHoriz.plot?.sceneGraph?.links.length).toBeGreaterThanOrEqual(3);

    const svgHoriz = await render(dsl, { view: 'scene', direction: 'RIGHT' });
    expect(svgHoriz).toContain('nd-plot-scene-card');
    expect(svgHoriz).toContain('nd-plot-scene-participant');
    expect(svgHoriz).toContain('nd-plot-scene-link');
    expect(svgHoriz).toContain('書斎の夜');
    expect(svgHoriz).toContain('港の密談');
    expect(svgHoriz).toContain('自動候補');

    const svgVert = await render(dsl, { view: 'scene', direction: 'DOWN', theme: 'light' });
    expect(svgVert).toContain('nd-theme-light');
    expect(svgVert).toContain('nd-plot-scene-card');
    expect(svgVert).toContain('nd-plot-scene-link');
  });

  it('フロントマターの padding 指定（数値および compact/wide）で余白サイズを調整できる', async () => {
    const compactDsl = `---
title: コンパクト確認
padding: compact
---
plot
carol { 2026/12/04 21:00 @書斎 "手紙を読む" }
`;
    const wideDsl = `---
title: ワイド確認
padding: 36
---
plot
carol { 2026/12/04 21:00 @書斎 "手紙を読む" }
`;
    const irCompact = parse(compactDsl);
    const irWide = parse(wideDsl);
    expect(irCompact.metadata.padding).toBe(8);
    expect(irWide.metadata.padding).toBe(36);

    const posCompact = await layout(irCompact);
    const posWide = await layout(irWide);
    expect(posWide.width).toBeGreaterThan(posCompact.width);
    expect(posWide.height).toBeGreaterThan(posCompact.height);
  });

  it('相関図流 [] 属性・{} プロパティブロック・where 事前定義・遅延評価（キーワード省略）を正しく解釈できる', async () => {
    const dsl = `plot
// 相関図の人物行をそのままコピペ（キーワード省略＋[]属性 → 後続の who: から who へ遅延確定）
alice "有栖川《ありすがわ》アリス" アリス [role: "|勇者《ブレイブ》", color: "#38bdf8"]
// キーワード省略＋括弧なし属性 → 後続の flag: から flag へ遅延確定
鍵 color: "#f59e0b"
// キーワード省略＋{}ブロック → 後続の @書斎 から where へ遅延確定
書斎 "館の書斎" {
  color: "#64748b"
}
// 明示 where ブロックでの場所視点イベント記述
where @港 "夜の港" [color: "#0ea5e9"] {
  2026/12/04 21:30 who: アリス "密談する" #合流
}

scene 発端 {
  when: 2026/12/04 21:00
  who: アリス
  where: @書斎
  "鍵を見つける" flag: 鍵 #発見
}
`;
    const ir = parse(dsl);
    const entities = ir.plot!.entities;
    const alice = entities.find((e) => e.kind === 'who' && e.id === 'alice');
    const keyFlag = entities.find((e) => e.kind === 'flag' && e.canonicalName === '鍵');
    const study = entities.find((e) => e.kind === 'where' && e.canonicalName === '館の書斎');
    const port = entities.find((e) => e.kind === 'where' && e.canonicalName === '夜の港');

    expect(alice).toBeDefined();
    expect(alice?.color).toBe('#38bdf8');
    expect(alice?.role).toBe('|勇者《ブレイブ》');
    expect(keyFlag?.color).toBe('#f59e0b');
    expect(study?.color).toBe('#64748b');
    expect(port?.color).toBe('#0ea5e9');

    // groupBy: where で事前定義した場所名・色がレーンに反映される
    const pos = await layout(ir, { groupBy: 'where' });
    expect(pos.plot?.lanes.map((l) => l.color)).toContain('#64748b');
    expect(pos.plot?.lanes.map((l) => l.color)).toContain('#0ea5e9');
  });

  it('person / room / item / time / day / location / reason / method / arc 等の英語エイリアスを受理できる', () => {
    const dsl = `plot
person carol "キャロル" [color: "#ef4444"]
room 書斎 [color: "#475569"]
item 鍵 [color: "#f59e0b"]
arc 謎 [color: "#a855f7"]

scene 調査 {
  time: 2026/12/04 21:00
  character: carol
  location: @書斎
  tag: 謎
  "手紙を調べる" clue: 鍵 reason: "不審な筆跡" method: "虫眼鏡" #調査
}
`;
    const ir = parse(dsl);
    expect(ir.plot!.mergedEvents).toHaveLength(1);
    const ev = ir.plot!.mergedEvents[0];
    expect(ev.when?.displayLabel).toBe('2026/12/04(金) 21:00');
    expect(ev.who).toEqual(['carol']);
    expect(ev.where).toEqual(['書斎']);
    expect(ev.flags).toEqual(['鍵']);
    expect(ev.threads).toEqual(['謎']);
    expect(ev.whys).toEqual(['不審な筆跡']);
    expect(ev.hows).toEqual(['虫眼鏡']);
  });

  it('シーン図で同時刻別場所のシーンを並列配置し、共有要素の有向矢印・孤立シーンの時間フォールバック・定義不足警告・organic配置が機能する', async () => {
    const dsl = `---
title: 並列・孤立検証
view: scene
---
plot
who carol "キャロル" color: "#ef4444"
who bob "ボブ" color: "#38bdf8"
who dave "デイブ" color: "#22c55e"

scene 書斎の夜 {
  when: 2026/12/04 21:00
  who: carol
  where: @書斎
  "手紙を読む" #手紙
}

scene 港の密談 {
  when: 2026/12/04 21:00
  who: bob
  where: @港
  "密談する" #密談
}

scene 翌朝の追撃 {
  when: 2026/12/04 22:00
  who: bob
  where: @書斎
  "手紙を隠す" #隠蔽
}

scene 時間不明の断片 {
  who: dave
  where: @路地裏
  "不審な影を見る"
}
`;
    const ir = parse(dsl);

    // 1. layered (既定): 書斎の夜(21:00) と 港の密談(21:00) は並列（異なる Y 座標）になり、
    //    ボブの有向矢印（港の密談 → 翌朝の追撃）、キャロルの時間フォールバック（書斎の夜 → 翌朝の追撃）、
    //    デイブの孤立シーン警告（isolated-scene）が生成される
    const posLayered = await layout(ir, { view: 'scene', direction: 'RIGHT', layout: 'layered' });
    const sg = posLayered.plot!.sceneGraph!;
    expect(sg.scenes).toHaveLength(4);

    const study = sg.scenes.find((s) => s.name === '書斎の夜')!;
    const port = sg.scenes.find((s) => s.name === '港の密談')!;
    const chase = sg.scenes.find((s) => s.name === '翌朝の追撃')!;
    const unknown = sg.scenes.find((s) => s.name === '時間不明の断片')!;

    // 同時刻別場所の2シーンは直列ではなく並列（Y座標が異なり、Xが追撃より前）
    expect(study.y).not.toBe(port.y);
    expect(chase.x).toBeGreaterThan(port.x);

    // ボブの有向リンク（港の密談 → 翌朝の追撃）
    expect(sg.links.some((l) => l.kind === 'who' && l.fromSceneId === port.sceneId && l.toSceneId === chase.sceneId)).toBe(true);
    // 書斎の夜は共有要素なしだが 21:00 < 22:00 の時間フォールバックで翌朝の追撃へ接続
    expect(sg.links.some((l) => l.kind === 'time' && l.fromSceneId === study.sceneId && l.toSceneId === chase.sceneId)).toBe(true);
    // 時間不明の断片は共有要素も時刻もないため孤立警告
    expect(unknown.isIsolated).toBe(true);
    expect(posLayered.plot!.warnings.some((w) => w.kind === 'isolated-scene')).toBe(true);

    // 2. organic (全方位) でも有効な SVG と矢印・孤立バッジが出力される
    const resOrganic = await renderResult(dsl, { view: 'scene', layout: 'organic' });
    expect(resOrganic.hasError).toBe(false);
    expect(resOrganic.svg).toContain('nd-plot-scene-arrow');
    expect(resOrganic.svg).toContain('⚠ 孤立');
    expect(resOrganic.warnings?.some((w) => w.kind === 'isolated-scene')).toBe(true);
  });

  it('広い時間帯のシーン内にある特定時刻の flag/item イベントを実時刻順で正しく結べる', async () => {
    const dsl = `---
view: scene
---
plot
who carol "キャロル" color: "#ef4444"
who bob "ボブ" color: "#38bdf8"
flag 鍵 color: "#f59e0b"

scene 書斎の夜 {
  when: 2026/12/04 21:00-23:00
  who: carol
  where: @書斎
  "手紙を読む" #手紙
  "鍵が消えている" when: 22:30 flag: 鍵
}

bob {
  2026/12/04 21:05 @港 "鍵を懐に忍ばせる" flag: 鍵
}
`;
    const ir = parse(dsl);
    const pos = await layout(ir, { view: 'scene', layout: 'layered' });
    const sg = pos.plot!.sceneGraph!;
    const study = sg.scenes.find((s) => s.name === '書斎の夜')!;
    const port = sg.scenes.find((s) => s.name === '@港')!;

    // 鍵の実時刻は 21:05 (@港) → 22:30 (書斎の夜) なので誤矛盾にならず @港 → 書斎の夜 で結ばれる
    const keyLink = sg.links.find((l) => l.kind === 'flag' && l.entityId === '鍵');
    expect(keyLink).toBeDefined();
    expect(keyLink?.fromSceneId).toBe(port.sceneId);
    expect(keyLink?.toSceneId).toBe(study.sceneId);
    expect(keyLink?.isConflict).toBe(false);
    expect(pos.plot!.warnings.some((w) => w.kind === 'isolated-scene')).toBe(false);
  });

  it('シーン図でイベントが0件のシーンも描画でき、時間・場所未設定時に「? 未定」チップを表示する', async () => {
    const dsl = `---
title: 構想メモ・シーン図
view: scene
---
plot
who carol "キャロル" color: "#ef4444"
who bob "ボブ" color: "#38bdf8"

scene プロローグ {
  who: carol
  where: @書斎
}

scene 決戦の夜 {
  when: 2026/12/05 22:00
  who: carol, bob
}

scene 舞台未定の幕間 {
  who: bob
}
`;
    const ir = parse(dsl);
    expect(ir.plot!.mergedEvents).toHaveLength(0);
    expect(ir.plot!.scenes).toHaveLength(3);

    const pos = await layout(ir, { view: 'scene' });
    const sg = pos.plot!.sceneGraph!;
    expect(sg.scenes).toHaveLength(3);
    // キャロル（プロローグ → 決戦の夜）とボブ（決戦の夜 → 舞台未定の幕間）で繋がる
    expect(sg.links.length).toBeGreaterThanOrEqual(2);

    const svg = await render(dsl, { view: 'scene' });
    expect(svg).toContain('プロローグ');
    expect(svg).toContain('決戦の夜');
    expect(svg).toContain('舞台未定の幕間');
    expect(svg).toContain('? 時間未定');
    expect(svg).toContain('? @場所未定');
    expect(svg).toContain('（出来事未定）');
  });

  it('空白区切りで年＋季節・年月日＋時間帯/任意ラベルを分解し、曜日自動挿入・時系列ソート・差分表示ができる', () => {
    // 1. 年月日＋時間帯（2027/12/05 は日曜日）
    const morning = parsePlotTimePoint('2027/12/05 朝');
    const noon = parsePlotTimePoint('2027/12/05 昼');
    const night = parsePlotTimePoint('2027/12/05 夜');
    expect(morning.displayLabel).toBe('2027/12/05(日) 朝');
    expect(noon.displayLabel).toBe('2027/12/05(日) 昼');
    expect(night.displayLabel).toBe('2027/12/05(日) 夜');
    expect(morning.granularity).toBe('period');
    expect(morning.parts).toMatchObject({
      year: 2027,
      month: 12,
      day: 5,
      weekday: '日',
      period: '朝'
    });
    expect(morning.startValue!).toBeLessThan(noon.startValue!);
    expect(noon.startValue!).toBeLessThan(night.startValue!);

    // 2. 年月日＋任意補助ラベルでも曜日自動挿入
    const afterSchool = parsePlotTimePoint('2027/12/05 放課後');
    expect(afterSchool.displayLabel).toBe('2027/12/05(日) 放課後');
    expect(afterSchool.parts?.subLabel).toBe('放課後');

    // 3. 年＋季節の分解と 春 < 夏 < 秋 < 冬 ソート
    const spring = parsePlotTimePoint('2027 春');
    const summer = parsePlotTimePoint('2027 夏');
    const winter = parsePlotTimePoint('2027 冬');
    expect(spring.granularity).toBe('season');
    expect(winter.parts).toMatchObject({ year: 2027, season: '冬' });
    expect(spring.startValue!).toBeLessThan(summer.startValue!);
    expect(summer.startValue!).toBeLessThan(winter.startValue!);

    // 4. 親シーンの日付を子イベントの単独時間帯（朝 / 深夜）へ継承
    const parent = parsePlotTimeRange('2027/12/05');
    const child = parsePlotTimeRange('朝', parent);
    expect(child.displayLabel).toBe('2027/12/05(日) 朝');

    // 5. 差分フォーマット（formatPlotTimeDiff）
    const r1 = parsePlotTimeRange('2026/12/04 21:00');
    const r2 = parsePlotTimeRange('2026/12/04 21:05');
    const r3 = parsePlotTimeRange('2026/12/05 朝');
    const r4 = parsePlotTimeRange('2027 春');
    const r5 = parsePlotTimeRange('2027 夏');
    const r6 = parsePlotTimeRange('2028 春');
    const d1 = parsePlotTimeRange('Day1 朝');
    const d2 = parsePlotTimeRange('Day1 夕方');

    expect(formatPlotTimeDiff(undefined, r1)).toBe('2026/12/04(金) 21:00');
    expect(formatPlotTimeDiff(r1, r2)).toBe('21:05');
    expect(formatPlotTimeDiff(r2, r3)).toBe('12/05(土) 朝');
    expect(formatPlotTimeDiff(r4, r5)).toBe('夏');
    expect(formatPlotTimeDiff(r5, r6)).toBe('2028 春');
    expect(formatPlotTimeDiff(d1, d2)).toBe('夕方');
  });

  it('長文イベントの自動折り返し・\\n改行時の正常な高さ・同一#イベント複数行記述の統合表示が機能する', async () => {
    // 1. 同一 #遅刻 で2行に分けて書いた場合、1イベントに統合され flag も保持される
    const mergedDsl = `---
view: scene
---
plot
scene ギルドへ向かう朝 {
  when: 2053/04/05 08:50
  who: arius, boys, girls, ran
  where: @ホテルからギルドへの道
  thread: 試験
  "先生の飲みすぎ遅刻(必須)" flag: 酒 #遅刻
  "剛は朝食バイキング全種制覇" #遅刻
  "ギルドはダンジョンの傍、地上商店街内" #立地
}
`;
    const irMerged = parse(mergedDsl);
    expect(irMerged.plot!.mergedEvents).toHaveLength(2);
    const chikoku = irMerged.plot!.mergedEvents.find((e) => e.eventKey === '遅刻')!;
    expect(chikoku.whats).toEqual(['先生の飲みすぎ遅刻(必須)', '剛は朝食バイキング全種制覇']);
    expect(chikoku.flags).toContain('酒');

    // シーン図で2行とも表示され、かつ高さが異常に膨らまないこと（旧バグでは行間16倍で200px以上膨張していた）
    const posScene = await layout(irMerged, { view: 'scene' });
    const sceneNode = posScene.plot!.sceneGraph!.scenes[0];
    const sceneChikoku = sceneNode.events.find((e) => e.eventKey === '遅刻')!;
    expect(sceneChikoku.title).toContain('先生の飲みすぎ遅刻(必須)');
    expect(sceneChikoku.title).toContain('剛は朝食バイキング全種制覇');
    expect(sceneChikoku.title.split('\n').length).toBeGreaterThanOrEqual(2);
    expect(sceneNode.height).toBeLessThan(260);

    const svgScene = await render(mergedDsl, { view: 'scene' });
    expect(svgScene).toContain('先生の飲みすぎ遅刻(必須)');
    expect(svgScene).toContain('剛は朝食バイキング全種制覇');

    // スイムレーンでも2行統合表示され、カード高さが正常であること
    const posSwim = await layout(irMerged, { view: 'swimlane' });
    const swimCard = posSwim.plot!.cards.find((c) => c.eventKey === '遅刻')!;
    expect(swimCard.title).toContain('先生の飲みすぎ遅刻(必須)');
    expect(swimCard.title).toContain('剛は朝食バイキング全種制覇');
    expect(swimCard.height).toBeLessThan(140);

    // 2. 1行の長文および \n 明示改行が折り返され、異常な上下マージンが生じないこと
    const longLineDsl = `plot
scene ギルドへ向かう朝 {
  when: 2053/04/05 08:50
  who: arius
  where: @ホテルからギルドへの道
  "先生の飲みすぎ遅刻(必須) 剛は朝食バイキング全種制覇" flag: 酒 #遅刻
  "1行目\\n2行目" #改行テスト
}
`;
    const posLongSwim = await layout(parse(longLineDsl), { view: 'swimlane' });
    const longCard = posLongSwim.plot!.cards.find((c) => c.eventKey === '遅刻')!;
    expect(longCard.title.split('\n').length).toBeGreaterThanOrEqual(2);
    expect(longCard.width).toBeLessThanOrEqual(260);
    expect(longCard.height).toBeLessThan(140);

    const nlCard = posLongSwim.plot!.cards.find((c) => c.eventKey === '改行テスト')!;
    expect(nlCard.title.split('\n')).toEqual(['1行目', '2行目']);
    expect(nlCard.height).toBeLessThan(120);
  });
});
