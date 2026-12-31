import { WEB, password } from "./api.mjs"; import { chromium, STATE } from "./drive.mjs";
const b = await chromium.launch(), c = await b.newContext(), p = await c.newPage(); await p.goto(WEB);
await p.getByLabel("Email").fill("priya.nair@example.test"); await p.getByLabel("Password", { exact: true }).fill(password); await p.getByRole("button", { name: "Sign in", exact: true }).click();
await p.waitForTimeout(3000); await c.storageState({ path: STATE }); console.log(await p.title(), p.url()); await b.close();
