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

test("People's long wait runs from the count's request, not from the picker opening", () => {
  // Opening People 2.5s into an unanswered count shows the loader at once:
  // the dialog stamps when its request began and the picker reads that stamp.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  assert.doesNotMatch(tsx, /useAfter\(state === "loading"/);
  const request =
    /if \(!asking\) return;[\s\S]*?RECOUNT_DELAY_MS\)/.exec(tsx)?.[0] ?? "";
  // The clock starts when the request is sent, after the 300ms recount
  // debounce, and a stamp left from an earlier ask of the same Period is
  // cleared at once so it can't show the loader early.
  const [beforeSend, afterSend] = request.split("setTimeout(");
  assert.match(beforeSend ?? "", /setAskedAt\(null\)/);
  assert.doesNotMatch(beforeSend ?? "", /Date\.now\(\)/);
  assert.match(
    afterSend ?? "",
    /setAskedAt\(\{ key, at: Date\.now\(\) \}\);\s*void api\s*\.timeSheetPeople/,
  );
  assert.match(tsx, /askedAt: askedAt\?\.key === key \? askedAt\.at : null/);
  assert.match(tsx, /useLongWait\(state === "loading" \? askedAt : null\)/);
});

test("a count that stops asking takes its start time with it, so offline→online or clear→restore on the same Period never shows the loader early", () => {
  // Going offline or clearing a date ends the request (asking turns false);
  // restoring the same Period must start a fresh 2s from the new send, not
  // reuse the aborted request's stamp for even one render.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  const cleanup =
    /return \(\) => \{\s*clearTimeout\(wait\);[\s\S]*?\};/.exec(tsx)?.[0] ?? "";
  assert.match(cleanup, /controller\.abort\(\);/);
  assert.match(cleanup, /setAskedAt\(null\);/);
  const effect =
    /if \(!asking\) return;[\s\S]*?\}, \[asking, key/.exec(tsx)?.[0] ?? "";
  assert.ok(
    effect.includes(cleanup),
    "the cleanup belongs to the request effect",
  );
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

test("the export live region speaks the first Counting entries… when the dialog opens", () => {
  // The region starts empty, so its first row must be compared with nothing
  // said yet, not with the row it is about to say.
  const tsx = source("labour/TimeSheetExportDialog.tsx");
  assert.doesNotMatch(tsx, /lastSpoken = useRef\(state\.spoken\)/);
  assert.match(tsx, /lastSpoken = useRef\(""\)/);
});
