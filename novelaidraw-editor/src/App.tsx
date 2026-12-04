import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  detectDiagramKind,
  type DiagramDirection,
  type DiagramTheme,
  type PlotGroupBy,
  type PlotOrderMode,
  type PlotViewMode,
  type PlotWarning,
  type RelationLayoutMode
} from 'novelaidraw';
import { NovelaidrawDiagram, type NovelaidrawDiagramHandle } from 'novelaidraw-react';
import { Cheatsheet } from './Cheatsheet';
import { SAMPLE_PRESETS } from './samples';
import { insertSnippetAtCursor, useIndentKeys } from './useIndentKeys';
import './App.css';

export function App() {
  const [activePresetId, setActivePresetId] = useState<string>(SAMPLE_PRESETS[0].id);
  const [code, setCode] = useState<string>(SAMPLE_PRESETS[0].code);
  const [debouncedCode, setDebouncedCode] = useState<string>(SAMPLE_PRESETS[0].code);
  const [themeOverride, setThemeOverride] = useState<'auto' | DiagramTheme>('auto');
  const [layoutOverride, setLayoutOverride] = useState<'auto' | RelationLayoutMode>('auto');
  const [plotView, setPlotView] = useState<'auto' | PlotViewMode>('auto');
  const [plotDirection, setPlotDirection] = useState<'auto' | DiagramDirection>('auto');
  const [plotGroupBy, setPlotGroupBy] = useState<'auto' | PlotGroupBy>('auto');
  const [plotOrder, setPlotOrder] = useState<'auto' | PlotOrderMode>('auto');
  const [plotWarnings, setPlotWarnings] = useState<PlotWarning[]>([]);
  const [latestSvg, setLatestSvg] = useState<string>('');
  const [hasError, setHasError] = useState<boolean>(false);
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [pngExporting, setPngExporting] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const diagramRef = useRef<NovelaidrawDiagramHandle | null>(null);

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
    setLayoutOverride('auto');
  };

  const canExport = Boolean(code.trim() && latestSvg && !hasError);

  const handleCopySvg = useCallback(async () => {
    if (!canExport) return;
    try {
      await navigator.clipboard.writeText(latestSvg);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // クリップボードAPI非対応環境向けのフォールバックは無視
    }
  }, [canExport, latestSvg]);

  const handleDownloadSvg = useCallback(() => {
    if (!canExport) return;
    const blob = new Blob([latestSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `novelaidraw-${activePresetId}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  }, [canExport, latestSvg, activePresetId]);

  const handleDownloadPng = useCallback(async () => {
    if (!canExport || !diagramRef.current || pngExporting) return;
    setPngExporting(true);
    try {
      await diagramRef.current.downloadPng(`novelaidraw-${activePresetId}.png`, {
        scale: 2
      });
    } finally {
      setPngExporting(false);
    }
  }, [activePresetId, canExport, pngExporting]);

  return (
    <div className="editor-shell">
      <header className="editor-header">
        <div className="editor-brand">
          <h1>novelaidraw-editor</h1>
          <span>人物相関図・家系図・間取り図・プロット図 ライブプレビュー</span>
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
              disabled={!canExport}
            >
              {copied ? 'コピーしました' : 'SVGコピー'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={handleDownloadSvg}
              disabled={!canExport}
            >
              SVG保存
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleDownloadPng}
              disabled={!canExport || pngExporting}
              title="高解像度 PNG (2x) で保存"
            >
              {pngExporting ? 'PNG生成中...' : 'PNG保存'}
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
          <div className="pane-header">
            <span>SVG プレビュー</span>
            <div className="preview-header-controls">
              <span className="pane-header-hint">ホイールで拡大縮小 / ドラッグで移動</span>
              <div className="preview-zoom-controls" role="group" aria-label="プレビューのズーム操作">
                <button
                  type="button"
                  className="zoom-btn"
                  aria-label="縮小"
                  title="縮小"
                  onClick={() => diagramRef.current?.zoomOut()}
                >
                  −
                </button>
                <button
                  type="button"
                  className="zoom-btn zoom-readout"
                  title="100% にリセット"
                  onClick={() => diagramRef.current?.resetZoom()}
                >
                  {Math.round(zoomScale * 100)}%
                </button>
                <button
                  type="button"
                  className="zoom-btn"
                  aria-label="拡大"
                  title="拡大"
                  onClick={() => diagramRef.current?.zoomIn()}
                >
                  +
                </button>
                <button
                  type="button"
                  className="zoom-btn"
                  title="画面に収まるよう全体表示（ダブルクリックでも可）"
                  onClick={() => diagramRef.current?.fitToView()}
                >
                  全体表示
                </button>
              </div>
            </div>
          </div>
          {detectedKind === 'relation' && (
            <div className="plot-controls-bar" role="toolbar" aria-label="人物相関図のレイアウト切替">
              <div className="plot-control-group">
                <span className="plot-control-label">配置:</span>
                <button
                  type="button"
                  className={`plot-pill${layoutOverride === 'auto' || layoutOverride === 'organic' ? ' active' : ''}`}
                  onClick={() => setLayoutOverride('organic')}
                >
                  全方位
                </button>
                <button
                  type="button"
                  className={`plot-pill${layoutOverride === 'layered' ? ' active' : ''}`}
                  onClick={() => setLayoutOverride('layered')}
                >
                  階層
                </button>
              </div>

              {layoutOverride === 'layered' && (
                <div className="plot-control-group">
                  <span className="plot-control-label">向き:</span>
                  <button
                    type="button"
                    className={`plot-pill${plotDirection === 'auto' || plotDirection === 'RIGHT' ? ' active' : ''}`}
                    onClick={() => setPlotDirection('RIGHT')}
                  >
                    横 (→)
                  </button>
                  <button
                    type="button"
                    className={`plot-pill${plotDirection === 'DOWN' ? ' active' : ''}`}
                    onClick={() => setPlotDirection('DOWN')}
                  >
                    縦 (↓)
                  </button>
                </div>
              )}
            </div>
          )}
          {detectedKind === 'plot' && (
            <div className="plot-controls-bar" role="toolbar" aria-label="プロット図の表示切替">
              <div className="plot-control-group">
                <span className="plot-control-label">表示:</span>
                <button
                  type="button"
                  className={`plot-pill${plotView === 'auto' || plotView === 'swimlane' ? ' active' : ''}`}
                  onClick={() => setPlotView('swimlane')}
                >
                  スイムレーン
                </button>
                <button
                  type="button"
                  className={`plot-pill${plotView === 'scene' ? ' active' : ''}`}
                  onClick={() => setPlotView('scene')}
                >
                  シーン図
                </button>
              </div>

              {plotView === 'scene' && (
                <div className="plot-control-group">
                  <span className="plot-control-label">配置:</span>
                  <button
                    type="button"
                    className={`plot-pill${layoutOverride === 'auto' || layoutOverride === 'layered' ? ' active' : ''}`}
                    onClick={() => setLayoutOverride('layered')}
                  >
                    階層
                  </button>
                  <button
                    type="button"
                    className={`plot-pill${layoutOverride === 'organic' ? ' active' : ''}`}
                    onClick={() => setLayoutOverride('organic')}
                  >
                    全方位
                  </button>
                </div>
              )}

              {(plotView !== 'scene' || layoutOverride !== 'organic') && (
                <div className="plot-control-group">
                  <span className="plot-control-label">{plotView === 'scene' ? '展開:' : '時間軸:'}</span>
                  <button
                    type="button"
                    className={`plot-pill${plotDirection === 'auto' || plotDirection === 'RIGHT' ? ' active' : ''}`}
                    onClick={() => setPlotDirection('RIGHT')}
                  >
                    横 (→)
                  </button>
                  <button
                    type="button"
                    className={`plot-pill${plotDirection === 'DOWN' ? ' active' : ''}`}
                    onClick={() => setPlotDirection('DOWN')}
                  >
                    縦 (↓)
                  </button>
                </div>
              )}

              {plotView !== 'scene' && (
                <div className="plot-control-group">
                  <span className="plot-control-label">分類:</span>
                  {(
                    [
                      ['who', '人物'],
                      ['where', '場所'],
                      ['thread', 'スレッド'],
                      ['flag', 'フラグ']
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      className={`plot-pill${(plotGroupBy === 'auto' ? 'who' : plotGroupBy) === key ? ' active' : ''}`}
                      onClick={() => setPlotGroupBy(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}

              <div className="plot-control-group">
                <span className="plot-control-label">並び:</span>
                <button
                  type="button"
                  className={`plot-pill${plotOrder === 'auto' || plotOrder === 'time' ? ' active' : ''}`}
                  onClick={() => setPlotOrder('time')}
                >
                  時系列
                </button>
                <button
                  type="button"
                  className={`plot-pill${plotOrder === 'appearance' ? ' active' : ''}`}
                  onClick={() => setPlotOrder('appearance')}
                >
                  出現順
                </button>
              </div>

              {plotWarnings.length > 0 && (
                <span className="plot-warning-badge" title={plotWarnings.map((w) => w.message).join('\n')}>
                  ⚠ 矛盾 {plotWarnings.length}件
                </span>
              )}
            </div>
          )}
          <div className="preview-canvas">
            <NovelaidrawDiagram
              ref={diagramRef}
              code={debouncedCode}
              theme={themeOverride === 'auto' ? undefined : themeOverride}
              layout={layoutOverride === 'auto' ? undefined : layoutOverride}
              view={detectedKind === 'plot' && plotView !== 'auto' ? plotView : undefined}
              direction={
                (detectedKind === 'plot' || (detectedKind === 'relation' && layoutOverride === 'layered')) &&
                plotDirection !== 'auto'
                  ? plotDirection
                  : undefined
              }
              groupBy={detectedKind === 'plot' && plotGroupBy !== 'auto' ? plotGroupBy : undefined}
              order={detectedKind === 'plot' && plotOrder !== 'auto' ? plotOrder : undefined}
              width="100%"
              height="100%"
              interactive
              wheelZoom="always"
              showControls={false}
              fitResetKey={`${activePresetId}:${detectedKind}:${layoutOverride}:${plotView}:${plotDirection}:${plotGroupBy}:${plotOrder}`}
              onDiagnostics={(diags) => setHasError(diags.length > 0)}
              onWarnings={setPlotWarnings}
              onRender={setLatestSvg}
              onTransformChange={(t) => setZoomScale(t.scale)}
            />
          </div>
        </section>
      </main>
    </div>
  );
}
export default App;
