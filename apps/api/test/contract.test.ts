/**
 * The API serves exactly the routes of the contract in packages/schema (decision 204), and answers
 * in the shapes it names. A route added to the API without a contract entry, or a contract entry
 * the API does not serve, fails here.
 */
import { CONTRACT, RETIRED_PATHS } from "@library/schema/contract";
import { openApiDocument } from "@library/schema/openapi";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { app } from "../src/index";
import { call, createUser } from "./helpers";

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);

/** Every route the API Worker serves, as `METHOD /path/{param}`. */
function servedRoutes(): string[] {
  const routes = new Set<string>();
  for (const route of app.routes) {
    if (!METHODS.has(route.method) || route.path.includes("*")) continue;
    if (RETIRED_PATHS.includes(route.path)) continue;
    routes.add(`${route.method} ${route.path.replace(/:(\w+)/g, "{$1}")}`);
  }
  return [...routes].sort();
}

describe("the API contract", () => {
  it("names every route the API serves, and the API serves every route it names", () => {
    const named = CONTRACT.map((o) => `${o.method.toUpperCase()} ${o.path}`).sort();
    expect(new Set(named).size, "each route is named once").toBe(named.length);
    expect(servedRoutes()).toEqual(named);
  });

  it("is served as the OpenAPI document", async () => {
    const response = await call("/openapi.json");
    expect(response.status).toBe(200);
    const document = (await response.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(document).toEqual(openApiDocument());
    expect(document.openapi).toBe("3.1.0");
    expect(Object.keys(document.paths).length).toBe(new Set(CONTRACT.map((o) => o.path)).size);
  });

  it("answers the routes without parameters in the shapes it names", async () => {
    const { cookie } = await createUser();
    const plain = CONTRACT.filter(
      (o) =>
        o.method === "get" &&
        !o.path.includes("{") &&
        !o.admin &&
        (!o.query || o.query.safeParse({}).success) &&
        o.auth !== false &&
        o.response !== null &&
        typeof o.response === "object",
    );
    expect(plain.length).toBeGreaterThan(15);
    for (const o of plain) {
      const response = await call(o.path, { cookie });
      expect(response.status, o.path).toBe(o.status ?? 200);
      const parsed = (o.response as z.ZodType).safeParse(await response.json());
      expect(parsed.success, `${o.path}: ${JSON.stringify(parsed.error?.issues)}`).toBe(true);
    }
  });
});
