import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import type { DocumentFile, PmRow } from "@hum/session";
import type { PmDetail } from "../src/pms/api.ts";
import { pmReadCache } from "../src/pms/contents.ts";
import type { PmNode } from "../src/pms/store.ts";
import { type Look, platforms } from "./draw-part.ts";
import { openForm, type Screen } from "./form-exits-1363.ts";
import { dated } from "./phone-pms-1355-samples.ts";
import { ASSET, PM } from "./pm-meter-519-samples.ts";
import { standInHooks } from "./render-bar.ts";

// #1484 on the phone: approving a PDF over a PM's imported safety text switches
// the PM off. The approval says so first, and the PM page says so after.
// Hum here is a stand-in that keeps its own copy, and no sync ever arrives.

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
      return ok({});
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
    history: async (): Promise<unknown> => ok({ id: "d-1", versions }),
    documents: async (): Promise<unknown> => ok(list()),
    saves: [] as Record<string, unknown>[],
    synced: 0,
    approvals: [] as string[][],
    reads: pmReadCache(),
  };
  const detail = () =>
    ({
      pm: state.pm,
      version: null,
      instructions: [],
      outcomes: [],
      open: null,
      meter_note: null,
      ai_drafted: null,
      linked_procedures: [],
    }) as PmDetail;
  const newest = versions[0] as DocumentFile;
  const list = () => ({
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

const held = (server: Hum) => ({
  siteId: "s-1",
  siteName: "Example Works",
  timeZone: "UTC",
  today: "2026-12-08",
  held: true,
  online: true,
  failed: false,
  facts: {
    nodes: [
      {
        pm: server.pm,
        firstMeter: true,
        sync: "synced",
        skip: null,
        refusal: null,
      } as unknown as PmNode,
    ],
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
  api: server.pmsApi,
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
});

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

const rowName = (screen: Screen, starts: string) => {
  const found = screen
    .drawn()
    .parts.map((p) => p.props.label)
    .find((l): l is string => typeof l === "string" && l.startsWith(starts));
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
  assert.doesNotMatch(says(screen), /^On$|\[Switch (off|on)\]|\[Skip cycle\]/m);
};

const APPROVE = "[Approve v2]";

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
    for (const scope of [{ siteId: "s-2" }, { reads: pmReadCache() }]) {
      const separate = await open(server, {}, { ...data, ...scope });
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
          nodes: data.facts.nodes.map((node) => ({ ...node, pm: other })),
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
