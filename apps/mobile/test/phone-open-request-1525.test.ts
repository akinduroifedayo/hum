import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NativePlatform } from "@hum/tokens";
import { emptyQueue } from "../src/agent-proposals/model.ts";
import type { FirstWeekStore } from "../src/first-week/store.ts";
import { onJobLayer, sameLayer } from "../src/work-orders/job-layer.ts";
import { platforms } from "./draw-part.ts";
import {
  hum as humWith,
  open,
  SERVER,
  week,
} from "./first-week-samples-1517.ts";
import { openForm } from "./form-exits-1363.ts";
import { request, inbox as triage } from "./phone-requests-1358-samples.ts";
import { answer, asked } from "./phone-settings-1361-draw.ts";
import { change, queueRow } from "./proposals-1352.ts";

// `Open request`, after a person confirms a program's request (#1525), pressed
// in the whole shell: its tabs, its Inbox and its toast are the shipped ones.

const nothing = () => null;
const within = ({ children }: { children?: unknown }) => children ?? null;
const site = {
  id: "s-1",
  code: "D02",
  name: "Riverside Plant",
  time_zone: "UTC",
};
const made = { request: request(1), queued: null };
const REQUEST =
  "Grinding noise from the drive end. It gets louder when loaded.";
const FETCHING = "M-304 isn’t on this phone yet";
const codes: Record<string, string> = { "p-1": "M-304", "p-2": "M-305" };

const proposal = (id: string) =>
  change({
    id,
    kind: "request_create",
    record: null,
    place: {
      asset: { id: `as-${id}`, code: codes[id] ?? "", name: "Drive Motor" },
      location: { id: "l-1", code: null, name: "Line 3" },
      path: [],
    },
    rows: [
      {
        field: "description",
        base: null,
        now: null,
        proposed: { value: "Bearing is running hot", names: [] },
        changed_since: null,
        saved: null,
        outcome: null,
      },
    ],
    sources: [],
    cited: false,
    seen: {},
  });

/** The shell once a Planner pressed Confirm on M-304's request, before Hum answers. */
async function confirming(
  platform: NativePlatform,
  onPhone: boolean,
  { roles = ["Planner"], firstWeek = null as FirstWeekStore | null } = {},
) {
  let hum: (answer: unknown) => void = nothing;
  let requests = triage(onPhone ? [made] : []);
  const inbox = () => ({
    data: {
      documentNotes: [],
      items: [],
      review: [],
      sent: [],
      needsReview: 0,
      discardOnly: false,
    },
    deviceId: "d-1",
    nameOf: nothing,
    actions: {},
    requests,
    feed: {
      state: { saved: { rows: [] }, failures: 0 },
      waitedPastDelay: true,
      online: true,
      refresh: nothing,
      markRead: nothing,
      open: nothing,
      recordOnPhone: () => requests.data.rows.length > 0,
      fetchRecord: nothing,
    },
    proposals: {
      queue: {
        state: {
          ...emptyQueue,
          rows: Object.entries(codes).map(([id, code]) =>
            queueRow({
              id,
              kind: "request_create",
              record: null,
              place_name: code,
              fields: ["description"],
            }),
          ),
        },
        waitedPastDelay: true,
        online: true,
        refresh: nothing,
      },
      phone: {
        api: {
          detail: async (id: string) => ({
            kind: "ok",
            value: { proposal: proposal(id) },
          }),
          onRecord: async () => ({ kind: "ok", value: { proposals: [] } }),
          confirm: () =>
            new Promise((done) => {
              hum = done;
            }),
        },
        online: true,
        offlineSince: null,
        sync: nothing,
        decided: nothing,
        undone: nothing,
      },
    },
  });
  const { screen } = await openForm(
    {
      file: "shell/PhoneShell.tsx",
      name: "Frame",
      change: async () => {},
      body: "",
      props: () => ({
        session: {
          sites: [site],
          currentSiteCode: site.code,
          rolesAt: { [site.code]: roles },
          person: { id: "p-1", name: "Priya Nair" },
          guest: null,
        },
        locations: {
          nodes: [],
          assets: [],
          types: [],
          events: [],
          loading: false,
          edit: null,
          editAsset: null,
          commandAsset: null,
          nameOf: () => "",
          review: nothing,
          clashes: () => [],
          audit: null,
          mayMove: false,
          mayRetire: false,
          mayScore: false,
          personName: "Priya Nair",
          timeZone: "UTC",
        },
        onAssetsVisible: nothing,
        onSignOut: nothing,
        onRetrySync: nothing,
        onSiteChange: nothing,
        accessibilityHidden: false,
        firstWeek: firstWeek && { store: firstWeek, server: SERVER },
        inbox: inbox(),
      }),
      names: {
        // Pages and drawings with no part in this.
        ...Object.fromEntries(
          [
            "RoleTodayScreen",
            "TodayScreen",
            "HomePanels",
            "SiteSheet",
            "AssetsTab",
            "HeaderBar",
            "AskHumPanel",
            "SvgXml",
          ].map((name) => [name, nothing]),
        ),
        __DEV__: false,
        PurchaseHarness: { current: null },
        onJobLayer,
        sameLayer,
        useJobLeft: () => false,
        PurchaseOrderLinkContext: { Provider: within },
        RecordCovered: { current: false, Provider: within },
        PushIn: within,
        BarInPlaceOfTabs: { current: nothing, Provider: within },
        RevealField: { current: nothing, Provider: within },
        requestItemId: (id: string) => `request:${id}`,
        useFirstWeekState: (store: FirstWeekStore | null) =>
          store?.state() ?? null,
        AppState: {
          currentState: "active",
          addEventListener: () => ({ remove: nothing }),
        },
        useContext: (context: unknown) => {
          if (context === "reveal") return nothing;
          if (context === "scale") return undefined;
          return typeof context === "object" && context && "current" in context
            ? context.current
            : {};
        },
        useShellStatus: () => ({
          sync: { kind: "synced", ago: "just-now" },
          connection: "online",
          syncError: null,
        }),
      },
    },
    { platform },
  );
  /** Presses the button whose words start with `words`. */
  const press = async (words: string) => {
    const line = screen.says().find((said) => said.startsWith(`[${words}`));
    assert.ok(line, `no ${words} in ${screen.says().join(" | ")}`);
    await screen.tap(line.replace(/^\[|\].*$/g, ""));
  };
  for (const label of [
    "More",
    "Inbox",
    "Agent proposals",
    "New request on M-304",
    "Confirm",
  ])
    await press(label);
  return {
    press,
    type: screen.type,
    shows: (words: string) =>
      screen.says().some((said) => said.includes(words)),
    /** Hum answers the Confirm, and the toast offers the request. */
    answered: async () => {
      hum({
        kind: "ok",
        value: {
          proposal: { ...proposal("p-1"), state: "confirmed", final: true },
          record: { target: "request", id: made.request.id, code: "M-304" },
        },
      });
      await screen.redraw();
    },
    /** A sync brings the request. */
    arrives: async () => {
      requests = triage([made]);
      await screen.with({ inbox: inbox() });
    },
  };
}

describe("Open request, after Confirm", () => {
  for (const platform of platforms)
    for (const onPhone of [true, false]) {
      const which = `${onPhone ? "on this phone" : "still to come"}, ${platform}`;

      it(`shows a request ${which}, from another tab`, async () => {
        const shell = await confirming(platform, onPhone);
        await shell.press("Home");
        await shell.answered();
        await shell.press("Open request");
        if (!onPhone) {
          assert.ok(shell.shows(FETCHING), "the wait for it shows");
          await shell.arrives();
        }
        assert.ok(shell.shows(REQUEST), "the request shows");
        assert.deepEqual(asked, []);
        await shell.press("Back");
        assert.ok(!shell.shows(REQUEST));
        assert.ok(shell.shows("Waiting for you"), "Back shows the Inbox");
      });

      it(`shows a request ${which}, from the first week's page (#1517)`, async () => {
        const week1 = open(humWith(week({}, { site_id: site.id })));
        await week1.sync();
        const shell = await confirming(platform, onPhone, {
          roles: ["Admin"],
          firstWeek: week1.store,
        });
        await shell.press("More");
        await shell.press("Your first week");
        assert.ok(shell.shows("Bring in your data"), "the page is open");
        await shell.answered();
        await shell.press("Open request");
        assert.ok(!shell.shows("Bring in your data"), "the page has gone");
        if (!onPhone) await shell.arrives();
        assert.ok(shell.shows(REQUEST), "the request shows");
        await shell.press("Back");
        assert.ok(shell.shows("Waiting for you"), "Back shows the Inbox");
      });

      it(`asks once before a request ${which} drops an edit`, async () => {
        for (const choice of ["Keep editing", "Discard"]) {
          const shell = await confirming(platform, onPhone);
          await shell.press("Back");
          await shell.press("New request on M-305");
          await shell.press("Edit");
          await shell.type("What’s wrong", "Bearing is hot and loud");
          await shell.answered();
          await shell.press("Open request");
          assert.equal(asked.length, 1, "it asks");
          assert.ok(shell.shows("Bearing is hot and loud"), "the edit stays");
          answer(choice);
          asked.length = 0;
          if (choice === "Keep editing") {
            assert.ok(shell.shows("Bearing is hot and loud"));
            continue;
          }
          if (!onPhone) {
            assert.ok(shell.shows(FETCHING), "the wait for it shows");
            await shell.arrives();
          }
          assert.ok(shell.shows(REQUEST), "the request shows");
          assert.deepEqual(asked, []);
          await shell.press("Back");
          assert.ok(shell.shows("New request on M-305"), "Back to the list");
        }
      });
    }
});
