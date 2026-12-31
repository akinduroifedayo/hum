import * as d from "./lib.mjs";
for (const [flow,size,touch] of [["fill",320,false],["move",1440,false],["fill",320,true]]) {
const w = await d.freshSite(await d.world()), h = await d.open(size,{touch}), p = await d.pair(w,"S");
for (const cpu of [1,6]) { let t=Date.now(); await d.toReview(h,w,p,flow); console.log("open",Date.now()-t); const before=await d.held(w,p); await d.cpu; await h.cpu(cpu); await d.start(h); const press=d.presser(h), xy=await d.middle(h.page); const n=Date.now()+20; const inp=touch?"tap":"mouse"; await press(inp,n,30,xy); await press(inp,n+120,30,[xy[0]+3,xy[1]]); await d.sleep(1500); console.log(JSON.stringify(await d.finish(h,w,p,before,{flow,cpu}))); await h.cpu(1);} 
if(size==320&&!touch) await h.page.screenshot({path:"/tmp/s.png"}); await h.done(); }
