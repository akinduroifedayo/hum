import {chromium,login,URLS} from "./lib.mjs"; import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
export {chromium};
export const seed=s=>JSON.parse(readFileSync(`/srv/v/drive/seed-${s}.json`,"utf8"));
// The answer Hum really gave for an unknown record (seed-*.json, notFound).
export const NF={status:404,contentType:"application/json",body:'{"error":"not_found"}'};
export const GONE=/isn’t at this site any more|no longer available at this site/;
export const OUT="/srv/v/out"; mkdirSync(OUT+"/shots",{recursive:true});
export const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const states={};
export async function state(b,side,who="priya.nair"){const k=side+who; return states[k]??=(async()=>{const c=await b.newContext();await login(c,side,who);const s=await c.storageState();await c.close();return s})();}
export async function start(b,side,{w=1440,h=900,dark=false,reduced=false,who,video,mobile=false,css}={}){
  const ctx=await b.newContext({storageState:await state(b,side,who),viewport:{width:w,height:h},colorScheme:dark?"dark":"light",reducedMotion:reduced?"reduce":"no-preference",hasTouch:mobile,deviceScaleFactor:video?1:2,permissions:["clipboard-read","clipboard-write"],...(video?{recordVideo:{dir:OUT+"/video",size:{width:w,height:h}}}:{})});
  const p=await ctx.newPage(); const errs=[]; p.on("pageerror",e=>errs.push(e.message));
  const S=seed(side);
  const ctl={id:null,history:"ok",comments:"ok",detail:"ok",post:"ok",list:"ok",log:[],held:[]};
  const act=async(route,mode,kind)=>{
    if(mode==="hold"){ await new Promise(res=>ctl.held.push({kind,route,go:async m=>{await act(route,m,kind);res()}})); return; }
    if(mode==="nf") return route.fulfill(NF).catch(()=>{});
    if(mode==="500") return route.fulfill({status:500,contentType:"application/json",body:'{"error":"server_error"}'}).catch(()=>{});
    if(mode==="403") return route.fulfill({status:403,contentType:"application/json",body:'{"error":"role_refused"}'}).catch(()=>{});
    if(mode==="abort") return route.abort("timedout").catch(()=>{});
    return route.continue().catch(()=>{});
  };
  ctl.release=async(kind,mode)=>{const mine=ctl.held.filter(x=>x.kind===kind);ctl.held=ctl.held.filter(x=>x.kind!==kind);for(const x of mine)await x.go(mode);return mine.length};
  await p.route(u=>u.pathname.startsWith("/api/"),async route=>{
    const r=route.request(),u=new URL(r.url()),m=r.method(); const mine=ctl.id&&u.href.includes(ctl.id); let kind=null;
    if(m==="GET"&&mine&&/\/audit$/.test(u.pathname))kind="history";
    else if(m==="GET"&&mine&&u.pathname==="/api/comments")kind="comments";
    else if(m==="GET"&&mine&&/^\/api\/(work-orders|assets|requests)\/[^/]+$/.test(u.pathname))kind="detail";
    else if(m==="GET"&&mine&&/^\/api\/work-orders\/[^/]+\//.test(u.pathname))kind="sub";
    else if(m==="POST"&&/^\/api\/comments/.test(u.pathname))kind="post";
    else if(m==="GET"&&ctl.list!=="ok"&&/\/sites\/[^/]+\/work-orders$/.test(u.pathname)){
      const res=await route.fetch().catch(()=>null); if(!res)return route.abort().catch(()=>{}); const j=await res.json(); j.work_orders=j.work_orders.filter(x=>x.id!==ctl.id); return route.fulfill({response:res,json:j}).catch(()=>{});}
    if(!kind)return route.continue().catch(()=>{});
    const mode=kind==="sub"?(ctl.detail==="nf"?"nf":"ok"):ctl[kind];
    if(kind!=="sub")ctl.log.push({t:Date.now(),m,kind,mode,q:u.search.includes("activity=")?"kind":u.search.includes("cursor=")?"older":""});
    return act(route,mode,kind);
  });
  const x={ctx,p,ctl,S,side,errs,w};
  x.open=async(k)=>{ctl.id=S.wo[k].id; await p.goto(URLS[side]+"/"); await p.getByRole("button",{name:"Work orders"}).first().click(); await p.locator(`[data-work-id="${ctl.id}"], main button`,{hasText:S.wo[k].title}).first().click(); await p.locator(".nq-activity .audit-activity li").first().waitFor(); await p.getByText("Bring the torque wrench from the store.").first().waitFor({timeout:8000}).catch(()=>{}); await p.evaluate(sampler); };
  x.gone=async()=>p.getByText(GONE).first().waitFor({timeout:8000});
  x.reconnect=async(during)=>{await ctx.setOffline(true);await sleep(500);if(during)await during();await ctx.setOffline(false);};
  x.now=()=>p.evaluate(()=>window.__snap());
  x.mark=async n=>p.evaluate(n=>window.__marks.push({n,t:performance.now(),i:window.__log.length}),n);
  x.since=async n=>p.evaluate(n=>{const m=window.__marks.filter(x=>x.n===n).at(-1);const prev=window.__log.slice(0,m.i).at(-1);return [prev,...window.__log.slice(m.i)].filter(Boolean).map(s=>({...s,t:Math.round(s.t-m.t)}))},n);
  x.shot=async(name,opt={})=>{const el=opt.el?p.locator(opt.el).first():null; if(el)await el.scrollIntoViewIfNeeded().catch(()=>{}); await (opt.clip&&el?el:p).screenshot({path:`${OUT}/shots/${name}.png`});};
  x.see=async()=>{await p.locator(".nq-activity").first().evaluate(e=>e.scrollIntoView({block:"start"})).catch(()=>{});await sleep(150)};
  x.box=()=>p.locator(".comment-compose textarea");
  x.compose=async t=>{await p.locator(".nq-activity").getByRole("button",{name:"Comment",exact:true}).first().click(); await x.box().waitFor(); await x.box().fill(t);};
  return x;
}
function sampler(){
  window.__log=[];window.__marks=[];let last="";
  window.__snap=()=>{const q=(s,r=document)=>[...r.querySelectorAll(s)].filter(e=>e.offsetParent!==null||e.getClientRects().length);
    const act=document.querySelector(".nq-activity")??document.querySelector(".asset-side, .rq-side"); const body=document.querySelector("main")?.innerText??""; const box=document.querySelector(".comment-compose textarea"); const sub=document.querySelector(".comment-compose button[type=submit]");
    return {title:q("main h1").map(e=>e.innerText).join("|"),status:/To plan/.test(q(".wo-record-sheet, main").map(e=>e.innerText).join("").slice(0,4000)),acts:q("main button").filter(b=>/^(Change status|Edit)$/.test(b.innerText.trim())).length,
      head:act?.querySelector("h2[id$=activity]")?.innerText.replace(/\s+/g," ")??q("[role=tab]").map(e=>e.innerText.replace(/\s+/g," ")).join(","),
      li:q(".audit-activity li").length,old:/Bring the torque wrench|Two guard bolts are loose|Bearing noise is back|Asked the night shift/.test(q(".audit-activity").map(e=>e.innerText).join(" ")),
      gone:(document.body.innerText.match(/isn’t at this site any more|no longer available at this site/g)??[]).length,
      all:q("button").some(b=>/^(All activity|Show less activity)$/.test(b.innerText.trim())),older:q("button").some(b=>/older/i.test(b.innerText)),
      retry:q("button").filter(b=>b.innerText.trim()==="Try again").length,
      errs:[...new Set(q("[role=alert],[role=status]",document.querySelector("main")??document).map(e=>e.innerText.trim().replace(/\s+/g," ")).filter(Boolean))].filter(t=>!/^\d+ open/.test(t)).slice(0,5),
      skel:q(".hum-skeleton,[aria-busy=true]").length>0,
      box:box?box.value.slice(0,60):null,post:sub?!sub.disabled:null,focus:(e=>e===document.body?"body":`${e.tagName.toLowerCase()}:${(e.getAttribute("aria-label")||e.innerText||e.value||"").slice(0,40)}`)(document.activeElement)}};
  const rec=()=>{const s=window.__snap();const k=JSON.stringify(s);if(k!==last){last=k;window.__log.push({t:performance.now(),...s})}};
  new MutationObserver(rec).observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true});setInterval(rec,25);rec();
}
export const leaks=l=>l.filter(s=>s.li>0||s.old||/\d/.test(s.head.replace(/Details/,""))||s.all||s.older);
export const results=[]; export const rec=(id,expected,observed,ok,shots=[])=>{results.push({id,expected,observed,ok,shots});console.log(ok===true?"OK  ":ok===false?"FAIL":"NOTE",id,"::",typeof observed==="string"?observed:JSON.stringify(observed))};
export const save=n=>writeFileSync(`${OUT}/${n}.json`,JSON.stringify(results,null,1));
export async function all(jobs,n=5){const q=[...jobs];await Promise.all(Array.from({length:n},async()=>{while(q.length){const j=q.shift();try{await j()}catch(e){rec("ERROR "+j.name,"", String(e.message).slice(0,400),null)}}}))}
