import path from "node:path";
import ts from "typescript";
import { isApprovalKind } from "../../apps/server/src/approval-notices.ts";

/** Notes to Hum's own builders: `(#416, rule 5)`, `(rule 3)`, `(DESIGN.md, …)`. */
const NOTE_FOR_BUILDERS =
  /\s*\((?=[^()]*(?:#\d|\brules?\b|DESIGN\.md|\bissue \d|\bM\d\b|\bQ\d))[^()]*(?:\([^()]*\)[^()]*)*\)/g;

/** A comment's words for a reader of the reference. @param {string} text */
export const readerWords = (text) =>
  text
    .replace(/\{@link\s+([^}]+)\}/g, "`$1`")
    .replace(NOTE_FOR_BUILDERS, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:])/g, "$1")
    .replace(/^(?:[A-Z]\w* )?rules? \d+: /, "")
    .split(/(?<=\.) (?=[A-Z`])/)
    .filter(
      (sentence) => !/#\d|\brules? \d|\bthe spec\b|DESIGN\.md/.test(sentence),
    )
    .join(" ")
    .trim();

/**
 * A key reads the work order status `approved` as `to_plan` (key-status.ts).
 * Beside a request's states, `approved` is also one of those, and stays.
 * No answer to a key names an approval's event.
 * @param {any[]} values
 */
function asKeysRead(values) {
  values = values.filter((value) => !isApprovalKind(String(value)));
  if (!values.includes("approved") || !values.includes("planned"))
    return values;
  const request = values.includes("merged");
  return [...values.filter((v) => v !== "approved" || request), "to_plan"];
}

/** The types and fields key-status.ts takes out of every answer to a key: approvals and their decisions are people's to read. */
const NOT_FOR_KEYS = new Set([
  "ApprovalWaiting",
  "HeldApproval",
  "WaitingApproval",
  "approval_asks_on",
]);

/** @param {ts.TypeChecker} checker @param {string} root */
export function createSchemas(checker, root) {
  /** @type {Record<string, any>} */
  const shared = {};
  /** @type {Map<ts.Type | ts.Symbol, string>} */
  const names = new Map();

  /** @param {ts.Symbol | undefined} symbol */
  const ours = (symbol) => {
    const file = symbol?.declarations?.[0]?.getSourceFile().fileName;
    return (
      file !== undefined &&
      !file.includes("node_modules") &&
      !path.relative(root, file).startsWith("..")
    );
  };

  /** The name a type is shared under, or null to write it in place. @param {ts.Type} type */
  function nameOf(type) {
    const alias = type.aliasSymbol;
    if (alias && ours(alias) && !type.aliasTypeArguments?.length) return alias;
    const { symbol } = type;
    if (
      symbol &&
      symbol.flags & ts.SymbolFlags.Interface &&
      ours(symbol) &&
      checker.getTypeArguments(/** @type {ts.TypeReference} */ (type))
        .length === 0
    )
      return symbol;
    return null;
  }

  /** The name of an interface, or of the one a list holds. @param {ts.Type} type @returns {string} */
  const nameIn = (type) =>
    checker.isArrayType(type)
      ? nameIn(
          checker.getTypeArguments(/** @type {ts.TypeReference} */ (type))[0],
        )
      : (type.symbol?.name ?? "");

  /** @param {ts.Symbol} symbol */
  const wordsOf = (symbol) =>
    readerWords(
      ts.displayPartsToString(symbol.getDocumentationComment(checker)),
    );

  /** @param {ts.Type} type */
  const isObjectLike = (type) =>
    (type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) !== 0;

  /** @param {any[]} options */
  function anyOf(options) {
    const seen = new Map(options.map((o) => [JSON.stringify(o), o]));
    const kept = [...seen.values()];
    if (kept.length === 1) return kept[0];
    const plain = kept.every(
      (o) => typeof o.type === "string" && Object.keys(o).length === 1,
    );
    if (plain) return { type: kept.map((o) => o.type) };
    const empty = kept.findIndex((o) => o.type === "null");
    if (empty >= 0 && kept.length === 2) {
      const [other] = kept.filter((_, i) => i !== empty);
      if (typeof other.type === "string")
        return {
          ...other,
          type: [other.type, "null"],
          ...(other.enum && { enum: [...other.enum, null] }),
        };
    }
    return { anyOf: kept };
  }

  /** @param {ts.Type} type @param {Set<ts.Type>} [open] @returns {any} */
  function schemaOf(type, open = new Set()) {
    const { flags } = type;
    if (flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) return {};
    if (flags & ts.TypeFlags.Null) return { type: "null" };
    if (type.isStringLiteral()) return { type: "string", enum: [type.value] };
    if (type.isNumberLiteral()) return { type: "number", enum: [type.value] };
    if (flags & ts.TypeFlags.BooleanLiteral)
      return { type: "boolean", enum: [checker.typeToString(type) === "true"] };
    if (flags & ts.TypeFlags.StringLike) return { type: "string" };
    if (flags & ts.TypeFlags.NumberLike) return { type: "number" };
    if (flags & ts.TypeFlags.BooleanLike) return { type: "boolean" };
    if (flags & ts.TypeFlags.NonPrimitive) return { type: "object" };
    const shareable = type.isUnion()
      ? type.types.some(isObjectLike)
      : isObjectLike(type) &&
        !checker.isArrayType(type) &&
        !checker.isTupleType(type);
    const symbol = shareable ? nameOf(type) : null;
    if (symbol) return { $ref: `#/components/schemas/${share(symbol, type)}` };
    if (open.has(type))
      throw new Error(
        `${checker.typeToString(type)} holds itself: give it a name with an interface`,
      );
    open.add(type);
    try {
      return inPlace(type, open);
    } finally {
      open.delete(type);
    }
  }

  /** @param {ts.Symbol} symbol @param {ts.Type} type */
  function share(symbol, type) {
    const held = names.get(symbol);
    if (held) return held;
    let name = symbol.name;
    for (let n = 2; name in shared; n++) name = `${symbol.name}${n}`;
    names.set(symbol, name);
    shared[name] = {};
    const words = wordsOf(symbol);
    const made = inPlace(type, new Set());
    shared[name] = words ? { description: words, ...made } : made;
    return name;
  }

  /** @param {ts.Type} type @param {Set<ts.Type>} open @returns {any} */
  function inPlace(type, open) {
    if (type.isUnion()) return unionOf(type.types, open);
    if (type.symbol?.name === "Date" && !ours(type.symbol))
      return { type: "string", format: "date-time" };
    if (checker.isArrayType(type)) {
      const [item] = checker.getTypeArguments(
        /** @type {ts.TypeReference} */ (type),
      );
      return { type: "array", items: schemaOf(item, open) };
    }
    if (checker.isTupleType(type)) {
      const items = checker.getTypeArguments(
        /** @type {ts.TypeReference} */ (type),
      );
      return {
        type: "array",
        items: anyOf(items.map((item) => schemaOf(item, open))),
      };
    }
    if (type.getCallSignatures().length > 0)
      throw new Error(`${checker.typeToString(type)} can't be sent as JSON`);
    return objectOf(type, open);
  }

  /** @param {readonly ts.Type[]} all @param {Set<ts.Type>} open */
  function unionOf(all, open) {
    const types = all.filter((t) => !(t.flags & ts.TypeFlags.Undefined));
    const isLiteral = (t) => t.isStringLiteral() || t.isNumberLiteral();
    const literals = types.filter(isLiteral);
    const booleans = types.filter((t) => t.flags & ts.TypeFlags.BooleanLiteral);
    /** @type {any[]} */
    const options = [];
    for (const of of ["string", "number"]) {
      const values = literals
        .map((t) => t.value)
        .filter((v) => typeof v === of);
      if (values.length > 0)
        options.push({ type: of, enum: asKeysRead(values).sort() });
    }
    if (booleans.length === 2) options.push({ type: "boolean" });
    for (const t of types)
      if (!isLiteral(t) && !(booleans.length === 2 && booleans.includes(t)))
        options.push(schemaOf(t, open));
    return anyOf(options);
  }

  /** @param {ts.Type} type @param {Set<ts.Type>} open */
  function objectOf(type, open) {
    /** @type {Record<string, any>} */
    const properties = {};
    /** @type {string[]} */
    const required = [];
    for (const property of checker.getPropertiesOfType(type)) {
      const held = checker.getTypeOfSymbol(property);
      const parts = held.isUnion() ? held.types : [held];
      const missing = ts.TypeFlags.Undefined | ts.TypeFlags.Never;
      if (parts.every((t) => t.flags & missing)) continue;
      if (NOT_FOR_KEYS.has(property.name)) continue;
      if (parts.some((t) => NOT_FOR_KEYS.has(nameIn(t)))) continue;
      const optional =
        (property.flags & ts.SymbolFlags.Optional) !== 0 ||
        parts.some((t) => t.flags & ts.TypeFlags.Undefined);
      const words = wordsOf(property);
      const made = schemaOf(held, open);
      properties[property.name] = words
        ? { description: words, ...made }
        : made;
      if (!optional) required.push(property.name);
    }
    const index = checker.getIndexInfoOfType(type, ts.IndexKind.String);
    return {
      type: "object",
      ...(Object.keys(properties).length > 0 && { properties }),
      ...(required.length > 0 && { required }),
      ...(index && { additionalProperties: schemaOf(index.type, open) }),
    };
  }

  return { shared, schemaOf, anyOf };
}
