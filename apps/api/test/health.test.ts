import { SELF } from "cloudflare:test";
import { Health } from "@library/schema";
import { describe, expect, it } from "vitest";

describe("GET /health", () => {
  it("returns the commit and environment the Worker was deployed with", async () => {
    const response = await SELF.fetch("https://api.test/health");
    expect(response.status).toBe(200);
    const body = Health.parse(await response.json());
    // In tests the local vars apply; deploys override COMMIT with the Git SHA.
    expect(body).toEqual({ status: "ok", commit: "local", environment: "local" });
  });

  it("allows the web app origin", async () => {
    const response = await SELF.fetch("https://api.test/health", {
      headers: { Origin: "http://localhost:5173" },
    });
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:5173");
  });
});
