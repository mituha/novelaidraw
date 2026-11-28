import { describe, expect, it } from 'vitest';
import { layout, parse, render } from '../index';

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
