import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateMonthlyBalanceSummary,
  formatMonthKeyLabel,
  shiftMonthKey,
} from "./balance";
import type { Expense, ExtraIncome, MonthlyBalanceConfig } from "../types/finance";

const decRef = new Date(2026, 11, 4); // 04.12.2026 (31-day month, 28 days remaining incl. today)

test("shiftMonthKey and formatMonthKeyLabel cross year boundaries cleanly", () => {
  assert.equal(shiftMonthKey("2026-01", -1), "2025-12");
  assert.equal(shiftMonthKey("2026-12", 1), "2027-01");
  assert.equal(formatMonthKeyLabel("2026-12"), "Aralık 2026");
});

test("calculateMonthlyBalanceSummary handles unconfigured month", () => {
  const expenses: Expense[] = [
    {
      id: "e1",
      amount: 300,
      categoryId: "cat_market",
      date: "2026-12-02",
      merchant: "Migros",
      paymentMethod: "Nakit",
      createdAt: "2026-12-02T10:00:00Z",
    },
  ];
  const summary = calculateMonthlyBalanceSummary("2026-12", {}, [], expenses, decRef, 1);
  assert.equal(summary.hasBalanceConfig, false);
  assert.equal(summary.status, "none");
  assert.equal(summary.totalExpenses, 300);
  assert.equal(summary.dailySpendable, null);
});

test("calculateMonthlyBalanceSummary computes remaining, dailySpendable, and >=80% warning", () => {
  const balances: Record<string, MonthlyBalanceConfig> = {
    "2026-12": {
      monthKey: "2026-12",
      startingBalance: 10000,
      carryOverFromPrev: false,
      note: "Maaş",
      updatedAt: "2026-12-01T08:00:00Z",
    },
  };
  const extraIncomes: ExtraIncome[] = [
    {
      id: "inc1",
      amount: 1200,
      date: "2026-12-03",
      description: "Freelance",
      createdAt: "2026-12-03T10:00:00Z",
    },
  ];
  // Total available = 11.200. Expenses = 9.000 -> 80.3% -> warning, remaining = 2.200
  const expenses: Expense[] = [
    {
      id: "e1",
      amount: 9000,
      categoryId: "cat_fatura",
      date: "2026-12-01",
      merchant: "Kira",
      paymentMethod: "Banka Kartı",
      createdAt: "2026-12-01T10:00:00Z",
    },
  ];
  const summary = calculateMonthlyBalanceSummary(
    "2026-12",
    balances,
    extraIncomes,
    expenses,
    decRef,
    1
  );
  assert.equal(summary.totalAvailable, 11200);
  assert.equal(summary.remainingBalance, 2200);
  assert.equal(summary.status, "warning");
  assert.equal(summary.isOverdrawn, false);
  assert.equal(summary.remainingDaysInMonth, 28);
  assert.equal(summary.dailySpendable, Math.round((2200 / 28) * 100) / 100);
});

test("calculateMonthlyBalanceSummary triggers exceeded and hides dailySpendable when overdrawn", () => {
  const balances: Record<string, MonthlyBalanceConfig> = {
    "2026-12": {
      monthKey: "2026-12",
      startingBalance: 2000,
      carryOverFromPrev: false,
      updatedAt: "2026-12-01T08:00:00Z",
    },
  };
  const expenses: Expense[] = [
    {
      id: "e1",
      amount: 2450,
      categoryId: "cat_market",
      date: "2026-12-02",
      merchant: "Market",
      paymentMethod: "Kredi Kartı",
      createdAt: "2026-12-02T10:00:00Z",
    },
  ];
  const summary = calculateMonthlyBalanceSummary("2026-12", balances, [], expenses, decRef, 1);
  assert.equal(summary.remainingBalance, -450);
  assert.equal(summary.status, "exceeded");
  assert.equal(summary.isOverdrawn, true);
  assert.equal(summary.dailySpendable, null);
});

test("dynamic carryOverFromPrev reflects previous month positive, negative, and missing balance", () => {
  // Case 1: Previous month negative balance carries over dynamically as negative
  const balances: Record<string, MonthlyBalanceConfig> = {
    "2026-11": {
      monthKey: "2026-11",
      startingBalance: 3000,
      carryOverFromPrev: false,
      updatedAt: "2026-11-01T08:00:00Z",
    },
    "2026-12": {
      monthKey: "2026-12",
      startingBalance: 10000,
      carryOverFromPrev: true,
      updatedAt: "2026-12-01T08:00:00Z",
    },
  };
  const expenses: Expense[] = [
    {
      id: "e_nov",
      amount: 3500, // Nov remaining = -500
      categoryId: "cat_fatura",
      date: "2026-11-15",
      merchant: "Fatura",
      paymentMethod: "Banka Kartı",
      createdAt: "2026-11-15T10:00:00Z",
    },
  ];

  const decSummary = calculateMonthlyBalanceSummary("2026-12", balances, [], expenses, decRef, 1);
  assert.equal(decSummary.hasPrevMonthBalance, true);
  assert.equal(decSummary.carryOverAmount, -500);
  assert.equal(decSummary.remainingBalance, 9500);

  // Case 2: Past month hides dailySpendable even when remaining > 0
  const novSummary = calculateMonthlyBalanceSummary("2026-11", balances, [], [], decRef, 1);
  assert.equal(novSummary.remainingBalance, 3000);
  assert.equal(novSummary.dailySpendable, null);

  // Case 3: Missing previous month balance treats carryOver as 0
  const noPrevSummary = calculateMonthlyBalanceSummary(
    "2026-11",
    {
      "2026-11": {
        monthKey: "2026-11",
        startingBalance: 5000,
        carryOverFromPrev: true,
        updatedAt: "2026-11-01T08:00:00Z",
      },
    },
    [],
    [],
    decRef,
    1
  );
  assert.equal(noPrevSummary.hasPrevMonthBalance, false);
  assert.equal(noPrevSummary.carryOverAmount, 0);
  assert.equal(noPrevSummary.remainingBalance, 5000);
});
