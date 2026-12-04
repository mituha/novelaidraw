import type { ElkExtendedEdge, ElkNode } from 'elkjs';
import type {
  DiagramDirection,
  GraphIR,
  GroupNodeIR,
  PersonNodeIR,
  Point2D,
  PositionedEdge,
  PositionedGraph,
  PositionedGroup,
  PositionedPersonNode
} from '../types';
import { layoutNotes, type BoxRect } from './note-layout';
import { measureLabelSize, measurePersonCardSize } from './text-measure';

/**
 * 人物相関図 (relation) の GraphIR を ELKjs 入力グラフに変換する
 */
export function buildRelationElkGraph(
  ir: GraphIR,
  direction: DiagramDirection
): {
  elkGraph: ElkNode;
  personSizeMap: Map<string, { width: number; height: number }>;
  groupHeaderMap: Map<string, { width: number; height: number }>;
} {
  const personMap = new Map<string, PersonNodeIR>();
  for (const node of ir.nodes) {
    personMap.set(node.id, node);
  }

  const personSizeMap = new Map<string, { width: number; height: number }>();
  for (const node of ir.nodes) {
    personSizeMap.set(node.id, measurePersonCardSize(node));
  }

  const groupHeaderMap = new Map<string, { width: number; height: number }>();
  const groupedNodeIds = new Set<string>();

  const buildPersonElkNode = (node: PersonNodeIR): ElkNode => {
    const size = personSizeMap.get(node.id)!;
    return {
      id: node.id,
      width: size.width,
      height: size.height
    };
  };

  const buildGroupElkNode = (group: GroupNodeIR): ElkNode => {
    const labelSize = measureLabelSize(group.label, 13);
    groupHeaderMap.set(group.id, labelSize);

    const children: ElkNode[] = [];
    for (const nodeId of group.nodeIds) {
      const person = personMap.get(nodeId);
      if (person && !groupedNodeIds.has(nodeId)) {
        groupedNodeIds.add(nodeId);
        children.push(buildPersonElkNode(person));
      }
    }

    return {
      id: `group_${group.id}`,
      layoutOptions: {
        'elk.padding': '[top=40,left=20,bottom=20,right=20]',
        'elk.spacing.nodeNode': '28',
        'elk.layered.spacing.nodeNodeBetweenLayers': '55',
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': `(${Math.max(160, labelSize.width + 32)}, 90)`
      },
      labels: [
        {
          text: group.label,
          width: labelSize.width,
          height: labelSize.height
        }
      ],
      children
    };
  };

  const children: ElkNode[] = [];

  for (const group of ir.groups) {
    children.push(buildGroupElkNode(group));
  }

  for (const node of ir.nodes) {
    if (!groupedNodeIds.has(node.id)) {
      children.push(buildPersonElkNode(node));
    }
  }

  const edges: ElkExtendedEdge[] = ir.edges.map((edge) => {
    const elkEdge: ElkExtendedEdge = {
      id: edge.id,
      sources: [edge.from],
      targets: [edge.to]
    };

    if (edge.label) {
      const lbl = measureLabelSize(edge.label, 12);
      elkEdge.labels = [
        {
          text: edge.label,
          width: lbl.width,
          height: lbl.height,
          layoutOptions: {
            'elk.edgeLabels.placement': 'CENTER'
          }
        }
      ];
    }

    return elkEdge;
  });

  const elkGraph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': direction,
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.edgeRouting': 'POLYLINE',
      'elk.spacing.nodeNode': '42',
      'elk.layered.spacing.nodeNodeBetweenLayers': '80',
      'elk.layered.spacing.edgeNodeBetweenLayers': '30',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '22',
      'elk.padding': '[top=24,left=24,bottom=24,right=24]'
    },
    children,
    edges
  };

  return { elkGraph, personSizeMap, groupHeaderMap };
}

/**
 * レイアウト済み ELK グラフを絶対座標ベースの PositionedGraph へ変換する
 */
export function convertRelationLayoutToPositioned(
  ir: GraphIR,
  laidOut: ElkNode,
  direction: DiagramDirection,
  padding: number
): PositionedGraph {
  const personMap = new Map(ir.nodes.map((n) => [n.id, n]));
  const groupMap = new Map(ir.groups.map((g) => [`group_${g.id}`, g]));
  const edgeIrMap = new Map(ir.edges.map((e) => [e.id, e]));

  const groups: PositionedGroup[] = [];
  const nodes: PositionedPersonNode[] = [];
  const containerAbsOffset = new Map<string, Point2D>();

  const collectNodes = (elkNode: ElkNode, offsetX: number, offsetY: number) => {
    const absX = (elkNode.x ?? 0) + offsetX;
    const absY = (elkNode.y ?? 0) + offsetY;
    containerAbsOffset.set(elkNode.id, { x: absX, y: absY });

    const groupIr = groupMap.get(elkNode.id);
    if (groupIr) {
      groups.push({
        id: groupIr.id,
        group: groupIr,
        x: absX + padding,
        y: absY + padding,
        width: elkNode.width ?? 160,
        height: elkNode.height ?? 100
      });
    }

    const personIr = personMap.get(elkNode.id);
    if (personIr) {
      nodes.push({
        id: personIr.id,
        node: personIr,
        x: absX + padding,
        y: absY + padding,
        width: elkNode.width ?? 126,
        height: elkNode.height ?? 50
      });
    }

    if (elkNode.children) {
      for (const child of elkNode.children) {
        collectNodes(child, absX, absY);
      }
    }
  };

  containerAbsOffset.set(laidOut.id, { x: 0, y: 0 });
  if (laidOut.children) {
    for (const child of laidOut.children) {
      collectNodes(child, 0, 0);
    }
  }

  const edges: PositionedEdge[] = [];

  const collectEdges = (elkNode: ElkNode) => {
    const containerOffset = containerAbsOffset.get(elkNode.id) ?? { x: 0, y: 0 };

    if (elkNode.edges) {
      for (const elkEdge of elkNode.edges) {
        const edgeIr = edgeIrMap.get(elkEdge.id);
        if (!edgeIr) continue;

        // ELKjs の container プロパティがあればそちらの絶対オフセットを優先使用
        const refOffset = elkEdge.container
          ? (containerAbsOffset.get(elkEdge.container) ?? containerOffset)
          : containerOffset;

        const points: Point2D[] = [];
        const section = elkEdge.sections?.[0];
        if (section) {
          points.push({
            x: section.startPoint.x + refOffset.x + padding,
            y: section.startPoint.y + refOffset.y + padding
          });
          if (section.bendPoints) {
            for (const bp of section.bendPoints) {
              points.push({
                x: bp.x + refOffset.x + padding,
                y: bp.y + refOffset.y + padding
              });
            }
          }
          points.push({
            x: section.endPoint.x + refOffset.x + padding,
            y: section.endPoint.y + refOffset.y + padding
          });
        }

        let positionedLabel: PositionedEdge['label'];
        const firstLabel = elkEdge.labels?.[0];
        if (firstLabel && firstLabel.text !== undefined) {
          positionedLabel = {
            text: firstLabel.text,
            x: (firstLabel.x ?? 0) + refOffset.x + padding,
            y: (firstLabel.y ?? 0) + refOffset.y + padding,
            width: firstLabel.width ?? 40,
            height: firstLabel.height ?? 20
          };
        }

        edges.push({
          id: edgeIr.id,
          role: 'relation',
          from: edgeIr.from,
          to: edgeIr.to,
          arrow: edgeIr.arrow,
          edgeType: edgeIr.type,
          color: edgeIr.color,
          points,
          label: positionedLabel
        });
      }
    }

    if (elkNode.children) {
      for (const child of elkNode.children) {
        collectEdges(child);
      }
    }
  };

  collectEdges(laidOut);

  const titleOffset = ir.metadata.title ? 28 : 0;
  let contentWidth = (laidOut.width ?? 400) + padding * 2;
  let contentHeight = (laidOut.height ?? 300) + padding * 2;

  const targetBoxes = new Map<string, BoxRect>();
  const occupied: BoxRect[] = [];
  for (const n of nodes) {
    const r = { x: n.x, y: n.y, width: n.width, height: n.height };
    targetBoxes.set(n.id, r);
    occupied.push(r);
  }
  for (const g of groups) {
    targetBoxes.set(g.id, { x: g.x, y: g.y, width: g.width, height: g.height });
  }

  const { notes, maxWidth: noteMaxW, maxHeight: noteMaxH } = layoutNotes(
    ir,
    targetBoxes,
    occupied,
    [],
    padding
  );
  contentWidth = Math.max(contentWidth, noteMaxW);
  contentHeight = Math.max(contentHeight, noteMaxH) + titleOffset;

  return {
    kind: 'relation',
    title: ir.metadata.title,
    theme: ir.metadata.theme ?? 'dark',
    direction,
    layoutMode: 'layered',
    width: Math.ceil(contentWidth),
    height: Math.ceil(contentHeight),
    offsetY: titleOffset,
    groups,
    nodes,
    unionNodes: [],
    edges,
    rooms: [],
    windows: [],
    doors: [],
    items: [],
    notes
  };
}
