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
    }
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
    }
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
    }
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
