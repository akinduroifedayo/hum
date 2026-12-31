import { chromium, open, BASE } from "./lib.mjs";
const b = await chromium.launch();
for (const [w,h] of [[1440,900],[390,844]]) { const p = await open(b,{w,h}); await p.goto(BASE+"/?page=reports"); await p.waitForTimeout(3500);
 let l = p.getByRole("button",{name:"Work that came in and went out"}); if(!await l.count()){ await p.goto(BASE); await p.waitForTimeout(1500); await p.getByRole("button",{name:"Reports"}).first().click(); await p.waitForTimeout(3000);} 
 await l.scrollIntoViewIfNeeded();
 const r = await l.evaluate((el)=>{ const tx=(root)=>{const o=[];const t=document.createTreeWalker(root,4);while(t.nextNode()){const n=t.currentNode;if(!n.data.trim())continue;const g=document.createRange();g.selectNodeContents(n);const r=g.getBoundingClientRect();if(!r.width)continue;const e=n.parentElement;o.push([e.tagName+"."+(e.className?.baseVal??e.className),n.data.trim().slice(0,40),+r.left.toFixed(1),+r.top.toFixed(0)]);}return o;};
  let c=el.parentElement; while(c&&!c.querySelector("h2,h3"))c=c.parentElement; const cs=getComputedStyle(el);
  const card=[c.tagName,c.className,c.getBoundingClientRect().left,getComputedStyle(c).paddingLeft];
  const btns=[...document.querySelectorAll("main button, main a")].filter(x=>x!==el&&x.getBoundingClientRect().width&&x.textContent.trim()).map(x=>{let k=x.parentElement;while(k&&k.tagName!="MAIN"&&!k.querySelector("h2,h3"))k=k.parentElement;const h=k?.querySelector("h2,h3");return [x.className,x.textContent.trim().slice(0,30),"text",tx(x)[0]?.[2],"heading",h&&tx(h)[0]?.[1],h&&tx(h)[0]?.[2],"pad",getComputedStyle(x).paddingLeft];});
  return {link:tx(el),box:el.getBoundingClientRect().left,cls:el.className,pad:cs.paddingLeft,mar:cs.marginLeft,card,cardText:tx(c),btns};});
 console.log(w,JSON.stringify(r,null,0).replace(/\],\[/g,"],\n["));
 const c = l.locator("xpath=ancestor::*[.//h2 or .//h3][1]"); await c.screenshot({path:`./out/link-indent-${w}.png`}); await p.context().close(); }
await b.close();
