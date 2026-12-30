import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DocumentFile,
  InstructionRow,
  OwnerDocuments,
} from "@hum/session";
import type { PmDetail } from "../src/pms/api.ts";
import { pmReadCache } from "../src/pms/contents.ts";
import { type Look, platforms } from "./draw-part.ts";
import { openForm, type Screen } from "./form-exits-1363.ts";
import { dated, entryOf, data as pmData } from "./phone-pms-1355-samples.ts";
import { ASSET, PM } from "./pm-meter-519-samples.ts";
import { standInHooks } from "./render-bar.ts";

// #1750 on the phone: Edit PM's `Work instructions` row said there were none
// while the page behind it listed three waiting for approval, all reading the
// same. The PM's own detail lists only issued versions; what waits is in its
// documents, which Hum answers by role.

type List = OwnerDocuments<"pm">;
type Answered<T> =
  | { kind: "ok"; value: T }
  | { kind: "unreachable" }
  | { kind: "refused"; error: { error: string } };

const TITLE = "Press guard inspection";
const NONE = "No work instructions";
const PENDING = "Safety procedure not approved yet";

const file = (id: string, number: number, over: Partial<DocumentFile> = {}) =>
  ({
    id: `${id}-v${number}`,
    number,
    file_name: `${id}.pdf`,
    mime_type: "application/pdf",
    byte_size: 3,
    verified_at: "2026-12-08T10:41:00.000Z",
    created_by_name: "Ana Ruiz",
    digest: `digest-${id}-${number}`,
    part_size: 3,
    ...over,
  }) satisfies DocumentFile;

type Row = InstructionRow & { newest: DocumentFile };
const row = (
  id: string,
  over: { title?: string; safety?: boolean; newest?: DocumentFile },
  state: (newest: DocumentFile) => InstructionRow["state"],
): Row => {
  const newest = over.newest ?? file(id, 1);
  return {
    id,
    title: over.title ?? TITLE,
    safety: over.safety ?? true,
    archived_at: null,
    state: state(newest),
    open: { ...newest, approval: null },
    use_newest: null,
    status: [],
    newest,
  };
};
const waitingOf = (newest: DocumentFile) => ({
  version_id: newest.id,
  number: newest.number,
  approve: true,
});
const pending = (id: string, newest?: DocumentFile) =>
  row(id, newest ? { newest } : {}, (n) => ({
    kind: "unapproved",
    waiting: waitingOf(n),
  }));
const guide = row(
  "guide",
  { title: "Lubrication guide", safety: false, newest: file("guide", 3) },
  (n) => ({ kind: "issued", issued: { ...n, approval: null }, waiting: null }),
);
/** v2 is issued, v3 waits. */
const replaced = row("isolation", { newest: file("isolation", 3) }, (n) => ({
  kind: "issued",
  issued: {
    ...file("isolation", 2),
    approval: { at: n.verified_at, by_name: "Sam Kim", role: "Supervisor" },
  },
  waiting: waitingOf(n),
}));

const three = [
  pending("guard-front"),
  pending(
    "guard-rear",
    file("guard-rear", 1, { created_by_name: "Luis Ortega" }),
  ),
  pending(
    "guard-side",
    file("guard-side", 1, { verified_at: "2026-12-09T07:05:00.000Z" }),
  ),
];

/** As Hum answers: a field role gets no row or version that waits. */
const answer = (rows: Row[], manages = true): List => {
  const seen = manages
    ? rows
    : rows.flatMap((r) =>
        r.state.kind === "issued"
          ? [{ ...r, state: { ...r.state, waiting: null } }]
          : [],
      );
  return {
    owner: { kind: "pm", id: PM, name: "Press guard inspection" },
    documents: seen.map(({ id, title, newest }) => ({
      id,
      title,
      owner: { kind: "pm", id: PM, name: "Press guard inspection" },
      newest,
      open_notes: 0,
      archived_at: null,
      keep_on_phones: false,
    })),
    instructions: seen.map(({ newest: _, ...r }) => r),
    powers: {
      open: true,
      edit: manages,
      note: true,
      approve: manages,
      use_version: false,
      keep_on_phones: false,
    },
    max_file_bytes: 1_000,
  };
};

const detailOf = (rows: Row[], linked: string[] = []) =>
  ({
    pm: dated({ version: 3 }),
    version: null,
    instructions: [
      ...rows.flatMap((r) =>
        r.state.kind === "issued" && !linked.includes(r.id)
          ? [{ id: r.id, title: r.title, safety: r.safety, of: r.state.issued }]
          : [],
      ),
      ...linked.map((id) => ({
        id,
        title: "Linked isolation",
        safety: true,
        of: file(id, 4),
      })),
    ].map(({ id, title, safety, of }) => ({
      document_id: id,
      version_id: of.id,
      number: of.number,
      title,
      safety,
      file_name: of.file_name,
    })),
    outcomes: [],
    open: null,
    meter_note: null,
    ai_drafted: null,
    linked_procedures: linked,
  }) as unknown as PmDetail;

function hum(rows: Row[], linked: string[] = []) {
  const state = {
    reads: pmReadCache(),
    pm: async (): Promise<Answered<List>> => ({
      kind: "ok",
      value: answer(rows),
    }),
    detail: async (id: string) => ({
      kind: "ok",
      value: { id, versions: rows.map((r) => r.newest) },
    }),
    approvePm: async () => ({ kind: "ok", value: { versions: [] } }),
  };
  state.reads.put(`detail:${PM}`, detailOf(rows, linked), new Date());
  return state;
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
    if (approving)
      onShown({ versionId: shown.id, uri: "file:///c", digest: shown.digest });
  }, [shown.id, approving]);
  return null;
}

const editor = async (server: Hum, look: Look = {}, online = true) => {
  const pm = dated({ version: 3, title: TITLE });
  const props = {
    data: pmData({
      siteId: "s-1",
      online,
      timeZone: "UTC",
      today: "2026-12-10",
      facts: {
        siteShare: 0.1,
        assets: [{ id: ASSET, name: "Press P-4", code: "P-4" }],
        nodes: [],
      },
      reads: server.reads,
      meters: { of: () => [], failed: false, retry: () => {}, add: () => null },
      beginApproval: () => undefined,
      drafts: { list: () => new Promise(() => {}) },
      api: {
        detail: async () => ({
          kind: "ok",
          value: server.reads.get<PmDetail>(`detail:${PM}`)?.value,
        }),
      },
      onLost: () => {},
    }),
    entry: entryOf(pm),
    onSaved: () => {},
    onInstructionsChanged: async () => {},
    onGone: () => {},
  };
  const { screen } = await openForm(
    {
      file: "pms/PmForm.tsx",
      name: "PmForm",
      names: {
        RefreshControl: () => null,
        DocumentViewer,
        useDocumentsAccess: () => ({ api: server }),
      },
      props: (onClose) => ({ ...props, onClose }),
      change: async () => {},
      body: "",
    },
    look,
  );
  await screen.with({});
  return {
    screen,
    online: (now: boolean) =>
      screen.with({ data: { ...props.data, online: now } }),
  };
};

const labels = (screen: Screen, starts: string) =>
  screen
    .drawn()
    .parts.filter((p) => typeof p.type !== "function")
    .map((p) => p.props.label)
    .filter((l): l is string => typeof l === "string" && l.startsWith(starts));
const summary = (screen: Screen) => {
  const [label] = labels(screen, "Work instructions");
  assert.ok(label, screen.says().join("\n"));
  return label.replace(/^Work instructions(, )?/, "");
};

describe("Edit PM's Work instructions row (#1750)", () => {
  for (const platform of platforms)
    it(`${platform}: counts what waits, and the page tells the rows apart`, async () => {
      const { screen } = await editor(hum(three), { platform });
      assert.equal(summary(screen), "3 waiting for approval");
      await screen.last(labels(screen, "Work instructions")[0] as string);
      const rows = labels(screen, TITLE);
      assert.deepEqual(rows, [
        `${TITLE}, ${PENDING}\nguard-front.pdf · Ana Ruiz · 8 Dec 2026, 10:41`,
        `${TITLE}, ${PENDING}\nguard-rear.pdf · Luis Ortega · 8 Dec 2026, 10:41`,
        `${TITLE}, ${PENDING}\nguard-side.pdf · Ana Ruiz · 9 Dec 2026, 07:05`,
      ]);
    });

  it("says none only when nothing is issued and nothing waits", async () => {
    const { screen } = await editor(hum([]));
    assert.equal(summary(screen), NONE);
  });

  it("keeps the issued versions beside the count", async () => {
    const mixed = await editor(hum([guide, ...three]));
    assert.equal(
      summary(mixed.screen),
      "Lubrication guide · Version 3\n3 waiting for approval",
    );
    const newer = await editor(hum([replaced]));
    assert.equal(
      summary(newer.screen),
      `${TITLE} · Version 2 · Approved safety procedure\n1 waiting for approval`,
    );
    const linked = await editor(hum([guide, ...three], ["other-pm"]));
    assert.equal(
      summary(linked.screen),
      "Lubrication guide · Version 3 and 1 more\n3 waiting for approval",
    );
    const issued = await editor(hum([guide]));
    assert.equal(summary(issued.screen), "Lubrication guide · Version 3");
  });

  it("claims none for nobody it could not ask: offline, failed or refused", async () => {
    const offline = await editor(hum(three), {}, false);
    assert.equal(summary(offline.screen), "No connection");
    const failed = hum(three);
    failed.pm = async () => ({ kind: "unreachable" });
    assert.equal(summary((await editor(failed)).screen), "Couldn’t load this");
    // What the PM issues is known without its documents.
    const known = await editor(hum([guide, ...three]), {}, false);
    assert.equal(summary(known.screen), "Lubrication guide · Version 3");
  });

  it("keeps the last count offline, and reads it again once back", async () => {
    const server = hum(three);
    const { screen, online } = await editor(server);
    await online(false);
    assert.equal(summary(screen), "3 waiting for approval");
    server.pm = async () => ({ kind: "ok", value: answer(three.slice(1)) });
    await online(true);
    await screen.with({});
    assert.equal(summary(screen), "2 waiting for approval");
  });

  it("counts again after an approval, however soon the person goes back", async () => {
    const server = hum(three);
    const { screen } = await editor(server);
    await screen.last(labels(screen, "Work instructions")[0] as string);
    await screen.last(labels(screen, TITLE)[0] as string);
    let settle = () => {};
    const slow = new Promise<void>((done) => {
      settle = done;
    });
    server.pm = async () => {
      await slow;
      return { kind: "ok", value: answer(three.slice(1)) };
    };
    await screen.tap("Approve v1");
    await screen.tap("Done");
    settle();
    await screen.with({});
    assert.equal(summary(screen), "2 waiting for approval");
  });

  it("drops what waits once the role or the access is lost", async () => {
    const server = hum([guide, ...three]);
    const { screen, online } = await editor(server);
    assert.match(summary(screen), /3 waiting/);
    await online(false);
    server.pm = async () => ({
      kind: "ok",
      value: answer([guide, ...three], false),
    });
    await online(true);
    await screen.with({});
    assert.equal(summary(screen), "Lubrication guide · Version 3");

    const refused = hum(three);
    const lost = await editor(refused);
    await lost.online(false);
    refused.pm = async () => ({
      kind: "refused",
      error: { error: "not_found" },
    });
    await lost.online(true);
    await lost.screen.with({});
    assert.doesNotMatch(summary(lost.screen), /waiting/);
  });
});
