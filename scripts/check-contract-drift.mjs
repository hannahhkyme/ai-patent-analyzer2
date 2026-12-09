#!/usr/bin/env node
// Fails when lib/contracts/ai-patent-analyzer.ts no longer matches the upstream
// repo at UPSTREAM_CONTRACT_REF: StatusResult / AnalyzeResult (and the types they
// reference) must be identical, and every CONSUMED_ENDPOINTS entry must exist
// upstream with the fields the console reads.
//
//   node scripts/check-contract-drift.mjs --print-pin        # repo=... / ref=... for $GITHUB_OUTPUT
//   node scripts/check-contract-drift.mjs <upstream-checkout> # run the check

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pinnedFile = path.join(root, "lib/contracts/ai-patent-analyzer.ts");
const UPSTREAM_TYPES = "lib/invention/types.ts";
const UPSTREAM_ENDPOINTS = "lib/api-reference.ts";
const COMPARED_TYPES = ["DisclosureConfidence", "SimilarPatentRef", "StatusResult", "AnalyzeResult"];

const pinnedSource = fs.readFileSync(pinnedFile, "utf8");
const pin = {
  repo: pinnedSource.match(/export const UPSTREAM_REPO = "([\w.-]+\/[\w.-]+)"/)?.[1],
  ref: pinnedSource.match(/export const UPSTREAM_CONTRACT_REF = "([0-9a-f]{7,40})"/)?.[1],
};
if (!pin.repo || !pin.ref) {
  console.error(`Could not read UPSTREAM_REPO ("owner/name") / UPSTREAM_CONTRACT_REF (7-40 char commit SHA) from ${path.relative(root, pinnedFile)}`);
  process.exit(1);
}

if (process.argv[2] === "--print-pin") {
  console.log(`repo=${pin.repo}\nref=${pin.ref}`);
  process.exit(0);
}

const upstreamDir = path.resolve(process.argv[2] ?? process.env.UPSTREAM_DIR ?? ".upstream");
const failures = [];
const fail = (msg) => failures.push(msg);

try {
  const head = execFileSync("git", ["-C", upstreamDir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  if (!head.startsWith(pin.ref)) {
    console.error(`Upstream checkout is at ${head}, expected UPSTREAM_CONTRACT_REF ${pin.ref}.`);
    process.exit(1);
  }
} catch {
  console.error(`${upstreamDir} is not a git checkout of ${pin.repo}.`);
  process.exit(1);
}

for (const rel of [UPSTREAM_TYPES, UPSTREAM_ENDPOINTS]) {
  if (!fs.existsSync(path.join(upstreamDir, rel))) {
    console.error(`${pin.repo}@${pin.ref} has no ${rel}; update this check to the new upstream layout.`);
    process.exit(1);
  }
}

// ---- Types: exact structural identity, checked by the TypeScript compiler.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "contract-drift-"));
const importPath = (file) => path.relative(tmp, file).replace(/\\/g, "/").replace(/\.ts$/, "");
const checkFile = path.join(tmp, "check.ts");
fs.writeFileSync(
  checkFile,
  [
    `import type * as Pinned from "${importPath(pinnedFile)}";`,
    `import type * as Upstream from "${importPath(path.join(upstreamDir, UPSTREAM_TYPES))}";`,
    `type Flatten<T> = { [K in keyof T]: T[K] };`,
    `type Equals<X, Y> = (<T>() => T extends Flatten<X> ? 1 : 2) extends (<T>() => T extends Flatten<Y> ? 1 : 2) ? true : false;`,
    ...COMPARED_TYPES.map((name) => `export const ${name}: Equals<Pinned.${name}, Upstream.${name}> = true;`),
  ].join("\n"),
);

const program = ts.createProgram([checkFile], {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  types: [],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  target: ts.ScriptTarget.ES2020,
});
const checker = program.getTypeChecker();

function exportedType(file, name) {
  const source = program.getSourceFile(file);
  const symbol = source && checker.getSymbolAtLocation(source);
  const exported = symbol && checker.getExportsOfModule(symbol).find((s) => s.name === name);
  return exported && checker.getDeclaredTypeOfSymbol(exported);
}

function describeProps(type) {
  const props = new Map();
  for (const p of checker.getPropertiesOfType(type)) {
    const optional = (p.flags & ts.SymbolFlags.Optional) !== 0;
    const readonly = p.declarations?.some((d) => ts.getCombinedModifierFlags(d) & ts.ModifierFlags.Readonly);
    const t = checker.getTypeOfSymbol(p);
    props.set(p.name, `${optional ? "?" : ""}${readonly ? " (readonly)" : ""}: ${checker.typeToString(t, undefined, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias)}`);
  }
  return props;
}

const typeMismatches = new Set(
  ts
    .getPreEmitDiagnostics(program, program.getSourceFile(checkFile))
    .map((d) => {
      const line = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line : -1;
      return COMPARED_TYPES[line - 4] ?? ts.flattenDiagnosticMessageText(d.messageText, "\n");
    }),
);

for (const name of COMPARED_TYPES) {
  const pinned = exportedType(pinnedFile, name);
  const upstream = exportedType(path.join(upstreamDir, UPSTREAM_TYPES), name);
  if (!upstream) {
    fail(`${name}: no longer exported by upstream ${UPSTREAM_TYPES}`);
    typeMismatches.delete(name);
    continue;
  }
  if (!pinned) {
    fail(`${name}: missing from ${path.relative(root, pinnedFile)}`);
    typeMismatches.delete(name);
    continue;
  }
  if (!typeMismatches.has(name)) continue;
  typeMismatches.delete(name);
  const a = describeProps(pinned);
  const b = describeProps(upstream);
  const details = [];
  for (const [k, v] of b) if (!a.has(k)) details.push(`    + ${k}${v}   (upstream only)`);
  for (const [k, v] of a) if (!b.has(k)) details.push(`    - ${k}${v}   (pinned only)`);
  for (const [k, v] of a) if (b.has(k) && b.get(k) !== v) details.push(`    ~ ${k}: pinned ${k}${v}, upstream ${k}${b.get(k)}`);
  if (details.length === 0) {
    details.push(`    pinned:   ${checker.typeToString(pinned, undefined, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias)}`);
    details.push(`    upstream: ${checker.typeToString(upstream, undefined, ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.InTypeAlias)}`);
  }
  fail(`${name} differs from upstream ${UPSTREAM_TYPES}:\n${details.join("\n")}`);
}
for (const other of typeMismatches) fail(`type check error: ${other}`);

// ---- Endpoints: read the literal arrays from the AST (upstream code is never executed).
function literalValue(node, file) {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) return literalValue(node.expression, file);
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) return -literalValue(node.operand, file);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map((e) => literalValue(e, file));
  if (ts.isObjectLiteralExpression(node)) {
    return Object.fromEntries(
      node.properties.map((p) => {
        if (!ts.isPropertyAssignment(p)) throw new Error(`${file}: unsupported object member ${p.getText()}`);
        return [p.name.getText().replace(/^["']|["']$/g, ""), literalValue(p.initializer, file)];
      }),
    );
  }
  throw new Error(`${file}: expected a literal, got ${node.getText()}`);
}

function exportedLiteral(file, name) {
  const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.ES2020, true);
  for (const stmt of source.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    const decl = stmt.declarationList.declarations.find((d) => d.name.getText() === name);
    if (decl?.initializer) return literalValue(decl.initializer, path.relative(root, file));
  }
  console.error(`${path.relative(root, file)} has no literal \`${name}\`; update this check.`);
  process.exit(1);
}

const CONSUMED_ENDPOINTS = exportedLiteral(pinnedFile, "CONSUMED_ENDPOINTS");
const API_ENDPOINTS = exportedLiteral(path.join(upstreamDir, UPSTREAM_ENDPOINTS), "API_ENDPOINTS");

for (const ep of CONSUMED_ENDPOINTS) {
  const label = `${ep.method} ${ep.path}`;
  const upstream = API_ENDPOINTS.find((u) => u.method === ep.method && u.path === ep.path);
  if (!upstream) {
    const samePath = API_ENDPOINTS.find((u) => u.path === ep.path);
    fail(`${label}: not in upstream API_ENDPOINTS${samePath ? ` (upstream has ${samePath.method} ${samePath.path})` : ""}`);
    continue;
  }
  const missing = ep.fieldsUsed.filter((f) => !upstream.responseFields.includes(f));
  if (missing.length) fail(`${label}: fieldsUsed not in upstream responseFields: ${missing.join(", ")}`);
  const pinnedType = exportedType(pinnedFile, ep.responseType);
  const typeProps = pinnedType ? checker.getPropertiesOfType(pinnedType).map((p) => p.name) : [];
  const untyped = ep.fieldsUsed.filter((f) => !typeProps.includes(f));
  if (untyped.length) fail(`${label}: fieldsUsed not on pinned ${ep.responseType}: ${untyped.join(", ")}`);
}

fs.rmSync(tmp, { recursive: true, force: true });

const where = `${pin.repo}@${pin.ref}`;
if (failures.length) {
  console.error(`Contract drift: lib/contracts/ai-patent-analyzer.ts does not match ${where}\n`);
  for (const f of failures) console.error(`- ${f}`);
  console.error(`\nUpdate the pinned contract (and fixtures) to match upstream at UPSTREAM_CONTRACT_REF, or pin the ref it was copied from.`);
  process.exit(1);
}
console.log(`Contract matches ${where}: ${COMPARED_TYPES.join(", ")} and ${CONSUMED_ENDPOINTS.length} consumed endpoints.`);
