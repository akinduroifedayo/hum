import { createRequire } from "node:module"; const { chromium } = createRequire(import.meta.url)("playwright");
import {world,pair,password,WEB} from "./api.mjs"; const w=await world(); const p=await pair(w,"X");
const b=await chromium.launch(); console.log(b.version());
const c=await b.newContext({viewport:{width:1440,height:900}}); const g=await c.newPage();
await g.goto(WEB); await g.getByLabel("Email").fill("priya.nair@example.test"); await g.getByLabel("Password",{exact:true}).fill(password); await g.getByRole("button",{name:"Sign in"}).click();
await g.waitForTimeout(3000); console.log(g.url());
await c.storageState({path:"../../state.json"});
for (const u of [`/?site=${w.site}&work-order=${p.pump}`,`/?work-order=${p.pump}&site=D02`]) { await g.goto(WEB+u); await g.waitForTimeout(2500); console.log(u,g.url(),await g.getByRole("button",{name:/Fill shortage/}).count()); await g.screenshot({path:"/tmp/x.png"});}
await g.screenshot({path:"/tmp/x.png"}); await b.close();
