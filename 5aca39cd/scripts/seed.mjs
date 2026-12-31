import {chromium,login,URLS} from "./lib.mjs"; import {writeFileSync} from "node:fs"; import {randomUUID} from "node:crypto";
const B64="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";const label=id=>{const bits=[...id.replaceAll("-","")].map(d=>parseInt(d,16).toString(2).padStart(4,"0")).join("")+"0000";let o="a";for(let i=0;i<bits.length;i+=6)o+=B64[parseInt(bits.slice(i,i+6),2)];return o};
const side=process.argv[2]; const b=await chromium.launch(); const O=URLS[side];
const who=async n=>{const c=await b.newContext(); const p=await login(c,side,n);
 return async(m,u,d)=>p.evaluate(async([m,u,d])=>{const r=await fetch(u,{method:m,headers:d?{"content-type":"application/json"}:{},body:d?JSON.stringify(d):undefined});const t=await r.text();return{status:r.status,text:t,type:r.headers.get("content-type")}},[m,u,d]).then(r=>{let j;try{j=JSON.parse(r.text)}catch{}; return {...r,json:j}});};
const [priya,dana,owen]=await Promise.all(["priya.nair","dana.reyes","owen.clarke"].map(who));
const S=(await priya("GET","/api/session")).json; const site=(JSON.stringify(S).match(/"id":"([0-9a-f-]{36})","code":"D02"/)||JSON.stringify(S).match(/"code":"D02"[^}]*?"id":"([0-9a-f-]{36})"/)||[])[1]; if(!site){console.log(JSON.stringify(S).slice(0,800));process.exit(1)}
const assets=(await priya("GET",`/api/sites/${site}/assets`)).json; const list=assets.assets??assets; const motor=list.find(a=>a.code==="AST-0001"), fan=list.find(a=>a.code==="AST-0002");
const out={site,wo:{},asset:{id:motor.id,code:motor.code}};
const mk=async(k,title)=>{const id=randomUUID();const r=await priya("POST",`/api/sites/${site}/work-orders`,{id,asset_id:fan.id,location_id:null,title,work_type:"corrective",sub_type_id:null,description:"Vibration noted on the night round.",estimated_hours:2,urgency:"normal"});
 if(r.status>201){console.log(k,r.status,r.text.slice(0,300));return} out.wo[k]={id,code:r.json.work_order.code??r.json.work_order.number,title,version:r.json.work_order.version};};
const say=async(f,table,record,body)=>{const r=await f("POST","/api/comments",{id:randomUUID(),table,record,body,mentions:[],to_requester:false,photos:[]}); if(r.status>201)console.log("comment",r.status,r.text.slice(0,200))};
await mk("main","Tighten fan guard bolts");
await mk("next","Grease fan bearings");
await mk("post","Replace fan belt");
await mk("edit","Check fan alignment");
await mk("cut","Clean fan housing");
await mk("long","Inspect the cooling fan guard, the inlet screen, the discharge duct and every support bracket on the north side of Packaging Hall before the Line 3 restart");
await mk("many","Balance fan rotor");
for(const k of Object.keys(out.wo)){const w=out.wo[k]; await say(dana,"work_order",w.id,k==="long"?"The guard on the drive end has two loose bolts and one missing washer. I marked both with paint, took the readings again after lunch, and the vibration was still above the limit at full speed. ".repeat(3).trim():"Two guard bolts are loose on the drive end."); await say(priya,"work_order",w.id,"Bring the torque wrench from the store.");}
let r=await priya("GET",`/api/work-orders/${out.wo.many.id}`); let v=r.json.work_order.version;
for(let i=0;i<58;i++){const r=await priya("PATCH",`/api/work-orders/${out.wo.many.id}`,{version:v,description:`Rotor note ${i+1}`}); if(r.status!==200){console.log(i,r.status,r.text.slice(0,200));break} v=r.json.work_order.version}
for(const w of Object.values(out.wo)){const r=await priya("GET",`/api/work-orders/${w.id}`);const x=await priya("PATCH",`/api/work-orders/${w.id}`,{version:r.json.work_order.version,description:"Vibration noted on the night round. Check both ends."}); if(x.status!==200)console.log(x.status,x.text.slice(0,200))}
await say(dana,"asset",motor.id,"Bearing noise is back on the drive side.");
const q=await owen("POST","/api/requester/requests",{id:randomUUID(),label:label(fan.id),description:"Fan guard rattles when Line 3 starts.",photos:[]}); console.log("req",q.status,q.text.slice(0,300));
const reqs=await priya("GET",`/api/sites/${site}/requests`); console.log("reqs",reqs.status,reqs.text.slice(0,500));
// the server's real answers for a missing record
const U="00000000-0000-4000-8000-00000000dead"; out.notFound={};
for(const [k,m,u,d] of [["history","GET",`/api/sites/${site}/audit?table=work_order&record=${U}`],["comments","GET",`/api/comments?table=work_order&record=${U}`],["detail","GET",`/api/work-orders/${U}`],["checklist","GET",`/api/work-orders/${U}/checklist`],["commentPost","POST","/api/comments",{id:randomUUID(),table:"work_order",record:U,body:"x",mentions:[],to_requester:false,photos:[]}],["assetHistory","GET",`/api/sites/${site}/audit?table=asset&record=${U}`],["assetComments","GET",`/api/comments?table=asset&record=${U}`],["requestComments","GET",`/api/comments?table=request&record=${U}`],["requestHistory","GET",`/api/sites/${site}/audit?table=request&record=${U}`],["historyBadSite","GET",`/api/sites/${U}/audit?table=work_order&record=${out.wo.main.id}`]]){const r=await priya(m,u,d);out.notFound[k]={status:r.status,type:r.type,body:r.text.slice(0,300)}}
writeFileSync(`/srv/v/drive/seed-${side}.json`,JSON.stringify(out,null,1)); console.log(JSON.stringify(out,null,1)); await b.close();
