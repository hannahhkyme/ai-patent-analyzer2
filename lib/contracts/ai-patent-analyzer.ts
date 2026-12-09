/**
 * Shared contract: the subset of the upstream AI Patent Analyzer API
 * (hannahhkyme/ai-patent-analyzer) that this console expects.
 *
 * Mirrors, by hand:
 *   - upstream lib/api-reference.ts  (API_ENDPOINTS)
 *   - upstream lib/invention/types.ts (StatusResult, AnalyzeResult, ...)
 * as of upstream commit a162d5c (hannahhkyme/ai-patent-analyzer#95, 2026-12-09).
 *
 * This console does not call the API yet; it renders local fixtures shaped
 * like these types. CI (`npm run check:contract`) fetches upstream at this
 * pin and fails if StatusResult, AnalyzeResult, or CONSUMED_ENDPOINTS drift.
 * If the upstream contract changes, update this file and the fixtures together.
 */

export const UPSTREAM_REPO = "hannahhkyme/ai-patent-analyzer";
export const UPSTREAM_CONTRACT_REF = "a162d5c";

export type DisclosureConfidence = "low" | "medium" | "high";

/** GET /api/invention/status/[session_id] */
export type StatusResult = {
  completeness_score: number;
  confidence: DisclosureConfidence;
  sections_complete: string[];
  sections_missing: string[];
  /**
   * First key in `sections_missing` (same order as that array).
   * `null` when `sections_missing` is empty.
   */
  next_section: string | null;
  ready_to_file: boolean;
};

export type SimilarPatentRef = {
  title: string;
  id?: string;
  snippet?: string;
};

/** POST /api/invention/analyze */
export type AnalyzeResult = {
  completeness_score: number;
  confidence: DisclosureConfidence;
  missing_sections: string[];
  risk_assessment: string;
  recommendations: string[];
  similar_patents: SimilarPatentRef[];
  uspto_search_query?: string;
};

export type ConsumedEndpoint = {
  readonly method: "GET" | "POST";
  readonly path: string;
  readonly responseType: "StatusResult" | "AnalyzeResult";
  /** Response fields the console reads; must be a subset of the upstream responseFields. */
  readonly fieldsUsed: readonly string[];
};

/** Upstream endpoints the console depends on. */
export const CONSUMED_ENDPOINTS: readonly ConsumedEndpoint[] = [
  {
    method: "GET",
    path: "/api/invention/status/[session_id]",
    responseType: "StatusResult",
    fieldsUsed: ["completeness_score", "sections_complete", "sections_missing", "next_section", "ready_to_file"],
  },
  {
    method: "POST",
    path: "/api/invention/analyze",
    responseType: "AnalyzeResult",
    fieldsUsed: ["completeness_score", "missing_sections", "risk_assessment", "recommendations"],
  },
] as const;

/** Section keys the upstream service emits in sections_complete / sections_missing / next_section / missing_sections. */
export const KNOWN_SECTION_KEYS = [
  "title",
  "initial_description",
  "problem_statement",
  "differentiation",
  "disclosure_timeline",
  "specification_detail",
  "novelty_and_differences",
  "how_it_works",
  "what_makes_it_new",
  "drawings_or_figures",
  "first_use_date_or_public_disclosure",
] as const;

export type SectionKey = (typeof KNOWN_SECTION_KEYS)[number];

/** Upstream rule (lib/invention/completeness.ts): >= 0.85 high, >= 0.5 medium, else low. */
export function confidenceFromCompletenessScore(score: number): DisclosureConfidence {
  if (score >= 0.85) return "high";
  if (score >= 0.5) return "medium";
  return "low";
}

/**
 * Upstream rule (getInventionStatus): first key of `sections_missing` in that
 * array's existing order; JSON null when the list is empty.
 */
export function nextSectionFromMissing<T extends string>(
  sections_missing: readonly T[],
): T | null {
  return sections_missing[0] ?? null;
}
