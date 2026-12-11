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
// Stage 1, tab A: Priya opens Requests and leaves it open for stage 3.
await signIn("priya.nair@example.test");
await click({ kind: "role", role: "button", name: "Work orders", exact: true });
await sleep(600);
await click({ kind: "role", role: "button", name: "Requests", exact: true });
await sleep(800);
// Note when the problem first shows, without a reload, for stage 3.
const watching = await evaluate(`(() => {
  window.__m2 = {};
  const p = ${JSON.stringify(PROBLEM)};
  const check = () => {
    if (!window.__m2.seenAt && document.body.innerText.includes(p)) window.__m2.seenAt = Date.now();
  };
  new MutationObserver(check).observe(document.body, { subtree: true, childList: true, characterData: true });
  check();
  return !window.__m2.seenAt;
})()`);
return { stage: 1, requestsOpen: true, watching, pass: watching };
