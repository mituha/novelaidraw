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
export type DiagramKind = 'relation' | 'family' | 'floor';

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
 * 上下左右の4方位（壁・接続方向用）
 */
export type CardinalDirection = 'N' | 'S' | 'E' | 'W';

/**
 * 間取り図のドア・通路種別
 */
export type FloorDoorKind = 'door' | 'sliding' | 'double' | 'secret' | 'opening' | 'wall';

/**
 * 間取り図の家具・任意図形種別
 */
export type FloorItemShape = 'rect' | 'rounded' | 'circle' | 'diamond' | 'mark' | 'stairs';

/**
 * フロントマターおよびレンダリング設定
 */
export interface DiagramMetadata {
  title?: string;
  theme?: DiagramTheme;
  direction?: DiagramDirection;
  layout?: RelationLayoutMode;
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
  wall: CardinalDirection;
  status?: string;
  attributes: Record<string, string>;
}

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
  color?: string;
  windows: FloorWindowIR[];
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
  dir?: CardinalDirection;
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
}

/**
 * render / layout 関数のオプション
 */
export interface RenderOptions {
  theme?: DiagramTheme;
  direction?: DiagramDirection;
  layout?: RelationLayoutMode;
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
  items: PositionedFloorItem[];
  notes: PositionedNote[];
}
