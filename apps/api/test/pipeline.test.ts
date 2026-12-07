import { describe, expect, it, vi } from "vitest";
import { fetchPage, gatewayRepair, repairText, visibleTextLength } from "../src/pipeline";
import recorded from "./fixtures/repair-response.json";

const longPage = `<html><body><article>${"<p>Readable server-rendered text. </p>".repeat(40)}</article></body></html>`;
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
  it("calls the repair route by its workload alias on the configured gateway", async () => {
    const run = vi.fn(async () => recorded);
    const repair = gatewayRepair({ AI: { run } as never, AI_GATEWAY_ID: "library" });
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
    expect(model).toBe("dynamic/repair");
    expect(input.messages.map((m) => m.role)).toEqual(["system", "user"]);
    expect(options).toEqual({ gateway: { id: "library" } });
  });

  it("reads Workers AI replies and rejects empty ones", () => {
    expect(repairText({ response: "# Title" })).toBe("# Title");
    expect(() => repairText({ choices: [{ message: { content: "" } }] })).toThrow();
  });
});
