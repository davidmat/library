/**
 * Creates the Cloudflare resources a Worker needs in an environment, if they do not exist yet, and
 * writes the D1 database ID and KV namespace IDs into its Wrangler config in the CI workspace
 * (never committed). Runs once per Worker: the API (apps/api) and the MCP Worker (apps/mcp).
 *
 * Runs only in GitHub Actions, with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID from secrets.
 * Usage: node scripts/provision.ts <staging|production> [path/to/wrangler.jsonc]
 *
 * Resource names come from the environment's section of the Worker's wrangler.jsonc, so that file
 * stays the single source of truth. Endpoints match the ones Wrangler itself calls.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyEdits, modify, parse } from "jsonc-parser";
import { copyDatabase, MOVES } from "./move-database.ts";

/** Decision 80: the index is created before the embedding model is chosen (milestone 5). */
export const VECTORIZE_DIMENSIONS = 1024;
export const VECTORIZE_METRIC = "cosine";

export type Resources = {
  /** The D1 database, or null for a Worker without one (the MCP Worker). */
  d1: string | null;
  r2: string[];
  queues: string[];
  vectorize: string[];
  /** KV namespaces by binding, with the title the namespace is found by. */
  kv: { binding: string; title: string }[];
};

/** A KV namespace's title: `library-<environment>-<binding>`, such as `library-staging-oauth-kv`. */
export function kvTitle(environment: string, binding: string): string {
  return `library-${environment}-${binding.toLowerCase().replaceAll("_", "-")}`;
}

type EnvConfig = {
  d1_databases?: { database_name: string }[];
  r2_buckets?: { bucket_name: string }[];
  queues?: { producers?: { queue: string }[]; consumers?: { queue: string }[] };
  vectorize?: { index_name: string }[];
  kv_namespaces?: { binding: string }[];
};

export function resourcesFor(configText: string, environment: string): Resources {
  const config = parse(configText) as { env?: Record<string, EnvConfig> };
  const env = config.env?.[environment];
  if (!env) throw new Error(`No "${environment}" environment in wrangler config`);
  const d1 = env.d1_databases?.[0]?.database_name ?? null;
  const queues = new Set([
    ...(env.queues?.producers ?? []).map((q) => q.queue),
    ...(env.queues?.consumers ?? []).map((q) => q.queue),
  ]);
  return {
    d1,
    r2: (env.r2_buckets ?? []).map((b) => b.bucket_name),
    queues: [...queues],
    vectorize: (env.vectorize ?? []).map((v) => v.index_name),
    kv: (env.kv_namespaces ?? []).map((n) => ({
      binding: n.binding,
      title: kvTitle(environment, n.binding),
    })),
  };
}

export type Api = (
  method: "GET" | "POST" | "DELETE",
  path: string,
  body?: unknown,
) => Promise<ApiResponse>;
export type ApiResponse = { status: number; result: unknown };

export function cloudflareApi(token: string, accountId: string, fetchImpl = fetch): Api {
  return async (method, path, body) => {
    const init: RequestInit = {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    };
    if (body !== undefined) init.body = JSON.stringify(body);
    const response = await fetchImpl(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}${path}`,
      init,
    );
    const json = (await response.json()) as { success: boolean; result: unknown; errors: unknown };
    if (!response.ok && response.status !== 404) {
      throw new Error(
        `${method} ${path} failed (${response.status}): ${JSON.stringify(json.errors)}`,
      );
    }
    return { status: response.status, result: json.result };
  };
}

type Log = (line: string) => void;

export type Provisioned = {
  databaseId: string | null;
  /** KV namespace IDs by binding. */
  kvIds: Record<string, string>;
};

/** Ensures every resource exists. Returns the IDs the config needs. Safe to run on every deploy. */
export async function provision(
  api: Api,
  resources: Resources,
  log: Log,
  copy: typeof copyDatabase = copyDatabase,
): Promise<Provisioned> {
  let databaseId: string | null = null;
  if (resources.d1) {
    const databases = (await api("GET", `/d1/database?name=${encodeURIComponent(resources.d1)}`))
      .result as { name: string; uuid: string }[];
    databaseId = databases.find((db) => db.name === resources.d1)?.uuid ?? null;
    if (databaseId) {
      log(`D1 ${resources.d1}: exists`);
    } else {
      // A database in MOVES starts as a copy of the one it replaces, in its new region.
      const move = MOVES[resources.d1];
      const body = move
        ? { name: resources.d1, primary_location_hint: move.location }
        : { name: resources.d1 };
      const created = (await api("POST", "/d1/database", body)).result as { uuid: string };
      databaseId = created.uuid;
      log(`D1 ${resources.d1}: created${move ? ` in ${move.location}` : ""}`);
      if (move) {
        const old = (
          (await api("GET", `/d1/database?name=${encodeURIComponent(move.from)}`)).result as {
            name: string;
            uuid: string;
          }[]
        ).find((db) => db.name === move.from);
        try {
          if (!old) throw new Error(`D1 ${move.from} to copy from does not exist`);
          log(`D1 ${resources.d1}: copying ${move.from}`);
          await copy(api, old.uuid, created.uuid, log);
        } catch (error) {
          // Leaves no half-copied database behind, so the next deploy copies again.
          await api("DELETE", `/d1/database/${created.uuid}`);
          throw error;
        }
      }
    }
  }

  for (const bucket of resources.r2) {
    if ((await api("GET", `/r2/buckets/${bucket}`)).status === 404) {
      await api("POST", "/r2/buckets", { name: bucket });
      log(`R2 ${bucket}: created`);
    } else {
      log(`R2 ${bucket}: exists`);
    }
  }

  for (const queue of resources.queues) {
    const found = (await api("GET", `/queues?name=${encodeURIComponent(queue)}`)).result as {
      queue_name: string;
    }[];
    if (found.some((q) => q.queue_name === queue)) {
      log(`Queue ${queue}: exists`);
    } else {
      await api("POST", "/queues", { queue_name: queue });
      log(`Queue ${queue}: created`);
    }
  }

  for (const index of resources.vectorize) {
    if ((await api("GET", `/vectorize/v2/indexes/${index}`)).status === 404) {
      await api("POST", "/vectorize/v2/indexes", {
        name: index,
        config: { dimensions: VECTORIZE_DIMENSIONS, metric: VECTORIZE_METRIC },
      });
      log(`Vectorize ${index}: created (${VECTORIZE_DIMENSIONS} dimensions, ${VECTORIZE_METRIC})`);
    } else {
      log(`Vectorize ${index}: exists`);
    }
  }

  const kvIds: Record<string, string> = {};
  for (const { binding, title } of resources.kv) {
    let id: string | undefined;
    for (let page = 1; !id; page++) {
      const found = (await api("GET", `/storage/kv/namespaces?per_page=100&page=${page}`))
        .result as { id: string; title: string }[];
      id = found.find((n) => n.title === title)?.id;
      if (found.length < 100) break;
    }
    if (id) {
      log(`KV ${title}: exists`);
    } else {
      id = ((await api("POST", "/storage/kv/namespaces", { title })).result as { id: string }).id;
      log(`KV ${title}: created`);
    }
    kvIds[binding] = id;
  }

  return { databaseId, kvIds };
}

/** Writes the D1 database ID into the environment's section, keeping comments and formatting. */
export function withDatabaseId(configText: string, environment: string, databaseId: string) {
  const edits = modify(
    configText,
    ["env", environment, "d1_databases", 0, "database_id"],
    databaseId,
    {},
  );
  return applyEdits(configText, edits);
}

/** Writes KV namespace IDs into the environment's section, by binding. */
export function withKvIds(configText: string, environment: string, ids: Record<string, string>) {
  const config = parse(configText) as { env?: Record<string, EnvConfig> };
  const namespaces = config.env?.[environment]?.kv_namespaces ?? [];
  let text = configText;
  namespaces.forEach((namespace, index) => {
    const id = ids[namespace.binding];
    if (!id) throw new Error(`No KV namespace ID for ${namespace.binding}`);
    text = applyEdits(
      text,
      modify(text, ["env", environment, "kv_namespaces", index, "id"], id, {}),
    );
  });
  return text;
}

async function main() {
  const [environment, configPath = "apps/api/wrangler.jsonc"] = process.argv.slice(2);
  if (environment !== "staging" && environment !== "production") {
    throw new Error("Usage: node scripts/provision.ts <staging|production> [wrangler.jsonc]");
  }
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !accountId)
    throw new Error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are required");

  const configText = readFileSync(configPath, "utf8");
  const resources = resourcesFor(configText, environment);
  const { databaseId, kvIds } = await provision(
    cloudflareApi(token, accountId),
    resources,
    console.log,
  );
  const withDatabase = databaseId
    ? withDatabaseId(configText, environment, databaseId)
    : configText;
  writeFileSync(configPath, withKvIds(withDatabase, environment, kvIds));
  console.log(`Wrote resource IDs for ${environment} into ${configPath}`);
}

if (import.meta.main) {
  await main();
}
