import { describe, expect, it } from 'vitest';
import {
  CURATED_LUCIDE_ICON_NAMES,
  computeGeoDistanceKm,
  formatGeoDistanceKm,
  layout,
  parse,
  parseLatLngString,
  parseMapDistanceHours,
  render,
  resolveLucideIcon,
  resolveMapEdgeLength
} from '../index';

describe('簡易地図 (map) 機能', () => {
  it('緩い距離パーサー: 徒歩・馬車・km・里・定性表現・解釈不能文字列を正しく処理できる', () => {
    expect(parseMapDistanceHours('半日')).toBe(4);
    expect(parseMapDistanceHours('徒歩1日')).toBe(8);
    expect(parseMapDistanceHours('徒歩3日')).toBe(24);
    expect(parseMapDistanceHours('10km')).toBe(2.5);
    expect(parseMapDistanceHours('3里')).toBe(3);
    expect(parseMapDistanceHours('近い')).toBe(2);
    expect(parseMapDistanceHours('遠い')).toBe(32);
    expect(parseMapDistanceHours('謎の距離')).toBeUndefined();

    // 距離順に対数圧縮されたエッジ長が単調増加する
    const lenNear = resolveMapEdgeLength('近い');
    const lenHalf = resolveMapEdgeLength('半日');
    const len1d = resolveMapEdgeLength('徒歩1日');
    const len3d = resolveMapEdgeLength('徒歩3日');
    expect(lenNear).toBeLessThan(lenHalf);
    expect(lenHalf).toBeLessThan(len1d);
    expect(len1d).toBeLessThan(len3d);
    expect(resolveMapEdgeLength('解釈不能')).toBe(160);
  });

  it('Lucide アイコン解決: PascalCase / kebab-case / snake_case / 日本語 / 未収録フォールバック', () => {
    expect(CURATED_LUCIDE_ICON_NAMES.length).toBeGreaterThanOrEqual(60);
    expect(resolveLucideIcon('Crown').name).toBe('Crown');
    expect(resolveLucideIcon('graduation-cap').name).toBe('GraduationCap');
    expect(resolveLucideIcon('map_pin').name).toBe('MapPin');
    expect(resolveLucideIcon('Home').name).toBe('House');
    expect(resolveLucideIcon('港').name).toBe('Anchor');
    expect(resolveLucideIcon('default').name).toBe('MapPin');
    expect(resolveLucideIcon('NonExistentIconXyz').name).toBe('MapPin');
    expect(resolveLucideIcon(undefined).name).toBe('MapPin');
  });

  it('決定論的再現性: 同じ DSL から毎回バイト単位で同一の SVG が生成される', async () => {
    const dsl = `---
title: 王国北部
theme: sepia
---
map

capital "首都" [icon: Crown, role: "王都", size: large]
port "河口港" [icon: Anchor]
village "街道の村" [icon: Home]

group north "北部高原" [type: highland] {
  academy "魔法学園都市" [icon: GraduationCap]
  dungeon "旧ダンジョン" [icon: Castle]
  shrine "森の祠" [icon: TreePine]
}

capital -- village : road [dir: N, distance: "徒歩1日"]
village -- academy : road [dir: N, distance: "徒歩2日"]
academy -- dungeon : road [dir: E, distance: "徒歩1日"]
academy -- shrine : road [dir: W, distance: "半日"]
capital -- port : road [dir: S, distance: "徒歩2日"]
port -- village : river [label: "大河"]
note for dungeon "封印が解けかけている"
`;
    const svg1 = await render(dsl);
    const svg2 = await render(dsl);
    expect(svg1).toBe(svg2);
    expect(svg1).toContain('nd-map-place');
    expect(svg1).toContain('nd-map-area');
    expect(svg1).toContain('nd-route-road');
    expect(svg1).toContain('nd-route-river');
    expect(svg1).toContain('王国北部（距離はおおよそ）');
    expect(svg1).toContain('封印が解けかけている');
  });

  it('±45° 扇形方角バイアス: N/S/E/W の相対関係がおおよそ保たれる', async () => {
    const dsl = `map
center "王都" [icon: Crown]
north "北砦" [icon: Castle]
south "南港" [icon: Anchor]
east "東村" [icon: Home]
west "西森" [icon: Trees]

center -- north : road [dir: N, distance: "徒歩1日"]
center -- south : road [dir: S, distance: "徒歩1日"]
center -- east : road [dir: E, distance: "徒歩1日"]
center -- west : road [dir: W, distance: "徒歩1日"]
`;
    const ir = parse(dsl);
    const graph = await layout(ir);
    const byId = new Map(graph.map!.places.map((p) => [p.id, p]));
    const c = byId.get('center')!;
    const n = byId.get('north')!;
    const s = byId.get('south')!;
    const e = byId.get('east')!;
    const w = byId.get('west')!;

    expect(n.cy).toBeLessThan(c.cy);
    expect(s.cy).toBeGreaterThan(c.cy);
    expect(e.cx).toBeGreaterThan(c.cx);
    expect(w.cx).toBeLessThan(c.cx);
  });

  it('チェーン接続・独立 path（between/via/at）・独立エリア（空 group）・矢印・孤立地点・全テーマに対応', async () => {
    const dsl = `---
title: 辺境地図
theme: dark
compass: false
scale: "縮尺なし"
---
map

a "起点の街" [icon: Building2]
b "中継の宿" [icon: Signpost]
c "終点の砦" [icon: Castle]
iso "孤島の灯台" [icon: RadioTower]

group sea "東の海" [type: sea, dir: E]
group woods "迷いの森" [type: forest] {
  b
}

a -- b -- c : highway [label: "王道"]
a --> c : "急使ルート" [type: path]
path 大河 [type: river, between: "a, c"]
path 北部山脈 [type: mountain, at: N]
path 銀川 [type: river, via: "a, b, c"]
`;
    const ir = parse(dsl);
    expect(ir.kind).toBe('map');
    expect(ir.map!.showCompass).toBe(false);
    expect(ir.map!.scaleNote).toBe('縮尺なし');
    expect(ir.map!.featurePaths.length).toBe(3);

    const svgDark = await render(dsl);
    expect(svgDark).toContain('nd-route-highway');
    expect(svgDark).toContain('nd-route-river');
    expect(svgDark).toContain('nd-route-mountain');
    expect(svgDark).toContain('nd-terrain-sea');
    expect(svgDark).toContain('nd-terrain-forest');
    expect(svgDark).toContain('縮尺なし');
    expect(svgDark).not.toContain('nd-compass');

    const svgLight = await render(dsl, { theme: 'light' });
    expect(svgLight).toContain('nd-theme-light');
  });

  it('緯度経度パース・Haversine 距離計算・フォーマットが正確かつ高精度に動作する', () => {
    const p1 = parseLatLngString('35.014320939456766, 135.71771176519536');
    expect(p1).toEqual({ lat: 35.014320939456766, lng: 135.71771176519536 });
    expect(parseLatLngString('(-33.8688, 151.2093)')).toEqual({ lat: -33.8688, lng: 151.2093 });
    expect(parseLatLngString('40.7128 -74.0060')).toEqual({ lat: 40.7128, lng: -74.006 });
    expect(parseLatLngString('invalid')).toBeUndefined();

    // 東京駅 — 大阪駅: 約 396km
    const kmTokyoOsaka = computeGeoDistanceKm(
      { lat: 35.6812, lng: 139.7671 },
      { lat: 34.6937, lng: 135.5023 }
    );
    expect(kmTokyoOsaka).toBeGreaterThan(390);
    expect(kmTokyoOsaka).toBeLessThan(405);

    expect(formatGeoDistanceKm(0.45)).toBe('450m');
    expect(formatGeoDistanceKm(3.24)).toBe('3.2km');
    expect(formatGeoDistanceKm(42.0)).toBe('42km');
    expect(formatGeoDistanceKm(396.4)).toBe('396km');
  });

  it('絶対位置優先レイアウト・距離表示優先順位・ハイブリッド配置・SVG data-lat/data-lng 出力・再現性', async () => {
    const dsl = `---
title: 実在都市と相対拠点
theme: light
---
map

tokyo "東京" [icon: Crown, lat: 35.6812, lng: 139.7671]
osaka "大阪" [icon: Building2, latlng: "34.6937, 135.5023"]
sapporo "札幌" [icon: Snowflake, latitude: 43.0618, long: 141.3545]
fukuoka "福岡" [icon: Anchor, lat: 33.5902, longitude: 130.4017]
hideout "秘密拠点" [icon: Key]

tokyo -- osaka : highway
tokyo -- sapporo : sea [distance: "船2日"]
osaka -- fukuoka : road [distance: "徒歩10日", label: "西国街道"]
osaka -- hideout : path [dir: N, distance: "徒歩2日"]
`;
    const ir = parse(dsl);
    const graph = await layout(ir);
    const places = new Map(graph.map!.places.map((p) => [p.id, p]));

    const tokyo = places.get('tokyo')!;
    const osaka = places.get('osaka')!;
    const sapporo = places.get('sapporo')!;
    const fukuoka = places.get('fukuoka')!;
    const hideout = places.get('hideout')!;

    // 絶対位置の正確な東西南北関係が維持される
    expect(sapporo.cy).toBeLessThan(tokyo.cy);
    expect(sapporo.cx).toBeGreaterThan(tokyo.cx);
    expect(osaka.cx).toBeLessThan(tokyo.cx);
    expect(osaka.cy).toBeGreaterThan(tokyo.cy);
    expect(fukuoka.cx).toBeLessThan(osaka.cx);
    expect(fukuoka.cy).toBeGreaterThan(osaka.cy);
    // 相対地点も大阪の北側へ自然に配置される
    expect(hideout.cy).toBeLessThan(osaka.cy);

    // 距離表示の優先順位: label > distance > 計算距離
    const lines = graph.map!.lines;
    expect(lines[0].label).toBe('403km'); // 東京-大阪: 未指定のため Haversine 計算距離
    expect(lines[1].label).toBe('船2日'); // distance 指定
    expect(lines[2].label).toBe('西国街道'); // label が distance より優先

    // SVG に data-lat / data-lng / data-geo-* / スケールバーが出力され、完全再現性がある
    const svg1 = await render(dsl);
    const svg2 = await render(dsl);
    expect(svg1).toBe(svg2);
    expect(svg1).toContain('data-lat="35.6812" data-lng="139.7671"');
    expect(svg1).toContain('data-lat="34.6937" data-lng="135.5023"');
    expect(svg1).toContain('data-geo-px-per-km=');
    expect(svg1).toContain('nd-map-scalebar');
  });
});
