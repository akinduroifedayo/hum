import type { ReactNode } from "react";

/** A line of text with its purchase code in the record code style. */
export function withCode(text: string, code: string | undefined): ReactNode {
  const at = code ? text.indexOf(code) : -1;
  if (!code || at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <span className="wo-code">{code}</span>
      {text.slice(at + code.length)}
    </>
  );
}
