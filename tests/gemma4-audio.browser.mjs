import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
// Speech is the same pinned public JFK sample used by the independent Whisper acceptance test.
// Only bounded mono PCM16 samples, not source names or expected labels, reach the native model.
const source='https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/47434bbc0cc31505529ab99fd92112b67df3e38e/jfk.wav',sourceSha='aa81c2552465568567e670f3823117e633900d16bd6202346a72f3c8464c74c8';
const response=await fetch(source,{signal:AbortSignal.timeout(60000)});assert(response.ok,'Pinned speech fixture unavailable');const raw=Buffer.from(await response.arrayBuffer());assert.equal(raw.length,1940478);assert.equal(createHash('sha256').update(raw).digest('hex'),sourceSha);
function wav(samples){const b=Buffer.alloc(44+samples.length*2);b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(samples.length*2,40);for(let i=0;i<samples.length;i++)b.writeInt16LE(Math.max(-32768,Math.min(32767,Math.round(samples[i]))),44+i*2);return b;}
function speechExcerpt(b){
 assert.equal(b.toString('ascii',0,4),'RIFF');assert.equal(b.toString('ascii',8,12),'WAVE');let fmt,data;
 for(let p=12;p+8<=b.length;){const n=b.readUInt32LE(p+4),q=p+8;assert(q+n<=b.length);const tag=b.toString('ascii',p,p+4);if(tag==='fmt ')fmt=b.subarray(q,q+n);if(tag==='data')data=b.subarray(q,q+n);p=q+n+(n%2);}
 assert(fmt&&data&&fmt.length>=16);const codec=fmt.readUInt16LE(0),channels=fmt.readUInt16LE(2),rate=fmt.readUInt32LE(4),align=fmt.readUInt16LE(12),bits=fmt.readUInt16LE(14);
 assert(codec===1||codec===3,'Unsupported pinned WAV encoding');assert(channels>=1&&channels<=2&&rate>=16000&&rate<=96000);assert((codec===1&&bits===16)||(codec===3&&bits===32),'Unsupported pinned WAV sample format');assert.equal(align,channels*bits/8);
 const start=0.5,seconds=2.5;assert(data.length/align>=rate*(start+seconds));
 const out=[];for(let i=0;i<16000*seconds;i++){const p=Math.floor((start+i/16000)*rate)*align;let sum=0;for(let c=0;c<channels;c++)sum+=codec===1?data.readInt16LE(p+c*2):data.readFloatLE(p+c*4)*32767;out.push(sum/channels);}assert(out.some(v=>Math.abs(v)>1000),'Speech excerpt is silent');return wav(out);
}
const prompt='What is heard in this audio clip? Answer only SPEECH, TONE, or SILENCE.';
const fixtures=[
 {id:'audio-speech',prompt,expected:'SPEECH',bytes:speechExcerpt(raw)},
 {id:'audio-tone',prompt,expected:'TONE',bytes:wav(Array.from({length:40000},(_,i)=>10000*Math.sin(2*Math.PI*440*i/16000)))},
 {id:'audio-silence',prompt,expected:'SILENCE',bytes:wav(new Array(40000).fill(0))}
];
const root='acceptance-gemma4-audio',manifest=JSON.parse(await readFile(root+'/manifest.json','utf8'));
const paths=new Set([...JSON.parse(await readFile(root+'/shell.json','utf8')),'/sw.js',...manifest.chunks.map(c=>c.path)]);
const mime={html:'text/html',mjs:'text/javascript',js:'text/javascript',json:'application/json',wasm:'application/wasm',bin:'application/octet-stream'};
let downloads=0;
const server=createServer(async(req,res)=>{if(!paths.has(req.url)||req.method!=='GET'){res.writeHead(404);res.end();return;}try{const p=join(root,req.url==='/'?'index.html':req.url.slice(1));const bytes=(await stat(p)).size;if(req.url.startsWith('/chunks/'))downloads++;res.writeHead(200,{'Content-Type':mime[p.split('.').pop()]??'application/octet-stream','Content-Length':bytes,'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});createReadStream(p).pipe(res);}catch{res.writeHead(500);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'eg-gemma4-'));
const evidence={scope:'isolated-gemma4-audio-desktop',sha:process.env.GATEWAY_TEST_SHA,engine:'chromium',softwareGpuEvaluation:true,physicalDevice:false,productionApproved:false,redistributionApproved:false,independentReview:false,nativeNaturalCompletionVerified:false,model:{...manifest,chunks:manifest.chunks.length},cases:[],outbound:[],passed:false};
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
 assert.equal(evidence.runtime.audioBackendName,'CPU');evidence.speechSource={url:source,sha256:sourceSha,startSeconds:0.5,durationSeconds:2.5};
 await assert.rejects(page.evaluate(()=>globalThis.lab.run('Describe this audio',{mime:'application/octet-stream',bytes:[1,2,3]})),/Invalid WAV attachment/);
 await assert.rejects(page.evaluate(()=>globalThis.lab.run('Describe this audio',{mime:'audio/wav',bytes:new Array(8044).fill(0)})),/Invalid bounded PCM16 WAV/);
 const hashes=new Set();
 for(const c of fixtures){
  const audioSha256=createHash('sha256').update(c.bytes).digest('hex');assert(!hashes.has(audioSha256));hashes.add(audioSha256);
  evidence.activeFixture={id:c.id,audioSha256,audioBytes:c.bytes.length,startedAt:new Date().toISOString()};console.log(JSON.stringify({phase:'native-audio-start',...evidence.activeFixture}));
  const result=await page.evaluate(({prompt,bytes})=>globalThis.lab.run(prompt,{mime:'audio/wav',bytes}),{prompt:c.prompt,bytes:Array.from(c.bytes)});
  assert.deepEqual(result.contentOrder,['text','audio']);
  const verdict={status:result.answer.trim()===c.expected?'conforms':'nonconforming'};
  const row={id:c.id,prompt:c.prompt,expected:c.expected,audioSha256,audioBytes:c.bytes.length,...result,verdict};evidence.cases.push(row);delete evidence.activeFixture;console.log(JSON.stringify(row));
 }
 assert.equal(evidence.cases.length,3);
 evidence.pairedControlsPassed=evidence.cases.every(c=>c.prompt===prompt)&&new Set(evidence.cases.map(c=>c.answer.trim())).size===3;
 assert(evidence.pairedControlsPassed,'Audio changes must change answers under the same prompt');
 await page.evaluate(()=>globalThis.lab.dispose());assert.equal(downloads,manifest.chunks.length);assert.deepEqual(evidence.outbound,[]);
 evidence.fixtureGatePassed=evidence.cases.length===3&&evidence.cases.every(c=>c.verdict.status==='conforms');
 assert(evidence.fixtureGatePassed,'Gemma 4 failed strict native audio conformance; no promotion');evidence.passed=true;
}catch(e){evidence.failure=String(e.stack??e);throw e;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});server.close();await mkdir('gemma4-audio-evidence',{recursive:true});await writeFile('gemma4-audio-evidence/result.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));}
