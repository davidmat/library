/**
 * The monthly budget rule (decision 32): below 80% of the budget everything runs; from 80% only
 * essential and standard calls run (optional work, such as escalations, links and concept pages,
 * stops); from 100% only essential enrichment of new saves runs.
 */
import type { Priority } from "./workloads.ts";

export const REDUCED_AT = 0.8;
export const ESSENTIAL_ONLY_AT = 1;

export type BudgetLevel = "normal" | "reduced" | "essential-only";

export function budgetLevel(spentMicroEur: number, budgetMicroEur: number): BudgetLevel {
  if (budgetMicroEur <= 0) return "essential-only";
  const share = spentMicroEur / budgetMicroEur;
  if (share >= ESSENTIAL_ONLY_AT) return "essential-only";
  if (share >= REDUCED_AT) return "reduced";
  return "normal";
}

export function admits(level: BudgetLevel, priority: Priority): boolean {
  if (priority === "essential") return true;
  if (priority === "standard") return level !== "essential-only";
  return level === "normal";
}

/** The first moment of the calendar month (UTC) that `at` falls in: budgets reset monthly. */
export function monthStart(at: number): number {
  const date = new Date(at);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}
