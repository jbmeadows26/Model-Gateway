import {chromium,webkit} from "playwright";
import {createServer} from "node:http";
import {readFile,stat,mkdir,writeFile} from "node:fs/promises";
import {resolve,extname,sep} from "node:path";
import assert from "node:assert/strict";
const root=resolve(".local-lab-build");
const types={".html":"text/html",".mjs":"text/javascript",".js":"text/javascript",".css":"text/css",".json":"application/json",".wasm":"application/wasm"};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,"http://localhost");if(!u.pathname.startsWith("/local-lab/")){res.writeHead(404).end();return;}
  let p=resolve(root,"."+decodeURIComponent(u.pathname.slice("/local-lab".length)));
  if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403).end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,"index.html");
  res.setHeader("Content-Type",types[extname(p)]||"application/octet-stream");
  if(p.endsWith("worker.mjs"))res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
  res.end(await readFile(p));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port,engine=process.env.LOCAL_QA_ENGINE==="webkit"?"webkit":"chromium";
const browser=await (engine==="webkit"?webkit:chromium).launch();
let page;const diagnostics=[];
try{
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 page=await context.newPage();const outbound=[];
 page.on("console",m=>diagnostics.push({type:m.type(),message:m.text().slice(0,500)}));
 page.on("pageerror",e=>diagnostics.push({type:"pageerror",message:e.message}));
 context.on("requestfailed",r=>diagnostics.push({type:"requestfailed",url:r.url().split("?")[0],error:r.failure()?.errorText}));let privatePhase=false;
 context.on("request",req=>{if(privatePhase&&!req.url().startsWith(origin)&&!req.url().startsWith("blob:"))outbound.push(req.url());});
 await page.goto(origin+"/local-lab/");
 await page.getByText("Ready to download.",{exact:true}).waitFor({timeout:120000});
 assert(await page.locator("#install").isDisabled());
 await page.locator("#consent").check();await page.locator("#install").click();
 await page.getByText("Download verified. Ready for local execution.",{exact:true}).waitFor({timeout:300000});
 privatePhase=true;await context.setOffline(true);
 const answers=[];
 for(const prompt of ["Reply with the word hello.","Name one color."]){
  await page.locator("#prompt").fill(prompt);await page.locator("#run").click();
  await page.getByText("Local response received; quality not certified.",{exact:true}).waitFor({timeout:180000});
  const answer=(await page.locator("#answer").innerText()).trim();assert(answer);answers.push({prompt,answer});
 }
 assert.deepEqual(outbound,[]);
 await page.reload();await page.getByText("Model stored on this device.",{exact:true}).waitFor({timeout:30000});
 await page.locator("#remove").click();await page.getByText("Model removed.",{exact:true}).waitFor();
 assert(await page.locator("#run").isDisabled());
 await mkdir("local-lab-evidence",{recursive:true});
 await writeFile("local-lab-evidence/"+engine+".json",JSON.stringify({engine,viewport:"390x844 emulation",actualModelOutputs:answers,offline:true,externalRequests:outbound,realPhone:false,sha:process.env.GITHUB_SHA??null},null,2));
 await page.screenshot({path:"local-lab-evidence/"+engine+".png"});
 console.log("Actual offline browser model output recorded; not physical-device certification.");
 }catch(error){
 await mkdir("local-lab-evidence",{recursive:true});
 const status=await page?.locator("#status").innerText({timeout:3000}).catch(()=>null);
 const evidence={engine,status,diagnostics:diagnostics.slice(-100),error:String(error),sha:process.env.GITHUB_SHA??null};
 console.error(JSON.stringify(evidence));
 await writeFile("local-lab-evidence/"+engine+"-failure.json",JSON.stringify(evidence,null,2));
 await page?.screenshot({path:"local-lab-evidence/"+engine+"-failure.png",timeout:5000}).catch(()=>{});
 throw error;
}finally{await browser.close();server.close();}
