import { describe, expect, it } from 'vitest';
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

# グループ定義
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
