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
// Stage 6, tab C: the guest, on another origin (localhost instead of 127.0.0.1)
// so the session is separate. Set INVITE from stage 4, with the host swapped.
// Kofi works and closes his own job; he never sees Dana's `M-304 squealing, hot housing`.
const INVITE = "http://localhost:5392/invite/PASTE-CODE";
const COMMENT = "Guard bolts were seized, freed and refitted. (synthetic demo)";
await navigate(INVITE);
await waitFor("Set password and join");
// A password input has no textbox role while hidden.
await type({ kind: "css", selector: "input[type=password]" }, "sample guest password 179 demo");
await click(role("button", "Set password and join"));
await waitFor("Guest access");
// `Guest access` also shows over the loading skeleton (GuestShell.tsx): wait for a real row or the empty note.
const loaded = await until(
  () => !document.querySelector(".guest-list[aria-busy=true]") && !!document.querySelector(".guest-row:not(.is-skeleton), .guest-note"),
  10000,
);
if (!loaded) return { stage: 6, loaded, pass: false };
const list = await evaluate(() => {
  const t = document.body.innerText;
  return { codes: [...new Set(t.match(/WO-\d{4}/g) || [])], title: t.includes("M-304 coupling guard refit"), other: t.includes("M-304 squealing") };
});
const onlyOwn = list.codes.length === 1 && list.title && !list.other;
await click(text(GUEST_JOB));
await waitFor("Photos and recordings");
await click(role("button", "Start work"));
await waitFor("Start my timer");
await click(role("button", "Start my timer"));
await waitFor("Stop my timer");
await type(role("textbox", "Comment"), COMMENT);
await click({ kind: "role", role: "button", name: "Comment", exact: true });
const commented = await until(
  () => [...document.querySelectorAll("li, article, p")].some((n) => n.innerText?.includes("Guard bolts were seized") && !n.closest("form")),
  10000,
);
await evaluate(async () => {
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 900;
  const g = c.getContext("2d");
  g.fillStyle = "#556";
  g.fillRect(0, 0, 1200, 900);
  g.fillStyle = "#fc6";
  g.font = "64px sans-serif";
  g.fillText("M-304 guard photo (synthetic)", 80, 450);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
  const inputs = document.querySelectorAll("input[type=file]");
  const input = inputs[inputs.length - 1];
  const dt = new DataTransfer();
  dt.items.add(new File([blob], "m304-guard.jpg", { type: "image/jpeg" }));
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
const photo = await until(() => document.body.innerText.includes("Photo uploaded and verified"), 20000);
await click(role("button", "Stop my timer"));
await waitFor("Start my timer");
const t0 = Date.now();
await selectOption({ kind: "role", role: "combobox", name: "Problem", exact: true }, ["Noise or vibration"]);
await selectOption({ kind: "role", role: "combobox", name: "Cause", exact: true }, ["Wear"]);
await selectOption({ kind: "role", role: "combobox", name: "Remedy", exact: true }, ["Replaced part"]);
await click(role("button", "No parts used"));
await click({ kind: "role", role: "button", name: "Complete", exact: true });
const complete = await until(() => /Complete/.test(document.querySelector(".guest-work-head")?.innerText ?? ""), 20000);
const guestCloseOutMs = Date.now() - t0;
return { stage: 6, list, onlyOwnWork: onlyOwn, commented, photo, complete, guestCloseOutMs, pass: onlyOwn && commented && photo && complete };
