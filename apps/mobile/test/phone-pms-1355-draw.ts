import { t } from "@hum/i18n/mobile";
import { t as sessionText } from "@hum/i18n/session";
import * as session from "@hum/session";
import { humTheme } from "@hum/tokens";
import { fieldBox, formLook } from "../src/auth/look.ts";
import { stateTag } from "../src/locations/view.ts";
import { readingText } from "../src/meters/copy.ts";
import * as contents from "../src/pms/contents.ts";
import { pmCopy, pmFieldProblemText } from "../src/pms/copy.ts";
import * as drafts from "../src/pms/drafts/model.ts";
import * as proposals from "../src/pms/interval-proposal.ts";
import * as meterForm from "../src/pms/meter-form.ts";
import * as meterPage from "../src/pms/meter-page.ts";
import * as text from "../src/pms/meter-text.ts";
import * as model from "../src/pms/model.ts";
import { routeCopy } from "../src/pms/route-copy.ts";
import * as routes from "../src/pms/route-model.ts";
import * as controls from "../src/pms/state-controls.ts";
import { stepKindIcon } from "../src/work-orders/checklist.ts";
import { type Look, type Part, stage, styleOf } from "./draw-part.ts";
import type { Drawn } from "./render-bar.ts";

// Draws the PM and route screens from their shipped source, with the shared
// parts drawn too, and reads them in the order a screen reader does.

const more = [
  "pms/PmsScreen.tsx",
  "pms/PmPages.tsx",
  "pms/PmNextDue.tsx",
  "pms/PmFacts.tsx",
  "pms/PmDueLine.tsx",
  "pms/RouteParts.tsx",
  "pms/drafts/ui.tsx",
  "asset-types/ui.tsx",
  "auth/ui.tsx",
  "locations/LocationRow.tsx",
  "shell/SiteSheet.tsx",
  "sites/ui.tsx",
];

const base = {
  ...session,
  ...contents,
  ...model,
  ...meterForm,
  ...meterPage,
  ...text,
  ...routes,
  ...controls,
  ...proposals,
  ...drafts,
  CYCLES_SHOWN: 4,
  stepKindIcon,
  fieldBox,
  routeCopy,
  stateTag,
  pmCopy,
  pmFieldProblemText,
  readingText,
  t,
  sessionText,
  useFormLook: () => formLook(false),
  Animated: { View: "View" },
  ScrollView: "View",
  Fragment: ({ children }: { children?: unknown }) => children ?? null,
};

export const at = (
  file: string,
  name: string,
  look: Look = {},
  extra: Record<string, unknown> = {},
) =>
  stage(`pms/${file}`, name, {
    ...look,
    more,
    extra: { ...base, colors: humTheme[look.scheme ?? "light"], ...extra },
  });

export const saidBy = (part: Part): string => {
  const read = (el: unknown): string =>
    Array.isArray(el)
      ? el.map(read).join("")
      : typeof el === "string" || typeof el === "number"
        ? String(el)
        : el && typeof el === "object" && "props" in el
          ? read((el as { props: { children?: unknown } }).props.children)
          : "";
  return read(part.props.children);
};

const holds = (outer: string, inner: string) =>
  inner.length > outer.length &&
  inner.startsWith(outer) &&
  "[/>".includes(inner[outer.length] as string);

const labelOf = ({ type, props }: Part) =>
  typeof type === "function"
    ? undefined
    : ((type === "Press"
        ? props.label
        : (props.accessibilityLabel ?? undefined)) as string | undefined);

/**
 * What a screen reader hears, in order: a button as `[words]`, dimmed when it
 * can't be pressed, a heading as `# words`, any other words as they are.
 */
export function heard(
  drawn: Drawn,
  platform: "ios" | "android" = "ios",
): string[] {
  const whole = drawn.parts.filter(
    (p) =>
      labelOf(p) !== undefined &&
      (p.type === "Press" || p.props.accessible || p.type === "HumText"),
  );
  const silent = drawn.parts.filter(
    (p) =>
      styleOf(p).display === "none" ||
      (platform === "ios"
        ? p.props.accessibilityElementsHidden === true
        : p.props.importantForAccessibility === "no-hide-descendants"),
  );
  return drawn.parts.flatMap((part) => {
    if (typeof part.type === "function") return [];
    if (silent.some((s) => holds(s.path, part.path))) return [];
    if (whole.some((w) => holds(w.path, part.path))) return [];
    const label = labelOf(part);
    if (part.type === "Press")
      return [
        `[${String(label ?? saidBy(part))}]${part.props.disabled ? " dimmed" : ""}`,
      ];
    if (part.type !== "HumText")
      return whole.includes(part) ? [`${label}`] : [];
    if (
      drawn.parts.some((p) => p.type === "HumText" && holds(p.path, part.path))
    )
      return [];
    const said = label ?? saidBy(part);
    return [part.props.accessibilityRole === "header" ? `# ${said}` : said];
  });
}
