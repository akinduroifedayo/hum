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
 * - `aria-label`, `aria-valuetext` and `alt` are read through `spokenText`;
 *   a `title` tooltip is visible on hover and keeps its words.
 *
 * Fragments get the same pass as elements, so `<> · {name}</>` is covered.
 * An `option` can't hold a span, so its spoken words go in `aria-label`.
 * `textarea`, SVG text and the document title keep their text. A component
 * that returns a bare string isn't seen; return it inside an element.
 */
export function withSpoken(type: unknown, props: Props): Props {
  if (type === Fragment) return withSpokenChildren(props);
  if (typeof type !== "string") return props;
  let next = props;
  for (const name of spokenAttributes) {
    const value = props[name];
    if (typeof value === "string" && needsSpoken(value))
      next = { ...next, [name]: spokenText(value) };
  }
  if (type === "option") {
    // An option can't hold a span; its spoken words go in `aria-label`.
    const text = plainTextOf(props.children);
    if (text !== null && needsSpoken(text) && !("aria-label" in props))
      next = { ...next, "aria-label": spokenText(text) };
    return next;
  }
  if (plainText.has(type)) return next;
  return withSpokenChildren(next);
}

function withSpokenChildren(props: Props): Props {
  if (!("children" in props)) return props;
  const children = spokenChildren(props.children);
  return children === props.children ? props : { ...props, children };
}

/** An option's text when its children are only strings and numbers. */
function plainTextOf(children: unknown): string | null {
  const list = Array.isArray(children) ? children.flat(Infinity) : [children];
  if (!list.every((c) => typeof c === "string" || typeof c === "number"))
    return null;
  return list.join("");
}

type Props = Record<string, unknown>;

// `title` is a tooltip people see on hover, so it keeps its visible words.
const spokenAttributes = ["aria-label", "aria-valuetext", "alt"] as const;

const plainText = new Set([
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
  if (!list.some(needsWork)) return children;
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
      // A nested array (`{icon}{children}`, a `.map`) keeps its own place
      // and keys; its own text runs are handled inside it.
      out.push(Array.isArray(child) ? spokenChildren(child) : child);
    }
  }
  flush();
  return Array.isArray(children) ? out : out.length === 1 ? out[0] : out;
}

function needsWork(child: unknown): boolean {
  if (typeof child === "string") return needsSpoken(child);
  return Array.isArray(child) && child.some(needsWork);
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
