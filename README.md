# Patent Review Console

A small companion app to [hannahhkyme/ai-patent-analyzer](https://github.com/hannahhkyme/ai-patent-analyzer).

AI Patent Analyzer helps inventors build provisional patent disclosures. This console is the reviewer's side: a read-only queue of disclosures showing status, completeness, inventor and last update, plus a detail panel with the next section to complete, missing sections and review notes.

It uses deterministic local fixture data only. There are no external services, credentials, environment variables or database, and it makes no calls to the upstream API.

## Shared contract

[`lib/contracts/ai-patent-analyzer.ts`](lib/contracts/ai-patent-analyzer.ts) documents the upstream endpoints and response types this console expects:

| Method | Path | Type | Fields used |
| --- | --- | --- | --- |
| GET | `/api/invention/status/[session_id]` | `StatusResult` | `completeness_score`, `sections_complete`, `sections_missing`, `next_section`, `ready_to_file` |
| POST | `/api/invention/analyze` | `AnalyzeResult` | `completeness_score`, `missing_sections`, `risk_assessment`, `recommendations` |

It is a hand-maintained mirror of upstream `lib/api-reference.ts` and `lib/invention/types.ts` (pinned in `UPSTREAM_CONTRACT_REF`). CI runs `npm run check:contract`, which fetches those files at the pin and compares `StatusResult`, `AnalyzeResult`, and the consumed endpoint list semantically (field names, optionality, types — not formatting). Upstream is private, so GitHub Actions needs repository secret `UPSTREAM_GITHUB_TOKEN` (a PAT with `contents:read` on `hannahhkyme/ai-patent-analyzer`). The fixtures in [`lib/fixtures/disclosures.ts`](lib/fixtures/disclosures.ts) are typed against the pin, so if the check fails, update this file and the fixtures together.

## Stack

Next.js 15 (App Router), React 19, TypeScript, plain CSS. No other runtime dependencies.

## Commands

Requires Node.js 20+.

```bash
npm install             # install dependencies
npm run dev             # dev server on http://localhost:3000
npm test                # Vitest (contract, fixtures, detail panel)
npm run check:contract  # fetch upstream at UPSTREAM_CONTRACT_REF and compare
npm run lint            # ESLint (next/core-web-vitals + next/typescript)
npm run typecheck       # tsc --noEmit
npm run build           # production build
npm start               # serve the production build on http://localhost:3000
```

## Layout

```
app/                     layout, page, global styles
components/ReviewConsole.tsx   queue table + detail panel (client component)
lib/contracts/           upstream AI Patent Analyzer API contract
lib/fixtures/            deterministic review-queue fixture data
```
