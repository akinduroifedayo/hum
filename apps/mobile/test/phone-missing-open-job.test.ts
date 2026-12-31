import assert from "node:assert/strict";
import { it } from "node:test";
import { jobOn } from "./close-out-race-1725.ts";
import { platforms } from "./draw-part.ts";
import { type Drawn, everyFrame, h } from "./render-bar.ts";
import {
  me,
  ORDER,
  openStore,
  orderRow,
  pull,
  SITE,
  uuid,
} from "./route-phone-522-samples.ts";
import { hiddenBecause, messageCards } from "./shell-over-job-1725.ts";

const other = uuid(2532);
const drawsJob = (frame: Drawn) =>
  frame.parts.some(
    ({ type }) => typeof type === "function" && type.name === "WorkOrderPage",
  );

type Origin = "Work" | "Viewer" | "Assets";

for (const platform of platforms) {
  async function openedJob(origin: Origin = "Work") {
    const viewer = origin !== "Work";
    let scans = 0;
    const store = openStore([]);
    store.beginSession("original");
    pull(store, [orderRow()]);
    const job = await jobOn(
      { store },
      ORDER,
      {
        site: { id: SITE, code: "L3", name: "Line Three" },
        person: me,
        people: [me],
        roles: viewer ? ["Viewer"] : ["Technician", "Storekeeper"],
        shellProps: {
          ...(viewer && {
            locations: {
              nodes: [],
              assets: [],
              types: [],
              events: [],
              labels: {
                scan: () => {
                  scans += 1;
                },
              },
            },
          }),
          parts: {
            api: {
              listParts: async () => ({ kind: "ok", value: { parts: [] } }),
            },
          },
        },
        names: {
          ...(origin === "Viewer" && {
            WorkOrderList: ({ onOpen }: { onOpen: (id: string) => void }) => [
              h("Press", {
                label: "Open the job",
                onPress: () => onOpen(ORDER),
              }),
              h("Press", {
                label: "Open another job",
                onPress: () => onOpen(other),
              }),
            ],
          }),
          defaultTab: origin === "Assets" ? "assets" : "work",
          ...(origin === "Assets" && {
            AssetsTab: ({
              data,
              assetWork,
            }: {
              data: { labels: { scan: () => void } };
              assetWork: (id: string) => unknown;
            }) => [
              assetWork("machine"),
              h("Press", { label: "Asset Scan", onPress: data.labels.scan }),
            ],
            AssetWorkSection: ({ onOpen }: { onOpen: (id: string) => void }) =>
              h("Press", {
                label: "Open the job",
                onPress: () => onOpen(ORDER),
              }),
          }),
          HeaderBar: viewer
            ? ({ onScan }: { onScan?: () => void }) =>
                onScan
                  ? h("Press", { label: "Header Scan", onPress: onScan })
                  : null
            : ({ onOpenSheet }: { onOpenSheet: () => void }) =>
                h("Press", { label: "Open site", onPress: onOpenSheet }),
          SiteSheet: ({
            visible,
            onClose,
          }: {
            visible: boolean;
            onClose: () => void;
          }) =>
            visible
              ? h("Press", { label: "Close site", onPress: onClose })
              : null,
        },
        shell: true,
      },
      platform,
    );
    const reachable = (label: string) => {
      const drawn = job.drawn();
      const row = drawn.parts.find(
        (p) => p.props.label === label && p.props.onPress,
      );
      assert.ok(row, label);
      assert.equal(hiddenBecause(drawn, row), null);
      assert.ok(
        !drawn.parts.some(
          (p) =>
            row.path.startsWith(p.path) && p.props.pointerEvents === "none",
        ),
      );
    };
    const open = () =>
      job.says().some((line) => line.includes("Line 3 weekly checks"));
    await job.press("Open the job");
    assert.ok(open());
    assert.ok(drawsJob(job.drawn()));
    return {
      store,
      job,
      open,
      reachable,
      scans: () => scans,
      checkWork: () => reachable("Open the job"),
    };
  }

  async function pendingRestore(origin: Origin = "Work") {
    const opened = await openedJob(origin);
    const { store, job, open, checkWork } = opened;
    store.beginSession("restored");
    store.applyPull({
      sites: [SITE],
      pages: [{ site_id: SITE, cursor: "part", more: true, rows: [] }],
    });
    assert.equal(store.restorePending(), true);
    await job.refresh();
    assert.ok(!open());
    assert.equal(messageCards(job.drawn()).length, 0);
    checkWork();
    return {
      ...opened,
      arrive: async () => {
        pull(store, [orderRow()]);
        assert.equal(store.restorePending(), false);
        await job.refresh();
        assert.equal(messageCards(job.drawn()).length, 0);
      },
    };
  }

  it(`${platform} keeps the open job through a restored install whose later page has it`, async () => {
    const { arrive, open } = await pendingRestore();
    await arrive();
    assert.ok(
      open(),
      "the still-existing job should remain selected after the last page",
    );
  });

  it(`${platform} keeps a Viewer's untouched job through restore`, async () => {
    const { open, arrive, scans, job } = await pendingRestore("Viewer");
    await job.refresh();
    await job.idle({ syncedAt: 42 });
    await arrive();
    assert.equal(scans(), 0);
    assert.ok(open());
  });

  it(`${platform} does not reopen the old job after header Scan`, async () => {
    const { job, open, arrive, reachable, scans } =
      await pendingRestore("Viewer");
    reachable("Header Scan");
    await job.press("Header Scan");
    assert.equal(scans(), 1);
    await arrive();
    assert.equal(
      open(),
      false,
      "the job reappeared after the person left for Scan",
    );
  });

  it(`${platform} also retires a job opened from Assets on direct label Scan`, async () => {
    const { job, open, arrive, reachable, scans } =
      await pendingRestore("Assets");
    reachable("Asset Scan");
    await job.press("Asset Scan");
    assert.equal(scans(), 1);
    await arrive();
    assert.ok(!open());
  });

  it(`${platform} respects a parent overlay opened and closed programmatically`, async () => {
    const { job, open, arrive, checkWork } = await pendingRestore("Viewer");
    // SignedIn covers the shell for both management and label screens.
    await job.idle({ accessibilityHidden: true });
    await job.idle({ accessibilityHidden: false });
    await arrive();
    assert.ok(!open(), "the parent opened a new destination");
    checkWork();
  });

  it(`${platform} respects a parent overlay committed with the arriving job`, async () => {
    const { job, open, store, checkWork } = await pendingRestore("Viewer");
    pull(store, [orderRow()]);
    assert.equal(store.restorePending(), false);
    const frames: boolean[] = [];
    // The parent hides the shell from accessibility. Inspect the actual page
    // before effects too, since even a single frame can present its window.
    everyFrame.see = (frame) => frames.push(drawsJob(frame));
    try {
      await job.refresh({ accessibilityHidden: true });
    } finally {
      everyFrame.see = null;
    }
    await job.idle({ accessibilityHidden: false });
    assert.ok(frames.length > 0);
    assert.ok(!frames.some(Boolean), "the old job reached the render tree");
    assert.ok(!open(), "the parent took over when the job arrived");
    checkWork();
  });

  it(`${platform} keeps a newer explicit selection committed with the arriving job`, async () => {
    const { job, open, store } = await pendingRestore("Viewer");
    store.applyPull({
      sites: [SITE],
      pages: [
        {
          site_id: SITE,
          cursor: "second",
          more: true,
          rows: [
            orderRow({ id: other, code: "WO-2532", title: "Check the pump" }),
          ],
        },
      ],
    });
    await job.refresh();
    const next = job
      .drawn()
      .parts.find((p) => p.props.label === "Open another job");
    assert.ok(next);
    // Batch the press and the store update into one render.
    (next.props.onPress as () => void)();
    pull(store, [orderRow()]);
    await job.refresh();
    assert.ok(!open());
    assert.ok(job.says().some((line) => line.includes("Check the pump")));
  });

  for (const destination of [
    "Stock",
    "Stock then Work",
    "Home",
    "Site sheet",
  ]) {
    it(`${platform} leaves the restored job closed after visiting ${destination}`, async () => {
      const { job, open, checkWork, arrive } = await pendingRestore();
      if (destination === "Site sheet") await job.press("Open site");
      else if (destination === "Stock then Work") {
        await job.press("Stock");
        await job.press("Work");
      } else await job.press(destination);
      await arrive();
      assert.ok(!open(), "arrival must respect the newer navigation");
      if (destination === "Site sheet") await job.press("Close site");
      if (destination === "Stock" || destination === "Home")
        await job.press("Work");
      checkWork();
    });
  }

  for (const exit of ["Cancel", "Discard"]) {
    it(`${platform} keeps Add part in front on arrival and releases Stock after ${exit}`, async () => {
      const { job, open, checkWork, reachable, arrive } =
        await pendingRestore();
      await job.press("Stock");
      await job.press("Add part");
      if (exit === "Discard") await job.type("Part name", "Oil filter");
      await arrive();
      assert.ok(!open());
      await job.press("Cancel");
      if (exit === "Discard") {
        job.answer("Discard");
        await job.idle();
      }
      reachable("Add part");
      reachable("Work");
      await job.press("Work");
      checkWork();
      assert.ok(!open());
    });
  }

  for (const download of ["cursor reset", "restored install"])
    it(`${platform} releases Work when a ${download} omits the open job`, async () => {
      const { store, job, open, checkWork } = await openedJob();
      const restored = download === "restored install";
      if (restored) store.beginSession("restored");
      else store.startRedownload(SITE);
      store.applyPull({
        sites: [SITE],
        pages: [{ site_id: SITE, cursor: "part", more: true, rows: [] }],
      });
      await job.refresh();
      assert.equal(open(), !restored);
      if (restored) checkWork();
      assert.equal(store.restorePending(), restored);
      assert.equal(messageCards(job.drawn()).length, 0);
      pull(store, []);
      assert.equal(store.restorePending(), false);
      await job.refresh();
      assert.equal(store.record("work_order", ORDER), undefined);
      assert.ok(!open());
      checkWork();
      assert.equal(messageCards(job.drawn()).length, 1);

      pull(store, [orderRow()]);
      await job.refresh();
      assert.ok(!open());
      checkWork();
      await job.press("Open the job");
      assert.ok(open());
    });
}
