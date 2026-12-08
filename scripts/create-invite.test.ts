import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { firstInviteSql, isTokenHash, newToken, webOrigin } from "./create-invite.ts";

const config = readFileSync(new URL("../apps/api/wrangler.jsonc", import.meta.url), "utf8");

describe("first invite", () => {
  it("links to each environment's web app", () => {
    expect(webOrigin(config, "staging")).toBe("https://library.stage.davidmat.com");
    expect(webOrigin(config, "production")).toBe("https://library.davidmat.com");
    expect(() => webOrigin(config, "nowhere")).toThrow();
  });

  it("makes the token locally and puts it only in the link's fragment", () => {
    const made = newToken("https://library.davidmat.com");
    expect(made.tokenHash).toBe(createHash("sha256").update(made.token).digest("hex"));
    expect(made.link).toBe(`https://library.davidmat.com/register#invite=${made.token}`);
    expect(newToken("https://x").token).not.toBe(newToken("https://x").token);
  });

  it("stores only the hash, for one day, and only while the environment has no account", () => {
    const { token, tokenHash } = newToken("https://x");
    const sql = firstInviteSql(tokenHash, 1_000);
    expect(sql).toContain(tokenHash);
    expect(sql).not.toContain(token);
    expect(sql).toContain(String(1_000 + 86_400_000));
    expect(sql).toContain("WHERE NOT EXISTS (SELECT 1 FROM users)");
  });

  it("accepts only a SHA-256 hash, so nothing else reaches the statement", () => {
    expect(isTokenHash("a".repeat(64))).toBe(true);
    expect(() => firstInviteSql("'; DROP TABLE users; --", 0)).toThrow();
    expect(() => firstInviteSql("A".repeat(64), 0)).toThrow();
  });
});
