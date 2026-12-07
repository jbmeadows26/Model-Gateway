import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,mkdir,mkdtemp,rm,stat,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {ttsCases} from '../kokoro-tts-fixtures.mjs';
// Frozen reference text is used exclusively by the Node scoring harness. Native input is audio only.
const generated=JSON.parse(await readFile('kokoro-tts-evidence/chromium.json','utf8'));
const independent=JSON.parse(await readFile('kokoro-tts-transcription-evidence/chromium.json','utf8'));
assert.equal(generated.passed,true);assert.equal(generated.sha,process.env.GATEWAY_TEST_SHA);
assert.equal(independent.passed,true);assert.equal(independent.sha,process.env.GATEWAY_TEST_SHA);
function canonicalWav(b){
 assert(b.length>=44&&b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,16)==='WAVEfmt '&&b.toString('ascii',36,40)==='data');
 assert.equal(b.readUInt32LE(4),b.length-8);assert.equal(b.readUInt32LE(16),16);assert.equal(b.readUInt16LE(20),1);assert.equal(b.readUInt16LE(22),1);assert.equal(b.readUInt32LE(24),24000);assert.equal(b.readUInt16LE(32),2);assert.equal(b.readUInt16LE(34),16);assert.equal(b.readUInt32LE(40),b.length-44);
 const n=(b.length-44)/2;assert(Number.isInteger(n)&&n>=6000&&n<=72000);
 const count=Math.floor(n*2/3),out=Buffer.alloc(44+2*count);b.copy(out,0,0,44);out.writeUInt32LE(out.length-8,4);out.writeUInt32LE(16000,24);out.writeUInt32LE(32000,28);out.writeUInt32LE(count*2,40);
 for(let i=0;i<count;i++){const p=i*1.5,k=Math.floor(p),f=p-k;const x=b.readInt16LE(44+2*k),y=b.readInt16LE(44+2*Math.min(k+1,n-1));out.writeInt16LE(Math.round(x+(y-x)*f),44+2*i);}
 return out;
}
function tokens(s){return s.toLowerCase().replace(/[^a-z0-9\s]/g,' ').trim().split(/\s+/).filter(Boolean);}
function wer(reference,actual){const a=tokens(reference),b=tokens(actual);assert(a.length>0);let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+(a[i-1]===b[j-1]?0:1));row=next;}return row[b.length]/a.length;}
const prompt='Transcribe the spoken words in this audio. Return only the transcript.';
const fixtures=await Promise.all(ttsCases.map(async c=>{
 const row=generated.cases.find(r=>r.id===c.id);assert(row?.correct);
 const original=await readFile('kokoro-tts-evidence/chromium-'+c.id+'.wav');
 const sourceSha256=createHash('sha256').update(original).digest('hex');assert.equal(sourceSha256,row.wavSHA256);
 return {id:c.id,prompt,reference:c.text,maxWER:0.2,bytes:canonicalWav(original),sourceSha256};
}));
assert.equal(fixtures.length,2);
const root='acceptance-gemma4-audio',manifest=JSON.parse(await readFile(root+'/manifest.json','utf8'));
const paths=new Set([...JSON.parse(await readFile(root+'/shell.json','utf8')),'/sw.js',...manifest.chunks.map(c=>c.path)]);
const mime={html:'text/html',mjs:'text/javascript',js:'text/javascript',json:'application/json',wasm:'application/wasm',bin:'application/octet-stream'};
let downloads=0;
const server=createServer(async(req,res)=>{if(!paths.has(req.url)||req.method!=='GET'){res.writeHead(404);res.end();return;}try{const p=join(root,req.url==='/'?'index.html':req.url.slice(1));const bytes=(await stat(p)).size;if(req.url.startsWith('/chunks/'))downloads++;res.writeHead(200,{'Content-Type':mime[p.split('.').pop()]??'application/octet-stream','Content-Length':bytes,'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});createReadStream(p).pipe(res);}catch{res.writeHead(500);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
const profile=await mkdtemp(join(tmpdir(),'eg-gemma4-'));
const evidence={scope:'isolated-gemma4-asr-desktop',sha:process.env.GATEWAY_TEST_SHA,engine:'chromium',softwareGpuEvaluation:true,physicalDevice:false,productionApproved:false,redistributionApproved:false,independentReview:false,nativeNaturalCompletionVerified:false,model:{...manifest,chunks:manifest.chunks.length},cases:[],outbound:[],passed:false};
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
 assert.equal(evidence.runtime.audioBackendName,'CPU');evidence.speechSource={kind:'independently-verified synthetic speech',generator:'Kokoro',independentTranscriber:'Whisper Tiny English',sourceCommit:process.env.GATEWAY_TEST_SHA};
 await assert.rejects(page.evaluate(()=>globalThis.lab.run('Describe this audio',{mime:'application/octet-stream',bytes:[1,2,3]})),/Invalid WAV attachment/);
 await assert.rejects(page.evaluate(()=>globalThis.lab.run('Describe this audio',{mime:'audio/wav',bytes:new Array(8044).fill(0)})),/Invalid bounded PCM16 WAV/);
 const hashes=new Set();
 for(const c of fixtures){
  const audioSha256=createHash('sha256').update(c.bytes).digest('hex');assert(!hashes.has(audioSha256));hashes.add(audioSha256);
  evidence.activeFixture={id:c.id,audioSha256,audioBytes:c.bytes.length,startedAt:new Date().toISOString()};console.log(JSON.stringify({phase:'native-audio-start',...evidence.activeFixture}));
  const result=await page.evaluate(({prompt,bytes})=>globalThis.lab.run(prompt,{mime:'audio/wav',bytes}),{prompt:c.prompt,bytes:Array.from(c.bytes)});
  assert.deepEqual(result.contentOrder,['text','audio']);
  const wordErrorRate=wer(c.reference,result.answer);const verdict={status:wordErrorRate<=c.maxWER?'conforms':'nonconforming'};
  const row={id:c.id,prompt:c.prompt,reference:c.reference,maxWER:c.maxWER,wordErrorRate,sourceSha256:c.sourceSha256,audioSha256,audioBytes:c.bytes.length,...result,verdict};evidence.cases.push(row);delete evidence.activeFixture;console.log(JSON.stringify(row));
 }
 assert.equal(evidence.cases.length,2);
 evidence.pairedControlsPassed=evidence.cases.every(c=>c.prompt===prompt)&&new Set(evidence.cases.map(c=>tokens(c.answer).join(' '))).size===2;
 assert(evidence.pairedControlsPassed,'Distinct speech clips must yield distinct transcripts');
 await page.evaluate(()=>globalThis.lab.dispose());assert.equal(downloads,manifest.chunks.length);assert.deepEqual(evidence.outbound,[]);
 evidence.fixtureGatePassed=evidence.cases.length===2&&evidence.cases.every(c=>c.verdict.status==='conforms');
 assert(evidence.fixtureGatePassed,'Gemma 4 failed strict native speech transcription; no promotion');evidence.passed=true;
}catch(e){evidence.failure=String(e.stack??e);throw e;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});server.close();await mkdir('gemma4-asr-evidence',{recursive:true});await writeFile('gemma4-asr-evidence/result.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));}
