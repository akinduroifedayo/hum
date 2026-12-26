// Evidence on the merged head: `seed`, then `queue|decide|audit|grants|docs <desktop|390>`.
const d=require("./drive.cjs"),fs=require("fs");const OUT=__dirname+"/ev/shots/";
const log=(...a)=>{const l=new Date().toISOString().slice(11,23)+" "+a.map(x=>typeof x==="string"?x:JSON.stringify(x)).join(" ");console.log(l);fs.appendFileSync(__dirname+"/ev/run.txt",l+"\n")};
const W=ms=>new Promise(r=>setTimeout(r,ms));const flat=t=>t.replace(/\s*\n\s*/g," | ").replace(/\t/g," ");
const SIZES={desktop:{width:1440,height:900},"390":{width:390,height:844}};
const wide=p=>p.evaluate(()=>{const w=innerWidth,page=document.scrollingElement.scrollWidth;const inner=[...document.querySelectorAll("*")].filter(e=>e.scrollWidth>e.clientWidth+1&&/auto|scroll/.test(getComputedStyle(e).overflowX)&&e.clientWidth>0).map(e=>`${e.tagName.toLowerCase()}.${String(e.className).slice(0,40)} ${e.scrollWidth}>${e.clientWidth}`);return{width:w,page,sideways:page>w,inner}});
(async()=>{const {api,signIn,state,body,path}=await import("./rest.mjs");const [,,what,size]=process.argv;const file=__dirname+"/final.json";const c=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{};
const shot=async(p,n)=>{await p.screenshot({path:`${OUT}${n}-${size}.png`});const w=await wide(p);log("shot",`${n}-${size}`,"page",String(w.page),"of",String(w.width),w.sideways?"SIDEWAYS SCROLL":"no sideways scroll",w.inner.length?w.inner:"")};
if(what==="seed"){
 const ada=await signIn("ada.admin@example.test");const key=state.watchKey,bot=state.key;
 const grant=async(action,on)=>{const r=await api(ada,"PUT",`/api/agents/${state.watch}/grants`,{site_id:state.site,action,on});if(r.status!==200)log("grant",r.status,r.body)};
 const asset=(await api(ada,"GET",`/api/sites/${state.site}/assets`)).body.assets.find(a=>a.state!=="retired");
 const m=await api(ada,"POST",`/api/sites/${state.site}/assets/${asset.id}/meters`,{name:"Sample run hours",kind:"hours",unit:"hr",flag_multiple:2});c.meter=m.body.meter?.id;c.asset=asset.code;log("meter on",asset.code,m.status);
 const T=ms=>new Date(Date.now()-ms).toISOString();const read=(v,at,reason)=>api(key,"POST",`/api/sites/${state.site}/meters/${c.meter}/readings`,{value:v,recorded_at:T(at),reason});
 await grant("recordMeterReading",true);await grant("commentOnWorkOrders",true);
 let r=await read(1200,3*3600e3,"From the counter.");log("reading under its grant",r.status,r.body.written?.under_grants??r.body);
 r=await api(key,"POST",path(4),body("Speed dropped to 40 m/min.","The line slowed."));log("comment under its grant",r.status,r.body.written?.under_grants??r.body);
 c.own={};for(const [s,i] of [["desktop",5],["390",6]]){r=await api(key,"POST",path(i),body("Guard switch tripped twice.","Seen in the log."));c.own[s]=r.body.written.comment.id}
 await grant("recordMeterReading",false);await grant("commentOnWorkOrders",false);
 for(const [s,i,v] of [["desktop",5,1201],["390",6,1202]]){const x={};
  r=await read(v,s==="desktop"?2*3600e3:3600e3,"From the counter.");x.reading=r.body.proposal.id;
  r=await api(key,"POST",path(i),body("Belt slips at start-up. @Dana Reyes can you look?","Seen on three starts."));x.comment=r.body.proposal.id;
  r=await api(key,"PATCH",path(i,c.own[s]),body("Guard switch tripped three times.","I counted again."));x.edit=r.body.proposal.id;
  r=await api(bot,"POST",path(i),body("Bearing sounds dry on this one.","Same note as last month."));x.other=r.body.proposal.id;c[s]=x;log("waiting for",s,x)}
 // The grants come back after the proposals: a person's confirm is still the reason.
 await grant("recordMeterReading",true);await grant("commentOnWorkOrders",true);fs.writeFileSync(file,JSON.stringify(c));return}
const inbox=async p=>{if(size==="390"){await p.getByRole("button",{name:"More"}).click();await W(400);await p.getByText("Conflict Inbox").first().click()}else await p.getByRole("button",{name:/Conflict Inbox/}).first().click();await W(800);await p.getByText("Agent proposals").first().click();await W(1200)};
const other=[5,6][size==="desktop"?0:1];const code=state.orders[other].code;
if(what==="save"){const {b,p}=await d.open("priya.nair@example.test",SIZES[size]);await inbox(p);const rows=p.locator(".ap-row");
 for(const [text,n] of [...(process.argv[4]==="noedit"?[]:[[/Edit a comment/,"36-edit"]]),[/New comment/,"37-comment-again"],[/New reading/,"38-reading"]]){
  let r=rows.filter({hasText:text});if(n!=="38-reading")r=r.filter({hasText:code});r=r.first();await r.scrollIntoViewIfNeeded();await r.click();await W(1000);await shot(p,n);await p.getByRole("button",{name:"Confirm",exact:true}).last().click();await W(900);await shot(p,n+"-confirmed");log("  after Confirm:",flat((await p.locator("[role=status]:visible, .toast:visible").allInnerTexts()).join(" / ")));
  if(size==="390"){const k=p.getByRole("button",{name:"Inbox",exact:true});if(await k.count())await k.first().click();await W(600)}}
 log(size,"rows now:");for(const r of await rows.all())log("  ",flat(await r.innerText()));await W(16000);
 for(const k of ["reading","comment","edit"]){const x=await api(await signIn("priya.nair@example.test"),"GET","/api/agent-proposals/"+c[size][k]);log(size,k,"is now",x.body.proposal.state)}
 await p.getByRole("button",{name:"Work orders",exact:true}).first().click();await W(900);await p.getByText(state.orders[other].title).first().click();await W(1500);const t=p.getByText("Guard switch tripped three times.").first();await t.scrollIntoViewIfNeeded();await W(400);await shot(p,"39-thread");
 await b.close();return}
if(what==="docs"){const {b,p}=await d.open("ada.admin@example.test",SIZES[size]);await p.goto("http://127.0.0.1:4867/api/docs");await W(1200);
 const h=p.locator("section.call h3").filter({hasText:"/comments"});log("comment calls:",(await h.allInnerTexts()).map(flat));log("MCP tools:",(await p.locator('section[id^="tool-"] h3').allInnerTexts()).filter(t=>/comment|reading/.test(t)));
 const s=p.locator("section.call").filter({hasText:/PATCH/}).filter({hasText:/comments\//}).first();await s.scrollIntoViewIfNeeded();const post=p.locator("section.call").filter({has:p.locator("h3",{hasText:/POST.*comments$/})}).first();await post.evaluate(e=>e.scrollIntoView());await W(400);await shot(p,"46-api-docs-comment-calls");
 await p.locator('#tool-propose_work_order_comment').evaluate(e=>e.scrollIntoView());await W(400);await shot(p,"47-api-docs-mcp-tools");await b.close();return}
if(what==="grants"||what==="audit"){const {b,p}=await d.open("ada.admin@example.test",SIZES[size]);
 if(size==="390"){await p.getByRole("button",{name:"People and roles"}).click();await W(900);await p.getByRole("button",{name:"Open people"}).click();await W(500)}
 else{await p.getByRole("button",{name:"Manage"}).click();await W(400);await p.getByText(/^People/).first().click();await W(900)}
 await p.getByText("Agents & integrations").first().click();await W(700);await p.getByText("Line Watch").first().click();await W(1200);
 if(what==="grants"){for(const [t,n] of [["Record meter readings","44-grants-both-on"]]){const e=p.getByText(t,{exact:true}).last();await e.scrollIntoViewIfNeeded();if(size==="desktop"){await p.mouse.move(800,500);await p.mouse.wheel(0,220)}else await e.evaluate(x=>x.scrollIntoView({block:"center"}));await W(400);await shot(p,n);log("  grant row",t,":",flat(await e.locator("xpath=ancestor::*[self::li or self::div][2]").innerText()).slice(0,300))}await b.close();return}
 await p.getByText("Open in audit trail").first().scrollIntoViewIfNeeded();await p.getByText("Open in audit trail").first().click();await W(1800);
 const row=p.locator(size==="390"?".audit-phone-entry":".audit-row");await shot(p,"40a-trail");const all=await row.all();for(const r of all.slice(0,20))log("  trail",flat(await r.innerText()));
 const want=[["40-reading-granted",/Under grant: Record meter readings/],["41-reading-confirmed",/Confirmed by.*$/,/reading/i],["42-comment-granted",/Under grant: Comment on work orders/],["43-comment-confirmed",/Confirmed by.*$/,/comment/i]];const seen={};
 for(let i=0;i<all.length;i++){const line=flat(await row.nth(i).innerText());if(!/reading|comment/i.test(line)||/proposal/i.test(line))continue;await row.nth(i).scrollIntoViewIfNeeded();await row.nth(i).click();await W(800);const text=flat(await p.locator(".audit-rail").last().innerText());
  for(const [n,re,kind] of want){if(seen[n]||!re.test(text)||(kind&&!kind.test(line)))continue;seen[n]=1;await shot(p,n);log("  entry",n,text.slice(0,520));log("   grant and confirmer both?",String(/Under grant/.test(text)&&/onfirmed by/.test(text)))}
  await p.getByRole("button",{name:/close entry|^close$/i}).last().click().catch(async()=>{await p.keyboard.press("Escape")});await W(400)}
 log(size,"entries found",Object.keys(seen));await b.close();return}
if(what==="queue"||what==="decide"){const {b,p}=await d.open("priya.nair@example.test",SIZES[size]);await inbox(p);const rows=p.locator(".ap-row");
 if(what==="queue"){log(size,"rows:");for(const r of await rows.all())log("  ",flat(await r.innerText()));const from=p.locator(".ap-from").locator("visible=true").first();await shot(p,"32-queue");await from.click();await W(500);const opts=p.getByRole("option");log("From:",await opts.allInnerTexts());await shot(p,"33a-from-open");await opts.filter({hasText:"Plant Copilot"}).first().click();await W(700);log(size,"From Plant Copilot:",String(await rows.count()),"rows");await shot(p,"33b-from-plant-copilot");}
 else{const act=async(text,n,after)=>{const r=rows.filter({hasText:text}).filter({hasText:text===READ?/./:code}).first();await r.scrollIntoViewIfNeeded();await r.click();await W(1000);await shot(p,n);await p.getByRole("button",{name:"Confirm",exact:true}).last().click();await W(900);await shot(p,n+"-confirmed");log("  after Confirm:",flat(await p.locator("[role=status]:visible, .toast:visible").allInnerTexts().then(a=>a.join(" / "))));if(after)await after();await W(700)};
  const READ=/New reading/;
  await act(/New comment/,"34-comment",async()=>{await p.getByRole("button",{name:"Undo"}).last().click();await W(1200);await shot(p,"35-comment-undone")});
  if(size==="390")await p.getByRole("button",{name:/back/i}).first().click().catch(()=>{});await W(500);
  await act(/Edit(ed)? (its )?comment/i,"36-edit");await W(500);
  log(size,"rows now:");for(const r of await rows.all())log("  ",flat(await r.innerText()));}
 await b.close();return}
})().catch(e=>{log("FAILED",String(e).slice(0,700));process.exit(1)})
