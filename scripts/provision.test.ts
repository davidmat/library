import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { type Api, provision, resourcesFor, withDatabaseId, withKvIds } from "./provision.ts";

const config = readFileSync(new URL("../apps/api/wrangler.jsonc", import.meta.url), "utf8");

describe("resourcesFor", () => {
  it.each(["staging", "production"])("reads the %s resources from the API config", (env) => {
    expect(resourcesFor(config, env)).toEqual({
      d1: `library-${env}`,
      r2: [`library-${env}-snapshots`],
      queues: [`library-${env}-ingest`],
      vectorize: [`library-${env}-items`],
      kv: [{ binding: "OAUTH_KV", title: `library-${env}-oauth-kv` }],
    });
  });

  it("rejects an unknown environment", () => {
    expect(() => resourcesFor(config, "preview")).toThrow(/preview/);
  });
});

/** A fake Cloudflare account that records calls. */
function fakeAccount(existing: {
  d1?: boolean;
  r2?: boolean;
  queue?: boolean;
  index?: boolean;
  kv?: boolean;
}) {
  const calls: string[] = [];
  const api: Api = async (method, path, body) => {
    calls.push(`${method} ${path}${body ? ` ${JSON.stringify(body)}` : ""}`);
    if (method === "POST" && path === "/d1/database")
      return { status: 200, result: { uuid: "new-id" } };
    if (method === "POST" && path === "/storage/kv/namespaces")
      return { status: 200, result: { id: "new-kv" } };
    if (method === "POST") return { status: 200, result: {} };
    if (path.startsWith("/d1/database"))
      return {
        status: 200,
        result: existing.d1 ? [{ name: "library-staging", uuid: "old-id" }] : [],
      };
    if (path.startsWith("/r2/buckets/")) return { status: existing.r2 ? 200 : 404, result: null };
    if (path.startsWith("/queues"))
      return {
        status: 200,
        result: existing.queue ? [{ queue_name: "library-staging-ingest" }] : [],
      };
    if (path.startsWith("/vectorize/")) return { status: existing.index ? 200 : 404, result: null };
    if (path.startsWith("/storage/kv/namespaces"))
      return {
        status: 200,
        result: existing.kv ? [{ id: "old-kv", title: "library-staging-oauth-kv" }] : [],
      };
    throw new Error(`unexpected ${method} ${path}`);
  };
  return { api, calls };
}

describe("provision", () => {
  const resources = resourcesFor(config, "staging");

  it("creates every missing resource, with a 1024-dimension cosine index", async () => {
    const { api, calls } = fakeAccount({});
    expect(await provision(api, resources, () => {})).toEqual({
      databaseId: "new-id",
      kvIds: { OAUTH_KV: "new-kv" },
    });
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual([
      'POST /d1/database {"name":"library-staging"}',
      'POST /r2/buckets {"name":"library-staging-snapshots"}',
      'POST /queues {"queue_name":"library-staging-ingest"}',
      'POST /vectorize/v2/indexes {"name":"library-staging-items","config":{"dimensions":1024,"metric":"cosine"}}',
      'POST /storage/kv/namespaces {"title":"library-staging-oauth-kv"}',
    ]);
  });

  it("creates nothing when everything exists, and returns the existing database ID", async () => {
    const { api, calls } = fakeAccount({ d1: true, r2: true, queue: true, index: true, kv: true });
    expect(await provision(api, resources, () => {})).toEqual({
      databaseId: "old-id",
      kvIds: { OAUTH_KV: "old-kv" },
    });
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual([]);
  });
});

describe("withDatabaseId", () => {
  it("sets only the chosen environment's database ID and keeps comments", () => {
    const updated = withDatabaseId(config, "staging", "abc-123");
    expect(updated).toContain("// API Worker.");
    expect(resourcesFor(updated, "staging").d1).toBe("library-staging");
    expect(updated.match(/"database_id": "abc-123"/g)).toHaveLength(1);
    expect(updated).toContain('"database_id": "PROVISIONED_IN_CI"'); // production untouched
  });
});

describe("withKvIds", () => {
  it("sets only the chosen environment's KV namespace IDs", () => {
    const updated = withKvIds(config, "production", { OAUTH_KV: "kv-123" });
    expect(updated.match(/"id": "kv-123"/g)).toHaveLength(1);
    expect(updated).toMatch(/"production"[\s\S]*"id": "kv-123"/);
    expect(() => withKvIds(config, "staging", {})).toThrow(/OAUTH_KV/);
  });
});
