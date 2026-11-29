import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject
} from 'react';
import type { SvgDimensions } from './svg-utils';
import {
  clampScale,
  computeCenterAtScale,
  computeFitTransform,
  zoomAroundPoint,
  type ViewportTransform
} from './viewport-math';

export type WheelZoomMode = 'always' | 'ctrl' | 'none';

export interface UseZoomPanOptions {
  viewportRef: RefObject<HTMLDivElement | null>;
  enabled: boolean;
  contentSize: SvgDimensions | null;
  wheelZoom: WheelZoomMode;
  minScale: number;
  maxScale: number;
  initialFit: boolean;
  fitPadding: number;
  fitResetKey?: string | number;
  isError: boolean;
  onTransformChange?: (transform: ViewportTransform) => void;
}

export interface UseZoomPanResult {
  transform: ViewportTransform;
  isDragging: boolean;
  zoomIn: () => void;
  zoomOut: () => void;
  setZoom: (scale: number) => void;
  resetZoom: () => void;
  fitToView: () => void;
  pointerHandlers: {
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
    onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => void;
  };
}

interface PointerPos {
  x: number;
  y: number;
}

const ZOOM_STEP_FACTOR = 1.2;

/**
 * プレビュー領域のホイールズーム・ドラッグパン・2本指ピンチズームを制御するフック
 */
export function useZoomPan({
  viewportRef,
  enabled,
  contentSize,
  wheelZoom,
  minScale,
  maxScale,
  initialFit,
  fitPadding,
  fitResetKey,
  isError,
  onTransformChange
}: UseZoomPanOptions): UseZoomPanResult {
  const [transform, setTransformState] = useState<ViewportTransform>({
    scale: 1,
    x: 0,
    y: 0
  });
  const [isDragging, setIsDragging] = useState<boolean>(false);

  const transformRef = useRef<ViewportTransform>(transform);
  const contentSizeRef = useRef<SvgDimensions | null>(contentSize);
  const onTransformChangeRef = useRef(onTransformChange);
  const pointersRef = useRef<Map<number, PointerPos>>(new Map());
  const hasUserInteractedRef = useRef<boolean>(false);
  const hasInitialFittedRef = useRef<boolean>(false);
  const lastResetKeyRef = useRef<string | number | undefined>(fitResetKey);
  const lastIsErrorRef = useRef<boolean>(isError);

  contentSizeRef.current = contentSize;
  onTransformChangeRef.current = onTransformChange;

  const commitTransform = useCallback((next: ViewportTransform) => {
    const prev = transformRef.current;
    if (
      prev.scale === next.scale &&
      prev.x === next.x &&
      prev.y === next.y
    ) {
      return;
    }
    transformRef.current = next;
    setTransformState(next);
  }, []);

  // state 反映後に外部コールバックへ通知する（React 厳格モードでの二重実行防止）
  useEffect(() => {
    if (!enabled) return;
    onTransformChangeRef.current?.(transform);
  }, [enabled, transform]);

  const applyAutoFit = useCallback(() => {
    const el = viewportRef.current;
    const size = contentSizeRef.current;
    if (!enabled || !el || !size) return false;

    const vw = el.clientWidth;
    const vh = el.clientHeight;
    if (vw <= 0 || vh <= 0) return false;

    const next = initialFit
      ? computeFitTransform(vw, vh, size.width, size.height, {
          padding: fitPadding,
          minScale,
          maxScale,
          maxFitScale: 1
        })
      : computeCenterAtScale(
          vw,
          vh,
          size.width,
          size.height,
          clampScale(1, minScale, maxScale)
        );

    hasInitialFittedRef.current = true;
    commitTransform(next);
    return true;
  }, [commitTransform, enabled, fitPadding, initialFit, maxScale, minScale, viewportRef]);

  // 初回描画・リセットキー変化・エラー状態変化時のみ自動フィットし、通常編集時は視点を保持する
  useLayoutEffect(() => {
    if (!enabled) {
      hasInitialFittedRef.current = false;
      hasUserInteractedRef.current = false;
      return;
    }

    const resetKeyChanged = lastResetKeyRef.current !== fitResetKey;
    const errorChanged = lastIsErrorRef.current !== isError;
    lastResetKeyRef.current = fitResetKey;
    lastIsErrorRef.current = isError;

    if (resetKeyChanged || errorChanged) {
      hasUserInteractedRef.current = false;
    }

    if (
      !hasInitialFittedRef.current ||
      resetKeyChanged ||
      errorChanged ||
      !hasUserInteractedRef.current
    ) {
      applyAutoFit();
    }
  }, [applyAutoFit, contentSize, enabled, fitResetKey, isError]);

  // ビューポートのリサイズ監視（初期サイズ0から有効サイズになった場合にも自動フィットを適用）
  useEffect(() => {
    const el = viewportRef.current;
    if (!enabled || !el || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      if (!hasUserInteractedRef.current || !hasInitialFittedRef.current) {
        applyAutoFit();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [applyAutoFit, enabled, viewportRef]);

  // wheel イベントは React の passive 制約を回避してネイティブ登録する（Ctrl+ホイールを抑止するため）
  useEffect(() => {
    const el = viewportRef.current;
    if (!enabled || !el || wheelZoom === 'none') return;

    const handleWheel = (e: WheelEvent) => {
      if (wheelZoom === 'ctrl' && !e.ctrlKey && !e.metaKey) {
        return;
      }

      e.preventDefault();

      const rect = el.getBoundingClientRect();
      const anchorX = e.clientX - rect.left;
      const anchorY = e.clientY - rect.top;

      // 行単位 (deltaMode === 1) のスクロール量を px 相当へ正規化
      const unitScale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1;
      const rawDelta = e.deltaY * unitScale;
      const clampedDelta = Math.max(-240, Math.min(240, rawDelta));
      const sensitivity = e.ctrlKey && Math.abs(rawDelta) < 40 ? 0.004 : 0.0018;
      const factor = Math.exp(-clampedDelta * sensitivity);

      hasUserInteractedRef.current = true;
      const next = zoomAroundPoint(
        transformRef.current,
        transformRef.current.scale * factor,
        anchorX,
        anchorY,
        minScale,
        maxScale
      );
      commitTransform(next);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [commitTransform, enabled, maxScale, minScale, viewportRef, wheelZoom]);

  const zoomAtCenter = useCallback(
    (nextScale: number) => {
      const el = viewportRef.current;
      const vw = el ? el.clientWidth : 0;
      const vh = el ? el.clientHeight : 0;
      hasUserInteractedRef.current = true;
      commitTransform(
        zoomAroundPoint(
          transformRef.current,
          nextScale,
          vw / 2,
          vh / 2,
          minScale,
          maxScale
        )
      );
    },
    [commitTransform, maxScale, minScale, viewportRef]
  );

  const zoomIn = useCallback(() => {
    zoomAtCenter(transformRef.current.scale * ZOOM_STEP_FACTOR);
  }, [zoomAtCenter]);

  const zoomOut = useCallback(() => {
    zoomAtCenter(transformRef.current.scale / ZOOM_STEP_FACTOR);
  }, [zoomAtCenter]);

  const setZoom = useCallback(
    (scale: number) => {
      zoomAtCenter(scale);
    },
    [zoomAtCenter]
  );

  const resetZoom = useCallback(() => {
    const el = viewportRef.current;
    const size = contentSizeRef.current;
    const clamped = clampScale(1, minScale, maxScale);
    hasUserInteractedRef.current = true;

    if (el && size) {
      commitTransform(
        computeCenterAtScale(
          el.clientWidth,
          el.clientHeight,
          size.width,
          size.height,
          clamped
        )
      );
      return;
    }

    zoomAtCenter(clamped);
  }, [commitTransform, maxScale, minScale, viewportRef, zoomAtCenter]);

  const fitToView = useCallback(() => {
    hasUserInteractedRef.current = false;
    applyAutoFit();
  }, [applyAutoFit]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!enabled) return;
      // マウスの場合は左ボタン(0)または中ボタン(1)のみパンを許可
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) {
        return;
      }

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 仮想ポインター等の未対応時は無視
      }

      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      setIsDragging(true);
    },
    [enabled]
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!enabled) return;
      const pointers = pointersRef.current;
      const prevPoint = pointers.get(e.pointerId);
      if (!prevPoint) return;

      const nextPoint: PointerPos = { x: e.clientX, y: e.clientY };

      if (pointers.size === 1) {
        const dx = nextPoint.x - prevPoint.x;
        const dy = nextPoint.y - prevPoint.y;
        pointers.set(e.pointerId, nextPoint);

        if (dx !== 0 || dy !== 0) {
          hasUserInteractedRef.current = true;
          const current = transformRef.current;
          commitTransform({
            scale: current.scale,
            x: current.x + dx,
            y: current.y + dy
          });
        }
        return;
      }

      if (pointers.size >= 2) {
        // 2本指ピンチズーム＋中点移動
        const entries = Array.from(pointers.entries());
        const otherEntry = entries.find(([id]) => id !== e.pointerId);
        pointers.set(e.pointerId, nextPoint);
        if (!otherEntry) return;

        const otherPoint = otherEntry[1];
        const prevDist = Math.hypot(
          prevPoint.x - otherPoint.x,
          prevPoint.y - otherPoint.y
        );
        const nextDist = Math.hypot(
          nextPoint.x - otherPoint.x,
          nextPoint.y - otherPoint.y
        );

        const prevMidX = (prevPoint.x + otherPoint.x) / 2;
        const prevMidY = (prevPoint.y + otherPoint.y) / 2;
        const nextMidX = (nextPoint.x + otherPoint.x) / 2;
        const nextMidY = (nextPoint.y + otherPoint.y) / 2;

        const rect = e.currentTarget.getBoundingClientRect();
        const anchorX = nextMidX - rect.left;
        const anchorY = nextMidY - rect.top;

        hasUserInteractedRef.current = true;
        const current = transformRef.current;
        const shifted: ViewportTransform = {
          scale: current.scale,
          x: current.x + (nextMidX - prevMidX),
          y: current.y + (nextMidY - prevMidY)
        };

        if (prevDist > 1 && nextDist > 1) {
          const factor = nextDist / prevDist;
          commitTransform(
            zoomAroundPoint(
              shifted,
              shifted.scale * factor,
              anchorX,
              anchorY,
              minScale,
              maxScale
            )
          );
        } else {
          commitTransform(shifted);
        }
      }
    },
    [commitTransform, enabled, maxScale, minScale]
  );

  const releasePointer = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.delete(e.pointerId);
    }
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (pointersRef.current.size === 0) {
      setIsDragging(false);
    }
  }, []);

  return {
    transform,
    isDragging,
    zoomIn,
    zoomOut,
    setZoom,
    resetZoom,
    fitToView,
    pointerHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: releasePointer,
      onPointerCancel: releasePointer
    }
  };
}
