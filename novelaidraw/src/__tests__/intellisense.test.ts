import { describe, expect, it } from 'vitest';
import {
  NOVELAIDRAW_CODE_BLOCK_LANGUAGES,
  NOVELAIDRAW_FILE_EXTENSIONS,
  NOVELAIDRAW_LANGUAGE_CONFIGURATION,
  NOVELAIDRAW_LANGUAGE_ID,
  NOVELAIDRAW_MONARCH_LANGUAGE,
  diagnosticsToMonacoMarkers,
  extractSymbols,
  findNovelaidrawBlockAtLine,
  findNovelaidrawBlocksInMarkdown,
  getCompletions,
  getHoverInfo,
  getMarkdownCompletions,
  getMarkdownHoverInfo,
  validateMarkdown
} from '../index';

const SAMPLE_MARKDOWN = `# 第一章 設定メモ

本文テキストです。

\`\`\`mermaid
graph TD
  A --> B
\`\`\`

\`\`\`novelaidraw
---
title: 相関メモ
theme: dark
---
relation

alice "有栖川《ありすがわ》アリス" アリス [名探偵]
wanta "猫乃《ねこの》わん太" わん太 [|相棒《バディ》]
アリス --> わん太 : 信頼 [ally]
\`\`\`

通常の段落テキスト。

\`\`\`ndraw
floor
room study "書斎" 書斎 [2x2] {
  window 北窓 [N, 施錠]
  person lord "館の主人" 主人 [C, 被害者, 故人]
}
room hall "2階廊下" 廊下 [4x1]
廊下 -- 書斎 : 開き戸 [N, 内左開き, 施錠]
\`\`\`
`;

describe('Markdown block extraction & diagnostics offset (Phase 6)', () => {
  it('Markdown 内から novelaidraw / ndraw ブロックのみを正確に抽出し、行番号を照合できる', () => {
    const blocks = findNovelaidrawBlocksInMarkdown(SAMPLE_MARKDOWN);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toMatchObject({
      language: 'novelaidraw',
      fenceStartLine: 10,
      contentStartLine: 11,
      contentEndLine: 19,
      closed: true
    });
    expect(blocks[1]).toMatchObject({
      language: 'ndraw',
      fenceStartLine: 24,
      contentStartLine: 25,
      contentEndLine: 31,
      closed: true
    });

    // コードブロック外の行（本文や mermaid ブロック）では undefined
    expect(findNovelaidrawBlockAtLine(SAMPLE_MARKDOWN, 3)).toBeUndefined();
    expect(findNovelaidrawBlockAtLine(SAMPLE_MARKDOWN, 6)).toBeUndefined();
    expect(findNovelaidrawBlockAtLine(SAMPLE_MARKDOWN, 10)).toBeUndefined();

    // novelaidraw ブロック内ではヒット
    expect(findNovelaidrawBlockAtLine(SAMPLE_MARKDOWN, 17)?.language).toBe('novelaidraw');
    expect(findNovelaidrawBlockAtLine(SAMPLE_MARKDOWN, 29)?.language).toBe('ndraw');
  });

  it('未閉鎖の入力途中コードブロックも安全に検出できる', () => {
    const partialMd = `# メモ\n\`\`\`novelaidraw\nrelation\nalice --> `;
    const blocks = findNovelaidrawBlocksInMarkdown(partialMd);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].closed).toBe(false);
    expect(findNovelaidrawBlockAtLine(partialMd, 4)?.code).toContain('alice --> ');
  });

  it('validateMarkdown と diagnosticsToMonacoMarkers が全体行番号へ補正してマーカー変換できる', () => {
    const mdWithError = `# 設定

\`\`\`novelaidraw
relation
alice "アリス"
alice === bob
\`\`\`
`;
    const diags = validateMarkdown(mdWithError);
    expect(diags).toHaveLength(1);
    // 3行目: ```novelaidraw, 4行目: relation, 5行目: alice, 6行目: alice === bob
    expect(diags[0].line).toBe(6);
    expect(diags[0].blockStartLine).toBe(4);

    const markers = diagnosticsToMonacoMarkers(diags);
    expect(markers).toHaveLength(1);
    expect(markers[0]).toMatchObject({
      severity: 8,
      startLineNumber: 6,
      source: 'novelaidraw'
    });
    expect(markers[0].message).toContain('💡');
  });

  it('novel および novelaid コードブロック（属性付き含む）でも抽出・補完・ホバー・診断が動作する', () => {
    expect(NOVELAIDRAW_CODE_BLOCK_LANGUAGES).toEqual(['novelaid', 'novel', 'novelaidraw', 'ndraw', 'radar', 'novelaid-radar']);

    const md = `# 執筆ノート

\`\`\`novel
relation
alice "アリス" [名探偵]
bob "ボブ" [助手]
alice --> 
\`\`\`

\`\`\`novelaid theme=light
floor
room hall "ホール" [circle] {
  door "玄関" [at: B]
}
\`\`\`
`;
    const blocks = findNovelaidrawBlocksInMarkdown(md);
    expect(blocks).toHaveLength(2);
    expect(blocks[0].language).toBe('novel');
    expect(blocks[1].language).toBe('novelaid');

    // novel ブロック内の補完（7行目: "alice --> " の末尾）
    const completions = getMarkdownCompletions(md, 7, 11);
    expect(completions.some((c) => c.label.includes('ボブ') || c.insertText === 'bob' || c.insertText === 'ボブ')).toBe(true);

    // novelaid ブロック内のホバー（12行目: "room hall ..." の "room"）
    const hover = getMarkdownHoverInfo(md, 12, 2);
    expect(hover?.title).toContain('room');

    // novel ブロックの構文エラー（未完成の矢印行）が Markdown 全体行番号で診断される
    const diags = validateMarkdown(md);
    expect(diags.length).toBeGreaterThanOrEqual(1);
    expect(diags[0].line).toBe(7);
  });
});

describe('Context-aware IntelliSense: symbols, completions & hover (Phase 6)', () => {
  it('入力途中の構文エラー行があっても定義済みシンボル（エイリアス・部屋含む）を抽出できる', () => {
    const incompleteDsl = `relation
wanta "猫乃《ねこの》わん太" わん太 [相棒]
alice "有栖川《ありすがわ》アリス" アリス [探偵]
アリス --> `;
    const symbols = extractSymbols(incompleteDsl, 4);
    expect(symbols.map((s) => s.id)).toEqual(['wanta', 'alice']);
    expect(symbols[0].aliases).toEqual(['わん太']);
  });

  it('フロントマター内・図種未宣言・矢印後・note for 後・属性ブロック内の補完候補を文脈別に返せる', () => {
    // 1. フロントマター内 theme: と layout:
    const fmDsl = `---\ntitle: テスト\ntheme: \n---\nrelation`;
    const themeComps = getCompletions(fmDsl, 3, 8);
    expect(themeComps.map((c) => c.label)).toEqual(['dark', 'light', 'sepia']);

    const fmLayoutKeyComps = getCompletions(`---\ntitle: テスト\n\n---\nrelation`, 3, 1);
    expect(fmLayoutKeyComps.some((c) => c.label === 'layout:')).toBe(true);

    const fmLayoutValComps = getCompletions(`---\ntitle: テスト\nlayout: \n---\nrelation`, 3, 9);
    expect(fmLayoutValComps.map((c) => c.label)).toEqual(['organic', 'layered']);

    // 2. 図種未宣言時
    const emptyComps = getCompletions('', 1, 1);
    expect(emptyComps.map((c) => c.label)).toEqual(['relation', 'family', 'floor', 'plot', 'map', 'panel', 'radar']);

    // 3. 矢印直後の人物補完（入力途中行）
    const relDsl = `relation
wanta "猫乃《ねこの》わん太" わん太 [相棒]
alice "有栖川《ありすがわ》アリス" アリス [探偵]
アリス --> `;
    const arrowComps = getCompletions(relDsl, 4, 11);
    expect(arrowComps.some((c) => c.insertText === 'わん太' && c.filterText?.includes('wanta'))).toBe(true);

    // 4. note for 直後の補完
    const noteDsl = `relation
wanta "猫乃《ねこの》わん太" わん太
note for `;
    const noteComps = getCompletions(noteDsl, 3, 10);
    expect(noteComps.some((c) => c.insertText === 'わん太')).toBe(true);

    // 5. floor 属性ブロック内（窓・部屋接続・家具図形）
    const floorWinDsl = `floor\nroom 書斎 [2x2] {\n  window 北窓 [`;
    const winAttrComps = getCompletions(floorWinDsl, 3, 16);
    const lockedItem = winAttrComps.find((c) => c.label === 'locked');
    expect(lockedItem).toBeDefined();
    expect(lockedItem?.detail).toContain('施錠');
    expect(lockedItem?.filterText).toContain('施錠');
    expect(winAttrComps.some((c) => c.label === '施錠')).toBe(false);
    expect(winAttrComps.some((c) => c.label === 'N')).toBe(true);

    const floorItemDsl = `floor\nroom 書斎 [2x2] {\n  item 丸テーブル [`;
    const itemAttrComps = getCompletions(floorItemDsl, 3, 19);
    const circleItem = itemAttrComps.find((c) => c.label === 'circle');
    expect(circleItem).toBeDefined();
    expect(circleItem?.detail).toContain('円');
    expect(circleItem?.filterText).toContain('円');
    expect(itemAttrComps.some((c) => c.label === '円')).toBe(false);

    const floorConnDsl = `floor\nroom study "書斎" 書斎\nroom hall "廊下" 廊下\n廊下 -- 書斎 : door [`;
    const connAttrComps = getCompletions(floorConnDsl, 4, 21);
    const inLeftItem = connAttrComps.find((c) => c.label === 'in-left');
    expect(inLeftItem).toBeDefined();
    expect(inLeftItem?.detail).toContain('内左開き');
    expect(connAttrComps.some((c) => c.label === '内左開き')).toBe(false);
    expect(connAttrComps.some((c) => c.label === 'locked')).toBe(true);
  });

  it('getMarkdownCompletions がコードブロック内外を正しく判別する', () => {
    // ブロック外（1行目）は空配列
    expect(getMarkdownCompletions(SAMPLE_MARKDOWN, 1, 3)).toEqual([]);

    // 19行目付近（relation ブロック内）の末尾で補完可能
    const insideMd = SAMPLE_MARKDOWN.replace('アリス --> わん太 : 信頼 [ally]', 'アリス --> ');
    const lineIndex = insideMd.split('\n').findIndex((l) => l === 'アリス --> ') + 1;
    const comps = getMarkdownCompletions(insideMd, lineIndex, 11);
    expect(comps.some((c) => c.insertText === 'わん太')).toBe(true);
  });

  it('getHoverInfo / getMarkdownHoverInfo でエイリアスから本体人物情報やキーワード解説を取得できる', () => {
    const hoverAlias = getMarkdownHoverInfo(SAMPLE_MARKDOWN, 19, 9); // "アリス --> わん太 ..." の "わん太" 上
    expect(hoverAlias).toBeDefined();
    expect(hoverAlias?.title).toContain('猫乃《ねこの》わん太');
    expect(hoverAlias?.contents).toContain('wanta');
    expect(hoverAlias?.contents).toContain('わん太');

    const hoverOp = getHoverInfo('relation\na <--> b', 2, 4);
    expect(hoverOp?.title).toContain('<-->');

    const hoverHall = getMarkdownHoverInfo(SAMPLE_MARKDOWN, 30, 7); // "room hall ..." の "hall" 上
    expect(hoverHall?.title).toContain('2階廊下');

    const hoverRoom = getMarkdownHoverInfo(SAMPLE_MARKDOWN, 31, 7); // "廊下 -- 書斎 ..." の "書斎" 上
    expect(hoverRoom?.title).toContain('書斎');
  });

  it('Monarch シンタックスハイライト定義と言語設定がエクスポートされている', () => {
    expect(NOVELAIDRAW_LANGUAGE_ID).toBe('novelaidraw');
    expect(NOVELAIDRAW_FILE_EXTENSIONS).toContain('.ndraw');
    expect(NOVELAIDRAW_MONARCH_LANGUAGE.keywords).toContain('relation');
    expect(NOVELAIDRAW_MONARCH_LANGUAGE.operators).toContain('<-->');
    expect(NOVELAIDRAW_MONARCH_LANGUAGE.tokenizer.root.length).toBeGreaterThan(5);
    expect(NOVELAIDRAW_LANGUAGE_CONFIGURATION.autoClosingPairs.some((p) => p.open === '《' && p.close === '》')).toBe(true);
  });

  it('プロット図（plot）のシンボル抽出・フロントマター補完・@場所/#イベント/5W1H補完・ホバーが動作する', () => {
    const plotDsl = `---
title: 館の事件
view: 
padding: 
---
plot
who carol "キャロル" キャロ [color: "#ef4444"]
where 書斎 "館の書斎" [color: "#64748b"]
item 手紙 [color: "#10b981"]
thread 謎 [color: "#a855f7"]
scene 書斎の夜 {
  when: 2026/12/04 21:00
  who: 
  where: 
  flag: 
  thread: 
  "手紙を読む" @
  "手紙を読む" #
  "手紙を読む" @書斎 #手紙
}
`;
    // フロントマター補完 (view: / padding:)
    const viewComps = getCompletions(plotDsl, 3, 7);
    expect(viewComps.some((c) => c.label === 'scene')).toBe(true);
    expect(viewComps.some((c) => c.label === 'swimlane')).toBe(true);

    const padComps = getCompletions(plotDsl, 4, 10);
    expect(padComps.some((c) => c.label === 'compact')).toBe(true);

    // 図種未宣言時に plot が提案される
    expect(getCompletions('', 1, 1).some((c) => c.label === 'plot')).toBe(true);

    // 5W1H フィールド値補完 (who: / where: / flag: / thread:)
    const whoComps = getCompletions(plotDsl, 13, 8);
    expect(whoComps.some((c) => c.insertText === 'キャロ')).toBe(true);

    const whereComps = getCompletions(plotDsl, 14, 10);
    expect(whereComps.some((c) => c.insertText === '@館の書斎')).toBe(true);

    const flagComps = getCompletions(plotDsl, 15, 9);
    expect(flagComps.some((c) => c.insertText === '手紙')).toBe(true);

    const threadComps = getCompletions(plotDsl, 16, 11);
    expect(threadComps.some((c) => c.insertText === '謎')).toBe(true);

    // @場所 と #イベント のインライン補完（`  "手紙を読む" @` の末尾 = 12列目）
    const atComps = getCompletions(plotDsl, 17, 12);
    expect(atComps.some((c) => c.insertText === '館の書斎')).toBe(true);

    const hashComps = getCompletions(plotDsl, 18, 12);
    expect(hashComps.some((c) => c.label === '#手紙')).toBe(true);

    // ホバー情報（@書斎 / #手紙 / plot キーワード）
    const hoverPlace = getHoverInfo(plotDsl, 19, 12);
    expect(hoverPlace?.title).toContain('館の書斎');

    const hoverEvent = getHoverInfo(plotDsl, 19, 16);
    expect(hoverEvent?.title).toContain('#手紙');

    const hoverPlotKw = getHoverInfo(plotDsl, 6, 2);
    expect(hoverPlotKw?.title).toContain('plot');
  });
});
