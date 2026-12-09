import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  diffPinnedContract,
  diffTypeShapes,
  extractConsumedEndpoints,
  extractTypeShape,
  formatShape,
  type TypeShape,
} from "./contract-shape";

const localContract = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "ai-patent-analyzer.ts"),
  "utf8",
);

describe("extractTypeShape", () => {
  it("is semantic: ignores comments, whitespace, and field order", () => {
    const compact: TypeShape = extractTypeShape(
      `export type StatusResult = { completeness_score: number; ready_to_file: boolean };`,
      "StatusResult",
    );
    const noisy: TypeShape = extractTypeShape(
      `
      export type StatusResult = {
        // score
        ready_to_file: boolean;
        completeness_score: number;
      };
      `,
      "StatusResult",
    );
    expect(compact).toEqual(noisy);
  });

  it("treats optional and required as different, and expands aliases", () => {
    const src = `
      export type DisclosureConfidence = "medium" | "low" | "high";
      export type StatusResult = {
        confidence: DisclosureConfidence;
        next_section: string | null;
        uspto_search_query?: string;
      };
    `;
    const shape = extractTypeShape(src, "StatusResult");
    expect(formatShape(shape)).toBe(
      '{ confidence: "high" | "low" | "medium"; next_section: null | string; uspto_search_query?: string }',
    );
  });

  it("parses the real local StatusResult and AnalyzeResult", () => {
    const status = extractTypeShape(localContract, "StatusResult");
    expect(status.kind).toBe("object");
    if (status.kind !== "object") return;
    expect(status.properties.map((p) => p.name)).toEqual([
      "completeness_score",
      "confidence",
      "next_section",
      "ready_to_file",
      "sections_complete",
      "sections_missing",
    ]);
    const next = status.properties.find((p) => p.name === "next_section");
    expect(next?.optional).toBe(false);
    expect(formatShape(next!.type)).toBe("null | string");

    const analyze = extractTypeShape(localContract, "AnalyzeResult");
    expect(analyze.kind).toBe("object");
    if (analyze.kind !== "object") return;
    const query = analyze.properties.find((p) => p.name === "uspto_search_query");
    expect(query?.optional).toBe(true);
    const similar = analyze.properties.find((p) => p.name === "similar_patents");
    expect(formatShape(similar!.type)).toBe("{ id?: string; snippet?: string; title: string }[]");
  });
});

describe("diffTypeShapes", () => {
  it("reports a field present only on one side", () => {
    const local = extractTypeShape(
      `export type StatusResult = { completeness_score: number; next_section: string | null };`,
      "StatusResult",
    );
    const upstream = extractTypeShape(
      `export type StatusResult = { completeness_score: number };`,
      "StatusResult",
    );
    expect(diffTypeShapes("StatusResult", local, upstream)).toEqual([
      "StatusResult.next_section: pinned here but missing upstream",
    ]);
  });

  it("reports optionality and inner type drift", () => {
    const local = extractTypeShape(
      `export type StatusResult = { next_section?: string };`,
      "StatusResult",
    );
    const upstream = extractTypeShape(
      `export type StatusResult = { next_section: string | null };`,
      "StatusResult",
    );
    const errors = diffTypeShapes("StatusResult", local, upstream);
    expect(errors).toContain("StatusResult.next_section: optionality local=true vs upstream=false");
    expect(errors.some((e) => e.startsWith("StatusResult.next_section: type local="))).toBe(true);
  });

  it("fails extraction on computed property names instead of dropping the field", () => {
    expect(() =>
      extractTypeShape(
        `const STAGE = "current_stage" as const;
         export type StatusResult = { completeness_score: number; [STAGE]: string };`,
        "StatusResult",
      ),
    ).toThrow(/unsupported computed property name/);
  });

  it("fails extraction on generic aliases instead of comparing the unbound parameter", () => {
    expect(() =>
      extractTypeShape(
        `export type SimilarPatentRef<T> = { title: string; id?: T };
         export type AnalyzeResult = { similar_patents: SimilarPatentRef<string>[] };`,
        "AnalyzeResult",
      ),
    ).toThrow(/unsupported generic type/);
  });
});

describe("diffPinnedContract endpoints", () => {
  const types = `
    export type StatusResult = { completeness_score: number };
    export type AnalyzeResult = { completeness_score: number };
  `;

  it("allows extra unused upstream endpoints and matching fieldsUsed", () => {
    const local = `${types}
      export const CONSUMED_ENDPOINTS = [
        { method: "GET", path: "/api/invention/status/[session_id]", responseType: "StatusResult",
          fieldsUsed: ["completeness_score"] },
      ] as const;
    `;
    const api = `
      export const API_ENDPOINTS = [
        { method: "POST", path: "/api/invention/start", requestFields: [], responseFields: ["session_id"] },
        { method: "GET", path: "/api/invention/status/[session_id]", requestFields: [],
          responseFields: ["completeness_score", "next_section"] },
      ] as const;
    `;
    expect(diffPinnedContract({ localSource: local, upstreamTypesSource: types, upstreamApiSource: api })).toEqual(
      [],
    );
  });

  it("fails when a pinned path is missing or a used field is not catalogued", () => {
    const local = `${types}
      export const CONSUMED_ENDPOINTS = [
        { method: "GET", path: "/api/invention/status/[session_id]", responseType: "StatusResult",
          fieldsUsed: ["completeness_score", "next_section"] },
        { method: "POST", path: "/api/invention/analyze", responseType: "AnalyzeResult",
          fieldsUsed: ["completeness_score"] },
      ];
    `;
    const api = `
      export const API_ENDPOINTS = [
        { method: "GET", path: "/api/invention/status/[session_id]",
          responseFields: ["completeness_score"] },
      ];
    `;
    expect(
      diffPinnedContract({ localSource: local, upstreamTypesSource: types, upstreamApiSource: api }),
    ).toEqual([
      "endpoint GET /api/invention/status/[session_id]: fieldsUsed not in upstream responseFields: next_section",
      "endpoint POST /api/invention/analyze: not present in upstream API_ENDPOINTS",
    ]);
  });

  it("fails extraction when fieldsUsed is a named identifier instead of a literal array", () => {
    const local = `${types}
      const STATUS_FIELDS = ["completeness_score", "next_section"];
      export const CONSUMED_ENDPOINTS = [
        { method: "GET", path: "/api/invention/status/[session_id]", responseType: "StatusResult",
          fieldsUsed: STATUS_FIELDS },
      ];
    `;
    const api = `
      export const API_ENDPOINTS = [
        { method: "GET", path: "/api/invention/status/[session_id]",
          responseFields: ["completeness_score"] },
      ];
    `;
    expect(() =>
      diffPinnedContract({ localSource: local, upstreamTypesSource: types, upstreamApiSource: api }),
    ).toThrow(/fieldsUsed must be an array of string literals/);
  });

  it("extracts CONSUMED_ENDPOINTS from the real local contract", () => {
    const endpoints = extractConsumedEndpoints(localContract);
    expect(endpoints).toEqual([
      {
        method: "GET",
        path: "/api/invention/status/[session_id]",
        responseType: "StatusResult",
        fieldsUsed: [
          "completeness_score",
          "sections_complete",
          "sections_missing",
          "next_section",
          "ready_to_file",
        ],
      },
      {
        method: "POST",
        path: "/api/invention/analyze",
        responseType: "AnalyzeResult",
        fieldsUsed: ["completeness_score", "missing_sections", "risk_assessment", "recommendations"],
      },
    ]);
  });
});
