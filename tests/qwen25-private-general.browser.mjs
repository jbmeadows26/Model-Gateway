// Distinct Qwen2.5 general-role candidate; existing Qwen3 rejection remains binding.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
import {qualityCases,assessQualityCase} from './private-quality-fixtures.mjs';
const root=resolve('acceptance-qwen25-general'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'onnx-community/Qwen2.5-0.5B-Instruct');assert.equal(manifest.revision,'516c8d04add8a80c5228f32102b57953b8d421a9');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-qwen25-private-general',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
const baseline=qualityCases.filter(c=>c.role==='general');
assert.equal(baseline.length,3);
const heldout=Object.freeze([
 Object.freeze({id:'heldout-field',prompt:'The room code is H19. The gate code is R64. Return only the gate code.',expected:'R64'}),
 Object.freeze({id:'heldout-uppercase',prompt:'Convert the word cedar to uppercase. Return only the converted word.',expected:'CEDAR'}),
 Object.freeze({id:'heldout-smaller',prompt:'Which is smaller, 42 or 16? Return only the smaller number.',expected:'16'})
]);
const cases=[...baseline,...heldout];assert.equal(cases.length,6);
function grade(c,raw){return baseline.some(x=>x.id===c.id)?assessQualityCase(c.id,raw):{status:typeof raw==='string'&&raw.trim()===c.expected?'conforms':'nonconforming'};}
evidence.maxNewTokens=48;evidence.templateMode='pinned-native-chat-template';evidence.independentReview=false;evidence.nativeNaturalCompletionVerified=false;
const types={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm'};
const server=createServer(async(req,res)=>{
 try{
  const u=new URL(req.url,'http://localhost');if(req.method!=='GET'||!u.pathname.startsWith('/local-lab/')){res.writeHead(403).end();return;}
  let p=resolve(root,'.'+decodeURIComponent(u.pathname.slice('/local-lab'.length)));
  if(p!==root&&!p.startsWith(root+sep)){res.writeHead(403).end();return;}
  if((await stat(p)).isDirectory())p=resolve(p,'index.html');
  res.setHeader('Content-Type',types[extname(p)]||'application/octet-stream');
  if(p.endsWith('/worker.mjs'))res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:");
  res.end(await readFile(p));
 }catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
let browser,page,privatePhase=false;
try{
 browser=await {chromium,webkit,firefox}[engine].launch();
 const context=await browser.newContext({viewport:{width:390,height:844},...(engine==='firefox'?{}:{isMobile:true,hasTouch:true})});
 context.on('request',r=>{if(privatePhase&&!r.url().startsWith(origin+'/')&&!r.url().startsWith('blob:'))evidence.outbound.push(r.url().split('?')[0]);});
 await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith(origin+'/'))return r.continue();if(!privatePhase&&/(^|\.)hf\.co$|(^|\.)huggingface\.co$/.test(new URL(url).hostname))return r.continue();return r.abort();});
 await context.addInitScript(()=>{
  window.__runs=[];const post=Worker.prototype.postMessage;
  Worker.prototype.postMessage=function(data,...args){
   if(typeof data?.prompt==='string'){const run={prompt:data.prompt};window.__runs.push(run);const observer=e=>{if(['result','error'].includes(e.data?.type)){run.terminal=e.data;this.removeEventListener('message',observer);}};this.addEventListener('message',observer);}
   return Reflect.apply(post,this,[data,...args]);
  };
 });
 page=await context.newPage();await page.goto(origin+'/local-lab/');
 await page.getByText('Ready to download.',{exact:true}).waitFor({timeout:120000});
 assert(await page.locator('#install').isDisabled());
 await page.locator('#consent').check();await page.locator('#install').click();
 await page.waitForFunction(()=>document.querySelector('#status')?.textContent==='Download verified. Ready for local execution.'||document.querySelector('#cancel')?.disabled&&!document.querySelector('#install')?.disabled,null,{timeout:300000});
 evidence.installation=await page.locator('#status').innerText();assert.equal(evidence.installation,'Download verified. Ready for local execution.');
 privatePhase=true;await context.setOffline(true);
 for(const c of cases){
  const started=performance.now();const start=await page.evaluate(()=>window.__runs.length);
  await page.locator('#prompt').fill(c.prompt);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),start);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,c.prompt);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const verdict=grade(c,raw);
  evidence.cases.push({id:c.id,partition:baseline.some(x=>x.id===c.id)?'baseline':'heldout',elapsedMs:performance.now()-started,prompt:c.prompt,answer:raw,verdict,correct:verdict.status==='conforms'});
 }
 assert.deepEqual(evidence.outbound,[]);
 assert(evidence.cases.length===6&&evidence.cases.every(c=>c.correct),'Frozen general qualification failed; no promotion');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('qwen25-general-evidence',{recursive:true});await writeFile('qwen25-general-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
