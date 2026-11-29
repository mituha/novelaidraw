import { parse as parseYaml } from 'yaml';
import type { DiagramDirection, DiagramMetadata, DiagramTheme, RelationLayoutMode } from '../types';
import { createDiagnostic, NovelaidrawError } from './error-formatter';

export interface FrontmatterResult {
  metadata: DiagramMetadata;
  body: string;
  bodyStartLine: number;
}

const VALID_THEMES = new Set<string>(['light', 'dark', 'sepia']);
const VALID_DIRECTIONS = new Set<string>(['DOWN', 'RIGHT', 'UP', 'LEFT']);
const LAYOUT_ALIAS_MAP: Record<string, RelationLayoutMode> = {
  organic: 'organic',
  auto: 'organic',
  free: 'organic',
  network: 'organic',
  '全方位': 'organic',
  '自動': 'organic',
  '自由': 'organic',
  layered: 'layered',
  flow: 'layered',
  fixed: 'layered',
  hierarchical: 'layered',
  '階層': 'layered',
  '固定': 'layered'
};

/**
 * YAMLテキスト内から特定キーを含む行の1始まりオフセットを検索する
 */
function findYamlKeyLine(yamlText: string, keys: string[], yamlStartLine: number): number {
  const lines = yamlText.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trimStart();
    if (keys.some((k) => trimmed.startsWith(`${k}:`) || trimmed.startsWith(`${k} :`))) {
      return yamlStartLine + i;
    }
  }
  return yamlStartLine;
}

/**
 * 入力文字列の先頭から YAML フロントマター (--- ... ---) を抽出し、
 * メタデータと DSL 本体に分離する。
 */
export function extractFrontmatter(input: string): FrontmatterResult {
  const normalized = input.replace(/\r\n/g, '\n');
  const match = normalized.match(/^(\s*)---\n([\s\S]*?)\n---(?:\n|$)/);

  if (!match) {
    return {
      metadata: {},
      body: normalized,
      bodyStartLine: 1
    };
  }

  const leadingLines = match[1].split('\n').length - 1;
  const frontmatterOpenLine = 1 + leadingLines;
  const yamlStartLine = frontmatterOpenLine + 1;
  const yamlText = match[2];
  const fullMatch = match[0];
  const body = normalized.slice(fullMatch.length);
  const bodyStartLine = fullMatch.split('\n').length;

  let parsed: unknown = {};
  if (yamlText.trim().length > 0) {
    try {
      parsed = parseYaml(yamlText) ?? {};
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const linePos = (error as { linePos?: Array<{ line: number; col: number }> })?.linePos?.[0];
      const errLine = yamlStartLine + (linePos ? linePos.line - 1 : 0);
      const errCol = linePos?.col ?? 1;
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          errLine,
          errCol,
          `YAMLフロントマターの解析に失敗しました: ${msg}`,
          '先頭の --- と --- の間に「title: タイトル」「theme: dark」「direction: RIGHT」の形式で記述してください。',
          undefined,
          msg
        )
      ]);
    }
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new NovelaidrawError([
      createDiagnostic(
        input,
        'frontmatter',
        yamlStartLine,
        1,
        'YAMLフロントマターはキーと値のマップ形式である必要があります。',
        '例: title: 物語の相関図 / theme: sepia のように「キー: 値」で記述してください。'
      )
    ]);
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
      const themeLine = findYamlKeyLine(yamlText, ['theme', 'テーマ'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          themeLine,
          1,
          `未対応のテーマ指定です: "${String(rawTheme)}"`,
          'theme には light / dark / sepia のいずれかを指定してください。'
        )
      ]);
    }
  }

  const rawDirection = record.direction ?? record['向き'];
  if (rawDirection !== undefined && rawDirection !== null) {
    const dirStr = String(rawDirection).trim().toUpperCase();
    if (VALID_DIRECTIONS.has(dirStr)) {
      metadata.direction = dirStr as DiagramDirection;
    } else {
      const dirLine = findYamlKeyLine(yamlText, ['direction', '向き'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          dirLine,
          1,
          `未対応の向き指定です: "${String(rawDirection)}"`,
          'direction には DOWN / RIGHT / UP / LEFT のいずれかを指定してください。'
        )
      ]);
    }
  }

  const rawLayout = record.layout ?? record['レイアウト'];
  if (rawLayout !== undefined && rawLayout !== null) {
    const layoutKey = String(rawLayout).trim().toLowerCase();
    const resolvedLayout = LAYOUT_ALIAS_MAP[layoutKey];
    if (resolvedLayout) {
      metadata.layout = resolvedLayout;
    } else {
      const layoutLine = findYamlKeyLine(yamlText, ['layout', 'レイアウト'], yamlStartLine);
      throw new NovelaidrawError([
        createDiagnostic(
          input,
          'frontmatter',
          layoutLine,
          1,
          `未対応のレイアウト指定です: "${String(rawLayout)}"`,
          'layout には organic（全方位）または layered（階層）を指定してください。'
        )
      ]);
    }
  }

  return {
    metadata,
    body,
    bodyStartLine
  };
}

/**
 * フロントマターからテーマ名だけを軽量・安全に推測する（エラー表示SVGの配色用）
 */
export function detectThemeHint(input: string): DiagramTheme | undefined {
  const normalized = input.replace(/\r\n/g, '\n');
  const match = normalized.match(/^\s*---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) return undefined;
  const themeLineMatch = match[1].match(/^(?:theme|テーマ)\s*:\s*["']?([a-zA-Z]+)["']?/m);
  if (!themeLineMatch) return undefined;
  const candidate = themeLineMatch[1].trim().toLowerCase();
  return VALID_THEMES.has(candidate) ? (candidate as DiagramTheme) : undefined;
}
