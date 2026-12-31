/** Anything a pattern would read as more than itself. */
const literal = (text: string) => text.replace(/[$()*+./?[\\\]^{|}-]/g, "\\$&");

/**
 * The part of a text's base64 that stays the same whatever stands around it,
 * for each of the three places it can start in.
 */
function base64Forms(key: string): string[] {
  const bytes = Buffer.from(key);
  return [0, 1, 2].flatMap((shift) => {
    const all = Buffer.concat([Buffer.alloc(shift), bytes]).toString("base64");
    const own = all.slice(
      Math.ceil((shift * 8) / 6),
      Math.floor(((shift + bytes.length) * 8) / 6),
    );
    return [own, own.replaceAll("+", "-").replaceAll("/", "_")];
  });
}

/**
 * Takes a key out of a text: as it is, with any of its characters escaped for
 * JSON or a URL, as base64 and as hex. A provider can echo it in any of them.
 */
export function redactorOf(key: string | undefined): (text: string) => string {
  if (!key) return (text) => text;
  const escaped = [...key]
    .map((char) => {
      const hex = char.charCodeAt(0).toString(16).padStart(2, "0");
      const anyCase = [...hex]
        .map((digit) =>
          /[a-f]/.test(digit) ? `[${digit}${digit.toUpperCase()}]` : digit,
        )
        .join("");
      return `(?:${literal(char)}|\\\\+u00${anyCase}|%(?:25)*${anyCase})`;
    })
    .join("");
  const hex = Buffer.from(key).toString("hex");
  const forms = new RegExp(
    [escaped, ...base64Forms(key).map(literal), hex, hex.toUpperCase()].join(
      "|",
    ),
    "g",
  );
  return (text) => text.replace(forms, "[key]");
}
