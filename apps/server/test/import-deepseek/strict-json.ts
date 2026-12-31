export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether an object anywhere in this valid JSON names a key twice. `JSON.parse` would keep the last without a word. */
function repeatsKey(text: string): boolean {
  const open: Set<string>[] = [];
  for (const [token, key] of text.matchAll(
    /("(?:[^"\\]|\\.)*")(?=\s*:)|"(?:[^"\\]|\\.)*"|[{}]/g,
  )) {
    if (token === "{") open.push(new Set());
    else if (token === "}") open.pop();
    else if (key !== undefined) {
      const name = JSON.parse(key);
      const names = open.at(-1);
      if (names?.has(name)) return true;
      names?.add(name);
    }
  }
  return false;
}

/** One JSON value, or undefined. `repeated` says a key is there twice, so what it holds can't be trusted. */
export function readJson(text: string): { value: unknown; repeated: boolean } {
  try {
    return { value: JSON.parse(text), repeated: repeatsKey(text) };
  } catch {
    return { value: undefined, repeated: false };
  }
}
