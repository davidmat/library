import { createMemoryHistory, createRouter } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { routeTree } from "./routeTree.gen";

async function land(path: string) {
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  return router.state.location;
}

describe("retired addresses", () => {
  it("send the Queue to the Library's Reading view", async () => {
    const at = await land("/queue");
    expect(at.pathname).toBe("/");
    expect(at.search).toEqual({});
  });

  it("send the Stacks page to the Library's Stacks tab", async () => {
    const at = await land("/stacks");
    expect(at.pathname).toBe("/");
    expect(at.search).toEqual({ shelf: "stacks" });
  });
});
