import { chromium, signIn, open, go, shot, text, overflow, logs } from "./lib.mjs";
const b = await chromium.launch(); await signIn(b);
const p = await open(b); await go(p); await shot(p, "p1-1440-light");
console.log(await text(p, ".wkr-headline,.wkr-why,.wkr-sum,.wkr-note,.wkr-jobs-top,.wkr-now")); console.log(await text(p, ".wkr-table tr"));
console.log(await overflow(p)); console.log(await p.locator("main").ariaSnapshot());
console.log(JSON.stringify(logs)); await b.close();
