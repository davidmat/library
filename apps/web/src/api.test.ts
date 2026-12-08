import { describe, expect, it, vi } from "vitest";
import { ApiError, createApi } from "./api";

describe("api client", () => {
  it("sends the session cookie and runs the passkey ceremony", async () => {
    const calls: [string, RequestInit][] = [];
    const fetchImpl = vi.fn(async (url: URL | RequestInfo, init?: RequestInit) => {
      calls.push([String(url), init ?? {}]);
      const path = new URL(String(url)).pathname;
      if (path === "/auth/sign-in/options")
        return Response.json({ challengeId: "c1", options: { challenge: "abc" } });
      return Response.json({ id: "u1", name: "David" });
    });
    const startAuthentication = vi.fn(async () => ({ id: "cred" }) as never);
    const api = createApi(
      "https://api.test",
      { startRegistration: vi.fn(), startAuthentication },
      fetchImpl as typeof fetch,
    );
    expect(await api.signIn()).toEqual({ id: "u1", name: "David", admin: false });
    expect(startAuthentication).toHaveBeenCalledWith({ optionsJSON: { challenge: "abc" } });
    expect(calls.map(([url]) => url)).toEqual([
      "https://api.test/auth/sign-in/options",
      "https://api.test/auth/sign-in/verify",
    ]);
    expect(calls.every(([, init]) => init.credentials === "include")).toBe(true);
    expect(JSON.parse(String(calls[1]?.[1].body))).toEqual({
      challengeId: "c1",
      response: { id: "cred" },
    });
  });

  it("treats 401 from /me as signed out and surfaces other errors", async () => {
    const signedOut = createApi("https://api.test", undefined, (async () =>
      Response.json({ error: "sign in first" }, { status: 401 })) as typeof fetch);
    expect(await signedOut.me()).toBeNull();
    const broken = createApi("https://api.test", undefined, (async () =>
      Response.json({ error: "boom" }, { status: 500 })) as typeof fetch);
    await expect(broken.listItems()).rejects.toEqual(new ApiError(500, "boom"));
  });
});
