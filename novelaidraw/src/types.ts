/**
 * サポートする描画テーマ
 */
export type DiagramTheme = 'light' | 'dark' | 'sepia';

/**
 * グラフのレイアウト展開方向
 */
export type DiagramDirection = 'DOWN' | 'RIGHT' | 'UP' | 'LEFT';

/**
 * ダイアグラム種別
 */
export type DiagramKind = 'relation' | 'family';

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
 * フロントマターおよびレンダリング設定
 */
export interface DiagramMetadata {
  title?: string;
  theme?: DiagramTheme;
  direction?: DiagramDirection;
}

/**
 * 人物ノードの中間表現 (IR)
 */
export interface PersonNodeIR {
  id: string;
  name: string;
  ruby?: string;
  role?: string;
  color?: string;
  status?: string;
  groupId?: string;
  attributes: Record<string, string>;
}

/**
 * グループ（勢力・所属組織）の中間表現 (IR)
 */
export interface GroupNodeIR {
  id: string;
  label: string;
  color?: string;
  nodeIds: string[];
}

/**
 * 人物相関図エッジの中間表現 (IR)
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
 * パーサーが出力するグラフ中間表現 (Graph IR)
 */
export interface GraphIR {
  kind: DiagramKind;
  metadata: DiagramMetadata;
  nodes: PersonNodeIR[];
  groups: GroupNodeIR[];
  edges: RelationEdgeIR[];
  unions: FamilyUnionIR[];
}

/**
 * render / layout 関数のオプション
 */
export interface RenderOptions {
  theme?: DiagramTheme;
  direction?: DiagramDirection;
  title?: string;
  padding?: number;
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
 * レイアウト後の人物カード情報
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
}

/**
 * ELKjs レイアウト結果から変換された SVG 描画用の確定グラフ構造
 */
export interface PositionedGraph {
  kind: DiagramKind;
  title?: string;
  theme: DiagramTheme;
  direction: DiagramDirection;
  width: number;
  height: number;
  offsetY: number;
  groups: PositionedGroup[];
  nodes: PositionedPersonNode[];
  unionNodes: PositionedUnionNode[];
  edges: PositionedEdge[];
}
