/**
 * Semantic (not textual) shapes of the pinned contract types and endpoints.
 * Used to compare this repo against upstream at UPSTREAM_CONTRACT_REF.
 */
import ts from "typescript";

export type TypeShape =
  | { kind: "string" }
  | { kind: "number" }
  | { kind: "boolean" }
  | { kind: "null" }
  | { kind: "undefined" }
  | { kind: "literal"; value: string | number | boolean }
  | { kind: "union"; types: TypeShape[] }
  | { kind: "array"; element: TypeShape }
  | { kind: "object"; properties: PropertyShape[] }
  | { kind: "unknown"; text: string };

export type PropertyShape = {
  name: string;
  optional: boolean;
  type: TypeShape;
};

export type EndpointPin = {
  method: string;
  path: string;
  responseType: string;
  fieldsUsed: string[];
};

export type CatalogEndpoint = {
  method: string;
  path: string;
  responseFields: string[];
};

const PINNED_TYPES = ["StatusResult", "AnalyzeResult"] as const;

export function extractTypeShape(source: string, typeName: string): TypeShape {
  const aliases = collectTypeAliases(source);
  const node = aliases.get(typeName);
  if (!node) {
    throw new Error(`No exported type alias named ${typeName}`);
  }
  return shapeOf(node, aliases, new Set([typeName]));
}

export function extractConsumedEndpoints(source: string): EndpointPin[] {
  return endpointObjects(source, "CONSUMED_ENDPOINTS").map((el) => {
    const fields = objectFields(el);
    const method = stringLiteral(fields.get("method"));
    const path = stringLiteral(fields.get("path"));
    if (!method || !path) {
      throw new Error("CONSUMED_ENDPOINTS entry missing method or path");
    }
    const responseType = stringLiteral(fields.get("responseType"));
    const fieldsUsed = stringLiteralArray(fields.get("fieldsUsed"), "CONSUMED_ENDPOINTS.fieldsUsed");
    if (!responseType) {
      throw new Error("CONSUMED_ENDPOINTS responseType must be a string literal");
    }
    if (!fieldsUsed) {
      throw new Error("CONSUMED_ENDPOINTS fieldsUsed must be an array of string literals");
    }
    return { method, path, responseType, fieldsUsed };
  });
}

export function extractCatalogEndpoints(source: string): CatalogEndpoint[] {
  return endpointObjects(source, "API_ENDPOINTS").map((el) => {
    const fields = objectFields(el);
    const method = stringLiteral(fields.get("method"));
    const path = stringLiteral(fields.get("path"));
    if (!method || !path) {
      throw new Error("API_ENDPOINTS entry missing method or path");
    }
    return {
      method,
      path,
      responseFields:
        stringLiteralArray(fields.get("responseFields"), "API_ENDPOINTS.responseFields") ?? [],
    };
  });
}

function endpointObjects(source: string, variableName: string): ts.Expression[] {
  const sf = parse(source);
  const init = findVariableInitializer(sf, variableName);
  if (!init) {
    throw new Error(`No exported const ${variableName}`);
  }
  const array = unwrapExpression(init);
  if (!ts.isArrayLiteralExpression(array)) {
    throw new Error(`${variableName} is not an array literal`);
  }
  return array.elements.map((el) => unwrapExpression(el));
}

function objectFields(node: ts.Expression): Map<string, ts.Expression> {
  if (!ts.isObjectLiteralExpression(node)) {
    throw new Error("endpoint entry is not an object literal");
  }
  const fields = new Map<string, ts.Expression>();
  for (const prop of node.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) || ts.isNumericLiteral(prop.name)
      ? prop.name.text
      : undefined;
    if (key) fields.set(key, unwrapExpression(prop.initializer));
  }
  return fields;
}

export function diffPinnedContract(args: {
  localSource: string;
  upstreamTypesSource: string;
  upstreamApiSource: string;
}): string[] {
  const errors: string[] = [];
  for (const name of PINNED_TYPES) {
    let local: TypeShape;
    let upstream: TypeShape;
    try {
      local = extractTypeShape(args.localSource, name);
    } catch (err) {
      errors.push(`local ${name}: ${(err as Error).message}`);
      continue;
    }
    try {
      upstream = extractTypeShape(args.upstreamTypesSource, name);
    } catch (err) {
      errors.push(`upstream ${name}: ${(err as Error).message}`);
      continue;
    }
    errors.push(...diffTypeShapes(name, local, upstream));
  }

  const consumed = extractConsumedEndpoints(args.localSource);
  const catalog = extractCatalogEndpoints(args.upstreamApiSource);

  for (const ep of consumed) {
    const match = catalog.find((c) => c.method === ep.method && c.path === ep.path);
    if (!match) {
      errors.push(
        `endpoint ${ep.method} ${ep.path}: not present in upstream API_ENDPOINTS`,
      );
      continue;
    }
    const missing = ep.fieldsUsed.filter((f) => !match.responseFields.includes(f));
    if (missing.length > 0) {
      errors.push(
        `endpoint ${ep.method} ${ep.path}: fieldsUsed not in upstream responseFields: ${missing.join(", ")}`,
      );
    }
  }
  return errors;
}

export function diffTypeShapes(path: string, local: TypeShape, upstream: TypeShape): string[] {
  if (shapeKey(local) === shapeKey(upstream)) return [];

  if (local.kind === "object" && upstream.kind === "object") {
    const errors: string[] = [];
    const localNames = new Set(local.properties.map((p) => p.name));
    const upNames = new Set(upstream.properties.map((p) => p.name));
    for (const p of local.properties) {
      if (!upNames.has(p.name)) {
        errors.push(`${path}.${p.name}: pinned here but missing upstream`);
      }
    }
    for (const p of upstream.properties) {
      if (!localNames.has(p.name)) {
        errors.push(`${path}.${p.name}: present upstream but missing from pin`);
      }
    }
    for (const lp of local.properties) {
      const up = upstream.properties.find((p) => p.name === lp.name);
      if (!up) continue;
      if (lp.optional !== up.optional) {
        errors.push(
          `${path}.${lp.name}: optionality local=${lp.optional} vs upstream=${up.optional}`,
        );
      }
      errors.push(...diffTypeShapes(`${path}.${lp.name}`, lp.type, up.type));
    }
    return errors;
  }

  if (local.kind === "array" && upstream.kind === "array") {
    return diffTypeShapes(`${path}[]`, local.element, upstream.element);
  }

  if (local.kind === "union" && upstream.kind === "union") {
    return [
      `${path}: type local=${formatShape(local)} vs upstream=${formatShape(upstream)}`,
    ];
  }

  return [`${path}: type local=${formatShape(local)} vs upstream=${formatShape(upstream)}`];
}

export function formatShape(shape: TypeShape): string {
  switch (shape.kind) {
    case "string":
    case "number":
    case "boolean":
    case "null":
    case "undefined":
      return shape.kind;
    case "literal":
      return JSON.stringify(shape.value);
    case "union":
      return shape.types.map(formatShape).join(" | ");
    case "array":
      return `${formatShape(shape.element)}[]`;
    case "object": {
      const props = shape.properties
        .map((p) => `${p.name}${p.optional ? "?" : ""}: ${formatShape(p.type)}`)
        .join("; ");
      return `{ ${props} }`;
    }
    case "unknown":
      return shape.text;
  }
}

function parse(source: string): ts.SourceFile {
  return ts.createSourceFile("contract.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function collectTypeAliases(source: string): Map<string, ts.TypeNode> {
  const sf = parse(source);
  const map = new Map<string, ts.TypeNode>();
  for (const stmt of sf.statements) {
    if (ts.isTypeAliasDeclaration(stmt)) {
      map.set(stmt.name.text, stmt.type);
    }
  }
  return map;
}

function findVariableInitializer(sf: ts.SourceFile, name: string): ts.Expression | undefined {
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue;
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.name.text === name && decl.initializer) {
        return decl.initializer;
      }
    }
  }
  return undefined;
}

function unwrapExpression(node: ts.Expression): ts.Expression {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
    return unwrapExpression(node.expression);
  }
  if (ts.isParenthesizedExpression(node)) {
    return unwrapExpression(node.expression);
  }
  return node;
}

function propertyName(name: ts.PropertyName): string {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  throw new Error("unsupported computed property name in type literal");
}

function stringLiteral(node: ts.Expression | undefined): string | undefined {
  if (!node) return undefined;
  const inner = unwrapExpression(node);
  if (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner)) {
    return inner.text;
  }
  return undefined;
}

function stringLiteralArray(node: ts.Expression | undefined, label: string): string[] | undefined {
  if (!node) return undefined;
  const inner = unwrapExpression(node);
  if (!ts.isArrayLiteralExpression(inner)) {
    throw new Error(`${label} must be an array of string literals, not ${inner.kind}`);
  }
  return inner.elements.map((el) => {
    const value = stringLiteral(unwrapExpression(el));
    if (value === undefined) throw new Error(`${label} must contain only string literals`);
    return value;
  });
}

function shapeOf(
  node: ts.TypeNode,
  aliases: Map<string, ts.TypeNode>,
  visiting: Set<string>,
): TypeShape {
  if (ts.isParenthesizedTypeNode(node)) {
    return shapeOf(node.type, aliases, visiting);
  }
  if (ts.isTypeOperatorNode(node) && node.operator === ts.SyntaxKind.ReadonlyKeyword) {
    return shapeOf(node.type, aliases, visiting);
  }
  switch (node.kind) {
    case ts.SyntaxKind.StringKeyword:
      return { kind: "string" };
    case ts.SyntaxKind.NumberKeyword:
      return { kind: "number" };
    case ts.SyntaxKind.BooleanKeyword:
      return { kind: "boolean" };
    case ts.SyntaxKind.NullKeyword:
      return { kind: "null" };
    case ts.SyntaxKind.UndefinedKeyword:
      return { kind: "undefined" };
  }
  if (ts.isLiteralTypeNode(node)) {
    const lit = node.literal;
    if (lit.kind === ts.SyntaxKind.NullKeyword) return { kind: "null" };
    if (ts.isStringLiteral(lit)) return { kind: "literal", value: lit.text };
    if (ts.isNumericLiteral(lit)) return { kind: "literal", value: Number(lit.text) };
    if (lit.kind === ts.SyntaxKind.TrueKeyword) return { kind: "literal", value: true };
    if (lit.kind === ts.SyntaxKind.FalseKeyword) return { kind: "literal", value: false };
  }
  if (ts.isUnionTypeNode(node)) {
    return makeUnion(node.types.map((t) => shapeOf(t, aliases, visiting)));
  }
  if (ts.isArrayTypeNode(node)) {
    return { kind: "array", element: shapeOf(node.elementType, aliases, visiting) };
  }
  if (ts.isTypeLiteralNode(node)) {
    const properties: PropertyShape[] = [];
    for (const member of node.members) {
      if (!ts.isPropertySignature(member) || !member.type) continue;
      const name = member.name ? propertyName(member.name) : undefined;
      if (!name) throw new Error("object type member is missing a name");
      properties.push({
        name,
        optional: Boolean(member.questionToken),
        type: shapeOf(member.type, aliases, visiting),
      });
    }
    properties.sort((a, b) => a.name.localeCompare(b.name));
    return { kind: "object", properties };
  }
  if (ts.isTypeReferenceNode(node)) {
    const name = ts.isIdentifier(node.typeName) ? node.typeName.text : node.typeName.getText();
    if (name === "Array" && node.typeArguments?.[0]) {
      return { kind: "array", element: shapeOf(node.typeArguments[0], aliases, visiting) };
    }
    if (name === "Readonly" && node.typeArguments?.[0]) {
      return shapeOf(node.typeArguments[0], aliases, visiting);
    }
    if (node.typeArguments?.length) {
      throw new Error(`unsupported generic type ${name}<...>`);
    }
    const alias = aliases.get(name);
    if (alias) {
      if (visiting.has(name)) return { kind: "unknown", text: name };
      const next = new Set(visiting);
      next.add(name);
      return shapeOf(alias, aliases, next);
    }
    return { kind: "unknown", text: name };
  }
  return { kind: "unknown", text: node.getText() };
}

function makeUnion(types: TypeShape[]): TypeShape {
  const flat = types.flatMap((t) => (t.kind === "union" ? t.types : [t]));
  const unique = new Map<string, TypeShape>();
  for (const t of flat) unique.set(shapeKey(t), t);
  const sorted = [...unique.values()].sort((a, b) => shapeKey(a).localeCompare(shapeKey(b)));
  if (sorted.length === 1) return sorted[0]!;
  return { kind: "union", types: sorted };
}

function shapeKey(shape: TypeShape): string {
  return JSON.stringify(shape);
}
