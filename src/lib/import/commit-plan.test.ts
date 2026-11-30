import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildCommitPlan } from "./commit-plan.ts";
import type { ReviewGroup } from "./group.ts";

const categories = [
  { id: "cat-dining", name: "Dining" },
  { id: "cat-travel", name: "Travel" },
];

function group(id: string, options: Partial<ReviewGroup> = {}): ReviewGroup {
  return {
    id,
    key: "swiggy",
    keyKind: "payee",
    type: "expense",
    label: "Swiggy",
    rowIds: [`${id}-r1`, `${id}-r2`],
    rowCount: 2,
    totalPaise: 100_000 as ReviewGroup["totalPaise"],
    firstDate: "2026-01-01",
    lastDate: "2026-01-02",
    payees: ["Swiggy"],
    suggestedCategoryName: null,
    confidence: 0,
    source: "none" as ReviewGroup["source"],
    band: "needs_input" as ReviewGroup["band"],
    recurrence: null,
    ...options,
  };
}

describe("buildCommitPlan", () => {
  it("categorises a settled group's rows from the suggestion but writes no rule", () => {
    const g = group("g1", {
      key: "dining",
      keyKind: "keyword",
      suggestedCategoryName: "Dining",
      band: "settled" as ReviewGroup["band"],
    });
    const { rows, rules } = buildCommitPlan({
      groups: [g],
      categories,
      assignments: new Map(),
      accountId: null,
    });
    assert.deepEqual(rows, [
      { row_id: "g1-r1", suggested_category_id: "cat-dining" },
      { row_id: "g1-r2", suggested_category_id: "cat-dining" },
    ]);
    assert.deepEqual(rules, []);
  });

  it("writes one rule for an assigned group, with the passed account id", () => {
    const g = group("g1");
    const assignments = new Map([["g1", { categoryId: "cat-travel" }]]);
    for (const accountId of [null, "acct-1"]) {
      const { rows, rules } = buildCommitPlan({ groups: [g], categories, assignments, accountId });
      assert.deepEqual(
        rows.map((r) => r.suggested_category_id),
        ["cat-travel", "cat-travel"],
      );
      assert.deepEqual(rules, [
        {
          pattern: "swiggy",
          category_id: "cat-travel",
          account_id: accountId,
          match_field: "payee",
        },
      ]);
    }
  });

  it("writes no rule for an assigned group with a blank key", () => {
    const g = group("g1", { key: "  " });
    const { rows, rules } = buildCommitPlan({
      groups: [g],
      categories,
      assignments: new Map([["g1", { categoryId: "cat-travel" }]]),
      accountId: null,
    });
    assert.equal(rows[0]?.suggested_category_id, "cat-travel");
    assert.deepEqual(rules, []);
  });

  it("leaves untouched needs_input and trivial groups uncategorised with no rule", () => {
    const groups = [
      group("g1", { suggestedCategoryName: "Dining" }),
      group("g2", { band: "trivial" as ReviewGroup["band"] }),
    ];
    const { rows, rules } = buildCommitPlan({
      groups,
      categories,
      assignments: new Map(),
      accountId: null,
    });
    assert.equal(rows.length, 4);
    assert.ok(rows.every((r) => r.suggested_category_id === null));
    assert.deepEqual(rules, []);
  });

  it("writes a rule when the user re-picks the category the keyword suggested", () => {
    const g = group("g1", {
      key: "dining",
      keyKind: "keyword",
      suggestedCategoryName: "Dining",
      band: "settled" as ReviewGroup["band"],
    });
    const { rows, rules } = buildCommitPlan({
      groups: [g],
      categories,
      assignments: new Map([["g1", { categoryId: "cat-dining" }]]),
      accountId: null,
    });
    assert.equal(rows[0]?.suggested_category_id, "cat-dining");
    assert.deepEqual(rules, [
      {
        pattern: "dining",
        category_id: "cat-dining",
        account_id: null,
        match_field: "narration",
      },
    ]);
  });

  it("falls back to null when an assignment carries a blank category id", () => {
    const g = group("g1", {
      key: "dining",
      keyKind: "keyword",
      suggestedCategoryName: "Dining",
      band: "settled" as ReviewGroup["band"],
    });
    const { rows, rules } = buildCommitPlan({
      groups: [g],
      categories,
      assignments: new Map([["g1", { categoryId: "" }]]),
      accountId: null,
    });
    assert.ok(rows.every((r) => r.suggested_category_id === null));
    assert.deepEqual(rules, []);
  });
});
