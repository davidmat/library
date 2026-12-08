/**
 * When the Librarian runs on a schedule (decision 36): the cron trigger calls this every 15
 * minutes. A user whose daily review is due gets one; a user with unread Periodicals entries gets
 * a reading run at most once an hour. Operation ids make a repeated call the same run.
 */
import type { PipelineMessage } from "../pipeline";
import { countCheck, MAX_CHECKS, stalledChecks, withholdUnchecked } from "../publicist";
import { now } from "../util";
import { type AgentRuntime, agentRuntime } from "./runtime";

/** Users handled per scheduler call, for each kind of run. */
const USERS_PER_RUN = 100;

export async function librarianSchedule(
  env: Env,
  runtime: AgentRuntime = agentRuntime(env),
  at = now(),
): Promise<{ reviews: number; readings: number }> {
  const day = new Date(at).toISOString().slice(0, 10);
  const hour = new Date(at).toISOString().slice(0, 13);
  const [due, reading] = await Promise.all([
    env.DB.prepare(
      `SELECT id FROM users WHERE deleted_at IS NULL AND (librarian_review_at IS NULL OR librarian_review_at <= ?)
       ORDER BY librarian_review_at LIMIT ?`,
    )
      .bind(at, USERS_PER_RUN)
      .all<{ id: string }>(),
    env.DB.prepare(
      `SELECT DISTINCT user_id AS id FROM entries WHERE state = 'unread' AND deleted_at IS NULL AND expires_at > ?
       LIMIT ?`,
    )
      .bind(at, USERS_PER_RUN)
      .all<{ id: string }>(),
  ]);
  let reviews = 0;
  let readings = 0;
  // One user's failure never holds up the others; the next scheduler call tries again.
  for (const { id } of due.results)
    await runtime
      .run(id, { kind: "review" }, `review:${day}`)
      .then(() => reviews++)
      .catch((error) => console.error("Librarian review failed", id, error));
  for (const { id } of reading.results)
    await runtime
      .run(id, { kind: "periodicals" }, `periodicals:${hour}`)
      .then(() => readings++)
      .catch((error) => console.error("Librarian reading failed", id, error));
  return { reviews, readings };
}

/**
 * When the Publicist runs (decision 51): once a day per user it looks for pitches, and pitches
 * whose grounding check did not finish are checked again, or withheld after three tries.
 */
export async function publicistSchedule(
  env: Env,
  runtime: AgentRuntime = agentRuntime(env),
  at = now(),
): Promise<{ pitchRuns: number; rechecks: number }> {
  const day = new Date(at).toISOString().slice(0, 10);
  const due = await env.DB.prepare(
    `SELECT id FROM users WHERE deleted_at IS NULL AND (publicist_pitch_at IS NULL OR publicist_pitch_at <= ?)
     ORDER BY publicist_pitch_at LIMIT ?`,
  )
    .bind(at, USERS_PER_RUN)
    .all<{ id: string }>();
  let pitchRuns = 0;
  for (const { id } of due.results)
    await runtime
      .run(id, { kind: "pitches" }, `pitches:${day}`)
      .then(() => pitchRuns++)
      .catch((error) => console.error("Publicist pitch run failed", id, error));
  let rechecks = 0;
  for (const stalled of await stalledChecks(env.DB, at)) {
    if (stalled.checks >= MAX_CHECKS) {
      await withholdUnchecked(env.DB, stalled.userId, stalled.pitchId, at);
      continue;
    }
    const check = await countCheck(env.DB, stalled.userId, stalled.pitchId, at);
    if (check === null) continue;
    await env.INGEST.send({
      stage: "ground",
      userId: stalled.userId,
      pitchId: stalled.pitchId,
      check,
    } satisfies PipelineMessage).catch(() => {});
    rechecks++;
  }
  return { pitchRuns, rechecks };
}
