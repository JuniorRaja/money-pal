import type { Category } from "@/data/schema";
import { matchFieldForGroup, type ReviewGroup } from "./group";

export type CommitPlanAssignment = { categoryId: string };

export type CommitPlanRow = { row_id: string; suggested_category_id: string | null };

export type CommitPlanRule = {
  pattern: string;
  category_id: string;
  account_id: string | null;
  match_field: "note" | "narration" | "payee";
};

/**
 * Rows for every group (settled keyword guesses still categorise the rows), but rules only for
 * groups the user explicitly assigned — a guess the user never touched is never taught.
 */
export function buildCommitPlan({
  groups,
  categories,
  assignments,
  accountId,
}: {
  groups: readonly ReviewGroup[];
  categories: readonly Pick<Category, "id" | "name">[];
  assignments: ReadonlyMap<string, CommitPlanAssignment>;
  accountId: string | null;
}): { rows: CommitPlanRow[]; rules: CommitPlanRule[] } {
  const rows: CommitPlanRow[] = [];
  const rules: CommitPlanRule[] = [];
  for (const group of groups) {
    const assigned = assignments.get(group.id)?.categoryId;
    const suggested = group.suggestedCategoryName
      ? categories.find((c) => c.name === group.suggestedCategoryName)?.id
      : undefined;
    // Truthiness, not `??`: a blank category id must fall back to null, as it did inline.
    const resolved = assigned ?? (group.band === "settled" ? suggested : undefined);
    const categoryId = resolved ? resolved : null;
    for (const row_id of group.rowIds) rows.push({ row_id, suggested_category_id: categoryId });
    if (assigned && group.key.trim()) {
      rules.push({
        pattern: group.key,
        category_id: assigned,
        account_id: accountId,
        match_field: matchFieldForGroup(group),
      });
    }
  }
  return { rows, rules };
}
