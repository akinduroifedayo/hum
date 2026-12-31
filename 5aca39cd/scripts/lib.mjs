import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire("/usr/lib/node_modules/");
let pw; try { pw = require("playwright"); } catch { pw = createRequire(process.cwd()+"/")("playwright"); }
export const { chromium } = pw;
const src = readFileSync("/srv/v/head2/checkout/scripts/dev-fixture.mjs","utf8");
export const PW = /const password =\s*"([^"]+)"/.exec(src)[1];
export const URLS = { head: "http://127.0.0.1:5867", base: "http://127.0.0.1:5877" };
export async function login(ctx, side, who="priya.nair") {
  const p = await ctx.newPage(); await p.goto(URLS[side]);
  await p.getByLabel("Email").fill(`${who}@example.test`);
  await p.getByLabel("Password", {exact:true}).fill(PW);
  await p.getByRole("button",{name:"Sign in"}).click();
  await p.getByLabel("Password",{exact:true}).waitFor({state:"detached"});
  return p;
}
