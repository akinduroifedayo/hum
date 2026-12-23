import assert from "node:assert/strict";

export interface CssRule {
  /** The rule's selectors, as written, split at the commas between them. */
  selectors: string[];
  declarations: [property: string, value: string][];
  /** The at-rules around it, outermost first. */
  within: string[];
}

/** Splits at commas outside brackets, with runs of white space made one space. */
export function listOf(text: string): string[] {
  const list: string[] = [];
  let depth = 0;
  let from = 0;
  const add = (to: number) => {
    const item = text.slice(from, to).replace(/\s+/g, " ").trim();
    if (item) list.push(item);
  };
  for (let at = 0; at < text.length; at++) {
    if ("([".includes(text[at] ?? "")) depth++;
    else if (")]".includes(text[at] ?? "")) depth--;
    else if (text[at] === "," && depth === 0) {
      add(at);
      from = at + 1;
    }
  }
  add(text.length);
  return list;
}

/** Every rule in a stylesheet, in order. A statement such as `@import` is a rule
 * whose selector is the statement. */
export function cssRules(css: string): CssRule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: CssRule[] = [];
  const open: { prelude: string; rule: CssRule | null }[] = [];
  let from = 0;
  let quote = "";
  let depth = 0;
  const statement = (to: number) => {
    const line = text.slice(from, to).trim();
    const rule = open.at(-1)?.rule;
    if (!line) return;
    if (rule) {
      const colon = line.indexOf(":");
      rule.declarations.push([
        line.slice(0, colon).trim(),
        line
          .slice(colon + 1)
          .replace(/\s+/g, " ")
          .trim(),
      ]);
    } else rules.push({ selectors: [line], declarations: [], within: [] });
  };
  for (let at = 0; at < text.length; at++) {
    const char = text[at] ?? "";
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth++;
    else if (char === ")") depth--;
    else if (depth > 0) continue;
    else if (char === "{") {
      const prelude = text.slice(from, at).replace(/\s+/g, " ").trim();
      const rule = prelude.startsWith("@")
        ? null
        : {
            selectors: listOf(prelude),
            declarations: [],
            within: open.map((block) => block.prelude),
          };
      if (rule) rules.push(rule);
      open.push({ prelude, rule });
      from = at + 1;
    } else if (char === "}") {
      statement(at);
      open.pop();
      from = at + 1;
    } else if (char === ";") {
      statement(at);
      from = at + 1;
    }
  }
  assert.equal(open.length, 0, "every block closes");
  return rules;
}

export const inKeyframes = (rule: CssRule) =>
  rule.within.some((name) => name.startsWith("@keyframes"));

function closing(text: string, open: number): number {
  let depth = 0;
  for (let at = open; at < text.length; at++) {
    if (text[at] === "(") depth++;
    else if (text[at] === ")" && --depth === 0) return at;
  }
  throw new Error(`no closing bracket: ${text}`);
}

/** `:is(.a, .b) c` as `.a c` and `.b c`. What stands inside `:not()` and `:has()`
 * stays as it is. */
export function spelledOut(selector: string): string[] {
  let from = 0;
  for (;;) {
    const at = selector.slice(from).search(/:(is|not|has|where)\(/);
    if (at < 0) return [selector];
    const start = from + at;
    const open = selector.indexOf("(", start);
    const end = closing(selector, open);
    if (selector.startsWith(":is(", start))
      return listOf(selector.slice(open + 1, end)).flatMap((each) =>
        spelledOut(selector.slice(0, start) + each + selector.slice(end + 1)),
      );
    from = end + 1;
  }
}

/** The selector without its `:not()` parts. */
export function withoutNot(selector: string): string {
  const at = selector.indexOf(":not(");
  if (at < 0) return selector;
  const end = closing(selector, selector.indexOf("(", at));
  return withoutNot(selector.slice(0, at) + selector.slice(end + 1));
}

/** The part of a selector that names the element itself. */
export function subject(selector: string): string {
  let depth = 0;
  let from = 0;
  for (let at = 0; at < selector.length; at++) {
    const char = selector[at] ?? "";
    if ("([".includes(char)) depth++;
    else if (")]".includes(char)) depth--;
    else if (depth === 0 && " >+~".includes(char)) from = at + 1;
  }
  return selector.slice(from);
}

type Weight = [ids: number, classes: number, tags: number];

export const compareWeight = (a: Weight, b: Weight) =>
  a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** How much a selector weighs in the cascade. */
export function weight(selector: string): Weight {
  const total: Weight = [0, 0, 0];
  const add = (more: Weight) => {
    for (const at of [0, 1, 2] as const) total[at] += more[at];
  };
  let rest = selector;
  for (;;) {
    const at = rest.search(/:(is|not|has|where)\(/);
    if (at < 0) break;
    const open = rest.indexOf("(", at);
    const end = closing(rest, open);
    if (!rest.startsWith(":where(", at))
      add(
        listOf(rest.slice(open + 1, end))
          .map(weight)
          .sort(compareWeight)
          .at(-1) ?? [0, 0, 0],
      );
    rest = `${rest.slice(0, at)}${rest.slice(end + 1)}`;
  }
  const simple = (pattern: RegExp) => {
    const count = rest.match(pattern)?.length ?? 0;
    rest = rest.replace(pattern, " ");
    return count;
  };
  add([0, simple(/\[[^\]]*\]/g), 0]);
  add([0, 0, simple(/::[\w-]+(\([^)]*\))?/g)]);
  add([0, simple(/:[\w-]+(\([^)]*\))?/g), 0]);
  add([simple(/#[\w-]+/g), 0, 0]);
  add([0, simple(/\.[\w-]+/g), 0]);
  add([0, 0, simple(/[a-z][\w-]*/gi)]);
  return total;
}
