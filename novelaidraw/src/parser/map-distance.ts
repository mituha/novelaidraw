/**
 * 簡易地図（map）向けの緩い距離パーサーおよびエッジ長換算ユーティリティ
 *
 * - 作中の自然な距離表記（例: "徒歩3日", "半日", "10km", "3里", "近い"）を
 *   徒歩換算時間（時間単位）へ正規化し、見やすいピクセル範囲へ対数圧縮する。
 * - 解釈できない文字列は undefined を返し、レイアウト側で既定長（160px）を用いる。
 */

export const MAP_DEFAULT_EDGE_LEN = 160;
export const MAP_MIN_EDGE_LEN = 105;
export const MAP_MAX_EDGE_LEN = 275;

/** 全角数字・記号を半角へ正規化 */
function normalizeDigits(input: string): string {
  return input
    .replace(/[０-９．]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[、,]/g, '')
    .trim();
}

/** 漢数字の簡易変換（一〜十・半など） */
function parseSimpleNumber(raw: string): number | undefined {
  const s = normalizeDigits(raw);
  const num = Number(s);
  if (Number.isFinite(num) && num > 0) return num;
  const kanjiMap: Record<string, number> = {
    '半': 0.5,
    '一': 1,
    '二': 2,
    '三': 3,
    '四': 4,
    '五': 5,
    '六': 6,
    '七': 7,
    '八': 8,
    '九': 9,
    '十': 10,
    '数': 3
  };
  if (kanjiMap[s] !== undefined) return kanjiMap[s];
  return undefined;
}

/**
 * 距離文字列を「徒歩換算時間（hours）」へ緩くパースする
 * - 1日 = 徒歩 8時間 ≒ 32km を基準とする
 * - 解釈不能な文字列は undefined を返す
 */
export function parseMapDistanceHours(raw?: string): number | undefined {
  if (!raw) return undefined;
  const text = normalizeDigits(raw).toLowerCase();
  if (text.length === 0) return undefined;

  // 定性表現
  if (/(すぐ近く|目と鼻の先|隣接|至近|目の前)/.test(text)) return 0.5;
  if (/(はるか遠く|非常に遠い|極めて遠い|遥か遠く)/.test(text)) return 72;
  if (/(やや遠い|少し遠い|中距離)/.test(text)) return 12;
  if (/(近い|近距離|近隣)/.test(text)) return 2;
  if (/(遠い|遠距離|遠方)/.test(text)) return 32;

  // 移動手段による速度倍率（徒歩 = 1.0）
  let speedFactor = 1.0;
  if (/(馬車|騎馬|馬で|馬|早馬)/.test(text)) {
    speedFactor = 2.5;
  } else if (/(船|帆船|海路|航路|フェリー)/.test(text)) {
    speedFactor = 2.0;
  } else if (/(鉄道|列車|電車|汽車)/.test(text)) {
    speedFactor = 10.0;
  } else if (/(車|自動車|バス)/.test(text)) {
    speedFactor = 8.0;
  }

  // 半日 / 半時間
  if (/半日/.test(text)) return 4 * speedFactor;
  if (/半時間/.test(text)) return 0.5 * speedFactor;

  // 週・日・時間・分
  const weekMatch = text.match(/(\d+(?:\.\d+)?|[一二三四五六七八九十数])\s*(?:週間|週|weeks?|w\b)/i);
  if (weekMatch) {
    const v = parseSimpleNumber(weekMatch[1]);
    if (v !== undefined) return v * 7 * 8 * speedFactor;
  }

  const dayMatch = text.match(/(\d+(?:\.\d+)?|[一二三四五六七八九十数半])\s*(?:日間?|泊|days?|d\b)/i);
  if (dayMatch) {
    const v = parseSimpleNumber(dayMatch[1]);
    if (v !== undefined) return v * 8 * speedFactor;
  }

  const hourMatch = text.match(/(\d+(?:\.\d+)?|[一二三四五六七八九十数半])\s*(?:時間|hours?|hrs?|h\b)/i);
  if (hourMatch) {
    const v = parseSimpleNumber(hourMatch[1]);
    if (v !== undefined) return v * speedFactor;
  }

  const minMatch = text.match(/(\d+(?:\.\d+)?|[一二三四五六七八九十数])\s*(?:分間?|mins?|m(?!i|e)\b)/i);
  if (minMatch && !/メートル/.test(text)) {
    const v = parseSimpleNumber(minMatch[1]);
    if (v !== undefined) return Math.max(0.1, (v / 60) * speedFactor);
  }

  // 物理距離（時速 4km 徒歩換算）
  const kmMatch = text.match(/(\d+(?:\.\d+)?|[一二三四五六七八九十数])\s*(?:km|キロメートル|キロ)/i);
  if (kmMatch) {
    const v = parseSimpleNumber(kmMatch[1]);
    if (v !== undefined) return v / 4;
  }

  const mileMatch = text.match(/(\d+(?:\.\d+)?|[一二三四五六七八九十数])\s*(?:miles?|mi\b|マイル)/i);
  if (mileMatch) {
    const v = parseSimpleNumber(mileMatch[1]);
    if (v !== undefined) return (v * 1.609) / 4;
  }

  const riMatch = text.match(/(\d+(?:\.\d+)?|[一二三四五六七八九十数半])\s*里/);
  if (riMatch) {
    const v = parseSimpleNumber(riMatch[1]);
    if (v !== undefined) return v; // 1里 ≒ 4km ≒ 徒歩1時間
  }

  const meterMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:m\b|メートル)/i);
  if (meterMatch) {
    const v = parseSimpleNumber(meterMatch[1]);
    if (v !== undefined) return Math.max(0.05, v / 4000);
  }

  return undefined;
}

/**
 * 距離文字列をグラフ配置用のピクセル目標長へ変換する
 * - 徒歩換算時間を対数圧縮し、極端な長短差でも見やすい範囲（105〜275px）へ収める
 */
export function resolveMapEdgeLength(distance?: string): number {
  const hours = parseMapDistanceHours(distance);
  if (hours === undefined) return MAP_DEFAULT_EDGE_LEN;
  // log10(hours + 1) で圧縮：0.5h→~112px, 4h(半日)→~137px, 8h(1日)→~154px, 24h(3日)→~184px, 72h(9日)→~216px
  const normalized = Math.log10(Math.max(0.1, hours) + 1);
  const px = 100 + normalized * 60;
  return Math.round(Math.max(MAP_MIN_EDGE_LEN, Math.min(MAP_MAX_EDGE_LEN, px)));
}
