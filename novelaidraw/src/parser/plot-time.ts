import type { PlotTimePoint, PlotTimeRange } from '../types';

const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;
const MINUTES_PER_DAY = 24 * 60;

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
 * 単一の時点・粒度表現（範囲記号分割後）を解析する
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
        displayLabel: raw
      };
    }
  }

  // 2. 年月日あり（YYYY/MM/DD or YYYY-MM-DD or YYYY年M月D日、既存曜日任意、時刻任意）
  const fullDateMatch = raw.match(
    /^(\d{4})([/\-年])(\d{1,2})(?:[/\-月])(\d{1,2})日?(?:\s*[（(][日月火水木金土][）)])?(?:\s+(\d{1,2}):(\d{2}))?$/
  );
  if (fullDateMatch) {
    const year = Number(fullDateMatch[1]);
    const sep = fullDateMatch[2];
    const month = Number(fullDateMatch[3]);
    const day = Number(fullDateMatch[4]);
    const hourStr = fullDateMatch[5];
    const minStr = fullDateMatch[6];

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

    if (hourStr !== undefined && minStr !== undefined) {
      const clockMins = parseClockTime(hourStr, minStr);
      if (clockMins !== null) {
        const val = resolved.dayStartMinutes + clockMins;
        return {
          raw,
          granularity: 'datetime',
          calendar: 'gregorian',
          startValue: val,
          endValue: val,
          weekday: resolved.weekday,
          displayLabel: `${withWeekday} ${hourStr}:${minStr}`,
          datePrefix: baseDateText
        };
      }
    }

    return {
      raw,
      granularity: 'day',
      calendar: 'gregorian',
      startValue: resolved.dayStartMinutes,
      endValue: resolved.dayStartMinutes + MINUTES_PER_DAY - 1,
      weekday: resolved.weekday,
      displayLabel: withWeekday,
      datePrefix: baseDateText
    };
  }

  // 3. 年月のみ（YYYY/MM or YYYY-MM or YYYY年M月）— 曜日付与なし、月全体の帯として保持
  const yearMonthMatch = raw.match(/^(\d{4})([/\-年])(\d{1,2})月?$/);
  if (yearMonthMatch) {
    const year = Number(yearMonthMatch[1]);
    const month = Number(yearMonthMatch[3]);
    if (month >= 1 && month <= 12) {
      const firstDay = Math.floor(Date.UTC(year, month - 1, 1) / 60000);
      const lastDayNum = daysInMonth(year, month);
      const lastDayEnd = Math.floor(Date.UTC(year, month - 1, lastDayNum) / 60000) + MINUTES_PER_DAY - 1;
      return {
        raw,
        granularity: 'month',
        calendar: 'gregorian',
        startValue: firstDay,
        endValue: lastDayEnd,
        displayLabel: raw
      };
    }
  }

  // 4. 年のみ（YYYY or YYYY年）
  const yearOnlyMatch = raw.match(/^(\d{4})年?$/);
  if (yearOnlyMatch) {
    const year = Number(yearOnlyMatch[1]);
    const startVal = Math.floor(Date.UTC(year, 0, 1) / 60000);
    const endVal = Math.floor(Date.UTC(year, 11, 31) / 60000) + MINUTES_PER_DAY - 1;
    return {
      raw,
      granularity: 'year',
      calendar: 'gregorian',
      startValue: startVal,
      endValue: endVal,
      displayLabel: raw
    };
  }

  // 5. 月日のみ（MM/DD or M月D日、時刻任意）— 年を補完しない・曜日付与しない
  const monthDayMatch = raw.match(
    /^(\d{1,2})([/月])(\d{1,2})日?(?:\s+(\d{1,2}):(\d{2}))?$/
  );
  if (monthDayMatch) {
    const month = Number(monthDayMatch[1]);
    const sep = monthDayMatch[2];
    const day = Number(monthDayMatch[3]);
    const hourStr = monthDayMatch[4];
    const minStr = monthDayMatch[5];

    // 閏年 (2000) で月日の妥当性のみ検証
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
      sep === '月'
        ? `${monthDayMatch[1]}月${monthDayMatch[3]}日`
        : `${monthDayMatch[1]}/${monthDayMatch[3]}`;

    if (hourStr !== undefined && minStr !== undefined) {
      const clockMins = parseClockTime(hourStr, minStr);
      if (clockMins !== null) {
        const val = baseDayStart + clockMins;
        return {
          raw,
          granularity: 'datetime',
          calendar: 'month-day',
          startValue: val,
          endValue: val,
          displayLabel: `${baseText} ${hourStr}:${minStr}`,
          datePrefix: baseText
        };
      }
    }

    return {
      raw,
      granularity: 'day',
      calendar: 'month-day',
      startValue: baseDayStart,
      endValue: baseDayStart + MINUTES_PER_DAY - 1,
      displayLabel: baseText,
      datePrefix: baseText
    };
  }

  // 6. 相対週（Week1, Week 2, 第1週, 1週目）
  const weekMatch = raw.match(/^(?:Week\s*(\d+)|第(\d+)週|(\d+)週目)$/i);
  if (weekMatch) {
    const num = Number(weekMatch[1] ?? weekMatch[2] ?? weekMatch[3]);
    const startVal = (num - 1) * 7 * MINUTES_PER_DAY;
    const endVal = num * 7 * MINUTES_PER_DAY - 1;
    return {
      raw,
      granularity: 'relative-week',
      calendar: 'relative',
      startValue: startVal,
      endValue: endVal,
      displayLabel: raw
    };
  }

  // 7. 相対日（Day1, Day 2, 第1日, 1日目、時刻任意）
  const dayMatch = raw.match(
    /^(Day\s*(\d+)|第(\d+)日|(\d+)日目)(?:\s+(\d{1,2}):(\d{2}))?$/i
  );
  if (dayMatch) {
    const prefix = dayMatch[1];
    const num = Number(dayMatch[2] ?? dayMatch[3] ?? dayMatch[4]);
    const hourStr = dayMatch[5];
    const minStr = dayMatch[6];
    const dayStart = (num - 1) * MINUTES_PER_DAY;

    if (hourStr !== undefined && minStr !== undefined) {
      const clockMins = parseClockTime(hourStr, minStr);
      if (clockMins !== null) {
        const val = dayStart + clockMins;
        return {
          raw,
          granularity: 'relative-time',
          calendar: 'relative',
          startValue: val,
          endValue: val,
          displayLabel: `${prefix} ${hourStr}:${minStr}`,
          datePrefix: prefix
        };
      }
    }

    return {
      raw,
      granularity: 'relative-day',
      calendar: 'relative',
      startValue: dayStart,
      endValue: dayStart + MINUTES_PER_DAY - 1,
      displayLabel: prefix,
      datePrefix: prefix
    };
  }

  // 8. 解釈できない作中独自暦・呼称はそのままラベル保持
  return {
    raw,
    granularity: 'label',
    calendar: 'custom',
    displayLabel: raw
  };
}

/**
 * 緩い when 文字列（単一時点または区間 `21:00-23:00` / `2026/12/04〜2026/12/06`）を解析する
 */
export function parsePlotTimeRange(rawInput: string, parentRange?: PlotTimeRange): PlotTimeRange {
  const raw = rawInput.trim();
  const parentDatePrefix = parentRange?.start.datePrefix;

  // パターンA: 末尾が HH:MM-HH:MM または HH:MM〜HH:MM の同日時間帯（例: Day1 21:00-23:00, 2026/12/04 18:00-20:00, 21:00-23:00）
  const sameDayRangeMatch = raw.match(
    /^(.*?)\b(\d{1,2}:\d{2})\s*[-〜~]\s*(\d{1,2}:\d{2})$/
  );
  if (sameDayRangeMatch) {
    const prefix = sameDayRangeMatch[1].trim();
    const startClock = sameDayRangeMatch[2];
    const endClock = sameDayRangeMatch[3];

    const startRaw = prefix ? `${prefix} ${startClock}` : startClock;
    const startPoint = parsePlotTimePoint(startRaw, prefix ? undefined : parentDatePrefix);
    const endPoint = parsePlotTimePoint(endClock, startPoint.datePrefix ?? parentDatePrefix);

    // 終了時刻が開始時刻より小さい場合（例: 23:00-01:00）は翌日へ補正
    if (
      startPoint.startValue !== undefined &&
      endPoint.startValue !== undefined &&
      endPoint.startValue < startPoint.startValue
    ) {
      endPoint.startValue += MINUTES_PER_DAY;
      endPoint.endValue = (endPoint.endValue ?? endPoint.startValue) + MINUTES_PER_DAY;
    }

    return {
      raw,
      start: startPoint,
      end: endPoint,
      displayLabel: `${startPoint.displayLabel}-${endClock}`
    };
  }

  // パターンB: 空白付きハイフンまたは波ダッシュによる2時点区間（例: 2026/12/04 - 2026/12/06, Day1〜Day3）
  const twoPartMatch = raw.match(/^(.+?)(?:\s+-\s+|\s*[〜~]\s*)(.+)$/);
  if (twoPartMatch) {
    const startPoint = parsePlotTimePoint(twoPartMatch[1], parentDatePrefix);
    const endPoint = parsePlotTimePoint(twoPartMatch[2], startPoint.datePrefix ?? parentDatePrefix);
    return {
      raw,
      start: startPoint,
      end: endPoint,
      displayLabel: `${startPoint.displayLabel} - ${endPoint.displayLabel}`
    };
  }

  // パターンC: 単一時点／単一粒度区間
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
