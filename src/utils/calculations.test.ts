import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CATEGORIES, OTHER_CATEGORY_ID } from "../constants/defaults";
import {
  aggregateReceiptItemsByCategory,
  buildCategoryBreakdown,
  calculatePeriodDelta,
  calculateSavingsSummary,
  deleteCategoryAndMigrate,
  filterAndSortExpenses,
  getBudgetStatus,
} from "./calculations";
import { formatCurrencyTry, formatDateTr } from "./formatters";
import type { Expense, SavingsState } from "../types/finance";

test("tr-TR currency and GG.AA.YYYY date formatting match Turkish standards", () => {
  assert.equal(formatCurrencyTry(1250.75), "1.250,75 ₺");
  assert.equal(formatDateTr("2026-11-12"), "12.11.2026");
});

test("calculatePeriodDelta computes upward, downward, and zero baseline deltas", () => {
  assert.deepEqual(calculatePeriodDelta(150, 100), {
    percent: 50,
    direction: "up",
    diffAmount: 50,
  });
  assert.deepEqual(calculatePeriodDelta(80, 100), {
    percent: 20,
    direction: "down",
    diffAmount: -20,
  });
  assert.deepEqual(calculatePeriodDelta(0, 0), {
    percent: 0,
    direction: "flat",
    diffAmount: 0,
  });
});

test("getBudgetStatus triggers warning at >=80% and exceeded above 100%", () => {
  assert.equal(getBudgetStatus(799, 1000).status, "ok");
  assert.equal(getBudgetStatus(800, 1000).status, "warning");
  assert.equal(getBudgetStatus(1000, 1000).status, "warning");
  assert.equal(getBudgetStatus(1001, 1000).status, "exceeded");
});

test("deleteCategoryAndMigrate moves existing expenses to Diğer and deletes budget", () => {
  const customCat = { id: "cat_custom", name: "Hobi", color: "#000000", icon: "Gift" as const };
  const cats = [...DEFAULT_CATEGORIES, customCat];
  const expenses: Expense[] = [
    {
      id: "e1",
      amount: 300,
      categoryId: "cat_custom",
      date: "2026-11-10",
      merchant: "Kitapçı",
      paymentMethod: "Nakit",
      createdAt: "2026-11-10T10:00:00Z",
    },
  ];
  const result = deleteCategoryAndMigrate("cat_custom", cats, expenses, { cat_custom: 500 });
  assert.equal(result.categories.some((c) => c.id === "cat_custom"), false);
  assert.equal(result.expenses[0].categoryId, OTHER_CATEGORY_ID);
  assert.equal(result.budgets.cat_custom, undefined);
});

test("filterAndSortExpenses filters by query, category, and date range newest first", () => {
  const expenses: Expense[] = [
    {
      id: "e1",
      amount: 100,
      categoryId: "cat_market",
      date: "2026-11-01",
      merchant: "BİM",
      paymentMethod: "Nakit",
      createdAt: "2026-11-01T10:00:00Z",
    },
    {
      id: "e2",
      amount: 200,
      categoryId: "cat_market",
      date: "2026-11-05",
      merchant: "Migros",
      paymentMethod: "Kredi Kartı",
      createdAt: "2026-11-05T10:00:00Z",
    },
  ];

  const filtered = filterAndSortExpenses(expenses, DEFAULT_CATEGORIES, {
    query: "mig",
    categoryId: "cat_market",
    startDate: "2026-11-01",
    endDate: "2026-11-10",
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, "e2");

  const allSorted = filterAndSortExpenses(expenses, DEFAULT_CATEGORIES, {});
  assert.equal(allSorted[0].id, "e2");
});

test("calculateSavingsSummary computes TRY totals and percentages", () => {
  const savings: SavingsState = {
    gold: [{ id: "g1", type: "gram", amount: 10, unitPriceTry: 3000, updatedAt: "2026-11-01" }],
    fx: [{ id: "f1", currency: "USD", amount: 1000, rateTry: 35, updatedAt: "2026-11-01" }],
    cash: [{ id: "c1", label: "Cüzdan", amountTry: 5000, updatedAt: "2026-11-01" }],
    history: [],
  };
  const summary = calculateSavingsSummary(savings);
  assert.equal(summary.goldTry, 30000);
  assert.equal(summary.fxTry, 35000);
  assert.equal(summary.cashTry, 5000);
  assert.equal(summary.totalTry, 70000);
});

test("aggregateReceiptItemsByCategory splits items by category and reconciles total", () => {
  const groups = aggregateReceiptItemsByCategory(
    [
      { name: "Süt", price: 40, suggestedCategory: "Market", categoryId: "cat_market" },
      { name: "Ekmek", price: 20, suggestedCategory: "Market", categoryId: "cat_market" },
      { name: "Şampuan", price: 140, suggestedCategory: "Kişisel Bakım", categoryId: "cat_bakim" },
    ],
    200,
    "cat_market"
  );
  assert.equal(groups.length, 2);
  const market = groups.find((g) => g.categoryId === "cat_market");
  const bakim = groups.find((g) => g.categoryId === "cat_bakim");
  assert.equal(market?.amount, 60);
  assert.equal(bakim?.amount, 140);
});

test("buildCategoryBreakdown ranks categories and attaches budget warnings", () => {
  const expenses: Expense[] = [
    {
      id: "e1",
      amount: 900,
      categoryId: "cat_market",
      date: "2026-11-10",
      merchant: "Migros",
      paymentMethod: "Nakit",
      createdAt: "2026-11-10T10:00:00Z",
    },
  ];
  const breakdown = buildCategoryBreakdown(expenses, DEFAULT_CATEGORIES, { cat_market: 1000 });
  assert.equal(breakdown[0].budgetStatus, "warning");
  assert.equal(breakdown[0].percentage, 100);
});

test("filterAndSortExpenses filters by creatorFilter (all / mine / partner)", () => {
  const expenses: Expense[] = [
    {
      id: "e1",
      amount: 120,
      categoryId: "cat_market",
      date: "2026-11-10",
      merchant: "BİM",
      paymentMethod: "Kredi Kartı",
      createdAt: "2026-11-10T10:00:00Z",
      createdByUid: "uid_user_a",
      createdByEmail: "kisi1@example.com",
      createdByName: "Kişi A",
    },
    {
      id: "e2",
      amount: 240,
      categoryId: "cat_market",
      date: "2026-11-11",
      merchant: "Migros",
      paymentMethod: "Nakit",
      createdAt: "2026-11-11T10:00:00Z",
      createdByUid: "uid_user_b",
      createdByEmail: "kisi2@example.com",
      createdByName: "Kişi B",
    },
  ];

  const mine = filterAndSortExpenses(expenses, DEFAULT_CATEGORIES, {
    creatorFilter: { mode: "mine", currentUid: "uid_user_a", currentEmail: "kisi1@example.com" },
  });
  assert.equal(mine.length, 1);
  assert.equal(mine[0].id, "e1");

  const partner = filterAndSortExpenses(expenses, DEFAULT_CATEGORIES, {
    creatorFilter: { mode: "partner", currentUid: "uid_user_a", currentEmail: "kisi1@example.com" },
  });
  assert.equal(partner.length, 1);
  assert.equal(partner[0].id, "e2");

  const all = filterAndSortExpenses(expenses, DEFAULT_CATEGORIES, {
    creatorFilter: { mode: "all", currentUid: "uid_user_a", currentEmail: "kisi1@example.com" },
  });
  assert.equal(all.length, 2);
});
