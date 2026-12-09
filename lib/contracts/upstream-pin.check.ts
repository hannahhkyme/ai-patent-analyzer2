import { expect, test } from "vitest";
import {
  checkPinnedContractAgainstUpstream,
  formatContractMismatch,
} from "./check-upstream-contract";

test(
  "pinned StatusResult, AnalyzeResult, and consumed endpoints match upstream at UPSTREAM_CONTRACT_REF",
  async () => {
    const errors = await checkPinnedContractAgainstUpstream();
    expect(errors, formatContractMismatch(errors)).toEqual([]);
  },
  30_000,
);
