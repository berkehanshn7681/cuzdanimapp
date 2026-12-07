import test from "node:test";
import assert from "node:assert/strict";
import {
  getCurrentPeriodKey,
  getDaysLeftInPeriod,
  getPeriodKey,
  getPeriodRange,
  shiftPeriod,
} from "./balancePeriod";
import { calculateMonthlyBalanceSummary } from "./balance";
import type { Expense, MonthlyBalanceConfig } from "../types/finance";

test("Kabul Testi 1: 14 Aralık 2026 (startDay=15) -> 15 Kas – 14 Ara, anahtar 2026-11", () => {
  const key = getPeriodKey("2026-12-14", 15);
  const range = getPeriodRange("2026-12-14", 15);
  assert.equal(key, "2026-11");
  assert.equal(range.key, "2026-11");
  assert.equal(range.startIso, "2026-11-15");
  assert.equal(range.endIso, "2026-12-14");
  assert.equal(range.shortLabel, "15 Kas – 14 Ara");
  assert.equal(range.label, "15 Kas 2026 – 14 Ara 2026");
});

test("Kabul Testi 2: 15 Aralık 2026 (startDay=15) -> 15 Ara – 14 Oca, anahtar 2026-12", () => {
  const key = getPeriodKey("2026-12-15", 15);
  const range = getPeriodRange("2026-12-15", 15);
  assert.equal(key, "2026-12");
  assert.equal(range.key, "2026-12");
  assert.equal(range.startIso, "2026-12-15");
  assert.equal(range.endIso, "2027-01-14");
  assert.equal(range.shortLabel, "15 Ara – 14 Oca");
  assert.equal(range.label, "15 Ara 2026 – 14 Oca 2027");
});

test("Kabul Testi 3: 31 Ocak 2027 (startDay=15) -> 15 Oca – 14 Şub, anahtar 2027-01", () => {
  const key = getPeriodKey("2027-01-31", 15);
  const range = getPeriodRange("2027-01-31", 15);
  assert.equal(key, "2027-01");
  assert.equal(range.key, "2027-01");
  assert.equal(range.startIso, "2027-01-15");
  assert.equal(range.endIso, "2027-02-14");
  assert.equal(range.shortLabel, "15 Oca – 14 Şub");
  assert.equal(range.label, "15 Oca 2027 – 14 Şub 2027");
});

test("Kabul Testi 4: 5 Aralık 2026'da aktif dönem 15 Kas – 14 Ara ve bitmesine 10 gün kaldı", () => {
  const dec5 = new Date(2026, 11, 5);
  const activeKey = getCurrentPeriodKey(15, dec5);
  const range = getPeriodRange(activeKey, 15);
  const daysLeft = getDaysLeftInPeriod(activeKey, 15, dec5);
  assert.equal(activeKey, "2026-11");
  assert.equal(range.shortLabel, "15 Kas – 14 Ara");
  assert.equal(daysLeft, 10);
});

test("Kabul Testi 5: 14 Aralık harcaması 2026-11 döneminden, 15 Aralık harcaması 2026-12 döneminden düşer", () => {
  const balances: Record<string, MonthlyBalanceConfig> = {
    "2026-11": {
      monthKey: "2026-11",
      startingBalance: 10000,
      carryOverFromPrev: false,
      updatedAt: "2026-11-15T08:00:00Z",
    },
    "2026-12": {
      monthKey: "2026-12",
      startingBalance: 12000,
      carryOverFromPrev: true,
      updatedAt: "2026-12-15T08:00:00Z",
    },
  };
  const expenses: Expense[] = [
    {
      id: "e14",
      amount: 1500,
      categoryId: "cat_market",
      date: "2026-12-14",
      merchant: "Market 14",
      paymentMethod: "Nakit",
      createdAt: "2026-12-14T20:00:00Z",
    },
    {
      id: "e15",
      amount: 2000,
      categoryId: "cat_market",
      date: "2026-12-15",
      merchant: "Market 15",
      paymentMethod: "Kredi Kartı",
      createdAt: "2026-12-15T09:00:00Z",
    },
  ];

  const refDec15 = new Date(2026, 11, 15);
  const novSummary = calculateMonthlyBalanceSummary("2026-11", balances, [], expenses, refDec15, 15);
  const decSummary = calculateMonthlyBalanceSummary("2026-12", balances, [], expenses, refDec15, 15);

  assert.equal(novSummary.totalExpenses, 1500);
  assert.equal(novSummary.remainingBalance, 8500);
  assert.equal(novSummary.isPastPeriod, true);
  assert.equal(novSummary.dailySpendable, null);

  assert.equal(decSummary.carryOverAmount, 8500);
  assert.equal(decSummary.totalExpenses, 2000);
  assert.equal(decSummary.remainingBalance, 18500);
  assert.equal(decSummary.isCurrentPeriod, true);
  assert.equal(decSummary.daysLeftInPeriod, 31); // 15 Ara – 14 Oca = 31 gün
});

test("startDay = 1 davranışı takvim ayı ile birebir aynıdır ve shiftPeriod yıl sınırını aşar", () => {
  const febRange = getPeriodRange("2026-02", 1);
  assert.equal(febRange.startIso, "2026-02-01");
  assert.equal(febRange.endIso, "2026-02-28");
  assert.equal(febRange.label, "Şubat 2026");

  assert.equal(shiftPeriod("2026-12", 1), "2027-01");
  assert.equal(shiftPeriod("2027-01", -1), "2026-12");
});
