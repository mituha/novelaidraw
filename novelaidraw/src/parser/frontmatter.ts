import { parse as parseYaml } from 'yaml';
import type { DiagramDirection, DiagramMetadata, DiagramTheme } from '../types';

export interface FrontmatterResult {
  metadata: DiagramMetadata;
  body: string;
  bodyStartLine: number;
}

const VALID_THEMES = new Set<string>(['light', 'dark', 'sepia']);
const VALID_DIRECTIONS = new Set<string>(['DOWN', 'RIGHT', 'UP', 'LEFT']);

/**
 * 入力文字列の先頭から YAML フロントマター (--- ... ---) を抽出し、
 * メタデータと DSL 本体に分離する。
 */
export function extractFrontmatter(input: string): FrontmatterResult {
  const normalized = input.replace(/\r\n/g, '\n');
  const match = normalized.match(/^\s*---\n([\s\S]*?)\n---(?:\n|$)/);

  if (!match) {
    return {
      metadata: {},
      body: normalized,
      bodyStartLine: 1
    };
  }

  const yamlText = match[1];
  const fullMatch = match[0];
  const body = normalized.slice(fullMatch.length);
  const bodyStartLine = fullMatch.split('\n').length;

  let parsed: unknown = {};
  if (yamlText.trim().length > 0) {
    try {
      parsed = parseYaml(yamlText) ?? {};
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      throw new Error(`YAMLフロントマターの解析に失敗しました: ${msg}`);
    }
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('YAMLフロントマターはキーと値のマップ形式である必要があります。');
  }

  const record = parsed as Record<string, unknown>;
  const metadata: DiagramMetadata = {};

  const rawTitle = record.title ?? record['タイトル'];
  if (rawTitle !== undefined && rawTitle !== null) {
    metadata.title = String(rawTitle);
  }

  const rawTheme = record.theme ?? record['テーマ'];
  if (rawTheme !== undefined && rawTheme !== null) {
    const themeStr = String(rawTheme).trim().toLowerCase();
    if (VALID_THEMES.has(themeStr)) {
      metadata.theme = themeStr as DiagramTheme;
    } else {
      throw new Error(`未対応のテーマ指定です: "${String(rawTheme)}" (light / dark / sepia のいずれかを指定してください)`);
    }
  }

  const rawDirection = record.direction ?? record['向き'];
  if (rawDirection !== undefined && rawDirection !== null) {
    const dirStr = String(rawDirection).trim().toUpperCase();
    if (VALID_DIRECTIONS.has(dirStr)) {
      metadata.direction = dirStr as DiagramDirection;
    } else {
      throw new Error(`未対応の向き指定です: "${String(rawDirection)}" (DOWN / RIGHT / UP / LEFT のいずれかを指定してください)`);
    }
  }

  return {
    metadata,
    body,
    bodyStartLine
  };
}
