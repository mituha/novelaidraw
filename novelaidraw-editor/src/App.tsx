import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { detectDiagramKind, type DiagramTheme } from 'novelaidraw';
import { NovelaidrawDiagram } from 'novelaidraw-react';
import { Cheatsheet } from './Cheatsheet';
import { SAMPLE_PRESETS } from './samples';
import { insertSnippetAtCursor, useIndentKeys } from './useIndentKeys';
import './App.css';

export function App() {
  const [activePresetId, setActivePresetId] = useState<string>(SAMPLE_PRESETS[0].id);
  const [code, setCode] = useState<string>(SAMPLE_PRESETS[0].code);
  const [debouncedCode, setDebouncedCode] = useState<string>(SAMPLE_PRESETS[0].code);
  const [themeOverride, setThemeOverride] = useState<'auto' | DiagramTheme>('auto');
  const [latestSvg, setLatestSvg] = useState<string>('');
  const [copied, setCopied] = useState<boolean>(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const detectedKind = useMemo(() => detectDiagramKind(code) ?? 'relation', [code]);
  const { handleKeyDown, handleBlur } = useIndentKeys(setCode);

  const handleInsertSnippet = useCallback((snippet: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    insertSnippetAtCursor(textarea, snippet, setCode);
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedCode(code);
    }, 150);
    return () => clearTimeout(timer);
  }, [code]);

  const handleSelectPreset = (presetId: string) => {
    const found = SAMPLE_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setActivePresetId(found.id);
    setCode(found.code);
    setDebouncedCode(found.code);
  };

  const handleCopySvg = useCallback(async () => {
    if (!latestSvg) return;
    try {
      await navigator.clipboard.writeText(latestSvg);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // クリップボードAPI非対応環境向けのフォールバックは無視
    }
  }, [latestSvg]);

  const handleDownloadSvg = useCallback(() => {
    if (!latestSvg) return;
    const blob = new Blob([latestSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `novelaidraw-${activePresetId}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  }, [latestSvg, activePresetId]);

  return (
    <div className="editor-shell">
      <header className="editor-header">
        <div className="editor-brand">
          <h1>novelaidraw-editor</h1>
          <span>人物相関図・家系図・間取り図 ライブプレビュー</span>
        </div>

        <div className="editor-toolbar">
          <div className="toolbar-group">
            <span className="toolbar-label">サンプル:</span>
            {SAMPLE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`btn${activePresetId === preset.id ? ' active' : ''}`}
                onClick={() => handleSelectPreset(preset.id)}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="toolbar-group">
            <label htmlFor="theme-select" className="toolbar-label">
              テーマ:
            </label>
            <select
              id="theme-select"
              className="select-input"
              value={themeOverride}
              onChange={(e) => setThemeOverride(e.target.value as 'auto' | DiagramTheme)}
            >
              <option value="auto">DSL指定に従う</option>
              <option value="dark">dark</option>
              <option value="light">light</option>
              <option value="sepia">sepia</option>
            </select>
          </div>

          <div className="toolbar-group">
            <button
              type="button"
              className="btn"
              onClick={handleCopySvg}
              disabled={!latestSvg}
            >
              {copied ? 'コピーしました' : 'SVGコピー'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleDownloadSvg}
              disabled={!latestSvg}
            >
              SVG保存
            </button>
            <a
              href="./docs/"
              className="btn btn-link"
            >
              📖 ドキュメント
            </a>
          </div>
        </div>
      </header>

      <main className="editor-main">
        <section className="editor-pane">
          <div className="editor-input-area">
            <div className="pane-header">
              <span>DSL 入力</span>
              <span className="pane-header-hint">Tab で字下げ / Enter でインデント維持</span>
            </div>
            <textarea
              ref={textareaRef}
              className="code-textarea"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              onKeyDown={handleKeyDown}
              onBlur={handleBlur}
              spellCheck={false}
              aria-label="novelaidraw DSL 入力"
            />
          </div>

          <Cheatsheet diagramKind={detectedKind} onInsert={handleInsertSnippet} />
        </section>

        <section className="preview-pane">
          <div className="pane-header">SVG プレビュー</div>
          <div className="preview-canvas">
            <NovelaidrawDiagram
              code={debouncedCode}
              theme={themeOverride === 'auto' ? undefined : themeOverride}
              onRender={setLatestSvg}
            />
          </div>
        </section>
      </main>
    </div>
  );
}
export default App;
