/** Milestone 17 (decision 324): an answer being written is revealed word by word between updates. */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useRevealed } from "./Librarian";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("an answer being written", () => {
  it("grows a few words at a time until it has caught up, then shows the finished answer at once", () => {
    vi.useFakeTimers();
    const { result, rerender } = renderHook(({ text, writing }) => useRevealed(text, writing), {
      initialProps: { text: "", writing: true },
    });
    rerender({ text: "one two three four five six", writing: true });
    expect(result.current).toBe("");
    act(() => vi.advanceTimersByTime(40));
    expect(result.current).toBe("one two");
    act(() => vi.advanceTimersByTime(40));
    expect(result.current).toBe("one two three four");
    act(() => vi.advanceTimersByTime(200));
    expect(result.current).toBe("one two three four five six");
    rerender({ text: "One two, finished.", writing: false });
    expect(result.current).toBe("One two, finished.");
  });
});
