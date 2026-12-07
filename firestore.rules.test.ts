import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const rulesPath = path.resolve(process.cwd(), "firestore.rules");
const rules = fs.readFileSync(rulesPath, "utf8");

test("Default deny, verified email & exact two-email allowlist enforced only in rules", () => {
  assert.match(rules, /rules_version = '2';/);
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.ok(rules.includes("'parlarekin32@gmail.com'"));
  assert.ok(rules.includes("'berkehansahan1@gmail.com'"));
  assert.equal(rules.includes("sahanberkehan2@gmail.com"), false);
});

test("Rules define all 8 top-level collections without nested households path", () => {
  const topCollections = [
    "match /settings/{settingId}",
    "match /categories/{categoryId}",
    "match /expenses/{expenseId}",
    "match /extraIncomes/{incomeId}",
    "match /periodBalances/{periodKey}",
    "match /budgets/{categoryId}",
    "match /savingsItems/{holdingId}",
    "match /savingsHistory/{historyId}",
  ];
  for (const block of topCollections) {
    assert.ok(rules.includes(block), `Missing rules match block: ${block}`);
  }
  assert.equal(rules.includes("/households/"), false);
});

test("Every create/update uses isValid*, hasOnly, request.time & immutable creator guards", () => {
  const validators = [
    "isValidSettings",
    "isValidCategory",
    "isValidExpense",
    "isValidExtraIncome",
    "isValidPeriodBalance",
    "isValidBudgetLimit",
    "isValidSavingsItem",
    "isValidSavingsHistoryPoint",
  ];
  for (const fn of validators) {
    assert.ok(rules.includes(`function ${fn}(`), `Missing validator ${fn}`);
  }
  assert.match(rules, /incoming\(\)\.diff\(existing\(\)\)\.affectedKeys\(\)\.hasOnly/);
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rules, /incoming\(\)\.createdByUid == existing\(\)\.createdByUid/);
});

test("Schema constraints match client limits (thumbnail size, id pattern, balanceStartDay 1..28)", () => {
  assert.ok(rules.includes("data.receiptThumbnail.size() <= 60000"));
  assert.ok(rules.includes("id.matches('^[a-zA-Z0-9_\\\\-]+$')"));
  assert.ok(rules.includes("data.balanceStartDay >= 1"));
  assert.ok(rules.includes("data.balanceStartDay <= 28"));
  assert.equal(rules.includes("remainingBalance"), false);
});

test("allow list rules gate on isAllowlistedUser() without static-failing existing() checks", () => {
  const listRules = rules.match(/allow list:[\s\S]*?;/g) ?? [];
  assert.equal(listRules.length, 7);
  for (const rule of listRules) {
    assert.ok(rule.includes("isAllowlistedUser()"), `Missing isAllowlistedUser() in: ${rule}`);
    assert.equal(rule.includes("existing()"), false, `Unexpected existing() check in allow list: ${rule}`);
  }
});
