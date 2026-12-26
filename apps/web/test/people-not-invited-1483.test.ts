import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type {
  ImportedInviteResult,
  NotInvitedPerson,
  PersonRow,
  Session,
  Site,
} from "@hum/session";
import type { PeopleApi, PeoplePageView } from "../src/people-api.ts";
import {
  type Drawn,
  elements,
  mount,
  nameOf,
  one,
  unmountAll,
} from "./drive-component.ts";

// People an import brought in (#1483, DESIGN.md "Not invited"). All invented.

const { createPeopleApi } = await import("../src/people-api.ts");
const { inviteOutcome, stillTicked, allLinks, splitByEmail } = await import(
  "../src/not-invited-model.ts"
);
const { filterNotInvited, NO_FILTER, onlyYou, peopleByName } = await import(
  "../src/people-model.ts"
);
const { peopleCopy } = await import("../src/people-copy.ts");
const { PeoplePage } = await import("../src/people/PeoplePage.tsx");
const { InviteDialog, NotInvitedPage } = await import(
  "../src/people/NotInvited.tsx"
);

const HERE: Site = {
  id: "00000000-0000-4000-8000-000000000d02",
  code: "QX1",
  name: "Quarry Yard",
  time_zone: "America/Chicago",
  currency: "USD",
};
const THERE: Site = {
  ...HERE,
  id: "00000000-0000-4000-8000-000000000d03",
  code: "QX2",
  name: "River Depot",
};

const waiting = (
  id: string,
  name: string,
  email: string | null = `${id}@example.test`,
): NotInvitedPerson => ({
  id,
  name,
  initials: "XX",
  email,
  access: "not_invited",
  import_number: 1,
  imported_at: "2026-12-24T09:00:00.000Z",
});
const birch = waiting("birch", "Birch Hale");
const cedar = waiting("cedar", "Cedar Moss");
const fern = waiting("fern", "Fern Lowe", null);
const ada: PersonRow = {
  id: "ada",
  name: "Ada Stone",
  email: "ada@example.test",
  initials: "AS",
  roles: [],
  company_role: "Admin",
  access: "active",
  link: null,
  locked_until: null,
  you: true,
  may_act: true,
};
const link = {
  kind: "invite",
  token: "7Q4M-XK2P-91RD-3FZA",
  expires_at: "2027-01-02T09:00:00.000Z",
} as const;
const done = (id: string, to?: string): ImportedInviteResult => ({
  id,
  status: "invited",
  link,
  emailing: to ? { to } : null,
});

/** The words a person sees, without the ones only a screen reader gets. */
const words = (tree: unknown): string =>
  Array.isArray(tree)
    ? tree.map(words).join("")
    : typeof tree === "string" || typeof tree === "number"
      ? String(tree)
      : tree &&
          typeof tree === "object" &&
          "props" in tree &&
          !`${(tree as Drawn).props.className}`.startsWith("sr-only")
        ? words((tree as Drawn).props.children)
        : "";
const settle = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};
const buttonsOf = (tree: unknown) =>
  elements(tree).filter((e) => e.type === "button");
const press = (tree: unknown, text: string) => {
  const found = buttonsOf(tree).find((e) => words(e) === text);
  assert.ok(found, `no ${text} button`);
  found.props.onClick();
};

const realWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
Object.assign(globalThis, {
  window: { location: { origin: "https://hum.example" } },
});
afterEach(unmountAll);
process.on("exit", () => {
  if (realWindow) Object.defineProperty(globalThis, "window", realWindow);
});

describe("the imported people calls", () => {
  const server = (status: number, body: unknown) => {
    const sent: { url: string; method?: string; body: unknown }[] = [];
    const api = createPeopleApi(async (input, init) => {
      sent.push({
        url: String(input),
        method: init?.method,
        body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
      });
      return Response.json(body, { status });
    });
    return { sent, api };
  };

  it("reads imported people apart from the people pickers use", async () => {
    const { api } = server(200, {
      people: [],
      may_give_company_role: false,
      not_invited: [birch],
    });
    const answer = await api.list(HERE.id);
    assert.ok(answer.ok);
    assert.deepEqual(answer.value.people, []);
    assert.deepEqual(answer.value.not_invited, [birch]);
  });

  it("saves an email, and names its holder only when the server does", async () => {
    const saved = server(200, { id: "fern", email: "fern@example.test" });
    const answer = await saved.api.saveImportedEmail(HERE.id, "fern", "F@x.y");
    assert.deepEqual(answer, {
      ok: true,
      value: { email: "fern@example.test" },
    });
    assert.deepEqual(saved.sent, [
      {
        url: `/api/sites/${HERE.id}/people/fern/email`,
        method: "PUT",
        body: { email: "F@x.y" },
      },
    ]);
    for (const error of [
      { error: "email_taken", name: "Ada Stone" },
      { error: "email_taken" },
      { error: "not_found" },
    ])
      assert.deepEqual(
        await server(409, error).api.saveImportedEmail(
          HERE.id,
          "fern",
          "a@b.c",
        ),
        { ok: false, error },
      );
  });

  it("reads either word for a lost role as the same refusal", async () => {
    const people = [{ id: "birch", email: "birch@example.test" }];
    const request = { site_id: HERE.id, roles: ["Viewer" as const], people };
    const refusal = { ok: false, error: { error: "not_allowed" } };
    for (const error of ["role_refused", "not_allowed"]) {
      const { api } = server(403, { error });
      assert.deepEqual(await api.inviteImported(HERE.id, request), refusal);
      assert.deepEqual(
        await api.saveImportedEmail(HERE.id, "fern", "a@example.test"),
        refusal,
      );
    }
  });

  it("reads a site they can't open any more as a refused invite", async () => {
    const people = [{ id: "birch", email: "birch@example.test" }];
    const request = { site_id: HERE.id, roles: ["Viewer" as const], people };
    const { api } = server(404, { error: "not_found" });
    assert.deepEqual(await api.inviteImported(HERE.id, request), {
      ok: false,
      error: { error: "not_allowed" },
    });
  });

  it("invites a selection, and refuses an answer it can't read", async () => {
    const results = [done("birch"), { id: "cedar", status: "changed" }];
    const request = {
      site_id: THERE.id,
      roles: ["Technician" as const],
      people: [{ id: "birch", email: "birch@example.test" }],
    };
    const good = server(200, { results });
    assert.deepEqual(await good.api.inviteImported(HERE.id, request), {
      ok: true,
      value: results,
    });
    assert.deepEqual(good.sent, [
      {
        url: `/api/sites/${HERE.id}/people/invite`,
        method: "POST",
        body: request,
      },
    ]);
    for (const body of [
      {},
      { results: [{ id: "birch", status: "later" }] },
      { results: [{ id: "birch", status: "invited" }] },
    ])
      assert.deepEqual(
        await server(200, body).api.inviteImported(HERE.id, request),
        { ok: false, error: { error: "server_error", status: 200 } },
      );
  });
});

describe("the list with imported people", () => {
  it("filters them by status, name and email, and never by a role", () => {
    const all = [birch, cedar, fern];
    const names = (over: object) =>
      filterNotInvited(all, { ...NO_FILTER, ...over }).map((p) => p.id);
    assert.deepEqual(names({}), ["birch", "cedar", "fern"]);
    assert.deepEqual(names({ access: "not_invited" }), names({}));
    assert.deepEqual(names({ access: "invited" }), []);
    assert.deepEqual(names({ role: "Technician" }), []);
    assert.deepEqual(names({ query: "CEDAR@" }), ["cedar"]);
    assert.deepEqual(names({ query: "lowe" }), ["fern"]);
  });

  it("keeps one order by name, and the server's own order without them", () => {
    const zed = { ...ada, id: "zed", name: "Zed Arc" };
    assert.deepEqual(
      peopleByName([ada, zed], [cedar, birch]).map((p) => p.id),
      ["ada", "birch", "cedar", "zed"],
    );
    assert.deepEqual(peopleByName([zed, ada], []), [zed, ada]);
  });

  it("isn't empty when only imported people are here", () => {
    assert.equal(onlyYou({ people: [ada], not_invited: [] }), true);
    assert.equal(onlyYou({ people: [ada], not_invited: [birch] }), false);
  });
});

describe("what an invite answer means", () => {
  it("accounts for everyone sent, a missing result included", () => {
    const outcome = inviteOutcome(
      [birch, cedar, fern],
      [done("birch"), { id: "cedar", status: "already_invited" }],
    );
    assert.deepEqual(
      outcome.invited.map((i) => i.person.id),
      ["birch"],
    );
    assert.deepEqual(outcome.already, [cedar]);
    assert.deepEqual(outcome.failed, [{ person: fern, reason: "failed" }]);
    assert.deepEqual([...stillTicked(outcome, [])], [["fern", "failed"]]);
    assert.deepEqual(
      [...stillTicked(outcome, [cedar])],
      [
        ["cedar", null],
        ["fern", "failed"],
      ],
    );
  });

  it("splits off who has no email, and copies each link with its name", () => {
    const { ready, missing } = splitByEmail([birch, fern]);
    assert.deepEqual([ready, missing], [[birch], [fern]]);
    const { invited } = inviteOutcome(
      [birch, cedar],
      [done("birch"), done("cedar")],
    );
    assert.equal(
      allLinks("https://hum.example", invited),
      [
        `Birch Hale: https://hum.example/invite/${link.token}`,
        `Cedar Moss: https://hum.example/invite/${link.token}`,
      ].join("\n"),
    );
  });
});

type Invite = PeopleApi["inviteImported"];
function dialog(
  people: NotInvitedPerson[],
  answers: Awaited<ReturnType<Invite>>[],
  over: object = {},
) {
  const calls: unknown[][] = [];
  const props = {
    people,
    site: HERE,
    sites: [HERE, THERE],
    signInSites: [THERE.id],
    online: true,
    onAnswered: (left: unknown) => calls.push(["answered", left]),
    onStale: () => calls.push(["stale"]),
    onFailure: (...args: unknown[]) => calls.push(["failure", ...args]),
    onClose: () => calls.push(["close"]),
    ...over,
    api: {
      mailOn: () => Promise.resolve(false),
      inviteImported: (...args: unknown[]) => {
        calls.push(["invite", ...args]);
        const next = answers.shift();
        return next ? Promise.resolve(next) : new Promise(() => {});
      },
    },
  };
  const page = mount(InviteDialog as Drawn["type"], props);
  const modal = () => one(page.tree(), "Modal").props;
  const results = () => {
    const drawn = one(page.tree(), "InviteResults");
    return mount(drawn.type as Drawn["type"], drawn.props).tree();
  };
  return {
    calls,
    modal,
    results,
    body: () => words(modal().body),
    main: () => words(buttonsOf(modal().actions).at(-1)),
    pickRole: (role: string) =>
      one(modal().body, "RolePicker").props.onPick(role),
    pickSite: (at: Site) => one(modal().body, "SitePicker").props.onPick(at.id),
    submit: () => modal().onSubmit({ preventDefault() {} }),
    update: (next: object) => page.update({ ...props, ...next }),
  };
}

describe("inviting", () => {
  it("names who has no email first, counts and sends the rest once", async () => {
    const d = dialog([birch, cedar, fern], []);
    assert.equal(d.modal().title, "Invite people");
    assert.match(
      d.body(),
      /^1 can’t be invited until they have an email: Fern Lowe\./,
    );
    assert.equal(d.main(), "Invite 2 people");
    d.submit();
    assert.deepEqual(d.calls, []);
    assert.equal(
      one(d.modal().body, "FieldError").props.text,
      "Pick at least one role.",
    );
    d.pickRole("Technician");
    d.submit();
    d.submit();
    assert.equal(d.main(), "Inviting…");
    assert.deepEqual(d.calls, [
      [
        "invite",
        HERE.id,
        {
          site_id: HERE.id,
          roles: ["Technician"],
          people: [
            { id: "birch", email: "birch@example.test" },
            { id: "cedar", email: "cedar@example.test" },
          ],
        },
      ],
    ]);
  });

  it("offers no send when nobody ticked has an email", () => {
    const d = dialog([fern, waiting("moss", "Moss Reed", null)], []);
    assert.match(d.body(), /^2 can’t be invited .*: Fern Lowe, Moss Reed\.$/);
    assert.equal(d.main(), "Cancel");
    d.submit();
    assert.deepEqual(d.calls, []);
  });

  it("drops Requester when the site picked doesn't offer it", async () => {
    const d = dialog([birch], []);
    d.pickSite(THERE);
    d.pickRole("Requester");
    d.pickSite(HERE);
    assert.deepEqual(one(d.modal().body, "RolePicker").props.picked, []);
  });

  it("keeps links, failures and people already invited apart", async () => {
    const d = dialog(
      [birch, cedar, waiting("moss", "Moss Reed"), fern],
      [
        {
          ok: true,
          value: [
            done("birch"),
            { id: "cedar", status: "changed" },
            { id: "moss", status: "already_invited" },
          ],
        },
      ],
    );
    d.pickRole("Technician");
    d.submit();
    await settle();
    assert.equal(d.modal().title, "1 person invited");
    const text = words(d.results());
    assert.match(
      text,
      /1 person not invited this timeCedar MossTheir email changed, or/,
    );
    assert.match(text, /1 person was already invited.*Moss Reed/);
    assert.match(text, /until they have an email: Fern Lowe/);
    assert.doesNotMatch(text, /7Q4M/);
    const copies = elements(d.results()).filter(
      (e) => nameOf(e) === "CopyButton",
    );
    assert.deepEqual(
      copies.map((e) => [e.props.label, e.props.name]),
      [["Copy invite link", "Copy invite link for Birch Hale"]],
    );
    assert.deepEqual(d.calls.at(-1), [
      "answered",
      new Map([
        ["fern", null],
        ["cedar", "changed"],
      ]),
    ]);
  });

  it("copies all links with mail off, and says who Hum emails with it on", async () => {
    const send = async (value: ImportedInviteResult[]) => {
      const d = dialog([birch, cedar], [{ ok: true, value }]);
      d.pickRole("Technician");
      d.submit();
      await settle();
      return d;
    };
    const off = await send([done("birch"), done("cedar")]);
    const all = elements(off.results()).filter(
      (e) => nameOf(e) === "CopyButton",
    )[0];
    assert.equal(all?.props.label, "Copy all 2 links");
    assert.equal(all?.props.primary, true);
    const on = await send([done("birch", "b@x.y"), done("cedar", "c@x.y")]);
    assert.match(on.modal().intro, /^Hum is emailing 2 invites\./);
    assert.match(
      (await send([done("birch", "b@x.y")])).modal().intro,
      /^Hum is emailing 1 invite\./,
    );
  });

  it("shows a link by hand only when the browser won't copy it", async () => {
    const d = dialog([birch], [{ ok: true, value: [done("birch")] }]);
    d.pickRole("Technician");
    d.submit();
    await settle();
    const drawn = one(d.modal().body, "InviteResults");
    const page = mount(drawn.type as Drawn["type"], drawn.props);
    const fields = () =>
      elements(page.tree()).filter((e) => nameOf(e) === "LinkField").length;
    assert.equal(fields(), 0);
    assert.equal(await one(page.tree(), "CopyButton").props.onCopy(), false);
    assert.equal(fields(), 1);
  });

  it("stays true when the lost try reached them with another site or roles", async () => {
    const d = dialog(
      [birch, cedar],
      [
        { ok: false, error: { error: "no_connection" } },
        {
          ok: true,
          value: [
            { id: "birch", status: "changed" },
            { id: "cedar", status: "not_found" },
          ],
        },
      ],
    );
    d.pickRole("Technician");
    d.submit();
    await settle();
    d.pickRole("Planner");
    d.submit();
    await settle();
    const text = words(d.results());
    assert.doesNotMatch(text, /(wasn|weren)’t invited/);
    assert.match(text, /2 people not invited this time/);
    assert.match(
      text,
      /Birch HaleTheir email changed, or they already have an invite with other roles\. Check their page\./,
    );
    assert.match(
      text,
      /Cedar MossThey’re no longer .* may already have an invite/,
    );
  });

  it("sends the same people again after a lost answer", async () => {
    const d = dialog(
      [birch, cedar],
      [
        { ok: false, error: { error: "no_connection" } },
        {
          ok: true,
          value: [
            { id: "birch", status: "already_invited" },
            { id: "cedar", status: "failed" },
          ],
        },
      ],
    );
    d.pickRole("Technician");
    d.submit();
    await settle();
    assert.match(
      one(d.modal().body, "SheetNote").props.body,
      /Nobody is invited twice/,
    );
    d.submit();
    await settle();
    const [first, second] = d.calls.filter(([name]) => name === "invite");
    assert.deepEqual(first, second);
    assert.equal(d.modal().title, "No new invites");
    assert.match(words(d.results()), /Cedar MossHum couldn’t invite them/);
  });

  it("closes and says so when their role is gone, and sends nothing offline", async () => {
    const lost = dialog(
      [birch],
      [{ ok: false, error: { error: "not_allowed" } }],
    );
    lost.pickSite(THERE);
    lost.pickRole("Technician");
    lost.submit();
    await settle();
    assert.deepEqual(lost.calls.slice(1), [
      ["close"],
      ["failure", { error: "not_allowed" }, "River Depot"],
    ]);
    const offline = dialog([birch], [], { online: false });
    offline.pickRole("Technician");
    offline.submit();
    assert.deepEqual(offline.calls, []);
    assert.equal(
      one(offline.modal().body, "SheetNote").props.title,
      "No connection",
    );
  });
});

describe("a Not invited person's page", () => {
  function page(
    person: NotInvitedPerson,
    answer?: Awaited<ReturnType<PeopleApi["saveImportedEmail"]>>,
    online = true,
  ) {
    const calls: unknown[][] = [];
    const drawn = mount(NotInvitedPage as Drawn["type"], {
      person,
      site: HERE,
      organisation: "Quarry Works",
      online,
      api: {
        saveImportedEmail: (...args: unknown[]) => {
          calls.push(["save", ...args]);
          return answer ? Promise.resolve(answer) : new Promise(() => {});
        },
      },
      onInvite: () => calls.push(["invite"]),
      onEmail: (email: string) => calls.push(["email", email]),
      onStale: (gone: boolean) => calls.push(["stale", gone]),
      onFailure: (f: unknown) => calls.push(["failure", f]),
    });
    const field = () => {
      const { error, children } = one(drawn.tree(), "Field").props;
      return { error, input: children({ id: "x" }).props };
    };
    const save = async (email: string) => {
      field().input.onChange({ target: { value: email } });
      const form = elements(drawn.tree()).find((e) => e.type === "form");
      form?.props.onSubmit({ preventDefault() {} });
      await settle();
    };
    return { calls, drawn, field, save };
  }

  it("says where they came from and offers Invite", () => {
    const { drawn, calls } = page(birch);
    assert.match(
      words(drawn.tree()),
      /Not invited yetCame in with Import 1 on Dec 24(, 2026)?\. Birch can’t sign in and isn’t offered for work\./,
    );
    press(drawn.tree(), "Invite");
    assert.deepEqual(calls, [["invite"]]);
  });

  it("asks for an email first, and offers nothing offline", async () => {
    const { drawn, calls, save } = page(fern, {
      ok: true,
      value: { email: "fern@example.test" },
    });
    assert.deepEqual(buttonsOf(drawn.tree()).map(words), ["Save"]);
    await save("fern@example.test");
    assert.deepEqual(calls, [
      ["save", HERE.id, "fern", "fern@example.test"],
      ["email", "fern@example.test"],
    ]);
    for (const person of [birch, fern])
      assert.deepEqual(
        buttonsOf(page(person, undefined, false).drawn.tree()),
        [],
      );
  });

  it("names who uses the email only when the server did", async () => {
    const named = page(fern, {
      ok: false,
      error: { error: "email_taken", name: "Ada Stone" },
    });
    await named.save("ada@example.test");
    assert.equal(named.field().error, "Ada Stone already uses this email.");
    assert.equal(named.field().input.value, "ada@example.test");
    const hidden = page(fern, { ok: false, error: { error: "email_taken" } });
    await hidden.save("far@example.test");
    assert.equal(
      hidden.field().error,
      "This email belongs to someone at Quarry Works.",
    );
  });

  it("reloads when someone else got there first, and passes on a refusal", async () => {
    const gone = page(fern, { ok: false, error: { error: "not_found" } });
    await gone.save("fern@example.test");
    assert.deepEqual(gone.calls.at(-1), ["stale", true]);
    const refused = page(fern, { ok: false, error: { error: "not_allowed" } });
    await refused.save("fern@example.test");
    assert.deepEqual(refused.calls.at(-1), [
      "failure",
      { error: "not_allowed" },
    ]);
  });
});

describe("the People page with imported people", () => {
  const session: Session = {
    person: { name: "Ada Stone", initials: "AS" },
    sites: [HERE],
    rolesAt: { QX1: ["Admin"] },
    currentSiteCode: "QX1",
    companyRole: null,
  };
  const view = (over: Partial<PeoplePageView> = {}): PeoplePageView => ({
    people: [ada],
    not_invited: [birch, cedar, fern],
    agents: [],
    may_give_company_role: true,
    sign_in_sites: [],
    ...over,
  });
  async function open(over: object = {}, views = [view()]) {
    const props = {
      session,
      organisation: "Quarry Works",
      online: true,
      sites: [HERE],
      layout: "wide",
      notify: () => {},
      onPeopleChanged: () => {},
      onRefused: async () => {},
      ...over,
      api: {
        list: () =>
          Promise.resolve({
            ok: true,
            value: views.length > 1 ? views.shift() : views[0],
          }),
        mailOn: () => Promise.resolve(false),
      },
    };
    const page = mount(PeoplePage as Drawn["type"], props);
    page.tree();
    await settle();
    const tray = () => one(page.tree(), "PeopleTray");
    const inTray = () =>
      elements(mount(tray().type as Drawn["type"], tray().props).tree());
    return { page, tray, inTray };
  }
  const rows = (tray: Drawn[]) =>
    tray.filter((e) => nameOf(e) === "NotInvitedListRow");
  const count = (tray: Drawn[]) =>
    words(tray.find((e) => e.props.className === "tray-foot-count"));

  it("counts them apart and offers the status filter after Invited", async () => {
    const { tray, inTray } = await open();
    assert.equal(count(inTray()), "1 · 3 not invited");
    const filter = inTray().find(
      (e) => nameOf(e) === "ListFilter" && e.props.label === "Access:",
    );
    assert.deepEqual(
      filter?.props.options.map((o: { label: string }) => o.label),
      ["Active", "Invited", "Not invited", "Access ended"],
    );
    tray().props.onFilter({ ...NO_FILTER, query: "birch" });
    assert.equal(count(inTray()), "0 / 1 · 1 / 3 not invited");
    assert.deepEqual(
      rows(inTray()).map((e) => e.props.person.id),
      ["birch"],
    );
  });

  it("invites who is ticked, keeps failures ticked with the reason", async () => {
    const left = view({ not_invited: [cedar, fern] });
    const { page, tray, inTray } = await open({}, [view(), left]);
    tray().props.onTick("birch");
    tray().props.onTick("cedar");
    press(inTray(), "Invite 2");
    const drawn = () => one(page.tree(), "InviteDialog").props;
    assert.deepEqual(drawn().people, [birch, cedar]);
    drawn().onAnswered(new Map([["cedar", "failed"]]));
    await settle();
    // The dialog holds everyone it opened with though the list moved on.
    assert.deepEqual(drawn().people, [birch, cedar]);
    assert.deepEqual([...tray().props.ticked], [["cedar", "failed"]]);
    const row = rows(inTray()).find((e) => e.props.person.id === "cedar");
    assert.match(
      words(mount(row?.type as Drawn["type"], row?.props ?? {}).tree()),
      /No role · from Import 1Hum couldn’t invite them\. Try again\./,
    );
  });

  it("offers no box and no Invite without a connection", async () => {
    const offline = await open({ online: false });
    assert.equal(offline.tray().props.onTick, undefined);
    assert.equal(rows(offline.inTray())[0]?.props.onTick, undefined);
    assert.equal(offline.tray().props.onInvite, undefined);
  });

  it("draws no Activity beside them, because the server has none", async () => {
    const { page, tray } = await open();
    const activity = () =>
      elements(page.tree()).filter((e) => nameOf(e) === "ActivityPanel").length;
    assert.equal(activity(), 1);
    tray().props.onPick(birch.id);
    assert.equal(one(page.tree(), "NotInvitedPage").props.person, birch);
    assert.equal(activity(), 0);
  });

  it("says once what a lost role stopped, after reading their roles again", async () => {
    const told: (string | undefined)[] = [];
    let answer = () => {};
    const onRefused = (action?: string) => {
      told.push(action);
      return new Promise<void>((done) => {
        answer = done;
      });
    };
    const { page, tray, inTray } = await open({ onRefused });
    const banners = () =>
      elements(page.tree())
        .filter((e) => e.props.className === "sites-banner")
        .map(words);
    tray().props.onTick("birch");
    press(inTray(), "Invite 1");
    one(page.tree(), "InviteDialog").props.onFailure(
      { error: "not_allowed" },
      THERE.name,
    );
    // The Shell says it instead when their roles close this page.
    assert.deepEqual(told, ["invite people"]);
    assert.deepEqual(banners(), []);
    answer();
    await settle();
    assert.deepEqual(banners(), [
      "Your roles changedYour roles at River Depot no longer let you invite people. Nothing was changed. This screen now shows what you can do.OK",
    ]);

    tray().props.onPick("fern");
    one(page.tree(), "NotInvitedPage").props.onFailure({
      error: "not_allowed",
    });
    assert.deepEqual(told, ["invite people", "add an email"]);
  });

  it("carries the whole message to the page that opens instead", () => {
    assert.equal(
      peopleCopy.refusedAway(HERE.name, "invite people"),
      "Your roles changed. Your roles at Quarry Yard no longer let you invite people. Nothing was changed. This screen now shows what you can do.",
    );
  });

  it("never gives them to the picker of who an agent acts for", async () => {
    const { page } = await open({ kind: "agents" });
    const add = buttonsOf(page.tree()).find((e) =>
      words(e).includes("Add agent"),
    );
    add?.props.onClick();
    assert.deepEqual(one(page.tree(), "AddAgent").props.people, [ada]);
  });
});
