import { OTHER_CATEGORY_ID } from "../constants/defaults";
import type {
  BudgetMap,
  Category,
  Expense,
  ReceiptScannedItem,
  SavingsState,
} from "../types/finance";
import { formatDayGroupLabel } from "./formatters";
import { isCreatorCurrentUser } from "./syncHelpers";

export interface PeriodDelta {
  percent: number;
  direction: "up" | "down" | "flat";
  diffAmount: number;
}

export type BudgetAlertStatus = "none" | "ok" | "warning" | "exceeded";

export interface CategoryBreakdownItem {
  category: Category;
  total: number;
  percentage: number;
  budgetLimit: number | null;
  budgetRatio: number | null;
  budgetStatus: BudgetAlertStatus;
}

export interface ExpenseDayGroup {
  date: string;
  label: string;
  subtotal: number;
  items: Expense[];
}

export interface SavingsSummary {
  goldTry: number;
  fxTry: number;
  cashTry: number;
  totalTry: number;
  distribution: Array<{
    key: "gold" | "fx" | "cash";
    name: string;
    value: number;
    color: string;
    percentage: number;
  }>;
}

export function calculatePeriodDelta(currentTotal: number, previousTotal: number): PeriodDelta {
  const diffAmount = Math.round((currentTotal - previousTotal) * 100) / 100;
  if (previousTotal <= 0 && currentTotal <= 0) {
    return { percent: 0, direction: "flat", diffAmount: 0 };
  }
  if (previousTotal <= 0 && currentTotal > 0) {
    return { percent: 100, direction: "up", diffAmount };
  }
  const rawPct = ((currentTotal - previousTotal) / previousTotal) * 100;
  const rounded = Math.round(rawPct * 10) / 10;
  if (rounded > 0) return { percent: rounded, direction: "up", diffAmount };
  if (rounded < 0) return { percent: Math.abs(rounded), direction: "down", diffAmount };
  return { percent: 0, direction: "flat", diffAmount };
}

export function getBudgetStatus(spent: number, limit?: number): {
  ratio: number | null;
  status: BudgetAlertStatus;
} {
  if (!limit || limit <= 0) {
    return { ratio: null, status: "none" };
  }
  const ratio = spent / limit;
  if (ratio > 1) return { ratio, status: "exceeded" };
  if (ratio >= 0.8) return { ratio, status: "warning" };
  return { ratio, status: "ok" };
}

export function buildCategoryBreakdown(
  periodExpenses: Expense[],
  categories: Category[],
  budgets: BudgetMap,
  monthlyExpensesForBudget?: Expense[]
): CategoryBreakdownItem[] {
  const totalPeriod = periodExpenses.reduce((s, e) => s + e.amount, 0);
  const spendByCat = new Map<string, number>();
  for (const e of periodExpenses) {
    spendByCat.set(e.categoryId, (spendByCat.get(e.categoryId) ?? 0) + e.amount);
  }

  const budgetSpendSource = monthlyExpensesForBudget ?? periodExpenses;
  const budgetSpendByCat = new Map<string, number>();
  for (const e of budgetSpendSource) {
    budgetSpendByCat.set(e.categoryId, (budgetSpendByCat.get(e.categoryId) ?? 0) + e.amount);
  }

  const items: CategoryBreakdownItem[] = [];
  for (const cat of categories) {
    const spent = Math.round((spendByCat.get(cat.id) ?? 0) * 100) / 100;
    const budgetLimit = budgets[cat.id] && budgets[cat.id] > 0 ? budgets[cat.id] : null;
    const budgetSpent = budgetSpendByCat.get(cat.id) ?? 0;
    const { ratio, status } = getBudgetStatus(budgetSpent, budgetLimit ?? undefined);

    if (spent > 0 || budgetLimit !== null) {
      items.push({
        category: cat,
        total: spent,
        percentage: totalPeriod > 0 ? Math.round((spent / totalPeriod) * 1000) / 10 : 0,
        budgetLimit,
        budgetRatio: ratio,
        budgetStatus: status,
      });
    }
  }

  return items.sort((a, b) => b.total - a.total);
}

export type CreatorFilterMode = "all" | "mine" | "partner";

export interface ExpenseFilterParams {
  query?: string;
  categoryId?: string;
  startDate?: string;
  endDate?: string;
  creatorFilter?: {
    mode: CreatorFilterMode;
    currentUid?: string | null;
    currentEmail?: string | null;
  };
}

export function filterAndSortExpenses(
  expenses: Expense[],
  categories: Category[],
  filters: ExpenseFilterParams
): Expense[] {
  const catMap = new Map(categories.map((c) => [c.id, c.name.toLocaleLowerCase("tr-TR")]));
  const q = (filters.query ?? "").trim().toLocaleLowerCase("tr-TR");

  return expenses
    .filter((e) => {
      if (filters.categoryId && filters.categoryId !== "ALL" && e.categoryId !== filters.categoryId) {
        return false;
      }
      if (filters.startDate && e.date < filters.startDate) {
        return false;
      }
      if (filters.endDate && e.date > filters.endDate) {
        return false;
      }
      if (filters.creatorFilter && filters.creatorFilter.mode !== "all") {
        const isMine = isCreatorCurrentUser(
          e,
          filters.creatorFilter.currentUid,
          filters.creatorFilter.currentEmail
        );
        if (filters.creatorFilter.mode === "mine" && !isMine) return false;
        if (filters.creatorFilter.mode === "partner" && isMine) return false;
      }
      if (q) {
        const merchant = e.merchant.toLocaleLowerCase("tr-TR");
        const note = (e.note ?? "").toLocaleLowerCase("tr-TR");
        const catName = catMap.get(e.categoryId) ?? "";
        if (!merchant.includes(q) && !note.includes(q) && !catName.includes(q)) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return b.createdAt.localeCompare(a.createdAt);
    });
}

export function groupExpensesByDay(
  sortedExpenses: Expense[],
  referenceDate: Date = new Date()
): ExpenseDayGroup[] {
  const groups = new Map<string, Expense[]>();
  for (const exp of sortedExpenses) {
    const arr = groups.get(exp.date);
    if (arr) {
      arr.push(exp);
    } else {
      groups.set(exp.date, [exp]);
    }
  }

  return Array.from(groups.entries()).map(([date, items]) => ({
    date,
    label: formatDayGroupLabel(date, referenceDate),
    subtotal: Math.round(items.reduce((sum, item) => sum + item.amount, 0) * 100) / 100,
    items,
  }));
}

export function deleteCategoryAndMigrate(
  categoryId: string,
  categories: Category[],
  expenses: Expense[],
  budgets: BudgetMap
): {
  categories: Category[];
  expenses: Expense[];
  budgets: BudgetMap;
} {
  if (categoryId === OTHER_CATEGORY_ID) {
    return { categories, expenses, budgets };
  }
  const remainingCategories = categories.filter((c) => c.id !== categoryId);
  const migratedExpenses = expenses.map((e) =>
    e.categoryId === categoryId ? { ...e, categoryId: OTHER_CATEGORY_ID } : e
  );
  const nextBudgets = { ...budgets };
  delete nextBudgets[categoryId];
  return {
    categories: remainingCategories,
    expenses: migratedExpenses,
    budgets: nextBudgets,
  };
}

export function calculateSavingsSummary(savings: SavingsState): SavingsSummary {
  const goldTry = Math.round(
    savings.gold.reduce((sum, g) => sum + g.amount * g.unitPriceTry, 0) * 100
  ) / 100;
  const fxTry = Math.round(
    savings.fx.reduce((sum, f) => sum + f.amount * f.rateTry, 0) * 100
  ) / 100;
  const cashTry = Math.round(
    savings.cash.reduce((sum, c) => sum + c.amountTry, 0) * 100
  ) / 100;
  const totalTry = Math.round((goldTry + fxTry + cashTry) * 100) / 100;

  const pct = (val: number) => (totalTry > 0 ? Math.round((val / totalTry) * 1000) / 10 : 0);

  return {
    goldTry,
    fxTry,
    cashTry,
    totalTry,
    distribution: [
      { key: "gold", name: "Altın", value: goldTry, color: "#D97706", percentage: pct(goldTry) },
      { key: "fx", name: "Döviz", value: fxTry, color: "#2563EB", percentage: pct(fxTry) },
      { key: "cash", name: "Nakit", value: cashTry, color: "#0D9488", percentage: pct(cashTry) },
    ],
  };
}

export interface SplitReceiptDraftItem extends ReceiptScannedItem {
  categoryId: string;
}

export function aggregateReceiptItemsByCategory(
  items: SplitReceiptDraftItem[],
  receiptTotal: number,
  fallbackCategoryId: string
): Array<{ categoryId: string; amount: number; itemNames: string[] }> {
  const validItems = items.filter((item) => item.price > 0);
  if (validItems.length === 0) {
    return receiptTotal > 0
      ? [{ categoryId: fallbackCategoryId, amount: receiptTotal, itemNames: [] }]
      : [];
  }

  const map = new Map<string, { amount: number; itemNames: string[] }>();
  for (const item of validItems) {
    const cid = item.categoryId || fallbackCategoryId;
    const entry = map.get(cid) ?? { amount: 0, itemNames: [] };
    entry.amount += item.price;
    if (item.name.trim()) entry.itemNames.push(item.name.trim());
    map.set(cid, entry);
  }

  const grouped = Array.from(map.entries()).map(([categoryId, data]) => ({
    categoryId,
    amount: Math.round(data.amount * 100) / 100,
    itemNames: data.itemNames,
  }));

  // If receipt total differs slightly due to discount/tax/rounding, adjust the largest group
  const sumGrouped = grouped.reduce((s, g) => s + g.amount, 0);
  const diff = Math.round((receiptTotal - sumGrouped) * 100) / 100;
  if (receiptTotal > 0 && Math.abs(diff) > 0.01 && grouped.length > 0) {
    grouped.sort((a, b) => b.amount - a.amount);
    if (grouped[0].amount + diff > 0) {
      grouped[0].amount = Math.round((grouped[0].amount + diff) * 100) / 100;
    }
  }

  return grouped;
}
