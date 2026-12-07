/**
 * Creates the Cloudflare resources an environment needs, if they do not exist yet, and writes the
 * D1 database ID into the API's Wrangler config in the CI workspace (never committed).
 *
 * Runs only in GitHub Actions, with CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID from secrets.
 * Usage: node scripts/provision.ts <staging|production> [path/to/wrangler.jsonc]
 *
 * Resource names come from the environment's section of apps/api/wrangler.jsonc, so that file
 * stays the single source of truth. Endpoints match the ones Wrangler itself calls.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyEdits, modify, parse } from "jsonc-parser";

/** Decision 70: the index is created before the embedding model is chosen (milestone 5). */
export const VECTORIZE_DIMENSIONS = 1024;
export const VECTORIZE_METRIC = "cosine";

export type Resources = {
  d1: string;
  r2: string[];
  queues: string[];
  vectorize: string[];
};

type EnvConfig = {
  d1_databases?: { database_name: string }[];
  r2_buckets?: { bucket_name: string }[];
  queues?: { producers?: { queue: string }[]; consumers?: { queue: string }[] };
  vectorize?: { index_name: string }[];
};

export function resourcesFor(configText: string, environment: string): Resources {
  const config = parse(configText) as { env?: Record<string, EnvConfig> };
  const env = config.env?.[environment];
  if (!env) throw new Error(`No "${environment}" environment in wrangler config`);
  const d1 = env.d1_databases?.[0]?.database_name;
  if (!d1) throw new Error(`Environment "${environment}" has no D1 database`);
  const queues = new Set([
    ...(env.queues?.producers ?? []).map((q) => q.queue),
    ...(env.queues?.consumers ?? []).map((q) => q.queue),
  ]);
  return {
    d1,
    r2: (env.r2_buckets ?? []).map((b) => b.bucket_name),
    queues: [...queues],
    vectorize: (env.vectorize ?? []).map((v) => v.index_name),
  };
}

export type Api = (method: "GET" | "POST", path: string, body?: unknown) => Promise<ApiResponse>;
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

/** Ensures every resource exists. Returns the D1 database ID. Safe to run on every deploy. */
export async function provision(api: Api, resources: Resources, log: Log): Promise<string> {
  const databases = (await api("GET", `/d1/database?name=${encodeURIComponent(resources.d1)}`))
    .result as { name: string; uuid: string }[];
  let databaseId = databases.find((db) => db.name === resources.d1)?.uuid;
  if (databaseId) {
    log(`D1 ${resources.d1}: exists`);
  } else {
    databaseId = (
      (await api("POST", "/d1/database", { name: resources.d1 })).result as {
        uuid: string;
      }
    ).uuid;
    log(`D1 ${resources.d1}: created`);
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

  return databaseId;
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
  const databaseId = await provision(cloudflareApi(token, accountId), resources, console.log);
  writeFileSync(configPath, withDatabaseId(configText, environment, databaseId));
  console.log(`Wrote D1 database ID for ${environment} into ${configPath}`);
}

if (import.meta.main) {
  await main();
}
