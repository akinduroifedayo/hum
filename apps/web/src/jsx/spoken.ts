import { t } from "@hum/i18n/session";
import { needsSpoken, spokenText } from "@hum/session";
import { Fragment, jsx } from "react/jsx-runtime";

/**
 * Screen-reader text for every ·-joined line on the web (#547; DESIGN.md
 * Plan block › Screen-reader text for Day and shift). Hum's JSX runtime
 * (`./jsx-runtime.ts`) passes each element's props through here, so every
 * line gets the rule by default:
 *
 * - Text with a `·`, a range or a lone dash keeps its visible words in an
 *   `aria-hidden` span, and screen readers read `spokenText` of it from an
 *   `sr-only` span beside it instead: commas and "to", never "dot".
 * - `aria-label` and `aria-valuetext` are read through `spokenText`.
 *
 * Elements that can't hold a span (`option`, `textarea`, SVG text, the
 * document title) keep their text.
 */
export function withSpoken(type: unknown, props: Props): Props {
  if (typeof type !== "string") return props;
  let next = props;
  for (const name of spokenAttributes) {
    const value = props[name];
    if (typeof value === "string" && needsSpoken(value))
      next = { ...next, [name]: spokenText(value) };
  }
  if (!plainText.has(type) && "children" in props) {
    const children = spokenChildren(props.children);
    if (children !== props.children) next = { ...next, children };
  }
  return next;
}

type Props = Record<string, unknown>;

const spokenAttributes = ["aria-label", "aria-valuetext"] as const;

const plainText = new Set([
  "option",
  "optgroup",
  "textarea",
  "title",
  "style",
  "script",
  "text",
  "tspan",
  "desc",
]);

/**
 * The children with each run of adjacent text that a screen reader would
 * misread swapped for its visible and spoken pair; the same value when
 * nothing needs it, so React sees no change.
 */
export function spokenChildren(children: unknown): unknown {
  const list = Array.isArray(children) ? children : [children];
  if (!list.some((child) => typeof child === "string" && needsSpoken(child)))
    return children;
  const out: unknown[] = [];
  let run = "";
  const flush = () => {
    if (run === "") return;
    out.push(needsSpoken(run) ? pair(run, out.length) : run);
    run = "";
  };
  for (const child of list) {
    if (typeof child === "string" || typeof child === "number")
      run += String(child);
    else {
      flush();
      out.push(child);
    }
  }
  flush();
  return Array.isArray(children) ? out : out.length === 1 ? out[0] : out;
}

/**
 * A run's visible words, hidden from screen readers, and its spoken words for
 * them. A `·` at either end of the run still separates it from the text
 * beside it, so it is spoken as the separator there.
 */
function pair(visible: string, index: number) {
  const separator = t("session.spoken.separator").trim();
  const lead = /^\s*·/.test(visible) ? separator : "";
  const trail = /·\s*$/.test(visible) ? separator : "";
  const spoken = `${lead} ${spokenText(visible)}${trail}`.trim();
  return jsx(
    Fragment,
    {
      children: [
        jsx("span", { "aria-hidden": "true", children: visible }, "v"),
        jsx(
          "span",
          { className: "sr-only sr-spoken", children: ` ${spoken} ` },
          "s",
        ),
      ],
    },
    `spoken-${index}`,
  );
}
