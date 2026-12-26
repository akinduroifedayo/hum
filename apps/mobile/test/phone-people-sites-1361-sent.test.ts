import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Look, platforms } from "./draw-part.ts";
import { said, shares } from "./phone-people-sites-1361-draw.ts";
import {
  added,
  adding,
  after,
  companyAdmin,
  dallas,
  endedGuest,
  filled,
  grace,
  iris,
  link,
  list,
  listed,
  never,
  no,
  ok,
  omar,
  person,
  roleLine,
  ruth,
  type Sent,
  type Step,
  sam,
  sites,
  taken,
  tulsa,
} from "./phone-people-sites-1361-samples.ts";
import { labelOf } from "./phone-record-scene.ts";
import { dimmed, isPress, tap } from "./phone-requests-1358-draw.ts";
import type { Drawn } from "./render-bar.ts";

// What the people and sites screens ask Hum to change, field by field
// (#1361): the same as before they were redrawn. Permissions ride on these.

const reads = [
  "list",
  "detail",
  "mailOn",
  "readTolerance",
  "read",
  // The page keeps the person it just read.
  "onPerson",
];
/** A person, a person with their link, or a site: who it is, and its link. */
const brief = (what: unknown): unknown => {
  if (typeof what !== "object" || what === null) return what;
  if ("person" in what && "link" in what)
    return [
      (what.person as { id: string }).id,
      (what.link as { kind: string }).kind,
    ];
  return "id" in what ? what.id : what;
};
type Run = (look: Look, sent: Sent) => Promise<Drawn>;
/** Presses a button once more, if it may still be pressed. */
const again =
  (label: string): Step =>
  (front) => {
    const open = front.parts.some(
      (p) => isPress(p) && labelOf(p) === label && !dimmed(p),
    );
    if (open) tap(front, label);
  };
/** The changes asked for, in order, with what was handed to the shell. */
const sent = async (run: Run, look: Look) => {
  const calls: Sent = [];
  await run(look, calls);
  await new Promise(setImmediate);
  return JSON.parse(
    JSON.stringify(
      calls
        .filter(([name]) => !reads.includes(name))
        .map((call) => call.map(brief)),
    ),
  ) as Sent;
};

const add =
  (...steps: Step[]): Run =>
  (look, calls) =>
    after(adding(look, { sent: calls }), ...steps, "Add person");
const page =
  (who: typeof sam, ...steps: Step[]): Run =>
  (look, calls) =>
    after(person(look, who, { sent: calls }), ...steps);
const site =
  (...steps: Step[]): Run =>
  (look, calls) =>
    after(
      sites(look, companyAdmin, {
        sent: calls,
        props: { initialSiteId: dallas },
      }),
      ...steps,
      "Save",
    );
const pickDay =
  (day: string): Step =>
  (front) => {
    const field = front.parts.find(
      (p) => typeof p.type === "function" && p.type.name === "DateField",
    );
    assert.ok(field, "no day to pick");
    (field.props.onChange as (day: string) => void)(day);
  };

/** Everything a new person is sent with, and that their link is next. */
const adds = (sites: object, company: string | null = null, over = {}) => [
  [
    "add",
    {
      name: "Grace Mensah",
      email: "grace.mensah@northfieldfoods.example",
      sites,
      company_role: company,
      ...over,
    },
    dallas,
  ],
  ["onDone", ["p-3", "invite"], "added"],
];
const here = (...roles: string[]) => [{ site_id: dallas, roles }];
/** One change of roles, with the roles it was made from. */
const changes = (id: string, change: object) => [
  ["changeRoles", id, change],
  ["onChanged"],
];
const atSite = (from: string[], roles: string[], site_id = dallas) => ({
  scope: "site",
  site_id,
  from,
  roles,
});
const OMAR = "Dallas Plant 02, Supervisor";
const NO_COMPANY_ROLE = "None, Roles apply only at the sites below";
const MANAGER = "Manager, Applies at every site";

const cases: Record<string, [run: Run, calls: unknown[]]> = {
  "adds with one role here": [add(...filled), adds(here("Technician"))],
  "adds with several roles": [
    add(...filled, roleLine("Storekeeper"), roleLine("Supervisor")),
    adds(here("Technician", "Storekeeper", "Supervisor")),
  ],
  "adds without the role taken off again": [
    add(...filled, roleLine("Planner"), roleLine("Technician")),
    adds(here("Planner")),
  ],
  "adds a Requester alone": [
    add(...filled, roleLine("Requester")),
    adds(here("Requester")),
  ],
  "adds with another role over Requester": [
    add(...filled, roleLine("Requester"), roleLine("Viewer")),
    adds(here("Viewer")),
  ],
  "adds at both sites, with a company role": [
    add(
      ...filled,
      "Give a role at another site",
      { last: roleLine("Planner") },
      "Give a company-level role",
      { last: roleLine("Manager") },
    ),
    adds(
      [...here("Technician"), { site_id: tulsa, roles: ["Planner"] }],
      "Manager",
    ),
  ],
  "adds without the second site taken off again": [
    add(
      ...filled,
      "Give a role at another site",
      { last: roleLine("Planner") },
      "Remove this site",
    ),
    adds(here("Technician")),
  ],
  "adds without the company role taken off again": [
    add(
      ...filled,
      "Give a company-level role",
      { last: roleLine("Admin") },
      "Remove company-level role",
    ),
    adds(here("Technician")),
  ],
  "adds without the spaces around a name and an email": [
    add(
      ...filled,
      ["Full name", "  Grace Mensah "],
      ["Email", " grace@northfieldfoods.example "],
    ),
    adds(here("Technician"), null, { email: "grace@northfieldfoods.example" }),
  ],
  "adds nobody without a name": [add(...filled, ["Full name", " "]), []],
  "adds nobody without an email": [add(...filled, ["Email", ""]), []],
  "adds nobody without a role": [add(...filled, roleLine("Technician")), []],
  "restores the person whose email it is": [
    (look, calls) =>
      after(
        adding(look, {
          sent: calls,
          api: {
            add: async () => no({ error: "email_taken", person: taken(ruth) }),
          },
        }),
        ...filled,
        "Add person",
        "Restore Ruth’s access",
      ),
    [
      ...adds(here("Technician")).slice(0, 1),
      ["restore", ruth.id, dallas],
      ["onDone", [ruth.id, "reset"], "restored"],
    ],
  ],

  "gives one role more at a site": [
    page(omar, OMAR, roleLine("Planner"), "Save"),
    changes(omar.id, atSite(["Supervisor"], ["Planner", "Supervisor"])),
  ],
  "swaps every role for Requester": [
    page(omar, OMAR, roleLine("Requester"), "Save"),
    changes(omar.id, atSite(["Supervisor"], ["Requester"])),
  ],
  "swaps Requester for another role": [
    page(iris, "Dallas Plant 02, Requester", roleLine("Viewer"), "Save"),
    changes(iris.id, atSite(["Requester"], ["Viewer"])),
  ],
  "takes a site's roles away": [
    page(omar, OMAR, "Remove site roles"),
    changes(omar.id, atSite(["Supervisor"], [])),
  ],
  "gives a role at another site": [
    page(grace, "Give a role at Tulsa Plant 01", roleLine("Team lead"), "Save"),
    changes(grace.id, atSite([], ["Team lead"], tulsa)),
  ],
  "gives a company role": [
    page(omar, NO_COMPANY_ROLE, roleLine("Admin"), "Save"),
    changes(omar.id, { scope: "company", from: null, role: "Admin" }),
  ],
  "swaps a company role": [
    page(sam, MANAGER, roleLine("Viewer"), "Save"),
    changes(sam.id, { scope: "company", from: "Manager", role: "Viewer" }),
  ],
  "takes a company role away once it is saved": [
    page(sam, MANAGER, "Remove company-level role", "Save"),
    changes(sam.id, { scope: "company", from: "Manager", role: null }),
  ],
  "takes no company role away before it is saved": [
    page(sam, MANAGER, "Remove company-level role"),
    [],
  ],
  "changes no roles on the way out": [
    (look, calls) =>
      page(
        omar,
        OMAR,
        roleLine("Planner"),
        look.platform === "ios" ? "Cancel" : "Close",
      )(look, calls),
    [],
  ],

  "ends access": [
    page(sam, "End access", "End access"),
    [["endAccess", sam.id], ["onChanged"]],
  ],
  "ends no access before it is confirmed": [page(sam, "End access"), []],
  "ends no access that is kept": [page(sam, "End access", "Keep access"), []],
  "unlocks a sign-in": [
    page(omar, "Unlock now"),
    [["unlock", omar.id], ["onChanged"]],
  ],
  "makes a new reset link": [
    page(omar, "Copy password reset link"),
    [["issueLink", omar.id, dallas], ["onChanged"]],
  ],
  "makes a new invite link": [
    page(iris, "Share new invite link"),
    [["issueLink", iris.id, dallas], ["onChanged"]],
  ],
  "restores access": [
    page(ruth, "Restore access"),
    [
      ["restore", ruth.id, dallas, null],
      ["onChanged"],
      ["onRestored", [ruth.id, "reset"]],
    ],
  ],
  "restores a guest to a day": [
    page(endedGuest("end_date"), pickDay("2027-01-15"), "Restore access"),
    [
      ["restore", "p-7", dallas, "2027-01-15"],
      ["onChanged"],
      ["onRestored", ["p-7", "reset"]],
    ],
  ],

  "saves nothing that did not change": [site(), [["onChanged", null]]],
  "saves a site's name alone": [
    site(["Name", " Dallas Plant 2 "]),
    [
      ["update", dallas, { name: "Dallas Plant 2" }],
      ["onChanged", dallas],
    ],
  ],
  "saves a site's code, zone and currency": [
    site(
      ["Short code", "d2"],
      "Time zone, Central Time (Chicago)",
      "Central Standard Time (Chihuahua)",
      "Currency, US dollar (USD)",
      "Ugandan shilling (UGX)",
    ),
    [
      [
        "update",
        dallas,
        { code: "D2", time_zone: "America/Chihuahua", currency: "UGX" },
      ],
      ["onChanged", dallas],
    ],
  ],
  "saves the PM tolerance alone": [
    site(["PM tolerance", "15"]),
    [
      ["saveTolerance", 0.15],
      ["onChanged", null],
      ["onChanged", null],
    ],
  ],
  "saves one limit alone": [
    site(["Backlog limit (labour hours)", "900"]),
    [
      ["save", { hours: 900 }],
      ["onChanged", null],
      ["onChanged", null],
    ],
  ],
  "saves a limit left blank": [
    site(["Backlog limit (work orders)", ""]),
    [
      ["save", { count: null }],
      ["onChanged", null],
      ["onChanged", null],
    ],
  ],
  "saves everything at once": [
    site(
      ["Name", "Dallas Plant 2"],
      ["PM tolerance", "15"],
      ["Backlog limit (work orders)", "50"],
      ["Backlog limit (labour hours)", "900"],
    ),
    [
      ["saveTolerance", 0.15],
      ["onChanged", null],
      ["save", { count: 50, hours: 900 }],
      ["onChanged", null],
      ["update", dallas, { name: "Dallas Plant 2" }],
      ["onChanged", dallas],
    ],
  ],
  "saves no site without a name": [site(["Name", " "]), []],
  "saves no tolerance out of range": [site(["PM tolerance", "140"]), []],
  "makes a new site": [
    (look, calls) =>
      after(
        sites(look, companyAdmin, { sent: calls }),
        "New site",
        ["Name", "Waco Plant 03"],
        ["Short code", "w03"],
        "Save",
      ),
    [
      [
        "create",
        {
          name: "Waco Plant 03",
          code: "W03",
          time_zone: "America/Chicago",
          currency: "USD",
        },
      ],
      ["onChanged", dallas],
    ],
  ],
};

describe("people and sites send what they sent", () => {
  for (const [name, [run, calls]] of Object.entries(cases))
    for (const platform of platforms)
      it(`${name} on ${platform}`, async () =>
        assert.deepEqual(await sent(run, { platform }), calls));

  const twice: Record<string, Run> = {
    add: (look, calls) =>
      after(
        adding(look, { sent: calls, api: { add: never } }),
        ...filled,
        "Add person",
        again("Add person"),
      ),
    endAccess: (look, calls) =>
      after(
        person(look, sam, { sent: calls, api: { endAccess: never } }),
        "End access",
        "End access",
        again("End access"),
      ),
    restore: (look, calls) =>
      after(
        person(look, ruth, { sent: calls, api: { restore: never } }),
        "Restore access",
        again("Restore access"),
      ),
    unlock: (look, calls) =>
      after(
        person(look, omar, { sent: calls, api: { unlock: never } }),
        "Unlock now",
        again("Unlock now"),
      ),
    issueLink: (look, calls) =>
      after(
        person(look, omar, { sent: calls, api: { issueLink: never } }),
        "Copy password reset link",
        again("Copy password reset link"),
      ),
    changeRoles: (look, calls) =>
      after(
        person(look, omar, { sent: calls, api: { changeRoles: never } }),
        OMAR,
        roleLine("Planner"),
        "Save",
        again("Save"),
      ),
    update: (look, calls) =>
      after(
        sites(look, companyAdmin, {
          sent: calls,
          props: { initialSiteId: dallas },
          api: { update: never },
        }),
        ["Name", "Dallas Plant 2"],
        "Save",
        again("Save"),
      ),
  };
  for (const [name, run] of Object.entries(twice))
    for (const platform of platforms)
      it(`${name} goes once, pressed again under way, on ${platform}`, async () =>
        assert.deepEqual(
          (await sent(run, { platform })).map(([call]) => call),
          [name],
        ));

  it("does one thing at a time on a person's page", async () => {
    for (const platform of platforms)
      assert.deepEqual(
        await sent(
          (look, calls) =>
            after(
              person(look, omar, { sent: calls, api: { issueLink: never } }),
              "Copy password reset link",
              "Unlock now",
              "End access",
              "End access",
            ),
          { platform },
        ),
        [["issueLink", omar.id, dallas]],
        platform,
      );
  });

  it("hands the link itself to the phone's share sheet, and nothing else", async () => {
    for (const platform of platforms)
      for (const [who, label, path] of [
        [grace, "Copy invite link", "invite"],
        [omar, "Copy password reset link", "reset"],
      ] as const) {
        shares.length = 0;
        await after(person({ platform }, who), label);
        await after(
          added({ platform }, { result: link(who, null, path) }),
          label,
        );
        await new Promise(setImmediate);
        const url = `https://hum.northfieldfoods.example/${path}/7Q4M-XK2P-91RD-3FZA`;
        assert.deepEqual(shares, [url, url]);
      }
  });
});

for (const platform of platforms) {
  it(`${platform}: Not invited opens only the import note (#1519)`, async () => {
    const calls: Sent = [];
    const row = {
      id: "import-2",
      name: "Kai Moss",
      initials: "KM",
      email: null,
      access: "not_invited",
      import_number: 7,
      imported_at: "2026-12-25T01:00:00Z",
    } as const;
    const screen = list(
      { platform },
      {
        sent: calls,
        api: { list: async () => ok({ ...listed, not_invited: [row] }) },
      },
    );
    const words = said(await screen.show()).join(" ");
    assert.ok(words.includes(`People · ${listed.people.length}`), words);
    assert.ok(words.includes("1 not invited"), words);
    const detail = await after(
      screen,
      "Not invited",
      "Kai Moss, No role · no email, Not invited",
    );
    const note = said(detail).join(" ");
    assert.match(note, /Not invited yet/);
    assert.match(note, /Came in with Import 7 on 24 Dec/);
    assert.doesNotMatch(
      note,
      /Sign-in and access|Invite link|Roles by site|Add an email/,
    );
    assert.deepEqual(calls, [["list", dallas]]);
  });
}
