import { DEFAULT_CATEGORIES, OTHER_CATEGORY_ID } from "../constants/defaults";
import type {
  BudgetMap,
  CashHolding,
  Category,
  Expense,
  ExtraIncome,
  FinanceDataState,
  FxHolding,
  GoldHolding,
  MonthlyBalanceConfig,
  PaymentMethod,
  SavingsHistoryPoint,
} from "../types/finance";
import {
  DEFAULT_BALANCE_START_DAY,
  getCurrentPeriodKey,
  getPeriodRange,
  normalizeStartDay,
  shiftPeriod,
} from "./balancePeriod";
import { toIsoDateString } from "./formatters";

export const LOCAL_THEME_KEY = "cuzdanim_theme_v1";
export const LOCAL_TAB_KEY = "cuzdanim_active_tab_v1";
export const LOCAL_MIGRATION_DONE_KEY = "cuzdanim_migrated_v1";
export const LOCAL_BACKUP_COPY_KEY = "cuzdanim_finance_v1_backup";

const VALID_PAYMENT_METHODS = new Set<PaymentMethod>([
  "Nakit",
  "Kredi Kartı",
  "Banka Kartı",
]);

export function getDisplayNameForUser(
  displayName: string | null | undefined,
  email: string | null | undefined
): string {
  const trimmed = displayName?.trim();
  if (trimmed) return trimmed.slice(0, 80);
  if (email && email.includes("@")) {
    return email.split("@")[0].slice(0, 80);
  }
  return "Ortak Kullanıcı";
}

export function isCreatorCurrentUser(
  record: { createdByUid?: string; createdByEmail?: string },
  currentUid: string | null | undefined,
  currentEmail?: string | null | undefined
): boolean {
  if (currentUid && record.createdByUid) {
    return record.createdByUid === currentUid;
  }
  if (currentEmail && record.createdByEmail) {
    return record.createdByEmail.toLowerCase() === currentEmail.toLowerCase();
  }
  return false;
}

/**
 * Başlangıçta Firestore kota tasarrufu için yalnızca aktif dönem + bir önceki dönem
 * (ve haftalık grafik için en az 14 gün öncesi) tarih aralığını yüklemek üzere alt tarih sınırını hesaplar.
 */
export function computeInitialLoadFloorIso(
  balanceStartDay: number = DEFAULT_BALANCE_START_DAY,
  referenceDate: Date = new Date()
): string {
  const safeStartDay = normalizeStartDay(balanceStartDay);
  const currentBalanceKey = getCurrentPeriodKey(safeStartDay, referenceDate);
  const prevBalanceRange = getPeriodRange(
    shiftPeriod(currentBalanceKey, -1),
    safeStartDay
  );

  const currentCalendarKey = getCurrentPeriodKey(1, referenceDate);
  const prevCalendarRange = getPeriodRange(shiftPeriod(currentCalendarKey, -1), 1);

  const fourteenDaysAgo = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() - 14
  );
  const fourteenDaysAgoIso = toIsoDateString(fourteenDaysAgo);

  const candidates = [
    prevBalanceRange.startIso,
    prevCalendarRange.startIso,
    fourteenDaysAgoIso,
  ];
  return candidates.sort()[0];
}

export function mergeTimedRecords<T extends { id: string; date: string }>(
  primaryActive: T[],
  historical: T[]
): T[] {
  const byId = new Map<string, T>();
  for (const item of historical) {
    byId.set(item.id, item);
  }
  for (const item of primaryActive) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort((a, b) => b.date.localeCompare(a.date));
}

function normalizePositiveNumber(val: unknown): number {
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : 0;
  }
  if (typeof val === "string") {
    const parsed = Number(val.replace(",", ".").trim());
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function makeBackupId(prefix: string, index: number): string {
  return `${prefix}_imp_${Date.now()}_${index}`;
}

export interface ParsedBackupResult {
  ok: boolean;
  error?: string;
  data?: Omit<FinanceDataState, "theme">;
}

export function parseFinanceBackupJson(rawJson: string): ParsedBackupResult {
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.expenses)) {
      return { ok: false, error: "Geçersiz yedek dosyası formatı." };
    }

    const rawCategories = Array.isArray(parsed.categories) ? parsed.categories : [];
    const categories: Category[] =
      rawCategories.length > 0
        ? rawCategories
            .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
            .map((c, idx) => ({
              id: typeof c.id === "string" && c.id.trim() ? c.id.trim() : makeBackupId("cat", idx),
              name: typeof c.name === "string" && c.name.trim() ? c.name.trim().slice(0, 60) : "Kategori",
              color:
                typeof c.color === "string" && /^#[0-9a-fA-F]{6}$/.test(c.color)
                  ? c.color
                  : "#64748B",
              icon: (typeof c.icon === "string" && c.icon ? c.icon : "Package") as Category["icon"],
              isDefault: Boolean(c.isDefault),
            }))
        : DEFAULT_CATEGORIES.map((c) => ({ ...c }));

    if (!categories.some((c) => c.id === OTHER_CATEGORY_ID)) {
      categories.push({
        id: OTHER_CATEGORY_ID,
        name: "Diğer",
        color: "#64748B",
        icon: "Package",
        isDefault: true,
      });
    }

    const categoryIds = new Set(categories.map((c) => c.id));
    const fallbackDate = toIsoDateString(new Date());

    const expenses: Expense[] = parsed.expenses
      .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
      .map((e, idx) => {
        const amount = Math.round(normalizePositiveNumber(e.amount) * 100) / 100;
        const date =
          typeof e.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(e.date)
            ? e.date.slice(0, 10)
            : "";
        const merchant = typeof e.merchant === "string" ? e.merchant.trim().slice(0, 120) : "";
        const pm = VALID_PAYMENT_METHODS.has(e.paymentMethod as PaymentMethod)
          ? (e.paymentMethod as PaymentMethod)
          : "Kredi Kartı";
        const rawCat = typeof e.categoryId === "string" ? e.categoryId : OTHER_CATEGORY_ID;
        return {
          id: typeof e.id === "string" && e.id.trim() ? e.id.trim() : makeBackupId("exp", idx),
          amount,
          categoryId: categoryIds.has(rawCat) ? rawCat : OTHER_CATEGORY_ID,
          date,
          merchant,
          paymentMethod: pm,
          note: typeof e.note === "string" && e.note.trim() ? e.note.trim().slice(0, 300) : undefined,
          receiptThumbnail:
            typeof e.receiptThumbnail === "string" && e.receiptThumbnail.length <= 60000
              ? e.receiptThumbnail
              : undefined,
          createdAt:
            typeof e.createdAt === "string" && e.createdAt.length > 0
              ? e.createdAt
              : new Date().toISOString(),
          createdByUid: typeof e.createdByUid === "string" ? e.createdByUid : undefined,
          createdByName: typeof e.createdByName === "string" ? e.createdByName : undefined,
          createdByEmail: typeof e.createdByEmail === "string" ? e.createdByEmail : undefined,
        };
      })
      .filter((e) => e.amount > 0 && e.date.length === 10 && e.merchant.length > 0);

    const rawIncomes = Array.isArray(parsed.extraIncomes) ? parsed.extraIncomes : [];
    const extraIncomes: ExtraIncome[] = rawIncomes
      .filter((inc): inc is Record<string, unknown> => Boolean(inc && typeof inc === "object"))
      .map((inc, idx) => {
        const amount = Math.round(normalizePositiveNumber(inc.amount) * 100) / 100;
        const date =
          typeof inc.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(inc.date)
            ? inc.date.slice(0, 10)
            : fallbackDate;
        return {
          id:
            typeof inc.id === "string" && inc.id.trim()
              ? inc.id.trim()
              : makeBackupId("inc", idx),
          amount,
          date,
          description:
            typeof inc.description === "string" && inc.description.trim()
              ? inc.description.trim().slice(0, 160)
              : "Ek gelir",
          createdAt:
            typeof inc.createdAt === "string" && inc.createdAt.length > 0
              ? inc.createdAt
              : new Date().toISOString(),
          createdByUid: typeof inc.createdByUid === "string" ? inc.createdByUid : undefined,
          createdByName: typeof inc.createdByName === "string" ? inc.createdByName : undefined,
        };
      })
      .filter((inc) => inc.amount > 0);

    const monthlyBalances: Record<string, MonthlyBalanceConfig> = {};
    if (parsed.monthlyBalances && typeof parsed.monthlyBalances === "object" && !Array.isArray(parsed.monthlyBalances)) {
      for (const [key, rawBal] of Object.entries(parsed.monthlyBalances as Record<string, unknown>)) {
        if (!rawBal || typeof rawBal !== "object") continue;
        const b = rawBal as Record<string, unknown>;
        const monthKey = typeof b.monthKey === "string" && /^\d{4}-\d{2}$/.test(b.monthKey) ? b.monthKey : key;
        if (!/^\d{4}-\d{2}$/.test(monthKey)) continue;
        monthlyBalances[monthKey] = {
          monthKey,
          startingBalance: Math.max(0, Math.round(normalizePositiveNumber(b.startingBalance) * 100) / 100),
          carryOverFromPrev: Boolean(b.carryOverFromPrev),
          note: typeof b.note === "string" && b.note.trim() ? b.note.trim().slice(0, 160) : undefined,
          updatedAt:
            typeof b.updatedAt === "string" && b.updatedAt.length > 0
              ? b.updatedAt
              : new Date().toISOString(),
          createdByUid: typeof b.createdByUid === "string" ? b.createdByUid : undefined,
          createdByName: typeof b.createdByName === "string" ? b.createdByName : undefined,
        };
      }
    }

    const budgets: BudgetMap = {};
    if (parsed.budgets && typeof parsed.budgets === "object" && !Array.isArray(parsed.budgets)) {
      for (const [catId, rawVal] of Object.entries(parsed.budgets as Record<string, unknown>)) {
        const val = Math.round(normalizePositiveNumber(rawVal) * 100) / 100;
        if (val > 0) budgets[catId] = val;
      }
    }

    const rawSavings =
      parsed.savings && typeof parsed.savings === "object" && !Array.isArray(parsed.savings)
        ? (parsed.savings as Record<string, unknown>)
        : {};

    const gold: GoldHolding[] = (Array.isArray(rawSavings.gold) ? rawSavings.gold : [])
      .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === "object"))
      .map((g, idx) => ({
        id: typeof g.id === "string" && g.id.trim() ? g.id.trim() : makeBackupId("gold", idx),
        type: (typeof g.type === "string" ? g.type : "gram") as GoldHolding["type"],
        amount: normalizePositiveNumber(g.amount),
        unitPriceTry: normalizePositiveNumber(g.unitPriceTry),
        updatedAt:
          typeof g.updatedAt === "string" && g.updatedAt.length > 0
            ? g.updatedAt
            : new Date().toISOString(),
        createdByUid: typeof g.createdByUid === "string" ? g.createdByUid : undefined,
        createdByName: typeof g.createdByName === "string" ? g.createdByName : undefined,
      }))
      .filter((g) => g.amount > 0 && g.unitPriceTry >= 0);

    const fx: FxHolding[] = (Array.isArray(rawSavings.fx) ? rawSavings.fx : [])
      .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === "object"))
      .map((f, idx) => ({
        id: typeof f.id === "string" && f.id.trim() ? f.id.trim() : makeBackupId("fx", idx),
        currency:
          typeof f.currency === "string" && f.currency.trim()
            ? f.currency.trim().toUpperCase().slice(0, 6)
            : "USD",
        amount: normalizePositiveNumber(f.amount),
        rateTry: normalizePositiveNumber(f.rateTry),
        updatedAt:
          typeof f.updatedAt === "string" && f.updatedAt.length > 0
            ? f.updatedAt
            : new Date().toISOString(),
        createdByUid: typeof f.createdByUid === "string" ? f.createdByUid : undefined,
        createdByName: typeof f.createdByName === "string" ? f.createdByName : undefined,
      }))
      .filter((f) => f.amount > 0 && f.rateTry >= 0);

    const cash: CashHolding[] = (Array.isArray(rawSavings.cash) ? rawSavings.cash : [])
      .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
      .map((c, idx) => ({
        id: typeof c.id === "string" && c.id.trim() ? c.id.trim() : makeBackupId("cash", idx),
        label:
          typeof c.label === "string" && c.label.trim() ? c.label.trim().slice(0, 80) : "Nakit",
        amountTry: Math.max(0, normalizePositiveNumber(c.amountTry)),
        updatedAt:
          typeof c.updatedAt === "string" && c.updatedAt.length > 0
            ? c.updatedAt
            : new Date().toISOString(),
        createdByUid: typeof c.createdByUid === "string" ? c.createdByUid : undefined,
        createdByName: typeof c.createdByName === "string" ? c.createdByName : undefined,
      }));

    const history: SavingsHistoryPoint[] = (
      Array.isArray(rawSavings.history) ? rawSavings.history : []
    )
      .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === "object"))
      .map((h, idx) => ({
        id: typeof h.id === "string" && h.id.trim() ? h.id.trim() : makeBackupId("hist", idx),
        date: typeof h.date === "string" ? h.date.slice(0, 32) : fallbackDate,
        totalTry: Math.max(0, normalizePositiveNumber(h.totalTry)),
        goldTry: Math.max(0, normalizePositiveNumber(h.goldTry)),
        fxTry: Math.max(0, normalizePositiveNumber(h.fxTry)),
        cashTry: Math.max(0, normalizePositiveNumber(h.cashTry)),
        note: typeof h.note === "string" ? h.note.slice(0, 160) : "",
        createdAt: typeof h.createdAt === "string" ? h.createdAt : undefined,
        createdByUid: typeof h.createdByUid === "string" ? h.createdByUid : undefined,
        createdByName: typeof h.createdByName === "string" ? h.createdByName : undefined,
      }));

    return {
      ok: true,
      data: {
        version: 3,
        balanceStartDay:
          typeof parsed.balanceStartDay === "number"
            ? normalizeStartDay(parsed.balanceStartDay)
            : DEFAULT_BALANCE_START_DAY,
        useCustomPeriodForMonthlyViews:
          typeof parsed.useCustomPeriodForMonthlyViews === "boolean"
            ? parsed.useCustomPeriodForMonthlyViews
            : true,
        hasSeenCustomPeriodNotice:
          typeof parsed.hasSeenCustomPeriodNotice === "boolean"
            ? parsed.hasSeenCustomPeriodNotice
            : true,
        categories,
        expenses,
        budgets,
        monthlyBalances,
        extraIncomes,
        savings: {
          gold,
          fx,
          cash,
          history,
        },
      },
    };
  } catch {
    return { ok: false, error: "JSON dosyası okunamadı." };
  }
}

export interface LocalDataSummary {
  hasMeaningfulData: boolean;
  expenseCount: number;
  extraIncomeCount: number;
  balancePeriodCount: number;
  savingsHoldingCount: number;
}

export function inspectLocalDataSummary(
  localData: Omit<FinanceDataState, "theme">
): LocalDataSummary {
  const expenseCount = localData.expenses.length;
  const extraIncomeCount = localData.extraIncomes.length;
  const balancePeriodCount = Object.keys(localData.monthlyBalances).length;
  const savingsHoldingCount =
    localData.savings.gold.length +
    localData.savings.fx.length +
    localData.savings.cash.length;
  const customCategories = localData.categories.filter((c) => !c.isDefault).length;
  const budgetCount = Object.keys(localData.budgets).length;

  const hasMeaningfulData =
    expenseCount > 0 ||
    extraIncomeCount > 0 ||
    balancePeriodCount > 0 ||
    savingsHoldingCount > 0 ||
    customCategories > 0 ||
    budgetCount > 0;

  return {
    hasMeaningfulData,
    expenseCount,
    extraIncomeCount,
    balancePeriodCount,
    savingsHoldingCount,
  };
}

export interface MigrationMergePlan {
  categoriesToWrite: Category[];
  expensesToWrite: Expense[];
  extraIncomesToWrite: ExtraIncome[];
  balancesToWrite: MonthlyBalanceConfig[];
  budgetsToWrite: Array<{ categoryId: string; limit: number }>;
  goldToWrite: GoldHolding[];
  fxToWrite: FxHolding[];
  cashToWrite: CashHolding[];
  historyToWrite: SavingsHistoryPoint[];
}

export function buildDeduplicatedMigrationPlan(
  localData: Omit<FinanceDataState, "theme">,
  cloudData: Omit<FinanceDataState, "theme">
): MigrationMergePlan {
  const existingCatIds = new Set(cloudData.categories.map((c) => c.id));
  const categoriesToWrite = localData.categories.filter((c) => !existingCatIds.has(c.id));

  const existingExpIds = new Set(cloudData.expenses.map((e) => e.id));
  const existingExpSigs = new Set(
    cloudData.expenses.map(
      (e) => `${e.date}|${e.amount}|${e.merchant.trim().toLowerCase()}|${e.categoryId}`
    )
  );
  const expensesToWrite = localData.expenses.filter((e) => {
    const sig = `${e.date}|${e.amount}|${e.merchant.trim().toLowerCase()}|${e.categoryId}`;
    return !existingExpIds.has(e.id) && !existingExpSigs.has(sig);
  });

  const existingIncomeIds = new Set(cloudData.extraIncomes.map((i) => i.id));
  const existingIncomeSigs = new Set(
    cloudData.extraIncomes.map(
      (i) => `${i.date}|${i.amount}|${i.description.trim().toLowerCase()}`
    )
  );
  const extraIncomesToWrite = localData.extraIncomes.filter((i) => {
    const sig = `${i.date}|${i.amount}|${i.description.trim().toLowerCase()}`;
    return !existingIncomeIds.has(i.id) && !existingIncomeSigs.has(sig);
  });

  const balancesToWrite = Object.values(localData.monthlyBalances).filter(
    (b) => !cloudData.monthlyBalances[b.monthKey]
  );

  const budgetsToWrite = Object.entries(localData.budgets)
    .filter(
      ([catId, limit]) =>
        typeof limit === "number" &&
        limit > 0 &&
        cloudData.budgets[catId] === undefined
    )
    .map(([categoryId, limit]) => ({ categoryId, limit }));

  const existingGoldIds = new Set(cloudData.savings.gold.map((g) => g.id));
  const existingGoldSigs = new Set(
    cloudData.savings.gold.map((g) => `${g.type}|${g.amount}|${g.unitPriceTry}`)
  );
  const goldToWrite = localData.savings.gold.filter(
    (g) =>
      !existingGoldIds.has(g.id) &&
      !existingGoldSigs.has(`${g.type}|${g.amount}|${g.unitPriceTry}`)
  );

  const existingFxIds = new Set(cloudData.savings.fx.map((f) => f.id));
  const existingFxSigs = new Set(
    cloudData.savings.fx.map((f) => `${f.currency}|${f.amount}|${f.rateTry}`)
  );
  const fxToWrite = localData.savings.fx.filter(
    (f) =>
      !existingFxIds.has(f.id) &&
      !existingFxSigs.has(`${f.currency}|${f.amount}|${f.rateTry}`)
  );

  const existingCashIds = new Set(cloudData.savings.cash.map((c) => c.id));
  const existingCashSigs = new Set(
    cloudData.savings.cash.map((c) => `${c.label.trim().toLowerCase()}|${c.amountTry}`)
  );
  const cashToWrite = localData.savings.cash.filter(
    (c) =>
      !existingCashIds.has(c.id) &&
      !existingCashSigs.has(`${c.label.trim().toLowerCase()}|${c.amountTry}`)
  );

  const existingHistIds = new Set(cloudData.savings.history.map((h) => h.id));
  const historyToWrite = localData.savings.history.filter((h) => !existingHistIds.has(h.id));

  return {
    categoriesToWrite,
    expensesToWrite,
    extraIncomesToWrite,
    balancesToWrite,
    budgetsToWrite,
    goldToWrite,
    fxToWrite,
    cashToWrite,
    historyToWrite,
  };
}
