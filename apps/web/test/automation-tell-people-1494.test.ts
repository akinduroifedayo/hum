import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { AutomationRuleChoices } from "@hum/session";
import { type Drawn, elements, mount, nameOf } from "./drive-component.ts";

// Tell people in a rule (#1494): who is told is only who the author chose.

const { TellPeople } = await import("../src/automation-rules/RuleFields.tsx");

const person = (id: string, name: string) => ({
  id,
  code: null,
  name,
  work_type: null,
  parent_id: null,
  meter: null,
});
const choices: AutomationRuleChoices = {
  sub_type: [],
  asset: [],
  asset_type: [],
  location: [],
  crew: [],
  lead: [],
  checklist_template: [],
  meter: [],
  raised_by: [],
  shift: [],
  part: [],
  webhook: [],
  person: [person("ada", "Ada Sample"), person("ben", "Ben Sample")],
};

function editor() {
  let people: { id: string; name: string }[] = [];
  const props = () => ({
    id: "tell",
    notify: { people, roles: [], crews: [] },
    choices,
    problem: undefined,
    drafted: { people: false, roles: false, crews: false },
    notes: { people: [], roles: [], crews: [] },
    disabled: false,
    onChange: (next: { people: typeof people }) => {
      people = next.people;
      page.update(props());
    },
    onRemove() {},
  });
  const page = mount(TellPeople as Drawn["type"], props());
  /** The picker, and what stands around it, outermost first. */
  const path = () => {
    const drawn = elements(page.tree());
    const picker = drawn.find((e) => nameOf(e) === "RecordPicker");
    assert.ok(picker);
    const around = drawn.filter(
      (e) => e !== picker && elements(e).includes(picker),
    );
    return { picker, around };
  };
  return {
    told: () => people.map(({ name }) => name),
    offered: (): string[] =>
      path().picker.props.options.map((o: { name: string }) => o.name),
    /** React Aria chooses the lit row, here the first, on Enter and on Tab alike. */
    press(key: string, shiftKey = false) {
      const { picker, around } = path();
      let heard = true;
      let moves = true;
      const event = {
        key,
        shiftKey,
        stopPropagation: () => {
          heard = false;
        },
        preventDefault: () => {
          moves = false;
        },
      };
      for (const { props } of around)
        if (heard) props.onKeyDownCapture?.(event);
      if (heard && !shiftKey && ["Enter", "Tab"].includes(key))
        picker.props.onChange(picker.props.options[0]?.id ?? null);
      return { moves };
    },
  };
}

describe("choosing who a rule tells", () => {
  it("adds nobody when Tab leaves the open list after a choice", () => {
    const tell = editor();
    tell.press("Enter");
    assert.deepEqual(tell.told(), ["Ada Sample"]);
    assert.deepEqual(tell.offered(), ["Ben Sample"]);

    for (const back of [false, true]) {
      const { moves } = tell.press("Tab", back);
      assert.deepEqual(tell.told(), ["Ada Sample"]);
      assert.ok(moves, "the browser still moves the focus");
    }

    tell.press("Enter");
    assert.deepEqual(tell.told(), ["Ada Sample", "Ben Sample"]);
  });
});
