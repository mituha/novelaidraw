import type { NovelaidrawDiagnostic } from '../types';

const KIND_LABELS: Record<NovelaidrawDiagnostic['kind'], string> = {
  frontmatter: 'フロントマター解析エラー',
  lexer: '字句解析エラー',
  parser: '構文解析エラー',
  semantic: '意味解析エラー'
};

/**
 * 入力文字列から指定行（1始まり）の原文テキストを取得する
 */
export function getLineText(input: string, line: number): string {
  const lines = input.replace(/\r\n/g, '\n').split('\n');
  const idx = Math.max(0, Math.min(lines.length - 1, line - 1));
  return lines[idx] ?? '';
}

/**
 * 1行テキストの先頭から column-1 までの等幅半角換算カラム位置を求める
 */
export function computeMonospaceColumnOffset(lineText: string, column1Based: number): number {
  const prefix = lineText.slice(0, Math.max(0, column1Based - 1));
  let offset = 0;
  for (const ch of prefix) {
    const cp = ch.codePointAt(0) ?? 0x20;
    offset += cp >= 0x20 && cp <= 0x7e ? 1 : 2;
  }
  return offset;
}

/**
 * 1件の診断情報を整形して人間可読な複数行テキストにする
 */
export function formatDiagnosticText(diag: NovelaidrawDiagnostic): string {
  const kindLabel = KIND_LABELS[diag.kind] ?? '解析エラー';
  const lines: string[] = [
    `${kindLabel} (${diag.line}行目, ${diag.column}列目): ${diag.message}`
  ];

  if (diag.lineText.length > 0) {
    const lineNumStr = String(diag.line);
    const pad = ' '.repeat(lineNumStr.length);
    const pointerSpaces = computeMonospaceColumnOffset(diag.lineText, diag.column);
    lines.push(`  ${lineNumStr} | ${diag.lineText}`);
    lines.push(`  ${pad} | ${' '.repeat(pointerSpaces)}^`);
  }

  if (diag.hint) {
    lines.push(`💡 ヒント: ${diag.hint}`);
  }

  return lines.join('\n');
}

/**
 * 構造化診断情報（diagnostics）を保持する novelaidraw 専用エラー
 */
export class NovelaidrawError extends Error {
  readonly diagnostics: NovelaidrawDiagnostic[];

  constructor(diagnostics: NovelaidrawDiagnostic[]) {
    const first = diagnostics[0];
    const formatted = first
      ? formatDiagnosticText(first)
      : '構文解析エラー (1行目, 1列目): 不明なエラーが発生しました。';
    super(formatted);
    this.name = 'NovelaidrawError';
    this.diagnostics = diagnostics;
  }
}

/**
 * 入力と行・列情報から安全に範囲調整された診断オブジェクトを生成する
 */
export function createDiagnostic(
  input: string,
  kind: NovelaidrawDiagnostic['kind'],
  line: number,
  column: number,
  message: string,
  hint?: string,
  endColumn?: number,
  rawMessage?: string
): NovelaidrawDiagnostic {
  const lines = input.replace(/\r\n/g, '\n').split('\n');
  const safeLine = Math.max(1, Math.min(lines.length, Number.isFinite(line) ? line : 1));
  const lineText = lines[safeLine - 1] ?? '';
  const safeCol = Math.max(1, Math.min(lineText.length + 1, Number.isFinite(column) ? column : 1));
  return {
    kind,
    line: safeLine,
    column: safeCol,
    endColumn: endColumn !== undefined && Number.isFinite(endColumn) ? Math.max(safeCol + 1, endColumn) : undefined,
    lineText,
    message,
    hint,
    rawMessage
  };
}

/**
 * 1行内に特定文字が奇数個あるか判定（引用符の閉じ忘れ検知）
 */
function hasUnclosedQuote(lineText: string, quoteChar: '"' | '\''): boolean {
  let count = 0;
  let escaped = false;
  for (const ch of lineText) {
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === quoteChar) count++;
  }
  return count % 2 === 1;
}

/**
 * 字句解析エラー（Lexer）を小説執筆者向けの日本語メッセージへ変換する
 */
export function translateLexerError(
  rawMessage: string,
  lineText: string
): { message: string; hint: string } {
  const charMatch = rawMessage.match(/unexpected character:\s*->(.+?)<-/);
  const unexpectedChar = charMatch?.[1];

  if (unexpectedChar === '"' || unexpectedChar === '\'' || hasUnclosedQuote(lineText, '"') || hasUnclosedQuote(lineText, '\'')) {
    return {
      message: '文字列を囲む引用符（" または \'）が閉じられていません。',
      hint: '表示名やラベルを "アリス" のように対になる引用符で閉じてください。'
    };
  }

  if (unexpectedChar && '：［］｛｝「」『』→⇒⇔'.includes(unexpectedChar)) {
    return {
      message: `全角の記号「${unexpectedChar}」が含まれています。`,
      hint: '属性の : や [ ]、波括弧 { }、矢印 --> や引用符 " " には半角記号を使用してください。'
    };
  }

  if (unexpectedChar === '-' || unexpectedChar === '=' || unexpectedChar === '<' || unexpectedChar === '>') {
    return {
      message: '関係線または接続を表す記号が途中で切れているか、書式が異なります。',
      hint: '人物相関図は --> / ==> / <--> / -.-> / ---、家系図は === / =.= / ->、間取り図は -- を使用してください。'
    };
  }

  if (lineText.includes('[') && !lineText.includes(']')) {
    return {
      message: '属性 [...] の閉じ括弧（]）が抜けているか、形式に誤りがあります。',
      hint: '[role: "探偵", color: "#38bdf8"] のように「キー: 値」の形式で記述し、最後に ] で閉じてください。'
    };
  }

  if (unexpectedChar) {
    return {
      message: `解釈できない文字「${unexpectedChar}」が含まれています。`,
      hint: '識別子には半角英数字・アンダースコア（_）を使用し、日本語の名前やラベルは "名前" のように引用符で囲んでください。'
    };
  }

  return {
    message: '記述の中に解釈できない文字または記号があります。',
    hint: '引用符（"..."）の閉じ忘れや全角記号の混入がないか確認してください。'
  };
}

/**
 * Langium / Chevrotain トークン名・規則名を日本語へ簡略変換する
 */
function translateTokenList(raw: string): string {
  return raw
    .replace(/'relation'/g, 'relation')
    .replace(/'family'/g, 'family')
    .replace(/'floor'/g, 'floor')
    .replace(/\bSTRING\b/g, '文字列（"..."）')
    .replace(/\bID\b/g, '識別子（半角ID）')
    .replace(/\bEOF\b/g, '入力の末尾')
    .replace(/\bRelationArrow\b/g, '関係矢印（--> 等）')
    .replace(/\bMarriageOp\b/g, '婚姻記号（=== / =.=）')
    .replace(/\bParentChildOp\b/g, '親子矢印（-> / -.->）');
}

/**
 * 構文解析エラー（Parser）を小説執筆者向けの日本語メッセージへ変換する
 */
export function translateParserError(
  rawMessage: string,
  lineText: string,
  options?: { isMissingDiagramKind?: boolean; tokenImage?: string }
): { message: string; hint: string } {
  if (options?.isMissingDiagramKind) {
    return {
      message: '図の種類（relation / family / floor）が先頭に指定されていません。',
      hint: '最初の行（フロントマターがある場合は --- の次の行）に relation（人物相関図）、family（家系図）、floor（間取り図）のいずれかを記述してください。'
    };
  }

  if (rawMessage.includes("'}'") || (lineText.includes('{') && !lineText.includes('}'))) {
    return {
      message: 'ブロックを囲む波括弧 { } の対応が正しくありません。',
      hint: 'group や room の開始 { に対応する終了 } が抜けていないか確認してください。'
    };
  }

  if (
    rawMessage.includes("']'") ||
    rawMessage.includes('AttributeBlock') ||
    (lineText.includes('[') && !lineText.includes(']'))
  ) {
    return {
      message: '属性 [...] の書き方に誤りがあります。',
      hint: '[role: "探偵", color: "#38bdf8"] のように「キー: 値」や省略キーワードを [ ] で囲んで記述してください。'
    };
  }

  if (hasUnclosedQuote(lineText, '"') || hasUnclosedQuote(lineText, '\'')) {
    return {
      message: '文字列を囲む引用符（" または \'）が閉じられていません。',
      hint: '表示名やラベルを "アリス" のように対になる引用符で閉じてください。'
    };
  }

  // 前処理で自動挿入された行末 ';' が見つかった＝文が途中で途切れている
  const isEndSemicolonError =
    options?.tokenImage === ';' ||
    /but found\s*(?:-->|:)?\s*';'/.test(rawMessage);
  if (isEndSemicolonError) {
    if (/(-->|===>?|==>|<-->|-\.->|---|===|=\.=|->|--|:)\s*$/.test(lineText.trim())) {
      return {
        message: '文が途中で終わっています（矢印や記号の後ろに、対象の名前や値が不足しています）。',
        hint: '矢印（--> 等）やコロン（:）の後ろにつながる対象やラベルを同じ行内に記述してください。'
      };
    }
    return {
      message: '行の記述が途中で終わっているか、必要な要素が不足しています。',
      hint: '人物名・ラベル・本文など、この行に必要な項目がすべて書かれているか確認してください。'
    };
  }

  if (
    /===|=\.=|-->|==>|<-->|-\.->|---/.test(lineText) ||
    rawMessage.includes('RelationArrow') ||
    rawMessage.includes('MarriageOp') ||
    rawMessage.includes('ParentChildOp') ||
    options?.tokenImage === '===' ||
    options?.tokenImage === '=.='
  ) {
    return {
      message: '関係線・接続記号の使い方、またはその前後の記述が正しくありません。',
      hint: '人物相関図は --> / ==> / <--> / -.-> / ---、家系図は === / =.= / ->、間取り図は -- をそれぞれ対象図種内で使用してください。'
    };
  }

  const mismatchMatch = rawMessage.match(/Expecting token of type\s*-->\s*(.+?)\s*<--\s*but found\s*-->\s*'(.*?)'/);
  if (mismatchMatch) {
    const expected = translateTokenList(mismatchMatch[1]);
    const found = mismatchMatch[2] || '末尾';
    return {
      message: `「${expected}」が必要ですが、「${found}」が書かれています。`,
      hint: '指定した行の前後の記述・記号・閉じ括弧の抜けがないか確認してください。'
    };
  }

  if (rawMessage.includes('Redundant input')) {
    const tokenText = options?.tokenImage ? `「${options.tokenImage}」の付近で` : '';
    return {
      message: `${tokenText}余分または解釈できない記述があります。`,
      hint: '1行の書き方や、引用符（"..."）・属性（[...]）の綴りを確認してください。'
    };
  }

  if (rawMessage.includes('Expecting:')) {
    return {
      message: '構文の並びが正しくありません。',
      hint: '識別子、表示名（"..."）、接続矢印（--> 等）、または属性 [キー: 値] の形式を確認してください。'
    };
  }

  return {
    message: '記述の構文が正しくありません。',
    hint: '先頭の図種（relation / family / floor）、引用符（"..."）、接続矢印、属性 [...] の書き方を確認してください。'
  };
}
