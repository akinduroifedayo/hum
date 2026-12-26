import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { afterEach, describe, it } from "node:test";
import type { AgentKind, NotificationEntry } from "@hum/session";
import type { NotificationView } from "../src/notifications-api.ts";
import { programMention, rowText } from "../src/notifications-model.ts";
// Before any .tsx, so the row below loads from its source.
import { type Drawn, elements, mount, unmountAll } from "./drive-component.ts";

// A program's mention (#1473): one sentence with its badge, on a single row
// and in a grouped row's list; a person's rows keep their who line.
const { renderToStaticMarkup } = createRequire(import.meta.url)(
  "react-dom/server",
);
const { Row } = await import("../src/notifications/NotificationList.tsx");

const AT = "2026-12-08T15:41:00Z";
const by = (name: string, kind?: AgentKind): NotificationEntry => ({
  what: { kind: "mentioned", key: "mentioned", params: {} },
  actor: kind
    ? {
        name: `${kind === "agent" ? "Agent" : "Integration"} ${name}`,
        role: null,
        program: { name, kind },
      }
    : { name, role: "Planner" },
  at: AT,
  comment_id: null,
});
const row = (
  newest: NotificationEntry,
  items: NotificationEntry[] = [],
): NotificationView => ({
  id: "n1",
  site_id: null,
  kind: "mentioned",
  record_table: "work_order",
  record_id: "wo-1",
  code: "WO-1042",
  title: "Hose is cracked",
  first_at: AT,
  unread: false,
  update_count: Math.max(items.length, 1),
  items,
  ...newest,
});

/** A row as the list draws it, and what it draws once its updates are open. */
const mountRow = (view: NotificationView) =>
  mount(Row as Drawn["type"], {
    row: view,
    now: new Date(AT),
    timeZone: "America/Chicago",
    onOpen() {},
  });
const withClass = (tree: unknown, name: string) => {
  const found = elements(tree).find((e) => e.props.className === name);
  assert.ok(found, name);
  return found;
};
/** The words of what was drawn, as a reader hears them. */
const wordsOf = (drawn: unknown): string =>
  renderToStaticMarkup(drawn)
    .replace(/<svg.*?<\/svg>/g, "")
    .replace(/<[^>]*>/g, "");

afterEach(unmountAll);

describe("a program's mention", () => {
  for (const [kind, badge] of [
    ["agent", "Agent"],
    ["integration", "Integration"],
  ] as const)
    it(`is one sentence with the ${kind}'s badge, its name said once`, () => {
      const view = row(by("Plant Copilot", kind));
      const text = wordsOf(withClass(mountRow(view).tree(), "notif-row-main"));
      assert.ok(
        text.includes(`${badge} Plant Copilot mentioned you on WO-1042`),
        text,
      );
      assert.equal(text.split("Plant Copilot").length, 2, text);
      assert.doesNotMatch(text, /Mentioned you|·/);
    });

  it("leaves a person's mention as it was", () => {
    const view = row(by("Priya Sample"));
    const text = wordsOf(withClass(mountRow(view).tree(), "notif-row-main"));
    assert.match(text, /Mentioned you/);
    assert.match(text, /Priya Sample, Planner · /);
    assert.equal(
      programMention(row(by("Priya Sample")), by("Priya Sample")),
      null,
    );
  });

  it("keeps the program's name on a grouped row, and the sentence for each update", () => {
    const items = [by("Line Watch", "integration"), by("Priya Sample")];
    const grouped = row(by("Line Watch", "integration"), items);
    const text = rowText(grouped, new Date(AT), "America/Chicago");
    assert.equal(text.mention, null);
    assert.equal(text.who, "Integration Line Watch");
    const [first, second] = items.map((item) => programMention(grouped, item));
    assert.deepEqual(first, {
      before: "",
      program: { name: "Line Watch", kind: "integration" },
      after: " mentioned you on WO-1042",
    });
    assert.equal(second, null);

    const drawn = mountRow(grouped);
    assert.match(
      wordsOf(withClass(drawn.tree(), "notif-row-main")),
      /Integration Line Watch · /,
    );
    withClass(drawn.tree(), "notif-updates").props.onClick();
    const [program, person] = elements(drawn.tree())
      .filter((e) => e.props.className === "notif-item")
      .map(wordsOf);
    assert.match(
      program ?? "",
      /^Integration Line Watch mentioned you on WO-1042\d/,
    );
    assert.match(person ?? "", /^Mentioned youPriya Sample, Planner\d/);
  });

  it("falls back to the who line where no code came", () => {
    const bare = { ...row(by("Plant Copilot", "agent")), code: null };
    const text = rowText(bare, new Date(AT), "America/Chicago");
    assert.deepEqual(
      [text.what, text.mention, text.who],
      ["Mentioned you", null, "Agent Plant Copilot"],
    );
  });
});
