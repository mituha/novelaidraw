/**
 * DSL 本文（フロントマター除去後）の各行末尾に、文の終端記号 `;` を自動補完する前処理
 *
 * - 空行・コメント行・`relation`/`family`/`floor` ヘッダー行・`{`/`[`/`}`/`,`/`;` で終わる行・
 *   複数行 `[...]` 属性ブロック内の行・引用符未閉鎖の行には `;` を挿入しない。
 * - 挿入は必ず各行のコード部分末尾（行末コメント直前）にのみ行うため、
 *   行内にあるすべての既存トークンの 1 始まり行番号・列番号は原文から変化しない。
 */
export function preprocessDsl(body: string): string {
  const rawLines = body.split('\n');
  let bracketDepth = 0;

  const processed = rawLines.map((rawLine) => {
    const hasCr = rawLine.endsWith('\r');
    const line = hasCr ? rawLine.slice(0, -1) : rawLine;

    let inQuote: '"' | '\'' | null = null;
    let escaped = false;
    let commentStart = -1;

    for (let i = 0; i < line.length; i++) {
      const ch = line[i];

      if (inQuote !== null) {
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === '\\') {
          escaped = true;
          continue;
        }
        if (ch === inQuote) {
          inQuote = null;
        }
        continue;
      }

      if (ch === '"' || ch === '\'') {
        inQuote = ch;
        continue;
      }

      if (ch === '#') {
        commentStart = i;
        break;
      }

      if (ch === '/' && i + 1 < line.length && line[i + 1] === '/') {
        commentStart = i;
        break;
      }

      if (ch === '[') {
        bracketDepth++;
      } else if (ch === ']') {
        bracketDepth = Math.max(0, bracketDepth - 1);
      }
    }

    const codePart = commentStart >= 0 ? line.slice(0, commentStart) : line;
    const commentPart = commentStart >= 0 ? line.slice(commentStart) : '';
    const trimmedCode = codePart.trim();

    const shouldSkip =
      trimmedCode.length === 0 ||
      inQuote !== null ||
      bracketDepth > 0 ||
      /^(relation|family|floor)$/.test(trimmedCode) ||
      /[{[},;]$/.test(trimmedCode);

    if (shouldSkip) {
      return rawLine;
    }

    // コード部分の末尾空白はコメントの手前に残し、実質コード直後に ';' を挿入する
    const trailingMatch = codePart.match(/(\s*)$/);
    const trailingWs = trailingMatch ? trailingMatch[1] : '';
    const coreCode = trailingWs.length > 0 ? codePart.slice(0, -trailingWs.length) : codePart;

    return `${coreCode};${trailingWs}${commentPart}${hasCr ? '\r' : ''}`;
  });

  return processed.join('\n');
}
