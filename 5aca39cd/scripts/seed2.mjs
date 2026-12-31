import {chromium,login} from "./lib.mjs"; import {readFileSync,writeFileSync} from "node:fs"; import {randomUUID} from "node:crypto";
const side=process.argv[2]; const f=`/srv/v/drive/seed-${side}.json`; const out=JSON.parse(readFileSync(f)); const b=await chromium.launch();
const c=await b.newContext(); const p=await login(c,side); const call=(m,u,d)=>p.evaluate(async([m,u,d])=>{const r=await fetch(u,{method:m,headers:{"content-type":"application/json"},body:d?JSON.stringify(d):undefined});return{s:r.status,t:await r.text()}},[m,u,d]);
const patch=async(k,d)=>{const r=await call("PATCH",`/api/work-orders/${out.wo[k].id}`,d); if(r.s!==200)console.log(k,r.s,r.t.slice(0,200))};
for(const k of Object.keys(out.wo)){await patch(k,{urgency:"high"});await patch(k,{estimated_hours:3});await patch(k,{description:"Vibration noted on the night round. Check both ends."})}
for(let i=0;i<58;i++)await patch("many",{description:`Rotor note ${i+1}`});
const reqs=JSON.parse((await call("GET",`/api/sites/${out.site}/requests`)).t).requests; const r=reqs.find(x=>x.state==="open"||x.state==="new"||x.state==="waiting")??reqs[0]; console.log(reqs.map(x=>x.state+": "+x.description)); out.request={id:r.id,description:r.description,state:r.state};
console.log((await call("POST","/api/comments",{id:randomUUID(),table:"request",record:r.id,body:"Asked the night shift for a recording.",mentions:[],to_requester:false,photos:[]})).s);
const a=JSON.parse((await call("GET",`/api/sites/${out.site}/audit?table=work_order&record=${out.wo.main.id}`)).t); console.log(a.total,a.entries.length); const m=JSON.parse((await call("GET",`/api/sites/${out.site}/audit?table=work_order&record=${out.wo.many.id}`)).t); console.log(m.total,m.entries.length,!!m.nextCursor);
writeFileSync(f,JSON.stringify(out,null,1)); await b.close();
