import { describe, expect, it } from "vitest";
import {
  CONSUMED_ENDPOINTS,
  nextSectionFromMissing,
  UPSTREAM_CONTRACT_REF,
} from "./ai-patent-analyzer";

describe("nextSectionFromMissing", () => {
  it("returns the first key when sections are missing", () => {
    expect(
      nextSectionFromMissing(["specification_detail", "novelty_and_differences"]),
    ).toBe("specification_detail");
  });

  it("preserves the given array order rather than sorting", () => {
    expect(nextSectionFromMissing(["novelty_and_differences", "specification_detail"])).toBe(
      "novelty_and_differences",
    );
  });

  it("returns null when sections_missing is empty", () => {
    expect(nextSectionFromMissing([])).toBeNull();
  });
});

describe("consumed status contract", () => {
  it("pins UPSTREAM_CONTRACT_REF to the upstream next_section commit", () => {
    expect(UPSTREAM_CONTRACT_REF).toBe("a162d5c");
  });

  it("lists next_section among GET /api/invention/status fields used", () => {
    const status = CONSUMED_ENDPOINTS.find(
      (ep) => ep.method === "GET" && ep.path === "/api/invention/status/[session_id]",
    );
    expect(status?.fieldsUsed).toContain("next_section");
  });
});
