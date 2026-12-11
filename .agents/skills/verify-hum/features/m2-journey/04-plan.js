// Milestone 2 journey, see ../m2-journey.md. Synthetic data only.
const WEB = "http://127.0.0.1:5392"; // set the web port from run.json
const PASSWORD = "sample dev password 155"; // scripts/dev-fixture.mjs (the launcher redacts it from the log)
const TITLE = "M-304 squealing, hot housing";
const GUEST_JOB = "M-304 coupling guard refit"; // seeded by the demo fixture
const PROBLEM = "Drive motor M-304 is squealing and the housing is hot (synthetic demo)";
async function signIn(email) {
  await navigate(WEB + "/");
  const signedIn = await evaluate(() =>
    [...document.querySelectorAll("button")].find((b) =>
      (b.getAttribute("aria-label") || b.textContent).startsWith("Your account"),
    )?.getAttribute("aria-label") || null,
  );
  if (signedIn) {
    await click({ kind: "role", role: "button", name: signedIn, exact: true });
    await click(text("Sign out"));
  }
  await waitFor("Sign in");
  await type(role("textbox", "Email"), email);
  await type("input[type=password]", PASSWORD);
  await click(role("button", "Sign in"));
  await waitFor("Work orders");
}
async function until(check, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await evaluate(check)) return true;
    await sleep(200);
  }
  return false;
}
async function openOrder(title) {
  await click({ kind: "role", role: "button", name: "Work orders", exact: true, nth: 0 });
  await sleep(600);
  await click({ kind: "role", role: "button", name: "Work orders ,", exact: false }); // the list, not Requests or the planner week
  await sleep(600);
  await click(text(title));
  await sleep(1000);
}
async function status(description) {
  await click(role("button", "Change status"));
  await sleep(300);
  await click(text(description, { exact: false }));
  await sleep(800);
}
// Stage 4, tab A: Priya plans, schedules, adds the checklist, invites the guest.
await signIn("priya.nair@example.test");
await click({ kind: "role", role: "button", name: "Work orders", exact: true });
await sleep(600);
await click(role("button", "Planner’s week"));
await waitFor("Backlog");
await click(role("button", "Plan work order ›"));
await sleep(800);
await selectOption({ kind: "role", role: "combobox", name: "Crew", exact: true }, ["Crew A"]);
await selectOption({ kind: "role", role: "combobox", name: "Lead", exact: true }, ["Dana Reyes"]);
await click(role("button", "Save as Planned"));
await waitFor("Confirm schedule");
await click(role("button", "Confirm schedule"));
await waitFor("Scheduled WO-");
// The toast reads `Scheduled WO-0005 for Thu 10 Dec · Day shift.`: today at D02 (America/Chicago) on
// Crew A's "Day shift" (scripts/dev-fixture.mjs). Month names are the app's MONTH_SHORT ("Sep", not en-GB "Sept").
const scheduled = await evaluate(() => {
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: "America/Chicago", weekday: "short", day: "numeric", month: "numeric" })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  const today = `${parts.weekday} ${Number(parts.day)} ${months[Number(parts.month) - 1]}`;
  const toast = document.body.innerText.match(/Scheduled WO-\d+ for [^\n]*/)?.[0] ?? "";
  return { toast, today, ok: toast.endsWith(` for ${today} · Day shift.`) };
});
await openOrder(TITLE);
await click(role("button", "Use a template"));
await sleep(500);
const option = await evaluate(() =>
  [...document.querySelectorAll("select option")].map((o) => o.text).find((t) => t.startsWith("Motor bearing check")),
);
await selectOption({ kind: "role", role: "combobox", name: "Template", exact: true }, [option]);
await click(role("button", "Add its steps"));
await waitFor("0 of 3 done");
// The contractor's own job (seeded, Scheduled): invite Kofi to it.
await openOrder(GUEST_JOB);
await click(role("button", "Assign and schedule…"));
await sleep(600);
await click(text("Invite a contractor as a guest"));
await sleep(400);
await type({ kind: "role", role: "textbox", name: "Name", exact: true }, "Kofi Mensah");
await type({ kind: "role", role: "textbox", name: "Email", exact: true }, "kofi.mensah@example.test");
await evaluate(() => {
  const input = [...document.querySelectorAll("input[type=date]")].find(
    (i) => i.labels?.[0]?.textContent === "Access ends after",
  );
  const end = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, end);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
await click(role("button", "Invite guest"));
await waitFor("is invited and ticked below");
const invite = await evaluate(() => document.body.innerText.match(/https?:\/\/\S+\/invite\/\S+/)?.[0] || null);
await click(role("button", "Save changes"));
await waitFor("With Kofi Mensah");
return { stage: 4, scheduled, checklistSteps: 3, guestJob: GUEST_JOB, invite, pass: scheduled.ok && !!invite };
