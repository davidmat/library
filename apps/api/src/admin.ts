/**
 * The admin page's API (decision 179): the model behind every workload alias. Only admins reach
 * it. Settings apply to every account, are stored in D1 over the Worker's `WORKLOADS` defaults,
 * and are in use everywhere within `SETTINGS_TTL_MS`. Changing the embedding model re-embeds
 * every library. Admins also invite people (decision 241).
 */
import { settingOf, WORKLOAD_KIND, type Workload, WorkloadSetting } from "@library/ai";
import {
  AI_WORKLOADS,
  AiCatalogueModel,
  AiSetting,
  type AiSettings,
  type AiWorkload,
  type CreatedInvite,
  CreateInvite,
  type Invite,
  type InviteList,
  type WebSearchTrial,
} from "@library/schema";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import catalogueFile from "../config/models.json";
import { adminJobs } from "./admin-jobs";
import { effectiveConfig, forgetSettings, modelsFor, storedSettings, workloadConfig } from "./ai";
import type { AppEnv } from "./auth";
import { reembedProgress, startReembed } from "./reembed";
import { newId, now, randomToken, sha256Hex } from "./util";

export const catalogue = z
  .object({ models: z.array(AiCatalogueModel) })
  .parse(catalogueFile).models;

/** Whether an account may change settings that apply to every account. */
export async function isAdmin(db: D1Database, userId: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT admin FROM users WHERE id = ? AND deleted_at IS NULL")
    .bind(userId)
    .first<{ admin: number }>();
  return row?.admin === 1;
}

const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  if (!(await isAdmin(c.env.DB, c.var.userId))) return c.json({ error: "admins only" }, 403);
  await next();
});

async function aiSettings(env: Env): Promise<AiSettings> {
  const base = workloadConfig(env);
  const current = await effectiveConfig(env, { fresh: true });
  const stored = await storedSettings(env.DB);
  return {
    workloads: AI_WORKLOADS.map((workload) => {
      const changed = stored.get(workload);
      return {
        workload,
        kind: WORKLOAD_KIND[workload],
        current: settingOf(current, workload),
        default: settingOf(base, workload),
        changed: changed ? { at: changed.updatedAt, by: changed.updatedBy } : null,
      };
    }),
    catalogue,
    embedDimensions: base.embed.dimensions,
    reembed: await reembedProgress(env.DB),
  };
}

/** Whether two embedding settings write vectors that cannot be compared. */
function embeddingChanged(a: WorkloadSetting, b: WorkloadSetting): boolean {
  if (a.kind !== "embedding" || b.kind !== "embedding") return false;
  return a.model !== b.model || a.protocol !== b.protocol || a.dimensions !== b.dimensions;
}

const isAiWorkload = (name: string): name is AiWorkload =>
  (AI_WORKLOADS as readonly string[]).includes(name);

export const admin = new Hono<AppEnv>();
admin.use("*", requireAdmin);
admin.route("/jobs", adminJobs);

admin.get("/ai", async (c) => c.json(await aiSettings(c.env)));

/**
 * Why a setting cannot be the workload's model, or null when it can. The bench's "Make default"
 * goes through the same check (decision 338).
 */
export function settingProblem(
  env: Env,
  workload: Workload,
  setting: WorkloadSetting,
): string | null {
  if (setting.kind !== WORKLOAD_KIND[workload])
    return `${workload} needs a ${WORKLOAD_KIND[workload]} model`;
  if (setting.kind === "chat" && setting.fallback && workload === "agent")
    return "the Librarian's model cannot have a fallback yet";
  if (setting.kind === "chat" && setting.fallback === setting.model)
    return "the fallback must be another model";
  const base = workloadConfig(env);
  if (setting.kind === "embedding" && setting.dimensions !== base.embed.dimensions)
    return `the search index holds vectors of ${base.embed.dimensions} dimensions; this model's are ${setting.dimensions}`;
  return null;
}

/** Sets a workload's model. The body is an `AiSetting` of the workload's kind. */
admin.put("/ai/:workload", async (c) => {
  const workload = c.req.param("workload");
  if (!isAiWorkload(workload)) return c.json({ error: "no such workload" }, 404);
  const body = AiSetting.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid setting", issues: body.error.issues }, 400);
  const setting = WorkloadSetting.parse(body.data);
  const problem = settingProblem(c.env, workload, setting);
  if (problem) return c.json({ error: problem }, 400);
  await saveSetting(c.env, c.var.userId, workload, setting, { via: "admin" });
  return c.json(await aiSettings(c.env));
});

/** Returns a workload to the model the Worker's configuration names. */
admin.delete("/ai/:workload", async (c) => {
  const workload = c.req.param("workload");
  if (!isAiWorkload(workload)) return c.json({ error: "no such workload" }, 404);
  await saveSetting(c.env, c.var.userId, workload, null, { via: "admin" });
  return c.json(await aiSettings(c.env));
});

/**
 * Makes one real web search with the provider in use, metered to the admin like any search, so
 * the admin can see that the provider's key in the gateway works.
 */
admin.post("/ai/websearch/try", async (c) => {
  const body = z
    .object({ query: z.string().trim().min(2).max(300) })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "give a query of 2 to 300 characters" }, 400);
  const config = await effectiveConfig(c.env, { fresh: true });
  const query = body.data.query;
  const trial = { provider: config.websearch.model, query };
  try {
    const results = await (await modelsFor(c.env, c.var.userId)).webSearch(query, "standard", {
      limit: 3,
    });
    return c.json({
      ...trial,
      ok: true,
      results: results.map((r) => ({ url: r.url, title: r.title })),
      error: null,
    } satisfies WebSearchTrial);
  } catch (error) {
    return c.json({
      ...trial,
      ok: false,
      results: [],
      error: (error as Error).message,
    } satisfies WebSearchTrial);
  }
});

/** Starts re-embedding again with the model in use, for a run that stopped. */
admin.post("/ai/reembed", async (c) => {
  const config = await effectiveConfig(c.env, { fresh: true });
  await startReembed(c.env, config.embed.model);
  return c.json(await aiSettings(c.env));
});

/** Where a change of model came from: the admin page, or a bench run (decision 338). */
export type SettingSource =
  | { via: "admin" }
  | { via: "bench"; runId: string; score: number; cases: number; datasetVersion: string };

/**
 * Writes a workload's setting (null: back to the default) and records the change in
 * `ai_settings_changes`, with the setting before and after, who made it and from where.
 */
export async function saveSetting(
  env: Env,
  userId: string,
  workload: Workload,
  setting: WorkloadSetting | null,
  source: SettingSource,
): Promise<void> {
  const before = settingOf(await effectiveConfig(env, { fresh: true }), workload);
  const at = Date.now();
  const write = setting
    ? env.DB.prepare(
        `INSERT INTO ai_settings (workload, setting, updated_by, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (workload) DO UPDATE SET setting = excluded.setting,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      ).bind(workload, JSON.stringify(setting), userId, at)
    : env.DB.prepare("DELETE FROM ai_settings WHERE workload = ?").bind(workload);
  await env.DB.batch([
    write,
    env.DB.prepare(
      `INSERT INTO ai_settings_changes (id, workload, before, after, changed_by, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      newId(),
      workload,
      JSON.stringify(before),
      setting ? JSON.stringify(setting) : null,
      userId,
      JSON.stringify(source),
      at,
    ),
  ]);
  forgetSettings();
  const after = settingOf(await effectiveConfig(env, { fresh: true }), workload);
  if (embeddingChanged(before, after)) await startReembed(env, after.model);
}

type InviteRow = {
  id: string;
  note: string | null;
  created_at: number;
  expires_at: number;
  used_at: number | null;
  used_by_name: string | null;
  revoked_at: number | null;
};

const INVITE_COLUMNS =
  "i.id, i.note, i.created_at, i.expires_at, i.used_at, i.revoked_at, u.name AS used_by_name";

function invite(row: InviteRow): Invite {
  return {
    id: row.id,
    note: row.note,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    usedAt: row.used_at,
    usedBy: row.used_by_name,
    revoked: row.revoked_at !== null,
  };
}

async function inviteById(db: D1Database, id: string): Promise<Invite | null> {
  const row = await db
    .prepare(
      `SELECT ${INVITE_COLUMNS} FROM invites i LEFT JOIN users u ON u.id = i.used_by WHERE i.id = ?`,
    )
    .bind(id)
    .first<InviteRow>();
  return row ? invite(row) : null;
}

/** Every invite, newest first. Tokens are never stored, so no link can be listed. */
admin.get("/invites", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT ${INVITE_COLUMNS} FROM invites i LEFT JOIN users u ON u.id = i.used_by ORDER BY i.created_at DESC, i.id LIMIT 200`,
  ).all<InviteRow>();
  return c.json({ invites: results.map(invite) } satisfies InviteList);
});

/**
 * Makes a one-time invite and answers with its link, the only time the link exists: only the
 * token's SHA-256 is stored. The token is in the link's fragment, so it never reaches a server log.
 */
admin.post("/invites", async (c) => {
  const body = CreateInvite.safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) return c.json({ error: "invalid invite", issues: body.error.issues }, 400);
  const id = newId();
  const token = randomToken();
  const at = now();
  await c.env.DB.prepare(
    "INSERT INTO invites (id, token_hash, note, created_at, expires_at, created_by) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(
      id,
      await sha256Hex(token),
      body.data.note || null,
      at,
      at + body.data.days * 86_400_000,
      c.var.userId,
    )
    .run();
  const link = new URL(`/register#invite=${token}`, c.env.WEB_ORIGIN).toString();
  const created = await inviteById(c.env.DB, id);
  return c.json({ invite: created as Invite, link } satisfies CreatedInvite, 201);
});

/** Withdraws an invite that has not been used yet. */
admin.delete("/invites/:id", async (c) => {
  const result = await c.env.DB.prepare(
    "UPDATE invites SET revoked_at = ? WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL",
  )
    .bind(now(), c.req.param("id"))
    .run();
  const found = await inviteById(c.env.DB, c.req.param("id"));
  if (!found) return c.json({ error: "no such invite" }, 404);
  if (result.meta.changes !== 1 && found.usedAt !== null)
    return c.json({ error: "This invite has already been used." }, 409);
  return c.json(found);
});
