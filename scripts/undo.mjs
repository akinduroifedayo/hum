import { randomUUID } from "node:crypto";import fs from "node:fs";
const server=process.env.HUM_URL,S='.',step=process.argv[2];
const password=/const password = "([^"]+)"/.exec(fs.readFileSync(S+"/head/scripts/dev-fixture.mjs","utf8"))[1];
const call=async(t,m,p,b)=>{const r=await fetch(server+p,{method:m,headers:{"content-type":"application/json",...(t?{authorization:`Bearer ${t}`}:{})},...(b?{body:JSON.stringify(b)}:{})});const j=JSON.parse(await r.text()||"null");if(r.status>201)throw new Error(`${m} ${p.replace(/[0-9a-f-]{36}/g,'ID')} ${r.status} ${JSON.stringify(j).slice(0,900)}`);return j};
const si=async e=>call(null,"POST","/api/auth/sign-in",{email:e,password,client:"phone",device_id:randomUUID()});
const {token:priya,sites}=await si("priya.nair@example.test"),{token:dana}=await si("dana.reyes@example.test"),{token:ada}=await si("ada.admin@example.test");
const site=sites[0].id,I=`/api/sites/${site}/imports`;
const all=async()=>{const o=await call(priya,"GET",`/api/sites/${site}/work-orders`);return o.work_orders??o.items??o.rows};
if(step==="import"){const list=await all();const ref=list.find(w=>w.title==="Replace bearing on M-304");const f=await call(priya,"GET",`/api/work-orders/${ref.id}`);const r=f.work_order??f;
 const csv="ID,Title,Asset,Status,Priority,Type\nOLD-71,Reseat guard switch G-7,Drive Motor M-304,Open,Routine,Fix\n";
 const files=[{file_name:"old-work.csv",file:Buffer.from(csv).toString("base64"),sources:[{sheet:null,header_row:1,mappings:[{kind:"work_order",columns:["","name","asset","status","priority","work_type"].map(x=>x||null),identify:0,rules:[{column:3,matches:[{from:"Open",to:"approved"}]},{column:4,matches:[{from:"Routine",to:"normal"}]},{column:5,matches:[{from:"Fix",to:"corrective"}]}]}]}]}];
 const pre=await call(ada,"POST",`${I}/preview`,{files});console.log(JSON.stringify(pre.counts),JSON.stringify(pre.outcomes??pre.questions??"").slice(0,300));
 const rep=await call(ada,"POST",I,{files,id:randomUUID(),digest:pre.digest});const linked=(await all()).find(w=>w.title==="Reseat guard switch G-7");
 const insp=(await call(priya,"POST",`/api/sites/${site}/work-orders`,{asset_id:r.asset_id,location_id:r.location_id??null,title:"Guard switch check on Line 3",work_type:"corrective",sub_type_id:null,description:null,estimated_hours:null,urgency:"normal"})).work_order;
 const wo=`/api/work-orders/${insp.id}`;await call(priya,"POST",`${wo}/checklist/steps`,{kind:"pass_fail",title:"Guard switch G-7 clicks when closed",required:true});
 await call(priya,"PATCH",wo,{lead_id:r.lead_id,assignee_ids:[],crew_id:r.crew_id,scheduled_day:r.scheduled_day,scheduled_shift_id:r.scheduled_shift_id,estimated_hours:1});
 await call(priya,"POST",`${wo}/plan`,{from:insp.status});await call(priya,"POST",`${wo}/schedule`,{from:"planned"});await call(dana,"POST",`${wo}/start`,{from:"scheduled"});
 const s=(await call(priya,"GET",`${wo}/checklist`)).steps[0],id=randomUUID();await call(dana,"POST",`${wo}/checklist/results`,{id,step_id:s.id,outcome:"fail"});
 await call(priya,"POST",`${wo}/checklist/findings/${id}/responses`,{id:randomUUID(),kind:"link",linked_work_order_id:linked.id});
 fs.writeFileSync(S+"/undo-"+new URL(server).port+".json",JSON.stringify({rep:rep.id,insp:insp.id,code:insp.code,linked:linked.id,lcode:linked.code,lstatus:linked.status}));console.log(insp.code,"->",linked.code)}
else{const st=JSON.parse(fs.readFileSync(S+"/undo-"+new URL(server).port+".json"));
 if(step==="look"){const u=await call(ada,"GET",`${I}/${st.rep}/undo`);console.log(JSON.stringify(u).slice(0,700))}
 if(step==="cancel")await call(priya,"POST",`/api/work-orders/${st.linked}/cancel`,{from:st.lstatus,reason:"Raised twice"});
 if(step==="undo"){const u=await call(ada,"GET",`${I}/${st.rep}/undo`);console.log(JSON.stringify(await call(ada,"POST",`${I}/${st.rep}/undo`,{digest:u.digest})).slice(0,300))}
 const a=await call(ada,"GET",`/api/sites/${site}/audit?table=work_order&record=${st.insp}`);for(const e of a.entries.filter(e=>e.table==="checklist_finding_response"))console.log(step,e.code,e.action,JSON.stringify(e.fields.map(f=>[f.name,f.after])))}
