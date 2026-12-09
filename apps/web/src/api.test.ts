import { describe, expect, it, vi } from "vitest";
import { ApiError, createApi } from "./api";

describe("api client", () => {
  it("sends the session cookie and runs the passkey ceremony", async () => {
    const calls: Request[] = [];
    const fetchImpl = vi.fn(async (request: Request) => {
      calls.push(request);
      const path = new URL(request.url).pathname;
      if (path === "/auth/sign-in/options")
        return Response.json({ challengeId: "c1", options: { challenge: "abc" } });
      return Response.json({ id: "u1", name: "David" });
    });
    const startAuthentication = vi.fn(async () => ({ id: "cred" }) as never);
    const api = createApi(
      "https://api.test",
      { startRegistration: vi.fn(), startAuthentication },
      fetchImpl,
    );
    expect(await api.signIn()).toEqual({ id: "u1", name: "David", admin: false });
    expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: { challenge: "abc" } });
    expect(calls.map((request) => request.url)).toEqual([
      "https://api.test/auth/sign-in/options",
      "https://api.test/auth/sign-in/verify",
    ]);
    expect(calls.every((request) => request.credentials === "include")).toBe(true);
    expect(await calls[1]?.json()).toEqual({
      challengeId: "c1",
      response: { id: "cred" },
    });
  });

  it("treats 401 from /me as signed out and surfaces other errors", async () => {
    const signedOut = createApi("https://api.test", undefined, async () =>
      Response.json({ error: "sign in first" }, { status: 401 }),
    );
    expect(await signedOut.me()).toBeNull();
    const broken = createApi("https://api.test", undefined, async () =>
      Response.json({ error: "boom" }, { status: 500 }),
    );
    await expect(broken.listItems()).rejects.toEqual(new ApiError(500, "boom"));
  });

  it("hands the reader what was asked for ahead, once, and drops it after a change", async () => {
    const asked: string[] = [];
    const api = createApi("https://api.test", undefined, async (request) => {
      asked.push(`${request.method} ${new URL(request.url).pathname}`);
      return Response.json({ highlights: [], notes: [] });
    });
    api.prefetchItem?.("i1");
    api.prefetchItem?.("i1");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked).toEqual(["GET /items/i1", "GET /items/i1/content", "GET /items/i1/highlights"]);
    expect(await api.listHighlights("i1")).toEqual({ highlights: [], notes: [] });
    expect(asked).toHaveLength(3);
    await api.listHighlights("i1");
    expect(asked).toHaveLength(4);

    api.prefetchItem?.("i2");
    await api.deleteHighlight("h1");
    await api.listHighlights("i2");
    expect(asked.slice(-2)).toEqual(["DELETE /highlights/h1", "GET /items/i2/highlights"]);
  });

  it("keeps what was asked for ahead when the reader says it opened the item", async () => {
    const asked: string[] = [];
    const api = createApi("https://api.test", undefined, async (request) => {
      asked.push(`${request.method} ${new URL(request.url).pathname}`);
      return Response.json({ highlights: [], notes: [], shelf: "reading", resurfaced: false });
    });
    api.prefetchItem?.("i1");
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The reader's order on opening (ItemPage): content, opened, then the item and highlights.
    const content = api.getContent("i1");
    const opening = api.opened("i1");
    // The stand-in answers are not valid items: only which requests went out matters here.
    await Promise.allSettled([content, opening, api.getItem("i1"), api.listHighlights("i1")]);
    expect(asked).toEqual([
      "GET /items/i1",
      "GET /items/i1/content",
      "GET /items/i1/highlights",
      "POST /items/i1/opened",
    ]);
  });
});
