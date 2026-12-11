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
// Stage 3, tab A (still open from stage 1, never reloaded). Set SENT_AT from stage 2.
// Stage 1 left a watcher that noted when the problem first showed.
const SENT_AT = 0; // stage 2 "sentAt"
const seen = await until("!!window.__m2?.seenAt", 10000);
const seenAt = await evaluate("window.__m2?.seenAt || null");
const seenMs = seenAt ? seenAt - SENT_AT : null;
if (!seen) return { stage: 3, seen, seenMs, pass: false };
const count = () => evaluate("Number(document.body.innerText.match(/Work orders · (\\d+)/)?.[1] ?? -1)");
const before = await count();
await click(text("Approve into work order"));
await sleep(600);
await type({ kind: "role", role: "textbox", name: "Title", exact: true }, TITLE);
await click({ kind: "role", role: "radio", name: "High", exact: false });
await click(role("button", "Approve and create work order"));
const end = Date.now() + 15000;
while (Date.now() < end && (await count()) !== before + 1) await sleep(200);
const counted = (await count()) === before + 1;
// The count alone could move for another record: open the named order and read it.
await openOrder(TITLE);
const order = await evaluate(() => {
  const t = document.body.innerText;
  return {
    code: t.match(/WO-\d{4}/)?.[0] ?? null,
    high: /Urgency\s+High/.test(t),
    approved: /Status\s+Approved/.test(t),
    fromRequest: t.includes("squealing and the housing is hot"),
  };
});
const approved = counted && order.high && order.approved && order.fromRequest;
return { stage: 3, seen, seenMs, counted, order, approved, pass: approved && seenMs !== null && seenMs <= 5000 };
