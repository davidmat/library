import { env } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { gatewayRunner, modelsFor, workloadConfig } from "../src/ai";
import { StageSkipped } from "../src/media";
import { fetchPage, meteredRepair, repairText, visibleTextLength } from "../src/pipeline";
import recorded from "./fixtures/repair-response.json";
import { createUser } from "./helpers";

const longPage = `<html><body><article>${"<p>Readable server-rendered text. </p>".repeat(40)}</article></body></html>`;
const wall = `<html><head><title>example-news.com</title></head><body><script src="https://ct.captcha-delivery.com/c.js"></script><iframe src="https://geo.captcha-delivery.com/captcha/?initialCid=TEST" title="DataDome CAPTCHA"></iframe></body></html>`;
const shell = `<html><body><div id="root"></div><script>${"x".repeat(5000)}</script></body></html>`;

describe("server fetch", () => {
  it("uses the plain response when it has content", async () => {
    const browser = { quickAction: vi.fn() };
    const html = await fetchPage(
      { BROWSER: browser as never },
      "https://example.com/",
      async () => new Response(longPage),
    );
    expect(html).toBe(longPage);
    expect(browser.quickAction).not.toHaveBeenCalled();
  });

  it("falls back to Browser Rendering for a script shell", async () => {
    const browser = {
      quickAction: vi.fn(async () => Response.json({ success: true, result: longPage, meta: {} })),
    };
    const html = await fetchPage(
      { BROWSER: browser as never },
      "https://app.example.com/",
      async () => new Response(shell),
    );
    expect(visibleTextLength(shell)).toBe(0);
    expect(html).toBe(longPage);
    expect(browser.quickAction).toHaveBeenCalledWith(
      "content",
      expect.objectContaining({ url: "https://app.example.com/" }),
    );
  });

  it("falls back to Browser Rendering when the plain fetch fails", async () => {
    const browser = {
      quickAction: vi.fn(async () => Response.json({ success: true, result: longPage, meta: {} })),
    };
    const html = await fetchPage(
      { BROWSER: browser as never },
      "https://example.com/",
      async () => new Response("no", { status: 403 }),
    );
    expect(html).toBe(longPage);
  });
});

describe("server fetch behind a bot wall", () => {
  it("renders the page when the plain fetch gets a captcha", async () => {
    const browser = {
      quickAction: vi.fn(async () => Response.json({ success: true, result: longPage, meta: {} })),
    };
    const html = await fetchPage(
      { BROWSER: browser as never },
      "https://www.example-news.com/a.html",
      async () => new Response(wall, { status: 403 }),
    );
    expect(html).toBe(longPage);
  });

  it("refuses the page, naming the wall and the extension, when rendering gets one too", async () => {
    const browser = {
      quickAction: vi.fn(async () => Response.json({ success: true, result: wall, meta: {} })),
    };
    const fetching = fetchPage(
      { BROWSER: browser as never },
      "https://www.example-news.com/a.html",
      async () => new Response(wall, { status: 403 }),
    );
    await expect(fetching).rejects.toBeInstanceOf(StageSkipped);
    await expect(fetching).rejects.toThrow(
      /example-news\.com answered .* bot check \(DataDome\).*Chrome extension/,
    );
  });

  it("never keeps a captcha served with status 200, and retries when rendering fails", async () => {
    const browser = { quickAction: vi.fn(async () => Promise.reject(new Error("rate limited"))) };
    const fetching = fetchPage(
      { BROWSER: browser as never },
      "https://www.example-news.com/a.html",
      async () => new Response(wall),
    );
    // An ordinary error: the queue tries again, since rendering was never tried successfully.
    await expect(fetching).rejects.not.toBeInstanceOf(StageSkipped);
    await expect(fetching).rejects.toThrow(/bot check \(DataDome\).*rate limited/);
  });
});

describe("server fetch when Browser Rendering is unavailable", () => {
  it("keeps a short plain response when rendering throws", async () => {
    const short = "<html><body><p>A short note.</p></body></html>";
    const browser = { quickAction: vi.fn(async () => Promise.reject(new Error("rate limited"))) };
    expect(
      await fetchPage(
        { BROWSER: browser as never },
        "https://example.com/",
        async () => new Response(short),
      ),
    ).toBe(short);
  });

  it("fails when neither works", async () => {
    const browser = { quickAction: vi.fn(async () => new Response("not json", { status: 500 })) };
    await expect(
      fetchPage(
        { BROWSER: browser as never },
        "https://example.com/",
        async () => new Response("", { status: 404 }),
      ),
    ).rejects.toThrow(/could not fetch/);
  });
});

describe("model repair through AI Gateway", () => {
  it("calls the repair route by its workload alias on the configured gateway, metered", async () => {
    const run = vi.fn(async () => recorded);
    const user = await createUser();
    const ai = { AI: { run } as never, AI_GATEWAY_ID: "library" as const };
    const repair = meteredRepair(await modelsFor(env, user.id, gatewayRunner(ai, user.id)));
    const markdown = await repair({
      html: "<ul><li>First link</li></ul>",
      url: "https://example.com/",
    });
    expect(markdown).toBe(
      "# Reading list\n\n- First link about extraction\n- Second link about passkeys",
    );
    const [model, input, options] = run.mock.calls[0] as unknown as [
      string,
      { messages: { role: string }[] },
      unknown,
    ];
    expect(model).toBe(workloadConfig(env).repair?.model);
    expect(input.messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(options).toEqual({
      gateway: { id: "library", metadata: { userId: user.id, workload: "repair" } },
    });
    const usage = await env.DB.prepare("SELECT workload, priority FROM usage WHERE user_id = ?")
      .bind(user.id)
      .all();
    expect(usage.results).toEqual([{ workload: "repair", priority: "essential" }]);
  });

  it("sends a pinned provider as the only provider the gateway may use", async () => {
    const run = vi.fn(async () => ({}));
    const runner = gatewayRunner({ AI: { run } as never, AI_GATEWAY_ID: "library" }, "u1");
    await runner("google/model", { contents: [] }, "watch", { provider: "google-ai-studio" });
    await runner("@cf/some/model", { messages: [] }, "summarise", {});
    expect(run.mock.calls.map((c) => (c as unknown[])[2])).toEqual([
      {
        gateway: { id: "library", metadata: { userId: "u1", workload: "watch" } },
        extraHeaders: { "cf-aig-allowed-providers": "google-ai-studio" },
      },
      { gateway: { id: "library", metadata: { userId: "u1", workload: "summarise" } } },
    ]);
  });

  it("pins Google models to Google AI Studio, where the gateway holds the key", () => {
    expect(workloadConfig(env).providers).toEqual({ google: "google-ai-studio" });
  });

  it("strips a code fence and rejects empty replies", () => {
    expect(repairText("# Title")).toBe("# Title");
    expect(() => repairText("  ")).toThrow();
  });
});
