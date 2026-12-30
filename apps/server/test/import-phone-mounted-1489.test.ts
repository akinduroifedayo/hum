import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, it } from "node:test";
import {
  type ActorTx,
  createRecord,
  setAuditContext,
  withActor,
} from "@hum/db";
import { t } from "@hum/i18n/mobile";
import * as session from "@hum/session";
import { humTheme, phoneType } from "@hum/tokens";
import { assetsOf } from "../../mobile/src/assets/store.ts";
import { workOrdersOf } from "../../mobile/src/work-orders/store.ts";
import {
  type ValidWorkOrder,
  writeImportedWorkOrders,
} from "../src/import-work-order-store.ts";
import { undoImportedWorkOrders } from "../src/import-work-order-undo.ts";
import {
  type Device,
  type SyncHarness,
  startSyncHarness,
} from "./sync-harness.ts";

// The phone's work list as shipped, drawn from its own SQLite file (#1489):
// work written by the import's writer, pulled over the real sync API, undone,
// and opened again with no signal.

// The phone checks its types with its own globals, so the server's leave it out.
type Words = Record<string, unknown>;
interface Drawn {
  parts: { type: unknown; props: Words }[];
}
const PHONE = "../../mobile";
const src = async (file: string) =>
  (await import(`${PHONE}/src/${file}`)) as Words;
const { recordTextMaxScale, rootTitleMaxScale, screenMargin, wholeWordScale } =
  await src("shell/layout.ts");
const approval = await src("work-orders/approval.ts");
const { workOrderCopy } = await src("work-orders/copy.ts");
const { formatPhoneDuration } = await src("work-orders/hold-model.ts");
const list = await src("work-orders/list.ts");
const { device } = (await import(`${PHONE}/test/phone-screen.ts`)) as {
  device: Words;
};
const { markFile, markStands } = (await import(
  `${PHONE}/test/program-mark.ts`
)) as { markFile: string; markStands: Words };
const {
  asShipped,
  h: element,
  mount,
} = (await import(`${PHONE}/test/render-bar.ts`)) as {
  asShipped: symbol;
  h: (type: unknown, props: Words) => unknown;
  mount: (
    shell: Words,
    file: string,
    name: string,
    extra: Words,
    more: string[],
  ) => { show: (props: () => Words) => Drawn[]; unmount: () => void };
};

const FILE = "orders.csv";
const box = (height: number) => () => element("View", { style: { height } });

let h: SyncHarness;
before(async () => {
  h = await startSyncHarness();
});
after(() => h.close());

it("draws History from the phone's SQLite: the file's due day or none, and no undone work, also once reopened", async (test) => {
  const planner = await h.person("Priya Planner");
  const site = await h.createSite("Dallas Plant 02", [planner], ["Planner"]);
  const place = await withActor(h.pool, h.admin, (tx) =>
    createRecord(tx, "location", { site_id: site.id, name: "Line 3" }),
  );
  let numbers = 0;
  const bring = (...rows: Partial<ValidWorkOrder["order"]>[]) =>
    withActor(h.appPool, h.admin, async (tx: ActorTx) => {
      const id = randomUUID();
      const role = { role: "Admin", company: true };
      await setAuditContext(tx, {
        role,
        source: {
          kind: "import",
          id,
          name: FILE,
          by: { personId: tx.actor, role },
        },
      });
      await createRecord(tx, "import_batch", {
        id,
        site_id: site.id,
        number: ++numbers,
        kind: "work_order",
        file_name: FILE,
        headers: "[]",
        columns: "[]",
        digest: "0".repeat(64),
      });
      const batch = { id, site_id: site.id };
      await writeImportedWorkOrders(
        tx,
        batch,
        rows.map((order) => ({
          result: "valid",
          source_id: null,
          rows: [2],
          origins: [{ source: FILE, row: 2 }],
          people: [],
          order: {
            imported: true,
            site_id: site.id,
            asset_id: null,
            location_id: place.id,
            title: "",
            description: null,
            estimated_hours: null,
            work_type: "corrective",
            urgency: "normal",
            priority: 3,
            status: "closed",
            assignee_ids: [],
            history: [],
            ...order,
          },
        })),
      );
      return batch;
    });
  await bring(
    { title: "Kept, due", due: "2024-05-03", closed_on: "2024-05-06" },
    { title: "Kept, no due", closed_on: "2024-05-07" },
  );
  const undone = await bring(
    { title: "Undone shut", closed_on: "2024-05-08" },
    { title: "Undone open", status: "approved" },
  );

  const phone: Device = await h.device(planner, `mounted-${randomUUID()}`);
  await phone.engine.syncUntilDrained();

  for (const platform of ["ios", "android"] as const) {
    // Its clock would keep this file running, and the real one is read below.
    test.mock.timers.enable({ apis: ["setInterval"] });
    const screen = mount(
      {
        platform,
        fontScale: 1,
        width: 375,
        sync: { kind: "synced", ago: "just-now" },
      },
      "work-orders/WorkOrderList.tsx",
      "WorkOrderList",
      {
        ...session,
        ...list,
        ...approval,
        ...markStands,
        ...device,
        t,
        workOrderCopy,
        formatPhoneDuration,
        unbroken: (text: string) => text,
        useShell: () => ({
          platform,
          scheme: "light",
          fontScale: 1,
          motion: { pressScale: 0.97 },
          colors: humTheme.light,
          type: phoneType[platform],
        }),
        Animated: { View: "View" },
        HumText: (p: Record<string, unknown>) =>
          element("HumText", { ...p, style: [p.text, p.style] }),
        recordTextMaxScale,
        rootTitleMaxScale,
        screenMargin,
        wholeWordScale,
        ReadinessPreview: box(18),
        LargeTitle: box(40),
        Tabs: box(44),
        WorkFilterSheet: box(0),
        WorkOrderRow: asShipped,
        stateWidth: 100,
        toolIcon: 22,
      },
      [
        "work-orders/blocks.tsx",
        "asset-types/ui.tsx",
        "auth/ui.tsx",
        markFile,
        "work-orders/WorkOrderRow.tsx",
      ],
    );
    /** What the list draws now, from whatever the phone's file holds. */
    const drawn = () => {
      const { orders } = workOrdersOf(
        phone.store,
        site.id,
        { id: planner, name: "Priya Planner", role: "Planner" },
        assetsOf(phone.store, site.id),
      );
      return screen
        .show(() => ({
          titled: false,
          data: {
            orders,
            assets: [],
            places: [{ id: place.id, name: "Line 3" }],
            holds: [],
            schedule: { people: [], crews: [], shifts: [] },
            timeZone: "UTC",
            personId: planner,
            timeSheetOf: () => ({ people: [] }),
          },
          loaded: true,
          offline: true,
          failure: null,
          add: null,
          onOpen: () => {},
        }))
        .at(-1) as Drawn;
    };
    const tabs = (screen: Drawn) => {
      const part = screen.parts.find((p) => p.props.choices);
      assert.ok(part, "no tabs");
      return part.props as {
        choices: { value: string; count: number }[];
        onChange: (tab: string) => void;
      };
    };
    const counts = () =>
      tabs(drawn()).choices.map(({ value, count }) => [value, count]);
    const labels = () =>
      drawn()
        .parts.filter((p) => p.type === "Press")
        .map((p) => String(p.props.label))
        .filter((label) => /ndone|Kept/.test(label))
        .sort();
    const history = () => {
      tabs(drawn()).onChange("closed");
      return labels();
    };

    if (platform === "ios") {
      assert.deepEqual(counts(), [
        ["open", 1],
        ["waiting", 0],
        ["closed", 3],
      ]);
      assert.equal(labels().length, 1);
      assert.equal(history().length, 3);
      const answer = await withActor(h.appPool, h.admin, (tx) =>
        undoImportedWorkOrders(tx, undone),
      );
      assert.ok(answer.result === "undone");
      assert.equal(answer.removed.length, 2);
      await phone.engine.pull();
    }
    const after = () => {
      assert.deepEqual(counts(), [
        ["open", 0],
        ["waiting", 0],
        ["closed", 2],
      ]);
      const [due, none, ...more] = history();
      assert.deepEqual(more, []);
      assert.match(due ?? "", /Kept, due, Finish by Fri 3 May, Closed/);
      assert.match(none ?? "", /Kept, no due, Closed/);
    };
    after();
    phone.restart();
    after();
    screen.unmount();
    test.mock.timers.reset();
  }
});
