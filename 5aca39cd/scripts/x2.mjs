import {chromium,login,URLS} from "./lib.mjs"; import {readFileSync} from "node:fs";
const s=JSON.parse(readFileSync("/srv/v/drive/seed-head.json")); const b=await chromium.launch(); const c=await b.newContext({viewport:{width:1440,height:900}}); const p=await login(c,"head");
p.on("request",r=>{const u=new URL(r.url()); if(u.pathname.startsWith("/api")&&u.href.includes(s.wo.main.id)) console.log(r.method(),u.pathname+u.search)});
await p.getByRole("button",{name:"Work orders"}).first().click(); await p.getByRole("button",{name:/^Tighten fan guard bolts/}).first().click(); await p.waitForTimeout(2500); console.log(p.url());
const t=await p.locator("main").ariaSnapshot(); console.log(t.slice(0,9000)); await p.screenshot({path:"/srv/v/shots/x2.png"}); await b.close();
