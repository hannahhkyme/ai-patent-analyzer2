import { describe, expect, it } from "vitest";
import { nextSectionFromMissing } from "@/lib/contracts/ai-patent-analyzer";
import { REVIEW_QUEUE } from "./disclosures";

describe("REVIEW_QUEUE next_section", () => {
  it("is always present and matches the first missing section (or null)", () => {
    expect(REVIEW_QUEUE.length).toBeGreaterThan(0);
    for (const item of REVIEW_QUEUE) {
      expect(item.upstream).toHaveProperty("next_section");
      expect(item.upstream.next_section).toBe(
        nextSectionFromMissing(item.upstream.sections_missing),
      );
    }
  });

  it("includes a fixture with a next section when sections are missing", () => {
    const withMissing = REVIEW_QUEUE.find((item) => item.upstream.sections_missing.length > 0);
    expect(withMissing).toBeDefined();
    expect(withMissing!.upstream.next_section).toBe(withMissing!.upstream.sections_missing[0]);
    expect(withMissing!.upstream.next_section).not.toBeNull();
  });

  it("includes a fixture with next_section null when nothing is missing", () => {
    const complete = REVIEW_QUEUE.find((item) => item.upstream.sections_missing.length === 0);
    expect(complete).toBeDefined();
    expect(complete!.upstream.sections_missing).toEqual([]);
    expect(complete!.upstream.next_section).toBeNull();
  });
});
