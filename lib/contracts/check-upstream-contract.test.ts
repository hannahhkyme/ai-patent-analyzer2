import { describe, expect, it } from "vitest";
import { fetchErrorMessage } from "./check-upstream-contract";

describe("fetchErrorMessage", () => {
  it("tells the owner to add UPSTREAM_GITHUB_TOKEN when the private repo is unreachable", () => {
    const message = fetchErrorMessage("lib/invention/types.ts", 404, '{"message":"Not Found"}', true);
    expect(message).toContain("hannahhkyme/ai-patent-analyzer@");
    expect(message).toContain("HTTP 404");
    expect(message).toContain("UPSTREAM_GITHUB_TOKEN");
    expect(message).toContain("contents:read");
  });
});
