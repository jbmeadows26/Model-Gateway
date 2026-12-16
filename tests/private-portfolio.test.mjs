import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {portfolio,previewEligible} from "../site/fact-check/private-portfolio.mjs";
test("exact 20 distinct checkpoint identities and immutable source pins",()=>{
 assert.equal(portfolio.length,20);assert.equal(new Set(portfolio.map(m=>m.id)).size,20);
 for(const m of portfolio){assert.match(m.revision,/^[a-f0-9]{40}$/);assert.match(m.source,/^[a-f0-9]{40}$/);assert.match(m.builder,/^scripts\/build-.+\.mjs$/);assert(Object.isFrozen(m));assert(m.role);}
});
test("no commercial, production, physical or integrated approval implied",()=>{
 assert(portfolio.every(m=>m.redistributionApproved===false&&m.productionApproved===false&&m.physicalDeviceApproved===false));
 assert(portfolio.every(m=>!previewEligible(m,false)));assert.deepEqual(portfolio.filter(m=>previewEligible(m,true)).map(m=>m.id),["HuggingFaceTB/SmolLM2-135M-Instruct"]);
 assert.equal(previewEligible({...portfolio[0]},true),false);
});
test("workspace mounts catalog without changing original prompt or existing execution",()=>{
 const html=readFileSync("site/fact-check/index.html","utf8");
 assert.equal((html.match(/id="prompt"/g)||[]).length,1);assert(html.includes('id="private-portfolio"'));assert(html.includes('src="private-portfolio-ui.mjs"'));assert(html.indexOf('id="private-portfolio"')>html.indexOf('id="model-picker"'));assert(html.includes("data-inline-install hidden"));
});
test("explicit consent, exact weight, no navigation or hosted fallback",()=>{
 const s=readFileSync("site/fact-check/private-portfolio-ui.mjs","utf8");
 assert(s.includes("!consent.checked"));assert(s.includes("e.preventDefault()"));assert(s.includes("runtimeIntegrity")===false);assert(s.includes("egRuntimeIntegrity.check"));assert(s.includes("ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39"));assert(!s.includes("/api/gateway/"));assert(!s.includes("location.href="));
});

test("isolated download policy does not broaden workspace or inference CSP",()=>{
 const html=readFileSync("site/fact-check/index.html","utf8"),ui=readFileSync("site/fact-check/private-portfolio-ui.mjs","utf8");
 const worker=readFileSync("local-lab/download-worker.js","utf8");
 const config=JSON.parse(readFileSync("vercel.json","utf8"));
 const csp=p=>config.headers.find(x=>x.source===p).headers.find(x=>x.key==="Content-Security-Policy").value;
 assert(!html.match(/connect-src[^;]*huggingface/i));
 assert(!ui.includes("fetch(\"https://huggingface.co/"));
 assert(ui.includes('new Worker("/local-lab/download-worker.js")'));
 assert(worker.includes('credentials:"omit"')&&worker.includes('referrerPolicy:"no-referrer"'));
 assert(worker.includes('Object.keys(data).length!==1')&&worker.includes('files[data.index]'));
 assert(!worker.includes("prompt:")&&!worker.includes("Authorization"));
 assert(csp("/local-lab/download-worker.js").includes("default-src 'none'; script-src 'none'; connect-src https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct/resolve/12fd25f77366fa6b3b4b768ec3050bf629380bac/"));
 assert(!csp("/local-lab/download-worker.js").includes("*"));
 assert.match(csp("/local-lab/worker.mjs"),/connect-src 'self';/);
 assert(config.headers.find(x=>x.source==="/(.*)").headers.some(x=>x.key==="X-Frame-Options"&&x.value==="DENY"));
});
