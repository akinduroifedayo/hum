import type { ReactNode } from "react";
import { HumText } from "../shell/ui";
import { unbroken } from "../work-orders/model.ts";

type Style = Pick<
  React.ComponentProps<typeof HumText>,
  "type" | "text" | "color"
>;

/** A line of text with its purchase code in the record code style, kept whole. */
export function withCode(
  text: string,
  code: string | undefined,
  style: Style,
): ReactNode {
  const at = code ? text.indexOf(code) : -1;
  if (!code || at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <HumText {...style} mono>
        {unbroken(code)}
      </HumText>
      {text.slice(at + code.length)}
    </>
  );
}
