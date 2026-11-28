import { useEffect, useState, type CSSProperties } from 'react';
import {
  render,
  type DiagramDirection,
  type DiagramTheme
} from 'novelaidraw';

export interface NovelaidrawDiagramProps {
  /** novelaidraw DSL 文字列 */
  code: string;
  /** テーマの上書き指定 */
  theme?: DiagramTheme;
  /** 展開方向の上書き指定 */
  direction?: DiagramDirection;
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
  /** エラー発生時コールバック */
  onError?: (error: Error) => void;
  /** SVG描画成功時コールバック */
  onRender?: (svg: string) => void;
}

/**
 * novelaidraw DSL を非同期で SVG へ変換して表示する React コンポーネント
 */
export const NovelaidrawDiagram = ({
  code,
  theme,
  direction,
  title,
  width,
  height,
  className,
  style,
  onError,
  onRender
}: NovelaidrawDiagramProps) => {
  const [svg, setSvg] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const execute = async () => {
      if (!code.trim()) {
        setSvg('');
        setError(null);
        return;
      }

      try {
        const rendered = await render(code, { theme, direction, title });
        if (!active) return;
        setSvg(rendered);
        setError(null);
        onRender?.(rendered);
      } catch (err) {
        if (!active) return;
        const errorObj = err instanceof Error ? err : new Error(String(err));
        setError(errorObj.message);
        onError?.(errorObj);
      }
    };

    execute();

    return () => {
      active = false;
    };
  }, [code, theme, direction, title, onError, onRender]);

  return (
    <div
      className={className ? `novelaidraw-container ${className}` : 'novelaidraw-container'}
      style={{
        width: width ?? '100%',
        height: height ?? 'auto',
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
      ) : (
        <div
          className="novelaidraw-svg-wrapper"
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      )}
    </div>
  );
};
