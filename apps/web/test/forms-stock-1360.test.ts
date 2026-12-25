import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { t as shared } from "@hum/i18n/session";
import { t } from "@hum/i18n/web";
import {
  countRegisterWords,
  createPartVendorState,
  currentSite,
  kitWords,
  MAX_FLAG_NAME_LENGTH,
  MAX_FLAG_NOTE_LENGTH,
  MAX_FLAG_REASON_LENGTH,
  pmControlText,
  pmDraftReviewCopy,
  sampleSession,
  stockTargetWords,
  transferClient,
  transferWords,
  type VendorSummary,
  vendorCopy,
  vendorFieldError,
} from "@hum/session";
import {
  actor,
  kitFixture,
} from "../../../packages/session/test/part-kit-fixture.ts";
import {
  id,
  reservationFixture,
} from "../../../packages/session/test/reservation-fixture.ts";
import {
  type Drawn,
  elements,
  type Mounted,
  mount,
  nameOf,
  one,
  unmountAll,
} from "./drive-component.ts";
import {
  dismiss,
  field,
  leave,
  mountPart,
  open,
  problem,
  question,
  send,
  settle,
  type,
} from "./drive-form.ts";

const { partsCopy } = await import("../src/parts-copy.ts");
const parts = await import("../src/parts/PartDialogs.tsx");
const { BinCountDialog } = await import("../src/parts/BinCountDialog.tsx");
const { LinkPartDialog } = await import("../src/parts/LinkPartDialog.tsx");
const { VendorOffers } = await import("../src/parts/VendorOffers.tsx");
const { VendorEditor } = await import("../src/parts/VendorEditor.tsx");
const { SerialRepair } = await import("../src/parts/SerialRepair.tsx");
const { PartIssues } = await import("../src/parts/PartIssues.tsx");
const { Transfers } = await import("../src/parts/Transfers.tsx");
const { AssignBinCount } = await import(
  "../src/work-orders/AssignBinCount.tsx"
);
const { PartsRequired } = await import("../src/work-orders/PartsRequired.tsx");
const { PartKit } = await import("../src/work-orders/PartKit.tsx");
const { flagsCopy } = await import("../src/flags-copy.ts");
const { assetTypesCopy } = await import("../src/asset-types-copy.ts");
const { Modal, TypeDialog } = await import(
  "../src/asset-types/TypeDialogs.tsx"
);
const { FlagDialogs } = await import("../src/flags/FlagsUI.tsx");
const { ResetDialog } = await import("../src/meters/MeterDialogs.tsx");
const { SkipDialog } = await import("../src/pms/PmDialogs.tsx");
const { PmControlDialog } = await import("../src/pms/PmSwitch.tsx");
const { PmIntervalDialog } = await import("../src/pms/PmIntervalDialogs.tsx");
const { PmDraftRejectDialog } = await import(
  "../src/pms/pm-drafts/PmDraftReject.tsx"
);

const SITE = id(2);
const HERE = currentSite(sampleSession).id;
const bin = {
  id: id(5),
  bin_id: id(8),
  bin_name: "B1",
  storeroom_id: id(7),
  storeroom_name: "North",
  on_hand: 2,
  available: 1,
  reserved: 1,
  on_order: 0,
};
const totals = { on_hand: 2, available: 1, reserved: 1, on_order: 0 };
const part = {
  id: id(6),
  site_id: SITE,
  scope: "local",
  name: "Filter",
  code: "AF-220",
  qr_token: "pAAAAAAAAAAAAAAAAAAAAAA",
  description: null,
  manufacturer: null,
  manufacturer_part_number: null,
  stock_unit: "ea",
  totals,
  storerooms: [{ id: id(7), name: "North", totals, bins: [bin] }],
};
const proposal = {
  id: "32d7",
  pm_id: "8dc9",
  version: 4,
  from_interval_days: 90,
  to_interval_days: 60,
  from_meter_interval: null,
  to_meter_interval: null,
  direction: "shorter",
  evidence: {
    cycles: 4,
    since: "2026-02-06",
    until: "2026-11-03",
    asset: { id: "a1", name: "Air Compressor AC-2", code: "AST-0001" },
    meter: null,
    check: null,
    reading: null,
    work_orders: [],
  },
};

/** Requests a form sent, none of which gets an answer. */
let sent = 0;
let closed = 0;
const unanswered = () => {
  sent += 1;
  return new Promise<never>(() => {});
};
const onClose = () => {
  closed += 1;
};

const realFetch = globalThis.fetch;
/** What a read answers, by a piece of its address. */
let reads: Record<string, unknown> = {};
beforeEach(() => {
  sent = 0;
  closed = 0;
  reads = {};
  globalThis.fetch = async (input, init) => {
    if ((init?.method ?? "GET") !== "GET") return unanswered();
    const found = Object.keys(reads).find((path) =>
      String(input).includes(path),
    );
    return found
      ? Response.json(reads[found])
      : Response.json({ error: "not_found" }, { status: 404 });
  };
});
afterEach(() => {
  unmountAll();
  globalThis.fetch = realFetch;
});

/** A form on its own, as the page that opens it draws it. */
const form = (component: unknown, props: object) =>
  mount(component as Drawn["type"], {
    online: true,
    onClose,
    onSaved() {},
    onSignedOut() {},
    ...props,
  });
const press = (page: Mounted, match: (element: Drawn) => boolean) => {
  const found = elements(page.tree()).find(match);
  assert.ok(found, "nothing to press");
  found.props.onClick?.({});
};
const labelled = (words: string) => (element: Drawn) =>
  element.type === "button" &&
  [element.props.children].flat().some((child) => child === words);
/** Opens a section, waits for what it reads and presses this. */
async function section(
  component: unknown,
  props: object,
  opens: (element: Drawn) => boolean,
) {
  const page = form(component, props);
  page.tree();
  await settle();
  // One that keeps its answer in a model is drawn again for it.
  page.update({ online: true, ...props });
  press(page, opens);
  return page;
}

/** The vendor editor with the state its section keeps for it. */
function vendor(
  start: (owner: ReturnType<typeof createPartVendorState>) => void,
): Mounted {
  const owner = createPartVendorState({
    link: unanswered,
    addVendor: unanswered,
  } as unknown as Parameters<typeof createPartVendorState>[0]);
  start(owner);
  const props = () => ({
    owner: { ...owner, closeEditor: onClose },
    state: owner.snapshot(),
    unit: "ea",
    currency: "USD",
    online: true,
    mayEdit: true,
    mayEditShared: true,
  });
  const page = mount(VendorEditor as Drawn["type"], props());
  return {
    ...page,
    tree() {
      page.update(props());
      return page.tree();
    },
  };
}
/** A transfer's section and its dialog, over the model the section keeps. */
async function transfer(answer: (body: object) => unknown = unanswered) {
  let made = 20;
  const stocked = { ...part, site_id: HERE };
  const room = {
    id: id(7),
    site_id: HERE,
    name: "North",
    description: null,
    bins: [
      { id: bin.bin_id, storeroom_id: id(7), name: "B1", part_count: 1 },
      { id: id(3), storeroom_id: id(7), name: "C1", part_count: 0 },
    ],
  };
  const api = transferClient(
    async (path, body) => {
      if (body) return answer(body);
      if (path.includes("part-transfers")) return { transfers: [] };
      return path.endsWith("/storerooms")
        ? { storerooms: [room] }
        : { part: stocked };
    },
    () => id(++made),
  );
  const session = { ...sampleSession, rolesAt: { D02: ["Storekeeper"] } };
  const props = {
    site: HERE,
    session,
    part: stocked,
    api,
    signedOut() {},
    updated() {},
  };
  const stock = await section(
    Transfers,
    props,
    labelled(transferWords.heading),
  );
  // Its answers are in the model, so it is drawn again for them.
  stock.update({ online: true, ...props });
  const { model } = one(stock.tree(), "TransferDialog").props;
  const page = mountPart(stock, "TransferDialog", {
    redraw: true,
    props: {
      model: {
        ...(model as object),
        choose: (chosen: string | null) =>
          chosen === null
            ? onClose()
            : (model as { choose(id: string): void }).choose(chosen),
      },
    },
  });
  await settle();
  return { stock, page };
}
/** A work order whose reservations and kit never answer a write. */
function orderHost() {
  const host = reservationFixture();
  const kit = {
    result: { kit: kitFixture() },
    api: { pending: () => null, submit: unanswered },
  };
  Object.assign(host.source, { viewerId: actor, commit: unanswered, kit });
  return host;
}

const reason = (
  component: unknown,
  label: string,
  props: object,
  tooLong = pmControlText.reasonTooLong(),
): Form => ({
  open: () => form(component, props),
  label,
  value: "Belt is still good",
  wrong: ["x".repeat(501), tooLong],
});

interface Form {
  open: () => Mounted | Promise<Mounted>;
  label: string;
  value: string;
  /** What else a save needs. */
  rest?: Record<string, string>;
  /** The list a save needs one chosen from. */
  chosen?: string;
  /** A value this field refuses, and what it says then. */
  wrong?: [value: string, says: string];
  /** Its button waits for right values, so a wrong one can't be sent at all. */
  shut?: boolean;
}

const forms: Record<string, Form> = {
  "Add part": {
    open: () =>
      form(parts.AddPartDialog, {
        siteId: SITE,
        api: { createPart: unanswered },
        perms: { mayEditLocal: true, mayEditShared: true },
      }),
    label: partsCopy.addPartDialog.nameLabel,
    value: "Seal",
    rest: { [partsCopy.addPartDialog.stockUnitLabel]: "ea" },
  },
  "Stock targets": {
    open: () =>
      form(parts.StockTargetsDialog, {
        room: "North",
        unit: "ea",
        targets: { minimum: 1, maximum: 4, version: 2 },
        save: unanswered,
      }),
    label: stockTargetWords.minimum(),
    value: "2",
    wrong: ["two", stockTargetWords.invalid()],
  },
  "Add bin": {
    open: () =>
      form(parts.AddBinDialog, {
        siteId: SITE,
        siteName: "Plant 1",
        part: { ...part, storerooms: [] },
        storerooms: [
          { id: id(7), name: "North", bins: [{ id: id(8), name: "B1" }] },
          { id: id(9), name: "South", bins: [{ id: id(3), name: "C1" }] },
        ],
        api: { placePartInBin: unanswered },
      }),
    label: partsCopy.addBinDialog.storeroomLabel,
    value: id(9),
  },
  "Link a part": {
    open: () =>
      form(LinkPartDialog, {
        siteId: SITE,
        targetKind: "asset",
        targetName: "AC-2",
        alreadyLinkedIds: new Set(),
        api: {
          listParts: async () => ({ ok: true, value: { parts: [part] } }),
        },
        onSubmitLink: unanswered,
      }),
    chosen: "parts-fit-picker-btn",
    label: partsCopy.fit.noteLabel,
    value: "Two per change",
  },
  "Count a bin": {
    open: () =>
      form(BinCountDialog, {
        siteId: SITE,
        siteName: "Plant 1",
        part: "Filter",
        unit: "ea",
        bin,
        balanceVersion: 3,
      }),
    label: partsCopy.binCount.quantity,
    value: "4",
    rest: { [partsCopy.binCount.reason]: "Weekly count" },
    wrong: ["four", countRegisterWords.quantityError],
  },
  "New vendor": {
    open: () => vendor((owner) => owner.addVendor("local")),
    label: vendorCopy.vendorName,
    value: "Seal Supply",
  },
  "Vendor terms": {
    open: () =>
      vendor((owner) =>
        owner.editTerms({ id: id(9), name: "Seal Supply" } as VendorSummary),
      ),
    label: vendorCopy.packSize,
    value: "12",
    wrong: ["0", vendorFieldError("pack_size")],
  },
  "Assign a bin count": {
    open: async () => {
      reads["bin-count-assignment"] = {
        guests: [{ id: id(3), name: "Alex Doe" }],
        bins: [{ part_name: "Filter", ...bin }],
        assignment: null,
      };
      return mountPart(
        await section(
          AssignBinCount,
          { order: id(1), label: "WO-1" },
          labelled(t("web.work-orders.assignBinCount.open")),
        ),
        "Confirmation",
        { props: { close: onClose } },
      );
    },
    label: t("web.work-orders.assignBinCount.pickGuest"),
    value: id(3),
    rest: { [t("web.work-orders.assignBinCount.pickBin")]: id(5) },
  },
  "Link a repair cost": {
    open: async () => {
      reads["serial-repair"] = {
        asset: "AC-2",
        installed: [],
        removed: [
          {
            id: id(3),
            serial: "EX-001",
            part: "Filter",
            expense: null,
            can_link: true,
          },
        ],
        expenses: [{ id: id(4), description: "Bearing kit" }],
      };
      return mountPart(
        await section(
          SerialRepair,
          { site: SITE, order: id(1), code: "WO-1", revision: 0 },
          labelled(shared("session.serial-spare.linkCost")),
        ),
        "RepairDialog",
        { props: { close: onClose } },
      );
    },
    label: shared("session.serial-spare.linkedCost"),
    value: id(4),
  },
  "Issue a part": {
    open: async () => {
      reads["part-issues"] = { issues: [] };
      reads["/assets"] = { assets: [] };
      return mountPart(
        await section(
          PartIssues,
          { site: SITE, mayIssue: true, mayReturn: true, part },
          labelled(shared("session.part-issue.issue")),
        ),
        "MovementDialog",
        { props: { onClose } },
      );
    },
    label: shared("session.part-issue.quantity"),
    value: "2",
    rest: {
      [shared("session.part-issue.asset")]: id(3),
      [shared("session.part-issue.reason")]: "Leaking seal",
    },
    wrong: ["two", shared("session.part-issue.invalid")],
  },
  "Transfer stock": {
    open: async () => (await transfer()).page,
    label: transferWords.qty,
    value: "2",
    rest: { [transferWords.bin]: id(3) },
    wrong: ["9", transferWords.invalid],
    shut: true,
  },
  "Reserve a part": {
    open: async () =>
      mountPart(
        await section(PartsRequired, { ...orderHost() }, (element) =>
          [element.props.children]
            .flat()
            .includes(shared("session.reservations.reserve")),
        ),
        "ReservationDialog",
        { props: { close: onClose }, redraw: true },
      ),
    label: shared("session.reservations.part"),
    value: id(5),
    rest: { [shared("session.reservations.qty", { unit: "ea" })]: "1" },
  },
  "Pick for a kit": {
    open: () => {
      const page = form(PartKit, { host: orderHost(), focusParts() {} });
      elements(page.tree())
        .find((element) => nameOf(element) === "PickTable")
        ?.props.onPick(id(4));
      return mountPart(page, "KitDialog", {
        props: { close: onClose },
        redraw: true,
      });
    },
    label: kitWords.spot,
    value: "Bay C",
    rest: { [kitWords.quantity("ea")]: "1" },
  },
  "Skip a PM cycle": reason(SkipDialog, t("web.pms.skipReason"), {
    target: {
      cycle_index: 3,
      due_on: "2026-12-30",
      order: null,
      pausedBy: null,
    },
    today: "2026-12-24",
    onSkip: unanswered,
  }),
  "Turn a PM off": reason(PmControlDialog, pmControlText.reason(), {
    control: "off",
    pm: { title: "Filter check", code: "PM-1" },
    words: { title: "Turn off", body: [] },
    submitLabel: "Turn off",
    send: unanswered,
  }),
  "Dismiss an interval": reason(
    PmIntervalDialog,
    shared("session.pm-interval-proposal.dismissDialog.reason"),
    {
      decision: "dismiss",
      proposal,
      nextDue: null,
      pmName: "Filter check",
      send: unanswered,
      reads: {},
    },
  ),
  "Reject a PM draft": reason(
    PmDraftRejectDialog,
    pmDraftReviewCopy.rejectReason,
    {
      pms: { online: true, siteId: SITE },
      api: { reject: unanswered },
      view: { id: id(3), revision: 1 },
    },
    t("web.pm-drafts.reasonTooLong"),
  ),
};

/** The two flag forms, on the store and site a page gives them. */
const flagForm = (dialog: object) => {
  const page = mount(FlagDialogs as Drawn["type"], {
    flags: { state: { dialog }, raise: unanswered, command: unanswered },
    site: {
      online: true,
      places: [{ id: id(7) }],
      assets: [],
      timeZone: "UTC",
    },
  });
  const [drawn] = elements(page.tree());
  assert.ok(drawn);
  return mountPart(page, nameOf(drawn));
};

/** Forms that used to say these only at Save. */
const saidAtSave: Record<string, Form> = {
  "Raise a flag, its name": {
    open: () => flagForm({ kind: "raise" }),
    label: flagsCopy.name,
    value: "Oil under the pump",
    wrong: ["x".repeat(MAX_FLAG_NAME_LENGTH + 1), flagsCopy.nameLong],
  },
  "Raise a flag, its note": {
    open: () => flagForm({ kind: "raise" }),
    label: flagsCopy.note,
    value: "By the door",
    wrong: ["x".repeat(MAX_FLAG_NOTE_LENGTH + 1), flagsCopy.noteLong],
  },
  "Dismiss a flag": {
    open: () => flagForm({ kind: "dismiss", flag: { raised_by_name: "Ana" } }),
    label: flagsCopy.reason,
    value: "Already fixed",
    wrong: ["x".repeat(MAX_FLAG_REASON_LENGTH + 1), flagsCopy.reasonLong],
  },
  "Reset a meter, when it changed": {
    open: () =>
      form(ResetDialog, {
        meters: {
          online: true,
          site: SITE,
          actions: { manage: true },
          api: { decide: unanswered },
          showTask() {},
        },
        asset: { name: "Pump" },
        timeZone: "UTC",
        history: {
          meter: { id: id(4), name: "Hours", unit: "h" },
          readings: [],
          decisions: [],
          confirmed: [],
          pm_plans: [],
          last_confirmed: { at: "2026-03-08T10:00:00.000Z", value: 5 },
        },
      }),
    label: t("web.meters.changedWhen"),
    value: "2026-03-09T10:00",
    wrong: ["2026-03-07T10:00", t("web.meters.resetAtError")],
  },
};

describe("a form with something in it", () => {
  for (const [name, { open: draw, label, value }] of Object.entries(forms))
    it(`${name}: asks before what was entered is lost`, async () => {
      const untouched = await draw();
      dismiss(untouched);
      assert.equal(question(untouched), undefined);
      assert.equal(closed, 1, "nothing entered, nothing asked");

      const page = await draw();
      type(page, label, value);
      dismiss(page);
      assert.equal(closed, 1);
      question(page)?.props.onStay();
      assert.equal(question(page), undefined);
      assert.equal(field(page.tree(), label).props.value, value);

      dismiss(page);
      assert.ok(question(page), "asks again");
      question(page)?.props.onLeave();
      assert.equal(closed, 2);
    });

  it("Skip a PM cycle: asks when only the box of a paused PM was changed", () => {
    const page = form(SkipDialog, {
      target: {
        cycle_index: 3,
        due_on: null,
        order: null,
        pausedBy: "in_storage",
      },
      today: "2026-12-24",
      onSkip: unanswered,
    });
    const set = (on: boolean) =>
      one(page.tree(), "Checkbox").props.onChange(on);
    set(false);
    dismiss(page);
    assert.equal(closed, 0);
    question(page)?.props.onStay();
    set(true);
    dismiss(page);
    assert.equal(question(page), undefined, "back as it opened");
    assert.equal(closed, 1);
  });
});

it("names the guest and the bin before the count is assigned", async () => {
  const assign = forms["Assign a bin count"];
  assert.ok(assign);
  const page = await assign.open();
  const shown = () =>
    elements(page.tree())
      .filter((e) => e.props["aria-hidden"] === "true")
      .map((e) => [e.props.children].flat().join(""));
  const line = "Alex Doe · Filter · North · B1";
  type(page, assign.label, assign.value);
  assert.ok(!shown().includes(line));
  for (const [other, entered] of Object.entries(assign.rest ?? {}))
    type(page, other, entered);
  assert.ok(shown().includes(line), String(shown()));
});

describe("a form while it is being sent", () => {
  for (const [
    name,
    { open: draw, label, value, rest, chosen },
  ] of Object.entries(forms))
    it(`${name}: goes once and can't be edited`, async () => {
      const page = await draw();
      if (chosen) {
        page.tree();
        await settle();
        press(page, ({ props }) => props.className === chosen);
      }
      type(page, label, value);
      for (const [other, entered] of Object.entries(rest ?? {}))
        type(page, other, entered);
      assert.notEqual(open(page.tree()).length, 0);
      send(page);
      send(page);
      await settle();
      assert.equal(sent, 1);
      assert.deepEqual(open(page.tree()).map(nameOf), []);
      assert.equal(field(page.tree(), label).props.value, value);
    });
});

describe("a wrong value", () => {
  for (const [
    name,
    { open: draw, label, value, wrong, shut = false },
  ] of Object.entries({ ...forms, ...saidAtSave })) {
    if (!wrong) continue;
    const [refused, says] = wrong;
    it(`${name}: is named when the field is left, not while typing`, async () => {
      const page = await draw();
      type(page, label, refused);
      assert.equal(problem(page.tree(), label), undefined);
      leave(page, label, "press");
      assert.equal(
        problem(page.tree(), label),
        undefined,
        "a pressed button answers for itself",
      );
      leave(page, label, "keyboard");
      assert.equal(problem(page.tree(), label), says);
      type(page, label, value);
      assert.equal(problem(page.tree(), label), undefined);
    });

    if (shut)
      it(`${name}: keeps its button shut`, async () => {
        const page = await draw();
        type(page, label, refused);
        assert.equal(one(page.tree(), "Primary").props.disabled, true);
      });
    else
      it(`${name}: is not sent, and is named then too`, async () => {
        const page = await draw();
        type(page, label, refused);
        send(page);
        await settle();
        assert.equal(sent, 0);
        assert.equal(problem(page.tree(), label), says);
      });
  }
});

/** What a form or its page says is wrong, apart from its fields. */
const alerts = (tree: unknown) =>
  elements(tree)
    .filter(({ props }) => props.role === "alert")
    .map(({ props }) => props.children);

describe("a dialog whose save isn't taken", () => {
  const words = partsCopy.addPartDialog;
  const every = { mayEditLocal: true, mayEditShared: true };
  const no = (error: string) => ({ ok: false, error: { error } });

  /** Add part, filled in, over a server that gives these answers in turn. */
  function addPart(...answers: object[]) {
    const bodies: unknown[] = [];
    const saved: unknown[] = [];
    const props = {
      online: true,
      siteId: SITE,
      api: {
        createPart: async (_site: string, body: object) => {
          bodies.push(body);
          return answers.shift();
        },
      },
      perms: every,
      onSaved: (part: unknown) => saved.push(part),
      signedOut: 0,
      onSignedOut: () => {
        props.signedOut += 1;
      },
      onClose,
    };
    const page = form(parts.AddPartDialog, props);
    type(page, words.nameLabel, "Seal");
    type(page, words.stockUnitLabel, "ea");
    const name = () => field(page.tree(), words.nameLabel).props;
    return { page, props, bodies, saved, name };
  }

  it("keeps what was typed, says why, and sends the same again", async () => {
    const { page, bodies, saved, name } = addPart(no("server_error"), {
      ok: true,
      value: { part },
    });
    assert.deepEqual(alerts(page.tree()), []);
    send(page);
    await settle();
    assert.deepEqual(alerts(page.tree()), [words.saveFailed]);
    assert.deepEqual([name().value, name().disabled], ["Seal", false]);
    assert.deepEqual([saved, closed], [[], 0]);

    send(page);
    assert.deepEqual(alerts(page.tree()), [], "not while it is sent again");
    await settle();
    assert.equal(bodies.length, 2);
    assert.deepEqual(bodies[1], bodies[0]);
    assert.deepEqual(saved, [part]);
    assert.deepEqual(alerts(page.tree()), []);
  });

  it("sends nothing once the person may not add parts, and keeps what was typed", async () => {
    const { page, props, bodies, name } = addPart();
    const none = { mayEditLocal: false, mayEditShared: false };
    page.update({ ...props, perms: none });
    send(page);
    await settle();
    assert.deepEqual(bodies, []);
    const scope = one(page.tree(), "RadioGroup").props;
    assert.deepEqual(
      [scope.isInvalid, scope.errorMessage],
      [true, words.saveFailed],
    );
    assert.equal(name().value, "Seal");
  });

  it("says so when Hum refuses the person's role, and keeps what was typed", async () => {
    const { page, saved, name } = addPart(no("role_refused"));
    send(page);
    await settle();
    assert.deepEqual(alerts(page.tree()), [words.sharedDenied]);
    assert.deepEqual([name().value, saved], ["Seal", []]);
  });

  it("leaves it to the sign-in page once the person is signed out", async () => {
    for (const error of ["signed_out", "session_ended"]) {
      const { page, props, saved } = addPart(no(error));
      send(page);
      await settle();
      assert.equal(props.signedOut, 1);
      assert.deepEqual([alerts(page.tree()), saved], [[], []]);
    }
  });
});

describe("a stock change Hum didn't take", () => {
  const { bin: spot, qty, retry, unavailable, unknown } = transferWords;
  /** A transfer that was sent, over a server that gives these answers. */
  async function dispatched(...answers: (object | Error)[]) {
    const bodies: object[] = [];
    const { stock, page } = await transfer(async (body) => {
      bodies.push(body);
      const answer = answers.shift();
      if (answer instanceof Error) throw answer;
      return answer;
    });
    type(page, qty, "2");
    type(page, spot, id(3));
    send(page);
    await settle();
    return { stock, page, bodies };
  }
  const end = {
    site_id: HERE,
    site_name: "Plant 1",
    bin_id: bin.bin_id,
    bin_name: "B1",
    storeroom_name: "North",
  };
  const shipment = {
    id: id(9),
    sync_id: id(9),
    part_id: part.id,
    source: end,
    destination: { ...end, bin_id: id(3), bin_name: "C1" },
    quantity: 2,
    status: "received",
    needs_rate: false,
    cost: null,
  };

  it("stays as it was sent, says why, and sends the same again", async () => {
    const { page, bodies } = await dispatched(
      new Error("no_connection"),
      shipment,
    );
    assert.equal(bodies.length, 1);
    assert.deepEqual(alerts(page.tree()), [unknown]);
    assert.equal(field(page.tree(), qty).props.value, "2");
    assert.deepEqual(open(page.tree()).map(nameOf), [], "it may be saved");
    const again = one(page.tree(), "Primary").props;
    assert.deepEqual([again.label, again.disabled], [retry, false]);

    send(page);
    await settle();
    assert.equal(bodies.length, 2);
    assert.deepEqual(bodies[1], bodies[0]);
    assert.deepEqual(alerts(page.tree()), []);
  });

  it("closes, and says so, once the person may not move stock", async () => {
    for (const error of ["role_refused", "not_found"]) {
      const { stock } = await dispatched(new Error(error));
      const props = { online: true, part, history: false };
      stock.update({ ...props, updated() {}, signedOut() {} });
      const drawn = elements(stock.tree());
      assert.ok(!drawn.some((e) => nameOf(e) === "TransferDialog"));
      assert.deepEqual(
        drawn
          .filter(({ props }) => props.role === "status")
          .map(({ props }) => props.children),
        [unavailable],
      );
    }
  });
});

describe("the shared dialog pieces", () => {
  const words = (tree: unknown) =>
    elements(tree).flatMap(({ props }) =>
      [props.children].flat().filter((child) => typeof child === "string"),
    );

  it("a new asset type is talked about by its name, once it has one", () => {
    const outer = form(TypeDialog, {
      mode: { kind: "new" },
      types: [],
      organisation: "Hum",
      onCreate: unanswered,
    });
    const page = mountPart(outer, "NewTypeDialog");
    const { newNotScoredUnnamed, newNotScoredBody } = assetTypesCopy;
    assert.ok(words(page.tree()).includes(newNotScoredUnnamed));
    type(page, assetTypesCopy.typeName, "Boiler");
    assert.ok(words(page.tree()).includes(newNotScoredBody("Boiler")));
    assert.ok(!words(page.tree()).includes(newNotScoredUnnamed));
  });

  it("a save that failed gives focus back to the field it left from", () => {
    const body = {};
    const at = (activeElement: unknown) => {
      let focused = 0;
      const field = {
        isConnected: true,
        ownerDocument: { activeElement, body },
        focus: () => focused++,
      };
      const props = { title: "Add bin", intro: "", onClose };
      const page = form(Modal, { ...props, busy: false });
      one(page.tree(), "dialog").props.onFocus({ target: field });
      page.update({ ...props, busy: true });
      page.tree();
      assert.equal(focused, 0, "nothing moves while it sends");
      page.update({ ...props, busy: false });
      page.tree();
      return focused;
    };
    assert.equal(at(body), 1, "a locked field lost focus");
    assert.equal(at({}), 0, "focus is somewhere, so it stays there");
  });

  it("a dialog whose title says it all has no empty line under it", () => {
    const dialog = (intro: string) =>
      form(Modal, { title: "Add bin", intro, busy: false }).tree();
    const described = (tree: unknown) =>
      elements(tree).filter(
        ({ props }) => props.className === "at-dialog-intro",
      ).length;
    assert.equal(described(dialog("AF-220")), 1);
    assert.equal(described(dialog("")), 0);
    assert.equal(
      one(dialog(""), "dialog").props["aria-describedby"],
      undefined,
    );
  });
});

describe("the keyboard after a dialog that changes its own button", () => {
  /** The page's focus: what `focus()` last landed on, or the body. */
  const watch = (found: Record<string, unknown>) => {
    const body = {};
    const page = {
      body,
      activeElement: body as unknown,
      getElementById: (id: string) => found[id] ?? null,
      querySelectorAll: () => [],
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(globalThis, "document", {
      value: page,
      configurable: true,
      writable: true,
    });
    return page;
  };
  afterEach(() => {
    unmountAll();
    for (const name of ["document", "window"])
      Reflect.deleteProperty(globalThis, name);
    Reflect.deleteProperty(navigator, "onLine");
  });

  it("goes to the serial whose cost was linked", async () => {
    const removed = {
      id: id(3),
      serial: "EX-001",
      part: "Filter",
      expense: null as string | null,
      can_link: true,
    };
    const read = () => ({
      asset: "AC-2",
      installed: [],
      removed: [{ ...removed }],
      expenses: [{ id: id(4), description: "Bench test" }],
    });
    reads["serial-repair"] = read();
    let focused = 0;
    watch({
      "idEX-001": { isConnected: true, focus: () => (focused += 1) },
    });
    const page = await section(
      SerialRepair,
      { site: SITE, order: id(1), code: "WO-1", revision: 0 },
      labelled(shared("session.serial-spare.linkCost")),
    );
    const row = elements(page.tree()).find(
      ({ props }) => props.id === "idEX-001",
    );
    assert.equal(row?.props.tabIndex, -1);
    const { refresh, onSaved, close } = one(page.tree(), "RepairDialog").props;
    Object.assign(removed, { expense: "Bench test", can_link: false });
    reads["serial-repair"] = read();
    refresh();
    onSaved();
    close();
    page.tree();
    assert.equal(focused, 0, "its button is still there");
    await settle();
    page.tree();
    assert.equal(focused, 1);
  });

  it("opens Choose vendor on its search once the vendors are read", async () => {
    watch({});
    let answer: (vendors: object) => void = () => {};
    const owner = createPartVendorState({
      vendors: () => new Promise((done) => (answer = done)),
    } as unknown as Parameters<typeof createPartVendorState>[0]);
    void owner.chooseVendor();
    const props = () => ({
      owner,
      state: owner.snapshot(),
      unit: "ea",
      currency: "USD",
      online: true,
      mayEdit: true,
      mayEditShared: true,
    });
    let focused = 0;
    const search = {
      type: "search",
      matches: () => false,
      getClientRects: () => [{}],
      focus: () => (focused += 1),
    };
    const page = mount(VendorEditor as Drawn["type"], props(), (body) => ({
      contains: () => false,
      querySelectorAll: () =>
        elements(body).some(({ props }) => props.type === "search")
          ? [search]
          : [],
    }));
    page.tree();
    const vendor = { id: id(9), name: "Seal Supply", scope: "local" };
    answer({ ok: true, value: { vendors: [vendor] } });
    await settle();
    page.update(props());
    page.tree();
    assert.equal(focused, 1);
  });

  it("keeps Choose vendor focusable while the vendors are read", async () => {
    const listens = { addEventListener() {}, removeEventListener() {} };
    Object.assign(watch({}), { hidden: false });
    Object.assign(globalThis, { window: listens });
    Object.assign(navigator, { onLine: true });
    reads["/parts/"] = { order_date: "2026-12-25", vendors: [] };
    const props = {
      siteId: HERE,
      partId: part.id,
      unit: "ea",
      online: true,
      session: { ...sampleSession, rolesAt: { D02: ["Admin"] } },
    };
    const page = form(VendorOffers, props);
    page.tree();
    await settle();
    await settle();
    page.update({ ...props, onSignedOut() {} });
    const choose = () => {
      const found = elements(page.tree()).find(labelled(vendorCopy.choose));
      assert.ok(found, "no Choose vendor");
      return found.props;
    };
    choose().onClick({});
    page.update({ ...props, onSignedOut() {} });
    assert.deepEqual(
      [choose().disabled, choose()["aria-disabled"]],
      [false, true],
    );
  });
});
