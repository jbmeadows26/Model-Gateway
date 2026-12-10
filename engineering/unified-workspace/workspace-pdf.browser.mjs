import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import * as pw from 'playwright';
import {pdfFixture} from '../../verified-pdf-source/engineering/advanced-pdf/fixtures.mjs';
const root=resolve('private-dual-preview'),engine=process.env.LOCAL_QA_ENGINE;assert(['chromium','firefox','webkit'].includes(engine));
const outbound=[];const server=createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost'),path=resolve(root,url.pathname==='/'||url.pathname==='/workspace'?'workspace.html':'.'+url.pathname);
 if(!path.startsWith(root+sep)){res.writeHead(403).end();return;}
 try{if(!(await stat(path)).isFile())throw Error();res.setHeader('Content-Type',path.endsWith('.mjs')||path.endsWith('.js')?'text/javascript':path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'application/octet-stream');res.setHeader('Content-Security-Policy',"default-src 'self';script-src 'self';style-src 'self';connect-src 'self';worker-src 'self';img-src 'self';object-src 'none';base-uri 'none';form-action 'none'");res.end(await readFile(path));}catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;let browser;
try{
 browser=await pw[engine].launch();const context=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844}});await context.route('**/*',async r=>{if(!r.request().url().startsWith(origin+'/')){outbound.push(r.request().url());await r.abort();}else await r.continue();});
 const page=await context.newPage();await page.goto(origin+'/workspace');await page.locator('#unified-pdf-run').waitFor();
 const status=page.locator('#unified-pdf-status'),run=page.locator('#unified-pdf-run'),input=page.locator('#unified-pdf-file');
 const upload=buffer=>input.setInputFiles({name:'fixture.pdf',mimeType:'application/pdf',buffer:Buffer.from(buffer)});
 const wait=state=>page.waitForFunction(s=>document.getElementById('unified-pdf-status').dataset.state===s,state,{timeout:60000});
 // Observe genuine origin-wide queue and cancel a queued request before dispatch.
 const holder=await context.newPage();await holder.goto(origin+'/workspace');await holder.evaluate(()=>{window.held=false;navigator.locks.request('elephant-gateway:device-resource:v1',()=>new Promise(r=>{window.releaseLease=r;window.held=true;}));});await holder.waitForFunction(()=>window.held===true);
 await upload(pdfFixture(['HELLO LOCAL','SECOND PAGE']));await run.click();await wait('running');await page.locator('#unified-pdf-cancel').click();await wait('cancelled');assert.equal(await page.locator('#results').getByText('Local PDF extraction',{exact:true}).count(),0);
 await holder.evaluate(()=>window.releaseLease());await holder.close();
 await upload('not a pdf');await run.click();await wait('error');assert.equal(await page.locator('#results').getByText('Local PDF extraction',{exact:true}).count(),0);
 await upload(pdfFixture(['HELLO LOCAL','SECOND PAGE']));await run.click();await wait('complete');assert.match(await page.locator('#results').innerText(),/Local PDF extraction/);assert.match(await page.locator('#results').textContent(),/HELLO LOCAL/);assert.match(await page.locator('#results').textContent(),/SECOND PAGE/);assert.match(await page.locator('#results').textContent(),/unverified/i);
 assert.equal(await page.locator('#unified-pdf-cancel').isDisabled(),true);assert.equal(await run.isEnabled(),true);assert.equal(await page.evaluate(async()=>{const l=await navigator.locks.query();return l.held.filter(x=>x.name==='elephant-gateway:device-resource:v1').length;}),0);
 assert.deepEqual(outbound,[]);
 console.log(JSON.stringify({engine,head:process.env.GITHUB_SHA,passed:true,cases:['queued cancellation','invalid PDF rejection','actual two-page parser output and source text','resource release and retry'],external:outbound,ocr:false,offline:false,productionApproved:false}));
}finally{await browser?.close();await new Promise(r=>server.close(r));}
