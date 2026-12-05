import type { PlotTimeParts, PlotTimePoint, PlotTimeRange } from '../types';

const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;
const MINUTES_PER_DAY = 24 * 60;

/**
 * 季節の年内ソート区間（月 1〜12 ベース: 春=1〜3, 夏=4〜6, 秋=7〜9, 冬=10〜12 として 春 < 夏 < 秋 < 冬 を保証）
 */
const SEASON_MONTH_SPAN: Record<string, [number, number]> = {
  初春: [1, 1],
  春: [1, 3],
  spring: [1, 3],
  晩春: [3, 3],
  初夏: [4, 4],
  夏: [4, 6],
  summer: [4, 6],
  真夏: [5, 5],
  晩夏: [6, 6],
  初秋: [7, 7],
  秋: [7, 9],
  autumn: [7, 9],
  fall: [7, 9],
  晩秋: [9, 9],
  初冬: [10, 10],
  冬: [10, 12],
  winter: [10, 12],
  真冬: [11, 11],
  晩冬: [12, 12]
};

/**
 * 月内の旬ソート区間（日 1〜末日ベース）
 */
const DECADE_DAY_SPAN: Record<string, [number, number]> = {
  上旬: [1, 10],
  初旬: [1, 10],
  中旬: [11, 20],
  下旬: [21, 31],
  末: [25, 31]
};

/**
 * 1日の中の時間帯ソート区間（分単位 [startMin, endMin]）
 */
const PERIOD_MINUTE_SPAN: Record<string, [number, number]> = {
  未明: [0, 4 * 60 + 59],
  明け方: [3 * 60, 5 * 60 + 59],
  早朝: [5 * 60, 6 * 60 + 59],
  朝: [6 * 60, 9 * 60 + 59],
  morning: [6 * 60, 9 * 60 + 59],
  午前: [0, 11 * 60 + 59],
  am: [0, 11 * 60 + 59],
  正午: [12 * 60, 12 * 60 + 59],
  昼: [11 * 60, 14 * 60 + 59],
  noon: [11 * 60, 14 * 60 + 59],
  午後: [12 * 60, 17 * 60 + 59],
  pm: [12 * 60, 17 * 60 + 59],
  夕方: [16 * 60, 18 * 60 + 59],
  夕暮れ: [16 * 60, 18 * 60 + 59],
  黄昏: [16 * 60, 18 * 60 + 59],
  evening: [16 * 60, 18 * 60 + 59],
  夜: [18 * 60, 23 * 60 + 59],
  晩: [18 * 60, 23 * 60 + 59],
  night: [18 * 60, 23 * 60 + 59],
  深夜: [22 * 60, 23 * 60 + 59],
  真夜中: [23 * 60, 23 * 60 + 59],
  midnight: [23 * 60, 23 * 60 + 59]
};

function lookupSeason(token: string): [number, number] | undefined {
  return SEASON_MONTH_SPAN[token] ?? SEASON_MONTH_SPAN[token.toLowerCase()];
}

function lookupPeriod(token: string): [number, number] | undefined {
  return PERIOD_MINUTE_SPAN[token] ?? PERIOD_MINUTE_SPAN[token.toLowerCase()];
}

function lookupDecade(token: string): [number, number] | undefined {
  return DECADE_DAY_SPAN[token];
}

/**
 * 実在するグレゴリオ暦の年月日か検証し、UTC ベースのエポック分数と日本語曜日を返す
 */
function resolveGregorianDate(
  year: number,
  month: number,
  day: number
): { valid: boolean; dayStartMinutes?: number; weekday?: string } {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false };
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { valid: false };
  }
  return {
    valid: true,
    dayStartMinutes: Math.floor(date.getTime() / 60000),
    weekday: WEEKDAYS_JA[date.getUTCDay()]
  };
}

/**
 * 指定年月の末日を返す
 */
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * HH:MM の妥当性検証と分換算（24:00 も許容）
 */
function parseClockTime(hourStr: string, minStr: string): number | null {
  const h = Number(hourStr);
  const m = Number(minStr);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  if (h === 24 && m === 0) return 24 * 60;
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/**
 * 日付・相対日の後ろに続く補助トークン群（時刻 / 時間帯 / 任意ラベル）を解析して区間とパーツを補完する
 */
function parseDaySuffixTokens(
  tailText: string,
  dayStartMinutes: number
): {
  granularity: 'datetime' | 'period' | 'day';
  startValue: number;
  endValue: number;
  period?: string;
  hour?: number;
  minute?: number;
  timeText?: string;
  subLabel?: string;
  suffixDisplay: string;
} {
  const trimmed = tailText.trim();
  if (!trimmed) {
    return {
      granularity: 'day',
      startValue: dayStartMinutes,
      endValue: dayStartMinutes + MINUTES_PER_DAY - 1,
      suffixDisplay: ''
    };
  }

  const tokens = trimmed.split(/\s+/);
  let period: string | undefined;
  let periodSpan: [number, number] | undefined;
  let hour: number | undefined;
  let minute: number | undefined;
  let timeText: string | undefined;
  let clockMins: number | null = null;
  const extraLabels: string[] = [];

  for (const tok of tokens) {
    const clockMatch = tok.match(/^(\d{1,2}):(\d{2})$/);
    if (clockMatch && clockMins === null) {
      const parsed = parseClockTime(clockMatch[1], clockMatch[2]);
      if (parsed !== null) {
        clockMins = parsed;
        hour = Number(clockMatch[1]);
        minute = Number(clockMatch[2]);
        timeText = tok;
        continue;
      }
    }
    const pSpan = lookupPeriod(tok);
    if (pSpan && !period) {
      period = tok;
      periodSpan = pSpan;
      continue;
    }
    extraLabels.push(tok);
  }

  const subLabel = extraLabels.length > 0 ? extraLabels.join(' ') : undefined;

  if (clockMins !== null) {
    const val = dayStartMinutes + clockMins;
    return {
      granularity: 'datetime',
      startValue: val,
      endValue: val,
      period,
      hour,
      minute,
      timeText,
      subLabel,
      suffixDisplay: trimmed
    };
  }

  if (periodSpan) {
    return {
      granularity: 'period',
      startValue: dayStartMinutes + periodSpan[0],
      endValue: dayStartMinutes + periodSpan[1],
      period,
      subLabel,
      suffixDisplay: trimmed
    };
  }

  return {
    granularity: 'day',
    startValue: dayStartMinutes,
    endValue: dayStartMinutes + MINUTES_PER_DAY - 1,
    subLabel,
    suffixDisplay: trimmed
  };
}

/**
 * 単一の時点・粒度表現（範囲記号分割後）を空白区切りで部分分解しつつ解析する
 */
export function parsePlotTimePoint(rawInput: string, parentDatePrefix?: string): PlotTimePoint {
  const raw = rawInput.trim();
  if (!raw) {
    return {
      raw: '',
      granularity: 'label',
      calendar: 'custom',
      displayLabel: ''
    };
  }

  // 1. 時刻のみ (例: 22:30) — 親の日付/Day プレフィックスがあれば結合して再解析
  const timeOnlyMatch = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (timeOnlyMatch) {
    const mins = parseClockTime(timeOnlyMatch[1], timeOnlyMatch[2]);
    if (mins !== null) {
      if (parentDatePrefix) {
        return parsePlotTimePoint(`${parentDatePrefix} ${raw}`);
      }
      return {
        raw,
        granularity: 'time-only',
        calendar: 'time-only',
        startValue: mins,
        endValue: mins,
        displayLabel: raw,
        parts: {
          hour: Number(timeOnlyMatch[1]),
          minute: Number(timeOnlyMatch[2]),
          timeText: raw
        }
      };
    }
  }

  // 1.5 時間帯のみ (例: 朝 / 夕方 / 深夜) — 親の日付/Day プレフィックスがあれば結合して再解析
  const soloPeriod = lookupPeriod(raw);
  if (soloPeriod) {
    if (parentDatePrefix) {
      return parsePlotTimePoint(`${parentDatePrefix} ${raw}`);
    }
    return {
      raw,
      granularity: 'period',
      calendar: 'time-only',
      startValue: soloPeriod[0],
      endValue: soloPeriod[1],
      displayLabel: raw,
      parts: { period: raw }
    };
  }

  // 2. 年月日あり（YYYY/MM/DD or YYYY-MM-DD or YYYY年M月D日、既存曜日任意、後ろに時刻・時間帯・任意ラベル可）
  const fullDateMatch = raw.match(
    /^(\d{4})([/\-年])(\d{1,2})(?:[/\-月])(\d{1,2})日?(?:\s*[（(][日月火水木金土][）)])?(?:\s+([\s\S]+))?$/
  );
  if (fullDateMatch) {
    const year = Number(fullDateMatch[1]);
    const sep = fullDateMatch[2] as '/' | '-' | '年';
    const month = Number(fullDateMatch[3]);
    const day = Number(fullDateMatch[4]);
    const tail = (fullDateMatch[5] ?? '').trim();

    const resolved = resolveGregorianDate(year, month, day);
    if (!resolved.valid || resolved.dayStartMinutes === undefined || !resolved.weekday) {
      return {
        raw,
        granularity: 'label',
        calendar: 'custom',
        displayLabel: raw,
        isInvalidDate: true
      };
    }

    const baseDateText =
      sep === '年'
        ? `${fullDateMatch[1]}年${fullDateMatch[3]}月${fullDateMatch[4]}日`
        : `${fullDateMatch[1]}${sep}${fullDateMatch[3]}${sep}${fullDateMatch[4]}`;
    const withWeekday = `${baseDateText}(${resolved.weekday})`;
    const suffix = parseDaySuffixTokens(tail, resolved.dayStartMinutes);

    const parts: PlotTimeParts = {
      year,
      month,
      day,
      weekday: resolved.weekday,
      dateSep: sep,
      yearText: fullDateMatch[1],
      monthText: fullDateMatch[3],
      dayText: fullDateMatch[4],
      period: suffix.period,
      hour: suffix.hour,
      minute: suffix.minute,
      timeText: suffix.timeText,
      subLabel: suffix.subLabel
    };

    return {
      raw,
      granularity: suffix.granularity,
      calendar: 'gregorian',
      startValue: suffix.startValue,
      endValue: suffix.endValue,
      weekday: resolved.weekday,
      displayLabel: suffix.suffixDisplay ? `${withWeekday} ${suffix.suffixDisplay}` : withWeekday,
      datePrefix: baseDateText,
      parts
    };
  }

  // 3. 年月のみ（YYYY/MM or YYYY-MM or YYYY年M月、後ろに上旬/中旬/下旬や任意ラベル可）— 曜日付与なし
  const yearMonthMatch = raw.match(/^(\d{4})([/\-年])(\d{1,2})月?(?:\s+([\s\S]+))?$/);
  if (yearMonthMatch) {
    const year = Number(yearMonthMatch[1]);
    const sep = yearMonthMatch[2] as '/' | '-' | '年';
    const month = Number(yearMonthMatch[3]);
    const tail = (yearMonthMatch[4] ?? '').trim();

    if (month >= 1 && month <= 12) {
      const lastDayNum = daysInMonth(year, month);
      const decadeSpan = tail ? lookupDecade(tail) : undefined;
      const startDay = decadeSpan ? decadeSpan[0] : 1;
      const endDay = decadeSpan ? Math.min(decadeSpan[1], lastDayNum) : lastDayNum;

      const startVal = Math.floor(Date.UTC(year, month - 1, startDay) / 60000);
      const endVal = Math.floor(Date.UTC(year, month - 1, endDay) / 60000) + MINUTES_PER_DAY - 1;

      return {
        raw,
        granularity: 'month',
        calendar: 'gregorian',
        startValue: startVal,
        endValue: endVal,
        displayLabel: raw,
        parts: {
          year,
          month,
          dateSep: sep,
          yearText: yearMonthMatch[1],
          monthText: yearMonthMatch[3],
          subLabel: tail || undefined
        }
      };
    }
  }

  // 4. 年のみ、または年＋季節／任意補助ラベル（例: 2027, 2027年, 2027 冬, 2027年 春）
  const yearMatch = raw.match(/^(\d{4})(年)?(?:\s+([\s\S]+))?$/);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    const yearText = yearMatch[2] ? `${yearMatch[1]}年` : yearMatch[1];
    const tail = (yearMatch[3] ?? '').trim();

    if (!tail) {
      const startVal = Math.floor(Date.UTC(year, 0, 1) / 60000);
      const endVal = Math.floor(Date.UTC(year, 11, 31) / 60000) + MINUTES_PER_DAY - 1;
      return {
        raw,
        granularity: 'year',
        calendar: 'gregorian',
        startValue: startVal,
        endValue: endVal,
        displayLabel: raw,
        parts: { year, yearText }
      };
    }

    const tailTokens = tail.split(/\s+/);
    let season: string | undefined;
    let seasonSpan: [number, number] | undefined;
    const extra: string[] = [];
    for (const tok of tailTokens) {
      const sp = lookupSeason(tok);
      if (sp && !season) {
        season = tok;
        seasonSpan = sp;
      } else {
        extra.push(tok);
      }
    }

    if (seasonSpan) {
      const [startMonth, endMonth] = seasonSpan;
      const startVal = Math.floor(Date.UTC(year, startMonth - 1, 1) / 60000);
      const endDay = daysInMonth(year, endMonth);
      const endVal = Math.floor(Date.UTC(year, endMonth - 1, endDay) / 60000) + MINUTES_PER_DAY - 1;
      return {
        raw,
        granularity: 'season',
        calendar: 'gregorian',
        startValue: startVal,
        endValue: endVal,
        displayLabel: raw,
        parts: {
          year,
          yearText,
          season,
          subLabel: extra.length > 0 ? extra.join(' ') : undefined
        }
      };
    }

    // 季節以外の任意補助ラベル付き年（例: 2027 前半）
    const startVal = Math.floor(Date.UTC(year, 0, 1) / 60000);
    const endVal = Math.floor(Date.UTC(year, 11, 31) / 60000) + MINUTES_PER_DAY - 1;
    return {
      raw,
      granularity: 'year',
      calendar: 'gregorian',
      startValue: startVal,
      endValue: endVal,
      displayLabel: raw,
      parts: {
        year,
        yearText,
        subLabel: tail
      }
    };
  }

  // 5. 月日のみ（MM/DD or M月D日、後ろに時刻・時間帯・任意ラベル可）— 年を補完しない・曜日付与しない
  const monthDayMatch = raw.match(
    /^(\d{1,2})([/月])(\d{1,2})日?(?:\s+([\s\S]+))?$/
  );
  if (monthDayMatch) {
    const month = Number(monthDayMatch[1]);
    const sep = monthDayMatch[2] as '/' | '年';
    const day = Number(monthDayMatch[3]);
    const tail = (monthDayMatch[4] ?? '').trim();

    const check = resolveGregorianDate(2000, month, day);
    if (!check.valid) {
      return {
        raw,
        granularity: 'label',
        calendar: 'custom',
        displayLabel: raw,
        isInvalidDate: true
      };
    }

    const baseDayStart = (month * 32 + day) * MINUTES_PER_DAY;
    const baseText =
      monthDayMatch[2] === '月'
        ? `${monthDayMatch[1]}月${monthDayMatch[3]}日`
        : `${monthDayMatch[1]}/${monthDayMatch[3]}`;
    const suffix = parseDaySuffixTokens(tail, baseDayStart);

    return {
      raw,
      granularity: suffix.granularity,
      calendar: 'month-day',
      startValue: suffix.startValue,
      endValue: suffix.endValue,
      displayLabel: suffix.suffixDisplay ? `${baseText} ${suffix.suffixDisplay}` : baseText,
      datePrefix: baseText,
      parts: {
        month,
        day,
        dateSep: monthDayMatch[2] === '月' ? '年' : sep,
        monthText: monthDayMatch[1],
        dayText: monthDayMatch[3],
        period: suffix.period,
        hour: suffix.hour,
        minute: suffix.minute,
        timeText: suffix.timeText,
        subLabel: suffix.subLabel
      }
    };
  }

  // 6. 相対週（Week1, Week 2, 第1週, 1週目、後ろに任意ラベル可）
  const weekMatch = raw.match(/^(Week\s*(\d+)|第(\d+)週|(\d+)週目)(?:\s+([\s\S]+))?$/i);
  if (weekMatch) {
    const prefix = weekMatch[1];
    const num = Number(weekMatch[2] ?? weekMatch[3] ?? weekMatch[4]);
    const tail = (weekMatch[5] ?? '').trim();
    const startVal = (num - 1) * 7 * MINUTES_PER_DAY;
    const endVal = num * 7 * MINUTES_PER_DAY - 1;
    return {
      raw,
      granularity: 'relative-week',
      calendar: 'relative',
      startValue: startVal,
      endValue: endVal,
      displayLabel: raw,
      parts: {
        eraOrRelative: prefix,
        subLabel: tail || undefined
      }
    };
  }

  // 7. 相対日（Day1, Day 2, 第1日, 1日目、後ろに時刻・時間帯・任意ラベル可）
  const dayMatch = raw.match(
    /^(Day\s*(\d+)|第(\d+)日|(\d+)日目)(?:\s+([\s\S]+))?$/i
  );
  if (dayMatch) {
    const prefix = dayMatch[1];
    const num = Number(dayMatch[2] ?? dayMatch[3] ?? dayMatch[4]);
    const tail = (dayMatch[5] ?? '').trim();
    const dayStart = (num - 1) * MINUTES_PER_DAY;
    const suffix = parseDaySuffixTokens(tail, dayStart);
    const granularity =
      suffix.granularity === 'datetime'
        ? 'relative-time'
        : suffix.granularity === 'period'
          ? 'period'
          : 'relative-day';

    return {
      raw,
      granularity,
      calendar: 'relative',
      startValue: suffix.startValue,
      endValue: suffix.endValue,
      displayLabel: suffix.suffixDisplay ? `${prefix} ${suffix.suffixDisplay}` : prefix,
      datePrefix: prefix,
      parts: {
        eraOrRelative: prefix,
        period: suffix.period,
        hour: suffix.hour,
        minute: suffix.minute,
        timeText: suffix.timeText,
        subLabel: suffix.subLabel
      }
    };
  }

  // 8. 解釈できない作中独自暦・呼称はそのままラベル保持
  return {
    raw,
    granularity: 'label',
    calendar: 'custom',
    displayLabel: raw,
    parts: { eraOrRelative: raw }
  };
}

/**
 * 緩い when 文字列（単一時点または区間 `21:00-23:00` / `2026/12/04〜2026/12/06`）を解析する
 */
export function parsePlotTimeRange(rawInput: string, parentRange?: PlotTimeRange): PlotTimeRange {
  const raw = rawInput.trim();
  const parentDatePrefix = parentRange?.start.datePrefix;

  // パターンA: 末尾が HH:MM-HH:MM または HH:MM〜HH:MM の同日時間帯
  const sameDayRangeMatch = raw.match(
    /^(.*?)\b(\d{1,2}:\d{2})\s*[-〜~]\s*(\d{1,2}:\d{2})$/
  );
  if (sameDayRangeMatch) {
    const prefix = sameDayRangeMatch[1].trim();
    const startClock = sameDayRangeMatch[2];
    const endClock = sameDayRangeMatch[3];
    const startPoint = parsePlotTimePoint(prefix ? `${prefix} ${startClock}` : startClock, parentDatePrefix);
    const effectivePrefix = startPoint.datePrefix ?? parentDatePrefix;
    const endPoint = parsePlotTimePoint(effectivePrefix ? `${effectivePrefix} ${endClock}` : endClock);
    const displayLabel = `${startPoint.displayLabel}-${endClock}`;
    return {
      raw,
      start: startPoint,
      end: endPoint,
      displayLabel
    };
  }

  // パターンB: `〜` / `~` / ` - `（空白付きハイフン）による一般範囲
  const generalRangeMatch = raw.match(/^(.+?)(?:\s*[〜~]\s*|\s+-\s+)(.+)$/);
  if (generalRangeMatch) {
    const leftRaw = generalRangeMatch[1].trim();
    const rightRaw = generalRangeMatch[2].trim();
    const startPoint = parsePlotTimePoint(leftRaw, parentDatePrefix);
    const endPoint = parsePlotTimePoint(rightRaw, startPoint.datePrefix ?? parentDatePrefix);
    return {
      raw,
      start: startPoint,
      end: endPoint,
      displayLabel: `${startPoint.displayLabel}〜${endPoint.displayLabel}`
    };
  }

  // 単一時点 / 粒度区間
  const point = parsePlotTimePoint(raw, parentDatePrefix);
  return {
    raw,
    start: point,
    displayLabel: point.displayLabel
  };
}

/**
 * 時間範囲の数値区間 [start, end] を返す（比較可能カレンダーのみ）
 */
export function getNumericInterval(range?: PlotTimeRange): {
  calendar: PlotTimePoint['calendar'];
  start: number;
  end: number;
} | null {
  if (!range) return null;
  if (range.start.startValue === undefined) return null;
  const start = range.start.startValue;
  const end =
    range.end?.endValue ??
    range.end?.startValue ??
    range.start.endValue ??
    start;
  return {
    calendar: range.start.calendar,
    start,
    end: Math.max(start, end)
  };
}

/**
 * 2つの時間指定が重なっているか（または同一か）を判定する
 */
export function doPlotTimesOverlap(a?: PlotTimeRange, b?: PlotTimeRange): boolean {
  if (!a || !b) return false;
  const ia = getNumericInterval(a);
  const ib = getNumericInterval(b);
  if (ia && ib && ia.calendar === ib.calendar) {
    return ia.start <= ib.end && ib.start <= ia.end;
  }
  return a.raw.trim() === b.raw.trim();
}

/**
 * inner の時間指定が outer の時間区間に完全に含まれるか（詳細化とみなせるか）を判定する
 */
export function isPlotTimeContainedIn(inner: PlotTimeRange, outer: PlotTimeRange): boolean {
  const ii = getNumericInterval(inner);
  const io = getNumericInterval(outer);
  if (!ii || !io || ii.calendar !== io.calendar) {
    return inner.raw.trim() === outer.raw.trim();
  }
  return io.start <= ii.start && ii.end <= io.end;
}

/**
 * 時系列比較用のコンパレーター（比較不能時は appearanceIndex にフォールバック）
 */
export function comparePlotTimes(
  a: PlotTimeRange | undefined,
  b: PlotTimeRange | undefined,
  orderA: number,
  orderB: number
): number {
  const ia = getNumericInterval(a);
  const ib = getNumericInterval(b);
  if (ia && ib && ia.calendar === ib.calendar) {
    if (ia.start !== ib.start) return ia.start - ib.start;
    if (ia.end !== ib.end) return ia.end - ib.end;
  }
  return orderA - orderB;
}

/**
 * 直前の時間点（prev）から変化があった部分だけを抜き出して表示文字列を生成する
 * （将来の時間軸差分表示・コンパクト表示用ユーティリティ）
 */
export function formatPlotTimeDiff(
  prev: PlotTimeRange | undefined,
  current: PlotTimeRange
): string {
  if (!prev) return current.displayLabel;
  const p = prev.start.parts;
  const c = current.start.parts;
  if (!p || !c) return current.displayLabel;

  // カレンダー系が異なる場合はフル表示
  if (prev.start.calendar !== current.start.calendar) {
    return current.displayLabel;
  }

  // 末尾の時刻／時間帯／補助ラベル部分を組み立て
  const tailPieces: string[] = [];
  if (c.period) tailPieces.push(c.period);
  if (c.timeText) {
    const endTime = current.end?.parts?.timeText;
    tailPieces.push(endTime && endTime !== c.timeText ? `${c.timeText}-${endTime}` : c.timeText);
  }
  if (c.subLabel) tailPieces.push(c.subLabel);
  const tailText = tailPieces.join(' ');

  // 1. 相対日・相対週（Day1 朝 → Day1 夕方 = "夕方"）
  if (c.eraOrRelative) {
    if (p.eraOrRelative === c.eraOrRelative && tailText) {
      return tailText;
    }
    return current.displayLabel;
  }

  // 2. 西暦年が一致する場合
  if (c.year !== undefined && p.year === c.year) {
    // 2a. 年＋季節（2027 春 → 2027 夏 = "夏"）
    if (c.season) {
      return c.subLabel ? `${c.season} ${c.subLabel}` : c.season;
    }

    // 2b. 年月日がすべて一致 → 時刻・時間帯・補助ラベルのみ（2026/12/04(金) 21:00 → 21:05）
    if (
      c.month !== undefined &&
      c.day !== undefined &&
      p.month === c.month &&
      p.day === c.day
    ) {
      return tailText || current.displayLabel;
    }

    // 2c. 年のみ一致して月日が変化 → 月日(曜日)＋末尾（12/05(土) 朝）
    if (c.month !== undefined && c.day !== undefined) {
      const md =
        c.dateSep === '年'
          ? `${c.monthText ?? c.month}月${c.dayText ?? c.day}日`
          : `${c.monthText ?? c.month}${c.dateSep ?? '/'}${c.dayText ?? c.day}`;
      const mdWithW = c.weekday ? `${md}(${c.weekday})` : md;
      return tailText ? `${mdWithW} ${tailText}` : mdWithW;
    }

    // 2d. 年一致・月のみ変化（2027/11 → 2027/12）
    if (c.month !== undefined) {
      const mText = `${c.monthText ?? c.month}月`;
      return c.subLabel ? `${mText} ${c.subLabel}` : mText;
    }
  }

  // 3. 年なし月日（12/04 朝 → 12/04 夜 = "夜"）
  if (
    c.year === undefined &&
    c.month !== undefined &&
    c.day !== undefined &&
    p.month === c.month &&
    p.day === c.day &&
    tailText
  ) {
    return tailText;
  }

  return current.displayLabel;
}
