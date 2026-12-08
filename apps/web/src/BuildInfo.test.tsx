import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApi } from "./api";
import { BuildInfo } from "./BuildInfo";

afterEach(cleanup);

describe("BuildInfo", () => {
  it("shows the web commit and the commit reported by the API", async () => {
    const fetchMock = vi.fn(async (_request: Request) =>
      Response.json({ status: "ok", commit: "abc1234", environment: "staging" }),
    );
    const api = createApi("https://api.example.test", undefined, fetchMock);

    render(<BuildInfo api={api} webCommit="def5678" />);

    expect(screen.getByTestId("web-commit").textContent).toBe("def5678");
    expect((await screen.findByText("abc1234 (staging)")).textContent).toBe("abc1234 (staging)");
    expect(fetchMock.mock.calls[0]?.[0].url).toBe("https://api.example.test/health");
  });

  it("says so when the API cannot be reached", async () => {
    const api = createApi("https://api.example.test", undefined, async () => {
      throw new TypeError("network");
    });

    render(<BuildInfo api={api} webCommit="def5678" />);

    expect(await screen.findByText("API unreachable")).toBeTruthy();
  });
});
