import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Role } from "@hum/session";
import type { NativePlatform } from "@hum/tokens";
import {
  conflict,
  down,
  EXCEPTED,
  GAP,
  type Kind,
  no,
  OTHER,
  ok,
  type Page,
  type Said,
  savedFor,
  signedIn,
  view,
} from "./signed-in-coverage.ts";

// An exception being written while this person's roles change, or while Hum
// takes the right to it away (#1709), from the session down to the page. Each
// platform has a file of its own, so they run side by side.

const WORDS = "Standby boiler only";
const denied = no("role_refused");
const KINDS: Kind[] = ["write", "edit", "withdraw"];
const LATE: [string, Said][] = [
  ["a save", ok(savedFor(GAP))],
  ["a refusal", conflict],
  ["a refused role", denied],
  ["no answer", down],
];
const excepted = (page: Page) =>
  page.shown()?.machines.find(({ asset }) => asset.id === GAP.asset.id)
    ?.cover === "excepted";

/** The form is as it was left, and can be sent or not. */
const keeps = (page: Page, kind: Kind, save: boolean, name = "") => {
  const form = page.form();
  assert.ok(form, `${name}: the form is open`);
  assert.equal(form.save, save, `${name}: Save`);
  assert.equal(form.notice, null, name);
  if (kind === "withdraw") return;
  assert.equal(form.words, WORDS, name);
  assert.equal(form.field, true, name);
};
const gone = (page: Page, name = "") => {
  assert.equal(page.form(), null, `${name}: the form is closed`);
  assert.deepEqual(page.messages, [], `${name}: nothing is said`);
};

export const exceptionFormAndRoles = (platform: NativePlatform) =>
  describe(`the phone's exception form and roles (#1709, ${platform})`, () => {
    const start = (kind: Kind | null = "write") => signedIn(platform, kind);

    const KEPT: [string, Role[], Role | null][] = [
      ["Storekeeper added", ["Supervisor", "Storekeeper"], null],
      ["Planner added", ["Planner", "Supervisor"], null],
      ["Supervisor for the company", ["Planner"], "Supervisor"],
    ];
    for (const kind of KINDS)
      for (const [name, roles, company] of KEPT)
        it(`keeps the form (${kind}), ${name}, then back`, async () => {
          const page = await start(kind);
          const path = page.form()?.path;
          for (const to of [
            { roles, company },
            { roles: ["Supervisor"] as Role[], company: null },
          ]) {
            await page.change(to);
            keeps(page, kind, false, "before the answer");
            assert.equal(page.reads(), 1, "the current roles' own read");
            // Not one frame had the old view, a Save to press, or no form.
            assert.ok(page.frames().length > 0);
            for (const frame of page.frames())
              assert.equal(page.shown(frame), null, "no old view");
            for (const form of page.frameForms()) {
              assert.equal(form?.save, false);
              assert.equal(form?.path, path, "the same form");
            }
            await page.send();
            assert.equal(page.saves(), 0, "nothing is sent");
            await page.read(ok(view()));
            keeps(page, kind, true, "once it has answered");
            assert.equal(page.reads(), 0);
          }
          await page.send();
          await page.save(ok(savedFor(kind === "write" ? GAP : EXCEPTED)));
          assert.equal(page.form(), null);
          assert.equal(page.messages.length, 1);
        });

    it("works after an ordinary failure as it does after any other", async () => {
      const page = await start();
      await page.roles("Supervisor", "Planner");
      await page.read(down);
      keeps(page, "write", true);
      await page.press("Try again");
      keeps(page, "write", true, "the next try doesn't lock it");
    });

    it("keeps it through a change learnt on the way back from no connection", async () => {
      const page = await start();
      await page.give({ online: false });
      await page.give({ online: true });
      await page.roles("Supervisor", "Planner");
      keeps(page, "write", false);
      await page.read(ok(view()));
      keeps(page, "write", false, "a read for the old roles is no answer");
      await page.read(ok(view()));
      keeps(page, "write", true);
    });

    const LOST: [string, (page: Page) => Promise<void>][] = [
      ["Planner instead", (page) => page.roles("Planner")],
      ["no role here", (page) => page.roles()],
      ["another person", (page) => page.change({ person: "p2" })],
      ["another site", (page) => page.change({ site: "T01" })],
      [
        "another server",
        (page) => page.change({ server: "https://other.example.test" }),
      ],
      ["another sign-in", (page) => page.change({ token: "t2" })],
      [
        "an answer without the right",
        async (page) => {
          await page.roles("Supervisor", "Planner");
          await page.read(ok(view(false)));
        },
      ],
      [
        "a refusal to the new roles",
        async (page) => {
          await page.roles("Supervisor", "Planner");
          await page.read(denied);
        },
      ],
    ];
    for (const [name, lose] of LOST)
      it(`closes for good and says nothing: ${name}`, async () => {
        // What comes late is the same for each kind.
        for (const kind of KINDS)
          for (const late of kind === "write" ? [null, ...LATE] : [null]) {
            const which = `${kind}, ${late?.[0]}`;
            const page = await start(kind);
            if (late) await page.send();
            await lose(page);
            gone(page, which);
            await page.change({
              server: "https://hum.example.test",
              token: "t1",
              person: "p1",
              site: "D02",
              roles: ["Supervisor", "Requester"],
              company: null,
            });
            gone(page, `${which}, the right is back`);
            if (late) await page.save(late[1]);
            while (page.reads()) await page.read(ok(view()));
            gone(page, `${which}, and read`);
            assert.ok(page.shown(), "the page works");
          }
      });

    for (const [name, roles, said] of [
      ["kept", ["Supervisor", "Planner"], 1],
      ["lost", ["Planner"], 0],
    ] as [string, Role[], number][]) {
      const may = name === "kept";

      it(`reads once more when a save lands after the new read, right ${name}`, async () => {
        const page = await start();
        await page.send();
        await page.change({ roles });
        await page.read(ok(view(may)));
        assert.equal(excepted(page), false);
        page.frames().length = 0;
        await page.save(ok(savedFor(GAP)));
        assert.equal(page.reads(), 1, "one read more");
        for (const frame of page.frames().slice(1))
          assert.equal(page.shown(frame), null, "neither view is now");
        await page.read(ok(savedFor(GAP, may)));
        assert.equal(excepted(page), true);
        assert.equal(page.shown()?.may_except, may, "never the reply's own");
        assert.equal(page.reads(), 0, "and no more");
        assert.equal(page.form(), null);
        assert.equal(page.messages.length, said);
      });

      it(`asks once more when a save lands while the new read is out, right ${name}`, async () => {
        const page = await start();
        await page.send();
        await page.change({ roles });
        await page.save(ok(savedFor(GAP)));
        assert.equal(page.reads(), 1, "its read is not asked twice");
        assert.equal(page.shown(), null, "the reply is never shown");
        await page.read(ok(view(may)));
        assert.equal(page.shown(), null, "from before the save");
        assert.equal(page.reads(), 1);
        await page.read(ok(savedFor(GAP, may)));
        assert.equal(excepted(page), true);
        assert.equal(page.reads(), 0);
        assert.equal(page.form(), null);
        assert.equal(page.messages.length, said);
      });
    }

    it("asks once more at most, whatever the second answer", async () => {
      for (const first of ["save", "read"]) {
        const page = await start();
        await page.send();
        await page.roles("Supervisor", "Planner");
        if (first === "read") await page.read(ok(view()));
        await page.save(ok(savedFor(GAP)));
        if (first === "save") await page.read(ok(view()));
        await page.read(ok(view()));
        assert.equal(page.reads(), 0);
        assert.ok(page.shown());
      }
    });

    it("reads nothing more when the new read already holds the save", async () => {
      for (const roles of [
        ["Planner"],
        ["Supervisor", "Planner"],
      ] as Role[][]) {
        const page = await start();
        await page.send();
        await page.change({ roles });
        await page.read(ok(savedFor(GAP, roles.length > 1)));
        await page.save(ok(savedFor(GAP)));
        assert.equal(page.reads(), 0);
        assert.equal(excepted(page), true);
      }
    });

    it("counts a save from two changes of roles ago", async () => {
      const page = await start();
      await page.send();
      await page.roles("Supervisor", "Planner");
      await page.read(ok(view()));
      await page.roles("Supervisor");
      await page.read(ok(view()));
      await page.save(ok(savedFor(GAP)));
      assert.equal(page.reads(), 1);
      await page.read(ok(savedFor(GAP)));
      assert.equal(excepted(page), true);
      assert.equal(page.reads(), 0);
    });

    it("starts nothing after a denial, a sign-out, or for someone else", async () => {
      const ways: [string, (page: Page) => Promise<void>][] = [
        ["a denial under the new roles", (page) => page.read(denied)],
        ["a sign-out", (page) => page.read(no("signed_out"))],
        ["another person", (page) => page.change({ person: "p2" })],
        ["another site", (page) => page.change({ site: "T01" })],
        [
          "another server",
          (page) => page.change({ server: "https://other.example.test" }),
        ],
        ["another sign-in", (page) => page.change({ token: "t2" })],
      ];
      for (const [name, way] of ways) {
        const page = await start();
        await page.send();
        await page.roles("Planner");
        await way(page);
        while (page.reads()) await page.read(ok(view(false)));
        const was = page.shown();
        await page.save(ok(savedFor(GAP)));
        assert.equal(page.reads(), 0, name);
        assert.deepEqual(page.shown(), was, name);
        assert.deepEqual(page.messages, [], name);
      }
    });

    it("starts nothing once an old read was denied, however late it says so", async () => {
      const page = await start();
      await page.reconnect();
      await page.send();
      await page.roles("Supervisor", "Planner");
      await page.read(denied);
      assert.ok(page.form(), "the old roles' denial is not these roles'");
      await page.read(ok(view()));
      await page.save(ok(savedFor(GAP)));
      assert.equal(page.reads(), 0);
      assert.equal(page.messages.length, 1, "it was saved all the same");
    });

    it("says nothing once the phone is signed out", async () => {
      const page = await start();
      await page.send();
      await page.roles("Supervisor", "Planner");
      page.leave();
      await page.save(ok(savedFor(GAP)));
      assert.equal(page.reads(), 1, "only what was out");
    });

    for (const [name, said] of LATE)
      it(`leaves a newer form alone when ${name} comes late`, async () => {
        for (const next of [GAP, OTHER]) {
          const page = await start();
          await page.send();
          await page.roles("Planner");
          await page.read(ok(view(false)));
          await page.roles("Supervisor");
          await page.read(ok(view()));
          await page.open(next, "write", "Written since");
          const form = page.form();
          await page.save(said);
          assert.equal(page.reads(), name === "a save" ? 1 : 0);
          if (page.reads()) await page.read(ok(savedFor(GAP)));
          const now = page.form();
          assert.equal(now?.path, form?.path);
          assert.deepEqual(
            [now?.words, now?.field, now?.save, now?.notice],
            ["Written since", true, true, null],
          );
          assert.deepEqual(page.messages, []);
        }
      });

    it("keeps a save that is out locked through the change, then closes once", async () => {
      for (const order of ["read first", "save first"]) {
        const page = await start();
        await page.send();
        const locked = () =>
          assert.deepEqual(
            [page.form()?.field, page.form()?.save, page.form()?.words],
            [false, false, WORDS],
          );
        locked();
        await page.roles("Supervisor", "Planner");
        locked();
        if (order === "read first") {
          await page.read(ok(view()));
          locked();
        }
        await page.save(ok(savedFor(GAP)));
        assert.equal(page.form(), null);
        assert.equal(page.messages.length, 1);
        while (page.reads()) await page.read(ok(savedFor(GAP)));
        assert.equal(page.messages.length, 1, "said once");
      }
    });

    it("gives the field back with the words that were sent, when it is refused", async () => {
      for (const said of [conflict, down, no("server_error")]) {
        const page = await start();
        await page.send();
        await page.roles("Supervisor", "Planner");
        await page.read(ok(view()));
        await page.save(said);
        const form = page.form();
        assert.deepEqual(
          [form?.words, form?.field, form?.save],
          [WORDS, true, true],
        );
        assert.ok(form?.notice);
        assert.deepEqual(page.messages, []);
        assert.equal(page.reads(), 0);
      }
    });

    describe("an answer that takes the right away", () => {
      /** How a later read starts while the form is open. */
      const WAYS: [string, (page: Page) => Promise<void>][] = [
        ["a reconnect", (page) => page.reconnect()],
        [
          "Try again",
          async (page) => {
            await page.reconnect();
            await page.read(down);
            await page.press("Try again");
          },
        ],
        [
          "a return to the page",
          async (page) => {
            await page.give({ covered: true });
            await page.give({ covered: false });
          },
        ],
      ];
      const alone = async () => {};
      const planner = async (page: Page) => {
        await page.roles("Supervisor", "Planner");
        await page.read(ok(view()));
      };
      for (const [name, again] of WAYS)
        it(`closes the form on any read: ${name}`, async () => {
          for (const before of [alone, planner])
            for (const kind of KINDS) {
              const page = await start(kind);
              await before(page);
              await again(page);
              assert.ok(page.form(), "a read on its way takes nothing");
              await page.read(ok(view(false)));
              gone(page, kind);
              assert.equal(page.reads(), 0, "and starts no read");
              await page.reconnect();
              await page.read(ok(view()));
              gone(page, "the right is back");
              await page.open(GAP);
              keeps(page, "write", true, "a new form");
            }
        });

      it("closes the form with a save out, and its late answer says nothing", async () => {
        for (const [name, said] of LATE) {
          const page = await start();
          await page.reconnect();
          await page.read(ok(view()));
          await page.send();
          await page.reconnect();
          await page.read(ok(view(false)));
          gone(page, name);
          await page.save(said);
          while (page.reads()) await page.read(ok(view(false)));
          gone(page, name);
        }
      });

      it("closes a form that says who changed it first", async () => {
        const page = await start();
        await page.send();
        await page.save(conflict);
        await page.read(ok(view(false)));
        gone(page, "by the read after the refusal");
        const later = await start();
        await later.send();
        await later.save(conflict);
        await later.read(ok(view()));
        assert.ok(later.form()?.notice);
        await later.reconnect();
        await later.read(ok(view(false)));
        gone(later, "by a later one");
      });

      it("closes a newer form by the read after an older save", async () => {
        const page = await start();
        await page.send();
        await page.roles("Planner");
        await page.read(ok(view(false)));
        await page.roles("Supervisor");
        await page.read(ok(view()));
        await page.open(OTHER);
        await page.save(ok(savedFor(GAP)));
        assert.ok(page.form());
        await page.read(ok(savedFor(GAP, false)));
        gone(page);
      });

      it("counts only the newest answer", async () => {
        const two = async () => {
          const page = await start();
          // Two over one view: no life ends between them.
          void page.store().load();
          void page.store().load();
          await page.settle();
          assert.equal(page.reads(), 2);
          return page;
        };
        for (const nth of [0, 1]) {
          const first = nth === 0;
          const page = await two();
          // The older says no; whichever comes first, the newer one speaks.
          await page.read(ok(view(!first)), first ? 0 : 1);
          await page.read(ok(view(first)));
          assert.ok(page.form(), "an overtaken no takes nothing away");
          const other = await two();
          await other.read(ok(view(false)), 1);
          gone(other);
          await other.read(ok(view()));
          assert.equal(other.shown()?.may_except, false);
          gone(other, "an overtaken yes gives nothing back");
        }
        const page = await start();
        await page.reconnect();
        await page.reconnect();
        await page.read(ok(view(false)));
        assert.ok(page.form(), "an earlier life takes nothing away");
        await page.read(ok(view()));
        assert.ok(page.form());
        const other = await start();
        await other.reconnect();
        await other.roles("Supervisor", "Planner");
        await other.read(ok(view(false)));
        keeps(other, "write", false, "earlier roles take nothing away");
        await other.read(ok(view()));
        keeps(other, "write", true);
      });

      const AFTER: [string, Said, boolean][] = [
        ["no right", ok(view(false)), true],
        ["the right", ok(view()), true],
        ["no answer", down, true],
        // As before: coverage that is refused itself closes the form.
        ["a refusal", denied, false],
      ];
      for (const [name, said, stays] of AFTER)
        it(`lets a refused role say why until it is closed, then ${name}`, async () => {
          for (const kind of KINDS) {
            const page = await start(kind);
            await page.send();
            await page.save(denied);
            assert.equal(page.reads(), 1);
            await page.read(said);
            if (!stays) {
              gone(page, kind);
              continue;
            }
            const ends = () => {
              assert.equal(page.form()?.notice?.closeOnly, true, kind);
              assert.ok(page.form()?.notice?.text);
            };
            ends();
            assert.equal(page.reads(), 0, "no more reads");
            await page.reconnect();
            await page.read(ok(view(false)));
            ends();
            await page.close();
            gone(page, kind);
          }
        });

      it("closes a refused form too for anyone or anywhere else", async () => {
        for (const to of [{ person: "p2" }, { token: "t2" }, { site: "T01" }]) {
          const page = await start();
          await page.send();
          await page.save(denied);
          await page.read(ok(view()));
          assert.ok(page.form());
          await page.change(to);
          gone(page);
        }
      });

      it("says why when the role is refused after other roles came", async () => {
        const page = await start();
        await page.send();
        await page.roles("Supervisor", "Planner");
        await page.read(ok(view()));
        await page.save(denied);
        assert.equal(page.form()?.notice?.closeOnly, true);
        assert.equal(page.reads(), 0);
        await page.reconnect();
        await page.read(ok(view(false)));
        assert.equal(page.form()?.notice?.closeOnly, true);
      });

      it("doesn't let an older save's refused role keep a newer form", async () => {
        const page = await start();
        await page.send();
        await page.roles("Planner");
        await page.read(ok(view(false)));
        await page.roles("Supervisor");
        await page.read(ok(view()));
        await page.open(GAP);
        await page.save(denied);
        keeps(page, "write", true);
        await page.reconnect();
        await page.read(ok(view(false)));
        gone(page);
      });
    });
  });

/**
 * A coverage answer says two things: whether this person may document
 * exceptions, and which rows there are. Rows too old to show are still the
 * latest word on the right.
 */
export const permissionAndRows = (platform: NativePlatform) =>
  describe(`permission and rows, each decided by itself (#1709, ${platform})`, () => {
    const start = (kind: Kind | null = "write") => signedIn(platform, kind);
    const rows = (fresh: boolean, may: boolean) =>
      ok(fresh ? savedFor(GAP, may) : view(may));
    const form = (page: Page, kind: Kind) =>
      page.open(
        kind === "write" ? OTHER : EXCEPTED,
        kind === "withdraw" ? "withdraw" : "write",
      );
    const regain = async (page: Page) => {
      await page.roles("Planner");
      await page.read(rows(false, false));
      await page.roles("Supervisor");
      await page.read(rows(false, true));
    };
    const reopen = async (page: Page) => {
      await page.give({ covered: true });
      await page.give({ covered: false });
    };
    /** Each leaves a draft open, a save landed and a read out from before it. */
    const WAYS: [string, (page: Page, kind: Kind) => Promise<void>][] = [
      [
        "an older save after the role came back",
        async (page, kind) => {
          await page.send();
          await regain(page);
          await form(page, kind);
          await page.reconnect();
          await page.save(rows(true, true));
        },
      ],
      [
        "a save just before, no change of roles and a view on show",
        async (page, kind) => {
          await reopen(page);
          await page.send();
          await page.save(rows(true, true));
          assert.equal(page.form(), null);
          await form(page, kind);
          assert.equal(page.shown()?.may_except, true, "a view is on show");
        },
      ],
    ];
    const RETRIES: [string, Said | null][] = [
      ["true", rows(true, true)],
      ["false", rows(true, false)],
      ["old rows and true", rows(false, true)],
      ["old rows and false", rows(false, false)],
      ["failed", down],
      ["refused", denied],
      ["pending", null],
    ];
    for (const [way, prepare] of WAYS)
      for (const may of [true, false])
        for (const fresh of [true, false])
          for (const [name, retry] of fresh
            ? ([["none", null]] as [string, Said | null][])
            : RETRIES)
            it(`${way}: ${may}, ${fresh ? "fresh" : "old"} rows, retry ${name}`, async () => {
              // What is kept is the same for each kind of form.
              for (const kind of may || name.startsWith("old")
                ? KINDS.slice(0, 1)
                : KINDS) {
                const page = await start();
                await prepare(page, kind);
                assert.equal(page.reads(), 1);
                const said = page.messages.length;
                const send = page.sender();
                const unsendable = (when: string) => {
                  send();
                  assert.equal(page.saves(), 0, `${kind}: none sent ${when}`);
                };
                await page.arrives(rows(fresh, may));
                if (!may) unsendable("before the page is drawn again");
                await page.settle();
                assert.equal(page.form() !== null, may, "the draft");
                assert.equal(page.reads(), fresh ? 0 : 1, "one more at most");
                if (!may) {
                  unsendable("after it is");
                  assert.notEqual(page.shown()?.may_except, true);
                  if (!fresh) assert.equal(page.shown(), null, "no old rows");
                }
                if (retry) {
                  const yes = name.endsWith("true");
                  const not = name.endsWith("false");
                  await page.arrives(retry);
                  if (not || name === "refused")
                    unsendable("in the turn the retry says no");
                  await page.settle();
                  assert.equal(
                    page.form() !== null,
                    may && (yes || name === "failed"),
                    "after the retry",
                  );
                  assert.equal(page.reads(), 0, "no second retry");
                  assert.equal(
                    page.shown()?.may_except,
                    yes ? true : not ? false : undefined,
                  );
                  assert.equal(
                    page.store().status(),
                    name === "failed"
                      ? "failed"
                      : name === "refused"
                        ? "gone"
                        : "ok",
                  );
                }
                if (!may) unsendable("at the end");
                assert.equal(page.messages.length, said, "nothing is said");
                if (!may && page.shown()?.may_except) {
                  await page.open(OTHER);
                  keeps(page, "write", true, "a new form works");
                }
              }
            });

    for (const fresh of [true, false])
      it(`lets no save that was out give the right back, ${fresh ? "with" : "without"} it in the rows`, async () => {
        for (const after of [true, false]) {
          const page = await start();
          await reopen(page);
          await page.send();
          await page.read(rows(fresh, false));
          gone(page);
          assert.equal(page.shown()?.may_except, false);
          await page.save(rows(true, true));
          assert.notEqual(page.shown()?.may_except, true);
          assert.equal(page.reads(), fresh ? 0 : 1);
          if (!fresh) await page.read(rows(true, after));
          assert.equal(page.shown()?.may_except, !fresh && after);
          assert.equal(page.reads(), 0);
          gone(page);
        }
      });

    it("keeps no form opened from rows that were just denied", async () => {
      for (const fresh of [true, false]) {
        const page = await start();
        await reopen(page);
        await page.send();
        await page.save(rows(true, true));
        const open = page.opener(OTHER);
        await page.arrives(rows(fresh, false));
        open();
        await page.settle();
        assert.equal(page.form(), null);
        while (page.reads()) await page.read(rows(true, true));
        assert.equal(page.form(), null);
      }
    });

    it("sends nothing in the turn coverage itself is refused", async () => {
      for (const lost of [denied, no("not_found")]) {
        const page = await start();
        await page.reconnect();
        const send = page.sender();
        await page.arrives(lost);
        send();
        assert.equal(page.saves(), 0);
        await page.settle();
        gone(page);
      }
    });

    it("reads once more for two saves that landed and one denial", async () => {
      for (const after of [true, false]) {
        const page = await start();
        await page.send();
        await regain(page);
        await page.open(OTHER);
        await page.send();
        await regain(page);
        await page.open(OTHER);
        await page.reconnect();
        await page.save(rows(true, true));
        await page.save(rows(true, true));
        await page.read(rows(false, false));
        gone(page);
        assert.equal(page.shown(), null);
        assert.equal(page.reads(), 1);
        await page.read(rows(false, after));
        assert.equal(page.shown()?.may_except, after);
        assert.equal(page.reads(), 0);
        gone(page);
      }
    });

    it("closes a form with its own save out on old rows, and its reply says nothing", async () => {
      for (const [name, said] of LATE) {
        const page = await start();
        await page.send();
        await regain(page);
        await page.open(OTHER);
        await page.reconnect();
        await page.send();
        await page.save(rows(true, true));
        await page.read(rows(false, false));
        gone(page, name);
        await page.save(said);
        while (page.reads()) await page.read(rows(true, false));
        gone(page, name);
        assert.equal(page.shown()?.may_except, false);
      }
    });

    it("keeps a refused save's reason through a denial with old rows", async () => {
      for (const [name, retry] of RETRIES) {
        const page = await start();
        await page.send();
        await regain(page);
        await page.open(OTHER);
        await page.send();
        await page.save(denied, 1);
        await page.save(rows(true, true));
        await page.read(rows(false, false));
        const ends = () =>
          assert.equal(page.form()?.notice?.closeOnly, true, name);
        // As with any refused save here, its words wait for the read after it.
        assert.ok(page.form(), name);
        assert.equal(page.reads(), 1);
        if (retry) await page.read(retry);
        if (name === "pending") continue;
        if (name !== "refused") {
          ends();
          await page.press("Close");
        }
        gone(page, name);
      }
    });
  });
