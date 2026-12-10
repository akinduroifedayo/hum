// Milestone 2 journey, see ../m2-journey.md. Synthetic data only.
const WEB = "http://127.0.0.1:5392"; // set the web port from run.json
const PASSWORD = "sample dev password 155"; // as printed by the fixture
const TITLE = "M-304 squealing, hot housing";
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
  await click({ kind: "role", role: "button", name: "Work orders", exact: true });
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
const INVITE = "http://localhost:5392/invite/PASTE-CODE";
await navigate(INVITE);
await waitFor("Set password and join");
await type(role("textbox", "Password"), "sample guest password 179 demo");
await click(role("button", "Set password and join"));
await waitFor("Guest access");
const onlyOne = await evaluate(() => (document.body.innerText.match(/WO-\d{4}/g) || []).length === 1);
await click(text(TITLE));
await waitFor("Photos and recordings");
await type(role("textbox", "Comment"), "Bearing housing at 71 °C before lockout. Shaft play looks normal. (synthetic demo)");
await click({ kind: "role", role: "button", name: "Comment", exact: true });
await sleep(800);
await evaluate(async () => {
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 900;
  const g = c.getContext("2d");
  g.fillStyle = "#556";
  g.fillRect(0, 0, 1200, 900);
  g.fillStyle = "#fc6";
  g.font = "64px sans-serif";
  g.fillText("M-304 guest photo (synthetic)", 80, 450);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
  const inputs = document.querySelectorAll("input[type=file]");
  const input = inputs[inputs.length - 1];
  const dt = new DataTransfer();
  dt.items.add(new File([blob], "m304-guest.jpg", { type: "image/jpeg" }));
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
});
const photo = await until(() => document.body.innerText.includes("Photo uploaded and verified"), 20000);
return { stage: 6, onlyOwnWork: onlyOne, photo, pass: onlyOne && photo };
