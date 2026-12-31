import { randomUUID } from "node:crypto";import fs from "node:fs";
const server=process.env.HUM_URL,S='.';
const password=/const password = "([^"]+)"/.exec(fs.readFileSync(S+"/head/scripts/dev-fixture.mjs","utf8"))[1];
const call=async(t,m,p,b)=>{const r=await fetch(server+p,{method:m,headers:{"content-type":"application/json",...(t?{authorization:`Bearer ${t}`}:{})},...(b?{body:JSON.stringify(b)}:{})});const j=JSON.parse(await r.text()||"null");if(r.status>201)throw new Error(`${m} ${p.replace(/[0-9a-f-]{36}/g,'ID')} ${r.status} ${JSON.stringify(j).slice(0,400)}`);return j};
const si=async e=>call(null,"POST","/api/auth/sign-in",{email:e,password,client:"phone",device_id:randomUUID()});
const {token:priya,sites}=await si("priya.nair@example.test");const {token:dana}=await si("dana.reyes@example.test");
const site=sites[0].id;const o=await call(priya,"GET",`/api/sites/${site}/work-orders`);const list=o.work_orders??o.items??o.rows;
const ref=list.find(w=>w.title==="Replace bearing on M-304");
const full=await call(priya,"GET",`/api/work-orders/${ref.id}`);const r=full.work_order??full;
const mk=async title=>(await call(priya,"POST",`/api/sites/${site}/work-orders`,{asset_id:r.asset_id??null,location_id:r.location_id??null,title,work_type:"corrective",sub_type_id:null,description:null,estimated_hours:null,urgency:"normal"})).work_order;
const LT="Replace the drive-side bearing, coupling insert and both shaft seals on the packaging hall transfer conveyor before the next planned washdown";
const insp=await mk("Weekly guard and interlock inspection on Line 3");const rep=await mk(LT.slice(0,Number(process.env.TL??140)));
console.log(insp.code,insp.status,rep.code,rep.title.length);
const wo=`/api/work-orders/${insp.id}`;
const steps=[["Confirm that every hinged guard panel on the infeed side of the palletizer closes fully, latches without force and cannot be opened while the drive is running",
{kind:"no_action",reason:"The latch on the third panel was left open on purpose while the cleaning crew washed down the infeed rollers. The crew lead confirmed the drive was isolated for the whole job, the panel was refitted and latched at the end of the wash, and the interlock was tested three times with the line stopped and once at crawl speed. All four tests stopped the drive as expected, so nothing is left to repair and the line went back into normal use."}],
["Check that the emergency stop pull cord along the full length of the transfer conveyor trips the drive from both ends and from the middle",{kind:"link",linked_work_order_id:rep.id}],
["Read the interlock controller log",{kind:"no_action",reason:"INTERLOCK_CONTROLLER_SELFTEST_COMPLETED_WITHOUT_FAULT_AFTER_WASHDOWN_AND_RESTART_SEQUENCE_NUMBER_0000418"}]];
for(const [title] of steps)await call(priya,"POST",`${wo}/checklist/steps`,{kind:"pass_fail",title,required:true});
const w0=(await call(priya,"GET",`${wo}`)).work_order??{};
const lead=r.lead_id??r.lead?.id;
await call(priya,"PATCH",wo,{lead_id:lead,assignee_ids:[],crew_id:r.crew_id,scheduled_day:r.scheduled_day,scheduled_shift_id:r.scheduled_shift_id,estimated_hours:2});
const move=(t,k,f)=>call(t,"POST",`${wo}/${k}`,{from:f});
if(process.env.DUMP){console.log(Object.fromEntries(Object.entries(r).filter(([k])=>/plan|sched|start|shift|crew|hours|lead|assign|status/.test(k))))}
await move(priya,"plan",insp.status);
await move(priya,"schedule","planned");await move(dana,"start","scheduled");
const cl=(await call(priya,"GET",`${wo}/checklist`)).steps;
for(const [title,a] of steps){const id=randomUUID();await call(dana,"POST",`${wo}/checklist/results`,{id,step_id:cl.find(s=>s.title===title).id,outcome:"fail"});
await call(a.kind==="link"?priya:dana,"POST",`${wo}/checklist/findings/${id}/responses`,{id:randomUUID(),...a})}
console.log("done",insp.code,rep.code);
