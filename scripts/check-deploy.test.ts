import { describe, expect, it } from "vitest";
import { check } from "./check-deploy.ts";

function site(apiCommit: string, webCommit: string) {
  return async (input: string | URL | Request) => {
    if (String(input).endsWith("/health"))
      return Response.json({ status: "ok", commit: apiCommit });
    return new Response(`<meta name="library-commit" content="${webCommit}" />`);
  };
}

describe("check", () => {
  it("passes when the API and the web page carry the commit", async () => {
    await expect(
      check("https://api.test", "https://web.test", "abc", site("abc", "abc")),
    ).resolves.toBeUndefined();
  });

  it("fails when the API runs another commit", async () => {
    await expect(
      check("https://api.test", "https://web.test", "abc", site("old", "abc")),
    ).rejects.toThrow(/reports commit old/);
  });

  it("fails when the web page is stale", async () => {
    await expect(
      check("https://api.test", "https://web.test", "abc", site("abc", "old")),
    ).rejects.toThrow(/serves commit old/);
  });
});
