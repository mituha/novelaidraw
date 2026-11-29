import { useCallback, useRef, type KeyboardEvent } from 'react';

const INDENT = '  ';

/**
 * Undo 履歴（Ctrl+Z）を極力維持したまま textarea の選択範囲を置換し、React state を同期する
 */
export function applyTextareaEdit(
  textarea: HTMLTextAreaElement,
  start: number,
  end: number,
  replacement: string,
  nextSelectionStart: number,
  nextSelectionEnd: number,
  onChange: (nextValue: string) => void
): void {
  const expected = textarea.value.slice(0, start) + replacement + textarea.value.slice(end);
  let executed = false;

  try {
    textarea.focus();
    textarea.setSelectionRange(start, end);
    if (typeof document.execCommand === 'function') {
      executed = document.execCommand('insertText', false, replacement);
    }
  } catch {
    executed = false;
  }

  if (!executed || textarea.value !== expected) {
    textarea.setRangeText(replacement, start, end, 'end');
  }

  textarea.setSelectionRange(nextSelectionStart, nextSelectionEnd);
  onChange(textarea.value);

  // React の再レンダリング後も意図したカーソル／選択範囲を確実に保持する
  queueMicrotask(() => {
    if (document.activeElement === textarea) {
      textarea.setSelectionRange(nextSelectionStart, nextSelectionEnd);
    }
  });
}

/**
 * チートシートから選ばれたスニペットをカーソル位置（現在行のインデントに揃えて）へ挿入する
 */
export function insertSnippetAtCursor(
  textarea: HTMLTextAreaElement,
  snippet: string,
  onChange: (nextValue: string) => void
): void {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const lineStart = textarea.value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const indentMatch = textarea.value.slice(lineStart, start).match(/^[ ]*/);
  const currentIndent = indentMatch ? indentMatch[0] : '';

  const adjusted = snippet.includes('\n')
    ? snippet
        .split('\n')
        .map((line, idx) => (idx === 0 ? line : `${currentIndent}${line}`))
        .join('\n')
    : snippet;

  const caret = start + adjusted.length;
  applyTextareaEdit(textarea, start, end, adjusted, caret, caret, onChange);
}

/**
 * textarea で Tab / Shift+Tab / Enter 自動インデント / '}' 自動アウトデント / Esc→Tab 脱出を提供するフック
 */
export function useIndentKeys(onChange: (nextValue: string) => void) {
  const escapePressedRef = useRef(false);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      // 日本語 IME 変換確定中のキー操作には介入しない
      if (e.nativeEvent.isComposing || e.keyCode === 229) {
        return;
      }

      const textarea = e.currentTarget;

      if (e.key === 'Escape') {
        escapePressedRef.current = true;
        return;
      }

      if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        // Esc 直後の Tab はアクセシビリティのため通常のフォーカス移動を許可する
        if (escapePressedRef.current) {
          escapePressedRef.current = false;
          return;
        }

        e.preventDefault();
        const value = textarea.value;
        const start = textarea.selectionStart ?? 0;
        const end = textarea.selectionEnd ?? 0;

        if (!e.shiftKey && start === end) {
          applyTextareaEdit(textarea, start, end, INDENT, start + INDENT.length, start + INDENT.length, onChange);
          return;
        }

        // 対象となる行範囲 [blockStart..blockEnd] を求める
        const blockStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
        // 末尾がちょうど行頭 (\n の直後) で終わる選択では、その空行を含めない
        const effectiveEnd = end > start && value[end - 1] === '\n' ? end - 1 : end;
        const nextNl = value.indexOf('\n', effectiveEnd);
        const blockEnd = nextNl === -1 ? value.length : nextNl;

        const blockText = value.slice(blockStart, blockEnd);
        const lines = blockText.split('\n');

        if (!e.shiftKey) {
          const indented = lines.map((line) => `${INDENT}${line}`).join('\n');
          const nextStart = start + INDENT.length;
          const nextEnd = end + INDENT.length * lines.length;
          applyTextareaEdit(textarea, blockStart, blockEnd, indented, nextStart, nextEnd, onChange);
          return;
        }

        // Shift+Tab: 各行の先頭から最大2半角スペース（または1つのタブ文字）を削除
        let removedFirst = 0;
        let totalRemoved = 0;
        const outdentedLines = lines.map((line, idx) => {
          let removed = 0;
          if (line.startsWith(INDENT)) {
            removed = INDENT.length;
          } else if (line.startsWith(' ') || line.startsWith('\t')) {
            removed = 1;
          }
          if (idx === 0) removedFirst = removed;
          totalRemoved += removed;
          return line.slice(removed);
        });

        if (totalRemoved === 0) return;

        const outdented = outdentedLines.join('\n');
        const nextStart = Math.max(blockStart, start - removedFirst);
        const nextEnd = Math.max(nextStart, end - totalRemoved);
        applyTextareaEdit(textarea, blockStart, blockEnd, outdented, nextStart, nextEnd, onChange);
        return;
      }

      escapePressedRef.current = false;

      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const value = textarea.value;
        const start = textarea.selectionStart ?? 0;
        const end = textarea.selectionEnd ?? 0;
        const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
        const beforeCursorInLine = value.slice(lineStart, start);
        const indentMatch = beforeCursorInLine.match(/^[ ]*/);
        const currentIndent = indentMatch ? indentMatch[0] : '';

        // コメントを除いたコード末尾が '{' の場合は1段（+2スペース）字下げする
        const codeBefore = beforeCursorInLine
          .replace(/#[^\n]*/g, '')
          .replace(/\/\/[^\n]*/g, '')
          .trimEnd();
        const extraIndent = codeBefore.endsWith('{') ? INDENT : '';
        const insertion = `\n${currentIndent}${extraIndent}`;

        e.preventDefault();
        const caret = start + insertion.length;
        applyTextareaEdit(textarea, start, end, insertion, caret, caret, onChange);
        return;
      }

      if (e.key === '}' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const value = textarea.value;
        const start = textarea.selectionStart ?? 0;
        const end = textarea.selectionEnd ?? 0;
        if (start !== end) return;

        const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
        const beforeCursorInLine = value.slice(lineStart, start);
        // カーソル左が行頭スペースのみかつ 2 スペース以上ある場合は 1 段戻して '}' を挿入
        if (/^[ ]{2,}$/.test(beforeCursorInLine)) {
          e.preventDefault();
          const replaceFrom = start - INDENT.length;
          const nextCaret = replaceFrom + 1;
          applyTextareaEdit(textarea, replaceFrom, start, '}', nextCaret, nextCaret, onChange);
        }
      }
    },
    [onChange]
  );

  const handleBlur = useCallback(() => {
    escapePressedRef.current = false;
  }, []);

  return { handleKeyDown, handleBlur };
}
