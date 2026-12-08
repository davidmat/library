/**
 * The usage ledger and the monthly budget (docs/architecture.md, "Budget"; decision 32). Every
 * model call is admitted here before it is made and recorded here after, per user: this is the one
 * place the budget is enforced.
 */
import {
  admits,
  type BudgetLevel,
  budgetLevel,
  type Gate,
  monthStart,
  type Priority,
  type Usage,
  type Workload,
} from "@library/ai";
import type { UsageSummary } from "@library/schema";
import { newId, now } from "./util";

export class Ledger implements Gate {
  constructor(
    private readonly db: D1Database,
    readonly userId: string,
    private readonly clock: () => number = now,
  ) {}

  async spentThisMonth(): Promise<number> {
    const row = await this.db
      .prepare(
        "SELECT COALESCE(SUM(cost_micro_eur), 0) AS spent FROM usage WHERE user_id = ? AND created_at >= ?",
      )
      .bind(this.userId, monthStart(this.clock()))
      .first<{ spent: number }>();
    return row?.spent ?? 0;
  }

  async budget(): Promise<number> {
    const row = await this.db
      .prepare("SELECT monthly_budget_micro_eur AS budget FROM users WHERE id = ?")
      .bind(this.userId)
      .first<{ budget: number }>();
    return row?.budget ?? 0;
  }

  async level(): Promise<BudgetLevel> {
    const [spent, budget] = await Promise.all([this.spentThisMonth(), this.budget()]);
    return budgetLevel(spent, budget);
  }

  async admit(_workload: Workload, priority: Priority): Promise<boolean> {
    if (priority === "essential") return true;
    return admits(await this.level(), priority);
  }

  /** Records one call. */
  async record(
    workload: Workload,
    priority: Priority,
    usage: Usage,
    costMicroEur: number,
  ): Promise<void> {
    await this.db
      .prepare(
        "INSERT INTO usage (id, user_id, workload, priority, input_units, output_units, cost_micro_eur, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        newId(),
        this.userId,
        workload,
        priority,
        usage.input,
        usage.output,
        costMicroEur,
        this.clock(),
      )
      .run();
  }

  async summary(): Promise<UsageSummary> {
    const since = monthStart(this.clock());
    const [budget, { results }] = await Promise.all([
      this.budget(),
      this.db
        .prepare(
          `SELECT workload, COUNT(*) AS calls, SUM(cost_micro_eur) AS cost FROM usage
           WHERE user_id = ? AND created_at >= ? GROUP BY workload ORDER BY workload`,
        )
        .bind(this.userId, since)
        .all<{ workload: string; calls: number; cost: number }>(),
    ]);
    const spent = results.reduce((sum, row) => sum + row.cost, 0);
    return {
      monthStart: since,
      budgetEur: budget / 1_000_000,
      spentEur: spent / 1_000_000,
      level: budgetLevel(spent, budget),
      workloads: results.map((row) => ({
        workload: row.workload,
        calls: row.calls,
        spentEur: row.cost / 1_000_000,
      })),
    };
  }
}
