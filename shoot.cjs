// node shoot.cjs <base|head> <outdir>; needs PASSWORD
const { chromium } = require('playwright');
const [,, tag, out] = process.argv; const web='http://127.0.0.1:5867';
(async()=>{
 const b=await chromium.launch();
 for(const [w,h] of [[1440,900],[390,844]].filter(v=>!process.env.W||v[0]==process.env.W)) {
  const c=await b.newContext({viewport:{width:w,height:h},deviceScaleFactor:2,colorScheme:'light'});
  const p=await c.newPage(); p.setDefaultTimeout(15000);
  const shot=n=>p.screenshot({path:`${out}/${tag}-${w}-light-${n}.png`});
  try{
  await p.goto(web); await p.getByLabel('Email').fill('ada.admin@example.test');
  await p.getByLabel('Password',{exact:true}).fill(process.env.PASSWORD);
  await p.getByRole('button',{name:'Sign in',exact:true}).click();
  await p.getByLabel('Password',{exact:true}).waitFor({state:'detached'}); await p.waitForTimeout(2000);
  const nav=async n=>{ const x=p.getByRole('button',{name:n,exact:true}).or(p.getByRole('menuitem',{name:n,exact:true})).first(); if(!(await x.isVisible())) await p.getByRole('button',{name:/^(Toggle sidebar|Menu|Open menu|More)/}).first().click(); await x.click(); await p.waitForTimeout(1500); };
  const trail=async()=>{ await nav('Manage'); await p.getByRole('button',{name:'Audit trail'}).or(p.getByRole('link',{name:'Audit trail'})).first().click(); await p.waitForTimeout(1500); const cf=p.getByRole('button',{name:'Clear filters'}); if(await cf.isVisible()) await cf.click(); await p.getByText('Finding needs no action').first().waitFor(); await p.waitForTimeout(1000); };
  await trail(); await shot('trail');
  for(const [n,t] of [['no-action','Finding needs no action'],['linked','Work order linked to finding']]){
    await p.getByText(t).first().click(); await p.waitForTimeout(1200); await shot('entry-'+n);
    await p.reload(); await p.waitForTimeout(2000); await trail();
  }
  await p.reload(); await p.waitForTimeout(2000);
  await nav('Work orders'); await p.getByText('Replace bearing on M-304').first().click(); await p.waitForTimeout(2500);
  let e=p.getByText('Finding needs no action').first();
  if(!(await e.isVisible())) { console.log(w,(await p.locator('body').innerText()).slice(0,1500)); await shot('order'); const o=p.getByRole('button',{name:/^(Open work order|Open|Full page|Activity)/}).first(); await o.click(); await p.waitForTimeout(2000); }
  await e.waitFor(); await e.evaluate(n=>n.scrollIntoView({block:'center'})); await p.waitForTimeout(800); await shot('activity');
  }catch(x){ console.log(w,String(x).slice(0,400), p.url()); await shot('error'); }
 }
 await b.close();
})();
