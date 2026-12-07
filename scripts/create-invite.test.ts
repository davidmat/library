import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { newInvite, webOrigin } from "./create-invite.ts";

const config = readFileSync(new URL("../apps/api/wrangler.jsonc", import.meta.url), "utf8");

describe("create invite", () => {
  it("links to each environment's web app", () => {
    expect(webOrigin(config, "staging")).toBe("https://library.stage.davidmat.com");
    expect(webOrigin(config, "production")).toBe("https://library.davidmat.com");
    expect(() => webOrigin(config, "nowhere")).toThrow();
  });

  it("stores only the token's hash and puts the token in the link's fragment", () => {
    const invite = newInvite("https://library.davidmat.com", 1_000, 7);
    expect(invite.tokenHash).toBe(createHash("sha256").update(invite.token).digest("hex"));
    expect(invite.sql).toContain(invite.tokenHash);
    expect(invite.sql).not.toContain(invite.token);
    expect(invite.link).toBe(`https://library.davidmat.com/register#invite=${invite.token}`);
    expect(invite.expiresAt).toBe(1_000 + 7 * 86_400_000);
  });

  it("makes a different token every time", () => {
    expect(newInvite("https://x", 0).token).not.toBe(newInvite("https://x", 0).token);
  });
});
