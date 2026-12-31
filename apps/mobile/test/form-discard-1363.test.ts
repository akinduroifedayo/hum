import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { describe, it, mock } from "node:test";
import { pmDraftReviewCopy } from "@hum/session";
import { type Look, platforms } from "./draw-part.ts";
import { forms, NEW } from "./form-cases-1363.ts";
import {
  closeOut,
  press,
  refusedComponent,
  workForms,
} from "./form-cases-1363-work.ts";
import { type FormCase, openForm } from "./form-exits-1363.ts";
import { heard } from "./phone-requests-1358-draw.ts";
import { answer, asked } from "./phone-settings-1361-draw.ts";
import { block, change } from "./proposals-1352.ts";
import { h } from "./render-bar.ts";

// A page that Hum didn't answer keeps asking it on a timer.
// The samples stop the clock at their own times.
mock.timers.reset();
mock.timers.enable({
  apis: ["Date", "setInterval"],
  now: new Date("2026-12-15T15:00:00Z"),
});

// Every way out of a form asks before it drops what was typed (#1363).

/** Opens the form, once for each way out it has. */
const each = async (
  form: FormCase,
  look: Look,
  way: (
    opened: Awaited<ReturnType<typeof openForm>>,
    leave: () => void,
    exit: string,
  ) => Promise<void>,
) => {
  const { exits, closed } = await openForm(form, look);
  const ways = Object.keys(exits());
  assert.ok(ways.length > 0 && !closed());
  if (look.platform === "android")
    assert.ok(
      ways.some((exit) => exit.includes("Back")),
      "Android Back does nothing",
    );
  for (const exit of ways) {
    const opened = await openForm(form, look);
    await way(opened, () => opened.exits()[exit]?.(), exit);
  }
};

const asks = (body: string, closed: () => boolean, exit: string) => {
  assert.ok(!closed(), `${exit} closed it`);
  assert.deepEqual(
    asked.map(({ title, body }) => [title, body]),
    [["Discard your changes?", body]],
    exit,
  );
  answer("Keep editing");
  assert.ok(!closed());
  answer("Discard");
  assert.ok(closed(), `${exit} left it open`);
};
const closesAtOnce = (closed: () => boolean, exit: string) => {
  assert.deepEqual(asked, [], exit);
  assert.ok(closed(), `${exit} left it open`);
};

/** With nothing typed, only a page that always asks does. */
const leaves = (form: FormCase, closed: () => boolean, exit: string) =>
  form.page && exit === "a pressed notification"
    ? asks(form.page, closed, exit)
    : closesAtOnce(closed, exit);

describe("Leaving a form asks before it drops what was typed (#1363)", () => {
  for (const platform of platforms)
    for (const [name, form] of Object.entries({ ...forms, ...workForms })) {
      const { send, elsewhere, unanswered, refused, undo } = form;
      it(`${name}, ${platform}, changed`, () =>
        each(form, { platform }, async ({ screen, closed }, leave, exit) => {
          await form.change(screen);
          await screen.redraw();
          leave();
          asks(form.body, closed, exit);
        }));
      it(`${name}, ${platform}, untouched`, () =>
        each(form, { platform }, async ({ screen, closed }, leave, exit) => {
          await screen.redraw();
          leave();
          leaves(form, closed, exit);
        }));
      if (undo)
        it(`${name}, ${platform}, changed back`, () =>
          each(form, { platform }, async ({ screen, closed }, leave, exit) => {
            await undo(screen);
            leave();
            closesAtOnce(closed, exit);
          }));
      if (elsewhere)
        it(`${name}, ${platform}, untouched while someone else changed it`, () =>
          each(form, { platform }, async ({ screen, closed }, leave, exit) => {
            await screen.with(elsewhere);
            leave();
            closesAtOnce(closed, exit);
          }));
      if (send)
        it(`${name}, ${platform}, being saved`, () =>
          each(form, { platform }, async ({ screen }, leave, exit) => {
            await form.change(screen);
            await send(screen);
            leave();
            assert.deepEqual(asked, [], exit);
          }));
      if (!unanswered) continue;
      if (refused)
        it(`${name}, ${platform}, refused after no answer`, () =>
          each(
            {
              ...form,
              props: (closed) => ({ ...form.props(closed), ...refused() }),
            },
            { platform },
            async ({ screen, closed }, leave, exit) => {
              await form.change(screen);
              await unanswered.send(screen);
              await screen.redraw();
              await unanswered.send(screen);
              await screen.redraw();
              leave();
              asks(form.body, closed, exit);
            },
          ));
      const unknown = { ...form, given: unanswered.props };
      // What was sent may be saved: only a change since is surely lost.
      it(`${name}, ${platform}, sent with no answer`, () =>
        each(unknown, { platform }, async ({ screen, closed }, leave, exit) => {
          await form.change(screen);
          await unanswered.send(screen);
          await screen.redraw();
          leave();
          leaves(form, closed, exit);
        }));
      const { again, body = form.body } = unanswered;
      if (!again) continue;
      it(`${name}, ${platform}, changed after no answer`, () =>
        each(unknown, { platform }, async ({ screen, closed }, leave, exit) => {
          await form.change(screen);
          await unanswered.send(screen);
          await again(screen);
          leave();
          asks(body, closed, exit);
        }));
    }
});

it("the Inbox's Back and the tab bar ask too, as its test page does", async () => {
  const shell = await readFile(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  );
  const frame = shell.slice(shell.indexOf("\nfunction Frame("));
  assert.match(frame, /onChanged=\{setInboxChanged\}\s+leave=\{leaveInbox\}/);
  assert.match(frame, /const inboxPop = \(\) =>\s+leaveInbox\(/);
  assert.match(
    frame,
    /onSettle=\{\(itemId\) =>\s+leaveInbox\(\(\) => \{\s+setWorkOrderOpen\(null\);/,
  );
  assert.match(frame, /useBack\(inboxPop, inboxPushed\);/);
  assert.match(frame, /else leaveInbox\(\(\) => selectTab\(id\)\);/);
  assert.deepEqual(
    [...new Set(frame.match(/onSelect=\{\w+\}/g))],
    ["onSelect={pressTab}"],
  );
});

it("a pressed notification asks once, then opens its record with no form in the way", async () => {
  const shell = await readFile(
    new URL("../src/shell/PhoneShell.tsx", import.meta.url),
    "utf8",
  );
  assert.match(shell, /openTarget\(plan\.open, \(open\) => open\(\)\)/);
  assert.match(shell, /openInboxRecord\(record, leave\)/);
  const pressed = shell.slice(
    shell.indexOf("if (!pushTap) return;"),
    shell.indexOf("}, [pushTap, site.id]);"),
  );
  for (const page of [
    "WorkOrderOpen",
    "FlagsOpen",
    "InboxNav",
    "PmTrailIn",
    "MyRequestsSite",
    "ComplianceSite",
    "BacklogSite",
    "CustomIn",
  ])
    assert.match(pressed, new RegExp(`set${page}\\(null\\);`));
  // A scanned part covers every tab, and an asset's form outlives its page.
  assert.match(pressed, /setScannedStockActive\(false\);/);
  assert.match(pressed, /parts\?\.onClearOpenPart\(\);/);
  assert.match(pressed, /assets\.show\(null\);/);
  // The record may be the one already open, with a form on it.
  assert.match(pressed, /setPresses\(\(n\) => n \+ 1\);/);
  assert.match(shell, /<AssetsTab\s+key=\{presses\}/);
  assert.match(shell, /<FlagsScreen\s+key=\{`\$\{flagsKey\}:\$\{presses\}`\}/);
  assert.match(
    shell,
    /<WorkOrderScreens\s+key=\{`work:\$\{site\.id\}:\$\{presses\}`\}/,
  );
});

describe("what closing by hand keeps or never asked about", () => {
  const { page: _, ...newPm } = forms["New PM"] as FormCase;
  const cases: Record<string, FormCase> = {
    "the words for Draft with Hum": {
      ...newPm,
      start: async (screen) => {
        await screen.redraw();
        await screen.tap(
          `${pmDraftReviewCopy.draftWithHum}, ${pmDraftReviewCopy.entryHead}`,
        );
      },
      change: (screen) =>
        screen.type(pmDraftReviewCopy.fromWords, "Oil it weekly"),
    },
    "a proposal's values": {
      file: "agent-proposals/ProposalBlock.tsx",
      name: "ProposalBlock",
      props: () => ({ ...block, view: change() }),
      start: (screen) => screen.tap("Edit"),
      change: (screen) => screen.type("Estimate", "4"),
      body: NEW,
    },
  };
  for (const platform of platforms)
    for (const [name, form] of Object.entries(cases))
      it(`a pressed notification asks about ${name}, ${platform}`, async () => {
        for (const typed of [false, true]) {
          const { screen, exits, closed } = await openForm(form, { platform });
          if (typed) await form.change(screen);
          await screen.redraw();
          const exit = "a pressed notification";
          exits()[exit]?.();
          (typed ? asks.bind(null, NEW) : closesAtOnce)(closed, exit);
        }
      });
});

it("no form asks behind a pressed notification's back", async () => {
  const src = new URL("../src/", import.meta.url);
  const files = (await readdir(src, { recursive: true })).filter((file) =>
    /\.tsx?$/.test(file),
  );
  const text = await Promise.all(
    files.map((file) => readFile(new URL(file, src), "utf8")),
  );
  const holding = (words: RegExp) =>
    files.filter((_, i) => words.test(text[i] ?? "")).sort();
  assert.deepEqual(holding(/from "[./]*(sites\/)?ask-discard"/), [
    "sites/leave-form.ts",
  ]);
  // These ask in their own words when closed by hand.
  for (const file of [
    "inbox/NotificationSettingsScreen.tsx",
    "parts/PurchaseApprovalSettingsScreen.tsx",
    "work-orders/DraftWeekSheet.tsx",
  ])
    assert.ok(holding(/^ {2}useLeaveForm\(/m).includes(file), file);
});

it("a form that was sent leaves nothing for its page to ask about", async () => {
  const form = workForms["Cancel a work order"];
  assert.ok(form);
  const { screen, exits } = await openForm(form, { platform: "android" });
  await form.change(screen);
  await screen.tap("Cancel work order");
  exits()["Android Back"]?.();
  assert.deepEqual(asked, []);
});

describe("a corrected component outlives the form it was picked in (#1725)", () => {
  type Job = NonNullable<Parameters<typeof refusedComponent>[0]>;
  const MOVED = /^This job changed while you were here, so nothing was sent\./;
  const both = ["Leave out", "Jaw heater"] as const;

  /** Picks one, and sends it for a job that has moved since: back to what happens now. */
  const stopped = async (
    platform: (typeof platforms)[number],
    pick: string,
    completes: boolean,
    found: "by a refresh" | "by the send",
    to: boolean | null = !completes,
  ) => {
    const job: Job = { completes };
    const did: unknown[][] = [];
    const page = await openForm(refusedComponent(job, did), { platform });
    await page.screen.tap(pick);
    if (found === "by a refresh") job.completes = to;
    else
      job.onSend = () => {
        job.completes = to;
      };
    await page.screen.redraw();
    await page.screen.tap("Send again");
    await page.screen.redraw();
    assert.deepEqual(did, []);
    assert.ok(heard(page.screen.drawn()).some((s) => MOVED.test(s)));
    return { ...page, job, did };
  };

  for (const platform of platforms)
    for (const pick of both)
      for (const completes of [true, false])
        for (const found of ["by a refresh", "by the send"] as const)
          it(`${pick}, ${platform}, ${completes ? "completing the job" : "the close-out only"} until found otherwise ${found}`, async () => {
            const args = [platform, pick, completes, found] as const;
            for (const exit of Object.keys((await stopped(...args)).exits())) {
              const { exits, closed, screen, did } = await stopped(...args);
              exits()[exit]?.();
              assert.ok(!closed(), `${exit} dropped the choice`);
              assert.equal(asked.length, 1, exit);
              assert.equal(asked[0]?.body, NEW);
              answer("Keep editing");
              // Still there, still asked about in the form, and sent as picked.
              await screen.tap("Correct and resend");
              await screen.redraw();
              asked.length = 0;
              exits()[exit]?.();
              assert.equal(asked.length, 1, `${exit}, back in the form`);
              answer("Keep editing");
              await screen.tap("Send again");
              assert.deepEqual(did, [
                ["sent", pick === "Leave out" ? null : pick, !completes],
                ["open", null],
              ]);
              // Sent, so nothing is left to ask about.
              await screen.redraw();
              asked.length = 0;
              exits()[exit]?.();
              closesAtOnce(closed, exit);
            }
            const { exits, closed } = await stopped(...args);
            const [exit = ""] = Object.keys(exits());
            exits()[exit]?.();
            answer("Discard");
            assert.ok(closed());
          });

  it("asks about a pick in the open form, and not once sending it went", async () => {
    const did: unknown[][] = [];
    const { screen, exits, closed } = await openForm(
      refusedComponent({ completes: true }, did),
      { platform: "android" },
    );
    await screen.tap("Leave out");
    await screen.redraw();
    exits()["Android Back"]?.();
    assert.equal(asked.length, 1);
    answer("Keep editing");
    asked.length = 0;
    await screen.tap("Send again");
    assert.deepEqual(did, [
      ["sent", null, true],
      ["open", null],
    ]);
    await screen.redraw();
    exits()["Android Back"]?.();
    closesAtOnce(closed, "sent");
  });

  it("asks nothing when the job moved with nothing picked, or once the pick is cancelled", async () => {
    const job: Job = { completes: true };
    const { screen, exits, closed } = await openForm(refusedComponent(job), {
      platform: "android",
    });
    job.completes = false;
    await screen.redraw();
    await screen.tap("Send again");
    await screen.redraw();
    exits()["Android Back"]?.();
    closesAtOnce(closed, "nothing picked");

    const picked = await stopped("android", "Leave out", true, "by the send");
    await picked.screen.tap("Correct and resend");
    await picked.screen.tap("Cancel");
    assert.equal(asked.length, 1);
    answer("Discard");
    await picked.screen.redraw();
    asked.length = 0;
    picked.exits()["Android Back"]?.();
    closesAtOnce(picked.closed, "cancelled");
  });

  it("asks nothing once the choice is put back to what was entered", async () => {
    const jaw = {
      key: "asset:5a1e0000-0000-4000-8000-0000000000a2",
      name: "Seal jaw",
      value: {
        kind: "asset",
        asset_id: "5a1e0000-0000-4000-8000-0000000000a2",
        text: "Seal jaw",
      },
    };
    const job: Job = { completes: true };
    const form = refusedComponent(job);
    const { screen, exits, closed } = await openForm(
      {
        ...form,
        props: (onClose) => {
          const props = form.props(onClose);
          const actions = props.actions as {
            componentCorrection: () => { options: object[] } | null;
          };
          return {
            ...props,
            actions: {
              ...actions,
              componentCorrection: () => {
                const now = actions.componentCorrection();
                return now && { ...now, options: [jaw, ...now.options] };
              },
            },
          };
        },
      },
      { platform: "android" },
    );
    const back = () => exits()["Android Back"]?.();
    await screen.tap("Leave out");
    job.completes = false;
    await screen.redraw();
    await screen.tap("Send again");
    await screen.redraw();
    back();
    assert.equal(asked.length, 1);
    answer("Keep editing");
    asked.length = 0;
    // What it opened with is still what it is compared to.
    await screen.tap("Correct and resend");
    await screen.tap("Seal jaw");
    await screen.redraw();
    back();
    closesAtOnce(closed, "put back");
  });

  it("asks nothing once the job can't take it any more: there is only Discard", async () => {
    const { exits, closed, screen } = await stopped(
      "android",
      "Leave out",
      true,
      "by the send",
      null,
    );
    assert.ok(!heard(screen.drawn()).includes("[Correct and resend]"));
    exits()["Android Back"]?.();
    closesAtOnce(closed, "Android Back");
  });

  it("discards the refusal itself with its own button, which asks nothing", async () => {
    const { screen, did } = await stopped(
      "ios",
      "Leave out",
      true,
      "by the send",
    );
    await screen.tap("Discard");
    assert.deepEqual(asked, []);
    assert.deepEqual(did, [["discard"], ["open", null]]);
  });
});

it("Confirm for someone asks before a half-typed part goes, then opens", async () => {
  let confirming = 0;
  const { screen } = await openForm(
    {
      ...closeOut,
      props: (onClose) => {
        const props: Record<string, unknown> = closeOut.props(onClose);
        return {
          ...props,
          closeOut: {
            ...(props.closeOut as object),
            draft: () => ({ source_digest: "d-1", attempts: 1 }),
          },
          onConfirmForDraft: () => {
            confirming += 1;
          },
        };
      },
      names: {
        ...closeOut.names,
        CloseOutAiProposal: (props: {
          onConfirmFor: (edits: object) => void;
        }) =>
          h("Press", {
            label: "Confirm for Ana",
            onPress: () => props.onConfirmFor({}),
          }),
      },
      change: async () => {},
      body: "",
    },
    { platform: "android" },
  );
  await screen.tap("Add a part");
  await screen.type("Add a part", "Belt");
  await screen.tap("Confirm for Ana");
  assert.equal(asked.length, 1);
  assert.equal(confirming, 0);
  answer("Discard");
  assert.equal(confirming, 1);
});

it("Close out keeps its answers when a notification is pressed", async () => {
  const saved: unknown[] = [];
  const { screen, exits, closed } = await openForm(
    {
      ...closeOut,
      props: (onClose) => {
        const props: Record<string, unknown> = closeOut.props(onClose);
        return {
          ...props,
          closeOut: {
            ...(props.closeOut as object),
            save: (_: unknown, answers: unknown) => {
              saved.push(answers);
              return { ok: true };
            },
          },
        };
      },
      change: async () => {},
      body: "",
    },
    { platform: "ios" },
  );
  await press("Problem", "Other")(screen);
  await screen.type("Problem, Other", "Belt slips");
  await screen.tap("Done");
  exits()["a pressed notification"]?.();
  assert.deepEqual(asked, []);
  assert.ok(closed());
  assert.equal(saved.length, 1);
  assert.match(JSON.stringify(saved), /Belt slips/);
});
