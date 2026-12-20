import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties
} from 'react';
import {
  isErrorSvg,
  NovelaidrawError,
  renderResult,
  type DiagramDirection,
  type DiagramKind,
  type DiagramTheme,
  type NovelaidrawDiagnostic,
  type PersonNodeIR,
  type PlotGroupBy,
  type PlotOrderMode,
  type PlotViewMode,
  type PlotWarning,
  type RelationLayoutMode
} from 'novelaidraw';
import { downloadPng, svgToPngBlob, type PngExportOptions } from './export-png';
import { parseSvgDimensions } from './svg-utils';
import { useZoomPan, type WheelZoomMode } from './useZoomPan';
import type { ViewportTransform } from './viewport-math';

export interface NovelaidrawDiagramHandle {
  /** プレビューを拡大する */
  zoomIn: () => void;
  /** プレビューを縮小する */
  zoomOut: () => void;
  /** 指定した拡大率に設定する */
  setZoom: (scale: number) => void;
  /** 100% 表示にリセットして中央配置する */
  resetZoom: () => void;
  /** ビューポート内に全体が収まるようフィット表示する */
  fitToView: () => void;
  /** 正常に描画された最新の SVG 文字列を返す（エラー時は空文字列） */
  getSvg: () => string;
  /** 現在の SVG を高解像度 PNG Blob へ変換して返す */
  toPngBlob: (options?: PngExportOptions) => Promise<Blob>;
  /** 現在の SVG を PNG 画像としてダウンロード保存する */
  downloadPng: (filename?: string, options?: PngExportOptions) => Promise<void>;
}

export interface NovelaidrawDiagramProps {
  /** novelaidraw DSL 文字列 */
  code: string;
  /** 図種の上書き指定（指定時はフロントマター・本文先頭キーワード行より優先） */
  type?: DiagramKind;
  /** テーマの上書き指定 */
  theme?: DiagramTheme;
  /** 展開方向の上書き指定 */
  direction?: DiagramDirection;
  /** 相関図レイアウト方式の上書き指定 */
  layout?: RelationLayoutMode;
  /** プロット図の表示モード上書き指定 ('swimlane' | 'scene') */
  view?: PlotViewMode;
  /** プロット図の分類軸上書き指定 ('who' | 'where' | 'thread' | 'flag') */
  groupBy?: PlotGroupBy;
  /** プロット図の並び順上書き指定 ('time' | 'appearance') */
  order?: PlotOrderMode;
  /** 相関図等で定義済みの人物情報（ID・別名・ルビ・色）をプロット図へ流用 */
  sharedEntities?: PersonNodeIR[];
  /** タイトルの上書き指定 */
  title?: string;
  /** コンテナ幅 */
  width?: string | number;
  /** コンテナ高さ */
  height?: string | number;
  /** 追加のCSSクラス */
  className?: string;
  /** 追加のインラインスタイル */
  style?: CSSProperties;
  /** エラー時の表示方法 ('svg': エラー表示用SVG [既定], 'text': テキストエラーボックス) */
  errorDisplay?: 'svg' | 'text';
  /** ズーム／パン操作を有効にする（既定: false） */
  interactive?: boolean;
  /** ホイールによるズーム条件（既定: 'ctrl'） */
  wheelZoom?: WheelZoomMode;
  /** interactive 時に組み込みズームコントロールを重ねて表示するか（既定: true） */
  showControls?: boolean;
  /** 最小ズーム倍率（既定: 0.2） */
  minScale?: number;
  /** 最大ズーム倍率（既定: 4） */
  maxScale?: number;
  /** 初期表示時に全体フィットするか（既定: true） */
  initialFit?: boolean;
  /** フィット表示時の余白 px（既定: 24） */
  fitPadding?: number;
  /** この値が変化すると次回描画時に自動フィットを再実行する（例: サンプル切替ID） */
  fitResetKey?: string | number;
  /** ズーム／パン状態変更時コールバック */
  onTransformChange?: (transform: ViewportTransform) => void;
  /** エラー発生時コールバック */
  onError?: (error: Error) => void;
  /** 構文診断情報の更新コールバック */
  onDiagnostics?: (diagnostics: NovelaidrawDiagnostic[]) => void;
  /** プロット図の矛盾・アリバイ警告コールバック */
  onWarnings?: (warnings: PlotWarning[]) => void;
  /** 正常SVG描画成功時コールバック */
  onRender?: (svg: string) => void;
}

const OVERLAY_CONTAINER_STYLE: CSSProperties = {
  position: 'absolute',
  right: '12px',
  bottom: '12px',
  zIndex: 10,
  display: 'inline-flex',
  alignItems: 'center',
  gap: '4px',
  padding: '4px 6px',
  borderRadius: '8px',
  background: 'rgba(15, 23, 42, 0.88)',
  border: '1px solid rgba(51, 65, 85, 0.9)',
  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.35)',
  color: '#e2e8f0',
  fontSize: '12px'
};

const OVERLAY_BTN_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  minWidth: '26px',
  height: '24px',
  padding: '0 6px',
  borderRadius: '5px',
  border: '1px solid #334155',
  background: '#1e293b',
  color: '#e2e8f0',
  fontSize: '12px',
  lineHeight: 1,
  cursor: 'pointer'
};

/**
 * novelaidraw DSL を非同期で SVG へ変換して表示する React コンポーネント
 */
export const NovelaidrawDiagram = forwardRef<
  NovelaidrawDiagramHandle,
  NovelaidrawDiagramProps
>(function NovelaidrawDiagram(
  {
    code,
    type,
    theme,
    direction,
    layout,
    view,
    groupBy,
    order,
    sharedEntities,
    title,
    width,
    height,
    className,
    style,
    errorDisplay = 'svg',
    interactive = false,
    wheelZoom = 'ctrl',
    showControls = true,
    minScale = 0.2,
    maxScale = 4,
    initialFit = true,
    fitPadding = 24,
    fitResetKey,
    onTransformChange,
    onError,
    onDiagnostics,
    onWarnings,
    onRender
  },
  ref
) {
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const svgWrapperRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<string>('');
  const latestValidSvgRef = useRef<string>('');
  const onErrorRef = useRef(onError);
  const onDiagnosticsRef = useRef(onDiagnostics);
  const onWarningsRef = useRef(onWarnings);
  const onRenderRef = useRef(onRender);

  svgRef.current = svg;
  onErrorRef.current = onError;
  onDiagnosticsRef.current = onDiagnostics;
  onWarningsRef.current = onWarnings;
  onRenderRef.current = onRender;

  useEffect(() => {
    let active = true;

    const execute = async () => {
      if (!code.trim()) {
        latestValidSvgRef.current = '';
        setSvg('');
        setError(null);
        onDiagnosticsRef.current?.([]);
        onWarningsRef.current?.([]);
        return;
      }

      try {
        const result = await renderResult(code, {
          type,
          theme,
          direction,
          layout,
          view,
          groupBy,
          order,
          sharedEntities,
          title
        });
        if (!active) return;

        onDiagnosticsRef.current?.(result.diagnostics);
        onWarningsRef.current?.(result.warnings ?? []);

        if (result.hasError) {
          latestValidSvgRef.current = '';
          const errorObj = new NovelaidrawError(result.diagnostics);
          if (errorDisplay === 'text') {
            setSvg('');
            setError(errorObj.message);
          } else {
            setSvg(result.svg);
            setError(null);
          }
          onErrorRef.current?.(errorObj);
          return;
        }

        latestValidSvgRef.current = result.svg;
        setSvg(result.svg);
        setError(null);
        onRenderRef.current?.(result.svg);
      } catch (err) {
        if (!active) return;
        latestValidSvgRef.current = '';
        const errorObj = err instanceof Error ? err : new Error(String(err));
        setSvg('');
        setError(errorObj.message);
        onErrorRef.current?.(errorObj);
      }
    };

    execute();

    return () => {
      active = false;
    };
  }, [code, type, theme, direction, layout, view, groupBy, order, sharedEntities, title, errorDisplay]);

  const svgDimensions = useMemo(() => parseSvgDimensions(svg), [svg]);
  const svgIsError = useMemo(() => isErrorSvg(svg), [svg]);

  const {
    transform,
    isDragging,
    zoomIn,
    zoomOut,
    setZoom,
    resetZoom,
    fitToView,
    pointerHandlers
  } = useZoomPan({
    viewportRef,
    enabled: interactive && !error,
    contentSize: svgDimensions,
    wheelZoom,
    minScale,
    maxScale,
    initialFit,
    fitPadding,
    fitResetKey,
    isError: svgIsError,
    onTransformChange
  });

  useImperativeHandle(
    ref,
    () => ({
      zoomIn,
      zoomOut,
      setZoom,
      resetZoom,
      fitToView,
      getSvg: () => latestValidSvgRef.current,
      toPngBlob: (options) => svgToPngBlob(svgRef.current, options),
      downloadPng: (filename, options) => downloadPng(svgRef.current, filename, options)
    }),
    [fitToView, resetZoom, setZoom, zoomIn, zoomOut]
  );

  // interactive 時は CSS scale() の GPU ビットマップ引き伸ばしボケを防ぐため、
  // <svg> 自体をステージ実寸 (width*scale, height*scale) でベクター再ラスタライズさせる
  useLayoutEffect(() => {
    if (!interactive) return;
    const svgEl = svgWrapperRef.current?.querySelector('svg');
    if (!svgEl) return;
    svgEl.style.width = '100%';
    svgEl.style.height = '100%';
    svgEl.style.maxWidth = 'none';
    svgEl.style.display = 'block';
  }, [interactive, svg]);

  return (
    <div
      className={className ? `novelaidraw-container ${className}` : 'novelaidraw-container'}
      style={{
        width: width ?? '100%',
        height: height ?? (interactive ? '100%' : 'auto'),
        ...style
      }}
    >
      {error ? (
        <pre
          className="novelaidraw-error"
          style={{
            margin: 0,
            padding: '12px 16px',
            borderRadius: '8px',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            color: '#f87171',
            fontSize: '13px',
            whiteSpace: 'pre-wrap'
          }}
        >
          {error}
        </pre>
      ) : interactive ? (
        <div
          ref={viewportRef}
          className="novelaidraw-viewport"
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            overflow: 'hidden',
            touchAction: 'none',
            userSelect: 'none',
            cursor: isDragging ? 'grabbing' : 'grab'
          }}
          onDoubleClick={() => fitToView()}
          {...pointerHandlers}
        >
          <div
            className="novelaidraw-stage"
            data-scale={transform.scale}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: svgDimensions ? `${svgDimensions.width * transform.scale}px` : 'max-content',
              height: svgDimensions ? `${svgDimensions.height * transform.scale}px` : 'auto',
              transform: `translate(${transform.x}px, ${transform.y}px)`
            }}
          >
            <div
              ref={svgWrapperRef}
              className="novelaidraw-svg-wrapper"
              style={{ width: '100%', height: '100%' }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          </div>

          {showControls && (
            <div
              className="novelaidraw-zoom-controls"
              role="group"
              aria-label="ズーム操作"
              style={OVERLAY_CONTAINER_STYLE}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                aria-label="縮小"
                title="縮小"
                style={OVERLAY_BTN_STYLE}
                onClick={zoomOut}
              >
                −
              </button>
              <button
                type="button"
                title="100% にリセット"
                style={{ ...OVERLAY_BTN_STYLE, minWidth: '48px' }}
                onClick={resetZoom}
              >
                {Math.round(transform.scale * 100)}%
              </button>
              <button
                type="button"
                aria-label="拡大"
                title="拡大"
                style={OVERLAY_BTN_STYLE}
                onClick={zoomIn}
              >
                +
              </button>
              <button
                type="button"
                title="全体を表示"
                style={OVERLAY_BTN_STYLE}
                onClick={fitToView}
              >
                全体
              </button>
            </div>
          )}
        </div>
      ) : (
        <div
          className="novelaidraw-svg-wrapper"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      )}
    </div>
  );
});

NovelaidrawDiagram.displayName = 'NovelaidrawDiagram';
