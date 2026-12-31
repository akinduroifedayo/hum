import { randomUUID } from "node:crypto";import fs from "node:fs";
const server=process.env.HUM_URL,S='/tmp/claude-0/s/961664500098/scratchpad',step=process.argv[2],F=S+"/undo2.json";
const password=/const password = "([^"]+)"/.exec(fs.readFileSync(S+"/head/scripts/dev-fixture.mjs","utf8"))[1];
const raw=async(t,m,p,b)=>{const r=await fetch(server+p,{method:m,headers:{"content-type":"application/json",...(t?{authorization:`Bearer ${t}`}:{})},...(b?{body:JSON.stringify(b)}:{})});return {s:r.status,text:await r.text()}};
const call=async(t,m,p,b)=>{const r=await raw(t,m,p,b);if(r.s>201)throw new Error(`${m} ${p.replace(/[0-9a-f-]{36}/g,'ID').replace(/links\/.*/,'links/x')} ${r.s} ${r.text.slice(0,700)}`);return JSON.parse(r.text||"null")};
const si=async e=>call(null,"POST","/api/auth/sign-in",{email:e,password,client:"phone",device_id:randomUUID()});
const {token:priya,sites}=await si("priya.nair@example.test"),{token:dana}=await si("dana.reyes@example.test"),{token:ada}=await si("ada.admin@example.test");
const site=sites[0].id,I=`/api/sites/${site}/imports`;
const all=async()=>{const o=await call(priya,"GET",`/api/sites/${site}/work-orders`);return o.work_orders??o.items??o.rows};
if(step==="viewer"){const r=await call(ada,"POST",`/api/people?site=${site}`,{name:"Vera Lindqvist",email:"vera.viewer@example.test",company_role:null,sites:[{site_id:site,roles:["Viewer"]}]});
 const tok=(r.link.url??r.link.token??"").split("/").pop();const u=await raw(null,"POST",`/api/links/${tok}`,{password,client:"phone",device_id:randomUUID()});console.log("viewer added; link keys",Object.keys(r.link).join(),"join",u.s);const v=await si("vera.viewer@example.test");console.log("viewer sites/roles",JSON.stringify(v.sites.map(s=>[s.name,s.roles])))}
if(step==="import"){const ref=(await all()).find(w=>w.title==="Replace bearing on M-304");const f=await call(priya,"GET",`/api/work-orders/${ref.id}`);const r=f.work_order??f;
 const up=(name,csv,kind,columns,x={})=>({file_name:name,file:Buffer.from(csv).toString("base64"),sources:[{sheet:null,header_row:1,mappings:[{kind,columns,identify:0,rules:[],...x}]}]});
 let files=[up("places.csv","ID,Name\r\nL1,Import bay\r\n","location",[null,"name"]),up("machines.csv","ID,Name,At\r\nA1,Imported mill,L1\r\n","asset",[null,"name","location"]),up("work.csv","ID,Title,Asset\r\nX1,Reseat guard switch G-7,A1\r\n","work_order",[null,"name","asset"],{blanks:{status:"approved",priority:"normal",work_type:"corrective"}})];
 let pre=await raw(ada,"POST",`${I}/preview`,{files});if(pre.text.startsWith('{"error":"sources_needed"')){const q=JSON.parse(pre.text).files;console.log("sources asked",q.length);files=files.map(f=>{const a=q.find(x=>x.source===f.file_name);return a?{...f,sources:f.sources.map(s=>({...s,continues:null,...(a.group&&{system:"new"})}))}:f});pre=await raw(ada,"POST",`${I}/preview`,{files})}
 if(pre.s!==200)throw new Error(pre.s+pre.text.slice(0,600));pre=JSON.parse(pre.text);
 const rep=await call(ada,"POST",I,{files,id:randomUUID(),digest:pre.digest});console.log("import",rep.outcomes.map(o=>o.kind+":"+!!o.record_id).join());const linked=(await all()).find(w=>w.title==="Reseat guard switch G-7");
 const insp=(await call(priya,"POST",`/api/sites/${site}/work-orders`,{asset_id:r.asset_id,location_id:r.location_id??null,title:"Guard switch check on Line 3",work_type:"corrective",sub_type_id:null,description:null,estimated_hours:null,urgency:"normal"})).work_order;
 const wo=`/api/work-orders/${insp.id}`;for(const title of ["Guard switch G-7 clicks when closed","Guard bolts are tight"])await call(priya,"POST",`${wo}/checklist/steps`,{kind:"pass_fail",title,required:true});
 await call(priya,"PATCH",wo,{lead_id:r.lead_id,assignee_ids:[],crew_id:r.crew_id,scheduled_day:r.scheduled_day,scheduled_shift_id:r.scheduled_shift_id,estimated_hours:1});
 await call(priya,"POST",`${wo}/plan`,{from:insp.status});await call(priya,"POST",`${wo}/schedule`,{from:"planned"});await call(dana,"POST",`${wo}/start`,{from:"scheduled"});
 const ss=(await call(priya,"GET",`${wo}/checklist`)).steps;const ids=[];for(const s of ss){const id=randomUUID();ids.push([s.title,id]);await call(dana,"POST",`${wo}/checklist/results`,{id,step_id:s.id,outcome:"fail"})}
 const R=t=>ids.find(x=>x[0].startsWith(t))[1];
 await call(priya,"POST",`${wo}/checklist/findings/${R("Guard bolts")}/responses`,{id:randomUUID(),kind:"no_action",reason:"Bolts were checked with a torque wrench and are tight"});
 await call(priya,"POST",`${wo}/checklist/findings/${R("Guard switch")}/responses`,{id:randomUUID(),kind:"link",linked_work_order_id:linked.id});
 fs.writeFileSync(F,JSON.stringify({site,rep:rep.id,insp:insp.id,code:insp.code,linked:linked.id,lcode:linked.code,title:linked.title,lstatus:linked.status,wo1:ref.id}));console.log(insp.code,"->",linked.code,linked.status)}
if(step==="follow"){const st=JSON.parse(fs.readFileSync(F));const f=await call(priya,"GET",`/api/work-orders/${st.wo1}`);const r=f.work_order??f;const n=(await call(priya,"POST",`/api/sites/${site}/work-orders`,{asset_id:r.asset_id,location_id:r.location_id??null,title:"Refit light curtain bracket",work_type:"corrective",sub_type_id:null,description:null,estimated_hours:null,urgency:"normal",follow_up_of:st.wo1})).work_order;console.log("follow-up",n.code)}
if(step==="cancel"||step==="undo"){const st=JSON.parse(fs.readFileSync(F));const vera=(await si("vera.viewer@example.test")).token;const g=async()=>{const x=await raw(vera,"GET",`/api/work-orders/${st.linked}`);return x.s+" "+(x.s===200?"":x.text)};
 console.log("viewer GET linked before",await g());
 const u=await call(ada,"GET",`${I}/${st.rep}/undo`);console.log("undo state",u.state);
 if(step==="cancel"){await call(priya,"POST",`/api/work-orders/${st.linked}/cancel`,{from:st.lstatus,reason:"Raised twice"});console.log("cancelled")}
 else{await call(ada,"POST",`${I}/${st.rep}/undo`,{digest:u.digest});console.log("undone")}
 console.log("viewer GET linked after",await g());const x=await raw(ada,"GET",`/api/work-orders/${st.linked}`);console.log("admin GET linked after",x.s)}
if(step==="scan"){let c=null,n=0;for(let i=0;i<60;i++){const a=await call(ada,"GET",`/api/sites/${site}/audit${c?`?before=${c}`:""}`);if(!i)console.log(Object.keys(a));for(const e of a.entries){n++;for(const f of e.fields)if(/WO-\d+/.test(JSON.stringify([f.before,f.after])))console.log(e.table,"|",e.code,"|",e.action,"|",f.name,"|",f.before,"|",f.after)}c=a.next??a.next_cursor??a.before;if(!c||!a.entries.length)break}console.log("entries",n)}

if(step==="part"){const {token:luis}=await si(process.argv[3]);const P=`/api/sites/${site}`;const st=JSON.parse(fs.readFileSync(F));
 const L=await call(luis,"GET",`${P}/parts`);const pid=(L.parts??L.items??L).find(x=>x.name==="Verification bracket M8").id;const d=await call(luis,"GET",`${P}/parts/${pid}`);const f=o=>{if(Array.isArray(o)){for(const x of o){const r=f(x);if(r)return r}}else if(o&&typeof o==="object"){if("bin_name" in o&&"id" in o)return o;for(const x of Object.values(o)){const r=f(x);if(r)return r}}};const b=f(d);
 console.log("count",(await raw(luis,"POST",`${P}/part-bins/${b.id}/counts`,{id:randomUUID(),counted_at:new Date().toISOString(),balance_version:b.balance_version??0,quantity:"8",reason:"First count"})).s);
 await call(luis,"POST",`${P}/part-issues`,{id:randomUUID(),part_bin_id:b.id,quantity:1,work_order_id:st.wo1,reason:"Bracket for light curtain"});st.part=pid;fs.writeFileSync(F,JSON.stringify(st));console.log("issued")}
if(step==="dump"){const st=JSON.parse(fs.readFileSync(F)),n=process.argv[3],out={};const wos=await all();
 for(const [who,em] of [["Admin","ada.admin"],["Planner","priya.nair"],["Technician","dana.reyes"],["Storekeeper","luis.ortega"],["Viewer","vera.viewer"]]){let t;try{t=(await si((process.env["E_"+who]??em)+"@example.test")).token}catch(e){console.log(who,"sign-in failed");continue}
  const recs=[["work_order",st.insp,"WO-0006"],["work_order",st.wo1,"WO-0001"],["work_order",wos.find(w=>w.code==="WO-0007").id,"WO-0007"],["work_order",st.linked,st.lcode+" own"],["part",st.part,"part"]];
  for(const [tb,id,k] of recs){const r=await raw(t,"GET",`/api/sites/${site}/audit?table=${tb}&record=${id}`);out[who+" "+k]=r}
  out[who+" site"]=await raw(t,"GET",`/api/sites/${site}/audit`)}
 fs.writeFileSync(`${S}/dump-${n}.json`,JSON.stringify(out,null,1));
 for(const [k,r] of Object.entries(out)){const j=r.s===200?JSON.parse(r.text):null;const refs=j?j.entries.flatMap(e=>e.fields.filter(f=>f.name!=="Code"&&(/WO-\d+/.test(f.after??"")||f.name==="Linked work order")).map(f=>`${e.code}/${e.action}/${f.name}=${f.after}`)):[];const hit=[st.lcode,st.title,st.linked].filter(x=>r.text.includes(x)).length;console.log(k,r.s,"| target strings found:",hit,"|",refs.join(" ; "))}}

if(step==="export"){const st=JSON.parse(fs.readFileSync(F));const r=await raw(ada,"POST",`/api/sites/${site}/audit/exports`,{});console.log("export",r.s,r.text.length);const L=r.text.split("\n");console.log(L[0].slice(0,300));for(const l of L)if(/linked to finding|WO-0005|Reseat|Follow-up|Part issued/.test(l)&&!/checklist_step/.test(l))console.log(l.replaceAll(st.linked,"LINKED-UUID").slice(0,420));
 const p1=JSON.parse((await raw(ada,"GET",`/api/sites/${site}/audit`)).text);const p2=JSON.parse((await raw(ada,"GET",`/api/sites/${site}/audit?cursor=${encodeURIComponent(p1.nextCursor)}`)).text);console.log("page1",p1.entries.length,"of",p1.total,"page2",p2.entries.map(e=>e.code+" "+e.action).join("; "))}
