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
// Stage 7, tab A: Dana runs the checklist, logs time and closes out by hand.
await signIn("dana.reyes@example.test");
await openOrder(TITLE);
await click({ kind: "role", role: "button", name: "Pass", exact: true });
await sleep(800);
// The label reads `Reading · °C`; tools compute its accessible name differently, so find the input by its label's text.
const reading = await evaluate(() => {
  const label = [...document.querySelectorAll("label")].find((l) => l.textContent.trim().startsWith("Reading"));
  return label?.htmlFor ? `#${CSS.escape(label.htmlFor)}` : null;
});
if (!reading) return { stage: 7, reading, pass: false };
await type({ kind: "css", selector: reading }, "64");
await click({ kind: "role", role: "button", name: "Record result", exact: true, nth: 0 });
await sleep(800);
await type({ kind: "role", role: "textbox", name: "Note", exact: true }, "Slight scoring on the outer race, replaced bearing (synthetic demo)");
await click({ kind: "role", role: "button", name: "Record result", exact: true });
await waitFor("3 of 3 done");
await click(role("button", "Sign off"));
await waitFor("Signed off by Dana Reyes");
await click(role("button", "Add time"));
await sleep(500);
await click({ kind: "css", selector: "[role=dialog] button[type=submit], dialog button[type=submit]" });
await sleep(1000);
const t0 = Date.now();
await status("The work is done.");
await selectOption({ kind: "role", role: "combobox", name: "Problem", exact: true }, ["Noise or vibration"]);
await selectOption({ kind: "role", role: "combobox", name: "Cause", exact: true }, ["Wear"]);
await selectOption({ kind: "role", role: "combobox", name: "Remedy", exact: true }, ["Replaced part"]);
await click(role("button", "No parts used"));
await click({ kind: "role", role: "button", name: "Complete", exact: true });
const done = await until(
  () => /Status\s+Complete/.test(document.body.innerText),
  20000,
);
const closeOutMs = Date.now() - t0;
return { stage: 7, checklist: "3 of 3, signed off", complete: done, closeOutMs, pass: done && closeOutMs < 30000 };
