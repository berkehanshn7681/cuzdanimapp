import type { Expense, PeriodType } from "../types/finance";
import {
  getCurrentPeriodKey,
  getPeriodRange as getCustomPeriodRange,
  shiftPeriod,
} from "./balancePeriod";
import {
  TURKISH_SHORT_MONTHS,
  TURKISH_WEEKDAYS_SHORT,
  formatLongDateTr,
  formatMonthYearTr,
  parseIsoDateLocal,
  toIsoDateString,
} from "./formatters";

export interface PeriodRange {
  startIso: string;
  endIso: string;
  label: string;
  dayCount: number;
}

export interface TimeSeriesPoint {
  label: string;
  fullLabel: string;
  total: number;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function getMondayOfWeek(date: Date): Date {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = d.getDay(); // 0 = Sun, 1 = Mon ...
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return d;
}

export function getPeriodRange(
  period: PeriodType,
  offset: number,
  referenceDate: Date = new Date(),
  customStartDay: number = 1
): PeriodRange {
  const base = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());

  if (period === "daily") {
    const target = addDays(base, offset);
    const iso = toIsoDateString(target);
    let label = formatLongDateTr(iso);
    if (offset === 0) label = `Bugün · ${formatLongDateTr(iso)}`;
    if (offset === -1) label = `Dün · ${formatLongDateTr(iso)}`;
    return {
      startIso: iso,
      endIso: iso,
      label,
      dayCount: 1,
    };
  }

  if (period === "weekly") {
    const monday = addDays(getMondayOfWeek(base), offset * 7);
    const sunday = addDays(monday, 6);
    const startIso = toIsoDateString(monday);
    const endIso = toIsoDateString(sunday);
    let label: string;
    if (offset === 0) {
      label = "Bu hafta";
    } else if (offset === -1) {
      label = "Geçen hafta";
    } else {
      label = `${monday.getDate()} ${TURKISH_SHORT_MONTHS[monday.getMonth()]} - ${sunday.getDate()} ${TURKISH_SHORT_MONTHS[sunday.getMonth()]} ${sunday.getFullYear()}`;
    }
    return {
      startIso,
      endIso,
      label,
      dayCount: 7,
    };
  }

  if (period === "monthly") {
    if (customStartDay > 1) {
      const activeKey = getCurrentPeriodKey(customStartDay, base);
      const targetKey = shiftPeriod(activeKey, offset);
      const customRange = getCustomPeriodRange(targetKey, customStartDay);
      return {
        startIso: customRange.startIso,
        endIso: customRange.endIso,
        label: customRange.label,
        dayCount: customRange.dayCount,
      };
    }
    const first = new Date(base.getFullYear(), base.getMonth() + offset, 1);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
    return {
      startIso: toIsoDateString(first),
      endIso: toIsoDateString(last),
      label: formatMonthYearTr(first.getFullYear(), first.getMonth()),
      dayCount: last.getDate(),
    };
  }

  // yearly
  const year = base.getFullYear() + offset;
  return {
    startIso: `${year}-01-01`,
    endIso: `${year}-12-31`,
    label: String(year),
    dayCount: (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365,
  };
}

export function isDateInRange(isoDate: string, range: PeriodRange): boolean {
  return isoDate >= range.startIso && isoDate <= range.endIso;
}

export function getExpensesInRange(expenses: Expense[], range: PeriodRange): Expense[] {
  return expenses.filter((e) => isDateInRange(e.date, range));
}

export function buildTimeSeriesForPeriod(
  expenses: Expense[],
  period: PeriodType,
  range: PeriodRange
): TimeSeriesPoint[] {
  if (period === "daily") {
    // 7-day daily context ending on selected day (never hourly, per requirements)
    const targetDay = parseIsoDateLocal(range.endIso);
    const points: TimeSeriesPoint[] = [];
    for (let i = -6; i <= 0; i++) {
      const d = addDays(targetDay, i);
      const iso = toIsoDateString(d);
      const dayTotal = expenses
        .filter((e) => e.date === iso)
        .reduce((sum, e) => sum + e.amount, 0);
      points.push({
        label: `${d.getDate()} ${TURKISH_SHORT_MONTHS[d.getMonth()]}`,
        fullLabel: formatLongDateTr(iso),
        total: Math.round(dayTotal * 100) / 100,
      });
    }
    return points;
  }

  if (period === "weekly") {
    const monday = parseIsoDateLocal(range.startIso);
    const points: TimeSeriesPoint[] = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(monday, i);
      const iso = toIsoDateString(d);
      const total = expenses
        .filter((e) => e.date === iso)
        .reduce((sum, e) => sum + e.amount, 0);
      points.push({
        label: TURKISH_WEEKDAYS_SHORT[i],
        fullLabel: formatLongDateTr(iso),
        total: Math.round(total * 100) / 100,
      });
    }
    return points;
  }

  if (period === "monthly") {
    const start = parseIsoDateLocal(range.startIso);
    const days = range.dayCount;
    const isCrossMonth = range.startIso.slice(0, 7) !== range.endIso.slice(0, 7);
    const totalsByIso = new Map<string, number>();
    for (const e of expenses) {
      if (isDateInRange(e.date, range)) {
        totalsByIso.set(e.date, (totalsByIso.get(e.date) ?? 0) + e.amount);
      }
    }
    const points: TimeSeriesPoint[] = [];
    for (let i = 0; i < days; i++) {
      const d = addDays(start, i);
      const iso = toIsoDateString(d);
      const dayNum = d.getDate();
      const shortMonth = TURKISH_SHORT_MONTHS[d.getMonth()] ?? "";
      const label =
        isCrossMonth && (i === 0 || dayNum === 1)
          ? `${dayNum} ${shortMonth}`
          : String(dayNum);
      points.push({
        label,
        fullLabel: formatLongDateTr(iso),
        total: Math.round((totalsByIso.get(iso) ?? 0) * 100) / 100,
      });
    }
    return points;
  }

  // yearly -> 12 months
  const yearPrefix = range.startIso.slice(0, 4);
  const totalsByMonth = new Array<number>(12).fill(0);
  for (const e of expenses) {
    if (e.date.startsWith(yearPrefix)) {
      const m = Number(e.date.slice(5, 7));
      if (m >= 1 && m <= 12) {
        totalsByMonth[m - 1] += e.amount;
      }
    }
  }
  return totalsByMonth.map((total, idx) => ({
    label: TURKISH_SHORT_MONTHS[idx],
    fullLabel: `${TURKISH_SHORT_MONTHS[idx]} ${yearPrefix}`,
    total: Math.round(total * 100) / 100,
  }));
}
