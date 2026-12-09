import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { UPSTREAM_CONTRACT_REF, UPSTREAM_REPO } from "./ai-patent-analyzer";
import { diffPinnedContract } from "./contract-shape";

const TYPES_PATH = "lib/invention/types.ts";
const API_PATH = "lib/api-reference.ts";

export function githubAuthToken(): string {
  return process.env.UPSTREAM_GITHUB_TOKEN || process.env.GITHUB_TOKEN || "";
}

export async function fetchUpstreamFile(path: string, token: string): Promise<string> {
  const url = `https://api.github.com/repos/${UPSTREAM_REPO}/contents/${path}?ref=${encodeURIComponent(UPSTREAM_CONTRACT_REF)}`;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github.raw",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "ai-patent-analyzer2-contract-check",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(url, { headers });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 500);
    throw new Error(fetchErrorMessage(path, res.status, body, Boolean(token)));
  }
  return res.text();
}

export function fetchErrorMessage(
  path: string,
  status: number,
  body: string,
  hadToken: boolean,
): string {
  const where = `${UPSTREAM_REPO}@${UPSTREAM_CONTRACT_REF} ${path}`;
  const lines = [
    `Failed to fetch ${where} (HTTP ${status}).`,
    hadToken
      ? "A GitHub token was sent, but it cannot read that ref (private repo, missing contents:read, or bad ref)."
      : "No GitHub token was set (UPSTREAM_GITHUB_TOKEN or GITHUB_TOKEN).",
  ];
  if (status === 401 || status === 403 || status === 404) {
    lines.push(
      `${UPSTREAM_REPO} is private. This public repo's Actions GITHUB_TOKEN cannot read it.`,
      "Add repository secret UPSTREAM_GITHUB_TOKEN: a PAT with contents:read on that repo, then pass it to this job.",
    );
  }
  if (body) lines.push(body);
  return lines.join("\n");
}

export async function checkPinnedContractAgainstUpstream(): Promise<string[]> {
  const token = githubAuthToken();
  const [upstreamTypesSource, upstreamApiSource] = await Promise.all([
    fetchUpstreamFile(TYPES_PATH, token),
    fetchUpstreamFile(API_PATH, token),
  ]);
  const localSource = readFileSync(localContractPath(), "utf8");
  return diffPinnedContract({ localSource, upstreamTypesSource, upstreamApiSource });
}

export function formatContractMismatch(errors: string[]): string {
  return [
    `Pinned contract does not match ${UPSTREAM_REPO}@${UPSTREAM_CONTRACT_REF}.`,
    "Update lib/contracts/ai-patent-analyzer.ts (and fixtures) or move UPSTREAM_CONTRACT_REF.",
    ...errors.map((e) => `  - ${e}`),
  ].join("\n");
}

function localContractPath(): string {
  return join(dirname(fileURLToPath(import.meta.url)), "ai-patent-analyzer.ts");
}
