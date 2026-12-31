import {world,pair} from "./api.mjs"; import * as d from "./drive.mjs";
const w=await world(), b=await d.chromium.launch();
for (const size of [320,1440]) { const h=await d.openPage(b,size); for (const [input,gap] of [["key",60],["key",100],["key",150],["mouse",100],["mouse",150]]) {
 const p=await pair(w,"P"); await d.toReview(h,w,p); const before=await d.held(w,p); await d.clearLog(h.page);
 await (input==="key"?d.enters:d.clicks)(h.page,gap); await d.sleep(1200);
 console.log(JSON.stringify(await d.record(h,w,p,before,{input,gap}))); } }
await b.close();
