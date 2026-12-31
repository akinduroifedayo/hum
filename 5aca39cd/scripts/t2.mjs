import {chromium,start,rec,leaks,save,all,sleep,GONE} from "./h.mjs";
const b=await chromium.launch(); const jobs=[]; const W="The torque wrench is out for calibration until Friday, so I will use the spare one from Line 3.";
const br=s=>({t:s.t,title:s.title.slice(0,30),acts:s.acts,head:s.head,li:s.li,gone:s.gone,retry:s.retry,errs:s.errs,box:s.box,post:s.post,focus:s.focus});
const posts=x=>x.ctl.log.filter(l=>l.kind==="post").length;
const goneAll=x=>{x.ctl.history=x.ctl.comments=x.ctl.detail="nf";x.ctl.list="drop"};
for(const side of ["head","base"]){
 // 1c all gone, no draft; G full page message, reopen + reconnect
 jobs.push(async function g1(){const x=await start(b,side);await x.open("main");await x.mark("a");await x.reconnect(()=>goneAll(x));await sleep(3000);let e=await x.now();await x.shot(`${side}-1c-all-gone`);
  rec(`${side} 1c/G all reads refused, no draft`,"page's own message once, no entries/count/actions",br(e),side==="base"?undefined:e.gone===1&&e.li===0&&e.acts===0);
  const n0=x.ctl.log.length;await sleep(10000);rec(`${side} 8/G requests in 10 s while gone`,"no loop",x.ctl.log.length-n0,x.ctl.log.length-n0<=1);
  if(side==="head"){Object.assign(x.ctl,{history:"ok",comments:"ok",detail:"ok",list:"ok"});await x.mark("r");await x.reconnect();await sleep(2500);e=await x.now();const l=await x.since("r");rec("G reconnect once it is back","page, entries, count come back",br(e),e.li===3&&e.gone===0);await x.shot("head-G-reconnect-recovered");
   await x.reconnect(()=>goneAll(x));await sleep(2500);Object.assign(x.ctl,{history:"ok",comments:"ok",detail:"ok",list:"ok"});await sleep(2500);await x.p.locator(`[data-work-id="${x.S.wo.next.id}"]`).first().click();await sleep(1500);const o=await x.now();await x.p.locator(`[data-work-id="${x.ctl.id}"]`).first().click();await sleep(2000);e=await x.now();rec("G reopening from the list once it is back","record and Activity return",{other:br(o),reopened:br(e)},e.li===3&&e.gone===0);}
  else {Object.assign(x.ctl,{history:"ok",comments:"ok",detail:"ok",list:"ok"});await x.reconnect();await sleep(2500);rec("base G reconnect once it is back","(base)",br(await x.now()));}
  await x.ctx.close()});
 // 3 draft + refresh refused, all gone; C; D
 jobs.push(async function d1(){const x=await start(b,side);await x.open("main");await x.compose(W);await x.reconnect(()=>goneAll(x));await sleep(1500);let e=await x.now();await x.shot(`${side}-3b-draft-page`);await x.see();await x.shot(`${side}-3b-draft-close`,{el:".nq-activity",clip:true});
  rec(`${side} 3b/4 draft, refresh refused`,"words stay, message once, Comment disabled, no contradiction",br(e),side==="base"?undefined:e.gone===1&&e.box===W.slice(0,60)&&e.post===false&&e.li===0);
  const tools=await x.p.locator(".comment-compose button").evaluateAll(n=>n.map(e=>(e.getAttribute("aria-label")||e.innerText.trim())+":"+(e.disabled?"off":"on")));
  await x.box().focus();await x.p.keyboard.press("Control+Enter");await x.p.keyboard.press("Meta+Enter");await x.p.locator(".comment-compose button[type=submit]").click({force:true,timeout:800}).catch(()=>{});await x.p.evaluate(()=>document.querySelector(".comment-compose").requestSubmit());await sleep(500);
  await x.box().focus();await x.p.keyboard.press("Control+A");await x.p.keyboard.press("Control+C");const clip=await x.p.evaluate(()=>navigator.clipboard.readText());const ro=await x.box().evaluate(e=>({ro:e.readOnly,dis:e.disabled}));
  rec(`${side} C send while gone`,"0 POSTs; draft copyable",{posts:posts(x),tools,copied:clip===W,ro},side==="base"?undefined:posts(x)===0&&clip===W);
  // D: clear, then leave the box, touch nothing else
  await x.p.keyboard.press("End");await x.box().fill("");await sleep(1500);const mid=await x.now();await x.shot(`${side}-F-emptied-caret-in-box`);
  await x.mark("d");const t0=Date.now();await sleep(5000);const still=await x.now();await x.mark("blur");await x.box().evaluate(e=>e.blur()).catch(()=>{});await sleep(2500);const l=await x.since("blur");const s=l.find(s=>s.title===""&&s.acts===0);e=await x.now();await x.shot(`${side}-D-settled`);
  rec(`${side} D cleared draft`,"settles to page message by itself",{caretStillIn5s:br(still),afterLeaving:s?`${s.t} ms`:"never",end:br(e)},side==="base"?undefined:!!s&&e.gone===1);await x.ctx.close()});
 // F: cut / backspace / undo while gone
 for(const how of ["cut","backspace"]) jobs.push(async function f(){const x=await start(b,side);await x.open("cut");await x.compose("Two bolts");await x.reconnect(()=>goneAll(x));await sleep(1200);await x.box().focus();
  if(how==="cut"){await x.p.keyboard.press("Control+A");await x.p.keyboard.press("Control+X")}else for(let i=0;i<9;i++)await x.p.keyboard.press("Backspace");
  await sleep(1800);const e=await x.now();await x.p.keyboard.press("Control+Z");if(how==="backspace")for(let i=0;i<9;i++)await x.p.keyboard.press("Control+Z");await sleep(600);const u=await x.now();
  await x.p.keyboard.press("Control+A");await x.p.keyboard.press("Delete");await sleep(300);await x.p.keyboard.press("Tab");await sleep(2500);const z=await x.now();if(how==="cut")await x.shot(`${side}-F-after-tab`);
  rec(`${side} F ${how} while gone`,"box and caret stay, undo restores; leaving moves on with focus",{emptied:br(e),undo:br(u),afterTab:br(z)},side==="base"?undefined:e.box===""&&e.focus.startsWith("textarea")&&u.box==="Two bolts"&&z.box===null&&z.gone===1);await x.ctx.close()});
 jobs.push(async function flive(){const x=await start(b,side);await x.open("cut");await x.compose("Two bolts");await x.p.keyboard.press("Control+A");await x.p.keyboard.press("Control+X");await sleep(1200);const e=await x.now();await x.p.keyboard.press("Control+Z");await sleep(400);const u=await x.now();rec(`${side} F live cut then undo`,"box stays, undo restores",{cut:br(e),undo:br(u)},u.box==="Two bolts");await x.ctx.close()});
 // E: POST refused; (i) reads OK, (ii) all gone
 for(const v of ["reads-ok","all-gone"]) jobs.push(async function e(){const x=await start(b,side);await x.open("main");await x.compose(W);x.ctl.post="nf";if(v==="all-gone")goneAll(x);await x.p.locator(".comment-compose button[type=submit]").click();await sleep(1500);const s=await x.now();await x.see();await x.shot(`${side}-E-post-refused-${v}`,{el:".nq-activity",clip:true});await x.shot(`${side}-E-page-${v}`);const txt=await x.p.locator(".comment-compose").innerText();rec(`${side} E/3a POST not_found, ${v}`,"words kept, no 'didn't reach Hum' beside gone",{...br(s),formText:txt.replace(/\s+/g," "),reach:/didn’t reach Hum/.test(txt),posts:posts(x)},side==="base"?undefined:!/didn’t reach Hum/.test(txt)&&s.box!==null);await x.ctx.close()});
}
await all(jobs,6);save("t2");await b.close();
