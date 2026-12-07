import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BuildInfo } from "./BuildInfo";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BuildInfo", () => {
  it("shows the web commit and the commit reported by the API", async () => {
    const fetchMock = vi.fn(async () =>
      Response.json({ status: "ok", commit: "abc1234", environment: "staging" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<BuildInfo apiUrl="https://api.example.test" webCommit="def5678" />);

    expect(screen.getByTestId("web-commit").textContent).toBe("def5678");
    expect((await screen.findByText("abc1234 (staging)")).textContent).toBe("abc1234 (staging)");
    expect(fetchMock).toHaveBeenCalledWith(new URL("https://api.example.test/health"));
  });

  it("says so when the API cannot be reached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("network");
      }),
    );

    render(<BuildInfo apiUrl="https://api.example.test" webCommit="def5678" />);

    expect(await screen.findByText("API unreachable")).toBeTruthy();
  });
});
