// Milestone 2 journey, see ../m2-journey.md. Synthetic data only.
const WEB = "http://127.0.0.1:5392"; // set the web port from run.json
const PASSWORD = "sample dev password 155"; // scripts/dev-fixture.mjs (the launcher redacts it from the log)
const TITLE = "M-304 squealing, hot housing";
const GUEST_JOB = "M-304 coupling guard refit"; // seeded by the demo fixture
const PROBLEM = "Drive motor M-304 is squealing and the housing is hot (synthetic demo)";
async function until(check, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await evaluate(check)) return true;
    await sleep(200);
  }
  return false;
}
// Stage 2, tab B: no account. Scan = open the label URL. Set TOKEN.
// localhost is another origin than 127.0.0.1, so no one is signed in here.
const TOKEN = "PASTE_TOKEN"; // from "Demo at D02: … /q/<token>"
const t0 = Date.now();
await navigate(WEB.replace("127.0.0.1", "localhost") + "/q/" + TOKEN);
await waitFor("Send request");
await type({ kind: "role", role: "textbox", name: "What’s wrong?", exact: false }, PROBLEM);
const attached = await evaluate(async () => {
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 900;
  const g = c.getContext("2d");
  g.fillStyle = "#445";
  g.fillRect(0, 0, 1200, 900);
  g.fillStyle = "#fd8";
  g.font = "64px sans-serif";
  g.fillText("M-304 report photo (synthetic)", 80, 450);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
  const input = document.querySelector("input[type=file]");
  const dt = new DataTransfer();
  dt.items.add(new File([blob], "m304-report.jpg", { type: "image/jpeg" }));
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
});
await waitFor("Photos 1 of 5");
const sentAt = Date.now();
await click(role("button", "Send request"));
const sent = await until(() => document.body.innerText.includes("Request sent"), 30000);
const receipt = await evaluate(
  () => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")).find((h) => h?.startsWith("/r/") || h?.includes("/r/")) || null,
);
return { stage: 2, attached, sent, receipt, sentAt, ms: Date.now() - t0, pass: sent && !!receipt && Date.now() - t0 < 60000 };
