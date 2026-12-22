import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as session from "@hum/session";
import type { Answer } from "../src/auth/api.ts";
import type { ComplianceError } from "../src/pm-compliance/api.ts";
import { complianceCopy } from "../src/pm-compliance/copy.ts";
import type { SaveViewSheetProps } from "../src/pm-compliance/SaveViewSheet";
import { readStatus } from "../src/pms/contents.ts";
import { viewsCopy } from "../src/reports/overview-copy.ts";
import { type Drawn, h, mount, type World } from "./render-bar.ts";

type Reply = Answer<session.SavedPmComplianceView, ComplianceError>;

const world: World = {
  platform: "ios",
  fontScale: 1,
  width: 390,
  sync: { kind: "synced", ago: "just-now" },
};
const settings: session.PmComplianceViewSettings = {
  range: { kind: "dates", from: "2026-11-01", to: "2026-11-30" },
  filters: {
    ...session.openingPmComplianceView.filters,
    asset: "10000000-0000-4000-8000-000000000001",
  },
  presentation: "comparison",
};
const refused = (error: string): Reply => ({
  kind: "refused",
  error: { error },
});
const settle = () => new Promise((done) => setImmediate(done));
const stub = (name: string) =>
  ({
    [name]: (props: Record<string, unknown>) =>
      h("View", { children: props.children ?? [] }),
  })[name];
const named = (drawn: Drawn, name: string) =>
  drawn.parts
    .filter((p) => typeof p.type === "function" && p.type.name === name)
    .map((p) => p.props);

function sheet(
  reply: (id: string, view: session.SavePmComplianceView) => Promise<Reply>,
) {
  const sent: [id: string, view: session.SavePmComplianceView][] = [];
  const events: string[] = [];
  let made = 0;
  const m = mount(world, "pm-compliance/SaveViewSheet.tsx", "SaveViewSheet", {
    ...session,
    complianceCopy,
    viewsCopy,
    readStatus,
    newDeviceId: () => `id-${++made}`,
    ...Object.fromEntries(
      ["Field", "FieldGroup", "FormSheet", "Note"].map((name) => [
        name,
        stub(name),
      ]),
    ),
  });
  const props: SaveViewSheetProps = {
    views: {
      api: {
        save: (id, view) => {
          sent.push([id, view]);
          return reply(id, view);
        },
      },
      onSaved: (name) => events.push(`saved ${name}`),
      onLost: (error) => events.push(error),
    },
    settings,
    onClose: () => events.push("closed"),
  };
  const draw = () => {
    const drawn = m.show(() => ({ ...props })).at(-1);
    assert.ok(drawn);
    return drawn;
  };
  const field = () => named(draw(), "Field")[0];
  return {
    sent,
    events,
    field,
    failed: () => named(draw(), "Note").length === 1,
    type(name: string) {
      const change = field()?.onChangeText;
      assert.ok(typeof change === "function");
      change(name);
    },
    async save() {
      const confirm = named(draw(), "FormSheet")[0]?.confirm as {
        onPress: () => void;
      };
      confirm.onPress();
      await settle();
    },
    unmount: m.unmount,
  };
}

const stored = (
  id: string,
  { name, settings: kept }: session.SavePmComplianceView,
): Reply => ({ kind: "ok", value: { id, revision: 1, name, settings: kept } });

describe("saving a PM compliance view on the phone", () => {
  it("saves what is on screen under a trimmed name, then closes", async () => {
    const page = sheet(async (id, view) => stored(id, view));
    await page.save();
    assert.equal(page.field()?.error, viewsCopy.nameNeeded);
    assert.deepEqual(page.sent, []);
    page.type("  Filler last month ");
    assert.equal(page.field()?.error, undefined);
    await page.save();
    assert.deepEqual(page.sent, [
      ["id-1", { revision: 0, name: "Filler last month", settings }],
    ]);
    assert.deepEqual(page.events, ["saved Filler last month", "closed"]);
  });

  it("keeps its id after a lost answer, so trying again can't add two", async () => {
    let tries = 0;
    const page = sheet(async (id, view) =>
      ++tries === 1 ? { kind: "unreachable" } : stored(id, view),
    );
    page.type("Filler");
    await page.save();
    assert.ok(page.failed());
    assert.deepEqual(page.events, []);
    await page.save();
    assert.deepEqual(
      page.sent.map(([id]) => id),
      ["id-1", "id-1"],
    );
    assert.deepEqual(page.events, ["saved Filler", "closed"]);
  });

  it("starts a new view when Hum refuses the id it used", async () => {
    let tries = 0;
    const page = sheet(async (id, view) =>
      ++tries === 1 ? refused("pm_compliance_view_changed") : stored(id, view),
    );
    page.type("Filler");
    await page.save();
    assert.ok(page.failed());
    await page.save();
    assert.deepEqual(
      page.sent.map(([id]) => id),
      ["id-1", "id-2"],
    );
  });

  it("says a name is taken at the name", async () => {
    const page = sheet(async () => refused("pm_compliance_view_name_taken"));
    page.type("Filler");
    await page.save();
    assert.equal(page.field()?.error, viewsCopy.nameTaken);
    assert.equal(page.failed(), false);
    assert.deepEqual(page.events, []);
  });

  it("reports an ended session, and a save that lands after it closed", async () => {
    const ended = sheet(async () => refused("session_ended"));
    ended.type("Filler");
    await ended.save();
    assert.deepEqual(ended.events, ["session_ended"]);

    let answer: (reply: Reply) => void = () => {};
    const closing = sheet(
      () =>
        new Promise((done) => {
          answer = done;
        }),
    );
    closing.type("Filler");
    await closing.save();
    closing.unmount();
    const [sent] = closing.sent;
    assert.ok(sent);
    answer(stored(...sent));
    await settle();
    assert.deepEqual(closing.events, ["saved Filler"]);
  });
});
