import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {deflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
// Independent deterministic PNG fixtures; labels/expected answers never included in the model payload.
function crc32(data){let c=0xffffffff;for(const b of data){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);}return (c^0xffffffff)>>>0;}
function pngChunk(type,data){const name=Buffer.from(type),len=Buffer.alloc(4),crc=Buffer.alloc(4);len.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([name,data])));return Buffer.concat([len,name,data,crc]);}
function png(pixel){const width=224,height=224,header=Buffer.alloc(13);header.writeUInt32BE(width,0);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;const raw=Buffer.alloc(height*(width*3+1));for(let y=0;y<height;y++){for(let x=0;x<width;x++){const rgb=pixel(x,y);const i=y*(width*3+1)+1+x*3;raw.set(rgb,i);}}return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',header),pngChunk('IDAT',deflateSync(raw)),pngChunk('IEND',Buffer.alloc(0))]);}
const colorPrompt='What is the dominant color in this image? Answer only RED or BLUE.';
const shapePrompt='What black shape is centered in this white image? Answer only CIRCLE or SQUARE.';
const fixtures=[
 {id:'color-red',prompt:colorPrompt,expected:'RED',bytes:png(()=>[235,20,20])},
 {id:'color-blue',prompt:colorPrompt,expected:'BLUE',bytes:png(()=>[20,30,235])},
 {id:'shape-circle',prompt:shapePrompt,expected:'CIRCLE',bytes:png((x,y)=>(x-112)**2+(y-112)**2<=70**2?[0,0,0]:[255,255,255])},
 {id:'shape-square',prompt:shapePrompt,expected:'SQUARE',bytes:png((x,y)=>Math.abs(x-112)<=70&&Math.abs(y-112)<=70?[0,0,0]:[255,255,255])}
];
const root='acceptance-gemma4-vision',manifest=JSON.parse(await readFile(root+'/manifest.json','utf8'));
const paths=new Set([...JSON.parse(await readFile(root+'/shell.json','utf8')),'/sw.js',...manifest.chunks.map(c=>c.path)]);
const mime={html:'text/html',mjs:'text/javascript',js:'text/javascript',json:'application/json',wasm:'application/wasm',bin:'application/octet-stream'};
let downloads=0;
const server=createServer(async(req,res)=>{if(!paths.has(req.url)||req.method!=='GET'){res.writeHead(404);res.end();return;}try{const p=join(root,req.url==='/'?'index.html':req.url.slice(1));const bytes=(await stat(p)).size;if(req.url.startsWith('/chunks/'))downloads++;res.writeHead(200,{'Content-Type':mime[p.split('.').pop()]??'application/octet-stream','Content-Length':bytes,'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});createReadStream(p).pipe(res);}catch{res.writeHead(500);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'eg-gemma4-'));
const evidence={scope:'isolated-gemma4-vision-desktop',sha:process.env.GATEWAY_TEST_SHA,engine:'chromium',softwareGpuEvaluation:true,physicalDevice:false,productionApproved:false,redistributionApproved:false,independentReview:false,nativeNaturalCompletionVerified:false,model:{...manifest,chunks:manifest.chunks.length},cases:[],outbound:[],passed:false};
let context;
try{
 context=await chromium.launchPersistentContext(profile,{headless:true,args:['--enable-unsafe-webgpu','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 await context.route('**/*',route=>{if(!route.request().url().startsWith(origin+'/')){evidence.outbound.push(route.request().url());return route.abort();}return route.continue();});
 const page=context.pages()[0]??await context.newPage();page.on('request',r=>{if(!r.url().startsWith(origin+'/'))evidence.outbound.push(r.url());});
 evidence.browserDiagnostics=[];page.on('console',m=>{if(['warning','error'].includes(m.type())&&evidence.browserDiagnostics.length<40)evidence.browserDiagnostics.push({type:m.type(),message:m.text().slice(0,2000)});});page.on('pageerror',e=>{if(evidence.browserDiagnostics.length<40)evidence.browserDiagnostics.push({type:'pageerror',message:String(e).slice(0,2000)});});
 await page.goto(origin);await page.waitForFunction(()=>!!navigator.serviceWorker.controller&&document.querySelector('#status').textContent==='Ready',{},{timeout:240000});
 await page.locator('#install').click();await page.waitForFunction(()=>/^(Verified installation|Failed:)/.test(document.querySelector('#status').textContent),{},{timeout:900000});
 assert.equal(await page.locator('#status').textContent(),'Verified installation');assert.equal(downloads,manifest.chunks.length);evidence.installation=true;
 await context.setOffline(true);await page.reload();await page.waitForFunction(()=>!!globalThis.lab&&document.querySelector('#status').textContent==='Ready',{},{timeout:120000});
 evidence.offlineIntegrity=await page.evaluate(()=>globalThis.lab.verifyInstalled());assert.equal(evidence.offlineIntegrity.verifiedBytes,manifest.bytes);assert.equal(evidence.offlineIntegrity.chunkCount,manifest.chunks.length);assert.equal(evidence.offlineIntegrity.storage,'OPFS');assert.equal(downloads,manifest.chunks.length);
 evidence.runtime=await page.evaluate(()=>globalThis.lab.load());assert.equal(evidence.runtime.backendName,'GPU_ARTISAN');assert.equal(downloads,manifest.chunks.length);
 assert.equal(evidence.runtime.visionBackendName,'GPU');assert(evidence.runtime.maxNumImages>=1);assert.equal(evidence.runtime.maxVisionTokensPerImage,70);
 await assert.rejects(page.evaluate(()=>globalThis.lab.run('Describe this image',{mime:'application/octet-stream',bytes:[1,2,3]})),/Invalid PNG attachment/);
 await assert.rejects(page.evaluate(()=>globalThis.lab.run('Describe this image',{mime:'image/png',bytes:[1,2,3,4,5,6,7,8]})),/Invalid PNG signature/);
 const hashes=new Set();
 for(const c of fixtures){
  const imageSha256=createHash('sha256').update(c.bytes).digest('hex');assert(!hashes.has(imageSha256));hashes.add(imageSha256);
  evidence.activeFixture={id:c.id,imageSha256,imageBytes:c.bytes.length,startedAt:new Date().toISOString()};console.log(JSON.stringify({phase:'native-image-start',...evidence.activeFixture}));
  const result=await page.evaluate(({prompt,bytes})=>globalThis.lab.run(prompt,{mime:'image/png',bytes}),{prompt:c.prompt,bytes:Array.from(c.bytes)});
  const verdict={status:result.answer.trim()===c.expected?'conforms':'nonconforming'};
  const row={id:c.id,prompt:c.prompt,expected:c.expected,imageSha256,imageBytes:c.bytes.length,...result,verdict};evidence.cases.push(row);delete evidence.activeFixture;console.log(JSON.stringify(row));
 }
 assert.equal(evidence.cases.length,4);
 evidence.pairedControlsPassed=evidence.cases[0].prompt===evidence.cases[1].prompt&&evidence.cases[2].prompt===evidence.cases[3].prompt&&evidence.cases[0].answer.trim()!==evidence.cases[1].answer.trim()&&evidence.cases[2].answer.trim()!==evidence.cases[3].answer.trim();
 assert(evidence.pairedControlsPassed,'Image changes must change answers under the same prompt');
 await page.evaluate(()=>globalThis.lab.dispose());assert.equal(downloads,manifest.chunks.length);assert.deepEqual(evidence.outbound,[]);
 evidence.fixtureGatePassed=evidence.cases.length===4&&evidence.cases.every(c=>c.verdict.status==='conforms');
 assert(evidence.fixtureGatePassed,'Gemma 4 failed strict native vision conformance; no promotion');evidence.passed=true;
}catch(e){evidence.failure=String(e.stack??e);throw e;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});server.close();await mkdir('gemma4-vision-evidence',{recursive:true});await writeFile('gemma4-vision-evidence/result.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));}
