import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {once} from "node:events";
import {chromium} from "playwright";
import {importWorkflowTemplate} from "../site/fact-check/orchestrator.mjs";
const allowed=new Set(["/scripts/post-launch/template-preview.html","/scripts/post-launch/workflow-templates.mjs","/site/fact-check/orchestrator.mjs","/site/fact-check/engine.mjs"]);
const server=createServer(async(req,res)=>{
 if(req.method!=="GET"||!allowed.has(req.url)){res.writeHead(404);res.end();return;}
 try{const data=await readFile(new URL(".."+req.url,import.meta.url));res.writeHead(200,{"content-type":req.url.endsWith(".html")?"text/html":"text/javascript","cache-control":"no-store"});res.end(data);}catch{res.writeHead(500);res.end();}
});
server.listen(0,"127.0.0.1");await once(server,"listening");
const origin="http://127.0.0.1:"+server.address().port;
let browser;
try{
 browser=await chromium.launch({headless:true});
 for(const viewport of [{width:390,height:844},{width:1280,height:800}]){
  const context=await browser.newContext({viewport,acceptDownloads:true});
  try{
   const page=await context.newPage(),errors=[],external=[];
   page.on("pageerror",e=>errors.push(e.message));
   await context.route("**/*",route=>{if(!route.request().url().startsWith(origin+"/")){external.push(route.request().url());return route.abort();}return route.continue();});
   await page.goto(origin+"/scripts/post-launch/template-preview.html");
   await page.locator("#template option").first().waitFor({state:"attached"});
   assert.equal(await page.locator("#template option").count(),5);
   assert.equal(await page.locator("#stages input").count(),4);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
   await page.locator("#template").selectOption("data-reconciliation");
   assert.equal(await page.locator("#stages input").count(),3);
   const a="native::groq::fixture-a",b="native::cerebras::fixture-b";
   for(const [i,id] of [a,a,a].entries())await page.locator("#stages input").nth(i).fill(id);
   await page.locator("#export").click();
   await page.locator("#status[data-error=true]").waitFor();
   assert.match(await page.locator("#status").textContent(),/Reviewer must differ/);
   await page.locator("#stages input").nth(1).fill(b);
   const downloaded=page.waitForEvent("download");
   await page.locator("#export").click();
   const file=await downloaded;
   assert.equal(file.suggestedFilename(),"elephant-gateway-data-reconciliation.json");
   const json=await readFile(await file.path(),"utf8"),w=importWorkflowTemplate(json);
   assert.equal(w.kind,"data");assert.equal(w.mode,"manual");assert.equal(w.maxAttempts,3);assert.equal(w.failover,false);assert.equal(w.independentReview,true);
   assert.deepEqual(Object.keys(JSON.parse(json)).sort(),["schema","workflow"]);
   await page.locator("#status[data-error=false]").waitFor();
   assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
   console.log("Template preview passed at "+viewport.width+"px: invalid reviewer blocked, valid configuration downloaded and imported.");
  }finally{await context.close();}
 }
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
