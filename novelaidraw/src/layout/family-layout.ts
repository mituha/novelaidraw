import type { ElkExtendedEdge, ElkNode } from 'elkjs';
import type {
  DiagramDirection,
  FamilyUnionIR,
  GraphIR,
  PositionedEdge,
  PositionedGraph,
  PositionedPersonNode,
  PositionedUnionNode
} from '../types';
import { layoutNotes, type BoxRect } from './note-layout';
import { measurePersonCardSize } from './text-measure';

/**
 * 各人物ノードの世代番号（0始まり）を算出する。
 * - 配偶者同士（同一 union 内の partners）は同世代になるよう揃える。
 * - 子どもは親の世代 + 1 以上になるようトポロジカル的に緩和する。
 */
export function computeGenerations(ir: GraphIR): Map<string, number> {
  const gen = new Map<string, number>();
  for (const node of ir.nodes) {
    gen.set(node.id, 0);
  }

  const maxIterations = Math.max(4, ir.nodes.length * 3);
  for (let iter = 0; iter < maxIterations; iter++) {
    let changed = false;

    // 1. 親 -> 子の世代進行
    for (const union of ir.unions) {
      let maxPartnerGen = 0;
      for (const p of union.partners) {
        const g = gen.get(p) ?? 0;
        if (g > maxPartnerGen) maxPartnerGen = g;
      }
      for (const child of union.children) {
        const currentChildGen = gen.get(child) ?? 0;
        if (currentChildGen < maxPartnerGen + 1) {
          gen.set(child, maxPartnerGen + 1);
          changed = true;
        }
      }
    }

    // 2. 婚姻パートナー間の世代合わせ（例: 親不明の配偶者を相手側の世代に揃える）
    for (const union of ir.unions) {
      if (union.partners.length >= 2) {
        let maxPartnerGen = 0;
        for (const p of union.partners) {
          const g = gen.get(p) ?? 0;
          if (g > maxPartnerGen) maxPartnerGen = g;
        }
        for (const p of union.partners) {
          if ((gen.get(p) ?? 0) !== maxPartnerGen) {
            gen.set(p, maxPartnerGen);
            changed = true;
          }
        }
      }
    }

    if (!changed) break;
  }

  return gen;
}

/**
 * 家系図 (family) の GraphIR を ELKjs 用グラフへ変換する。
 * 婚姻結合ノード (union node) を導入し、世代パーティションを設定する。
 */
export function buildFamilyElkGraph(
  ir: GraphIR,
  direction: DiagramDirection
): {
  elkGraph: ElkNode;
  generations: Map<string, number>;
} {
  const generations = computeGenerations(ir);
  const children: ElkNode[] = [];
  const edges: ElkExtendedEdge[] = [];

  for (const node of ir.nodes) {
    const size = measurePersonCardSize(node);
    const nodeGen = generations.get(node.id) ?? 0;
    children.push({
      id: node.id,
      width: size.width,
      height: size.height,
      layoutOptions: {
        // 人物は偶数レイヤー (0, 2, 4, ...) に配置
        'elk.partitioning.partition': String(nodeGen * 2)
      }
    });
  }

  for (const union of ir.unions) {
    const unionNodeId = `__union_${union.id}`;
    const partnerGen = Math.max(
      ...union.partners.map((p) => generations.get(p) ?? 0)
    );

    if (union.partners.length >= 2) {
      // 夫婦の中間結合ノードは同世代と子世代の中間レイヤー（あるいは同世代）で配線
      // 子がいる場合は中間レイヤー (partnerGen * 2 + 1) に置くと上下に交差なく流れやすい
      // 子がいない場合は同世代の直近か中間レイヤーに置く
      children.push({
        id: unionNodeId,
        width: 14,
        height: 14,
        layoutOptions: {
          'elk.partitioning.partition': String(partnerGen * 2 + 1)
        }
      });

      for (const partnerId of union.partners) {
        edges.push({
          id: `${union.id}_m_${partnerId}`,
          sources: [partnerId],
          targets: [unionNodeId]
        });
      }

      for (const childId of union.children) {
        edges.push({
          id: `${union.id}_c_${childId}`,
          sources: [unionNodeId],
          targets: [childId]
        });
      }
    } else if (union.partners.length === 1) {
      const singleParent = union.partners[0];
      for (const childId of union.children) {
        edges.push({
          id: `${union.id}_c_${childId}`,
          sources: [singleParent],
          targets: [childId]
        });
      }
    }
  }

  const elkGraph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.partitioning.activate': 'true',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '40',
      'elk.layered.spacing.nodeNodeBetweenLayers': '42',
      'elk.layered.spacing.edgeNodeBetweenLayers': '22',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '16',
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.padding': '[top=24,left=24,bottom=24,right=24]'
    },
    children,
    edges
  };

  return { elkGraph, generations };
}

/**
 * ELK レイアウト結果に家系図専用の座標整形を適用し、PositionedGraph を構築する。
 * - 同一世代に属する人物の Y 座標（縦方向の場合）を揃え、カード間の重なりを防ぐ
 * - 婚姻関係にあるパートナー同士の横並びに婚姻水平線とT字分岐点を構築する
 */
export function convertFamilyLayoutToPositioned(
  ir: GraphIR,
  laidOut: ElkNode,
  generations: Map<string, number>,
  direction: DiagramDirection,
  padding: number
): PositionedGraph {
  const personIrMap = new Map(ir.nodes.map((n) => [n.id, n]));
  const unionIrMap = new Map<string, FamilyUnionIR>(
    ir.unions.map((u) => [`__union_${u.id}`, u])
  );

  const elkNodeMap = new Map<string, ElkNode>();
  for (const child of laidOut.children ?? []) {
    elkNodeMap.set(child.id, child);
  }

  // 1. 同一世代内で高さが揃うよう各世代のベース Y 座標と最大高さを算出
  const genMaxHeight = new Map<number, number>();
  const genMinY = new Map<number, number>();
  for (const person of ir.nodes) {
    const elkNode = elkNodeMap.get(person.id);
    if (!elkNode) continue;
    const g = generations.get(person.id) ?? 0;
    const y = elkNode.y ?? 0;
    const h = elkNode.height ?? 50;
    genMaxHeight.set(g, Math.max(genMaxHeight.get(g) ?? 0, h));
    const prevMin = genMinY.get(g);
    if (prevMin === undefined || y < prevMin) {
      genMinY.set(g, y);
    }
  }

  // 世代ごとに重ならない安定した Y 座標を再計算 (縦方向 DOWN レイアウト時)
  const sortedGens = Array.from(new Set(generations.values())).sort((a, b) => a - b);
  const genAlignedY = new Map<number, number>();
  if (direction === 'DOWN') {
    let cursorY = padding + 20;
    for (const g of sortedGens) {
      genAlignedY.set(g, cursorY);
      cursorY += (genMaxHeight.get(g) ?? 60) + 92; // 世代間の垂直ギャップ（婚姻線＋分岐スペース）
    }
  }

  // 2. 人物ノードの座標確定（同世代横並びで重なりが発生している場合は水平方向を押し出す）
  const nodesByGen = new Map<number, PositionedPersonNode[]>();
  const nodeMap = new Map<string, PositionedPersonNode>();

  for (const person of ir.nodes) {
    const elkNode = elkNodeMap.get(person.id);
    if (!elkNode) continue;
    const g = generations.get(person.id) ?? 0;
    const w = elkNode.width ?? 126;
    const h = elkNode.height ?? 50;
    const x = (elkNode.x ?? 0) + padding;
    const y = direction === 'DOWN'
      ? (genAlignedY.get(g) ?? ((elkNode.y ?? 0) + padding))
      : (elkNode.y ?? 0) + padding;

    const positioned: PositionedPersonNode = {
      id: person.id,
      node: person,
      x,
      y,
      width: w,
      height: h
    };
    nodeMap.set(person.id, positioned);
    const list = nodesByGen.get(g) ?? [];
    list.push(positioned);
    nodesByGen.set(g, list);
  }

  // 同一世代内でカードの横重なりを防ぐ（最小間隔 36px）
  if (direction === 'DOWN') {
    for (const list of nodesByGen.values()) {
      list.sort((a, b) => a.x - b.x);
      for (let i = 1; i < list.length; i++) {
        const prev = list[i - 1];
        const curr = list[i];
        const minX = prev.x + prev.width + 36;
        if (curr.x < minX) {
          curr.x = minX;
        }
      }
    }
  }

  const nodes = ir.nodes
    .map((n) => nodeMap.get(n.id))
    .filter((n): n is PositionedPersonNode => n !== undefined);

  // 3. 婚姻結合点と家系図エッジ（婚姻線＋親子T字線）を生成
  const unionNodes: PositionedUnionNode[] = [];
  const edges: PositionedEdge[] = [];

  for (const union of ir.unions) {
    if (union.partners.length >= 2) {
      const p1 = nodeMap.get(union.partners[0]);
      const p2 = nodeMap.get(union.partners[1]);
      if (!p1 || !p2) continue;

      const left = p1.x <= p2.x ? p1 : p2;
      const right = p1.x <= p2.x ? p2 : p1;

      const leftCenterY = left.y + left.height / 2;
      const rightCenterY = right.y + right.height / 2;
      const marriageY = (leftCenterY + rightCenterY) / 2;

      // 結合点 X は2者の中心、あるいは隙間の中点
      const gapStart = left.x + left.width;
      const gapEnd = right.x;
      const unionCenterX = gapEnd > gapStart + 10
        ? (gapStart + gapEnd) / 2
        : (left.x + left.width / 2 + right.x + right.width / 2) / 2;

      // 夫婦が離れて間に他ノードがある場合は下側に迂回ブリッジ、隣り合っている場合はカード横を結ぶ
      const hasInterveningNode = nodes.some(
        (other) =>
          other.id !== left.id &&
          other.id !== right.id &&
          Math.abs(other.y - left.y) < 10 &&
          other.x + other.width > gapStart &&
          other.x < gapEnd
      );

      let junctionX = unionCenterX;
      let junctionY = marriageY;

      if (!hasInterveningNode && gapEnd >= gapStart) {
        // 隣接ペア：左カード右辺から右カード左辺への水平婚姻線
        edges.push({
          id: `${union.id}_marriage`,
          role: 'marriage',
          from: left.id,
          to: right.id,
          marriageKind: union.marriageKind ?? '===',
          points: [
            { x: left.x + left.width, y: marriageY },
            { x: right.x, y: marriageY }
          ]
        });
      } else {
        // 間に別配偶者などが挟まる場合（例：正室と側室）：カード下辺から少し下がったブリッジで結ぶ
        const bridgeY = Math.max(left.y + left.height, right.y + right.height) + 18;
        const leftCx = left.x + left.width / 2;
        const rightCx = right.x + right.width / 2;
        junctionX = (leftCx + rightCx) / 2;
        junctionY = bridgeY;

        edges.push({
          id: `${union.id}_marriage`,
          role: 'marriage',
          from: left.id,
          to: right.id,
          marriageKind: union.marriageKind ?? '===',
          points: [
            { x: leftCx, y: left.y + left.height },
            { x: leftCx, y: bridgeY },
            { x: rightCx, y: bridgeY },
            { x: rightCx, y: right.y + right.height }
          ]
        });
      }

      unionNodes.push({
        id: union.id,
        union,
        x: junctionX - 4,
        y: junctionY - 4,
        width: 8,
        height: 8
      });

      // 親子線（T字型の直交分岐）
      if (union.children.length > 0) {
        const childNodes = union.children
          .map((cid) => nodeMap.get(cid))
          .filter((c): c is PositionedPersonNode => c !== undefined);

        if (childNodes.length > 0) {
          const minChildTop = Math.min(...childNodes.map((c) => c.y));
          const busY = Math.max(junctionY + 18, minChildTop - 24);

          for (const child of childNodes) {
            const childTopX = child.x + child.width / 2;
            const childTopY = child.y;
            edges.push({
              id: `${union.id}_child_${child.id}`,
              role: 'parent-child',
              from: union.id,
              to: child.id,
              childKind: union.childKind ?? '->',
              points: [
                { x: junctionX, y: junctionY },
                { x: junctionX, y: busY },
                { x: childTopX, y: busY },
                { x: childTopX, y: childTopY }
              ]
            });
          }
        }
      }
    } else if (union.partners.length === 1) {
      // 単親からの親子分岐
      const parent = nodeMap.get(union.partners[0]);
      if (!parent) continue;
      const parentBottomX = parent.x + parent.width / 2;
      const parentBottomY = parent.y + parent.height;

      const childNodes = union.children
        .map((cid) => nodeMap.get(cid))
        .filter((c): c is PositionedPersonNode => c !== undefined);

      if (childNodes.length > 0) {
        const minChildTop = Math.min(...childNodes.map((c) => c.y));
        const busY = Math.max(parentBottomY + 16, minChildTop - 24);

        for (const child of childNodes) {
          const childTopX = child.x + child.width / 2;
          const childTopY = child.y;
          edges.push({
            id: `${union.id}_child_${child.id}`,
            role: 'parent-child',
            from: parent.id,
            to: child.id,
            childKind: union.childKind ?? '->',
            points: [
              { x: parentBottomX, y: parentBottomY },
              { x: parentBottomX, y: busY },
              { x: childTopX, y: busY },
              { x: childTopX, y: childTopY }
            ]
          });
        }
      }
    }
  }

  // 未使用参照を抑えるための健全性チェック (将来の拡張用)
  void personIrMap;
  void unionIrMap;

  // 全体のバウンディングボックスを算出して確定
  let maxX = 320;
  let maxY = 200;
  for (const n of nodes) {
    maxX = Math.max(maxX, n.x + n.width + padding);
    maxY = Math.max(maxY, n.y + n.height + padding);
  }
  for (const e of edges) {
    for (const pt of e.points) {
      maxX = Math.max(maxX, pt.x + padding);
      maxY = Math.max(maxY, pt.y + padding);
    }
  }

  const targetBoxes = new Map<string, BoxRect>();
  const occupied: BoxRect[] = [];
  for (const n of nodes) {
    const r = { x: n.x, y: n.y, width: n.width, height: n.height };
    targetBoxes.set(n.id, r);
    occupied.push(r);
  }
  const { notes, maxWidth: noteMaxW, maxHeight: noteMaxH } = layoutNotes(
    ir,
    targetBoxes,
    occupied,
    [],
    padding
  );
  maxX = Math.max(maxX, noteMaxW);
  maxY = Math.max(maxY, noteMaxH);

  const titleOffset = ir.metadata.title ? 28 : 0;

  return {
    kind: 'family',
    title: ir.metadata.title,
    theme: ir.metadata.theme ?? 'dark',
    direction,
    width: Math.ceil(maxX),
    height: Math.ceil(maxY + titleOffset),
    offsetY: titleOffset,
    groups: [],
    nodes,
    unionNodes,
    edges,
    rooms: [],
    windows: [],
    doors: [],
    items: [],
    notes
  };
}
