import type { DiagramTheme } from '../types';

export interface ThemePalette {
  background: string;
  cardBg: string;
  cardBorder: string;
  cardAccent: string;
  cardDeceasedBorder: string;
  textPrimary: string;
  textSecondary: string;
  badgeBg: string;
  badgeText: string;
  groupBg: string;
  groupBorder: string;
  groupTitle: string;
  edgeDefault: string;
  edgeLabelBg: string;
  edgeLabelBorder: string;
  titleColor: string;
  unionDotFill: string;
  edgePresets: Record<string, string>;
  floorRoomBg: string;
  floorWallStroke: string;
  floorHeaderBg: string;
  floorItemBg: string;
  floorItemBorder: string;
  floorDoorColor: string;
  floorSecretColor: string;
  floorLockedColor: string;
  floorWindowColor: string;
  noteBg: string;
  noteBorder: string;
  noteText: string;
  plotGridLine: string;
  plotHeaderBg: string;
  plotLaneAltBg: string;
  plotSceneBg: string;
  plotSceneBorder: string;
  plotEventTagBg: string;
  plotEventTagText: string;
  plotPlaceTagBg: string;
  plotPlaceTagText: string;
  plotWarningBg: string;
  plotWarningBorder: string;
  plotWarningText: string;
  mapPaperBg: string;
  mapFrameBorder: string;
  mapRoad: string;
  mapRiver: string;
  mapSea: string;
  mapBorder: string;
  mapMountain: string;
  mapMarkerBg: string;
  mapMarkerStroke: string;
  mapLabelHalo: string;
  mapAreaFill: string;
  mapAreaStroke: string;
  panelGridStroke: string;
  panelEdgeStroke: string;
  panelStroke: string;
  panelCenterFill: string;
  panelRingFills: string[];
  panelTextOnFill: string;
  radarGridStroke: string;
  radarAxisStroke: string;
  radarDefaultColor: string;
}

export const THEME_PALETTES: Record<DiagramTheme, ThemePalette> = {
  dark: {
    background: '#0f172a',
    cardBg: '#1e293b',
    cardBorder: '#475569',
    cardAccent: '#38bdf8',
    cardDeceasedBorder: '#64748b',
    textPrimary: '#f8fafc',
    textSecondary: '#94a3b8',
    badgeBg: '#334155',
    badgeText: '#e2e8f0',
    groupBg: 'rgba(30, 41, 59, 0.55)',
    groupBorder: '#475569',
    groupTitle: '#cbd5e1',
    edgeDefault: '#94a3b8',
    edgeLabelBg: '#0f172a',
    edgeLabelBorder: '#334155',
    titleColor: '#f1f5f9',
    unionDotFill: '#38bdf8',
    edgePresets: {
      love: '#f43f5e',
      rival: '#ef4444',
      ally: '#22c55e',
      family: '#60a5fa',
      hostile: '#ef4444',
      trust: '#22c55e'
    },
    floorRoomBg: '#162032',
    floorWallStroke: '#94a3b8',
    floorHeaderBg: '#1e293b',
    floorItemBg: '#273549',
    floorItemBorder: '#64748b',
    floorDoorColor: '#38bdf8',
    floorSecretColor: '#f59e0b',
    floorLockedColor: '#ef4444',
    floorWindowColor: '#7dd3fc',
    noteBg: '#fef3c7',
    noteBorder: '#f59e0b',
    noteText: '#451a03',
    plotGridLine: '#1e293b',
    plotHeaderBg: '#162032',
    plotLaneAltBg: 'rgba(30, 41, 59, 0.32)',
    plotSceneBg: 'rgba(56, 189, 248, 0.08)',
    plotSceneBorder: '#38bdf8',
    plotEventTagBg: '#312e81',
    plotEventTagText: '#c7d2fe',
    plotPlaceTagBg: '#1e3a5f',
    plotPlaceTagText: '#bae6fd',
    plotWarningBg: '#3b151c',
    plotWarningBorder: '#ef4444',
    plotWarningText: '#fca5a5',
    mapPaperBg: '#131d2f',
    mapFrameBorder: '#334155',
    mapRoad: '#d97706',
    mapRiver: '#38bdf8',
    mapSea: '#0ea5e9',
    mapBorder: '#f87171',
    mapMountain: '#94a3b8',
    mapMarkerBg: '#1e293b',
    mapMarkerStroke: '#f59e0b',
    mapLabelHalo: '#131d2f',
    mapAreaFill: 'rgba(52, 211, 153, 0.14)',
    mapAreaStroke: '#6ee7b7',
    panelGridStroke: '#334155',
    panelEdgeStroke: '#94a3b8',
    panelStroke: '#0f172a',
    panelCenterFill: '#475569',
    panelRingFills: ['#15803d', '#0f766e', '#1d4ed8', '#6d28d9'],
    panelTextOnFill: '#f8fafc',
    radarGridStroke: '#475569',
    radarAxisStroke: '#64748b',
    radarDefaultColor: '#38bdf8'
  },
  light: {
    background: '#ffffff',
    cardBg: '#f8fafc',
    cardBorder: '#cbd5e1',
    cardAccent: '#0284c7',
    cardDeceasedBorder: '#94a3b8',
    textPrimary: '#0f172a',
    textSecondary: '#475569',
    badgeBg: '#e2e8f0',
    badgeText: '#1e293b',
    groupBg: 'rgba(241, 245, 249, 0.78)',
    groupBorder: '#94a3b8',
    groupTitle: '#334155',
    edgeDefault: '#475569',
    edgeLabelBg: '#ffffff',
    edgeLabelBorder: '#cbd5e1',
    titleColor: '#0f172a',
    unionDotFill: '#0284c7',
    edgePresets: {
      love: '#e11d48',
      rival: '#dc2626',
      ally: '#16a34a',
      family: '#2563eb',
      hostile: '#dc2626',
      trust: '#16a34a'
    },
    floorRoomBg: '#f8fafc',
    floorWallStroke: '#334155',
    floorHeaderBg: '#e2e8f0',
    floorItemBg: '#e2e8f0',
    floorItemBorder: '#64748b',
    floorDoorColor: '#0284c7',
    floorSecretColor: '#d97706',
    floorLockedColor: '#dc2626',
    floorWindowColor: '#0ea5e9',
    noteBg: '#fef9c3',
    noteBorder: '#ca8a04',
    noteText: '#422006',
    plotGridLine: '#e2e8f0',
    plotHeaderBg: '#f1f5f9',
    plotLaneAltBg: 'rgba(241, 245, 249, 0.65)',
    plotSceneBg: 'rgba(2, 132, 199, 0.06)',
    plotSceneBorder: '#0284c7',
    plotEventTagBg: '#e0e7ff',
    plotEventTagText: '#3730a3',
    plotPlaceTagBg: '#e0f2fe',
    plotPlaceTagText: '#075985',
    plotWarningBg: '#fef2f2',
    plotWarningBorder: '#dc2626',
    plotWarningText: '#b91c1c',
    mapPaperBg: '#f8fafc',
    mapFrameBorder: '#cbd5e1',
    mapRoad: '#92400e',
    mapRiver: '#0284c7',
    mapSea: '#0ea5e9',
    mapBorder: '#dc2626',
    mapMountain: '#64748b',
    mapMarkerBg: '#ffffff',
    mapMarkerStroke: '#0284c7',
    mapLabelHalo: '#f8fafc',
    mapAreaFill: 'rgba(134, 239, 172, 0.32)',
    mapAreaStroke: '#15803d',
    panelGridStroke: '#cbd5e1',
    panelEdgeStroke: '#64748b',
    panelStroke: '#1e293b',
    panelCenterFill: '#64748b',
    panelRingFills: ['#43a047', '#2e7d32', '#0284c7', '#7c3aed'],
    panelTextOnFill: '#ffffff',
    radarGridStroke: '#cbd5e1',
    radarAxisStroke: '#94a3b8',
    radarDefaultColor: '#e53935'
  },
  sepia: {
    background: '#f5efe6',
    cardBg: '#fbf7f0',
    cardBorder: '#c8b6a6',
    cardAccent: '#8d5b4c',
    cardDeceasedBorder: '#a69080',
    textPrimary: '#3e2c23',
    textSecondary: '#7d6455',
    badgeBg: '#e6d8c7',
    badgeText: '#4a3529',
    groupBg: 'rgba(235, 224, 208, 0.65)',
    groupBorder: '#b09a86',
    groupTitle: '#5c4335',
    edgeDefault: '#6b5344',
    edgeLabelBg: '#fbf7f0',
    edgeLabelBorder: '#c8b6a6',
    titleColor: '#3e2c23',
    unionDotFill: '#8d5b4c',
    edgePresets: {
      love: '#be123c',
      rival: '#b91c1c',
      ally: '#15803d',
      family: '#1d4ed8',
      hostile: '#b91c1c',
      trust: '#15803d'
    },
    floorRoomBg: '#fbf7f0',
    floorWallStroke: '#4a3529',
    floorHeaderBg: '#eadfd0',
    floorItemBg: '#ede0cf',
    floorItemBorder: '#8d7361',
    floorDoorColor: '#8d5b4c',
    floorSecretColor: '#b45309',
    floorLockedColor: '#b91c1c',
    floorWindowColor: '#5c7c89',
    noteBg: '#fff8db',
    noteBorder: '#b45309',
    noteText: '#451a03',
    plotGridLine: '#dfd3c3',
    plotHeaderBg: '#eadfd0',
    plotLaneAltBg: 'rgba(234, 223, 208, 0.45)',
    plotSceneBg: 'rgba(141, 91, 76, 0.08)',
    plotSceneBorder: '#8d5b4c',
    plotEventTagBg: '#e8dccb',
    plotEventTagText: '#5c3409',
    plotPlaceTagBg: '#e2e8e4',
    plotPlaceTagText: '#2f4f4f',
    plotWarningBg: '#f9e6e2',
    plotWarningBorder: '#b91c1c',
    plotWarningText: '#991b1b',
    mapPaperBg: '#f6ecd7',
    mapFrameBorder: '#d8c49c',
    mapRoad: '#8a5a2b',
    mapRiver: '#5b95b8',
    mapSea: '#6aa4c6',
    mapBorder: '#a84232',
    mapMountain: '#7d6850',
    mapMarkerBg: '#fffaf0',
    mapMarkerStroke: '#8a5a2b',
    mapLabelHalo: '#f6ecd7',
    mapAreaFill: 'rgba(182, 198, 134, 0.42)',
    mapAreaStroke: '#7f8f58',
    panelGridStroke: '#cbb99e',
    panelEdgeStroke: '#7a624a',
    panelStroke: '#3e2c23',
    panelCenterFill: '#8d7361',
    panelRingFills: ['#6f8c4e', '#8c6d46', '#5c7c89', '#8d5b4c'],
    panelTextOnFill: '#fffaf0',
    radarGridStroke: '#c8b6a6',
    radarAxisStroke: '#a69080',
    radarDefaultColor: '#b91c1c'
  }
};

/**
 * XML / SVG 属性・テキスト向けのエスケープ処理
 */
export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
