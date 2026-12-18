/**
 * 簡易地図（map）向けの緯度経度パース・球面距離計算（Haversine）・等方投影ユーティリティ
 */

/** 地球の平均半径（km・WGS84） */
export const EARTH_RADIUS_KM = 6371.0088;

export interface GeoCoord {
  lat: number;
  lng: number;
}

/**
 * 全角数字・記号を半角へ正規化する
 */
function normalizeGeoText(raw: string): string {
  return raw
    .replace(/[０-９．－＋]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[、，]/g, ',')
    .replace(/^\s*[([（【]\s*/, '')
    .replace(/\s*[)\]）】]\s*$/, '')
    .trim();
}

/**
 * 単一の数値をパースする（精度維持・有限数チェック）
 */
export function parseGeoNumber(raw?: string): number | undefined {
  if (raw === undefined) return undefined;
  const s = normalizeGeoText(raw);
  if (s.length === 0) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Google マップのコピー形式（"35.014320939456766, 135.71771176519536"）や
 * 括弧付き "(35.68, 139.69)" / "[35.68, 139.69]" / 空白区切り "35.68 139.69" を
 * 精度を落とさずに { lat, lng } へパースする。
 */
export function parseLatLngString(raw?: string): GeoCoord | undefined {
  if (!raw) return undefined;
  const cleaned = normalizeGeoText(raw);
  if (cleaned.length === 0) return undefined;

  const parts = cleaned.includes(',')
    ? cleaned.split(',').map((s) => s.trim()).filter((s) => s.length > 0)
    : cleaned.split(/\s+/).filter((s) => s.length > 0);

  if (parts.length < 2) return undefined;
  const lat = Number(parts[0]);
  const lng = Number(parts[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  return { lat, lng };
}

/**
 * 2 地点間の大圏距離（km）を Haversine 公式で算出する
 */
export function computeGeoDistanceKm(
  a: GeoCoord,
  b: GeoCoord,
  radiusKm = EARTH_RADIUS_KM
): number {
  const toRad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toRad;
  const dLng = (b.lng - a.lng) * toRad;
  const lat1 = a.lat * toRad;
  const lat2 = b.lat * toRad;

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(Math.min(1, h)), Math.sqrt(Math.max(0, 1 - h)));
  return radiusKm * c;
}

/**
 * 計算距離（km）を読みやすい単位文字列へ整形する
 * - 1km 未満: "450m"
 * - 1〜10km 未満: "3.2km"
 * - 10〜100km 未満: "42.5km"（.0 は省略）
 * - 100km 以上: "400km"
 */
export function formatGeoDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '0m';
  if (km < 1) {
    return `${Math.round(km * 1000)}m`;
  }
  if (km < 10) {
    const rounded = Math.round(km * 10) / 10;
    return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}km`;
  }
  if (km < 100) {
    const rounded = Math.round(km * 10) / 10;
    return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}km`;
  }
  return `${Math.round(km)}km`;
}

export interface ProjectedGeoResult {
  centerLat: number;
  centerLng: number;
  pxPerKm: number;
  coords: Map<string, { x: number; y: number }>;
  scaleBarKm: number;
  scaleBarPx: number;
}

/**
 * 絶対位置を持つ地点群を基準緯度の cos 補正付き正距円筒図法で等方投影し、
 * 見やすいキャンバスサイズ（長辺 380〜560px 目安）の平面座標とスケールバーを算出する。
 */
export function projectGeoPoints(
  entries: Array<{ id: string; lat: number; lng: number }>,
  radiusKm = EARTH_RADIUS_KM
): ProjectedGeoResult {
  const coords = new Map<string, { x: number; y: number }>();
  if (entries.length === 0) {
    return { centerLat: 0, centerLng: 0, pxPerKm: 1, coords, scaleBarKm: 100, scaleBarPx: 100 };
  }

  const centerLat = entries.reduce((s, e) => s + e.lat, 0) / entries.length;
  const centerLng = entries.reduce((s, e) => s + e.lng, 0) / entries.length;

  if (entries.length === 1) {
    coords.set(entries[0].id, { x: 0, y: 0 });
    return { centerLat, centerLng, pxPerKm: 1, coords, scaleBarKm: 100, scaleBarPx: 100 };
  }

  // cos(centerLat) 補正により中緯度でも東西・南北の縮尺比 1:1 を厳密に保つ
  const clampedCenterLat = Math.max(-85.05, Math.min(85.05, centerLat));
  const cosLat = Math.cos((clampedCenterLat * Math.PI) / 180);
  const kmPerDegLat = (Math.PI / 180) * radiusKm;
  const kmPerDegLng = kmPerDegLat * cosLat;

  const kmPoints = entries.map((e) => ({
    id: e.id,
    xKm: (e.lng - centerLng) * kmPerDegLng,
    yKm: -(e.lat - centerLat) * kmPerDegLat // 北が上 (-Y)
  }));

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of kmPoints) {
    minX = Math.min(minX, p.xKm);
    maxX = Math.max(maxX, p.xKm);
    minY = Math.min(minY, p.yKm);
    maxY = Math.max(maxY, p.yKm);
  }

  const spanKm = Math.max(maxX - minX, maxY - minY);
  // 全点が同一座標でない限り、長辺がおおよそ 480px（極小スパンでも見やすく）になる等方スケールを算出
  const targetSpanPx = Math.min(580, Math.max(360, 260 + entries.length * 42));
  const pxPerKm = spanKm > 1e-6 ? targetSpanPx / spanKm : 1;

  for (const p of kmPoints) {
    coords.set(p.id, {
      x: p.xKm * pxPerKm,
      y: p.yKm * pxPerKm
    });
  }

  const { scaleBarKm, scaleBarPx } = computeScaleBar(pxPerKm);
  return { centerLat, centerLng, pxPerKm, coords, scaleBarKm, scaleBarPx };
}

/**
 * 現在の縮尺 pxPerKm から、65〜135px に収まるキリの良いスケールバー長を算出する
 */
export function computeScaleBar(pxPerKm: number): { scaleBarKm: number; scaleBarPx: number } {
  if (!Number.isFinite(pxPerKm) || pxPerKm <= 0) {
    return { scaleBarKm: 100, scaleBarPx: 100 };
  }
  const targetPx = 95;
  const rawKm = targetPx / pxPerKm;
  const exp = Math.floor(Math.log10(Math.max(1e-6, rawKm)));
  const base = Math.pow(10, exp);
  const candidates = [1, 2, 5, 10].map((m) => m * base);
  let bestKm = candidates[0];
  let bestDiff = Infinity;
  for (const c of candidates) {
    const px = c * pxPerKm;
    const diff = Math.abs(px - targetPx);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestKm = c;
    }
  }
  return {
    scaleBarKm: bestKm,
    scaleBarPx: bestKm * pxPerKm
  };
}
