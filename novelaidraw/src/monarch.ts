/**
 * Monaco Editor 用 novelaidraw 言語定義（monaco-editor ランタイム依存なし）
 */

export const NOVELAIDRAW_LANGUAGE_ID = 'novelaidraw';

export const NOVELAIDRAW_FILE_EXTENSIONS: string[] = ['.ndraw', '.novelaidraw'];

export interface MonarchLanguageDefinition {
  defaultToken: string;
  keywords: string[];
  operators: string[];
  tokenizer: {
    root: Array<[RegExp | string, string | { token: string; next?: string }]>;
    frontmatter: Array<[RegExp | string, string | { token: string; next?: string }]>;
  };
}

export interface MonacoAutoClosingPair {
  open: string;
  close: string;
  notIn?: string[];
}

export interface MonacoLanguageConfiguration {
  comments: {
    lineComment: string;
  };
  brackets: Array<[string, string]>;
  autoClosingPairs: MonacoAutoClosingPair[];
  surroundingPairs: Array<{ open: string; close: string }>;
}

/**
 * monaco.languages.setMonarchTokensProvider() へそのまま渡せるシンタックスハイライト定義
 */
export const NOVELAIDRAW_MONARCH_LANGUAGE: MonarchLanguageDefinition = {
  defaultToken: '',
  keywords: [
    'relation',
    'family',
    'floor',
    'plot',
    'map',
    'panel',
    'radar',
    'group',
    'path',
    'room',
    'door',
    'window',
    'item',
    'person',
    'note',
    'for',
    'scene',
    'who',
    'character',
    'char',
    'where',
    'place',
    'location',
    'loc',
    'when',
    'time',
    'date',
    'day',
    'what',
    'event',
    'action',
    'summary',
    'why',
    'reason',
    'motive',
    'cause',
    'how',
    'method',
    'means',
    'thread',
    'arc',
    'plotline',
    'tag',
    'flag',
    'clue',
    'prop'
  ],
  operators: [
    '<-->',
    '-.->',
    '-->',
    '==>',
    '---',
    '===',
    '=.=',
    '->',
    '--'
  ],
  tokenizer: {
    root: [
      [/^\s*---\s*$/, { token: 'metatag', next: '@frontmatter' }],
      [/\/\/.*$/, 'comment'],
      [/@[^\s,、]+/, 'variable.predefined'],
      [/#[^\s,、]+/, 'tag'],
      [/《《[^《》\n]+》》/, 'string.escape'],
      [/[|｜][^|｜《》\n]+《[^《》\n]+》/, 'annotation'],
      [/[々〇\u4e00-\u9fcf\u3400-\u4dbf]+《[^《》\n]+》/, 'annotation'],
      [/"(?:\\.|[^"\\])*"/, 'string'],
      [/'(?:\\.|[^'\\])*'/, 'string'],
      [/<-->|-\.->|-->|==>|---|===|=\.=|->|--/, 'operator'],
      [/[0-9]+x[0-9]+/, 'number'],
      [/-?[0-9]+(\.[0-9]+)?/, 'number'],
      [/[{}\[\]]/, 'delimiter.bracket'],
      [/[:,;]/, 'delimiter'],
      [/\b(relation|family|floor|plot|group|room|door|window|item|person|note|for|scene|who|flag|thread|when|where|what|why|how)\b/, 'keyword'],
      [/[a-zA-Z_][a-zA-Z0-9_]*/, 'identifier']
    ],
    frontmatter: [
      [/^\s*---\s*$/, { token: 'metatag', next: '@pop' }],
      [/^\s*[a-zA-Z0-9_\u3040-\u309f\u30a0-\u30ff\u4e00-\u9fcf]+\s*:/, 'attribute.name'],
      [/#.*$/, 'comment'],
      [/.+$/, 'string']
    ]
  }
};

/**
 * monaco.languages.setLanguageConfiguration() へそのまま渡せる括弧・コメント設定
 */
export const NOVELAIDRAW_LANGUAGE_CONFIGURATION: MonacoLanguageConfiguration = {
  comments: {
    lineComment: '//'
  },
  brackets: [
    ['{', '}'],
    ['[', ']'],
    ['《', '》']
  ],
  autoClosingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '"', close: '"', notIn: ['string'] },
    { open: '\'', close: '\'', notIn: ['string'] },
    { open: '《', close: '》' }
  ],
  surroundingPairs: [
    { open: '{', close: '}' },
    { open: '[', close: ']' },
    { open: '"', close: '"' },
    { open: '\'', close: '\'' },
    { open: '《', close: '》' }
  ]
};
