/**
 * 小説本文互換（カクヨム記法）のルビ・傍点解析ユーティリティ
 * - パイプ付きルビ: |親文字《よみ》 / ｜親文字《よみ》
 * - パイプ省略ルビ: 漢字《よみ》
 * - 傍点（圏点）:   《《傍点》》
 */

export type RichTextSegment =
  | { kind: 'text'; text: string }
  | { kind: 'ruby'; base: string; ruby: string }
  | { kind: 'bouten'; text: string };

const COMBINED_NOVEL_PATTERN =
  /《《([^《》\n]+)》》|[|｜]([^|｜\n《》]+)《([^《》\n]+)》|([々〇\u4e00-\u9fcf\u3400-\u4dbf]+)《([^《》\n]+)》/g;

/**
 * 文字列内のカクヨム式ルビ・傍点を解析し、セグメント配列へ分割する
 */
export function parseNovelRichText(text: string): RichTextSegment[] {
  if (!text) return [];
  if (!text.includes('《')) {
    return [{ kind: 'text', text }];
  }

  const segments: RichTextSegment[] = [];
  const regex = new RegExp(COMBINED_NOVEL_PATTERN.source, 'g');
  let lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ kind: 'text', text: text.slice(lastIndex, match.index) });
    }

    if (match[1] !== undefined) {
      segments.push({ kind: 'bouten', text: match[1] });
    } else if (match[2] !== undefined && match[3] !== undefined) {
      segments.push({ kind: 'ruby', base: match[2], ruby: match[3] });
    } else if (match[4] !== undefined && match[5] !== undefined) {
      segments.push({ kind: 'ruby', base: match[4], ruby: match[5] });
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    segments.push({ kind: 'text', text: text.slice(lastIndex) });
  }

  return segments;
}

/**
 * ルビ（|漢字《よみ》・漢字《よみ》）と傍点（《《傍点》》）を除去した基底文字列を返す
 */
export function stripNovelSyntax(text: string): string {
  if (!text || !text.includes('《')) return text;
  const regex = new RegExp(COMBINED_NOVEL_PATTERN.source, 'g');
  return text.replace(
    regex,
    (_, boutenText: string | undefined, pipeBase: string | undefined, _pr: string, kanjiBase: string | undefined) =>
      boutenText ?? pipeBase ?? kanjiBase ?? ''
  );
}

/**
 * 文字列にインラインのルビまたは傍点記法が含まれているかを判定する
 */
export function hasRubyOrBouten(text: string): boolean {
  if (!text || !text.includes('《')) return false;
  return parseNovelRichText(text).some((seg) => seg.kind === 'ruby' || seg.kind === 'bouten');
}

/**
 * 表示用テキスト内の `/n`、`\n` および実際の改行コードを行配列へ分割する
 */
export function splitDisplayLines(text: string): string[] {
  if (!text) return [''];
  return text.split(/\\n|\/n|\r?\n/);
}

/**
 * 文字列に表示上の改行（`/n`、`\n` または改行コード）が含まれているかを判定する
 */
export function hasLineBreak(text: string): boolean {
  if (!text) return false;
  return text.includes('\\n') || text.includes('/n') || text.includes('\n');
}
