import { describe, expect, it } from 'vitest';
import {
  NovelaidrawError,
  findNovelaidrawBlocksInMarkdown,
  layout,
  parse,
  render,
  validate,
  validateMarkdown
} from '../index';

describe('Radar diagram (radar)', () => {
  it('正規形のグループ記法（ルビ・Lucide アイコン・color・group 前置）を解析して静的 SVG を生成できる', async () => {
    const dsl = `---
title: ステータス
max: 10
theme: dark
---
radar

wanta "猫乃《ねこの》わん太" [color: "#e53935"] {
  力: 9 [icon: Sword]
  魔力: 10 [icon: Sparkles]
  精神力: 10
  魅力: 8
  器用さ: 7
  運: 5
}
`;
    const ir = parse(dsl);
    expect(ir.kind).toBe('radar');
    expect(ir.radar?.series).toHaveLength(1);
    expect(ir.radar?.series[0].name).toBe('猫乃《ねこの》わん太');
    expect(ir.radar?.series[0].color).toBe('#e53935');
    expect(ir.radar?.series[0].axes).toHaveLength(6);
    expect(ir.radar?.series[0].axes[0]).toMatchObject({
      label: '力',
      value: 9,
      icon: 'Sword'
    });

    const positioned = await layout(ir);
    expect(positioned.radar?.min).toBe(0);
    expect(positioned.radar?.max).toBe(10);
    expect(positioned.radar?.ticks).toBe(5);
    expect(positioned.radar?.gridPolygons).toHaveLength(5);
    expect(positioned.radar?.subtitle).toBe('猫乃《ねこの》わん太');

    const svg = await render(dsl);
    expect(svg).toContain('<svg');
    expect(svg).toContain('nd-radar-grid');
    expect(svg).toContain('nd-radar-series');
    expect(svg).toContain('#e53935');
    expect(svg).toContain('力 9');
    expect(svg).toContain('魔力 10');
    expect(svg).toContain('ねこの');

    // group キーワード前置でも同様に受理されること
    const withGroupKw = `radar
group hero "勇者" [color: "#38bdf8"] {
  攻撃: 8
  防御: 7
  素早さ: 9
}
`;
    const ir2 = parse(withGroupKw);
    expect(ir2.radar?.series[0].name).toBe('勇者');
    expect(ir2.radar?.series[0].axes).toHaveLength(3);
  });

  it('既存の novelaid-radar 簡易記法を { type: "radar" } およびフロントマター type: radar でそのまま描画できる', async () => {
    const legacyCode = `---
title: "ステータス"
名前: "わん太"
color: "#FF0000"
showLegend: false
graticule: polygon
titleFontSize: 24
---
力: 9
魔力: 10
精神力: 10
魅力: 8
器用さ: 7
運: 5
`;
    expect(validate(legacyCode, { type: 'radar' })).toHaveLength(0);
    const ir = parse(legacyCode, { type: 'radar' });
    expect(ir.kind).toBe('radar');
    expect(ir.metadata.title).toBe('ステータス');
    expect(ir.radar?.series[0].name).toBe('わん太');
    expect(ir.radar?.series[0].color).toBe('#FF0000');
    expect(ir.radar?.series[0].axes.map((a) => [a.label, a.value])).toEqual([
      ['力', 9],
      ['魔力', 10],
      ['精神力', 10],
      ['魅力', 8],
      ['器用さ', 7],
      ['運', 5]
    ]);

    const positioned = await layout(ir);
    // max 省略時はデータ最大値 10 をそのまま採用（Q1 案A）
    expect(positioned.radar?.min).toBe(0);
    expect(positioned.radar?.max).toBe(10);

    const svg = await render(legacyCode, { type: 'radar' });
    expect(svg).toContain('ステータス');
    expect(svg).toContain('わん太');
    expect(svg).toContain('#FF0000');
    expect(svg).toContain('力 9');

    // フロントマターに type: レーダー を指定した場合も先頭 radar 行なしで動作
    const withFmType = `---
type: レーダー
名前: アリス
---
推理: 10
体力: 4
観察: 9
交渉: 7
`;
    const irFm = parse(withFmType);
    expect(irFm.kind).toBe('radar');
    expect(irFm.radar?.series[0].name).toBe('アリス');
  });

  it('min / max / ticks の明示指定、負値、および 3 軸未満・範囲不正エラーを正しく処理する', async () => {
    const customScale = `---
type: radar
min: -5
max: 15
ticks: 4
---
攻撃: -2
防御: 5.5
速度: 12
`;
    const ir = parse(customScale);
    const pos = await layout(ir);
    expect(pos.radar?.min).toBe(-5);
    expect(pos.radar?.max).toBe(15);
    expect(pos.radar?.ticks).toBe(4);
    expect(pos.radar?.gridPolygons).toHaveLength(4);
    expect(pos.radar?.axes[1].valueText).toBe('5.5');

    // 3 軸未満は診断エラー
    const tooFew = `radar
力: 9
魔力: 10
`;
    const diags = validate(tooFew);
    expect(diags).toHaveLength(1);
    expect(diags[0].kind).toBe('semantic');
    expect(diags[0].message).toContain('3 つ以上');
    expect(() => parse(tooFew)).toThrow(NovelaidrawError);

    // min >= max は frontmatter エラー
    const badRange = `---
type: radar
min: 10
max: 5
---
力: 9
魔力: 8
運: 5
`;
    const rangeDiags = validate(badRange);
    expect(rangeDiags).toHaveLength(1);
    expect(rangeDiags[0].kind).toBe('frontmatter');
  });

  it('Markdown 内の ```radar / ```novelaid-radar ブロックを抽出・診断でき、3 テーマで描画できる', async () => {
    const md = `# キャラ設定

\`\`\`radar
---
title: ステータス
名前: わん太
---
力: 9
魔力: 10
運: 5
\`\`\`
`;
    const blocks = findNovelaidrawBlocksInMarkdown(md);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].language).toBe('radar');
    expect(validateMarkdown(md)).toHaveLength(0);

    for (const theme of ['dark', 'light', 'sepia'] as const) {
      const svg = await render(blocks[0].code, { type: 'radar', theme });
      expect(svg).toContain(`nd-theme-${theme}`);
      expect(svg).toContain('<polygon');
    }
  });
});
