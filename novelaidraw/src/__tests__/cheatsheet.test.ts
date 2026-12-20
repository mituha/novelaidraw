import { describe, expect, it } from 'vitest';
import { SYNTAX_CHEATSHEET, detectDiagramKind, validate } from '../index';

describe('SYNTAX_CHEATSHEET & detectDiagramKind (Phase 5)', () => {
  it('detectDiagramKind がフロントマター・コメントの有無に関わらず図種を正しく判定できる', () => {
    expect(detectDiagramKind('relation\nalice --> bob')).toBe('relation');
    expect(detectDiagramKind('---\ntitle: テスト\ntheme: sepia\n---\n// コメント\nfamily\n夫 === 妻')).toBe('family');
    expect(detectDiagramKind('\n// コメント\nfloor;\nroom 書斎 [2x2]')).toBe('floor');
    expect(detectDiagramKind('')).toBeUndefined();
    expect(detectDiagramKind('---\ntitle: 入力中')).toBeUndefined();
    expect(detectDiagramKind('alice --> bob')).toBeUndefined();
  });

  it('チートシート内のすべての項目サンプルが該当図種で構文エラー 0 件になる', () => {
    for (const section of SYNTAX_CHEATSHEET) {
      const header = section.kind === 'common' ? 'relation' : section.kind;
      for (const item of section.items) {
        const snippetToCheck = item.sampleCode ?? item.snippet;
        const dsl = `${header}\n${snippetToCheck}`;
        const diags = validate(dsl);
        expect(diags, `${section.kind}/${item.label} のサンプルが構文エラー: ${dsl}`).toEqual([]);
      }
    }
  });

  it('全図種のキーワード定義が空でなく重複しておらず、英字定数＋日本語説明を持つ', () => {
    const kinds = SYNTAX_CHEATSHEET.map((s) => s.kind);
    expect(kinds).toEqual(['common', 'relation', 'family', 'floor', 'plot', 'map', 'panel', 'radar']);

    for (const section of SYNTAX_CHEATSHEET) {
      expect(section.items.length).toBeGreaterThan(0);
      for (const kw of section.keywords ?? []) {
        expect(kw.values.length).toBeGreaterThan(0);
        expect(new Set(kw.values).size).toBe(kw.values.length);
        expect(kw.entries.map((e) => e.value)).toEqual(kw.values);
        for (const entry of kw.entries) {
          expect(entry.value).toMatch(/^[\x21-\x7e]+$/);
          expect(entry.description.trim().length).toBeGreaterThan(0);
        }
      }
    }
  });
});
