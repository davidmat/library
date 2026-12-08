/**
 * The admin page's API (decision 179): the model behind every workload alias. Only admins reach
 * it. Settings apply to every account, are stored in D1 over the Worker's `WORKLOADS` defaults,
 * and are in use everywhere within `SETTINGS_TTL_MS`. Changing the embedding model re-embeds
 * every library.
 */
import { settingOf, WORKLOAD_KIND, type Workload, WorkloadSetting } from "@library/ai";
import {
  AI_WORKLOADS,
  AiCatalogueModel,
  AiSetting,
  type AiSettings,
  type AiWorkload,
  type WebSearchTrial,
} from "@library/schema";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import catalogueFile from "../config/models.json";
import { effectiveConfig, forgetSettings, modelsFor, storedSettings, workloadConfig } from "./ai";
import type { AppEnv } from "./auth";
import { reembedProgress, startReembed } from "./reembed";

const catalogue = z.object({ models: z.array(AiCatalogueModel) }).parse(catalogueFile).models;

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

admin.get("/ai", async (c) => c.json(await aiSettings(c.env)));

/** Sets a workload's model. The body is an `AiSetting` of the workload's kind. */
admin.put("/ai/:workload", async (c) => {
  const workload = c.req.param("workload");
  if (!isAiWorkload(workload)) return c.json({ error: "no such workload" }, 404);
  const body = AiSetting.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "invalid setting", issues: body.error.issues }, 400);
  const setting = WorkloadSetting.parse(body.data);
  if (setting.kind !== WORKLOAD_KIND[workload])
    return c.json({ error: `${workload} needs a ${WORKLOAD_KIND[workload]} model` }, 400);
  if (setting.kind === "chat" && setting.fallback && workload === "agent")
    return c.json({ error: "the Librarian's model cannot have a fallback yet" }, 400);
  if (setting.kind === "chat" && setting.fallback === setting.model)
    return c.json({ error: "the fallback must be another model" }, 400);
  const base = workloadConfig(c.env);
  if (setting.kind === "embedding" && setting.dimensions !== base.embed.dimensions)
    return c.json(
      {
        error: `the search index holds vectors of ${base.embed.dimensions} dimensions; this model's are ${setting.dimensions}`,
      },
      400,
    );
  return save(c.env, c.var.userId, workload, setting);
});

/** Returns a workload to the model the Worker's configuration names. */
admin.delete("/ai/:workload", async (c) => {
  const workload = c.req.param("workload");
  if (!isAiWorkload(workload)) return c.json({ error: "no such workload" }, 404);
  return save(c.env, c.var.userId, workload, null);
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

async function save(
  env: Env,
  userId: string,
  workload: Workload,
  setting: WorkloadSetting | null,
): Promise<Response> {
  const before = settingOf(await effectiveConfig(env, { fresh: true }), workload);
  if (setting)
    await env.DB.prepare(
      `INSERT INTO ai_settings (workload, setting, updated_by, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (workload) DO UPDATE SET setting = excluded.setting,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    )
      .bind(workload, JSON.stringify(setting), userId, Date.now())
      .run();
  else await env.DB.prepare("DELETE FROM ai_settings WHERE workload = ?").bind(workload).run();
  forgetSettings();
  const after = settingOf(await effectiveConfig(env, { fresh: true }), workload);
  if (embeddingChanged(before, after)) await startReembed(env, after.model);
  return Response.json(await aiSettings(env));
}
