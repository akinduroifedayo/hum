import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  AutomationRule,
  AutomationRuleChoices,
  AutomationRulesView,
} from "@hum/session";
import { act, createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useRuleAccess } from "../src/automation-rules/rule-access.ts";
import type { AutomationRulesApi } from "../src/automation-rules-api.ts";
import {
  draftOfRule,
  plainRule,
  type RuleDraft,
} from "../src/automation-rules-model.ts";
import type { mount } from "./client-root.ts";
import {
  button,
  mount as drive,
  elements,
  unmountAll,
} from "./drive-component.ts";

const { RuleEditor } = await import("../src/automation-rules/RuleEditor.tsx");
const { useRulePreview } = await import(
  "../src/automation-rules/RulePreview.tsx"
);
/** Its small stand-in for a page comes last: React Aria wants a whole one or none. */
const mounted: typeof mount = async (component) =>
  (await import("./client-root.ts")).mount(component);

/**
 * A rule open on its page when the person loses the role (DESIGN.md, Automation
 * rules: "A page that is open turns to plain values"; Forms: "Unsaved words can
 * still be copied").
 */

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CHOICES: AutomationRuleChoices = {
  sub_type: [],
  asset: [],
  asset_type: [],
  location: [],
  crew: [],
  shift: [],
  raised_by: [],
  person: [],
  lead: [],
  checklist_template: [],
  meter: [],
  part: [],
  webhook: [],
};
const RULE: AutomationRule = {
  id: id(9),
  version: 3,
  name: "Hot bearing",
  event: "meter_reading_confirmed",
  conditions: [
    {
      kind: "reading",
      value: { meter_id: id(5), is: "over", limit: 90.5, unit: "°C" },
    },
  ],
  actions: [
    {
      kind: "raise_work_order",
      title: "Check the bearing",
      work_type: "corrective",
      urgency: "high",
    },
    { kind: "notify", people: [], roles: ["Supervisor"], crews: [id(2)] },
  ],
  author: { id: id(3), name: "Priya Sample" },
  state: { kind: "on" } as AutomationRule["state"],
  needs_preview: false,
  refs: [
    {
      kind: "meter",
      id: id(5),
      code: "M-1",
      name: "Bearing temperature",
      gone: false,
    },
    { kind: "crew", id: id(2), code: null, name: "Crew B", gone: false },
  ],
  runs: { week: 0, last: null },
};

test("every value of a rule reads as words, with what isn't finished as it was typed", () => {
  assert.deepEqual(plainRule(draftOfRule(RULE)), [
    { label: "Rule name", values: ["Hot bearing"] },
    { label: "When", values: ["A meter reading is confirmed"] },
    {
      label: "If all of these match",
      values: ["Reading: Bearing temperature on M-1 is over 90.5 °C"],
    },
    {
      label: "Then",
      values: [
        "Raise a work order: Check the bearing, Corrective, High",
        "Tell people: Crew B, every Supervisor",
      ],
    },
  ]);
  const started: RuleDraft = {
    ...draftOfRule(null),
    name: " Half a rule",
    event: "work_order_created",
    conditions: [
      { key: "a", kind: "title_words", value: "seal leak", name: "" },
      {
        key: "b",
        kind: "reading",
        value: "",
        name: "",
        reading: { of: null, is: "under", limit: "90." },
      },
      { key: "c", kind: "", value: "", name: "" },
    ],
    raise: { title: "Look at the seal", work_type: "", urgency: "" },
    fill: {
      fill_lead: { id: "", name: "" },
      fill_crew: { id: id(2), name: "Crew B" },
      fill_sub_type: { id: "", name: "" },
    },
  };
  assert.deepEqual(plainRule(started), [
    { label: "Rule name", values: [" Half a rule"] },
    { label: "When", values: ["Work order created"] },
    {
      label: "If all of these match",
      values: ["Words in the title: seal leak", "Reading: is under 90."],
    },
    {
      label: "Then",
      values: [
        "Fill in the lead, crew or sub-type: Crew B",
        "Raise a work order: Look at the seal",
      ],
    },
  ]);
  assert.deepEqual(
    plainRule(draftOfRule(null)).map(({ values }) => values),
    [["—"], ["—"], ["Every time this happens at this site"], ["—"]],
  );
});

const noCall = () => assert.fail("nothing may be sent");
const API = Object.fromEntries(
  ["list", "add", "edit", "preview", "switchOn", "pause", "reorder"].map(
    (name) => [name, noCall],
  ),
) as unknown as AutomationRulesApi;
const editorProps = (mayBuild: boolean) => ({
  mayBuild,
  rule: RULE,
  rules: [RULE],
  title: RULE.name,
  choices: CHOICES,
  site: { id: id(1), name: "Example Plant", time_zone: "America/Chicago" },
  admin: false,
  online: true,
  api: API,
  ask: noCall,
  reload: noCall,
  notify: noCall,
  onRule: noCall,
  onDirty: () => {},
  onRefusal: noCall,
  onLeave: noCall,
  onDone: noCall,
});
const editor = (mayBuild: boolean) =>
  renderToStaticMarkup(createElement(RuleEditor, editorProps(mayBuild)));

function openEditor() {
  const note = "Your changes weren’t saved. You can still copy them from here.";
  const rule: AutomationRule = {
    ...RULE,
    event: "work_order_created",
    conditions: [],
    actions: [{ kind: "fill_crew", value: id(2) }],
  };
  let dirty = false;
  const props = (mayBuild: boolean, current = rule) => ({
    ...editorProps(mayBuild),
    online: false,
    rule: current,
    rules: [{ ...rule, id: id(8), name: "Earlier" }, current],
    onDirty: (value: boolean) => {
      dirty = value;
    },
  });
  let current = props(true);
  const page = drive(() => RuleEditor(current), {});
  const show = (mayBuild: boolean, saved = rule) => {
    current = props(mayBuild, saved);
    page.update({});
  };
  const has = (text: string) =>
    elements(page.tree()).some((e) => e.props.children === text);
  const input = () =>
    elements(page.tree()).find(
      (e) => e.type === "input" && e.props.value !== undefined,
    )?.props ?? assert.fail("no name");
  return {
    page,
    show,
    rule,
    input,
    has,
    note: () => has(note),
    dirty: () => dirty,
  };
}

test("only unsaved edits leave words to copy after losing the role", (t) => {
  t.after(unmountAll);
  const { show, rule, input, has, note, dirty } = openEditor();
  input().onChange({ target: { value: "Check the seal" } });
  assert.equal(note(), false);
  show(false);
  assert.ok(note());
  assert.ok(has("Check the seal"));
  show(true);
  assert.equal(input().value, "Check the seal");
  assert.equal(note(), false);
  show(false, { ...rule, name: "Check the seal", version: 4 });
  assert.equal(note(), false, "saved");
  assert.equal(dirty(), false);
});

test("moving alone guards leaving but leaves no words to copy", (t) => {
  t.after(unmountAll);
  const { page, show, note, dirty } = openEditor();
  show(false);
  assert.equal(note(), false, "unchanged");
  show(true);
  Object.assign(document, { getElementById: () => null });
  button(page.tree(), "Move up").props.onClick();
  show(false);
  assert.equal(note(), false, "only moved");
  assert.equal(dirty(), true);
});

test("without the role the page has the rule in plain words, who can change it, and only a way out", () => {
  assert.match(editor(true), /<input/);
  const html = editor(false);
  assert.doesNotMatch(html, /<input|<select|<textarea|<form|combobox/);
  assert.deepEqual(
    [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((m) => m[1]),
    ["Close"],
  );
  for (const words of [
    "You can’t build rules here",
    "A Planner, a Manager or an Admin at Example Plant builds and changes automation rules.",
    "Bearing temperature on M-1 is over 90.5 °C",
    "Check the bearing",
  ])
    assert.ok(html.includes(words), words);
});

test("a preview refused for the role says so, and none is asked for after it", async () => {
  const refusals: unknown[] = [];
  let asked = 0;
  let mayBuild = true;
  const api = {
    ...API,
    preview: async () => {
      asked += 1;
      return { ok: false as const, error: { error: "role_refused" as const } };
    },
  } as unknown as AutomationRulesApi;
  const ask = {
    event: RULE.event,
    conditions: RULE.conditions,
    actions: RULE.actions,
  };
  function Probe() {
    useRulePreview({
      api,
      site: id(1),
      ask: mayBuild ? ask : null,
      waiting: false,
      onRefusal: (refusal) => {
        refusals.push(refusal);
        mayBuild = false;
      },
    });
    return null;
  }
  const root = await mounted(Probe);
  await act(async () => root.render(createElement(Probe)));
  assert.deepEqual(refusals, [{ error: "role_refused" }]);
  assert.equal(asked, 1);
  await act(async () => root.unmount());
});

test("the role is lost by a refusal, a list without choices or the app's own access, and comes back with it", async () => {
  let builds = true;
  let told = 0;
  let access: ReturnType<typeof useRuleAccess> | undefined;
  function Probe() {
    access = useRuleAccess(builds, () => {
      told += 1;
    });
    return null;
  }
  const root = await mounted(Probe);
  const again = () => act(async () => root.render(createElement(Probe)));
  const now = () => access ?? assert.fail();
  const listed = (choices?: AutomationRuleChoices) =>
    ({ rules: [], ...(choices && { choices }) }) as AutomationRulesView;
  assert.equal(now().mayBuild, true);

  // Anything else that goes wrong leaves it alone.
  for (const error of ["no_connection", "preview_needed"] as const)
    await act(async () => now().refusal({ error }));
  assert.deepEqual([now().mayBuild, told], [true, 0]);

  // A save, a switch-on or a preview says no, and then the app hears.
  await act(async () => now().refusal({ error: "role_refused" }));
  assert.deepEqual([now().mayBuild, told], [false, 1]);
  builds = false;
  await again();
  assert.equal(now().mayBuild, false);
  builds = true;
  await again();
  assert.equal(now().mayBuild, true, "the role is back");

  await act(async () => now().listed(listed()));
  assert.deepEqual([now().mayBuild, told], [false, 2]);
  await act(async () => now().listed(listed(CHOICES)));
  assert.equal(now().mayBuild, true);

  builds = false;
  await again();
  assert.deepEqual([now().mayBuild, told], [false, 2]);
  // A sign-in that ended is the app's to deal with.
  builds = true;
  await again();
  await act(async () => now().refusal({ error: "server_error", status: 401 }));
  assert.deepEqual([now().mayBuild, told], [true, 3]);
  await act(async () => root.unmount());
});
