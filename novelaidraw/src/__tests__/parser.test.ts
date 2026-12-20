import { describe, expect, it } from 'vitest';
import {
  NovelaidrawError,
  detectDiagramKind,
  getCompletions,
  hasRubyOrBouten,
  parse,
  parseNovelRichText,
  preprocessDsl,
  render,
  renderResult,
  splitDisplayLines,
  stripNovelSyntax,
  validate
} from '../index';
import { parseNovelaidraw } from '../parser/ast-to-ir';
import { extractFrontmatter } from '../parser/frontmatter';

describe('extractFrontmatter', () => {
  it('フロントマターを正しく抽出・日本語キー正規化できる', () => {
    const input = `---
タイトル: テスト相関図
テーマ: sepia
向き: left
---
relation
alice "アリス"`;

    const result = extractFrontmatter(input);
    expect(result.metadata).toEqual({
      title: 'テスト相関図',
      theme: 'sepia',
      direction: 'LEFT'
    });
    expect(result.body.trim()).toBe('relation\nalice "アリス"');
  });

  it('フロントマターなしの場合はそのまま本体を返す', () => {
    const input = 'relation\nalice "アリス"';
    const result = extractFrontmatter(input);
    expect(result.metadata).toEqual({});
    expect(result.body).toBe(input);
  });
});

describe('parseNovelaidraw (relation)', () => {
  it('人物相関図のグループ・人物属性・エッジを正しくGraph IRへ変換できる', () => {
    const dsl = `---
title: 勇者一行と魔王軍の相関図
theme: dark
direction: RIGHT
---
relation

// グループ定義
group hero_party "勇者一行" {
  alice "アリス" [ruby: "ありす", role: "勇者", color: "#38bdf8"]
  bob "ボブ" [role: "魔法使い"]
}

carol "キャロル" [role: "魔王", color: "#ef4444"]

alice --> bob : "信頼" [type: ally]
bob ==> alice : "片想い" [type: love]
alice <--> carol : "宿敵" [type: rival]
bob -.-> carol : "かつての師弟"
carol --- dave
`;

    const ir = parseNovelaidraw(dsl);
    expect(ir.kind).toBe('relation');
    expect(ir.metadata).toEqual({
      title: '勇者一行と魔王軍の相関図',
      theme: 'dark',
      direction: 'RIGHT'
    });

    expect(ir.groups).toHaveLength(1);
    expect(ir.groups[0]).toEqual({
      id: 'hero_party',
      label: '勇者一行',
      nodeIds: ['alice', 'bob']
    });

    expect(ir.nodes.map((n) => n.id)).toEqual(['alice', 'bob', 'carol', 'dave']);
    const alice = ir.nodes.find((n) => n.id === 'alice');
    expect(alice).toMatchObject({
      id: 'alice',
      name: 'アリス',
      ruby: 'ありす',
      role: '勇者',
      color: '#38bdf8',
      groupId: 'hero_party'
    });

    // エッジにのみ出現した dave は ID が表示名として自動補完される
    const dave = ir.nodes.find((n) => n.id === 'dave');
    expect(dave?.name).toBe('dave');

    expect(ir.edges).toHaveLength(5);
    expect(ir.edges[0]).toMatchObject({
      from: 'alice',
      to: 'bob',
      arrow: '-->',
      label: '信頼',
      type: 'ally'
    });
    expect(ir.edges[1]).toMatchObject({
      from: 'bob',
      to: 'alice',
      arrow: '==>',
      label: '片想い',
      type: 'love'
    });
  });

  it('属性キー名が人物IDと衝突しない (ruby という ID の人物を定義できる)', () => {
    const dsl = `relation
ruby "ルビィ" [ruby: "るびぃ", role: "魔法少女"]
`;
    const ir = parseNovelaidraw(dsl);
    expect(ir.nodes).toHaveLength(1);
    expect(ir.nodes[0]).toMatchObject({
      id: 'ruby',
      name: 'ルビィ',
      ruby: 'るびぃ',
      role: '魔法少女'
    });
  });
});

describe('parseNovelaidraw (family)', () => {
  it('家系図の婚姻・側室・実子・養子・単親を正しくGraph IRへ変換できる', () => {
    const dsl = `---
title: アルフレッド王家 家系図
theme: sepia
---
family

alfred "アルフレッド王" [role: "初代国王", status: deceased]
elizabeth "エリザベス王妃" [role: "正室", status: deceased]
rosa "ローザ" [role: "側室"]

edward "エドワード" [role: "第一王子"]
mary "メアリー" [role: "第一王女"]
richard "リチャード" [role: "第二王子"]
sophia "ソフィア" [role: "公爵令嬢"]
george "ジョージ" [role: "王太孫"]

alfred === elizabeth -> edward, mary
alfred =.= rosa -> richard
edward === sophia -> george
mary === william
carol -.-> lucas
`;

    const ir = parseNovelaidraw(dsl);
    expect(ir.kind).toBe('family');
    expect(ir.metadata.theme).toBe('sepia');

    const alfred = ir.nodes.find((n) => n.id === 'alfred');
    expect(alfred).toMatchObject({
      name: 'アルフレッド王',
      role: '初代国王',
      status: 'deceased'
    });

    // william, carol, lucas も自動登録される
    expect(ir.nodes.map((n) => n.id)).toContain('william');
    expect(ir.nodes.map((n) => n.id)).toContain('lucas');

    expect(ir.unions).toHaveLength(5);
    expect(ir.unions[0]).toMatchObject({
      partners: ['alfred', 'elizabeth'],
      marriageKind: '===',
      childKind: '->',
      children: ['edward', 'mary']
    });
    expect(ir.unions[1]).toMatchObject({
      partners: ['alfred', 'rosa'],
      marriageKind: '=.=',
      childKind: '->',
      children: ['richard']
    });
    expect(ir.unions[3]).toMatchObject({
      partners: ['mary', 'william'],
      marriageKind: '===',
      children: []
    });
    expect(ir.unions[4]).toMatchObject({
      partners: ['carol'],
      childKind: '-.->',
      children: ['lucas']
    });
  });

  it('構文エラー時は行番号を含む分かりやすいエラーを投げる', () => {
    const invalid = `---
title: エラーテスト
---
relation
alice === bob`;
    expect(() => parseNovelaidraw(invalid)).toThrow(/構文解析エラー \(5行目/);
  });
});

describe('parseNovelaidraw (floor & note)', () => {
  it('間取り図の部屋・窓・家具・人物・ドア接続・動線・吹き出しを正しくGraph IRへ変換できる', () => {
    const dsl = `---
title: 紅蓮館 2階犯行現場
theme: sepia
---
floor

room study "書斎（密室）" [size: 2x2] {
  window "北窓" [at: N, status: locked]
  item desk "執務机" [at: N, shape: rect]
  item table "丸テーブル" [at: E, shape: circle]
  item weapon "燭台" [at: C, shape: mark, color: "#ef4444"]
  person lord "館の主人" [at: C, status: deceased, role: "被害者"]
  note for lord "後頭部に打撲痕"
}

room hall "2階廊下" [size: 4x1]
person alice "アリス" [in: hall, at: W, role: "探偵"]
note memo1 "22:05 廊下到着" [in: hall, at: E]

hall -- study : door [dir: N, open: in-left, status: locked, label: "内側から施錠"]
alice -.-> study : "扉の隙間から確認" [type: rival]
`;

    const ir = parseNovelaidraw(dsl);
    expect(ir.kind).toBe('floor');
    expect(ir.rooms).toHaveLength(2);

    const study = ir.rooms.find((r) => r.id === 'study')!;
    expect(study).toMatchObject({
      id: 'study',
      label: '書斎（密室）',
      gridW: 2,
      gridH: 2,
      personIds: ['lord']
    });
    expect(study.windows).toHaveLength(1);
    expect(study.windows[0]).toMatchObject({
      label: '北窓',
      wall: 'N',
      status: 'locked'
    });
    expect(study.items).toHaveLength(3);
    expect(study.items[1]).toMatchObject({
      id: 'table',
      shape: 'circle',
      at: 'E'
    });

    const hall = ir.rooms.find((r) => r.id === 'hall')!;
    expect(hall).toMatchObject({ gridW: 4, gridH: 1, personIds: ['alice'] });

    // 動線ターゲット study(部屋) や desk(家具) が人物ノードとして誤登録されないこと
    expect(ir.nodes.map((n) => n.id)).toEqual(['lord', 'alice']);

    expect(ir.connections).toHaveLength(1);
    expect(ir.connections[0]).toMatchObject({
      from: 'hall',
      to: 'study',
      kind: 'door',
      dir: 'N',
      open: 'in-left',
      status: 'locked',
      label: '内側から施錠'
    });

    expect(ir.edges).toHaveLength(1);
    expect(ir.edges[0]).toMatchObject({
      from: 'alice',
      to: 'study',
      arrow: '-.->',
      label: '扉の隙間から確認'
    });

    expect(ir.notes).toHaveLength(2);
    expect(ir.notes[0]).toMatchObject({
      targetId: 'lord',
      roomId: 'study',
      text: '後頭部に打撲痕'
    });
    expect(ir.notes[1]).toMatchObject({
      id: 'memo1',
      roomId: 'hall',
      at: 'E',
      text: '22:05 廊下到着'
    });
  });

  it('人物相関図でも共通注釈 note をパースできる', () => {
    const dsl = `relation
alice "アリス"
note for alice "記憶喪失の主人公"
`;
    const ir = parseNovelaidraw(dsl);
    expect(ir.notes).toHaveLength(1);
    expect(ir.notes[0]).toMatchObject({
      targetId: 'alice',
      text: '記憶喪失の主人公'
    });
  });
});

describe('validate & NovelaidrawError (diagnostics)', () => {
  it('正常なDSLに対しては空の診断配列を返す', () => {
    const valid = `relation
alice "アリス"
bob "ボブ"
alice --> bob : "信頼"
`;
    expect(validate(valid)).toEqual([]);
  });

  it('図種（relation/family/floor）の書き忘れを検出して日本語メッセージとヒントを返す', () => {
    const missingKind = `alice "アリス"
alice --> bob`;
    const diags = validate(missingKind);
    expect(diags.length).toBeGreaterThanOrEqual(1);
    expect(diags[0].line).toBe(1);
    expect(diags[0].message).toContain('relation / family / floor');
    expect(diags[0].hint).toContain('relation');
  });

  it('引用符の閉じ忘れや全角記号混入・属性ミスを分かりやすく通知する', () => {
    const unclosedQuote = `relation
alice "アリス`;
    const quoteDiags = validate(unclosedQuote);
    expect(quoteDiags.length).toBeGreaterThanOrEqual(1);
    expect(quoteDiags[0].line).toBe(2);
    expect(quoteDiags[0].message).toContain('引用符');

    const fullWidth = `relation
alice "アリス" [role： "探偵"]`;
    const fullDiags = validate(fullWidth);
    expect(fullDiags.length).toBeGreaterThanOrEqual(1);
    expect(fullDiags[0].line).toBe(2);
    expect(fullDiags[0].message).toContain('全角');

    const unclosedAttr = `relation
alice "アリス" [role: "探偵"`;
    const attrDiags = validate(unclosedAttr);
    expect(attrDiags.length).toBeGreaterThanOrEqual(1);
    expect(attrDiags[0].line).toBe(2);
    expect(attrDiags[0].message).toContain('属性');
  });

  it('フロントマターのテーマ不正時に正確な行番号で frontmatter 診断を返す', () => {
    const badFrontmatter = `---
title: テスト
theme: ocean
---
relation
alice "アリス"`;
    const diags = validate(badFrontmatter);
    expect(diags).toHaveLength(1);
    expect(diags[0]).toMatchObject({
      kind: 'frontmatter',
      line: 3
    });
    expect(diags[0].message).toContain('未対応のテーマ指定');
    expect(() => parseNovelaidraw(badFrontmatter)).toThrow(NovelaidrawError);
  });
});

describe('Kakuyomu ruby & bouten syntax (novel-text & canonical identification)', () => {
  it('パイプ付き・パイプ省略ルビ・傍点のセグメント分割とルビ除去ができる', () => {
    expect(parseNovelRichText('|猫乃《ねこの》わん太')).toEqual([
      { kind: 'ruby', base: '猫乃', ruby: 'ねこの' },
      { kind: 'text', text: 'わん太' }
    ]);
    expect(parseNovelRichText('猫乃《ねこの》わん太')).toEqual([
      { kind: 'ruby', base: '猫乃', ruby: 'ねこの' },
      { kind: 'text', text: 'わん太' }
    ]);
    expect(parseNovelRichText('｜相棒《バディ》と《《秘密》》')).toEqual([
      { kind: 'ruby', base: '相棒', ruby: 'バディ' },
      { kind: 'text', text: 'と' },
      { kind: 'bouten', text: '秘密' }
    ]);

    expect(stripNovelSyntax('|猫乃《ねこの》わん太')).toBe('猫乃わん太');
    expect(stripNovelSyntax('猫乃《ねこの》わん太')).toBe('猫乃わん太');
    expect(stripNovelSyntax('《《黒幕》》')).toBe('黒幕');
    expect(hasRubyOrBouten('アリス')).toBe(false);
    expect(hasRubyOrBouten('猫乃《ねこの》わん太')).toBe(true);
  });

  it('ルビを除いた正規化名で同一人物を識別し、[ruby] 属性省略でも保持できる', () => {
    const dsl = `relation
wanta "猫乃《ねこの》わん太" [role: "|相棒《バディ》"]
alice "|有栖川《ありすがわ》アリス"

alice --> "猫乃わん太" : "信頼"
"猫乃《ねこの》わん太" -.-> "有栖川アリス" : "忠誠"
note for "猫乃わん太" "主人公の仲間"
`;

    const ir = parseNovelaidraw(dsl);
    // 名寄せされて wanta と alice の 2 ノードのみになること
    expect(ir.nodes).toHaveLength(2);
    const wanta = ir.nodes.find((n) => n.id === 'wanta')!;
    expect(wanta.name).toBe('猫乃《ねこの》わん太');
    expect(wanta.canonicalName).toBe('猫乃わん太');
    expect(wanta.ruby).toBeUndefined();

    expect(ir.edges).toHaveLength(2);
    expect(ir.edges[0]).toMatchObject({ from: 'alice', to: 'wanta', label: '信頼' });
    expect(ir.edges[1]).toMatchObject({ from: 'wanta', to: 'alice', label: '忠誠' });

    expect(ir.notes).toHaveLength(1);
    expect(ir.notes[0]).toMatchObject({ targetId: 'wanta', text: '主人公の仲間' });
  });

  it('ID未省略の文字列参照がルビ無し先・ルビ付き後の順でも同一ノードに統合・昇格される', () => {
    const dsl = `relation
"猫乃わん太" --> alice : "呼びかけ"
"猫乃《ねこの》わん太" ==> alice : "《《決意》》"
`;
    const ir = parseNovelaidraw(dsl);
    expect(ir.nodes.map((n) => n.id)).toEqual(['猫乃わん太', 'alice']);
    const wanta = ir.nodes[0];
    expect(wanta.name).toBe('猫乃《ねこの》わん太');
    expect(wanta.canonicalName).toBe('猫乃わん太');
    expect(ir.edges.every((e) => e.from === '猫乃わん太')).toBe(true);
  });
});

describe('Shorthand syntax: unquoted Japanese IDs & omitted attribute keys (Phase 3)', () => {
  it('英語ID定義・引用符・属性キーを省略して人物相関図を直接記述できる', () => {
    const dsl = `relation
有栖川《ありすがわ》アリス [名探偵, "#38bdf8"]
猫乃《ねこの》わん太 [|相棒《バディ》]

有栖川アリス --> 猫乃わん太 : 信頼 [ally]
note for 猫乃わん太 : 主人公の相棒
`;
    const ir = parseNovelaidraw(dsl);
    expect(ir.nodes).toHaveLength(2);
    expect(ir.nodes[0]).toMatchObject({
      id: '有栖川アリス',
      name: '有栖川《ありすがわ》アリス',
      canonicalName: '有栖川アリス',
      role: '名探偵',
      color: '#38bdf8'
    });
    expect(ir.nodes[1]).toMatchObject({
      id: '猫乃わん太',
      name: '猫乃《ねこの》わん太',
      role: '|相棒《バディ》'
    });
    expect(ir.edges[0]).toMatchObject({
      from: '有栖川アリス',
      to: '猫乃わん太',
      label: '信頼',
      type: 'ally'
    });
    expect(ir.notes[0]).toMatchObject({
      targetId: '猫乃わん太',
      text: '主人公の相棒'
    });
  });

  it('家系図で日本語名・属性キー省略・日本語ステータス(故人)を解釈できる', () => {
    const dsl = `family
アルフレッド王 [初代国王, 故人]
エリザベス王妃 [正室, 故人]
アルフレッド王 === エリザベス王妃 -> エドワード, メアリー
`;
    const ir = parseNovelaidraw(dsl);
    expect(ir.nodes[0]).toMatchObject({
      id: 'アルフレッド王',
      role: '初代国王',
      status: 'deceased'
    });
    expect(ir.unions[0]).toMatchObject({
      partners: ['アルフレッド王', 'エリザベス王妃'],
      marriageKind: '===',
      childKind: '->',
      children: ['エドワード', 'メアリー']
    });
  });

  it('間取り図で日本語部屋名・数字始まり部屋名・省略属性・日本語ドア/窓属性を解釈できる', () => {
    const dsl = `floor
room 書斎 [2x2] {
  window 北窓 [N, 施錠]
  item 丸テーブル [E, circle]
  item 燭台 [C, mark]
  person 館の主人 [C, 被害者, 故人]
  note for 館の主人 : 後頭部に打撲痕
}
room 2階廊下 [4x1] {
  person アリス [W, 探偵]
}
2階廊下 -- 書斎 : door [N, in-left, 施錠, 内側から施錠]
2階廊下 -- 客室 : 隠し通路 [東]
`;
    const ir = parseNovelaidraw(dsl);
    const study = ir.rooms.find((r) => r.id === '書斎')!;
    expect(study).toMatchObject({ gridW: 2, gridH: 2 });
    expect(study.windows[0]).toMatchObject({ label: '北窓', wall: 'N', status: 'locked' });
    expect(study.items[0]).toMatchObject({ id: '丸テーブル', shape: 'circle', at: 'E' });
    expect(study.items[1]).toMatchObject({ id: '燭台', shape: 'mark', at: 'C' });

    const lord = ir.nodes.find((n) => n.id === '館の主人')!;
    expect(lord).toMatchObject({ role: '被害者', status: 'deceased', at: 'C' });
    expect(ir.rooms.find((r) => r.id === '2階廊下')).toMatchObject({ gridW: 4, gridH: 1 });

    expect(ir.connections[0]).toMatchObject({
      from: '2階廊下',
      to: '書斎',
      kind: 'door',
      dir: 'N',
      open: 'in-left',
      status: 'locked',
      label: '内側から施錠'
    });
    expect(ir.connections[1]).toMatchObject({
      from: '2階廊下',
      to: '客室',
      kind: 'door',
      dir: 'E',
      label: '隠し通路'
    });
  });
});

describe('Preprocess semicolon, aliases & /n multiline (Phase 4)', () => {
  it('preprocessDsl が空行・ヘッダー・ブロック開始/終了・未閉鎖引用符を除き行末に ; を補完できる', () => {
    const body = [
      'relation',
      '// コメント行',
      'group hero "勇者一行" {',
      '  alice "アリス" [勇者] // 行末コメント',
      '  bob "ボブ" [',
      '    role: "魔法使い"',
      '  ]',
      '}',
      'carol "未閉鎖'
    ].join('\n');

    expect(preprocessDsl(body)).toBe([
      'relation',
      '// コメント行',
      'group hero "勇者一行" {',
      '  alice "アリス" [勇者]; // 行末コメント',
      '  bob "ボブ" [',
      '    role: "魔法使い"',
      '  ];',
      '}',
      'carol "未閉鎖'
    ].join('\n'));
  });

  it('ID+表示名+エイリアス、引用符始まり、日本語始まりを空白・カンマ区切りどちらでも解釈し2パス名寄せできる', () => {
    const dsl = `relation
// 先に関係線・メモを書いて後からエイリアス宣言しても名寄せされる
アリス --> わん太 : 信頼 [ally]
ねこわん -.-> レイ : 情報共有
note for レイ : "極秘捜査中/nアリスに協力"

wanta "猫乃《ねこの》わん太","わん太" ねこわん [role: "|相棒《バディ》"]
alice "有栖川《ありすがわ》アリス" アリス [名探偵]
"神崎《かんざき》レイ" レイ [捜査一課]

// 既出エイリアスへの後付け属性で元のルビ付き表示名を上書きしない
わん太 [color: "#f59e0b"]
`;
    const ir = parseNovelaidraw(dsl);
    expect(ir.nodes).toHaveLength(3);

    const alice = ir.nodes.find((n) => n.id === 'alice')!;
    const wanta = ir.nodes.find((n) => n.id === 'wanta')!;
    const rei = ir.nodes.find((n) => n.id === '神崎レイ')!;

    expect(alice).toMatchObject({
      id: 'alice',
      name: '有栖川《ありすがわ》アリス',
      aliases: ['アリス'],
      role: '名探偵'
    });
    expect(wanta).toMatchObject({
      id: 'wanta',
      name: '猫乃《ねこの》わん太',
      aliases: ['わん太', 'ねこわん'],
      role: '|相棒《バディ》',
      color: '#f59e0b'
    });
    expect(rei).toMatchObject({
      id: '神崎レイ',
      name: '神崎《かんざき》レイ',
      canonicalName: '神崎レイ',
      aliases: ['レイ'],
      role: '捜査一課'
    });

    expect(ir.edges[0]).toMatchObject({ from: 'alice', to: 'wanta', label: '信頼' });
    expect(ir.edges[1]).toMatchObject({ from: 'wanta', to: '神崎レイ', label: '情報共有' });
    expect(ir.notes[0]).toMatchObject({ targetId: '神崎レイ', text: '極秘捜査中/nアリスに協力' });
    expect(splitDisplayLines(ir.notes[0].text)).toEqual(['極秘捜査中', 'アリスに協力']);
  });

  it('家系図・間取り図でも部屋・人物エイリアス、空白区切り子ノード、明示的セミコロンを解釈できる', () => {
    const familyDsl = `family
アルフレッド王 王さま [初代国王, 故人]; エリザベス王妃 王妃 [正室, 故人]
王さま === 王妃 -> エドワード メアリー
`;
    const famIr = parseNovelaidraw(familyDsl);
    expect(famIr.nodes).toHaveLength(4);
    expect(famIr.unions[0]).toMatchObject({
      partners: ['アルフレッド王', 'エリザベス王妃'],
      children: ['エドワード', 'メアリー']
    });

    const floorDsl = `floor
room study "書斎（密室）" 書斎 [2x2] {
  person lord "館の主人" 主人 [C, 被害者, 故人]
  item memo "メモ/n暗号" [SW]
}
room hall "2階廊下" 廊下 [4x1]
廊下 -- 書斎 : door [N, 施錠]
note for 主人 : 発見時すでに死亡
`;
    const flIr = parseNovelaidraw(floorDsl);
    expect(flIr.rooms).toHaveLength(2);
    expect(flIr.connections[0]).toMatchObject({ from: 'hall', to: 'study' });
    expect(flIr.notes[0]).toMatchObject({ targetId: 'lord', roomId: 'study' });
  });

  it('矢印の後ろで途中切れになった行では内部セミコロンを露出せず日本語エラーを返す', () => {
    const incomplete = `relation
alice "アリス"
alice -->`;
    const diags = validate(incomplete);
    expect(diags).toHaveLength(1);
    expect(diags[0].line).toBe(3);
    expect(diags[0].message).toContain('文が途中で終わっています');
    expect(diags[0].lineText).toBe('alice -->');
  });

  it('フロントマターの layout（日本語: レイアウト）の指定と不正値エラーを解釈できる', () => {
    const org = parseNovelaidraw(`---
layout: organic
---
relation
alice "アリス"`);
    expect(org.metadata.layout).toBe('organic');

    const lay = parseNovelaidraw(`---
レイアウト: 階層
---
relation
alice "アリス"`);
    expect(lay.metadata.layout).toBe('layered');

    const orgJp = parseNovelaidraw(`---
レイアウト: 全方位
---
relation
alice "アリス"`);
    expect(orgJp.metadata.layout).toBe('organic');

    const badDiags = validate(`---
title: テスト
layout: invalid-mode
---
relation
alice "アリス"`);
    expect(badDiags).toHaveLength(1);
    expect(badDiags[0].kind).toBe('frontmatter');
    expect(badDiags[0].line).toBe(3);
    expect(badDiags[0].message).toContain('未対応のレイアウト指定');
  });

  it('相関図・家系図・間取り図で who/person キーワード・括弧なし key:value・{} プロパティブロックを統一受理できる', () => {
    const relDsl = `relation
who alice "有栖川《ありすがわ》アリス" アリス role: "|勇者《ブレイブ》" color: "#38bdf8"
person bob "ボブ" {
  role: "魔法使い"
  color: "#ef4444"
}
アリス --> ボブ : "信頼" color: "#22c55e"
`;
    const relIr = parseNovelaidraw(relDsl);
    expect(relIr.nodes).toHaveLength(2);
    const alice = relIr.nodes.find((n) => n.id === 'alice')!;
    expect(alice.role).toBe('|勇者《ブレイブ》');
    expect(alice.color).toBe('#38bdf8');
    expect(alice.aliases).toContain('アリス');

    const bob = relIr.nodes.find((n) => n.id === 'bob')!;
    expect(bob.role).toBe('魔法使い');
    expect(bob.color).toBe('#ef4444');
    expect(relIr.edges[0].color).toBe('#22c55e');

    const famDsl = `family
who king "国王" {
  status: deceased
  color: "#f59e0b"
}
person queen "王妃" color: "#ec4899"
king === queen -> prince
`;
    const famIr = parseNovelaidraw(famDsl);
    expect(famIr.nodes.find((n) => n.id === 'king')?.status).toBe('deceased');
    expect(famIr.nodes.find((n) => n.id === 'queen')?.color).toBe('#ec4899');
    expect(famIr.unions).toHaveLength(1);

    const floorDsl = `floor
room 書斎 size: 2x2 color: "#334155" {
  who 館の主人 {
    at: C
    role: "被害者"
    status: deceased
  }
}
`;
    const floorIr = parseNovelaidraw(floorDsl);
    expect(floorIr.rooms[0].gridW).toBe(2);
    expect(floorIr.rooms[0].color).toBe('#334155');
    expect(floorIr.nodes[0]).toMatchObject({
      name: '館の主人',
      role: '被害者',
      status: 'deceased',
      at: 'C'
    });
  });
});

describe('Diagram type specification (frontmatter & upper-layer options)', () => {
  it('フロントマター type / kind / 図種 により全6図種を本文先頭キーワード行なしで解析できる', () => {
    const rel = parse(`---
type: relation
---
alice "アリス"
bob "ボブ"
alice --> bob : 信頼
`);
    expect(rel.kind).toBe('relation');
    expect(rel.nodes).toHaveLength(2);
    expect(rel.edges).toHaveLength(1);

    const fam = parse(`---
kind: family
---
king "国王"
queen "王妃"
king === queen -> prince "王子"
`);
    expect(fam.kind).toBe('family');
    expect(fam.unions).toHaveLength(1);

    const fl = parse(`---
図種: 間取り図
---
room 書斎 [2x2]
room 廊下 [1x2]
書斎 -- 廊下 [dir: R]
`);
    expect(fl.kind).toBe('floor');
    expect(fl.rooms).toHaveLength(2);

    const pl = parse(`---
タイプ: プロット
---
scene 第1章 {
  when: 2026/12/04 21:00
  who: アリス
  what: "書斎へ入る"
}
`);
    expect(pl.kind).toBe('plot');
    expect(pl.plot?.scenes).toHaveLength(1);

    const mp = parse(`---
type: map
---
capital "王都" [icon: Crown]
port "港町" [icon: Anchor]
capital -- port : road [dir: E]
`);
    expect(mp.kind).toBe('map');
    expect(mp.map?.places).toHaveLength(2);

    const pn = parse(`---
type: panel
---
core "基本剣術" [at: "0"]
slash "斬撃" [at: "1:1"]
core --> slash
`);
    expect(pn.kind).toBe('panel');
    expect(pn.panel?.nodes).toHaveLength(2);
  });

  it('上位オプション (parse / validate / render) で本文先頭キーワード行なしのDSLを処理できる', async () => {
    const relationBody = `alice "アリス"
bob "ボブ"
alice --> bob : 協力`;
    expect(validate(relationBody, { type: 'relation' })).toHaveLength(0);
    const ir = parse(relationBody, { type: 'relation' });
    expect(ir.kind).toBe('relation');
    expect(ir.edges).toHaveLength(1);

    const svg = await render(relationBody, { type: 'relation' });
    expect(svg).toContain('<svg');
    expect(svg).toContain('アリス');

    const plotBody = `scene 導入 {
  when: 2026/12/05 朝
  who: ボブ
  - "旅立ち"
}`;
    const plotRes = await renderResult(plotBody, { type: 'plot' });
    expect(plotRes.hasError).toBe(false);
    expect(plotRes.svg).toContain('旅立ち');
  });

  it('上位オプション type はフロントマター type および本文先頭キーワード行より優先して上書きする', () => {
    const dsl = `---
type: family
---
family
alice "アリス"
bob "ボブ"
alice --> bob : 信頼
`;
    const ir = parse(dsl, { type: 'relation' });
    expect(ir.kind).toBe('relation');
    expect(ir.edges).toHaveLength(1);
  });

  it('上位オプション未指定時にフロントマター type と本文先頭キーワード行が不整合ならエラー報告する（案B）', () => {
    const mismatched = `---
type: family
---
relation
alice "アリス"
`;
    const diags = validate(mismatched);
    expect(diags).toHaveLength(1);
    expect(diags[0]).toMatchObject({
      kind: 'parser',
      line: 4
    });
    expect(diags[0].message).toContain('family');
    expect(diags[0].message).toContain('relation');
    expect(() => parse(mismatched)).toThrow(NovelaidrawError);

    // 一致している場合は正常にパースできる
    const matched = `---
type: relation
---
relation
alice "アリス"
`;
    expect(validate(matched)).toHaveLength(0);
    expect(parse(matched).kind).toBe('relation');
  });

  it('フロントマターの type が不正値のときは正確な行番号で frontmatter エラーを返す', () => {
    const bad = `---
title: テスト
type: unknown_kind
---
alice "アリス"
`;
    const diags = validate(bad);
    expect(diags).toHaveLength(1);
    expect(diags[0]).toMatchObject({
      kind: 'frontmatter',
      line: 3
    });
    expect(diags[0].message).toContain('未対応の図種');
  });

  it('先頭キーワード省略時にエラーが起きても元テキストの正確な1始まり行番号を保持する', () => {
    const withFrontmatter = `---
type: relation
---
alice "アリス"
bob "ボブ`;
    const fmDiags = validate(withFrontmatter);
    expect(fmDiags.length).toBeGreaterThanOrEqual(1);
    expect(fmDiags[0].line).toBe(5);

    const withOverride = `alice "アリス"
bob "ボブ`;
    const ovDiags = validate(withOverride, { type: 'relation' });
    expect(ovDiags.length).toBeGreaterThanOrEqual(1);
    expect(ovDiags[0].line).toBe(2);
  });

  it('detectDiagramKind と getCompletions がフロントマター type と overrideType を認識する', () => {
    const fmCode = `---
type: map
---
capital "王都"`;
    expect(detectDiagramKind(fmCode)).toBe('map');
    expect(detectDiagramKind('alice "アリス"', 'relation')).toBe('relation');
    expect(detectDiagramKind(fmCode, 'panel')).toBe('panel');

    const typeKeyCompletions = getCompletions(`---
type: 
---`, 2, 7);
    expect(typeKeyCompletions.map((c) => c.label)).toContain('panel');
    expect(typeKeyCompletions.map((c) => c.label)).toContain('map');

    const bodyCompletions = getCompletions(`alice "アリス"
`, 2, 1, 'relation');
    expect(bodyCompletions.map((c) => c.label)).toContain('group');
  });
});
