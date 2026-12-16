import {chromium} from "playwright";
import {createServer} from "node:http";
import {readFile,stat,mkdir,writeFile} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import assert from "node:assert/strict";
import {assessFixture} from "../scripts/private-routing-policy.mjs";
const root=resolve("vercel-public"),config=JSON.parse(await readFile("vercel.json","utf8")),requests=[];
const types={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",".json":"application/json",".wasm":"application/wasm",".svg":"image/svg+xml",".png":"image/png"};
const server=createServer(async(req,res)=>{try{
 const u=new URL(req.url,"http://localhost");requests.push({path:u.pathname,method:req.method});
 if(req.method!=="GET"||u.pathname.startsWith("/api/")){res.writeHead(503).end();return;}
 let file=resolve(root,"."+decodeURIComponent(u.pathname==="/workspace"?"/workspace.html":u.pathname));
 if(file!==root&&!file.startsWith(root+sep)){res.writeHead(403).end();return;}
 if((await stat(file)).isDirectory())file=resolve(file,"index.html");
 res.setHeader("Content-Type",types[extname(file)]||"application/octet-stream");
 for(const h of config.headers.find(x=>x.source===u.pathname)?.headers??[])res.setHeader(h.key,h.value);
 res.end(await readFile(file));
}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,"127.0.0.1",r));const origin="http://127.0.0.1:"+server.address().port;
const browser=await chromium.launch(),evidence={head:process.env.GATEWAY_TEST_SHA,physicalDevice:false,commercialApproved:false,model:"Qwen2.5 Coder 0.5B",checks:[],errors:[]};let page;
try{
 const context=await browser.newContext({viewport:{width:1440,height:900}});let privatePhase=false;const external=[];
 context.on("request",r=>{if(privatePhase&&!r.url().startsWith(origin+"/")&&!r.url().startsWith("blob:"))external.push(new URL(r.url()).origin);});
 await context.route("**/*",r=>{const u=new URL(r.request().url());if(u.origin===origin)return r.continue();if(!privatePhase&&u.protocol==="https:"&&(/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(u.hostname)))return r.continue();return r.abort();});
 await context.addInitScript(()=>{const Native=window.Worker;window.__coderResults=[];window.Worker=class extends Native{constructor(url,opts){super(url,opts);if(new URL(url,location.href).pathname==="/local-coder/worker.mjs")this.addEventListener("message",e=>{if(["result","error"].includes(e.data?.type))window.__coderResults.push(e.data);});}};});
 page=await context.newPage();page.on("pageerror",e=>evidence.errors.push(e.message));
 await page.goto(origin+"/workspace");
 const run=page.locator("#private-model-run"),prompt=page.locator("#prompt"),result=page.locator("#private-model-result");
 await run.waitFor();const task="Write one JavaScript function add(a,b) that returns their sum. Output only the function.";
 await prompt.fill(task);const before=page.url();await page.getByRole("link",{name:"Install or manage private on-device AI"}).click();
 const panel=page.locator("[data-inline-install]");await panel.getByText("Ready for explicit installation.",{exact:false}).waitFor({timeout:120000});
 assert.equal(await panel.locator("#private-preview-model").inputValue(),"general");
 await panel.locator("#private-preview-model").selectOption("coding");await panel.getByText("Ready for explicit installation.",{exact:false}).waitFor({timeout:120000});
 assert(await panel.locator("[data-install]").isDisabled());await panel.locator("input[type=checkbox]").check();await panel.locator("[data-install]").click();
 await page.waitForFunction(()=>{const p=document.querySelector("[data-inline-install]");return p&&p.querySelector("[data-cancel]").disabled;},null,{timeout:420000});
 assert.match(await panel.locator("[role=status]").innerText(),/^Verified model stored\./);
 const chunkEvidence=await page.evaluate(async()=>{const c=await caches.open("eg-local-model-v1-qwen-coder");const m=await (await (await caches.open("eg-local-shell-v1-qwen-coder")).match("/local-coder/manifest.json")).json();const f=m.files.find(x=>x.path.endsWith(".onnx"));const url=new URL("/local-coder/models/"+m.model+"/"+f.path,location.origin).href;const marker=await c.match(url);return {size:f.size,count:Number(marker?.headers.get("X-EG-Chunk-Count")),keys:(await c.keys()).filter(k=>k.url.startsWith(url+"?__eg_chunk=")).length};});
 assert(chunkEvidence.count>1);assert.equal(chunkEvidence.count,Math.ceil(chunkEvidence.size/(16*1024*1024)));assert.equal(chunkEvidence.keys,chunkEvidence.count);evidence.chunkStorage=chunkEvidence;assert.equal(page.url(),before);assert.equal(await prompt.inputValue(),task);evidence.checks.push("consented pinned coding install, same workspace and task");
 await page.locator("#done-models").click();privatePhase=true;const start=requests.length;
 await run.click();await page.waitForFunction(()=>["complete","error"].includes(document.querySelector("#private-model-result")?.dataset.state),null,{timeout:240000});
 assert.equal(await result.getAttribute("data-state"),"complete",await result.textContent());
 const observed=await page.evaluate(()=>window.__coderResults.at(-1));assert.equal(observed?.type,"result");assert.equal(await result.textContent(),observed.answer);evidence.output=observed.answer;
 assert(assessFixture("add-function",observed.answer).passed,"Exact existing coding quality fixture did not pass");
 assert((await page.locator("#results").innerText()).includes(observed.answer));
 const [download]=await Promise.all([page.waitForEvent("download",{timeout:15000}),page.locator("#export").click()]);
 const report=JSON.parse(await readFile(await download.path(),"utf8"));assert.equal(report.prompt,task);
 assert(report.answers.some(a=>a.model==="onnx-community/Qwen2.5-Coder-0.5B-Instruct"&&a.revision==="604bb1988ff789d5024d589c63cf9ae81c0c8ab5"&&a.answer===observed.answer));
 assert.deepEqual(external,[]);assert(!requests.slice(start).some(r=>r.method!=="GET"||r.path.startsWith("/api/")&&/infer|dispatch/.test(r.path)));
 evidence.checks.push("actual pinned Qwen worker inference, quality fixture, report/export, zero hosted inference");
 privatePhase=false;await page.getByRole("link",{name:"Install or manage private on-device AI"}).click();
 await panel.getByText("Verified model already stored.",{exact:false}).waitFor({timeout:120000});await panel.locator("[data-remove]").click();
 await panel.getByText("Model removed from this browser.",{exact:true}).waitFor();await page.locator("#done-models").click();
 await run.click();await page.waitForFunction(()=>document.querySelector("#private-model-result")?.dataset.state==="error",null,{timeout:30000});assert.equal(await result.textContent(),"Install the private model first.");
 evidence.checks.push("removal rejects execution");evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator("#private-model-result").textContent({timeout:2000}).catch(()=>null);evidence.installStatus=await page?.locator("[data-inline-install] [role=status]").textContent({timeout:2000}).catch(()=>null);throw e;}
finally{await mkdir("functional-acceptance-evidence",{recursive:true});await writeFile("functional-acceptance-evidence/coder-chromium.json",JSON.stringify(evidence,null,2));await page?.screenshot({path:"functional-acceptance-evidence/coder-chromium.png",timeout:5000}).catch(()=>{});await browser.close();server.close();}
