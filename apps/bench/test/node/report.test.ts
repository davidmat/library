import { describe, expect, it } from "vitest";
import { INSTANCE_ENDED, instanceState } from "../../scripts/report.ts";

describe("waiting for a bench run (issue #141)", () => {
  it("reads a Workflow instance's status and error, wrapped or not", () => {
    expect(
      instanceState({
        result: { status: "errored", error: { name: "Error", message: "request without typed" } },
      }),
    ).toEqual({ status: "errored", error: "Error: request without typed" });
    expect(instanceState({ status: "running", error: null })).toEqual({
      status: "running",
      error: null,
    });
    expect(instanceState("not json")).toBeNull();
  });

  it("stops waiting once the instance has ended without the run", () => {
    expect(INSTANCE_ENDED.has("errored")).toBe(true);
    expect(INSTANCE_ENDED.has("terminated")).toBe(true);
    expect(INSTANCE_ENDED.has("running")).toBe(false);
    expect(INSTANCE_ENDED.has("queued")).toBe(false);
  });
});
