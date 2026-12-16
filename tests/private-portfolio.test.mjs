import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {portfolio,previewEligible,localPreviewSpec} from "../site/fact-check/private-portfolio.mjs";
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
 assert(s.includes("!consent.checked"));assert(s.includes("e.preventDefault()"));assert(s.includes("runtimeIntegrity")===false);assert(s.includes("egRuntimeIntegrity.check"));assert.equal(localPreviewSpec("general").weight,"ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39");assert(!s.includes("/api/gateway/"));assert(!s.includes("location.href="));
});

test("isolated download policy does not broaden workspace or inference CSP",()=>{
 const html=readFileSync("site/fact-check/index.html","utf8"),ui=readFileSync("site/fact-check/private-portfolio-ui.mjs","utf8");
 const worker=readFileSync("local-lab/download-worker.js","utf8");
 const config=JSON.parse(readFileSync("vercel.json","utf8"));
 const csp=p=>config.headers.find(x=>x.source===p).headers.find(x=>x.key==="Content-Security-Policy").value;
 assert(!html.match(/connect-src[^;]*huggingface/i));
 assert(!ui.includes("fetch(\"https://huggingface.co/"));
 assert(ui.includes('new Worker(scope.pathname+"download-worker.js")'));
 assert(worker.includes('credentials:"omit"')&&worker.includes('referrerPolicy:"no-referrer"'));
 assert(worker.includes('Object.keys(data).length!==1')&&worker.includes('files[data.index]'));
 assert(!worker.includes("prompt:")&&!worker.includes("Authorization"));
 assert(csp("/local-lab/download-worker.js").includes("default-src 'none'; script-src 'none'; connect-src https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct/resolve/12fd25f77366fa6b3b4b768ec3050bf629380bac/"));
 assert(!csp("/local-lab/download-worker.js").includes("*"));
 assert.match(csp("/local-lab/worker.mjs"),/connect-src 'self';/);
 assert(config.headers.find(x=>x.source==="/(.*)").headers.some(x=>x.key==="X-Frame-Options"&&x.value==="DENY"));
});

test("second checkpoint requires explicit engineering preview and isolated pinned runtime",()=>{
 assert.throws(()=>localPreviewSpec("coding"),/not enabled/);
 const c=localPreviewSpec("coding",true);assert.equal(c.model.id,"onnx-community/Qwen2.5-Coder-0.5B-Instruct");assert.equal(c.model.revision,"604bb1988ff789d5024d589c63cf9ae81c0c8ab5");assert.equal(c.weight,"cb62cac8484892079798a70b791d9f1b178735e0456e904011cce52ecd3c8787");assert.equal(c.license,"unverified");assert.equal(c.scope,"/local-coder/");assert.notEqual(c.cache,localPreviewSpec("general").cache);
 assert.equal(previewEligible(c.model,true,false),false);assert.equal(previewEligible(c.model,true,true),true);assert.equal(previewEligible(c.model,false,true),false);
 const config=JSON.parse(readFileSync("vercel.json","utf8"));const h=p=>config.headers.find(x=>x.source===p).headers[0].value;
 assert(h("/local-coder/download-worker.js").includes("https://huggingface.co/onnx-community/Qwen2.5-Coder-0.5B-Instruct/resolve/604bb1988ff789d5024d589c63cf9ae81c0c8ab5/"));assert(!h("/local-coder/download-worker.js").includes("*"));assert.match(h("/local-coder/worker.mjs"),/connect-src 'self';/);
 const source=readFileSync("scripts/stage-private-coder-preview.mjs","utf8");assert(source.includes("runtimeHashes")===false);assert(source.includes("...source,model,revision,license:\"unverified\",files"));assert(source.includes("security-integrity.js"));
});
