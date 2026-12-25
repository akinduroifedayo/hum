import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { afterEach, describe, it } from "node:test";
import { siteToday } from "@hum/session";
import { contrastRatio, contrastThreshold, resolvedColors } from "@hum/tokens";
import {
  createElement,
  Fragment,
  type FunctionComponent,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  Select as AriaSelect,
  Calendar,
  DateInput,
  DatePicker,
  Group,
  ListBox,
  Popover,
} from "react-aria-components";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { keepNumbersFromWheel } from "../src/number-wheel.ts";
import {
  dayProblem,
  isBetween,
  joinDateTime,
  readDay,
  splitDateTime,
  typedDay,
  typedFrom,
} from "../src/ui/date-value.ts";
import { chosenChoice, readChoices } from "../src/ui/select-options.ts";
import { cssRules } from "./css-rules.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  type Props,
  unmountAll,
} from "./drive-component.ts";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@hum/web-jsx/jsx-runtime")
      return next(
        new URL("../src/jsx/jsx-runtime.ts", import.meta.url).href,
        context,
      );
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(
      readFileSync(new URL(url), "utf8"),
      {
        fileName: url,
        compilerOptions: {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
          jsx: ts.JsxEmit.ReactJSX,
          jsxImportSource: "@hum/web-jsx",
        },
      },
    );
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { Row } = await import("../src/asset-types/TypeDialogs.tsx");
const { DateField, Foot, Month } = await import("../src/ui/date-field.tsx");
const { CheckboxGlyph } = await import("../src/ui/checkbox-glyph.tsx");
const { FormCheck } = await import("../src/ui/form-check.tsx");
const { FieldProblem } = await import("../src/ui/hint-text.tsx");
const { labelWords } = await import("../src/ui/label.tsx");
const { NumberField } = await import("../src/ui/number-field.tsx");
const { RadioDot } = await import("../src/ui/radio.tsx");
const { Select, SelectItem } = await import("../src/ui/select.tsx");
const { Switch } = await import("../src/ui/switch.tsx");
const { DateTimeField, TimeField } = await import("../src/ui/time-field.tsx");

/** Mounts one that listens to the window; `afterEach` puts all back. */
const mountInPage: typeof mount = (...given) => {
  Object.assign(globalThis, {
    window: { addEventListener() {}, removeEventListener() {} },
  });
  return mount(...given);
};
afterEach(() => {
  unmountAll();
  for (const name of ["window", "Node", "Element", "getComputedStyle"])
    Reflect.deleteProperty(globalThis, name);
});

/** A part of a page as far as its words go. A string is its own text. */
type Part = {
  localName?: string;
  display?: string;
  visibility?: string;
  role?: string;
  ariaHidden?: string;
  ariaLabel?: string;
  parts?: readonly (Part | string)[];
};
class Page {
  nodeType = 1;
  nodeValue: string | null = null;
  localName = "span";
  childNodes: unknown[] = [];
}
function openPage() {
  Object.assign(globalThis, {
    Node: { TEXT_NODE: 3 },
    Element: Page,
    getComputedStyle: (node: Part) => ({
      display: node.display ?? "inline",
      visibility: node.visibility ?? "visible",
    }),
  });
}
/** What a label holds: its field stands where `[]` does. */
type Label = (Part | string | [])[];
function labelsOf(...labels: Label[]) {
  openPage();
  const field = Object.assign(new Page(), {
    localName: "button",
    display: "inline-block",
  });
  field.childNodes = [{ nodeType: 3, nodeValue: "Dallas Plant 02" }];
  const node = (part: Part | string | []): unknown => {
    if (typeof part === "string") return { nodeType: 3, nodeValue: part };
    if (Array.isArray(part)) return field;
    const { parts = [], ...own } = part;
    return Object.assign(new Page(), own, { childNodes: parts.map(node) });
  };
  return Object.assign(field, {
    labels: labels.map((parts) =>
      Object.assign(new Page(), {
        display: "block",
        childNodes: parts.map(node),
      }),
    ),
  }) as unknown as HTMLButtonElement;
}

/** Drawn markup as a page, with what a browser knows of names and labels. */
type Tag = Page & Omit<Part, "parts"> & { id?: string; labels?: Tag[] };
function pageOf(html: string) {
  openPage();
  const all: Tag[] = [];
  const open: Tag[] = [Object.assign(new Page(), { localName: "body" })];
  const labels: { tag: Tag; points?: string }[] = [];
  for (const [, end, name, given = "", shut, text] of html.matchAll(
    /<(\/?)(\w+)((?:\s[^\s=>]+="[^"]*")*)(\/?)>|([^<]+)/g,
  )) {
    const around = open.at(-1) as Tag;
    if (text) around.childNodes.push({ nodeType: 3, nodeValue: text });
    else if (end) open.pop();
    else {
      const set = (key: string) =>
        given.match(new RegExp(`\\s${key}="([^"]*)"`))?.[1];
      const tag: Tag = Object.assign(new Page(), {
        localName: name as string,
        id: set("id"),
        role: set("role"),
        ariaLabel: set("aria-label"),
        ariaHidden: set("aria-hidden"),
        matches: () => false,
      });
      around.childNodes.push(tag);
      all.push(tag);
      if (name === "label") labels.push({ tag, points: set("for") });
      tag.labels = labels
        .filter(({ tag: label, points }) =>
          points ? points === tag.id : open.includes(label),
        )
        .map((label) => label.tag);
      if (!shut) open.push(tag);
    }
  }
  assert.equal(open.length, 1, "every tag drawn is closed");
  return all;
}

/** Runs with the browser in a zone, whatever zone the site is in. */
function inZone<T>(zone: string, run: () => T): T {
  const was = process.env.TZ;
  try {
    process.env.TZ = zone;
    return run();
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
}
const ZONES = [
  "America/Chicago",
  "America/Santiago",
  "Asia/Kolkata",
  "Europe/London",
  "Pacific/Kiritimati",
  "Pacific/Pago_Pago",
  "UTC",
];
/** Month ends, leap days, and days on which a clock skips or repeats an hour. */
const DAYS = {
  "2026-01-31": "Sat",
  "2026-03-08": "Sun",
  "2026-03-29": "Sun",
  "2026-09-06": "Sun",
  "2026-10-25": "Sun",
  "2026-11-01": "Sun",
  "2026-12-31": "Thu",
  "2027-02-28": "Sun",
  "2028-02-29": "Tue",
  "1900-01-01": "Mon",
  "9999-12-31": "Fri",
};
const nothing = () => {};
const wordsOf = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/[\u200e\u2066-\u2069]/g, "")
    .trim();

const parts = (year?: number, month?: number, day?: number) =>
  Object.entries({ year, month, day }).map(([type, value]) => ({
    type,
    text: "",
    value,
    isPlaceholder: value === undefined,
  }));

describe("a date field's value", () => {
  it("is the same day in every zone, at month ends and clock changes", () => {
    for (const zone of ZONES)
      inZone(zone, () => {
        for (const [day, weekday] of Object.entries(DAYS)) {
          const [year, month, date] = day.split("-").map(Number);
          assert.deepEqual(
            typedDay(parts(year, month, date)),
            { kind: "full", day },
            zone,
          );
          assert.equal(typedFrom(day).day, day, zone);
          assert.equal(
            wordsOf(
              renderToStaticMarkup(
                createElement(DateField, {
                  "aria-label": "Due date",
                  value: day,
                  onChange: nothing,
                }),
              ),
            ),
            `${day.slice(5, 7)}/${day.slice(8)}/${year}${weekday}`,
            `${day} in ${zone}`,
          );
        }
      });
  });

  it("is empty until the whole day is typed, as a native one is", () => {
    assert.deepEqual(typedDay(parts()), { kind: "empty", day: "" });
    for (const half of [
      parts(2026),
      parts(undefined, 8, 19),
      parts(2026, 8),
      parts(202, 8, 19), // a year still being typed
      parts(2026, 2, 30),
      parts(2026, 2, 29),
    ])
      assert.deepEqual(typedDay(half), { kind: "part", day: "" });
  });

  it("reads nothing but a day", () => {
    for (const wrong of [
      "",
      null,
      undefined,
      "2026-02-30",
      "2027-02-29",
      "2026-8-9",
      "0999-01-01",
      "2026-08-19T10:00",
      "soon",
    ])
      assert.equal(readDay(wrong), null, String(wrong));
  });

  it("says what is wrong with it, and nothing before it is", () => {
    const today = "2026-12-23";
    const say = (value: string, more = {}) =>
      dayProblem({
        typed: typedFrom(value),
        isRequired: false,
        today,
        ...more,
      });
    assert.equal(say(""), null);
    assert.equal(say("", { isRequired: true }), "Choose a date");
    assert.equal(
      dayProblem({
        typed: typedDay(parts(2026)),
        isRequired: false,
        today,
      }),
      "Enter the full date",
    );
    const limits = { min: "2026-12-23", max: "2027-01-31" };
    assert.equal(say("2026-12-22", limits), "Choose 23 Dec or later");
    assert.equal(say("2026-12-23", limits), null);
    assert.equal(say("2027-01-31", limits), null);
    // The year, when it isn't this one.
    assert.equal(say("2027-02-01", limits), "Choose 31 Jan 2027 or earlier");
  });

  it("fills the days between two dates, ends included", () => {
    const days = ["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"];
    const lit = (from?: string, to?: string) =>
      days.filter((day) => isBetween(day, from, to));
    assert.deepEqual(lit("2026-02-28", "2026-03-01"), days.slice(1, 3));
    assert.deepEqual(lit("2026-02-28", ""), []);
    assert.deepEqual(lit("2026-03-01", "2026-02-28"), []);
  });
});

describe("the calendar", () => {
  const month = (props: { today: string; value?: string }) =>
    renderToStaticMarkup(
      createElement(
        Calendar,
        {
          "aria-label": "Due date",
          defaultFocusedValue: readDay(props.today),
          value: readDay(props.value),
        } as Parameters<typeof Calendar>[0],
        createElement(Month, props),
      ),
    );
  const labels = (html: string) =>
    [...html.matchAll(/aria-label="([^"]*\d{4}[^"]*)"/g)].map(
      ([, said]) => said,
    );

  it("marks the site's own day, not the browser's", () => {
    // 02:30 on 1 March in London is still 28 February in Dallas.
    const now = new Date("2027-03-01T02:30:00Z");
    for (const zone of ZONES)
      inZone(zone, () => {
        const today = siteToday(now, "America/Chicago");
        const said = labels(month({ today })).filter((name) =>
          /today/i.test(name ?? ""),
        );
        assert.equal(today, "2027-02-28");
        assert.equal(said.length, 1, zone);
        assert.match(said[0] ?? "", /Sunday, February 28, 2027/, zone);
      });
  });

  it("says the chosen day", () => {
    const html = month({ today: "2026-08-12", value: "2026-08-19" });
    assert.deepEqual(
      labels(html).filter((name) => /chosen/i.test(name ?? "")),
      ["Wednesday, August 19, 2026, chosen"],
    );
  });

  it("offers Today and Clear only where they can be used", () => {
    const foot = (props: Parameters<typeof Foot>[0]) =>
      wordsOf(renderToStaticMarkup(createElement(Foot, props)));
    assert.equal(foot({ onToday: nothing, onClear: nothing }), "TodayClear");
    assert.equal(foot({ onToday: nothing }), "Today");
    assert.equal(foot({}), "");
  });
});

describe("a date field whose caller keeps its own value", () => {
  const field = (value: string) => {
    const asked: string[] = [];
    const around = mountInPage(DateField as Drawn["type"], {
      value,
      onChange: (event: { target: { value: string } }) =>
        asked.push(event.target.value),
    });
    const inner = elements(around.tree())[1] as Drawn;
    const { tree, update } = mountInPage(inner.type, inner.props);
    const picker = () =>
      elements(tree()).find(
        ({ type }) => (type as unknown) === DatePicker,
      ) as Drawn;
    const parts = () =>
      elements(tree())
        .find(({ type }) => (type as unknown) === DateInput)
        ?.props.render({}).props as Props;
    return {
      asked,
      type: (day: string, kind = "full") => {
        picker().props.onChange(readDay(day));
        parts().report({ kind, day });
      },
      shown: () => String(picker().props.value),
      give: (value: string) => update({ ...inner.props, value }),
    };
  };

  it("shows that value again", () => {
    const { asked, type, shown } = field("2026-03-08");
    type("2026-04-01");
    assert.deepEqual(asked, ["2026-04-01"]);
    assert.equal(shown(), "2026-03-08");
  });

  it("leaves a half-typed date alone until a new day comes", () => {
    const { asked, type, shown, give } = field("2026-03-08");
    type("", "part");
    assert.deepEqual(asked, [""]);
    assert.equal(shown(), "null");
    give("");
    assert.equal(shown(), "null");
    give("2026-05-02");
    assert.equal(shown(), "2026-05-02");
  });
});

describe("a date field paired with its mark on a photo", () => {
  it("says when the pointer or focus comes to it, and when it leaves", () => {
    const seen: string[] = [];
    const around = mountInPage(DateField as Drawn["type"], {
      value: "2026-03-08",
      onChange: nothing,
      onFocus: () => seen.push("focus"),
      onBlur: () => seen.push("blur"),
      onMouseEnter: () => seen.push("over"),
      onMouseLeave: () => seen.push("out"),
    });
    const inner = elements(around.tree())[1] as Drawn;
    const picker = elements(mountInPage(inner.type, inner.props).tree()).find(
      ({ type }) => (type as unknown) === DatePicker,
    );
    const root = picker?.props.render({
      onFocus: () => seen.push("the library's own"),
    }).props as Props;
    root.onMouseEnter();
    root.onFocus({});
    root.onBlur({ relatedTarget: null });
    root.onMouseLeave();
    assert.deepEqual(seen, [
      "over",
      "the library's own",
      "focus",
      "blur",
      "out",
    ]);
  });
});

describe("a date field that is left with a wrong day in it", () => {
  /** What it shows, and whether its form was told, after focus went here. */
  const leftFor = (next: { role: string | null } | null) => {
    let told = 0;
    const around = mountInPage(DateField as Drawn["type"], {
      value: "2026-03-08",
      min: "2026-04-01",
      onChange: nothing,
      onBlur: () => {
        told += 1;
      },
    });
    const inner = elements(around.tree())[1] as Drawn;
    const { tree } = mountInPage(inner.type, inner.props);
    const picker = () =>
      elements(tree()).find(
        ({ type }) => (type as unknown) === DatePicker,
      ) as Drawn;
    assert.equal(picker().props.isInvalid, false);
    picker()
      .props.render({})
      .props.onBlur({
        relatedTarget: next && {
          tagName: "BUTTON",
          getAttribute: () => next.role,
        },
        currentTarget: { contains: () => false },
      });
    return { told, says: picker().props.isInvalid };
  };

  it("says so, but not to a button that was pressed", () => {
    assert.deepEqual(leftFor(null), { told: 1, says: true });
    assert.deepEqual(leftFor({ role: "combobox" }), { told: 1, says: true });
    assert.deepEqual(leftFor({ role: null }), { told: 1, says: false });
  });
});

describe("a date and a time in one row", () => {
  it("is left only once focus is out of both halves", () => {
    const time = {};
    let left = 0;
    const { tree } = mount(
      DateTimeField as Drawn["type"],
      {
        value: "2026-03-08T02:30",
        onChange: nothing,
        onBlur: () => {
          left += 1;
        },
      },
      ({ type }) =>
        type === "span" ? { contains: (node: unknown) => node === time } : null,
    );
    for (const half of ["DateField", "TimeField"]) {
      left = 0;
      one(tree(), half).props.onBlur({ relatedTarget: time });
      assert.equal(left, 0, half);
      one(tree(), half).props.onBlur({ relatedTarget: null });
      assert.equal(left, 1, half);
    }
  });

  it("keep the native value whole", () => {
    for (const value of ["2026-03-08T02:30", "2028-02-29T00:00"])
      assert.equal(joinDateTime(splitDateTime(value)), value);
    assert.equal(joinDateTime({ day: "2026-03-08", time: "" }), "");
    assert.equal(joinDateTime({ day: "", time: "02:30" }), "");
    assert.deepEqual(splitDateTime(""), { day: "", time: "" });
  });

  it("shows both halves, in every zone", () => {
    for (const zone of ZONES) {
      const html = inZone(zone, () =>
        renderToStaticMarkup(
          createElement(DateTimeField, {
            "aria-label": "Stopped at",
            value: "2026-03-08T02:30",
            onChange: nothing,
          }),
        ),
      );
      assert.match(wordsOf(html), /^03\/08\/2026Sun/, zone);
      assert.match(html, /type="time"[^>]*value="02:30"/, zone);
      assert.match(html, /aria-label="Stopped at, time"/);
    }
  });

  it("goes back to the caller’s value when a change is not taken", () => {
    const was = "2026-03-08T02:30";
    const asked: string[] = [];
    const field = mount(DateTimeField as Drawn["type"], {
      value: was,
      onChange: (event: { target: { value: string } }) =>
        asked.push(event.target.value),
    });
    const halves = () => [
      one(field.tree(), "DateField").props.value,
      one(field.tree(), "TimeField").props.value,
    ];
    one(field.tree(), "DateField").props.onChange({
      target: { value: "2026-04-01" },
    });
    assert.deepEqual(asked, ["2026-04-01T02:30"]);
    assert.deepEqual(halves(), ["2026-03-08", "02:30"]);
    // One half on its way out stays as typed: the caller has no form for it.
    one(field.tree(), "TimeField").props.onChange({ target: { value: "" } });
    assert.deepEqual(asked.slice(1), [""]);
    assert.deepEqual(halves(), ["2026-03-08", ""]);
  });

  /** What each half is called, once its label is read. */
  const names = (
    within: (field: (control?: Props) => ReactNode) => unknown,
  ) => {
    let props: Props = {};
    const page = pageOf(
      renderToStaticMarkup(
        within((control) => {
          props = { ...control, value: "2026-03-08T02:30", onChange: nothing };
          return createElement(DateTimeField as FunctionComponent, props);
        }) as ReactElement,
      ),
    );
    const [check, ...inputs] = page.filter(
      ({ localName }) => localName === "input",
    );
    const nodes: Record<string, unknown> = {
      span: page.find(({ localName }) => localName === "span"),
      DateField: check,
      FormCheck: check,
    };
    const group = page.find(({ role }) => role === "group");
    const nodeOf = (element: Drawn) =>
      (element.type as unknown) === Group
        ? group
        : (nodes[nameOf(element)] ?? null);

    const both = mountInPage(DateTimeField as Drawn["type"], props, nodeOf);
    const time = one(both.tree(), "TimeField").props["aria-label"];
    // The page has it too by the time the date half reads its label.
    for (const input of inputs) if (input.ariaLabel) input.ariaLabel = time;
    const around = mountInPage(
      DateField as Drawn["type"],
      one(both.tree(), "DateField").props,
    );
    const inner = elements(around.tree())[1] as Drawn;
    const date = mountInPage(inner.type, inner.props, nodeOf).tree();
    const picker = elements(date).find(
      ({ type }) => (type as unknown) === DatePicker,
    );
    const said = [picker?.props["aria-label"], time];
    unmountAll();
    return said;
  };

  it("calls each half by the label, inside it or beside it", () => {
    const said = ["Stopped at", "Stopped at, time"];
    assert.deepEqual(
      names((field) => createElement("label", null, "Stopped at", field())),
      said,
    );
    // As a form's row draws it: the meter change and the asset's downtime.
    assert.deepEqual(
      names((field) =>
        createElement(Row as FunctionComponent<Props>, {
          label: "Stopped at",
          help: "Leave it empty while it is stopped",
          error: "Choose a date",
          children: field,
        }),
      ),
      said,
    );
  });

  it("says an end that falls on the next day", () => {
    const end = (isNextDay: boolean) =>
      renderToStaticMarkup(
        createElement(TimeField, {
          value: "02:00",
          onChange: nothing,
          isNextDay,
          "aria-describedby": "help",
        }),
      );
    const [, note, words] =
      end(true).match(/<span id="([^"]+)"[^>]*>([^<]+)/) ?? [];
    assert.equal(words, "next day");
    assert.ok(end(true).includes(`aria-describedby="${note} help"`));
    assert.ok(end(false).includes('aria-describedby="help"'));
  });
});

describe("Select", () => {
  const option = (value: string | undefined, text: unknown, more = {}) =>
    createElement("option", { key: value, value, ...more }, text as string);
  const sites = [
    option("", "Choose a site", { disabled: true }),
    [option("d", ["Dallas", " ", "Plant 02"]), option("f", "Fort Worth")],
    createElement(
      "optgroup",
      { key: "closed", label: "Closed", disabled: true },
      createElement(Fragment, null, option(undefined, "Waco"), null, false),
    ),
  ];

  it("reads the options a native select is written with", () => {
    const { all, rows } = readChoices(sites);
    assert.deepEqual(
      all.map(({ index, value, text, isDisabled }) => [
        index,
        value,
        text,
        isDisabled,
      ]),
      [
        [0, "", "Choose a site", true],
        [1, "d", "Dallas Plant 02", false],
        [2, "f", "Fort Worth", false],
        [3, "Waco", "Waco", true],
      ],
    );
    assert.deepEqual(rows.at(-1), { label: "Closed", choices: [all[3]] });
    const Sites = () => option("d", "Dallas");
    assert.throws(() => readChoices(createElement(Sites)), /option/);
  });

  it("shows the option a native select would", () => {
    const { all } = readChoices(sites);
    assert.equal(chosenChoice(all, "f")?.text, "Fort Worth");
    assert.equal(chosenChoice(all, "")?.text, "Choose a site");
    // A value no option has: the first one that can be chosen.
    assert.equal(chosenChoice(all, "gone")?.text, "Dallas Plant 02");
    const numbers = readChoices([option("1", "One"), option("2", "Two")]);
    assert.equal(chosenChoice(numbers.all, 2)?.text, "Two");
  });

  const field = (props: Partial<Parameters<typeof Select>[0]>) =>
    renderToStaticMarkup(
      createElement(Select, {
        id: "site",
        value: "d",
        onChange: nothing,
        ...props,
        children: sites,
      }),
    );

  it("is one combobox with the caller's id, name and problem", () => {
    const html = field({
      "aria-invalid": true,
      "aria-describedby": "site-error",
      className: "co-select",
    });
    const [box = ""] = html.match(/<button\b[^>]*role="combobox"[^>]*>/) ?? [];
    assert.match(box, /id="site"/);
    assert.match(box, /aria-invalid="true"/);
    assert.match(box, /aria-describedby="site-error"/);
    assert.match(box, /aria-expanded="false"/);
    assert.match(box, /class="[^"]*co-select/);
    assert.match(html, /data-slot="field-value"[^>]*>Dallas Plant 02</);
  });

  it("holds a form only while a wanted choice is missing", () => {
    // React Aria also draws the parts in a `<template>`, outside any form.
    const live = (html: string): string => {
      const less = html.replace(
        /<template\b[^>]*>(?:(?!<\/?template\b)[\s\S])*<\/template>/g,
        "",
      );
      return less === html ? html : live(less);
    };
    const held = (html: string) => /<input[^>]*required/.test(live(html));
    assert.ok(held(field({ value: "", required: true })));
    assert.ok(!held(field({ value: "d", required: true })));
    assert.ok(!held(field({ value: "" })));
    assert.ok(!held(field({ value: "", required: true, disabled: true })));
  });

  /** What Select puts on the page, whatever React Aria adds beside it. */
  const onPage = (tree: unknown) =>
    elements(
      elements(tree)
        .find(({ type }) => (type as unknown) === AriaSelect)
        ?.props.render({ children: "React Aria’s own" }),
    );
  const isA = (part: unknown) => (element: Drawn) =>
    (element.type as unknown) === part;

  it("draws its list on the page, with every option", () => {
    const { tree } = mountInPage(Select as Drawn["type"], {
      value: "d",
      onChange: nothing,
      children: sites,
    });
    const list = onPage(tree()).find(isA(Popover));
    assert.ok(list);
    const rows = elements(list).flatMap(({ props }) => props.textValue ?? []);
    assert.deepEqual(
      rows,
      readChoices(sites).all.map(({ text }) => text),
    );
  });

  it("names its list as the field is named, until it has closed", () => {
    const listOf = (given: object, field: unknown) => {
      const { tree } = mountInPage(
        Select as Drawn["type"],
        { value: "d", onChange: nothing, children: sites, ...given },
        ({ type }) => (type === "button" ? field : null),
      );
      const drawn = onPage(tree()).find(({ props }) => props.fieldRef);
      assert.ok(drawn);
      const list = mount(drawn.type, {
        ...drawn.props,
        fieldRef: { current: field },
      });
      return () => {
        list.update({ ...drawn.props, fieldRef: { current: field } });
        const box = elements(list.tree()).find(isA(ListBox));
        return [box?.props["aria-label"], box?.props["aria-labelledby"]];
      };
    };
    const field = labelsOf(["Site", []]);
    assert.deepEqual(listOf({ "aria-label": "Plant" }, field)(), ["Plant", ""]);
    assert.deepEqual(listOf({ "aria-labelledby": "site" }, field)(), [
      undefined,
      "site",
    ]);
    const name = listOf({}, field);
    assert.deepEqual(name(), ["Site", ""]);
    // The field may leave its label while the list fades out.
    Object.assign(field, { labels: [] });
    assert.deepEqual(name(), ["Site", ""]);
  });

  it("keeps every row of a list that scrolls as tall as its words", () => {
    const row = SelectItem({ children: "Site" }) as unknown as Drawn;
    assert.match(row.props.className({}), /(^| )shrink-0( |$)/);
  });

  it("says what is missing on the field once its form is stopped", () => {
    const { tree } = mountInPage(Select as Drawn["type"], {
      value: "",
      required: true,
      onChange: nothing,
      children: sites,
    });
    const said = () =>
      onPage(tree()).filter(({ type }) => type === FieldProblem);
    assert.equal(said().length, 0);
    const check = onPage(tree()).find(({ type }) => type === FormCheck);
    check?.props.onBlocked();
    assert.equal(said().length, 1);
  });
});

describe("a number", () => {
  it("is said with its unit", () => {
    const box = (props: object) =>
      renderToStaticMarkup(
        createElement(NumberField, {
          "aria-label": "Every",
          value: 30,
          onChange: nothing,
          ...props,
        } as Parameters<typeof NumberField>[0]),
      );
    assert.match(box({ unit: "days" }), /<input[^>]*aria-label="Every days"/);
    assert.match(box({}), /<input[^>]*aria-label="Every"/);
  });

  it("is left alone by the wheel, which still scrolls the page", () => {
    let wheel = nothing;
    const on = { capture: false, passive: false };
    const page = {
      activeElement: null as unknown,
      addEventListener(_: string, run: () => void, how: typeof on) {
        wheel = run;
        Object.assign(on, how);
      },
    };
    keepNumbersFromWheel(page as unknown as Document);
    assert.deepEqual(on, { capture: true, passive: true });
    const left: string[] = [];
    const focus = (selector: string) => {
      page.activeElement = {
        matches: (asked: string) => asked === selector,
        blur: () => left.push(selector),
      };
      wheel();
    };
    wheel();
    focus("input");
    focus('input[type="number"]:hover');
    assert.deepEqual(left, ['input[type="number"]:hover']);
  });
});

describe("how a field looks", () => {
  const rules = cssRules(
    readFileSync(new URL("../src/primitives.css", import.meta.url), "utf8"),
  );
  const set = (selector: string, property: string, within?: string) =>
    rules
      .filter(
        (rule) =>
          rule.selectors.includes(selector) &&
          (within === undefined || rule.within.includes(within)),
      )
      .flatMap(({ declarations }) => declarations)
      .filter(([name]) => name === property)
      .at(-1)?.[1];
  const reads = (
    ink: string,
    paper: string,
    wanted: keyof typeof contrastThreshold,
  ) => {
    for (const scheme of ["light", "dark"] as const) {
      const colour = resolvedColors(scheme) as Record<string, string>;
      const [on = "", under = ""] = [ink, paper].map((name) => colour[name]);
      const ratio = contrastRatio(on, under, colour["bg-sheet"]);
      assert.ok(
        ratio >= contrastThreshold[wanted],
        `${ink} on ${paper}, ${scheme}: ${ratio.toFixed(2)}`,
      );
    }
  };

  it("has an error whose outline and words read", () => {
    assert.equal(
      set('.hum-input[aria-invalid="true"]', "border-color"),
      "var(--signal-redline-text)",
    );
    assert.equal(
      set(".hum-field-error", "color"),
      "var(--signal-redline-text)",
    );
    reads("signal-redline-text", "bg-sheet", "AA");
  });

  it("keeps the words of a Save that can't be pressed", () => {
    const save = '.hum-btn:disabled:not([aria-busy="true"])';
    assert.equal(set(save, "background-color"), "var(--bg-elevated)");
    assert.equal(set(save, "border-color"), "var(--border-strong)");
    assert.equal(set(save, "color"), "var(--text-secondary)");
    assert.equal(set(save, "opacity"), undefined);
    reads("text-secondary", "bg-elevated", "AA");
  });

  it("shows a shared document form is being sent", () => {
    for (const file of ["AddDocument", "DocumentDialog"]) {
      const source = readFileSync(
        new URL(`../src/documents/${file}.tsx`, import.meta.url),
        "utf8",
      );
      const [submit = ""] =
        source.match(/<button\s+type="submit"[\s\S]*?<\/button>/) ?? [];
      // Busy keeps the button filled, and its form's ticks from fading.
      assert.match(submit, /aria-busy=\{sending\}/, file);
      assert.match(submit, /disabled=\{[^}]*\bsending\}/, file);
    }
  });

  it("keeps a tick, a dot and a switch blue under the pointer", () => {
    const on = [
      createElement(CheckboxGlyph, {
        state: { isSelected: true, isIndeterminate: false },
      }),
      createElement(CheckboxGlyph, {
        state: { isSelected: false, isIndeterminate: true },
      }),
      createElement(RadioDot, { selected: true }),
      createElement(Switch, { defaultSelected: true, "aria-label": "Push" }),
    ].map((part) => renderToStaticMarkup(part));
    for (const markup of on) {
      const [drawn = ""] = markup.match(/class="[^"]*\bbg-link\b[^"]*"/) ?? [];
      // The filled button's own shades, over the blue. An opaque grey in
      // their place would make the control look switched off while held.
      assert.match(
        drawn,
        /hover\/\w+:shadow-\[[^\]]*--btn-primary-hover-overlay/,
      );
      assert.match(
        drawn,
        /press\/\w+:shadow-\[[^\]]*--btn-primary-press-overlay/,
      );
      assert.doesNotMatch(drawn, /--border-(hairline|strong)/);
    }
  });

  it("darkens nothing on hover", () => {
    for (const { selectors } of rules)
      for (const selector of selectors)
        assert.ok(
          !/\.hum-input(-group)?\b.*:hover/.test(selector),
          `${selector} changes a field on hover`,
        );
  });

  it("grows notes from three lines to eight", () => {
    const notes = "textarea.hum-input:not(.req-text)";
    const px = (property: string) =>
      Number.parseInt(set(notes, property) ?? "", 10);
    const around = 2 * px("padding-block") + 2;
    assert.equal(px("min-height") - around, 3 * px("line-height"));
    assert.equal(px("max-height") - around, 8 * px("line-height"));
    assert.equal(set(notes, "field-sizing"), "content");
  });

  it("splits a box of choices by lines and fills the chosen one", () => {
    assert.equal(
      set(".hum-choices", "border"),
      "1px solid var(--border-control)",
    );
    assert.equal(
      set(".hum-choices > :has(input:checked)", "background"),
      "var(--signal-focus-bg)",
    );
    reads("border-control", "bg-sheet", "AA-UI");
    for (const ink of ["text-primary", "text-secondary"])
      reads(ink, "signal-focus-bg", "AA");
    assert.match(
      set(".hum-choices.is-pair", "grid-template-columns") ?? "",
      /^repeat\(2,/,
    );
  });
});

describe("the words of a field's labels", () => {
  const words = (...labels: Label[]) => {
    const field = labelsOf(...labels);
    return labelWords(field, field);
  };

  it("are the label's own, never the field's value", () => {
    assert.equal(words(["Site", []]), "Site");
    assert.equal(words([[], " Send it"]), "Send it");
    assert.equal(words(["Site"], ["Plant"]), "Site Plant");
    assert.equal(words(), "");
  });

  it("leave out an error, a status and what nobody sees", () => {
    const says = { display: "block", parts: ["Choose a site"] };
    for (const hidden of [
      { ...says, role: "alert" },
      { ...says, role: "status" },
      { ...says, ariaHidden: "true" },
      { ...says, display: "none" },
      { ...says, visibility: "hidden" },
    ])
      assert.equal(words(["Site", [], hidden]), "Site");
  });

  it("leave out the name and value of another control", () => {
    for (const other of [
      { localName: "input", ariaLabel: "Site, time" },
      { localName: "select", parts: ["Days", "Weeks"] },
      { localName: "textarea", parts: ["Ask at the gate"] },
      { localName: "button", parts: ["Dallas Plant 02"] },
      { role: "group", ariaLabel: "Due date", parts: ["03/08/2026"] },
    ])
      assert.equal(words(["Site", [], other, " to visit"]), "Site to visit");
  });

  it("keep help and what only a screen reader gets, a space apart", () => {
    const help = { display: "block", parts: ["Where the work is"] };
    assert.equal(
      words([{ display: "block", parts: ["Site"] }, [], help]),
      "Site Where the work is",
    );
    assert.equal(
      words(["Site", { parts: ["s"] }, " ", { ariaLabel: "2 of 3" }]),
      "Sites 2 of 3",
    );
  });
});

describe("a key pressed in a list or a date", () => {
  const drawn = (part: unknown, props: Props) =>
    elements(
      mountInPage(part as Drawn["type"], { onChange() {}, ...props }).tree(),
    );
  const parts = {
    list: () => drawn(Select, { value: "a" }),
    date: () => {
      const [, inner] = drawn(DateField, { value: "", today: "2026-12-24" });
      return drawn(inner?.type, inner?.props ?? {});
    },
  };
  for (const [name, part] of Object.entries(parts))
    it(`stays in the ${name} when it is a letter, and only then`, () => {
      const root = part().find((e) => typeof e.props.render === "function");
      assert.ok(root);
      const own: string[] = [];
      const box = root.props.render({
        onKeyDown: (event: { key: string }) => own.push(event.key),
      });
      const passes = (key: string, held = {}) => {
        let out = true;
        const stopPropagation = () => {
          out = false;
        };
        box.props.onKeyDown({ key, stopPropagation, ...held });
        return out;
      };
      assert.equal(passes("a"), false);
      assert.equal(passes("/"), false);
      assert.equal(passes("k", { metaKey: true }), true);
      assert.equal(passes("k", { ctrlKey: true }), true);
      assert.equal(passes("Escape"), true);
      assert.deepEqual(own, ["a", "/", "k", "k", "Escape"]);
    });
});
