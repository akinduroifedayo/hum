import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, mock } from "node:test";
import type { DocumentFile, PmRow, PmStatusReceipt } from "@hum/session";
import type { ServerRow } from "@hum/sync";
import { DeviceStore, SyncEngine } from "@hum/sync/device";
import { nodeSqliteDriver } from "@hum/sync/node-sqlite";
import type { DocumentsApi } from "../src/documents/api.ts";
import type { PmDetail } from "../src/pms/api.ts";
import { pmReadCache } from "../src/pms/contents.ts";
import { pmNodesOf, pmStatusReader } from "../src/pms/store.ts";
import { type Look, platforms } from "./draw-part.ts";
import { openForm, type Screen } from "./form-exits-1363.ts";
import { dated } from "./phone-pms-1355-samples.ts";
import { ASSET, PM, SITE } from "./pm-meter-519-samples.ts";
import { standInHooks } from "./render-bar.ts";

// #1484 on the phone: approving a PDF over a PM's imported safety text switches
// the PM off. The approval says so first, and the PM page says so after.
// Hum keeps its own copy. Tests choose exactly which rows reach SQLite.

mock.timers.enable({ apis: ["setInterval"] });

const WARNING =
  "v2 replaces safety text imported with this PM. Approving it switches the PM off until someone switches it on again.";
const NOT_PDF =
  "Only a PDF can replace safety text imported with this PM. If you approve v2, this PM can’t make work orders.";
const REASON =
  "A replacement for an imported safety procedure was approved. Hum creates no new work orders while this PM is switched off.";
const NO_ANSWER = "Couldn’t approve this version. Try again.";

const file = (number: number, over: Partial<DocumentFile> = {}) =>
  ({
    id: `v-${number}`,
    number,
    file_name: `lockout-${number}.pdf`,
    mime_type: "application/pdf",
    byte_size: 3,
    digest: `digest-${number}`,
    part_size: 3,
    note: null,
    created_at: "2026-12-01T10:00:00.000Z",
    verified_at: "2026-12-01T10:00:00.000Z",
    created_by_name: "Ana Ruiz",
    ...over,
  }) as DocumentFile;
const text = file(1, {
  file_name: "Safety text.txt",
  mime_type: "text/plain",
  imported_text: true,
});
const approval = {
  at: "2026-12-02T10:00:00.000Z",
  by_name: "Sam Kim",
  role: "Supervisor",
};
const ok = <T>(value: T) => ({ kind: "ok" as const, value });
const lost = { kind: "unreachable" as const };
const refused = (error: string) => ({
  kind: "refused" as const,
  error: { error },
});

function gate() {
  let open = () => {};
  const shut = new Promise<void>((done) => {
    open = done;
  });
  return { shut, open };
}

function hum({
  versions = [file(2), text],
}: {
  versions?: DocumentFile[];
} = {}) {
  const pm = dated({ switched_off: false, version: 3 });
  const state = {
    pm,
    approved: versions[1] as DocumentFile | undefined,
    /** What the approval does, and what the phone hears of it. */
    approve: async (): Promise<unknown> => {
      state.commit();
      return ok({ pm_status: status() });
    },
    commit() {
      state.approved = versions[0];
      if (!versions.some((v) => v.imported_text && v !== state.approved))
        return;
      state.pm = {
        ...state.pm,
        version: state.pm.version + 1,
        switched_off: true,
        switched_off_by_name: "system:pm_procedures",
        switched_off_at: "2026-12-08T09:00:00.000Z",
        switched_off_reason:
          "A replacement for an imported safety procedure was approved",
      } as PmRow;
    },
    detail: async () => ok(detail()),
    history: async (): ReturnType<DocumentsApi["detail"]> =>
      ok({
        id: "d-1",
        owner: { kind: "pm", id: PM, name: "Compressor service" },
        archived_at: null,
        versions,
        title: "Lockout steps",
        notes: [],
        powers: {
          open: true,
          edit: true,
          note: true,
          approve: true,
          use_version: false,
          keep_on_phones: false,
        },
        max_file_bytes: 1_000,
      }),
    documents: async (): Promise<unknown> => ok(list()),
    saves: [] as Record<string, unknown>[],
    synced: 0,
    approvals: [] as string[][],
    reads: pmReadCache("epoch"),
  };
  const status = () => ({
    id: PM,
    site_id: SITE,
    install_id: "epoch",
    version: state.pm.version,
    switched_off: state.pm.switched_off,
  });
  const detail = () =>
    ({
      install_id: "epoch",
      pm: state.pm,
      version: null,
      instructions: state.approved
        ? [
            {
              document_id: "d-1",
              ...state.approved,
              title: "Lockout steps",
              approved_by_name: approval.by_name,
              version_id: state.approved.id,
              safety: true,
              approved_at: approval.at,
            },
          ]
        : [],
      outcomes: [],
      open: null,
      meter_note: null,
      ai_drafted: null,
      linked_procedures: [],
    }) as PmDetail;
  const newest = versions[0] as DocumentFile;
  const list = () => ({
    pm_status: status(),
    owner: { kind: "pm", id: PM, name: "Compressor service" },
    documents: [{ id: "d-1", title: "Lockout steps", newest }],
    instructions: [
      {
        id: "d-1",
        title: "Lockout steps",
        safety: true,
        archived_at: null,
        open: newest,
        use_newest: null,
        status: [],
        state: {
          kind: "issued",
          issued: { ...state.approved, approval },
          waiting:
            state.approved === newest
              ? null
              : { version_id: newest.id, number: newest.number, approve: true },
        },
      },
    ],
    powers: { open: true, edit: true, note: true, approve: true },
    max_file_bytes: 1_000,
  });
  return Object.assign(state, {
    detailNow: detail,
    pmsApi: {
      detail: () => state.detail(),
      intervalProposal: async () => ok({ proposal: null }),
      update: async (_: string, body: Record<string, unknown>) => {
        state.saves.push(body);
        if (body.version !== state.pm.version)
          return refused("version_conflict");
        state.pm = {
          ...state.pm,
          title: String(body.title),
          version: state.pm.version + 1,
        };
        return ok(detail());
      },
      switchOn: async () => {
        state.pm = {
          ...state.pm,
          version: state.pm.version + 1,
          switched_off: false,
          switched_off_reason: null,
        } as PmRow;
        return ok(detail());
      },
    },
    documentsApi: {
      pm: () => state.documents(),
      detail: () => state.history(),
      approvePm: (version: string, digest: string) => {
        state.approvals.push([version, digest]);
        return state.approve();
      },
    },
  });
}
type Hum = ReturnType<typeof hum>;

/** The viewer has the file on screen, and says which copy it is. */
function DocumentViewer({
  file: shown,
  approving,
  onShown,
}: {
  file: DocumentFile;
  approving: boolean;
  onShown: (copy: unknown) => void;
}) {
  standInHooks.useEffect(() => {
    onShown(
      approving
        ? { versionId: shown.id, uri: "file:///copy", digest: shown.digest }
        : null,
    );
  }, [shown.id, approving]);
  return null;
}

const held = (
  server: Hum,
  store = DeviceStore.open(nodeSqliteDriver(":memory:")),
) => {
  if (!store.cursors()[SITE]) pullPm(store, server.pm);
  const refreshNodes = () => {
    data.facts = { ...data.facts, nodes: pmNodesOf(store, SITE) };
  };
  const reader = pmStatusReader(
    () => store,
    SITE,
    store.siteOrigin(SITE),
    server.pmsApi.detail,
    refreshNodes,
    server.documentsApi.detail,
  );
  const data = {
    origin: store.siteOrigin(SITE),
    beginApproval: reader.beginApproval,
    waitForStatus: (id: string, seen?: number) => {
      if (data.origin) store.awaitPmStatus(SITE, id, data.origin, seen);
      refreshNodes();
    },
    rememberStatus: (
      status: PmStatusReceipt,
      command: boolean,
      pending?: string,
    ) => {
      store.rememberPmStatus(status, command, pending);
      data.facts = { ...data.facts, nodes: pmNodesOf(store, SITE) };
    },
    siteId: SITE,
    siteName: "Example Works",
    timeZone: "UTC",
    today: "2026-12-08",
    held: true,
    online: true,
    failed: false,
    facts: {
      nodes: pmNodesOf(store, SITE),
      outcomes: [],
      orders: [],
      assets: [
        {
          id: ASSET,
          name: "Air Compressor AC-2",
          code: "AC-2",
          location: null,
          state: "in_service",
        },
      ],
      siteShare: 0.1,
      meters: new Map(),
    },
    routes: [],
    may: {
      build: true,
      skip: true,
      apply: true,
      editTolerance: false,
    },
    crews: [],
    subTypes: [],
    api: { ...server.pmsApi, detail: reader.detail },
    drafts: { list: () => new Promise(() => {}) },
    partsApi: {},
    me: "Sam Kim",
    reads: server.reads,
    audit: null,
    skip: () => {},
    withdraw: () => true,
    discard: () => {},
    refresh: () => {
      server.synced += 1;
    },
    onLost: () => {},
    meters: { of: () => [], failed: false, retry: () => {}, add: () => null },
  };
  return data;
};

const open = (server: Hum, look: Look = {}, data = held(server)) =>
  openForm(
    {
      file: "pms/PmsScreen.tsx",
      name: "PmsScreen",
      names: {
        RefreshControl: () => null,
        DocumentViewer,
        useDocumentsAccess: () => ({ api: server.documentsApi }),
      },
      props: (closed) => ({
        data,
        startAt: data.facts.nodes[0]?.pm.id,
        from: "more",
        onOpenWorkOrder: () => {},
        onClose: closed,
      }),
      change: async () => {},
      body: "",
    },
    look,
  );

/** The row on top: the PM page under Edit PM has a `Work instructions` row too. */
const rowName = (screen: Screen, starts: string) => {
  const found = screen
    .drawn()
    .parts.filter((p) => typeof p.type !== "function")
    .map((p) => p.props.label)
    .findLast(
      (l): l is string => typeof l === "string" && l.startsWith(starts),
    );
  assert.ok(found, `no ${starts}`);
  return found;
};
const says = (screen: Screen) => screen.says().join("\n");
const toInstruction = async (screen: Screen) => {
  await screen.tap("Edit PM");
  await toPanel(screen);
};
const toPanel = async (screen: Screen) => {
  await screen.last(rowName(screen, "Work instructions"));
  await screen.last(rowName(screen, "Lockout steps"));
};
const back = async (screen: Screen) => {
  await screen.tap("Done");
  await screen.tap(["Cancel", "Close"]);
};
const settled = (screen: Screen) => screen.with({});
const isOff = (screen: Screen) => says(screen).includes(REASON);

const awaitingStatus = (screen: Screen) => {
  assert.ok(screen.says().includes("Switched off"), says(screen));
  assert.ok(!screen.says().includes("[Edit PM]"), says(screen));
  assert.doesNotMatch(says(screen), /^On$|\[Switch (off|on)\]|\[Skip cycle\]/m);
};

const APPROVE = "[Approve v2]";

const pullPm = (
  store: DeviceStore,
  pm: PmRow,
  install = "epoch",
  pending: ReturnType<DeviceStore["readablePmStatuses"]> = [],
) =>
  store.applyPull(
    {
      sites: [SITE],
      install_id: install,
      pages: [
        {
          site_id: SITE,
          cursor: String(pm.version),
          more: false,
          rows: [
            {
              table: "pm",
              row: { ...pm, field_versions: {} } as unknown as ServerRow,
            },
          ],
        },
      ],
    },
    pending,
  );

function phone(server: Hum) {
  const path = join(
    mkdtempSync(join(tmpdir(), "hum-approval-")),
    "phone.sqlite",
  );
  const connect = () => DeviceStore.open(nodeSqliteDriver(path));
  let store = connect();
  const pull = (pm: PmRow, install?: string) => pullPm(store, pm, install);
  pull(server.pm);
  return {
    pull,
    path,
    get store() {
      return store;
    },
    restart() {
      store.close();
      store = connect();
      server.reads = pmReadCache("epoch");
    },
    data() {
      return held(server, store);
    },
  };
}

const legacy = {
  owner: { kind: "pm", id: PM, name: "Compressor service" },
  id: "d-1",
  versions: [file(2), text],
};
const unconfirmed = (screen: Screen) =>
  assert.doesNotMatch(
    says(screen),
    /^On$|Switched off|\[Switch (off|on)\]|\[Skip cycle\]|\[Edit PM\]/m,
  );

describe("replacement approval before PM receipts", () => {
  for (const current of [false, true]) {
    it(`holds Waiting through timeout, old detail and late commit (receipts: ${current})`, async () => {
      const server = hum();
      const device = phone(server);
      if (!current) {
        const documents = server.documents;
        server.documents = async () => {
          const { value } = (await documents()) as {
            value: Record<string, unknown>;
          };
          return ok({ ...value, pm_status: undefined });
        };
        server.detail = async () =>
          ok({ ...server.detailNow(), install_id: undefined });
      }
      const { screen } = await open(server, {}, device.data());
      await toInstruction(screen);
      server.approve = async () => lost;
      await screen.tap("Approve v2");
      assert.ok(says(screen).includes(NO_ANSWER));
      await screen.tap("Back to Work instructions");
      await back(screen);
      await device.data().api.detail(PM);
      server.commit();
      device.restart();
      const cold = await open(server, {}, { ...device.data(), online: false });
      unconfirmed(cold.screen);
      await cold.screen.with({ data: device.data() });
      await settled(cold.screen);
      assert.ok(isOff(cold.screen), says(cold.screen));
      assert.equal(server.approvals.length, 1);
      device.store.close();
    });
  }

  for (const current of [false, true]) {
    it(`restores On and its controls after an issued successor (receipts: ${current})`, async () => {
      const versions = [file(2), text];
      const server = hum({ versions });
      const device = phone(server);
      const data = device.data();
      if (!current)
        server.detail = async () =>
          ok({ ...server.detailNow(), install_id: undefined });
      const { screen } = await open(server, {}, data);
      await toInstruction(screen);
      server.approve = async () => lost;
      await screen.tap("Approve v2");
      assert.ok(says(screen).includes(NO_ANSWER));
      versions.unshift(file(3));
      await data.api.detail(PM);
      assert.equal(device.store.pendingPmStatuses().length, 1);
      // Another actor approves v2 then v3 before this phone reads either.
      const draft = versions.shift();
      assert.ok(draft);
      server.commit();
      versions.unshift(draft);
      server.commit();
      await server.pmsApi.switchOn();
      device.restart();
      const cold = await open(server, {}, { ...device.data(), online: false });
      unconfirmed(cold.screen);
      await cold.screen.with({ data: device.data() });
      await settled(cold.screen);
      assert.match(says(cold.screen), /^On$/m);
      assert.match(says(cold.screen), /\[Switch off\]/);
      assert.equal(device.store.pendingPmStatuses().length, 0);
      device.store.close();
    });
  }

  it("requires a live same-document successor and a subsequent PM read in the active account", async () => {
    const versions = [file(2), text];
    const server = hum({ versions });
    const device = phone(server);
    const target = { document: "d-1", id: "v-2" };
    assert.ok(device.data().beginApproval(PM, 3, target)?.("ambiguous"));
    const old = server.detailNow();
    versions.unshift(file(3));
    server.commit();
    await server.pmsApi.switchOn();
    const issued = server.detailNow();
    const historyAnswer = await server.history();
    assert.equal(historyAnswer.kind, "ok");
    const history = historyAnswer.value;
    const rejects = [
      {
        detail: {
          ...issued,
          instructions: issued.instructions.map((row) => ({
            ...row,
            document_id: "other",
          })),
        },
        history,
      },
      {
        detail: { ...issued, pm: { ...issued.pm, site_id: "other" } },
        history,
      },
      { detail: { ...issued, install_id: "other" }, history },
      { detail: issued, history: { ...history, archived_at: approval.at } },
      {
        detail: issued,
        history: { ...history, owner: { ...history.owner, id: "other" } },
      },
      { detail: issued, history: { ...history, versions: [file(3), text] } },
    ];
    for (const proof of rejects) {
      let reads = 0;
      const reader = pmStatusReader(
        () => device.store,
        SITE,
        "epoch",
        async () => {
          reads++;
          return ok(proof.detail);
        },
        () => {},
        async () => ok(proof.history),
      );
      await reader.detail(PM);
      assert.equal(reads, 1);
      assert.equal(device.store.pendingPmStatuses()[0]?.file, target.id);
    }

    let active: DeviceStore | null = device.store;
    let reads = 0;
    const closed = pmStatusReader(
      () => active,
      SITE,
      "epoch",
      async () => {
        reads++;
        return ok(issued);
      },
      () => {},
      async () => {
        active = null;
        return ok(history);
      },
    );
    await closed.detail(PM);
    assert.equal(reads, 1);
    assert.equal(device.store.pendingPmStatuses()[0]?.file, target.id);

    const priorRead = gate();
    const followUp = gate();
    const dispatched = gate();
    let loaded = 0;
    const reader = pmStatusReader(
      () => device.store,
      SITE,
      "epoch",
      async () => {
        loaded++;
        if (loaded === 1) {
          await priorRead.shut;
          return ok(old);
        }
        if (loaded === 3) {
          dispatched.open();
          await followUp.shut;
        }
        return ok(issued);
      },
      () => {},
      async () => ok(history),
    );
    const stale = reader.detail(PM);
    const fresh = reader.detail(PM);
    await Promise.race([dispatched.shut, fresh]);
    assert.equal(loaded, 3);
    priorRead.open();
    await stale;
    assert.equal(device.store.pendingPmStatuses().length, 1);
    followUp.open();
    await fresh;
    assert.equal(device.store.pendingPmStatuses().length, 0);
    assert.equal(device.store.pmStatuses(SITE).get(PM)?.switched_off, false);
    device.store.close();
  });

  it("lets the person retry the exact file after a request never reached Hum", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    const approve = server.approve;
    server.approve = async () => lost;
    await screen.tap("Approve v2");
    device.restart();
    server.pm = { ...server.pm, version: 4 };
    const data = device.data();
    await data.api.detail(PM);
    pullPm(device.store, server.pm, "epoch", device.store.readablePmStatuses());
    device.restart();
    const reopened = await open(server, {}, device.data());
    unconfirmed(reopened.screen);
    assert.equal(server.approvals.length, 1);
    server.approve = approve;
    await toPanel(reopened.screen);
    await reopened.screen.tap("Approve v2");
    assert.deepEqual(server.approvals, [
      ["v-2", "digest-2"],
      ["v-2", "digest-2"],
    ]);
    assert.equal(device.store.pendingPmStatuses().length, 0);
    assert.equal(device.store.pmStatuses(SITE).get(PM)?.switched_off, true);
    device.store.close();
  });

  it("keeps a manual enable when the direct retry reaches legacy Hum after the first POST", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    server.approve = async () => lost;
    await screen.tap("Approve v2");
    server.commit();
    await server.pmsApi.switchOn();
    server.approve = async () => ok(legacy);
    server.detail = async () =>
      ok({ ...server.detailNow(), install_id: undefined });
    await screen.tap("Approve v2");
    await back(screen);
    device.restart();
    assert.equal(device.store.pendingPmStatuses().length, 0);
    assert.equal(device.store.pmStatuses(SITE).get(PM)?.switched_off, false);
    assert.equal(server.approvals.length, 2);
    device.store.close();
  });

  it("ignores late replies and a mixed snapshot until a post-issuance read", async () => {
    const server = hum();
    const device = phone(server);
    const data = device.data();
    const target = { document: "d-1", id: "v-2" };
    const first = data.beginApproval(PM, 3, target);
    const retry = data.beginApproval(PM, 3, target);
    assert.ok(retry?.("unchanged"));
    assert.equal(
      first?.({
        id: PM,
        site_id: SITE,
        install_id: "epoch",
        version: 4,
        switched_off: true,
      }),
      false,
    );
    assert.equal(
      data.beginApproval(PM, 3, { ...target, id: "v-3" }),
      undefined,
    );
    const old = server.pm;
    server.commit();
    const mixed = { ...server.detailNow(), pm: old };
    let reads = 0;
    server.detail = async () => (++reads === 1 ? ok(mixed) : (lost as never));
    await data.api.detail(PM);
    assert.equal(reads, 2);
    device.restart();
    assert.ok(device.data().facts.nodes[0]?.statusPending);
    await server.pmsApi.switchOn();
    server.detail = async () => ok(server.detailNow());
    await device.data().api.detail(PM);
    assert.equal(device.store.pmStatuses(SITE).get(PM)?.switched_off, false);
    assert.equal(device.store.pendingPmStatuses().length, 0);
    device.store.close();
  });

  it("recovers from SQLite refusing the intent before POST and keeps the draft", async () => {
    const server = hum();
    const device = phone(server);
    const db = nodeSqliteDriver(device.path);
    db.exec(
      "CREATE TRIGGER full BEFORE INSERT ON pm_status_pending BEGIN SELECT RAISE(ABORT,'full'); END",
    );
    const { screen } = await open(server, {}, device.data());
    await screen.tap("Edit PM");
    await screen.type("Title", "Annual service");
    await toPanel(screen);
    await screen.tap("Approve v2");
    assert.equal(server.approvals.length, 0);
    assert.ok(says(screen).includes(NO_ANSWER), says(screen));
    assert.ok(screen.says().includes(APPROVE));
    await screen.tap("Back to Work instructions");
    await screen.tap("Done");
    await screen.tap("Save PM");
    assert.equal(server.saves[0]?.title, "Annual service");
    db.close();
    device.store.close();
  });

  it("guards before dispatch and across a lost reply, both failed reads and a cold reopen", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    const fresh = server.detail;
    const late = gate();
    const old = server.detailNow();
    let stale: Promise<unknown> | undefined;
    server.approve = async () => {
      assert.ok(device.data().facts.nodes[0]?.statusPending);
      server.detail = async () => {
        await late.shut;
        return ok(old);
      };
      stale = device.data().api.detail(PM);
      server.commit();
      server.documents = async () => lost;
      server.detail = async () => lost as never;
      return lost;
    };
    await screen.tap("Approve v2");
    assert.doesNotMatch(says(screen), /Version 2 approved/);
    late.open();
    await stale;
    await back(screen);
    unconfirmed(screen);
    const reopened = await open(server, {}, device.data());
    unconfirmed(reopened.screen);
    device.restart();
    const cold = await open(server, {}, { ...device.data(), online: false });
    unconfirmed(cold.screen);
    await cold.screen.with({ data: device.data() });
    unconfirmed(cold.screen);
    server.detail = fresh;
    const recovered = await open(server, {}, device.data());
    await settled(recovered.screen);
    assert.ok(isOff(recovered.screen), says(recovered.screen));
    device.restart();
    assert.equal(device.data().facts.nodes[0]?.status?.switched_off, true);
    device.store.close();
  });

  it("cancels a refused attempt without cancelling a previous uncertainty", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    server.approve = async () => refused("document_digest_mismatch");
    server.documents = async () => lost;
    server.detail = async () => lost as never;
    await screen.tap("Approve v2");
    assert.equal(device.store.pendingPmStatuses().length, 0);
    const first = device.data().beginApproval(PM);
    const retry = device.data().beginApproval(PM);
    assert.ok(retry?.("unchanged"));
    assert.equal(first?.("unchanged"), false);
    device.restart();
    assert.ok(device.data().facts.nodes[0]?.statusPending);
    device.store.close();
  });

  it("keeps a dispatched attempt through process loss and ignores retired sessions", async () => {
    const server = hum();
    const device = phone(server);
    let current: DeviceStore | null = device.store;
    const reader = pmStatusReader(
      () => current,
      SITE,
      "epoch",
      server.pmsApi.detail,
      () => {},
      server.documentsApi.detail,
    );
    const finish = reader.beginApproval(PM);
    assert.ok(finish);
    server.commit();
    current = null;
    device.restart();
    assert.equal(finish("unchanged"), false);
    assert.ok(device.data().facts.nodes[0]?.statusPending);
    const other = phone(server);
    assert.equal(other.data().facts.nodes[0]?.statusPending, undefined);
    const next = device.data().beginApproval(PM);
    device.store.startRedownload(SITE);
    device.pull(server.pm, "new-install");
    assert.equal(next?.("pending"), false);
    assert.equal(device.store.pendingPmStatuses().length, 0);
    other.store.close();
    device.store.close();
  });

  it("settles only a completed download containing this approval's PM in one access generation", async () => {
    const server = hum();
    const device = phone(server);
    const old = server.pm;
    server.commit();
    const page = (more: boolean, pm?: PmRow, access = 7, site = SITE) => {
      const store = device.store;
      store.applyPull(
        {
          sites: [SITE, "elsewhere"],
          install_id: "epoch",
          access,
          pages: [
            {
              site_id: site,
              more,
              cursor: more ? "partial" : "done",
              rows: pm
                ? [
                    {
                      table: "pm",
                      row: {
                        ...pm,
                        field_versions: {},
                      } as unknown as ServerRow,
                    },
                  ]
                : [],
            },
          ],
        },
        store.readablePmStatuses(),
      );
    };
    const heldBack = () =>
      assert.equal(device.store.pendingPmStatuses().length, 1);
    device.data().beginApproval(PM, old.version + 1)?.("pending");
    page(false, old);
    page(false, { ...old, version: old.version + 1 });
    heldBack();
    device.data().beginApproval(PM)?.("pending");
    server.pm = { ...server.pm, version: 6 };
    page(false, undefined, 7, "elsewhere");
    heldBack();
    device.store.startRedownload(SITE);
    page(true, server.pm);
    heldBack();
    device.store.startRedownload(SITE);
    page(false, old);
    heldBack();
    device.store.startRedownload(SITE);
    page(true, server.pm);
    device.data().beginApproval(PM)?.("pending");
    page(false);
    heldBack();
    device.store.startRedownload(SITE);
    page(true, { ...server.pm, version: 8 });
    page(false, undefined, 8);
    heldBack();
    device.store.startRedownload(SITE);
    page(true, { ...server.pm, version: 12 }, 8);
    device.restart();
    heldBack();
    page(false, undefined, 8, "elsewhere");
    heldBack();
    page(false, undefined, 8);
    device.restart();
    const data = device.data();
    assert.equal(data.facts.nodes[0]?.statusPending, undefined);
    assert.equal(data.facts.nodes[0]?.pm.version, 12);
    server.detail = async () => lost as never;
    const viewer = await open(
      server,
      {},
      {
        ...data,
        may: { ...data.may, build: false, skip: false, apply: false },
      },
    );
    assert.ok(
      viewer.screen.says().includes("Switched off"),
      says(viewer.screen),
    );
    assert.doesNotMatch(
      says(viewer.screen),
      /\[Switch on\]|\[Edit PM\]|\[Skip cycle\]/,
    );
    device.store.close();
  });

  for (const lostReply of [false, true]) {
    it(`holds controls offline after ${lostReply ? "exact issued recovery" : "a receiptless success"} and accepts a fresh enable`, async () => {
      const server = hum();
      const device = phone(server);
      const { screen } = await open(server, {}, device.data());
      await toInstruction(screen);
      server.approve = async () => {
        server.commit();
        const documents = server.documents;
        server.documents = async () => {
          const { value } = (await documents()) as {
            value: Record<string, unknown>;
          };
          return ok({ ...value, pm_status: undefined });
        };
        return lostReply ? lost : ok(legacy);
      };
      server.detail = async () => lost as never;
      await screen.tap("Approve v2");
      assert.match(says(screen), /Version 2 approved/);
      await screen.tap("Done");
      assert.ok(screen.says().includes("[Save PM] dimmed"), says(screen));
      await screen.tap(["Cancel", "Close"]);
      unconfirmed(screen);
      assert.equal(device.data().facts.nodes[0]?.status, undefined);
      device.restart();
      const cold = await open(server, {}, { ...device.data(), online: false });
      unconfirmed(cold.screen);
      await server.pmsApi.switchOn();
      server.detail = async () =>
        ok({ ...server.detailNow(), install_id: undefined });
      await cold.screen.with({ data: device.data() });
      await settled(cold.screen);
      assert.ok(cold.screen.says().includes("[Switch off]"), says(cold.screen));
      device.restart();
      assert.equal(
        device.data().facts.nodes[0]?.status?.version,
        server.pm.version,
      );
    });
  }
  it("retains a legacy manual switch across a late Off and a restart", async () => {
    const server = hum();
    const device = phone(server);
    server.approve = async () => {
      server.commit();
      return ok(legacy);
    };
    server.detail = async () =>
      ok({ ...server.detailNow(), install_id: undefined });
    const enable = server.pmsApi.switchOn;
    server.pmsApi.switchOn = async () => {
      await enable();
      return server.detail();
    };
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    await screen.tap("Approve v2");
    await back(screen);
    const off = server.pm;
    assert.ok(screen.says().includes("[Switch on]"), says(screen));
    await screen.tap("Switch on");
    await screen.last("Switch on");
    device.pull(off);
    device.restart();
    const cold = await open(server, {}, { ...device.data(), online: false });
    assert.ok(cold.screen.says().includes("On"), says(cold.screen));
    assert.doesNotMatch(says(cold.screen), /\[Skip cycle\]/);
  });

  it("keeps a later legacy detail showing someone else's enable across restart", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    server.approve = async () => {
      server.commit();
      return ok(legacy);
    };
    server.detail = async () =>
      ok({ ...server.detailNow(), install_id: undefined });
    await screen.tap("Approve v2");
    await back(screen);
    assert.ok(screen.says().includes("[Switch on]"), says(screen));
    await server.pmsApi.switchOn();
    device.restart();
    const fresh = await open(server, {}, device.data());
    assert.ok(fresh.screen.says().includes("[Switch off]"), says(fresh.screen));
    device.restart();
    assert.equal(device.data().facts.nodes[0]?.status?.switched_off, false);
  });

  it("does not infer another switch-off on a no-op retry", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    server.approve = async () => ok(legacy);
    server.detail = async () =>
      ok({ ...server.detailNow(), install_id: undefined });
    await screen.tap("Approve v2");
    await back(screen);
    assert.ok(screen.says().includes("[Switch off]"), says(screen));
    assert.equal(device.data().facts.nodes[0]?.statusPending, undefined);
  });

  it("ignores a different owner and a mismatched receipt", async () => {
    for (const reply of [
      { ...legacy, owner: { ...legacy.owner, id: "other" } },
      {
        ...legacy,
        pm_status: {
          id: PM,
          site_id: SITE,
          install_id: "other",
          version: 8,
          switched_off: true,
        },
      },
    ]) {
      const server = hum();
      server.approve = async () => ok(reply);
      const { screen } = await open(server);
      await toInstruction(screen);
      server.detail = async () => lost as never;
      await screen.tap("Approve v2");
      await back(screen);
      assert.ok(screen.says().includes("[Switch off]"), says(screen));
    }
  });

  it("keeps a later approval ahead of in-flight reads and settles when a later pull delivers the PM", async () => {
    const server = hum();
    const store = DeviceStore.open(nodeSqliteDriver(":memory:"));
    const data = held(server, store);
    data.waitForStatus(PM);
    const late = gate();
    const answer = server.detailNow();
    server.detail = async () => {
      await late.shut;
      return ok(answer);
    };
    const stale = data.api.detail(PM);
    const page = {
      site_id: SITE,
      cursor: "4",
      more: false,
      rows: [
        {
          table: "pm" as const,
          row: {
            ...server.pm,
            version: 4,
            field_versions: {},
          } as unknown as ServerRow,
        },
      ],
    };
    const engine = new SyncEngine(store, {
      push: async () => {
        throw new Error("unexpected push");
      },
      pull: async () => {
        await late.shut;
        return { sites: [SITE], pages: [page], install_id: "epoch" };
      },
    });
    const pull = engine.pull();
    data.waitForStatus(PM);
    late.open();
    await Promise.all([stale, pull]);
    assert.equal(store.pendingPmStatuses().length, 1);
    store.applyPull(
      { sites: [SITE], pages: [{ ...page, rows: [] }], install_id: "epoch" },
      store.pendingPmStatuses(),
    );
    assert.equal(store.pendingPmStatuses().length, 1);
    page.rows[0] = {
      table: "pm",
      row: {
        ...server.pm,
        version: 5,
        switched_off: true,
        field_versions: {},
      } as unknown as ServerRow,
    };
    assert.ok(await engine.pull());
    assert.equal(pmNodesOf(store, SITE)[0]?.pm.switched_off, true);
    assert.equal(store.pendingPmStatuses().length, 0);
    store.close();
  });

  it("isolates the hold and preserves a newer confirmed switch", () => {
    const server = hum();
    const store = DeviceStore.open(nodeSqliteDriver(":memory:"));
    const data = held(server, store);
    data.waitForStatus(PM);
    assert.equal(held(server).facts.nodes[0]?.statusPending, undefined);
    assert.equal(pmNodesOf(store, "elsewhere").length, 0);
    store.startRedownload(SITE);
    pullPm(store, server.pm, "restored");
    data.waitForStatus(PM);
    assert.equal(store.pendingPmStatuses().length, 0);
    const enabled = {
      id: PM,
      site_id: SITE,
      install_id: "restored",
      version: 7,
      switched_off: false,
    };
    store.rememberPmStatus(enabled, true);
    store.awaitPmStatus(SITE, PM, "restored", 5);
    assert.equal(store.pendingPmStatuses().length, 0);
    assert.deepEqual(store.pmStatuses(SITE).get(PM), enabled);
    store.awaitPmStatus(SITE, PM, "restored", 7);
    assert.equal(store.pendingPmStatuses().length, 1);
    const token = store.pendingPmStatuses()[0]?.token;
    store.rememberPmStatus(
      { ...enabled, version: 9, switched_off: true },
      true,
      token,
    );
    assert.equal(store.pendingPmStatuses().length, 0);
    assert.equal(store.pmStatuses(SITE).get(PM)?.version, 9);
    store.awaitPmStatus(SITE, PM, "restored", 9);
    store.applyPull({ sites: [], pages: [] });
    assert.equal(store.pendingPmStatuses().length, 0);
    store.close();
  });
});

describe("approval receipts on SQLite", () => {
  it("rejects an unseen intermediate On pull and detail while reads are held", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    server.pm = {
      ...server.pm,
      version: 4,
      title: "Monthly compressor service",
    };
    const stale = await server.detail();
    const late = gate();
    let reads = 0;
    server.detail = async () => {
      if (++reads === 3) return lost as never;
      await late.shut;
      return stale;
    };
    await screen.tap("Approve v2");
    await back(screen);
    device.pull(stale.value.pm);
    await screen.with({ data: device.data() });
    awaitingStatus(screen);
    late.open();
    await settled(screen);
    awaitingStatus(screen);
    device.pull({ ...server.pm, version: 6, switched_off: false });
    await screen.with({ data: device.data() });
    assert.ok(screen.says().includes("[Switch off]"), says(screen));
  });

  it("keeps a newer enable that arrives before the approval reply", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    const late = gate();
    const approve = server.approve;
    server.approve = async () => {
      const reply = await approve();
      await late.shut;
      return reply;
    };
    await screen.tap("Approve v2");
    assert.equal(server.pm.switched_off, true);
    const off = await server.detail();
    await server.pmsApi.switchOn();
    device.pull(server.pm);
    await screen.with({ data: device.data() });
    server.detail = async () => off;
    late.open();
    await settled(screen);
    await back(screen);
    assert.ok(screen.says().includes("[Switch off]"), says(screen));
    device.restart();
    const cold = await open(server, {}, { ...device.data(), online: false });
    assert.ok(cold.screen.says().includes("[Skip cycle]"), says(cold.screen));
  });

  it("keeps the second replacement ahead of the first Off after a manual enable and reopen", async () => {
    const server = hum();
    const device = phone(server);
    const first = await open(server, {}, device.data());
    await toInstruction(first.screen);
    await first.screen.tap("Approve v2");
    await back(first.screen);
    device.pull(server.pm);
    await first.screen.with({ data: device.data() });
    await first.screen.tap("Switch on");
    await first.screen.last("Switch on");
    assert.ok(first.screen.says().includes("[Switch off]"));
    const second = hum({ versions: [file(3), file(2), text] });
    second.pm = server.pm;
    second.reads = server.reads;
    const { screen } = await open(
      second,
      {},
      { ...device.data(), api: second.pmsApi },
    );
    assert.ok(screen.says().includes("[Switch off]"), says(screen));
    await toInstruction(screen);
    const late = gate();
    const answer = second.detail;
    let reads = 0;
    second.detail = async () => {
      if (++reads === 3) return lost as never;
      await late.shut;
      return answer();
    };
    await screen.tap("Approve v3");
    await back(screen);
    await screen.with({ data: { ...device.data(), api: second.pmsApi } });
    awaitingStatus(screen);
    late.open();
    await settled(screen);
    assert.ok(screen.says().includes("[Switch on]"), says(screen));
  });

  it("recovers the exact issued approval after a lost reply and survives a restart", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    server.approve = async () => {
      server.commit();
      return lost;
    };
    server.detail = async () => lost as never;
    await screen.tap("Approve v2");
    assert.ok(says(screen).includes("Version 2 approved."));
    await back(screen);
    awaitingStatus(screen);
    device.restart();
    const cold = await open(server, {}, { ...device.data(), online: false });
    awaitingStatus(cold.screen);
  });

  it("keeps a manual enable through restart and a late Off, and respects lost permissions", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    await screen.tap("Approve v2");
    await back(screen);
    const off = server.pm;
    await screen.tap("Switch on");
    await screen.last("Switch on");
    device.pull(off);
    device.restart();
    const cold = await open(server, {}, { ...device.data(), online: false });
    assert.ok(cold.screen.says().includes("On"), says(cold.screen));
    assert.doesNotMatch(
      says(cold.screen),
      /\[Switch (off|on)\]|\[Skip cycle\]/,
    );
    const data = device.data();
    await cold.screen.with({
      data: { ...data, may: { ...data.may, build: false, skip: false } },
    });
    assert.doesNotMatch(
      says(cold.screen),
      /\[Switch (off|on)\]|\[Skip cycle\]|\[Edit PM\]/,
    );
    device.pull(server.pm);
    await cold.screen.with({ data: { ...device.data(), online: false } });
    assert.ok(cold.screen.says().includes("[Skip cycle]"), says(cold.screen));
  });

  it("does not carry receipts across accounts, sites, loss of access or an install restore", () => {
    const server = hum();
    const store = DeviceStore.open(nodeSqliteDriver(":memory:"));
    pullPm(store, server.pm);
    const status = {
      site_id: SITE,
      id: PM,
      version: 6,
      switched_off: true,
      install_id: "epoch",
    };
    store.rememberPmStatus(status, true);
    store.rememberPmStatus(
      { ...status, version: 5, switched_off: false },
      true,
    );
    assert.deepEqual(pmNodesOf(store, SITE)[0]?.status, status);
    assert.equal(store.pmStatuses("other").size, 0);
    assert.equal(held(server).facts.nodes[0]?.status, undefined);
    store.startRedownload(SITE);
    pullPm(store, server.pm, "restored");
    store.rememberPmStatus(status, true);
    assert.equal(pmNodesOf(store, SITE)[0]?.status, undefined);
    store.rememberPmStatus({ ...status, install_id: "restored" }, true);
    assert.equal(store.pmStatuses(SITE).size, 1);
    store.applyPull({ pages: [], sites: [] });
    assert.equal(store.pmStatuses(SITE).size, 0);
    store.close();
  });

  it("drops another install's holds and receipts when a session finds a restore (#1487)", () => {
    const server = hum();
    const store = DeviceStore.open(nodeSqliteDriver(":memory:"));
    store.beginSession("first");
    pullPm(store, server.pm);
    const finish = store.beginPmApproval(SITE, PM, "epoch", 1, {
      document: "d-1",
      id: "v-2",
    });
    assert.ok(finish);
    store.beginSession("second");
    pullPm(store, server.pm, "restored");
    assert.equal(store.pendingPmStatuses().length, 0);
    assert.equal(
      finish({
        site_id: SITE,
        id: PM,
        install_id: "epoch",
        version: 99,
        switched_off: true,
      }),
      false,
    );
    assert.equal(store.pmStatuses(SITE).size, 0);
    assert.equal(store.restorePending(), false);
    store.close();
  });

  it("keeps an unanswered approval's hold while the same install downloads again page by page (#1487)", () => {
    const server = hum();
    const store = DeviceStore.open(nodeSqliteDriver(":memory:"));
    pullPm(store, server.pm);
    const finish = store.beginPmApproval(SITE, PM, "epoch", 1, {
      document: "d-1",
      id: "v-2",
    });
    assert.ok(finish);
    finish("ambiguous");
    // The first session after an app update keeps no earlier identity, then a cursor Hum refuses.
    store.beginSession("first");
    assert.equal(store.restorePending(), true);
    store.startRedownload(SITE);
    store.applyPull(
      {
        sites: [SITE],
        install_id: "epoch",
        pages: [{ site_id: SITE, cursor: "1", more: true, rows: [] }],
      },
      store.readablePmStatuses(),
    );
    assert.equal(store.restorePending(), true);
    assert.equal(store.pendingPmStatuses()[0]?.file, "v-2");
    pullPm(store, server.pm, "epoch", store.readablePmStatuses());
    assert.equal(store.restorePending(), false);
    assert.equal(pmNodesOf(store, SITE)[0]?.retryApproval, "v-2");
    store.close();
  });

  it("uses the current On receipt when a retry follows a manual enable", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    server.approve = async () => {
      server.commit();
      await server.pmsApi.switchOn();
      return ok({
        pm_status: {
          id: PM,
          site_id: SITE,
          install_id: "epoch",
          version: server.pm.version,
          switched_off: false,
        },
      });
    };
    server.detail = async () => lost as never;
    await screen.tap("Approve v2");
    await back(screen);
    assert.ok(screen.says().includes("On"), says(screen));
    assert.doesNotMatch(says(screen), /\[Switch (off|on)\]|\[Skip cycle\]/);
    device.pull(server.pm);
    await screen.with({ data: device.data() });
    assert.ok(screen.says().includes("[Switch off]"), says(screen));
  });

  it("survives a cold offline restart after approval with no PM reply", async () => {
    const server = hum();
    const device = phone(server);
    const { screen } = await open(server, {}, device.data());
    await toInstruction(screen);
    server.detail = async () => lost as never;
    await screen.tap("Approve v2");
    await back(screen);
    awaitingStatus(screen);
    device.restart();
    const cold = await open(server, {}, { ...device.data(), online: false });
    awaitingStatus(cold.screen);
  });
});

describe("a PDF waiting over a PM's imported safety text", () => {
  for (const platform of platforms) {
    it(`${platform}: the approval says it switches the PM off, before Approve`, async () => {
      const { screen } = await open(hum(), { platform });
      await toInstruction(screen);
      const lines = screen.says();
      const warned = lines.indexOf(WARNING);
      assert.ok(warned > 0, lines.join("\n"));
      assert.equal(lines.indexOf(APPROVE), warned + 1);
    });

    it(`${platform}: once approved, the PM page says it is switched off before any sync`, async () => {
      const server = hum();
      const { screen } = await open(server, { platform });
      assert.ok(!isOff(screen));
      await toInstruction(screen);
      await screen.tap("Approve v2");
      assert.deepEqual(server.approvals, [["v-2", "digest-2"]]);
      await back(screen);
      assert.ok(isOff(screen), says(screen));
      assert.ok(server.synced > 0);
    });
  }

  it("warns that a picture can't stand in for the text", async () => {
    const { screen } = await open(
      hum({ versions: [file(2, { mime_type: "image/png" }), text] }),
    );
    await toInstruction(screen);
    assert.ok(says(screen).includes(NOT_PDF));
    assert.ok(!says(screen).includes(WARNING));
  });

  it("says nothing of it where no version is imported text, or the text itself waits", async () => {
    for (const versions of [[file(2), file(1)], [text]]) {
      const server = hum({ versions });
      if (versions.length === 1) server.approved = undefined;
      const { screen } = await open(server);
      await toInstruction(screen);
      assert.match(says(screen), /\[Approve v[12]\]/);
      assert.ok(!says(screen).includes("imported with this PM"));
    }
  });

  it("offers no approval until it knows what the file replaces", async () => {
    const server = hum();
    const answer = server.history;
    server.history = async () => lost;
    const { screen } = await open(server);
    await toInstruction(screen);
    assert.ok(!says(screen).includes(APPROVE));
    server.history = answer;
    await screen.tap("Try again");
    assert.ok(says(screen).includes(WARNING));
    assert.ok(says(screen).includes(APPROVE));
  });
});

describe("the PM after the approval", () => {
  it("stays on once a person switches it on, whatever answers late", async () => {
    const server = hum();
    const { screen } = await open(server);
    await toInstruction(screen);
    const late = gate();
    const answer = server.detail;
    let asked = 0;
    server.detail = async () => {
      const then = await answer();
      // The page's own read is answered; the first after the approval is late.
      if (++asked === 1) await late.shut;
      return then;
    };
    await screen.tap("Approve v2");
    await back(screen);
    assert.ok(isOff(screen), says(screen));
    await screen.tap("Switch on");
    await screen.last("Switch on");
    assert.ok(screen.says().includes("[Switch off]"), says(screen));
    late.open();
    await settled(screen);
    assert.ok(screen.says().includes("[Switch off]"), says(screen));
    assert.equal(
      server.reads.get<PmDetail>(`detail:${PM}`)?.value.pm.switched_off,
      false,
    );
  });

  it("is shown switched off when its answer comes after the form has closed", async () => {
    const server = hum();
    const { screen } = await open(server);
    await toInstruction(screen);
    const late = gate();
    const answer = server.detail;
    let asked = 0;
    server.detail = async () => {
      // The form's own read as it closes gets no answer.
      if (++asked === 3) return lost as never;
      await late.shut;
      return answer();
    };
    await screen.tap("Approve v2");
    await back(screen);
    assert.equal(asked, 3);
    awaitingStatus(screen);
    late.open();
    await settled(screen);
    assert.ok(isOff(screen), says(screen));
    assert.ok(screen.says().includes("[Switch on]"));
  });

  it("does not restore the old On row after failed reads or an offline return", async () => {
    const server = hum();
    const data = held(server);
    const { screen } = await open(server, {}, data);
    await toInstruction(screen);
    const answer = server.detail;
    const old = await server.detail();
    server.detail = async () => lost as never;
    await screen.tap("Approve v2");
    await back(screen);
    awaitingStatus(screen);
    const offline = await open(server, {}, { ...data, online: false });
    awaitingStatus(offline.screen);
    server.detail = async () => old;
    await offline.screen.with({ data });
    awaitingStatus(offline.screen);
    for (const scope of [{ siteId: "s-2" }, { reads: pmReadCache("epoch") }]) {
      const separate = await open(server, {}, { ...held(hum()), ...scope });
      assert.ok(separate.screen.says().includes("[Switch off]"));
    }
    const other = dated({
      id: "other",
      title: "Pump service",
      version: 3,
      switched_off: false,
    });
    const next = await open(
      server,
      {},
      {
        ...data,
        facts: {
          ...data.facts,
          nodes: held(hum()).facts.nodes.map((node) => ({
            ...node,
            pm: other,
          })),
        },
      },
    );
    assert.ok(next.screen.says().includes("[Switch off]"), says(next.screen));
    assert.ok(next.screen.says().includes("# Pump service"));
    server.detail = answer;
    await offline.screen.with({ data: { ...data, online: false } });
    await offline.screen.with({ data });
    assert.ok(
      offline.screen.says().includes("[Switch on]"),
      says(offline.screen),
    );
    assert.ok(next.screen.says().includes("[Switch off]"));
  });

  it("does not trust a pre-approval detail newer than sync, even when it arrives last", async () => {
    const server = hum();
    const data = held(server);
    server.pm = { ...server.pm, version: 4 };
    const { screen } = await open(server, {}, data);
    await toInstruction(screen);
    const before = await server.detail();
    const late = gate();
    let reads = 0;
    server.detail = async () => {
      if (++reads !== 1) return lost as never;
      await late.shut;
      return before;
    };
    await screen.tap("Approve v2");
    await back(screen);
    awaitingStatus(screen);
    await screen.with({ data: held(server) });
    assert.ok(screen.says().includes("[Switch on]"), says(screen));
    late.open();
    await settled(screen);
    assert.ok(isOff(screen), says(screen));
    assert.ok(screen.says().includes("[Switch on]"));
  });

  it("leaves an ordinary approval on without a PM reply", async () => {
    const server = hum({ versions: [file(2), file(1)] });
    const { screen } = await open(server);
    await toInstruction(screen);
    server.detail = async () => lost as never;
    await screen.tap("Approve v2");
    await back(screen);
    assert.ok(screen.says().includes("On"));
    assert.ok(screen.says().includes("[Switch off]"));
  });

  it("keeps what was typed, and saves it over the version the approval made", async () => {
    const server = hum();
    const { screen } = await open(server);
    await screen.tap("Edit PM");
    await screen.type("Title", "Yearly compressor service");
    await toPanel(screen);
    await screen.tap("Approve v2");
    await screen.tap("Done");
    await screen.tap("Save PM");
    assert.deepEqual(
      server.saves.map((body) => [body.version, body.title]),
      [[4, "Yearly compressor service"]],
    );
    assert.ok(isOff(screen), says(screen));
  });

  it("holds Save PM until the PM is read again", async () => {
    const server = hum();
    const { screen } = await open(server);
    await toInstruction(screen);
    const late = gate();
    const answer = server.detail;
    server.detail = async () => {
      await late.shut;
      return answer();
    };
    await screen.tap("Approve v2");
    await screen.tap("Done");
    assert.ok(screen.says().includes("[Save PM] dimmed"), says(screen));
    late.open();
    await settled(screen);
    assert.ok(screen.says().includes("[Save PM]"), says(screen));
  });

  it("still refuses to save over a field someone else changed meanwhile", async () => {
    const server = hum();
    const { screen } = await open(server);
    await screen.tap("Edit PM");
    await screen.type("Title", "Yearly compressor service");
    await toPanel(screen);
    server.pm = { ...server.pm, version: 4, interval_days: 30 };
    await screen.tap("Approve v2");
    await screen.tap("Done");
    await screen.tap("Save PM");
    assert.deepEqual(
      server.saves.map((body) => body.version),
      [3],
    );
    assert.equal(server.pm.interval_days, 30);
  });
});

describe("an approval Hum refused or never answered", () => {
  it("changes nothing where the version still waits", async () => {
    const server = hum();
    server.approve = async () => lost;
    const { screen } = await open(server);
    await toInstruction(screen);
    await screen.tap("Approve v2");
    assert.ok(says(screen).includes(NO_ANSWER));
    assert.ok(says(screen).includes(WARNING));
    assert.ok(says(screen).includes(APPROVE));
    await screen.tap("Back to Work instructions");
    await back(screen);
    assert.ok(!isOff(screen));
  });

  it("counts as approved when Hum then shows that exact file issued", async () => {
    const server = hum();
    server.approve = async () => {
      server.commit();
      return lost;
    };
    const { screen } = await open(server);
    await toInstruction(screen);
    await screen.tap("Approve v2");
    assert.ok(says(screen).includes("Version 2 approved."), says(screen));
    await back(screen);
    assert.ok(isOff(screen), says(screen));
  });

  it("claims nothing when Hum can't be read either, and still reads the PM again", async () => {
    const server = hum();
    server.approve = async () => {
      server.commit();
      server.documents = async () => lost;
      return lost;
    };
    const { screen } = await open(server);
    await toInstruction(screen);
    await screen.tap("Approve v2");
    assert.ok(!says(screen).includes("Version 2 approved."));
    assert.ok(!says(screen).includes(APPROVE));
    assert.equal(server.approvals.length, 1);
    await back(screen);
    assert.ok(isOff(screen), says(screen));
  });

  it("says why when someone else settled it first, and shows the PM as it is now", async () => {
    const server = hum();
    server.approve = async () => {
      server.commit();
      server.approved = file(3);
      server.documents = async () => {
        const now = list3();
        return ok(now);
      };
      return refused("document_version_not_waiting");
    };
    const list3 = () => ({
      owner: { kind: "pm", id: PM, name: "Compressor service" },
      documents: [{ id: "d-1", title: "Lockout steps", newest: file(3) }],
      instructions: [
        {
          id: "d-1",
          title: "Lockout steps",
          safety: true,
          archived_at: null,
          open: file(3),
          use_newest: null,
          status: [],
          state: {
            kind: "issued",
            issued: { ...file(3), approval },
            waiting: null,
          },
        },
      ],
      powers: { open: true, edit: true, note: true, approve: true },
      max_file_bytes: 1_000,
    });
    const { screen } = await open(server);
    await toInstruction(screen);
    await screen.tap("Approve v2");
    assert.ok(says(screen).includes("You can’t approve this version now"));
    await screen.tap("Back to Work instructions");
    await back(screen);
    assert.ok(isOff(screen), says(screen));
  });
});
