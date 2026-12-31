import {chromium,start,rec,leaks,save,all,sleep} from "./h.mjs";
const b=await chromium.launch(); const jobs=[];
const brief=s=>({t:s.t,head:s.head,li:s.li,gone:s.gone,all:s.all,retry:s.retry,errs:s.errs,title:!!s.title,box:s.box,post:s.post});
for(const side of ["head"]) for(const dir of ["history","comments"]) for(const via of ["try","reconnect"]) jobs.push(async()=>{
  const x=await start(b,side); const other=dir==="history"?"comments":"history"; await x.open("main"); const before=await x.now();
  await x.mark("a"); await x.reconnect(()=>{x.ctl[dir]="nf"}); await x.gone(); await sleep(400);
  let l=await x.since("a"); const i=l.findIndex(s=>s.gone); const first=l[i]; await x.see(); await x.shot(`${side}-A-${dir}-refused-${via}`);
  rec(`A ${dir} refused, ${other} OK (${via})`,"entries, count, comments and All activity go; message once",{before:brief(before),first:brief(first),end:brief(l.at(-1))},leaks(l.slice(i)).length===0&&l.at(-1).gone===1&&before.li>0);
  const again=async()=>{ if(via==="try") await x.p.getByRole("button",{name:"Try again"}).click(); else await x.reconnect(); };
  for(const how of ["abort","500"]){ x.ctl[dir]="hold"; await x.mark(how); await again(); await sleep(1500); const pend=await x.since(how); await x.see(); await x.shot(`${side}-A-${dir}-${via}-pending`); const n=await x.ctl.release(dir,how); await sleep(700); const l2=await x.since(how);
    rec(`${via==="try"?"A":"B"} ${dir} ${via}: pending 1.5 s then ${how}`,"nothing old while pending or after",{held:n,states:l2.length,pending:brief(pend.at(-1)),after:brief(l2.at(-1)),leaks:leaks(l2).slice(0,2).map(brief)},n>0&&leaks(l2).length===0&&l2.at(-1).gone>=1); if(how==="500")await x.shot(`${side}-A-${dir}-${via}-after-500`);}
  x.ctl[dir]="hold"; await x.mark("ok"); await again(); await sleep(1200); const pend=await x.since("ok"); x.ctl[dir]="ok"; await x.ctl.release(dir,"ok"); await sleep(1500); const e=await x.now(); await x.see(); await x.shot(`${side}-A-${dir}-${via}-recovered`);
  rec(`${via==="try"?"A":"B"} ${dir} ${via}: succeeds`,"nothing old until real success, then all back",{pendingLeaks:leaks(pend).length,end:brief(e)},leaks(pend).length===0&&e.li===before.li&&e.head===before.head&&e.gone===0);
  if(x.errs.length)rec("page errors","none",x.errs,false); await x.ctx.close();
});
await all(jobs,4); save("t1"); await b.close();
