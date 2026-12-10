import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (file: string) =>
  readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");

test("a picker row's checkbox keeps its own size inside the People field", () => {
  // `.labour-field :is(input, select)` (0,1,1) sets width: 100%; the menu sits
  // inside that field, so the checkbox rule must outrank it and reset the width,
  // or the box fills the row and the name is squeezed to zero width.
  const css = source("labour/labour-settings.css");
  const rule = /\.tsp-row input\[type="checkbox"\]\s*\{([^}]*)\}/.exec(css);
  assert.ok(rule, "checkbox rule with (0,2,1) specificity");
  const body = rule[1] ?? "";
  assert.match(body, /width:\s*auto/);
  assert.match(body, /flex:\s*none/);
});

test("Export N entries stays one run of words inside the flex button", () => {
  // The primary button is a flex box with a gap; bare text nodes around the
  // mono count would each become a spaced flex item ("Export  0  entries").
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  const label = /function PrimaryLabel[\s\S]*?\n}\n/.exec(tsx)?.[0] ?? "";
  assert.match(label, /return \(\s*<span>\s*\{label\.slice\(0, at\)\}/);
});

test("Enter in the People search never submits the export form", () => {
  // The search sits inside the export <form>; a bare Enter in a text input
  // submits it implicitly, so the search must swallow Enter itself.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  const search = /<input\s+ref=\{searchRef\}[\s\S]*?\/>/.exec(tsx)?.[0] ?? "";
  assert.ok(search, "the search input");
  assert.match(
    search,
    /onKeyDown=\{[\s\S]*?key === "Enter"[\s\S]*?preventDefault\(\)/,
  );
});

test("the closing People popover leaves the tab order as soon as it starts closing", () => {
  // During its 100ms exit the menu is still in the DOM; it must be inert so a
  // quick Tab from the field can't land in it and lose focus on unmount.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  const menu = /<div\s+ref=\{menuRef\}[\s\S]*?>/.exec(tsx)?.[0] ?? "";
  assert.ok(menu, "the menu element");
  assert.match(menu, /inert=\{menu === "closing"\}/);
});

test("a People load past two seconds hands the still skeleton over to the long-wait loader", () => {
  // DESIGN.md › Menu states › Loading people: a skeleton, then the long-wait
  // loader after 2s (motion spec: fades in 200ms over the still skeleton,
  // one Plate machine at a time, crossfading every 1.2s).
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  assert.match(tsx, /longWaitLeft/);
  const loading =
    /state === "loading" \? \([\s\S]*?\) : state === "failed"/.exec(tsx)?.[0] ??
    "";
  assert.match(loading, /<SkeletonLines/);
  assert.match(loading, /<LongWaitLoader/);
  const states = source("shell/States.tsx");
  assert.match(states, /export function LongWaitLoader/);
  for (const machine of ["Pump", "Motor", "Conveyor", "Panel"])
    assert.match(states, new RegExp(`plateScenes\\.machine${machine}`));
  const css = source("states.css");
  assert.match(css, /\.state-long-wait\s*\{[^}]*animation:[^}]*200ms/);
  assert.match(css, /1200ms|4800ms/);
});

test("People's long wait is worked out from the live ask, never kept in step by hand", () => {
  // The dialog holds one value per ask (new each time a count starts) and the
  // time its request was sent for that ask; the picker reads sentAt(ask, sent).
  // Nothing clears a stored start time, so no path can leave a stale one.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  assert.doesNotMatch(tsx, /setAskedAt/);
  assert.match(tsx, /useMemo\(\s*\(\) => \(asking \? newAsk\(key\) : null\)/);
  const request =
    /if \(!ask\) return;[\s\S]*?RECOUNT_DELAY_MS\)/.exec(tsx)?.[0] ?? "";
  const [beforeSend, afterSend] = request.split("setTimeout(");
  assert.doesNotMatch(beforeSend ?? "", /Date\.now\(\)/);
  assert.match(
    afterSend ?? "",
    /setSent\(\{ ask, at: Date\.now\(\) \}\);\s*void api\s*\.timeSheetPeople/,
  );
  assert.doesNotMatch(request, /setSent\(null\)/);
  assert.match(tsx, /askedAt: sentAt\(ask, sent\)/);
  assert.match(tsx, /useLongWait\(state === "loading" \? askedAt : null\)/);
});

test("the long-wait loader shows its machine under the still Hum tag; Reduce Motion keeps one machine, still", () => {
  // BRAND.md › Signature moments › Long-wait loader, and Reduced motion.
  const states = source("shell/States.tsx");
  const loader =
    /export function LongWaitLoader[\s\S]*?\n}\n/.exec(states)?.[0] ?? "";
  assert.match(states, /import \{ HumMark \} from "\.\/HumMark\.tsx"/);
  assert.ok(
    loader.indexOf("<HumMark") >= 0 &&
      loader.indexOf("<HumMark") < loader.indexOf("state-machine"),
    "the tag sits above the machines",
  );
  const css = source("states.css");
  const tag = /\.state-long-wait \.hum-mark\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.ok(tag, "the tag has its own rule");
  assert.doesNotMatch(tag, /animation|transition/, "the tag holds still");
  assert.match(css, /\.state-machine\s*\{[^}]*grid-area:\s*2 \/ 1/);
  const reduced =
    /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(
      css,
    )?.[1] ?? "";
  assert.match(reduced, /\.state-machine\s*\{\s*animation: none;/);
  // The tag is the loader's first child, so the still machine is chosen as
  // the first machine, not the first child.
  assert.doesNotMatch(reduced, /\.state-machine:first-child/);
  assert.match(
    reduced,
    /\.state-machine:not\(\.state-machine ~ \.state-machine\)\s*\{\s*opacity: 1;/,
  );
});

test("the long-wait loader is a plate with its own ground, tall enough for tag and machine (#795)", () => {
  // Motion spec L71/L170: the loader plate fades in *over* the still skeleton.
  // A plate has its own ground, so no bar shows through or beside it, and the
  // box holds tag + gap + machine (24 + 8 + 52) with --space-md above and below.
  const css = source("states.css");
  const plate = /\.state-long-wait\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(plate, /position:\s*absolute/);
  assert.match(plate, /inset:\s*0/);
  // Both hosts (the wide-web menu `.audit-menu` and the phone view
  // `.tsp-view`) paint --bg-sheet; the plate must match its host.
  assert.match(plate, /background:\s*var\(--bg-sheet\)/);
  assert.match(
    source("audit.css"),
    /\.audit-menu\s*\{[^}]*background:\s*var\(--bg-sheet\)/,
  );
  const labour = source("labour/labour-settings.css");
  assert.match(labour, /\.tsp-view\s*\{[^}]*background:\s*var\(--bg-sheet\)/);
  const minHeight = String.raw`min-height:\s*calc\(24px \+ 8px \+ 52px \+ 2 \* var\(--space-md\)\)`;
  assert.match(plate, new RegExp(minHeight));
  assert.match(plate, /padding-block:\s*var\(--space-md\)/);
  // The host grows to hold the plate, so it can't spill under the footer.
  const host = /\.tsp-loading\s*\{([^}]*)\}/.exec(labour)?.[1] ?? "";
  assert.match(host, /position:\s*relative/);
  assert.match(host, new RegExp(minHeight));
});

test("in dark the long-wait loader shows the still tag only, until the dark Plate art is re-exported (#795)", () => {
  // The -dark machines carry the old Enamel seam (#252044), not the #14161C
  // sheet's; DESIGN.md says they must be re-exported before they ship. Same
  // stopgap as the dark empty state: no machine in dark, either way of asking.
  const css = source("states.css");
  assert.match(
    css,
    /\[data-theme="dark"\] \.state-machine\s*\{\s*display: none;/,
  );
  const scheme =
    /@media \(prefers-color-scheme: dark\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ??
    "";
  assert.match(
    scheme,
    /:root:not\(\[data-theme="light"\]\) \.state-machine\s*\{\s*display: none;/,
  );
  // No rule ever shows a dark machine image.
  assert.doesNotMatch(css, /\.is-dark\s*\{\s*display: block/);
});

test("the export live region speaks the first Counting entries… when the dialog opens", () => {
  // The region starts empty, so its first row must be compared with nothing
  // said yet, not with the row it is about to say.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  assert.doesNotMatch(tsx, /lastSpoken = useRef\(state\.spoken\)/);
  assert.match(tsx, /lastSpoken = useRef\(""\)/);
});
