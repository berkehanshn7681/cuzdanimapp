import test from "node:test";
import assert from "node:assert/strict";
import { buildTimeSeriesForPeriod, getExpensesInRange, getPeriodRange } from "./period";
import type { Expense } from "../types/finance";

const sampleRef = new Date(2026, 10, 18); // 18 Kasım 2026 (Çarşamba)

const mockExpenses: Expense[] = [
  {
    id: "1",
    amount: 100,
    categoryId: "cat_market",
    date: "2026-11-18",
    merchant: "Migros",
    paymentMethod: "Nakit",
    createdAt: "2026-11-18T10:00:00Z",
  },
  {
    id: "2",
    amount: 250,
    categoryId: "cat_sosyal",
    date: "2026-11-16", // Pazartesi of same week
    merchant: "Kafe",
    paymentMethod: "Kredi Kartı",
    createdAt: "2026-11-16T12:00:00Z",
  },
  {
    id: "3",
    amount: 500,
    categoryId: "cat_market",
    date: "2026-10-15",
    merchant: "A101",
    paymentMethod: "Banka Kartı",
    createdAt: "2026-10-15T12:00:00Z",
  },
];

test("getPeriodRange computes weekly Monday-Sunday bounds in Turkish", () => {
  const thisWeek = getPeriodRange("weekly", 0, sampleRef);
  assert.equal(thisWeek.startIso, "2026-11-16");
  assert.equal(thisWeek.endIso, "2026-11-22");
  assert.equal(thisWeek.label, "Bu hafta");

  const prevWeek = getPeriodRange("weekly", -1, sampleRef);
  assert.equal(prevWeek.startIso, "2026-11-09");
  assert.equal(prevWeek.endIso, "2026-11-15");
  assert.equal(prevWeek.label, "Geçen hafta");
});

test("getPeriodRange computes monthly and yearly bounds", () => {
  const nov = getPeriodRange("monthly", 0, sampleRef);
  assert.equal(nov.startIso, "2026-11-01");
  assert.equal(nov.endIso, "2026-11-30");
  assert.equal(nov.label, "Kasım 2026");

  const oct = getPeriodRange("monthly", -1, sampleRef);
  assert.equal(oct.startIso, "2026-10-01");
  assert.equal(oct.endIso, "2026-10-31");
  assert.equal(oct.label, "Ekim 2026");

  const yr = getPeriodRange("yearly", 0, sampleRef);
  assert.equal(yr.startIso, "2026-01-01");
  assert.equal(yr.endIso, "2026-12-31");
  assert.equal(yr.label, "2026");
});

test("buildTimeSeriesForPeriod produces 7 daily points for daily view (never hourly)", () => {
  const dailyRange = getPeriodRange("daily", 0, sampleRef);
  const series = buildTimeSeriesForPeriod(mockExpenses, "daily", dailyRange);
  assert.equal(series.length, 7);
  assert.equal(series[6].total, 100);
  assert.equal(series[4].total, 250);
});

test("getExpensesInRange filters properly by period", () => {
  const nov = getPeriodRange("monthly", 0, sampleRef);
  const novExpenses = getExpensesInRange(mockExpenses, nov);
  assert.equal(novExpenses.length, 2);
});

test("customStartDay=15 maps monthly overview range and cross-month time series accurately", () => {
  const dec5 = new Date(2026, 11, 5);
  const customRange = getPeriodRange("monthly", 0, dec5, 15);
  assert.equal(customRange.startIso, "2026-11-15");
  assert.equal(customRange.endIso, "2026-12-14");
  assert.equal(customRange.label, "15 Kas 2026 – 14 Ara 2026");

  const series = buildTimeSeriesForPeriod(mockExpenses, "monthly", customRange);
  assert.equal(series.length, 30);
  // 2026-11-16 is index 1 (second day of 15 Kas - 14 Ara)
  assert.equal(series[1].total, 250);
  // 2026-11-18 is index 3
  assert.equal(series[3].total, 100);
});
