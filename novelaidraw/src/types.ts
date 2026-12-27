/**
 * サポートする描画テーマ
 */
export type DiagramTheme = 'light' | 'dark' | 'sepia';

/**
 * グラフのレイアウト展開方向
 */
export type DiagramDirection = 'DOWN' | 'RIGHT' | 'UP' | 'LEFT';

/**
 * 人物相関図のレイアウト方式 ('organic': 360°全方位配置 [既定], 'layered': 縦横階層配置)
 */
export type RelationLayoutMode = 'organic' | 'layered';

/**
 * ダイアグラム種別
 */
export type DiagramKind = 'relation' | 'family' | 'floor' | 'plot' | 'map' | 'panel' | 'radar';

/**
 * 均一パネル図のマス形状 ('hex': 六角形 [既定], 'square': 四角形格子)
 */
export type PanelShape = 'hex' | 'square';

/**
 * プロット図の表示モード ('swimlane': スイムレーン [既定], 'scene': シーン図)
 */
export type PlotViewMode = 'swimlane' | 'scene';

/**
 * プロット図のスイムレーン分類軸 ('who': 人物 [既定], 'where': 場所, 'thread': スレッド, 'flag': フラグ)
 */
export type PlotGroupBy = 'who' | 'where' | 'thread' | 'flag';

/**
 * プロット図の並び順 ('time': 時系列順 [既定], 'appearance': 出現順)
 */
export type PlotOrderMode = 'time' | 'appearance';

/**
 * 相関図の矢印演算子種別
 */
export type RelationArrowKind = '-->' | '==>' | '<-->' | '-.->' | '---';

/**
 * 家系図の婚姻結合線種別
 */
export type MarriageKind = '===' | '=.=';

/**
 * 家系図の親子関係線種別
 */
export type ParentChildKind = '->' | '-.->';

/**
 * 室内9方位ゾーン（間取り図用）
 */
export type CompassPosition = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW' | 'C';

/**
 * 上下左右の4方位（壁・直交接続方向用）
 */
export type CardinalDirection = 'N' | 'S' | 'E' | 'W';

/**
 * 間取り図の16方位（接続方向・円形部屋スロット用）
 */
export type FloorDirection =
  | 'N'
  | 'NNE'
  | 'NE'
  | 'ENE'
  | 'E'
  | 'ESE'
  | 'SE'
  | 'SSE'
  | 'S'
  | 'SSW'
  | 'SW'
  | 'WSW'
  | 'W'
  | 'WNW'
  | 'NW'
  | 'NNW';

/**
 * 間取り図の複数部屋・空き弧における配置揃えモード
 * ('center': 中央詰め [既定], 'start': 始端/左/上詰め, 'end': 終端/右/下詰め, 'even': 均等分散)
 */
export type FloorAlignMode = 'center' | 'start' | 'end' | 'even';

/**
 * 間取り図の建築廊下（離れた部屋間の配線）の経路形状
 * ('auto': 自動 [直線/直角折れ], 'straight': 直線, 'ortho': 直角折れ, 'curved': 洞窟風ベジェカーブ)
 */
export type FloorCorridorRoute = 'auto' | 'straight' | 'ortho' | 'curved';

/**
 * 間取り図のドア・通路種別
 */
export type FloorDoorKind = 'door' | 'sliding' | 'double' | 'secret' | 'opening' | 'wall';

/**
 * 間取り図の階段昇降方向 ('up': 上り U↑, 'down': 下り D↓)
 */
export type FloorStairFlow = 'up' | 'down';

/**
 * 間取り図の家具・設備・ミステリー記号種別
 */
export type FloorItemShape =
  | 'rect'
  | 'rounded'
  | 'circle'
  | 'diamond'
  | 'mark'
  | 'stairs'
  | 'stairs-u'
  | 'stairs-l'
  | 'spiral'
  | 'toilet'
  | 'bath'
  | 'sink'
  | 'kitchen'
  | 'washer'
  | 'bed'
  | 'closet'
  | 'body'
  | 'caution'
  | 'evidence'
  | 'blood'
  | 'camera'
  | 'footprint';

/**
 * フロントマターおよびレンダリング設定
 */
export interface DiagramMetadata {
  /** 図種（フロントマター type / kind / 図種 / タイプ 指定時） */
  type?: DiagramKind;
  title?: string;
  theme?: DiagramTheme;
  direction?: DiagramDirection;
  layout?: RelationLayoutMode;
  view?: PlotViewMode;
  groupBy?: PlotGroupBy;
  order?: PlotOrderMode;
  padding?: number;
  /** 間取り図の方位コンパス表示設定 ('auto': 東西南北表記使用時のみ表示 [既定], true: 強制表示, false: 非表示) */
  compass?: 'auto' | boolean;
  /** 間取り図の配置揃えモード ('center' | 'start' | 'end' | 'even') */
  align?: FloorAlignMode;
  /** 間取り図の既定廊下距離（数値グリッド単位または "短い"/"長い"/"20m" 等、省略時は 0 = 密着） */
  distance?: string;
  /** 間取り図の既定廊下形状 ('auto' | 'straight' | 'ortho' | 'curved') */
  route?: FloorCorridorRoute;
  /** 簡易地図の縮尺・距離注記（例: "距離はおおよそ"） */
  scale?: string;
  /** 簡易地図の惑星半径（km・省略時は地球半径 6371.0088 km） */
  radius?: number;
  /** 均一パネル図のマス形状 ('hex' | 'square') */
  shape?: PanelShape;
  /** 均一パネル図の空白グリッド表示可否（既定 true） */
  grid?: boolean;
  /** 均一パネル図の盤面サイズ（Hex: リング数 "3" / Square: "5x5" 等） */
  size?: string;
  /** レーダーチャート簡易記法の暗黙系列名（name / 名前） */
  name?: string;
  /** レーダーチャート簡易記法の暗黙系列色（color / 色） */
  color?: string;
  /** レーダーチャートの全体最小値（min / 最小） */
  min?: number;
  /** レーダーチャートの全体最大値（max / 最大） */
  max?: number;
  /** レーダーチャートの目盛り段数（ticks / 目盛り / 段数、既定 5） */
  ticks?: number;
}

/**
 * 人物ノードの中間表現 (IR)
 */
export interface PersonNodeIR {
  id: string;
  name: string;
  /** ルビ・傍点等を除いた文法的識別のための正規化名 */
  canonicalName?: string;
  /** 別呼称・略称（エイリアス）の配列 */
  aliases?: string[];
  ruby?: string;
  role?: string;
  color?: string;
  status?: string;
  groupId?: string;
  /** 間取り図で所属する部屋 ID */
  roomId?: string;
  /** 間取り図での室内配置方位 */
  at?: CompassPosition;
  /** 間取り図で他要素との重ね描きを許容するか */
  overlap?: boolean;
  /** 間取り図での描画前後順（大きいほど手前） */
  z?: number;
  attributes: Record<string, string>;
}

/**
 * グループ（勢力・所属組織）の中間表現 (IR)
 */
export interface GroupNodeIR {
  id: string;
  label: string;
  /** 別呼称・略称（エイリアス）の配列 */
  aliases?: string[];
  color?: string;
  nodeIds: string[];
}

/**
 * 人物相関図・動線エッジの中間表現 (IR)
 */
export interface RelationEdgeIR {
  id: string;
  from: string;
  to: string;
  arrow: RelationArrowKind;
  label?: string;
  type?: string;
  color?: string;
  attributes: Record<string, string>;
}

/**
 * 家系図の婚姻・親子結合ユニットの中間表現 (IR)
 */
export interface FamilyUnionIR {
  id: string;
  partners: string[];
  marriageKind?: MarriageKind;
  childKind?: ParentChildKind;
  children: string[];
}

/**
 * 間取り図の窓の中間表現 (IR)
 */
export interface FloorWindowIR {
  id: string;
  roomId: string;
  label?: string;
  aliases?: string[];
  wall: FloorDirection;
  /** ユーザーが wall / at を明示指定したかどうか（円形部屋の円周スロット配置判定用） */
  explicitWall?: boolean;
  status?: string;
  attributes: Record<string, string>;
}

/**
 * 間取り図の外向き出入口（外部ドア・玄関等）の中間表現 (IR)
 */
export interface FloorExteriorDoorIR {
  id: string;
  roomId: string;
  label?: string;
  aliases?: string[];
  wall: FloorDirection;
  /** ユーザーが wall / at を明示指定したかどうか */
  explicitWall?: boolean;
  kind: FloorDoorKind;
  open?: string;
  status?: string;
  attributes: Record<string, string>;
}

/**
 * 間取り図の部屋形状種別
 */
export type FloorRoomShape = 'rect' | 'circle' | 'stairs' | 'stairs-u' | 'stairs-l' | 'spiral';

/**
 * 間取り図の家具・任意図形の中間表現 (IR)
 */
export interface FloorItemIR {
  id: string;
  roomId: string;
  label: string;
  aliases?: string[];
  shape: FloorItemShape;
  at?: CompassPosition;
  /** アイテムの向き（階段・トイレ・風呂・監視カメラ・足跡等） */
  dir?: CompassPosition;
  /** 階段の昇降方向 ('up' | 'down') */
  flow?: FloorStairFlow;
  /** 他要素との重ね描きを許容するか */
  overlap?: boolean;
  /** 描画前後順（大きいほど手前、既定 0） */
  z?: number;
  color?: string;
  attributes: Record<string, string>;
}

/**
 * 間取り図の部屋の中間表現 (IR)
 */
export interface FloorRoomIR {
  id: string;
  label: string;
  aliases?: string[];
  gridW: number;
  gridH: number;
  shape?: FloorRoomShape;
  /** 階段部屋等の向き */
  dir?: CardinalDirection;
  /** 階段部屋の昇降方向 ('up' | 'down') */
  flow?: FloorStairFlow;
  /** 部屋単位の接続配置揃え上書き ('center' | 'start' | 'end' | 'even') */
  align?: FloorAlignMode;
  color?: string;
  windows: FloorWindowIR[];
  doors?: FloorExteriorDoorIR[];
  items: FloorItemIR[];
  personIds: string[];
  attributes: Record<string, string>;
}

/**
 * 間取り図の部屋間接続（ドア・通路）の中間表現 (IR)
 */
export interface FloorConnectionIR {
  id: string;
  from: string;
  to: string;
  kind: FloorDoorKind;
  dir?: FloorDirection;
  /** 部屋間の廊下距離指定（グリッド単位数値または定性／物理距離、省略時はフロントマター既定または 0） */
  distance?: string;
  /** 廊下の経路形状指定 ('auto' | 'straight' | 'ortho' | 'curved') */
  route?: FloorCorridorRoute;
  open?: string;
  status?: string;
  label?: string;
  attributes: Record<string, string>;
}

/**
 * 全ダイアグラム共通の吹き出し・注釈の中間表現 (IR)
 */
export interface NoteIR {
  id: string;
  targetId?: string;
  roomId?: string;
  text: string;
  at?: CompassPosition;
  color?: string;
  attributes: Record<string, string>;
}

/**
 * プロット図の時間粒度
 */
export type PlotTimeGranularity =
  | 'year'
  | 'season'
  | 'month'
  | 'day'
  | 'period'
  | 'datetime'
  | 'relative-week'
  | 'relative-day'
  | 'relative-time'
  | 'time-only'
  | 'label';

/**
 * プロット図の時間カレンダー系
 */
export type PlotTimeCalendar =
  | 'gregorian'
  | 'month-day'
  | 'relative'
  | 'time-only'
  | 'custom';

/**
 * プロット図の時間表現を構造化分解したパーツ（将来の差分表示・部分比較用）
 */
export interface PlotTimeParts {
  /** 相対日・相対週・独自暦プレフィックス（例: "Day1", "Week2"） */
  eraOrRelative?: string;
  /** 西暦年 */
  year?: number;
  /** 季節（原文保持。例: "春", "夏", "秋", "冬"） */
  season?: string;
  /** 月 (1-12) */
  month?: number;
  /** 日 (1-31) */
  day?: number;
  /** 年月日が揃った実日付の曜日（'日'〜'土'） */
  weekday?: string;
  /** 時間帯（原文保持。例: "朝", "昼", "夕方", "夜", "深夜"） */
  period?: string;
  /** 時 (0-24) */
  hour?: number;
  /** 分 (0-59) */
  minute?: number;
  /** 上記以外の任意補助ラベル（例: "放課後", "上旬"） */
  subLabel?: string;
  /** 元の年月日区切り文字 ('/' | '-' | '年') */
  dateSep?: '/' | '-' | '年';
  yearText?: string;
  monthText?: string;
  dayText?: string;
  timeText?: string;
}

/**
 * プロット図の単一時点／粒度区間
 */
export interface PlotTimePoint {
  raw: string;
  granularity: PlotTimeGranularity;
  calendar: PlotTimeCalendar;
  startValue?: number;
  endValue?: number;
  /** 年月日が揃った実日付のときのみ算出される曜日（'日'〜'土'） */
  weekday?: string;
  /** 曜日自動追記済みの表示ラベル */
  displayLabel: string;
  /** 子要素の時刻・時間帯のみ指定へ引き継ぐ日付/Day プレフィックス */
  datePrefix?: string;
  /** 実在しない日付（例: 2026/02/30）を検出した場合 true */
  isInvalidDate?: boolean;
  /** 年・月・日・季節・時間帯・時・分・補助ラベルへ分解した構造化パーツ */
  parts?: PlotTimeParts;
}

/**
 * プロット図の時間指定（単一時点または開始〜終了区間）
 */
export interface PlotTimeRange {
  raw: string;
  start: PlotTimePoint;
  end?: PlotTimePoint;
  displayLabel: string;
}

/**
 * プロット図のエンティティ定義（人物・フラグ・スレッド・場所）
 */
export interface PlotEntityIR {
  id: string;
  kind: 'who' | 'flag' | 'thread' | 'where';
  name: string;
  canonicalName: string;
  aliases: string[];
  ruby?: string;
  role?: string;
  color?: string;
  attributes?: Record<string, string>;
}

/**
 * プロット図のシーン定義（継承デフォルトのまとまり）
 */
export interface PlotSceneIR {
  id: string;
  name: string;
  when?: PlotTimeRange;
  who: string[];
  where: string[];
  thread: string[];
  flag: string[];
  why?: string;
  how?: string;
  line: number;
  orderIndex: number;
  /** 明示的な scene 宣言ではなく、時刻・場所・人物の近さから自動生成された候補かどうか */
  isAuto?: boolean;
}

/**
 * プロット図の入力断片（マージ前）
 */
export interface PlotFragmentIR {
  id: string;
  eventKey?: string;
  sceneId?: string;
  when?: PlotTimeRange;
  who: string[];
  where: string[];
  what?: string;
  why?: string;
  how?: string;
  thread: string[];
  flag: string[];
  line: number;
  orderIndex: number;
}

/**
 * プロット図の矛盾・アリバイ警告情報
 */
export interface PlotWarning {
  kind: 'time-conflict' | 'where-conflict' | 'alibi-conflict' | 'invalid-date' | 'isolated-scene';
  message: string;
  eventIds: string[];
  lines: number[];
}

/**
 * マージ済みのプロットイベント
 */
export interface MergedPlotEvent {
  id: string;
  eventKey?: string;
  sceneIds: string[];
  when?: PlotTimeRange;
  conflictingWhens: PlotTimeRange[];
  who: string[];
  where: string[];
  whats: string[];
  whys: string[];
  hows: string[];
  threads: string[];
  flags: string[];
  lines: number[];
  orderIndex: number;
  hasConflict: boolean;
  warningMessages: string[];
}

/**
 * プロット図専用の中間表現 (Plot IR)
 */
export interface PlotIR {
  entities: PlotEntityIR[];
  /** キーワード省略で事前定義され、マージ時に参照文脈から種別確定する保留エンティティ */
  pendingEntities?: Array<Omit<PlotEntityIR, 'kind'>>;
  scenes: PlotSceneIR[];
  fragments: PlotFragmentIR[];
  threadAssignments: Array<{ threadId: string; eventKey: string; line: number }>;
  mergedEvents: MergedPlotEvent[];
  warnings: PlotWarning[];
}

/**
 * パーサーが出力するグラフ中間表現 (Graph IR)
 */
export interface GraphIR {
  kind: DiagramKind;
  metadata: DiagramMetadata;
  nodes: PersonNodeIR[];
  groups: GroupNodeIR[];
  edges: RelationEdgeIR[];
  unions: FamilyUnionIR[];
  rooms: FloorRoomIR[];
  connections: FloorConnectionIR[];
  notes: NoteIR[];
  plot?: PlotIR;
  map?: MapIR;
  panel?: PanelIR;
  radar?: RadarIR;
  /** 間取り図・簡易地図で方位コンパスを描画するかどうか */
  showCompass?: boolean;
}

/**
 * 均一パネル図の項目（パネルマス）中間表現 (IR)
 */
export interface PanelNodeIR {
  id: string;
  name: string;
  canonicalName?: string;
  aliases?: string[];
  /** 明示座標（Hex: [ring, slot] / Square: [x, y]） */
  at?: [number, number];
  icon?: string;
  role?: string;
  status?: string;
  color?: string;
  groupId?: string;
  attributes: Record<string, string>;
}

/**
 * 均一パネル図の依存関係・接続エッジ中間表現 (IR)
 */
export interface PanelEdgeIR {
  id: string;
  from: string;
  to: string;
  arrow: RelationArrowKind | '--';
  label?: string;
  color?: string;
  attributes: Record<string, string>;
}

/**
 * 均一パネル図のグループ（系統色分け用）中間表現 (IR)
 */
export interface PanelGroupIR {
  id: string;
  label: string;
  color?: string;
  nodeIds: string[];
}

/**
 * 均一パネル図専用の中間表現 (Panel IR)
 */
export interface PanelIR {
  shape: PanelShape;
  showGrid: boolean;
  /** 明示盤面サイズ（Hex: リング数 / Square: [cols, rows]） */
  hexRings?: number;
  squareCols?: number;
  squareRows?: number;
  nodes: PanelNodeIR[];
  edges: PanelEdgeIR[];
  groups: PanelGroupIR[];
}

/**
 * レーダーチャートの各軸項目の中間表現 (IR)
 */
export interface RadarAxisIR {
  id: string;
  label: string;
  canonicalLabel: string;
  value: number;
  icon?: string;
  attributes: Record<string, string>;
}

/**
 * レーダーチャートの系列（グループ）の中間表現 (IR)
 */
export interface RadarSeriesIR {
  id: string;
  name?: string;
  canonicalName?: string;
  aliases?: string[];
  color?: string;
  icon?: string;
  role?: string;
  axes: RadarAxisIR[];
  attributes: Record<string, string>;
}

/**
 * レーダーチャート専用の中間表現 (Radar IR)
 */
export interface RadarIR {
  /** 系列配列（初期範囲では先頭 1 系列を描画、将来の複数系列重ね表示に対応） */
  series: RadarSeriesIR[];
  /** 明示指定の全体最小値（省略時はレイアウト層で自動決定） */
  min?: number;
  /** 明示指定の全体最大値（省略時はレイアウト層で自動決定） */
  max?: number;
  /** 多角形グリッドの同心段数（既定 5） */
  ticks: number;
}

/**
 * 簡易地図の線状要素（経路・川・国境・山脈等）の種別
 */
export type MapRouteKind =
  | 'road'
  | 'highway'
  | 'path'
  | 'river'
  | 'sea'
  | 'border'
  | 'mountain'
  | 'coast';

/**
 * 簡易地図の面要素（地形・領土）の種別
 */
export type MapAreaTerrain =
  | 'default'
  | 'forest'
  | 'mountain'
  | 'highland'
  | 'lake'
  | 'sea'
  | 'desert'
  | 'plain'
  | 'island'
  | 'territory';

/**
 * 簡易地図の地点（ランドマーク）サイズ・重要度
 */
export type MapPlaceSize = 'small' | 'medium' | 'large';

/**
 * 簡易地図の地点（ランドマーク）中間表現 (IR)
 */
export interface MapPlaceIR {
  id: string;
  name: string;
  canonicalName?: string;
  aliases?: string[];
  icon?: string;
  role?: string;
  size: MapPlaceSize;
  color?: string;
  /** 絶対位置の緯度（省略可・高精度維持） */
  lat?: number;
  /** 絶対位置の経度（省略可・高精度維持） */
  lng?: number;
  areaIds: string[];
  attributes: Record<string, string>;
}

/**
 * 簡易地図の面要素（エリア・地形・領土）中間表現 (IR)
 */
export interface MapAreaIR {
  id: string;
  label: string;
  aliases?: string[];
  terrain: MapAreaTerrain;
  color?: string;
  dir?: CompassPosition;
  placeIds: string[];
  attributes: Record<string, string>;
}

/**
 * 簡易地図のランドマーク間経路（2地点またはチェーン連続経路）中間表現 (IR)
 */
export interface MapRouteIR {
  id: string;
  /** 経由する地点 ID 列（2地点以上） */
  nodes: string[];
  kind: MapRouteKind;
  directed?: boolean;
  arrow?: RelationArrowKind;
  dir?: CompassPosition;
  distance?: string;
  label?: string;
  color?: string;
  attributes: Record<string, string>;
}

/**
 * 簡易地図の始点・終点を持たない独立線状要素（隙間を縫う川・国境・山脈・海岸線等）
 */
export interface MapFeaturePathIR {
  id: string;
  label?: string;
  kind: MapRouteKind;
  /** 2地点・2エリアの間を直交方向に縫う */
  between?: [string, string];
  /** 指定地点・エリアの脇をオフセットしつつ縫う */
  via?: string[];
  /** 地図外縁の該当方角に沿って走る */
  at?: CardinalDirection;
  /** 流れ・走行方向のヒント */
  dir?: CompassPosition;
  color?: string;
  attributes: Record<string, string>;
}

/**
 * 簡易地図専用の中間表現 (Map IR)
 */
export interface MapIR {
  places: MapPlaceIR[];
  areas: MapAreaIR[];
  routes: MapRouteIR[];
  featurePaths: MapFeaturePathIR[];
  showCompass: boolean;
  scaleNote?: string;
  /** 距離計算・投影に使用する惑星半径（km・既定は地球 6371.0088 km） */
  planetRadiusKm?: number;
}

/**
 * parse / validate 関数のオプション
 */
export interface ParseOptions {
  /** 図種の上位オーバーライド（フロントマター・本文先頭キーワード行より優先） */
  type?: DiagramKind;
  /** 相関図等で定義済みの人物情報（ID・別名・ルビ・色）をプロット図へ流用する */
  sharedEntities?: PersonNodeIR[];
}

/**
 * render / layout 関数のオプション
 */
export interface RenderOptions {
  /** 図種の上位オーバーライド（フロントマター・本文先頭キーワード行より優先） */
  type?: DiagramKind;
  theme?: DiagramTheme;
  direction?: DiagramDirection;
  layout?: RelationLayoutMode;
  view?: PlotViewMode;
  groupBy?: PlotGroupBy;
  order?: PlotOrderMode;
  /** 相関図等で定義済みの人物情報（ID・別名・ルビ・色）をプロット図へ流用する */
  sharedEntities?: PersonNodeIR[];
  title?: string;
  padding?: number;
  /** 文法エラー発生時の挙動 ('throw': 例外送出 [既定], 'svg': エラー表示用SVGを返却) */
  errorMode?: 'throw' | 'svg';
}

/**
 * 構文エラー・フロントマターエラー等の構造化診断情報
 */
export interface NovelaidrawDiagnostic {
  /** エラー種別 */
  kind: 'frontmatter' | 'lexer' | 'parser' | 'semantic';
  /** 1始まりの行番号（フロントマターを含む入力全体での行番号） */
  line: number;
  /** 1始まりの列番号 */
  column: number;
  /** 終了列番号 */
  endColumn?: number;
  /** エラーが発生した行の原文テキスト */
  lineText: string;
  /** 小説執筆者向けの分かりやすい日本語エラーメッセージ */
  message: string;
  /** 修正方法のヒント */
  hint?: string;
  /** パーサー内部の元メッセージ（デバッグ用） */
  rawMessage?: string;
}

/**
 * renderResult() の戻り値（例外を投げずに SVG と診断情報を両方返す）
 */
export interface RenderResult {
  /** 正常なダイアグラム SVG、またはエラー表示用 SVG */
  svg: string;
  /** エラーが発生したかどうか */
  hasError: boolean;
  /** 構造化診断情報の配列（正常時は空配列） */
  diagnostics: NovelaidrawDiagnostic[];
  /** プロット図の矛盾・アリバイ等の非致命的警告 */
  warnings?: PlotWarning[];
}

/**
 * 座標が確定した2Dポイント
 */
export interface Point2D {
  x: number;
  y: number;
}

/**
 * レイアウト後のラベル位置情報
 */
export interface PositionedLabel {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * レイアウト後の人物カード・人物ピン情報
 */
export interface PositionedPersonNode {
  id: string;
  node: PersonNodeIR;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * レイアウト後のグループ枠情報
 */
export interface PositionedGroup {
  id: string;
  group: GroupNodeIR;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * レイアウト後の家系図婚姻結合ノード情報
 */
export interface PositionedUnionNode {
  id: string;
  union: FamilyUnionIR;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * レイアウト後の部屋情報（間取り図用）
 */
export interface PositionedRoom {
  id: string;
  room: FloorRoomIR;
  x: number;
  y: number;
  width: number;
  height: number;
  /** 部屋形状 ('rect' [既定] | 'circle') */
  shape?: FloorRoomShape;
  /** 円形部屋または回転部屋の中心X */
  cx?: number;
  /** 円形部屋または回転部屋の中心Y */
  cy?: number;
  /** 円形部屋の半径 (px) */
  radius?: number;
  /** 放射状配置された矩形部屋の回転角 (度、時計回り。既定 0) */
  rotationDeg?: number;
  /** 回転部屋の元矩形幅（rotationDeg !== 0 のときに描画で使用） */
  localWidth?: number;
  /** 回転部屋の元矩形高さ（rotationDeg !== 0 のときに描画で使用） */
  localHeight?: number;
}

/**
 * レイアウト後の窓情報（間取り図用）
 */
export interface PositionedFloorWindow {
  id: string;
  window: FloorWindowIR;
  x: number;
  y: number;
  length: number;
  wall: CardinalDirection;
  /** 任意角度壁上の窓用：中心座標・壁接線角・外側法線角（度） */
  cx?: number;
  cy?: number;
  angleDeg?: number;
  outwardAngleDeg?: number;
}

/**
 * レイアウト後のドア情報（間取り図用）
 */
export interface PositionedFloorDoor {
  id: string;
  connection: FloorConnectionIR;
  /** 壁の中点座標 */
  x: number;
  y: number;
  /** 開口幅 (px) */
  width: number;
  /** 壁の向き ('H': 水平壁＝上下部屋間, 'V': 垂直壁＝左右部屋間) */
  orientation: 'H' | 'V';
  /** 開く先の方角 ('N' | 'S' | 'E' | 'W') */
  swingDir: CardinalDirection;
  /** 蝶番の位置 ('start' | 'end') */
  hingeSide: 'start' | 'end';
  /** 任意角度壁上のドア用：壁の接線角度（度） */
  angleDeg?: number;
  /** 任意角度壁上のドア用：開く方向の法線角度（度） */
  swingAngleDeg?: number;
  /** ラベルの配置ボックス (衝突回避済み) */
  labelBox?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
}

/**
 * レイアウト後の家具・任意図形情報（間取り図用）
 */
export interface PositionedFloorItem {
  id: string;
  item: FloorItemIR;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * レイアウト後の建築廊下情報（離れた部屋同士を結ぶ二重壁＋床塗り通路）
 */
export interface PositionedFloorCorridor {
  id: string;
  connection: FloorConnectionIR;
  /** 廊下中心線の点列（直線: 2点、L字: 3点、コの字: 4点、カーブ: 制御点列） */
  points: Point2D[];
  /** 廊下幅 (px、既定 34) */
  width: number;
  /** 洞窟風の滑らかなベジェカーブ描画を使うか */
  curved?: boolean;
}

/**
 * レイアウト後の吹き出し・注釈情報（全ダイアグラム共通）
 */
export interface PositionedNote {
  id: string;
  note: NoteIR;
  x: number;
  y: number;
  width: number;
  height: number;
  anchor?: Point2D;
}

/**
 * レイアウト後のエッジ種別
 */
export type PositionedEdgeRole = 'relation' | 'marriage' | 'parent-child';

/**
 * レイアウト後のエッジ情報
 */
export interface PositionedEdge {
  id: string;
  role: PositionedEdgeRole;
  from: string;
  to: string;
  arrow?: RelationArrowKind;
  marriageKind?: MarriageKind;
  childKind?: ParentChildKind;
  edgeType?: string;
  color?: string;
  points: Point2D[];
  label?: PositionedLabel;
  /** 相関図エッジの曲線描画モード */
  curveStyle?: 'layered' | 'organic';
  /** 法線方向の中間膨らみオフセット量 (px) */
  arcOffset?: number;
  /** arcOffset の向きを決定する単位法線ベクトル */
  refNormal?: Point2D;
  /** レイアウト層でラベルの衝突回避位置を確定済みかどうか */
  labelPlaced?: boolean;
}

/**
 * レイアウト後のプロット図時間軸スロット
 */
export interface PositionedPlotSlot {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * レイアウト後のプロット図レーン（人物・フラグ・場所・スレッド）
 */
export interface PositionedPlotLane {
  id: string;
  kind: 'who' | 'flag' | 'thread' | 'where';
  label: string;
  color?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * レイアウト後のプロット図シーン背景枠
 */
export interface PositionedPlotSceneBand {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * レイアウト後のプロット図イベントカード
 */
export interface PositionedPlotEventCard {
  id: string;
  eventId: string;
  laneId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  extraLines: string[];
  timeLabel?: string;
  whereLabels: string[];
  eventKey?: string;
  threadLabels: string[];
  flagLabels: string[];
  accentColor?: string;
  hasConflict: boolean;
  warningMessages: string[];
}

/**
 * 同一イベントが複数レーンに跨る場合の接続線
 */
export interface PositionedPlotConnector {
  eventId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color?: string;
  hasConflict: boolean;
}

/**
 * シーン図内の参加要素（人物・フラグ）ピル
 */
export interface PositionedPlotSceneParticipant {
  entityId: string;
  kind: 'who' | 'flag';
  label: string;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * シーン図のシーンカード（核ノード）
 */
export interface PositionedPlotSceneNode {
  sceneId: string;
  name: string;
  isAuto: boolean;
  /** 共有要素でも時間フォールバックでも他シーンと接続できなかった孤立シーン */
  isIsolated?: boolean;
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  timeLabel?: string;
  whereLabels: string[];
  threadLabels: string[];
  events: Array<{
    eventId: string;
    title: string;
    timeLabel?: string;
    eventKey?: string;
    hasConflict: boolean;
  }>;
  participants: PositionedPlotSceneParticipant[];
  hasConflict: boolean;
  accentColor?: string;
}

/**
 * シーン図で同一人物・フラグ・時間経過をシーン間で結ぶ有向接続線
 */
export interface PositionedPlotSceneLink {
  entityId: string;
  kind: 'who' | 'flag' | 'time';
  label: string;
  color: string;
  fromSceneId: string;
  toSceneId: string;
  pathD: string;
  /** 終端の矢印先端位置と進行角度（ラジアン） */
  arrowEnd?: { x: number; y: number; angle: number };
  /** 同時間帯別場所などの矛盾リンクかどうか */
  isConflict?: boolean;
  labelX: number;
  labelY: number;
  labelWidth: number;
  labelHeight: number;
}

/**
 * シーン図（view: 'scene'）専用のレイアウト済みグラフ
 */
export interface PositionedPlotSceneGraph {
  scenes: PositionedPlotSceneNode[];
  links: PositionedPlotSceneLink[];
}

/**
 * レイアウト確定済みのプロット図データ
 */
export interface PositionedPlot {
  view: PlotViewMode;
  groupBy: PlotGroupBy;
  order: PlotOrderMode;
  orientation: 'horizontal' | 'vertical';
  headerRect: { x: number; y: number; width: number; height: number };
  slots: PositionedPlotSlot[];
  lanes: PositionedPlotLane[];
  sceneBands: PositionedPlotSceneBand[];
  cards: PositionedPlotEventCard[];
  connectors: PositionedPlotConnector[];
  sceneGraph?: PositionedPlotSceneGraph;
  warnings: PlotWarning[];
  warningBox?: { x: number; y: number; width: number; height: number; lines: string[] };
}

/**
 * レイアウト確定済みの簡易地図の地点
 */
export interface PositionedMapPlace {
  id: string;
  place: MapPlaceIR;
  /** マーカー円の中心 X */
  cx: number;
  /** マーカー円の中心 Y */
  cy: number;
  /** マーカー半径 */
  radius: number;
  /** ラベル含む全体バウンディングボックス */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * レイアウト確定済みの簡易地図の面要素
 */
export interface PositionedMapArea {
  id: string;
  area: MapAreaIR;
  pathD: string;
  labelX: number;
  labelY: number;
  cx: number;
  cy: number;
  /** 地形シンボル散布座標 */
  stamps: Array<{ x: number; y: number; scale: number }>;
}

/**
 * レイアウト確定済みの簡易地図の線状要素（経路・独立 path 共通）
 */
export interface PositionedMapLine {
  id: string;
  kind: MapRouteKind;
  pathD: string;
  directed?: boolean;
  arrow?: RelationArrowKind;
  arrowEnd?: { x: number; y: number; angle: number };
  label?: string;
  labelX: number;
  labelY: number;
  color?: string;
  /** 独立 path 要素かどうか */
  isFeaturePath?: boolean;
  /** 山脈記号列描画用のサンプリング点列 */
  samplePoints?: Point2D[];
}

/**
 * レイアウト確定済みの簡易地図データ
 */
export interface PositionedMap {
  places: PositionedMapPlace[];
  areas: PositionedMapArea[];
  lines: PositionedMapLine[];
  showCompass: boolean;
  scaleNote?: string;
  /** 絶対位置指定（緯度経度）が存在する場合の投影・スケールバー情報 */
  geoMeta?: {
    centerLat: number;
    centerLng: number;
    pxPerKm: number;
    scaleBarKm?: number;
    scaleBarPx?: number;
  };
}

/**
 * レイアウト確定済みの均一パネル図セル（項目あり／空白グリッド共通）
 */
export interface PositionedPanelCell {
  /** 項目がある場合は PanelNodeIR、空白グリッドマスの場合は undefined */
  node?: PanelNodeIR;
  /** Hex: 軸座標 [q, r]、Square: 格子座標 [x, y] */
  coord: [number, number];
  /** Hex: リング番号（中心 0）、Square: 中心からのマンハッタン距離 */
  ring: number;
  /** Hex: 時計盤スロット番号（中心 0）、Square: y 座標 */
  slot: number;
  cx: number;
  cy: number;
  /** 描画用ポリゴン頂点（Hex: 6頂点、Square: 4頂点） */
  points: Point2D[];
  /** 決定済み背景色（個別 color > グループ color > リング深度配色） */
  fillColor?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * レイアウト確定済みの均一パネル図接続線
 */
export interface PositionedPanelEdge {
  id: string;
  from: string;
  to: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isAdjacent: boolean;
  directed: boolean;
  arrow: RelationArrowKind | '--';
  label?: string;
  color?: string;
}

/**
 * レイアウト確定済みの均一パネル図データ
 */
export interface PositionedPanel {
  shape: PanelShape;
  showGrid: boolean;
  cellRadius: number;
  cells: PositionedPanelCell[];
  emptyCells: PositionedPanelCell[];
  edges: PositionedPanelEdge[];
}

/**
 * レイアウト確定済みのレーダーチャート軸
 */
export interface PositionedRadarAxis {
  axis: RadarAxisIR;
  angleRad: number;
  /** 外周頂点座標 */
  outerX: number;
  outerY: number;
  /** 外側ラベル基準座標 */
  labelX: number;
  labelY: number;
  /** テキストアンカー */
  textAnchor: 'start' | 'middle' | 'end';
  /** 値テキスト（整形済み） */
  valueText: string;
}

/**
 * レイアウト確定済みのレーダーチャート系列ポリゴン
 */
export interface PositionedRadarSeries {
  series: RadarSeriesIR;
  color: string;
  points: Point2D[];
}

/**
 * レイアウト確定済みのレーダーチャートデータ
 */
export interface PositionedRadar {
  cx: number;
  cy: number;
  radius: number;
  min: number;
  max: number;
  ticks: number;
  /** 内側から外側への同心多角形グリッド頂点列 */
  gridPolygons: Point2D[][];
  axes: PositionedRadarAxis[];
  series: PositionedRadarSeries[];
  /** タイトル直下に表示するサブタイトル（系列名など） */
  subtitle?: string;
}

/**
 * レイアウト結果から変換された SVG 描画用の確定グラフ構造
 */
export interface PositionedGraph {
  kind: DiagramKind;
  title?: string;
  theme: DiagramTheme;
  direction: DiagramDirection;
  layoutMode?: RelationLayoutMode;
  width: number;
  height: number;
  offsetY: number;
  groups: PositionedGroup[];
  nodes: PositionedPersonNode[];
  unionNodes: PositionedUnionNode[];
  edges: PositionedEdge[];
  rooms: PositionedRoom[];
  windows: PositionedFloorWindow[];
  doors: PositionedFloorDoor[];
  corridors?: PositionedFloorCorridor[];
  items: PositionedFloorItem[];
  notes: PositionedNote[];
  plot?: PositionedPlot;
  map?: PositionedMap;
  panel?: PositionedPanel;
  radar?: PositionedRadar;
  /** 間取り図・簡易地図で方位コンパスを描画するかどうか */
  showCompass?: boolean;
}
