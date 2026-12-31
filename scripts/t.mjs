import {world,pair,held} from "./api.mjs"; const w=await world(); const p=await pair(w,"T"); console.log(p,await held(w,p)); 
const d=await w.priya("GET","/api/work-orders/"+p.standby); console.log(JSON.stringify(d).slice(0,1500));
