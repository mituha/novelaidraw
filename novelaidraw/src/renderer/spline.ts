import type { Point2D } from '../types';

export interface CubicSegment {
  p0: Point2D;
  c1: Point2D;
  c2: Point2D;
  p3: Point2D;
}

export interface SplineResult {
  pathD: string;
  segments: CubicSegment[];
  midpoint: Point2D;
  /** 正規化パラメータ t ∈ [0, 1] における曲線上の座標を返す */
  sampleAt: (t: number) => Point2D;
  /** 指定座標に最も近い曲線上のサンプル点を返す */
  nearestPoint: (target: Point2D) => Point2D;
}

export interface RelationSplineOptions {
  /**
   * 曲線生成スタイル ('layered': 従来のS字スプライン [既定], 'organic': 全方位直線/紡錘アーク/回避スプライン)
   */
  curveStyle?: 'layered' | 'organic';
  /**
   * 世界座標系の参照法線方向への中間膨らみオフセット量 (px)。
   * 同一ペア間の並列・双方向エッジの分離や、直線エッジへの緩やかなアーク付与に使用。
   */
  arcOffset?: number;
  /** arcOffset の向きを決定するための参照単位法線ベクトル */
  refNormal?: Point2D;
}

function dist(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * 3点 (a -> b -> c) のなす角において b が同一直線上にあるか判定する
 */
function isCollinear(a: Point2D, b: Point2D, c: Point2D): boolean {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;
  const len1 = Math.hypot(abx, aby);
  const len2 = Math.hypot(bcx, bcy);
  if (len1 < 1e-6 || len2 < 1e-6) return true;

  const cross = Math.abs(abx * bcy - aby * bcx) / (len1 * len2);
  const dot = (abx * bcx + aby * bcy) / (len1 * len2);
  return cross < 0.03 && dot > 0;
}

function removeDuplicatesAndCollinear(points: Point2D[]): Point2D[] {
  if (points.length <= 2) return points.map((p) => ({ ...p }));

  const deduped: Point2D[] = [{ ...points[0] }];
  for (let i = 1; i < points.length; i++) {
    if (dist(deduped[deduped.length - 1], points[i]) >= 1.0) {
      deduped.push({ ...points[i] });
    }
  }
  if (deduped.length <= 2) return deduped;

  const nonCollinear: Point2D[] = [deduped[0]];
  for (let i = 1; i < deduped.length - 1; i++) {
    const prev = nonCollinear[nonCollinear.length - 1];
    const curr = deduped[i];
    const next = deduped[i + 1];
    if (!isCollinear(prev, curr, next)) {
      nonCollinear.push(curr);
    }
  }
  nonCollinear.push(deduped[deduped.length - 1]);
  return nonCollinear;
}

/**
 * ELKjs が出力したポリラインウェイポイントをスプライン補間向けにクレンジングする。
 * - 重複点および同一直線上の冗長点の除去
 * - カード端点直近 (16px 以内) の極小スタブ点の除去
 * - 迂回を伴わない単調な微小段差 (副軸差 36px 以下) の 2 点簡約化
 */
export function simplifyWaypoints(points: Point2D[]): Point2D[] {
  const nonCollinear = removeDuplicatesAndCollinear(points);
  if (nonCollinear.length <= 2) return nonCollinear;

  // 3. 始点・終点直近 (16px 以内) の極小スタブ点の除去
  const cleaned = [...nonCollinear];
  if (cleaned.length >= 3 && dist(cleaned[0], cleaned[1]) <= 16) {
    cleaned.splice(1, 1);
  }
  if (cleaned.length >= 3 && dist(cleaned[cleaned.length - 2], cleaned[cleaned.length - 1]) <= 16) {
    cleaned.splice(cleaned.length - 2, 1);
  }
  if (cleaned.length <= 2) return cleaned;

  // 4. すべての点が始点・終点のバウンディングボックス内に収まり、
  //    かつ副軸のズレが小さい単調な段差のみの場合は2点に簡約化
  const p0 = cleaned[0];
  const pn = cleaned[cleaned.length - 1];
  const minX = Math.min(p0.x, pn.x) - 2;
  const maxX = Math.max(p0.x, pn.x) + 2;
  const minY = Math.min(p0.y, pn.y) - 2;
  const maxY = Math.max(p0.y, pn.y) + 2;
  const allInsideBBox = cleaned.slice(1, -1).every(
    (p) => p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY
  );

  if (allInsideBBox) {
    const dx = Math.abs(pn.x - p0.x);
    const dy = Math.abs(pn.y - p0.y);
    const minorDelta = Math.min(dx, dy);
    if (minorDelta <= 36) {
      return [p0, pn];
    }
  }

  return cleaned;
}

/**
 * 2点間を結ぶ 3次ベジェセグメントを生成する
 */
function buildTwoPointSegment(
  p0: Point2D,
  p1: Point2D,
  arcOffset: number,
  refNormal?: Point2D
): CubicSegment {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const len = Math.hypot(dx, dy) || 1;

  // 法線方向を決定（refNormal があればそちらを基準に一貫した向きにする）
  let nx = -dy / len;
  let ny = dx / len;
  if (refNormal) {
    const dot = nx * refNormal.x + ny * refNormal.y;
    if (dot < 0) {
      nx = -nx;
      ny = -ny;
    }
  }

  // オフセットがある場合はアーク状の3次ベジェ制御点
  if (Math.abs(arcOffset) > 0.5) {
    // 始点・終点の高さ差も考慮しつつ、弓なりの制御点を構成
    const c1: Point2D = {
      x: p0.x + dx * 0.28 + nx * arcOffset,
      y: p0.y + dy * 0.28 + ny * arcOffset
    };
    const c2: Point2D = {
      x: p0.x + dx * 0.72 + nx * arcOffset,
      y: p0.y + dy * 0.72 + ny * arcOffset
    };
    return { p0, c1, c2, p3: p1 };
  }

  // S字型 3次ベジェ曲線（主軸方向へ滑らかに張り出す）
  if (Math.abs(dx) >= Math.abs(dy)) {
    const handle = dx * 0.45;
    return {
      p0,
      c1: { x: p0.x + handle, y: p0.y },
      c2: { x: p1.x - handle, y: p1.y },
      p3: p1
    };
  } else {
    const handle = dy * 0.45;
    return {
      p0,
      c1: { x: p0.x, y: p0.y + handle },
      c2: { x: p1.x, y: p1.y - handle },
      p3: p1
    };
  }
}

/**
 * 3点以上の通過点列を Centripetal Catmull-Rom スプライン (α = 0.5) により
 * 3次ベジェセグメント列へ変換する（オーバーシュートや自己交差を防止）
 */
function buildCatmullRomSegments(points: Point2D[]): CubicSegment[] {
  const n = points.length;
  // 端点の鏡像仮想制御点
  const pStartGhost: Point2D = {
    x: 2 * points[0].x - points[1].x,
    y: 2 * points[0].y - points[1].y
  };
  const pEndGhost: Point2D = {
    x: 2 * points[n - 1].x - points[n - 2].x,
    y: 2 * points[n - 1].y - points[n - 2].y
  };

  const ext = [pStartGhost, ...points, pEndGhost];
  const segments: CubicSegment[] = [];
  const alpha = 0.5;

  for (let i = 1; i < ext.length - 2; i++) {
    const p0 = ext[i - 1];
    const p1 = ext[i];
    const p2 = ext[i + 1];
    const p3 = ext[i + 2];

    const d1 = Math.pow(Math.max(1e-3, dist(p0, p1)), alpha);
    const d2 = Math.pow(Math.max(1e-3, dist(p1, p2)), alpha);
    const d3 = Math.pow(Math.max(1e-3, dist(p2, p3)), alpha);

    const denom1 = 3 * d1 * (d1 + d2);
    const denom2 = 3 * d3 * (d3 + d2);

    const k1 = 2 * d1 * d1 + 3 * d1 * d2 + d2 * d2;
    const k2 = 2 * d3 * d3 + 3 * d3 * d2 + d2 * d2;

    const c1: Point2D = denom1 > 1e-6
      ? {
          x: (d1 * d1 * p2.x - d2 * d2 * p0.x + k1 * p1.x) / denom1,
          y: (d1 * d1 * p2.y - d2 * d2 * p0.y + k1 * p1.y) / denom1
        }
      : { ...p1 };

    const c2: Point2D = denom2 > 1e-6
      ? {
          x: (d3 * d3 * p1.x - d2 * d2 * p3.x + k2 * p2.x) / denom2,
          y: (d3 * d3 * p1.y - d2 * d2 * p3.y + k2 * p2.y) / denom2
        }
      : { ...p2 };

    segments.push({ p0: p1, c1, c2, p3: p2 });
  }

  return segments;
}

/**
 * 3次ベジェセグメント上のパラメータ t ∈ [0, 1] の座標を評価する
 */
function evalCubic(seg: CubicSegment, t: number): Point2D {
  const mt = 1 - t;
  const mt2 = mt * mt;
  const t2 = t * t;
  const a = mt2 * mt;
  const b = 3 * mt2 * t;
  const c = 3 * mt * t2;
  const d = t2 * t;
  return {
    x: a * seg.p0.x + b * seg.c1.x + c * seg.c2.x + d * seg.p3.x,
    y: a * seg.p0.y + b * seg.c1.y + c * seg.c2.y + d * seg.p3.y
  };
}

function buildArcLengthSampler(samples: Point2D[]): (t: number) => Point2D {
  if (samples.length === 0) return () => ({ x: 0, y: 0 });
  if (samples.length === 1) {
    const only = samples[0];
    return () => ({ ...only });
  }

  const cumLen: number[] = [0];
  for (let i = 1; i < samples.length; i++) {
    cumLen.push(cumLen[i - 1] + dist(samples[i - 1], samples[i]));
  }
  const totalLen = cumLen[cumLen.length - 1];
  if (totalLen < 1e-6) {
    return () => ({ ...samples[0] });
  }

  return (t: number): Point2D => {
    const clamped = Math.max(0, Math.min(1, t));
    const targetLen = clamped * totalLen;
    for (let i = 1; i < cumLen.length; i++) {
      if (cumLen[i] >= targetLen || i === cumLen.length - 1) {
        const segLen = cumLen[i] - cumLen[i - 1];
        const ratio = segLen > 1e-6 ? (targetLen - cumLen[i - 1]) / segLen : 0;
        const a = samples[i - 1];
        const b = samples[i];
        return {
          x: a.x + (b.x - a.x) * ratio,
          y: a.y + (b.y - a.y) * ratio
        };
      }
    }
    return { ...samples[samples.length - 1] };
  };
}

/**
 * 人物相関図の点列から滑らかな SVG スプラインパスと曲線サンプリング情報を生成する
 */
export function buildRelationSpline(
  points: Point2D[],
  options: RelationSplineOptions = {}
): SplineResult {
  if (points.length === 0) {
    return {
      pathD: '',
      segments: [],
      midpoint: { x: 0, y: 0 },
      sampleAt: () => ({ x: 0, y: 0 }),
      nearestPoint: () => ({ x: 0, y: 0 })
    };
  }
  if (points.length === 1) {
    const p = points[0];
    return {
      pathD: `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`,
      segments: [],
      midpoint: { ...p },
      sampleAt: () => ({ ...p }),
      nearestPoint: () => ({ ...p })
    };
  }

  const isOrganic = options.curveStyle === 'organic';
  const pts = isOrganic ? removeDuplicatesAndCollinear(points) : simplifyWaypoints(points);

  // 全方位モードかつ障害物なし・単独直線時はすっきりした直線 (M ... L ...)
  if (isOrganic && pts.length === 2 && Math.abs(options.arcOffset ?? 0) <= 0.5) {
    const p0 = pts[0];
    const p1 = pts[1];
    const samples: Point2D[] = [];
    const steps = 16;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      samples.push({ x: p0.x + (p1.x - p0.x) * t, y: p0.y + (p1.y - p0.y) * t });
    }
    const sampleAt = buildArcLengthSampler(samples);
    const midpoint = sampleAt(0.5);
    const nearestPoint = (target: Point2D): Point2D => {
      let best = midpoint;
      let bestD = Infinity;
      for (const sp of samples) {
        const d = dist(sp, target);
        if (d < bestD) {
          bestD = d;
          best = sp;
        }
      }
      return best;
    };

    return {
      pathD: `M ${p0.x.toFixed(1)} ${p0.y.toFixed(1)} L ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`,
      segments: [],
      midpoint,
      sampleAt,
      nearestPoint
    };
  }

  let segments: CubicSegment[];

  if (pts.length === 2) {
    const dx = Math.abs(pts[1].x - pts[0].x);
    const dy = Math.abs(pts[1].y - pts[0].y);
    // layeredモードでは完全直線時にも最小アークを設定、organicモードでは指定arcOffsetそのままを使用
    const isNearlyAxisAligned = !isOrganic && Math.min(dx, dy) < 4;
    const effectiveOffset =
      options.arcOffset !== undefined && Math.abs(options.arcOffset) > 0.5
        ? options.arcOffset
        : (isNearlyAxisAligned ? 12 : 0);

    segments = [buildTwoPointSegment(pts[0], pts[1], effectiveOffset, options.refNormal)];
  } else {
    segments = buildCatmullRomSegments(pts);
  }

  const first = segments[0].p0;
  const commands = [`M ${first.x.toFixed(1)} ${first.y.toFixed(1)}`];
  for (const seg of segments) {
    commands.push(
      `C ${seg.c1.x.toFixed(1)} ${seg.c1.y.toFixed(1)}, ${seg.c2.x.toFixed(1)} ${seg.c2.y.toFixed(1)}, ${seg.p3.x.toFixed(1)} ${seg.p3.y.toFixed(1)}`
    );
  }

  // 曲線上の離散サンプル点群を生成
  const samples: Point2D[] = [first];
  const stepsPerSeg = 16;
  for (const seg of segments) {
    for (let s = 1; s <= stepsPerSeg; s++) {
      samples.push(evalCubic(seg, s / stepsPerSeg));
    }
  }

  const sampleAt = buildArcLengthSampler(samples);
  const midpoint = sampleAt(0.5);
  const nearestPoint = (target: Point2D): Point2D => {
    let best = midpoint;
    let bestD = Infinity;
    for (const sp of samples) {
      const d = dist(sp, target);
      if (d < bestD) {
        bestD = d;
        best = sp;
      }
    }
    return best;
  };

  return {
    pathD: commands.join(' '),
    segments,
    midpoint,
    sampleAt,
    nearestPoint
  };
}
