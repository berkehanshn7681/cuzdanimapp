import test from "node:test";
import assert from "node:assert/strict";
import { createEmptyState, createSampleData } from "../constants/defaults";
import {
  buildDeduplicatedMigrationPlan,
  computeInitialLoadFloorIso,
  getDisplayNameForUser,
  inspectLocalDataSummary,
  isCreatorCurrentUser,
  mergeTimedRecords,
  parseFinanceBackupJson,
} from "./syncHelpers";

test("getDisplayNameForUser resolves Google displayName or email prefix", () => {
  assert.equal(getDisplayNameForUser("Ortak Kullanıcı A", "kisi1@example.com"), "Ortak Kullanıcı A");
  assert.equal(getDisplayNameForUser("", "kisi2@example.com"), "kisi2");
  assert.equal(getDisplayNameForUser(null, null), "Ortak Kullanıcı");
});

test("isCreatorCurrentUser matches by uid first then email", () => {
  assert.equal(
    isCreatorCurrentUser(
      { createdByUid: "uid_1", createdByEmail: "kisi1@example.com" },
      "uid_1",
      "kisi1@example.com"
    ),
    true
  );
  assert.equal(
    isCreatorCurrentUser(
      { createdByUid: "uid_2", createdByEmail: "kisi2@example.com" },
      "uid_1",
      "kisi1@example.com"
    ),
    false
  );
});

test("computeInitialLoadFloorIso bounds initial window to previous custom & calendar period", () => {
  // For startDay 15 on 2026-12-20: active balance period is 2026-12 (starts 2026-12-15),
  // previous balance period is 2026-11 (starts 2026-11-15), previous calendar period starts 2026-11-01.
  const floorDec20 = computeInitialLoadFloorIso(15, new Date(2026, 11, 20));
  assert.equal(floorDec20, "2026-11-01");

  // For startDay 25 on 2026-12-05: active balance period is 2026-11 (starts 2026-11-25),
  // previous balance period is 2026-10 (starts 2026-10-25), earlier than 2026-11-01 calendar start.
  const floorDec05 = computeInitialLoadFloorIso(25, new Date(2026, 11, 5));
  assert.equal(floorDec05, "2026-10-25");
});

test("mergeTimedRecords deduplicates by id preferring primaryActive and sorts descending by date", () => {
  const active = [
    { id: "e1", date: "2026-12-10", label: "updated" },
    { id: "e3", date: "2026-12-18", label: "new" },
  ];
  const historical = [
    { id: "e1", date: "2026-12-10", label: "stale" },
    { id: "e2", date: "2026-10-05", label: "old" },
  ];
  const merged = mergeTimedRecords(active, historical);
  assert.deepEqual(
    merged.map((m) => [m.id, m.label]),
    [
      ["e3", "new"],
      ["e1", "updated"],
      ["e2", "old"],
    ]
  );
});

test("parseFinanceBackupJson supports v1/v2/v3 backups and normalizes missing fields", () => {
  const v1Backup = JSON.stringify({
    version: 1,
    expenses: [
      {
        id: "exp_1",
        amount: 250,
        categoryId: "cat_deleted_unknown",
        date: "2026-11-20",
        merchant: "Migros",
        paymentMethod: "Kredi Kartı",
        createdAt: "2026-11-20T10:00:00.000Z",
      },
    ],
  });
  const parsed = parseFinanceBackupJson(v1Backup);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.data?.balanceStartDay, 15);
  assert.equal(parsed.data?.expenses.length, 1);
  assert.equal(parsed.data?.expenses[0].categoryId, "cat_diger");
});

test("buildDeduplicatedMigrationPlan skips duplicate IDs and matching signatures for expenses, balances & savings", () => {
  const local = createSampleData(new Date("2026-11-20T12:00:00Z"));
  const cloud = createEmptyState();
  // Seed cloud with copies having different IDs but identical signatures
  cloud.expenses = [{ ...local.expenses[0], id: "exp_cloud_copy" }];
  const firstPeriodKey = Object.keys(local.monthlyBalances)[0];
  cloud.monthlyBalances[firstPeriodKey] = { ...local.monthlyBalances[firstPeriodKey] };
  cloud.savings.gold = [{ ...local.savings.gold[0], id: "gold_cloud_copy" }];
  cloud.savings.fx = [{ ...local.savings.fx[0], id: "fx_cloud_copy" }];
  cloud.savings.cash = [{ ...local.savings.cash[0], id: "cash_cloud_copy" }];

  const plan = buildDeduplicatedMigrationPlan(local, cloud);
  assert.equal(plan.expensesToWrite.length, local.expenses.length - 1);
  assert.equal(plan.balancesToWrite.length, Object.keys(local.monthlyBalances).length - 1);
  assert.equal(plan.goldToWrite.length, local.savings.gold.length - 1);
  assert.equal(plan.fxToWrite.length, local.savings.fx.length - 1);
  assert.equal(plan.cashToWrite.length, local.savings.cash.length - 1);
  assert.equal(inspectLocalDataSummary(local).hasMeaningfulData, true);
  assert.equal(inspectLocalDataSummary(createEmptyState()).hasMeaningfulData, false);
});
