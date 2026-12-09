import { describe, expect, it } from "vitest";
import { isBadge } from "../src/blocks";
import { extract, githubRepo } from "../src/index";

describe("GitHub READMEs (issue #105)", () => {
  it("titles a repository's home page owner/name, only when the page says it is that repository", () => {
    const repo = (nwo: string) =>
      `<html><head><meta name="octolytics-dimension-repository_nwo" content="${nwo}"></head></html>`;
    expect(githubRepo("https://github.com/request/request", repo("request/request"))).toBe(
      "request/request",
    );
    expect(githubRepo("https://github.com/junegunn/fzf/", repo("junegunn/fzf"))).toBe(
      "junegunn/fzf",
    );
    expect(
      githubRepo("https://github.com/request/request/blob/main/README.md", repo("request/request")),
    ).toBeNull();
    // github.com's own two-part pages are not repositories.
    expect(githubRepo("https://github.com/apps/dependabot", "<html></html>")).toBeNull();
    expect(githubRepo("https://github.com/enterprise/startups", "<html></html>")).toBeNull();
    expect(githubRepo("https://github.com/orgs/github", "<html></html>")).toBeNull();
    expect(githubRepo("https://docs.github.com/en/actions", repo("en/actions"))).toBeNull();
  });

  it("drops status badges and keeps other images", async () => {
    expect(isBadge("https://img.shields.io/npm/v/zod.svg")).toBe(true);
    expect(isBadge("https://github.com/junegunn/fzf/actions/workflows/linux.yml/badge.svg")).toBe(
      true,
    );
    expect(isBadge("https://badge.fury.io/js/hono.svg")).toBe(true);
    expect(isBadge("https://raw.githubusercontent.com/o/r/main/screenshot.png")).toBe(false);
    // A picture called badge on an ordinary site is kept.
    expect(isBadge("https://news.example/images/badge.png")).toBe(false);
    expect(isBadge("https://museum.example/badge/medal.jpg")).toBe(false);
    expect(isBadge("https://gitlab.com/o/r/badges/main/pipeline.svg")).toBe(true);
    const html = `<!doctype html><html><head><meta name="octolytics-dimension-repository_nwo" content="request/request"><title>GitHub - request/request: 🏊🏾 Simplified HTTP request client.</title></head><body><article>
<h1>Request</h1>
<p><a href="https://npmjs.org/request"><img src="https://img.shields.io/npm/v/request.svg" alt="npm"></a>
<a href="https://ci.example/request"><img src="https://github.com/request/request/actions/workflows/ci.yml/badge.svg" alt="CI"></a></p>
<p>Request is designed to be the simplest way possible to make http calls. It supports HTTPS and follows redirects by default, which is what most callers want from a client like this one.</p>
<p><img src="https://raw.githubusercontent.com/request/request/main/diagram.png" alt="How a request flows"></p>
<p>It streams bodies, handles forms and multipart uploads, and lets a caller set every header it needs on the way out.</p>
</article></body></html>`;
    const result = await extract({ url: "https://github.com/request/request", html } as never);
    expect(result.title).toBe("request/request");
    const images = JSON.stringify(result.blocks).match(/"src":"[^"]+"/g) ?? [];
    expect(images).toEqual([
      '"src":"https://raw.githubusercontent.com/request/request/main/diagram.png"',
    ]);
    // The links that wrapped the badges go with them: no empty link or paragraph is left.
    expect(JSON.stringify(result.blocks)).not.toMatch(/npmjs\.org|ci\.example/);
    const texts = result.blocks
      .filter((b) => b.type === "paragraph")
      .map((b) => JSON.stringify(b).replace(/"[a-z]+":/g, ""));
    expect(texts.every((t) => /[A-Za-z]{3}/.test(t))).toBe(true);
  });
});
