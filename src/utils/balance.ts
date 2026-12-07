import type {
  Expense,
  ExtraIncome,
  MonthlyBalanceConfig,
} from "../types/finance";
import {
  DEFAULT_BALANCE_START_DAY,
  getCurrentPeriodKey,
  getDaysLeftInPeriod,
  getPeriodRange as getCustomPeriodRange,
  isIsoDateInBalancePeriod,
  normalizeStartDay,
  shiftPeriod,
} from "./balancePeriod";
import { formatMonthYearTr } from "./formatters";

export type BalanceStatus = "none" | "ok" | "warning" | "exceeded";

export interface MonthlyBalanceSummary {
  monthKey: string;
  periodKey: string;
  monthLabel: string;
  periodLabel: string;
  shortLabel: string;
  startIso: string;
  endIso: string;
  startDay: number;
  dayCount: number;
  isCurrentPeriod: boolean;
  isPastPeriod: boolean;
  isFuturePeriod: boolean;
  hasBalanceConfig: boolean;
  config: MonthlyBalanceConfig | null;
  startingBalance: number;
  carryOverEnabled: boolean;
  hasPrevMonthBalance: boolean;
  carryOverAmount: number;
  extraIncomes: ExtraIncome[];
  extraIncomesTotal: number;
  totalExpenses: number;
  totalAvailable: number;
  remainingBalance: number;
  spentPercentage: number;
  status: BalanceStatus;
  isOverdrawn: boolean;
  dailySpendable: number | null;
  remainingDaysInMonth: number;
  daysLeftInPeriod: number;
}

export function getMonthKeyFromDate(
  date: Date = new Date(),
  startDay: number = 1
): string {
  return getCurrentPeriodKey(startDay, date);
}

export function getMonthKeyFromIsoDate(
  isoDate: string,
  startDay: number = 1
): string {
  return getCustomPeriodRange(isoDate, startDay).key;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  return shiftPeriod(monthKey, deltaMonths);
}

export function formatMonthKeyLabel(
  monthKey: string,
  startDay: number = 1
): string {
  if (normalizeStartDay(startDay) === 1) {
    const [yStr, mStr] = monthKey.split("-");
    return formatMonthYearTr(Number(yStr), Number(mStr) - 1);
  }
  return getCustomPeriodRange(monthKey, startDay).label;
}

export function getPeriodExpensesTotal(
  periodKey: string,
  expenses: Expense[],
  startDay: number = DEFAULT_BALANCE_START_DAY
): number {
  const range = getCustomPeriodRange(periodKey, startDay);
  const sum = expenses
    .filter((e) => isIsoDateInBalancePeriod(e.date, range))
    .reduce((acc, e) => acc + e.amount, 0);
  return Math.round(sum * 100) / 100;
}

export function getMonthExpensesTotal(
  monthKey: string,
  expenses: Expense[],
  startDay: number = 1
): number {
  return getPeriodExpensesTotal(monthKey, expenses, startDay);
}

export function getPeriodExtraIncomes(
  periodKey: string,
  extraIncomes: ExtraIncome[],
  startDay: number = DEFAULT_BALANCE_START_DAY
): { items: ExtraIncome[]; total: number } {
  const range = getCustomPeriodRange(periodKey, startDay);
  const items = extraIncomes
    .filter((inc) => isIsoDateInBalancePeriod(inc.date, range))
    .slice()
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt.localeCompare(a.createdAt);
    });
  const total =
    Math.round(items.reduce((acc, inc) => acc + inc.amount, 0) * 100) / 100;
  return { items, total };
}

export function getMonthExtraIncomes(
  monthKey: string,
  extraIncomes: ExtraIncome[],
  startDay: number = 1
): { items: ExtraIncome[]; total: number } {
  return getPeriodExtraIncomes(monthKey, extraIncomes, startDay);
}

function computeRemainingForConfig(
  periodKey: string,
  monthlyBalances: Record<string, MonthlyBalanceConfig>,
  extraIncomes: ExtraIncome[],
  expenses: Expense[],
  startDay: number,
  depth = 0
): { hasConfig: boolean; remaining: number } {
  const config = monthlyBalances[periodKey];
  if (!config || depth > 120) {
    return { hasConfig: false, remaining: 0 };
  }

  let carryOver = 0;
  if (config.carryOverFromPrev) {
    const prevKey = shiftPeriod(periodKey, -1);
    const prevResult = computeRemainingForConfig(
      prevKey,
      monthlyBalances,
      extraIncomes,
      expenses,
      startDay,
      depth + 1
    );
    if (prevResult.hasConfig) {
      carryOver = prevResult.remaining;
    }
  }

  const { total: extraTotal } = getPeriodExtraIncomes(
    periodKey,
    extraIncomes,
    startDay
  );
  const expTotal = getPeriodExpensesTotal(periodKey, expenses, startDay);
  const remaining =
    Math.round(
      (config.startingBalance + carryOver + extraTotal - expTotal) * 100
    ) / 100;

  return { hasConfig: true, remaining };
}

export function previewPreviousMonthCarryOver(
  periodKey: string,
  monthlyBalances: Record<string, MonthlyBalanceConfig>,
  extraIncomes: ExtraIncome[],
  expenses: Expense[],
  startDay: number = DEFAULT_BALANCE_START_DAY
): {
  hasPrevBalance: boolean;
  carryOverAmount: number;
  prevMonthLabel: string;
  prevPeriodLabel: string;
} {
  const prevKey = shiftPeriod(periodKey, -1);
  const prevRange = getCustomPeriodRange(prevKey, startDay);
  const prevResult = computeRemainingForConfig(
    prevKey,
    monthlyBalances,
    extraIncomes,
    expenses,
    startDay
  );
  return {
    hasPrevBalance: prevResult.hasConfig,
    carryOverAmount: prevResult.hasConfig ? prevResult.remaining : 0,
    prevMonthLabel: prevRange.label,
    prevPeriodLabel: prevRange.label,
  };
}

export function calculateMonthlyBalanceSummary(
  periodKey: string,
  monthlyBalances: Record<string, MonthlyBalanceConfig>,
  extraIncomes: ExtraIncome[],
  expenses: Expense[],
  referenceDate: Date = new Date(),
  startDay: number = DEFAULT_BALANCE_START_DAY
): MonthlyBalanceSummary {
  const safeStartDay = normalizeStartDay(startDay);
  const range = getCustomPeriodRange(periodKey, safeStartDay);
  const config = monthlyBalances[periodKey] ?? null;
  const hasBalanceConfig = Boolean(config);
  const startingBalance = config ? config.startingBalance : 0;
  const carryOverEnabled = Boolean(config?.carryOverFromPrev);

  const prevPreview = previewPreviousMonthCarryOver(
    periodKey,
    monthlyBalances,
    extraIncomes,
    expenses,
    safeStartDay
  );

  const carryOverAmount =
    carryOverEnabled && prevPreview.hasPrevBalance
      ? prevPreview.carryOverAmount
      : 0;

  const { items: periodExtraIncomes, total: extraIncomesTotal } =
    getPeriodExtraIncomes(periodKey, extraIncomes, safeStartDay);
  const totalExpenses = getPeriodExpensesTotal(
    periodKey,
    expenses,
    safeStartDay
  );

  const totalAvailable =
    Math.round((startingBalance + carryOverAmount + extraIncomesTotal) * 100) /
    100;
  const remainingBalance =
    Math.round((totalAvailable - totalExpenses) * 100) / 100;

  let spentPercentage = 0;
  if (totalAvailable > 0) {
    spentPercentage = Math.max(
      0,
      Math.round((totalExpenses / totalAvailable) * 100)
    );
  } else if (totalExpenses > 0 || remainingBalance < 0) {
    spentPercentage = 100;
  }

  const isOverdrawn = remainingBalance < 0;

  let status: BalanceStatus = "none";
  if (hasBalanceConfig) {
    if (
      isOverdrawn ||
      (totalAvailable > 0 && remainingBalance <= 0) ||
      (totalAvailable <= 0 && totalExpenses > 0)
    ) {
      status = "exceeded";
    } else if (totalAvailable > 0 && totalExpenses / totalAvailable >= 0.8) {
      status = "warning";
    } else {
      status = "ok";
    }
  }

  const activePeriodKey = getCurrentPeriodKey(safeStartDay, referenceDate);
  const isCurrentPeriod = periodKey === activePeriodKey;
  const isPastPeriod = periodKey < activePeriodKey;
  const isFuturePeriod = periodKey > activePeriodKey;

  const daysLeftInPeriod = getDaysLeftInPeriod(
    periodKey,
    safeStartDay,
    referenceDate
  );

  let dailySpendable: number | null = null;
  if (
    hasBalanceConfig &&
    remainingBalance > 0 &&
    !isPastPeriod &&
    daysLeftInPeriod > 0
  ) {
    dailySpendable =
      Math.round((remainingBalance / daysLeftInPeriod) * 100) / 100;
  }

  return {
    monthKey: periodKey,
    periodKey,
    monthLabel: range.label,
    periodLabel: range.label,
    shortLabel: range.shortLabel,
    startIso: range.startIso,
    endIso: range.endIso,
    startDay: safeStartDay,
    dayCount: range.dayCount,
    isCurrentPeriod,
    isPastPeriod,
    isFuturePeriod,
    hasBalanceConfig,
    config,
    startingBalance,
    carryOverEnabled,
    hasPrevMonthBalance: prevPreview.hasPrevBalance,
    carryOverAmount,
    extraIncomes: periodExtraIncomes,
    extraIncomesTotal,
    totalExpenses,
    totalAvailable,
    remainingBalance,
    spentPercentage,
    status,
    isOverdrawn,
    dailySpendable,
    remainingDaysInMonth: daysLeftInPeriod,
    daysLeftInPeriod,
  };
}
