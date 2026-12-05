import type {
  MergedPlotEvent,
  PersonNodeIR,
  PlotEntityIR,
  PlotIR,
  PlotSceneIR,
  PlotTimeRange,
  PlotWarning
} from '../types';
import { hasRubyOrBouten, stripNovelSyntax } from '../utils/novel-text';
import {
  comparePlotTimes,
  doPlotTimesOverlap,
  getNumericInterval,
  isPlotTimeContainedIn
} from './plot-time';

/**
 * 人物・フラグ・スレッド・場所の別名・ルビ除去名寄せを行うレジストリ
 */
class PlotEntityRegistry {
  private readonly entities = new Map<string, PlotEntityIR>();
  private readonly lookup = new Map<string, string>(); // `${kind}:${canonicalKey}` -> entityId

  private indexKey(kind: PlotEntityIR['kind'], raw: string): string {
    return `${kind}:${stripNovelSyntax(raw).trim().toLowerCase()}`;
  }

  register(entity: PlotEntityIR): PlotEntityIR {
    const existingId =
      this.lookup.get(this.indexKey(entity.kind, entity.id)) ??
      this.lookup.get(this.indexKey(entity.kind, entity.name)) ??
      entity.aliases.map((a) => this.lookup.get(this.indexKey(entity.kind, a))).find(Boolean);

    if (existingId) {
      const existing = this.entities.get(existingId)!;
      // ルビ付き名称があれば表示名を自動昇格
      if (!hasRubyOrBouten(existing.name) && hasRubyOrBouten(entity.name)) {
        existing.name = entity.name;
      }
      if (!existing.ruby && entity.ruby) {
        existing.ruby = entity.ruby;
      }
      if (!existing.color && entity.color) {
        existing.color = entity.color;
      }
      for (const alias of [entity.id, entity.name, ...entity.aliases]) {
        const trimmed = alias.trim();
        if (trimmed && trimmed !== existing.id && trimmed !== existing.name && !existing.aliases.includes(trimmed)) {
          existing.aliases.push(trimmed);
        }
        if (trimmed) {
          this.lookup.set(this.indexKey(entity.kind, trimmed), existing.id);
        }
      }
      return existing;
    }

    const created: PlotEntityIR = {
      ...entity,
      canonicalName: stripNovelSyntax(entity.name).trim() || entity.id,
      aliases: [...entity.aliases]
    };
    this.entities.set(created.id, created);
    for (const key of [created.id, created.name, created.canonicalName, ...created.aliases]) {
      const trimmed = key.trim();
      if (trimmed) {
        this.lookup.set(this.indexKey(created.kind, trimmed), created.id);
      }
    }
    return created;
  }

  resolve(kind: PlotEntityIR['kind'], rawRef: string): string {
    const trimmed = rawRef.trim();
    if (!trimmed) return '';
    const foundId = this.lookup.get(this.indexKey(kind, trimmed));
    if (foundId) return foundId;

    // 未登録なら新規エンティティとして登録
    const canonical = stripNovelSyntax(trimmed).trim() || trimmed;
    const created = this.register({
      id: canonical,
      kind,
      name: trimmed,
      canonicalName: canonical,
      aliases: []
    });
    return created.id;
  }

  getById(id: string): PlotEntityIR | undefined {
    return this.entities.get(id);
  }

  getAll(): PlotEntityIR[] {
    return Array.from(this.entities.values());
  }
}

function addUnique<T>(list: T[], item: T): void {
  if (!list.includes(item)) {
    list.push(item);
  }
}

/**
 * 断片群を #イベント キーで統合し、和集合マージ・矛盾検出・アリバイ検証を実行する
 */
export function mergePlotIR(rawPlot: PlotIR, sharedEntities?: PersonNodeIR[]): PlotIR {
  const registry = new PlotEntityRegistry();

  // 1. 相関図等で定義済みの人物情報があれば先に流用登録する
  if (sharedEntities) {
    for (const person of sharedEntities) {
      registry.register({
        id: person.id,
        kind: 'who',
        name: person.name,
        canonicalName: person.canonicalName ?? stripNovelSyntax(person.name),
        aliases: person.aliases ? [...person.aliases] : [],
        ruby: person.ruby,
        color: person.color
      });
    }
  }

  // 2. プロット DSL 内の明示エンティティ定義を登録
  for (const entity of rawPlot.entities) {
    registry.register(entity);
  }

  // 2.5 キーワード省略で事前定義されたエンティティを、後続シーン・断片の参照文脈から遅延評価で種別確定
  if (rawPlot.pendingEntities && rawPlot.pendingEntities.length > 0) {
    const referencedKindsByKey = new Map<string, Set<PlotEntityIR['kind']>>();
    const markRef = (kind: PlotEntityIR['kind'], rawName: string) => {
      const k = stripNovelSyntax(rawName).trim().toLowerCase();
      if (!k) return;
      const set = referencedKindsByKey.get(k) ?? new Set<PlotEntityIR['kind']>();
      set.add(kind);
      referencedKindsByKey.set(k, set);
    };

    for (const sc of rawPlot.scenes) {
      for (const w of sc.who) markRef('who', w);
      for (const p of sc.where) markRef('where', p);
      for (const t of sc.thread) markRef('thread', t);
      for (const f of sc.flag) markRef('flag', f);
    }
    for (const fr of rawPlot.fragments) {
      for (const w of fr.who) markRef('who', w);
      for (const p of fr.where) markRef('where', p);
      for (const t of fr.thread) markRef('thread', t);
      for (const f of fr.flag) markRef('flag', f);
    }
    for (const ta of rawPlot.threadAssignments) {
      markRef('thread', ta.threadId);
    }

    for (const pending of rawPlot.pendingEntities) {
      const candidateKeys = [pending.id, pending.name, pending.canonicalName, ...pending.aliases]
        .map((v) => stripNovelSyntax(v).trim().toLowerCase())
        .filter(Boolean);

      const inferredKinds = new Set<PlotEntityIR['kind']>();
      for (const ck of candidateKeys) {
        const hit = referencedKindsByKey.get(ck);
        if (hit) {
          for (const k of hit) inferredKinds.add(k);
        }
      }

      if (inferredKinds.size === 0) {
        // どこからも参照されていない場合は相関図互換として who 扱い
        registry.register({ ...pending, kind: 'who' });
      } else {
        for (const kind of inferredKinds) {
          registry.register({ ...pending, kind });
        }
      }
    }
  }

  // 3. シーン内参照を正規化
  const normalizedScenes = rawPlot.scenes.map((scene) => ({
    ...scene,
    who: scene.who.map((w) => registry.resolve('who', w)).filter(Boolean),
    where: scene.where.map((w) => registry.resolve('where', w)).filter(Boolean),
    thread: scene.thread.map((t) => registry.resolve('thread', t)).filter(Boolean),
    flag: scene.flag.map((f) => registry.resolve('flag', f)).filter(Boolean)
  }));

  // 4. thread ブロックによる #イベント -> threadId マップを構築
  const eventThreadMap = new Map<string, string[]>();
  for (const assign of rawPlot.threadAssignments) {
    const threadId = registry.resolve('thread', assign.threadId);
    const key = stripNovelSyntax(assign.eventKey).trim();
    if (!key) continue;
    const list = eventThreadMap.get(key) ?? [];
    addUnique(list, threadId);
    eventThreadMap.set(key, list);
  }

  const warnings: PlotWarning[] = [];
  const mergedEvents: MergedPlotEvent[] = [];
  const eventByKey = new Map<string, MergedPlotEvent>();

  // 各マージ済みイベントで「どの断片がどの場所を主張したか」を追跡（同一#イベントの場所食い違い判定用）
  const whereSourcesByEvent = new Map<string, Array<{ fragmentId: string; wheres: string[]; line: number }>>();

  // 5. 断片を走査して #イベント 単位で統合
  for (const frag of rawPlot.fragments) {
    const resolvedWho = frag.who.map((w) => registry.resolve('who', w)).filter(Boolean);
    const resolvedWhere = frag.where.map((w) => registry.resolve('where', w)).filter(Boolean);
    const resolvedThreads = frag.thread.map((t) => registry.resolve('thread', t)).filter(Boolean);
    const resolvedFlags = frag.flag.map((f) => registry.resolve('flag', f)).filter(Boolean);

    const normalizedEventKey = frag.eventKey ? stripNovelSyntax(frag.eventKey).trim() : undefined;
    if (normalizedEventKey) {
      const assignedThreads = eventThreadMap.get(normalizedEventKey);
      if (assignedThreads) {
        for (const t of assignedThreads) addUnique(resolvedThreads, t);
      }
    }

    let target: MergedPlotEvent;
    if (normalizedEventKey && eventByKey.has(normalizedEventKey)) {
      target = eventByKey.get(normalizedEventKey)!;
    } else {
      target = {
        id: normalizedEventKey ? `ev:${normalizedEventKey}` : `ev:frag_${frag.orderIndex}`,
        eventKey: frag.eventKey,
        sceneIds: [],
        when: undefined,
        conflictingWhens: [],
        who: [],
        where: [],
        whats: [],
        whys: [],
        hows: [],
        threads: [],
        flags: [],
        lines: [],
        orderIndex: frag.orderIndex,
        hasConflict: false,
        warningMessages: []
      };
      mergedEvents.push(target);
      if (normalizedEventKey) {
        eventByKey.set(normalizedEventKey, target);
      }
    }

    if (frag.sceneId) addUnique(target.sceneIds, frag.sceneId);
    addUnique(target.lines, frag.line);
    for (const w of resolvedWho) addUnique(target.who, w);
    for (const wh of resolvedWhere) addUnique(target.where, wh);
    if (frag.what && frag.what.trim()) addUnique(target.whats, frag.what.trim());
    if (frag.why && frag.why.trim()) addUnique(target.whys, frag.why.trim());
    if (frag.how && frag.how.trim()) addUnique(target.hows, frag.how.trim());
    for (const t of resolvedThreads) addUnique(target.threads, t);
    for (const fl of resolvedFlags) addUnique(target.flags, fl);

    // 不正日付チェック
    if (frag.when?.start.isInvalidDate || frag.when?.end?.isInvalidDate) {
      const msg = `実在しない日付が指定されています: "${frag.when.raw}"`;
      target.hasConflict = true;
      addUnique(target.warningMessages, msg);
      warnings.push({
        kind: 'invalid-date',
        message: msg,
        eventIds: [target.id],
        lines: [frag.line]
      });
    }

    // 時間の統合・矛盾判定
    if (frag.when) {
      mergeEventTime(target, frag.when, frag.line, warnings);
    }

    // 場所ソース記録
    if (resolvedWhere.length > 0) {
      const sources = whereSourcesByEvent.get(target.id) ?? [];
      sources.push({ fragmentId: frag.id, wheres: resolvedWhere, line: frag.line });
      whereSourcesByEvent.set(target.id, sources);
    }
  }

  // 6. 同一 #イベント 内で別々の断片が異なる場所を指定していないか検証
  for (const ev of mergedEvents) {
    if (!ev.eventKey) continue;
    const sources = whereSourcesByEvent.get(ev.id);
    if (!sources || sources.length < 2) continue;

    // 異なる断片同士で共通の場所が 1 つもない場合は場所矛盾として警告
    const first = sources[0];
    for (let i = 1; i < sources.length; i++) {
      const other = sources[i];
      const hasShared = first.wheres.some((w) => other.wheres.includes(w));
      if (!hasShared) {
        const w1 = first.wheres.map((id) => `@${registry.getById(id)?.name ?? id}`).join(', ');
        const w2 = other.wheres.map((id) => `@${registry.getById(id)?.name ?? id}`).join(', ');
        const msg = `#${ev.eventKey} の場所が食い違っています（${w1} vs ${w2}）`;
        ev.hasConflict = true;
        addUnique(ev.warningMessages, msg);
        warnings.push({
          kind: 'where-conflict',
          message: msg,
          eventIds: [ev.id],
          lines: [first.line, other.line]
        });
      }
    }
  }

  // 7. 同一人物の同時刻・別場所アリバイ矛盾チェック
  for (let i = 0; i < mergedEvents.length; i++) {
    const a = mergedEvents[i];
    if (!a.when || a.where.length === 0 || a.who.length === 0) continue;

    for (let j = i + 1; j < mergedEvents.length; j++) {
      const b = mergedEvents[j];
      if (!b.when || b.where.length === 0 || b.who.length === 0) continue;

      // 共通人物を抽出
      const sharedWho = a.who.filter((w) => b.who.includes(w));
      if (sharedWho.length === 0) continue;

      // 場所が完全に食い違っているか
      const sharesPlace = a.where.some((p) => b.where.includes(p));
      if (sharesPlace) continue;

      // 時刻が重なっているか（単なる年・月・季節だけの粗い帯同士での過剰誤検知を避け、day以下または一致ラベルを対象）
      const aCoarse =
        a.when.start.granularity === 'year' ||
        a.when.start.granularity === 'month' ||
        a.when.start.granularity === 'season';
      const bCoarse =
        b.when.start.granularity === 'year' ||
        b.when.start.granularity === 'month' ||
        b.when.start.granularity === 'season';
      if (aCoarse || bCoarse) continue;

      if (doPlotTimesOverlap(a.when, b.when)) {
        const personNames = sharedWho
          .map((id) => stripNovelSyntax(registry.getById(id)?.name ?? id))
          .join('・');
        const placeA = a.where.map((id) => `@${registry.getById(id)?.name ?? id}`).join('/');
        const placeB = b.where.map((id) => `@${registry.getById(id)?.name ?? id}`).join('/');
        const msg = `アリバイ矛盾: ${personNames} が ${a.when.displayLabel} に ${placeA} と ${placeB} に同時存在しています`;

        a.hasConflict = true;
        b.hasConflict = true;
        addUnique(a.warningMessages, msg);
        addUnique(b.warningMessages, msg);
        warnings.push({
          kind: 'alibi-conflict',
          message: msg,
          eventIds: [a.id, b.id],
          lines: [...a.lines, ...b.lines]
        });
      }
    }
  }

  // 8. 明示シーン未所属のイベントから自動シーンまとまり候補を生成
  const autoScenes = buildAutoScenes(mergedEvents, registry, normalizedScenes.length);
  const allScenes = [...normalizedScenes, ...autoScenes];

  return {
    entities: registry.getAll(),
    scenes: allScenes,
    fragments: rawPlot.fragments,
    threadAssignments: rawPlot.threadAssignments,
    mergedEvents,
    warnings
  };
}

/**
 * 2つの時間範囲のギャップ（分単位）を算出する（重複は 0、比較不可は null）
 */
function timeGapMinutes(a?: PlotTimeRange, b?: PlotTimeRange): number | null {
  if (!a || !b) return null;
  if (doPlotTimesOverlap(a, b)) return 0;
  const ia = getNumericInterval(a);
  const ib = getNumericInterval(b);
  if (!ia || !ib || ia.calendar !== ib.calendar) return null;
  if (ia.end < ib.start) return ib.start - ia.end;
  if (ib.end < ia.start) return ia.start - ib.end;
  return 0;
}

/**
 * 明示的な scene 宣言に属さないイベントを、時刻の近さ・場所一致・人物重なりから自動シーン候補へまとめる
 */
function buildAutoScenes(
  mergedEvents: MergedPlotEvent[],
  registry: PlotEntityRegistry,
  existingSceneCount: number
): PlotSceneIR[] {
  const unassigned = mergedEvents
    .filter((ev) => ev.sceneIds.length === 0)
    .sort((a, b) => comparePlotTimes(a.when, b.when, a.orderIndex, b.orderIndex));

  if (unassigned.length === 0) return [];

  const AUTO_PROXIMITY_MINUTES = 60;

  interface AutoCluster {
    events: MergedPlotEvent[];
    whos: Set<string>;
    wheres: Set<string>;
    threads: Set<string>;
    flags: Set<string>;
  }

  const clusters: AutoCluster[] = [];

  for (const ev of unassigned) {
    let matched: AutoCluster | undefined;

    for (const cluster of clusters) {
      const sharesPlace = ev.where.some((p) => cluster.wheres.has(p));
      const sharesWho = ev.who.some((w) => cluster.whos.has(w));

      const isCloseInTime = cluster.events.some((cev) => {
        const gap = timeGapMinutes(ev.when, cev.when);
        return gap !== null && gap <= AUTO_PROXIMITY_MINUTES;
      });
      const overlapsInTime = cluster.events.some((cev) => doPlotTimesOverlap(ev.when, cev.when));

      // 場所一致＋時刻近接（60分以内）、または時刻重複＋人物重なりで同一自動シーン候補へ統合
      if ((sharesPlace && isCloseInTime) || (overlapsInTime && sharesWho)) {
        matched = cluster;
        break;
      }
    }

    if (!matched) {
      matched = {
        events: [],
        whos: new Set<string>(),
        wheres: new Set<string>(),
        threads: new Set<string>(),
        flags: new Set<string>()
      };
      clusters.push(matched);
    }

    matched.events.push(ev);
    for (const w of ev.who) matched.whos.add(w);
    for (const p of ev.where) matched.wheres.add(p);
    for (const t of ev.threads) matched.threads.add(t);
    for (const f of ev.flags) matched.flags.add(f);
  }

  return clusters.map((cluster, idx) => {
    const sceneId = `__auto_scene_${idx + 1}`;
    const firstEv = cluster.events[0];
    const placeNames = Array.from(cluster.wheres).map(
      (id) => stripNovelSyntax(registry.getById(id)?.name ?? id)
    );
    const labelBase =
      placeNames.length > 0
        ? `@${placeNames[0]}`
        : firstEv.when?.displayLabel ?? firstEv.whats[0] ?? `シーン候補 ${idx + 1}`;

    for (const ev of cluster.events) {
      addUnique(ev.sceneIds, sceneId);
    }

    return {
      id: sceneId,
      name: labelBase,
      when: firstEv.when,
      who: Array.from(cluster.whos),
      where: Array.from(cluster.wheres),
      thread: Array.from(cluster.threads),
      flag: Array.from(cluster.flags),
      line: firstEv.lines[0] ?? 1,
      orderIndex: existingSceneCount + idx,
      isAuto: true
    };
  });
}

/**
 * 同一イベントに複数断片から when が指定されたときのマージ＆矛盾検出
 */
function mergeEventTime(
  target: MergedPlotEvent,
  candidate: PlotTimeRange,
  line: number,
  warnings: PlotWarning[]
): void {
  if (!target.when) {
    target.when = candidate;
    return;
  }

  // 親シーンの広い区間 (Day1 21:00-23:00) に対し内部の具体的時刻 (Day1 21:00) が来た場合は詳細側へ精緻化
  if (isPlotTimeContainedIn(candidate, target.when)) {
    target.when = candidate;
    return;
  }
  if (isPlotTimeContainedIn(target.when, candidate)) {
    return;
  }
  if (doPlotTimesOverlap(target.when, candidate)) {
    return;
  }

  // 交わらない時刻同士 → 上書きせず両方保持し、矛盾として警告
  if (!target.conflictingWhens.some((w) => w.raw === candidate.raw)) {
    target.conflictingWhens.push(candidate);
  }
  const label = target.eventKey ? `#${target.eventKey}` : target.whats[0] ?? target.id;
  const msg = `${label} の時刻が食い違っています（${target.when.displayLabel} vs ${candidate.displayLabel}）`;
  target.hasConflict = true;
  addUnique(target.warningMessages, msg);
  warnings.push({
    kind: 'time-conflict',
    message: msg,
    eventIds: [target.id],
    lines: [...target.lines, line]
  });
}
