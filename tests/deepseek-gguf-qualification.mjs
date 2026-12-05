import {chromium,webkit} from 'playwright';
import {createServer} from 'node:http';
import {mkdtemp,readFile,writeFile,rm,cp,mkdir,stat} from 'node:fs/promises';
import {tmpdir,cpus,totalmem} from 'node:os';
import {join,resolve,extname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {checkpoint,evaluatePerformance,DEEPSEEK_FIXTURES,compactQuestion,scoreCompactFixture,compactQualityGate,compactScreenAllowsRemaining,checkTermination} from './local-harness-contract.mjs';
import {nativeQualityGate} from './deepseek-native-contract.mjs';
import {scoreNativeFixtureV2,NATIVE_RUBRIC_VERSION} from './deepseek-native-v2.mjs';
import {HELDOUT_PROTOCOL,ENGINEERING_QUESTIONS,validateQuestions,captureResponse,captureGate} from './deepseek-heldout.mjs';
import {assessResponse,summarizeAssessment} from './deepseek-assessment.mjs';
const candidate={repo:'bartowski/DeepSeek-R1-Distill-Qwen-1.5B-GGUF',revision:'167848c66784dbc93fe6c5e1d01fbaa168aaa758',file:'DeepSeek-R1-Distill-Qwen-1.5B-Q2_K.gguf',sha256:'902a0f3910078db0fdb1cf58686d36160794b96e4698eae577fb18b35f2b0d87',runtime:'@wllama/wllama@2.3.7',redistributionApproved:false};
const engine=process.env.LOCAL_QA_ENGINE==='chromium'?'chromium':'webkit';
const mode=process.env.GATEWAY_DEEPSEEK_MODE??'strict';assert(['native','strict','heldout'].includes(mode));
const supplied=process.env.GATEWAY_HELDOUT_QUESTIONS_JSON?.trim();
const heldoutQuestions=mode==='heldout'?validateQuestions(supplied?JSON.parse(supplied):ENGINEERING_QUESTIONS):null;
const heldoutSource=mode==='heldout'?(supplied?'externally-supplied-unverified':'engineering-authored-fresh-smoke'):null;
if(heldoutQuestions)assert(heldoutQuestions.every(q=>!DEEPSEEK_FIXTURES.some(f=>f.question.trim()===q.question.trim())),'Original exposed questions prohibited in held-out capture');
const thresholds=Object.freeze({loadMsMax:60000,ttftMsMax:75000,decodeTokensPerSecondMin:2,totalMsMax:150000,minGeneratedTokens:2});
const evidence={candidate,engine,mode,heldoutProtocol:mode==='heldout'?HELDOUT_PROTOCOL:null,heldoutSource,heldoutQuestions,reviewRequired:mode==='heldout',independentReviewApproved:false,nativeAcceptancePassed:false,nativeRubricVersion:mode==='native'?NATIVE_RUBRIC_VERSION:null,rawStrictFormatCertified:false,threads:2,checkoutSha:process.env.GATEWAY_CHECKOUT_SHA??null,stage:'metadata',outputs:[],qualityResults:[],qualityGate:null,technicalExecutionPassed:false,fullAcceptance:false,releaseAuthorized:false};
let temp,server,context,page;const external=[];
const suiteStarted=Date.now(),suiteBudgetMs=35*60*1000;
async function bounded(label,operation,maxMs){const ms=Math.min(maxMs,suiteBudgetMs-(Date.now()-suiteStarted));if(ms<=0)throw Error('Suite deadline exceeded before '+label);let timer;try{return await Promise.race([operation(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Stage deadline exceeded: '+label)),ms);})]);}finally{clearTimeout(timer);}}
const report=async()=>{await checkpoint('deepseek-gguf-evidence/qualification.json',evidence);console.log('GGUF pilot stage: '+evidence.stage);};
try{
 assert.equal(process.env.GATEWAY_DEEPSEEK_EVALUATION_ONLY,'true');
 assert.match(evidence.checkoutSha,/^[a-f0-9]{40}$/);
 const base='https://huggingface.co/api/models/'+candidate.repo;
 const identity=await fetch(base+'/revision/'+candidate.revision,{signal:AbortSignal.timeout(30000)});assert(identity.ok);const meta=await identity.json();assert.equal(meta.id,candidate.repo);assert.equal(meta.sha,candidate.revision);
 const tree=await fetch(base+'/tree/'+candidate.revision+'?recursive=true&expand=false',{signal:AbortSignal.timeout(30000)});assert(tree.ok);const file=(await tree.json()).find(f=>f.path===candidate.file);assert(file?.lfs);assert.equal(file.lfs.oid,candidate.sha256);assert.equal(file.size,752880224,'Exact compact artifact size mismatch');
 const manifest={...candidate,size:file.size,sourceUrl:'https://huggingface.co/'+candidate.repo+'/resolve/'+candidate.revision+'/'+candidate.file};
 evidence.manifest=manifest;await report();
 evidence.stage='runtime-build';temp=await mkdtemp(join(tmpdir(),'eg-gguf-'));const root=join(temp,'site');await mkdir(root);
 const pack=JSON.parse(execFileSync('npm',['pack',candidate.runtime,'--ignore-scripts','--json'],{cwd:temp,encoding:'utf8',timeout:120000}))[0];
 assert.equal(pack.integrity,'sha512-T273gBEqEZCHAoyNZDg+X6boQWktaq+efNF6bJo5aHToJr7jS1kCYImKXDdBi2/CccRuBUcMBHHLHiQN4+OfKQ==');
 const tar=join(temp,pack.filename);assert.equal('sha512-'+createHash('sha512').update(await readFile(tar)).digest('base64'),pack.integrity);execFileSync('tar',['-xzf',tar],{cwd:temp});
 const pkg=JSON.parse(await readFile(join(temp,'package/package.json'),'utf8'));assert.equal(pkg.version,'2.3.7');assert.equal(pkg.license,'MIT');
 await mkdir(join(root,'runtime','single-thread'),{recursive:true});await mkdir(join(root,'runtime','multi-thread'),{recursive:true});
 await cp(join(temp,'package/esm/index.js'),join(root,'runtime/index.js'));await cp(join(temp,'package/esm/single-thread/wllama.wasm'),join(root,'runtime/single-thread/wllama.wasm'));await cp(join(temp,'package/esm/multi-thread/wllama.wasm'),join(root,'runtime/multi-thread/wllama.wasm'));
 await cp(resolve('local-lab/model-cache.js'),join(root,'model-cache.js'));await cp(resolve('tests/deepseek-gguf-qualification-page.mjs'),join(root,'pilot.mjs'));
 await cp(resolve('tests/deepseek-watchdog.mjs'),join(root,'watchdog.mjs'));await cp(resolve('tests/deepseek-gguf-runtime.mjs'),join(root,'runtime-adapter.mjs'));await cp(resolve('tests/deepseek-gguf-runtime-worker.mjs'),join(root,'runtime-worker.mjs'));
 await writeFile(join(root,'manifest.json'),JSON.stringify(manifest));
 await writeFile(join(root,'index.html'),'<!doctype html><meta charset="utf-8"><title>Isolated GGUF evaluation</title><body><script type="module" src="./pilot.mjs"></script></body>');
 const shell=['/index.html','/manifest.json','/model-cache.js','/pilot.mjs','/watchdog.mjs','/runtime-adapter.mjs','/runtime-worker.mjs','/runtime/index.js','/runtime/single-thread/wllama.wasm','/runtime/multi-thread/wllama.wasm'];
 await writeFile(join(root,'sw.js'),"const assets="+JSON.stringify(shell)+";const key='eg-gguf-shell-v1';self.addEventListener('install',e=>e.waitUntil(caches.open(key).then(c=>c.addAll(assets)).then(()=>self.skipWaiting())));self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(u.origin===self.location.origin&&assets.includes(u.pathname))e.respondWith(caches.open(key).then(c=>c.match(e.request)).then(r=>r||fetch(e.request)));});");
 evidence.runtime={version:pkg.version,integrity:pack.integrity,shellBytes:(await Promise.all(shell.map(p=>stat(join(root,p.slice(1)))))).reduce((n,s)=>n+s.size,0)};await report();
 const allow=new Set([...shell,'/sw.js']);server=createServer(async(req,res)=>{try{const p=new URL(req.url,'http://localhost').pathname;if(!allow.has(p)){res.writeHead(404).end();return;}const type={'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.wasm':'application/wasm'}[extname(p)]??'application/octet-stream';res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('Content-Type',type);res.end(await readFile(join(root,p.slice(1))));}catch{res.writeHead(404).end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 evidence.stage='browser-start';context=await (engine==='webkit'?webkit:chromium).launchPersistentContext(join(temp,'profile'),{viewport:{width:390,height:844},isMobile:true,hasTouch:true});page=await context.newPage();evidence.reference={browserVersion:context.browser()?.version()??null,node:process.version,arch:process.arch,platform:process.platform,cpu:cpus()[0]?.model,logicalCpus:cpus().length,memoryBytes:totalmem()};let offline=false;context.on('request',req=>{if(offline&&!req.url().startsWith(origin)&&!req.url().startsWith('blob:'))external.push(req.url().split('?')[0]);});
 page.on('pageerror',e=>{console.error('GGUF pageerror: '+e.message);});
 await page.goto(origin+'/index.html');await page.waitForFunction(()=>!!window.pilot,{},{timeout:120000});
 evidence.stage='installation';await report();evidence.install=await bounded('installation',()=>page.evaluate(()=>window.pilot.install()),13*60*1000);await report();
 offline=true;await context.setOffline(true);
 evidence.stage='offline-generation';await report();evidence.outputs.push(await bounded('initial performance',()=>page.evaluate(()=>window.pilot.run('A box has 3 red balls and 2 blue balls. How many balls are in the box? Give the final number.')),180000));assert.deepEqual(external,[]);await report();
 evidence.stage='actual-runtime-fault';await report();
 evidence.runtimeFault=await bounded('actual runtime forced termination',()=>page.evaluate(()=>window.pilot.run('Name one color.',{fault:'stall-after-token'})),180000);await report();
 assert.equal(evidence.runtimeFault.state,'cancelled');assert.equal(evidence.runtimeFault.detail?.forced,true);assert.equal(evidence.runtimeFault.terminated,1);assert.equal(evidence.runtimeFault.cleanupError,null);assert.equal(evidence.runtimeFault.accepted,false);assert(evidence.runtimeFault.progress.some(p=>p.phase==='stall-after-token'&&p.generatedTokens===1&&Number.isSafeInteger(p.lastTokenId)));
 evidence.stage='offline-reload';await page.reload({timeout:30000});await page.waitForFunction(()=>!!window.pilot,{},{timeout:30000});evidence.outputs.push(await bounded('offline reload performance',()=>page.evaluate(()=>window.pilot.run('If each of 2 bags contains 4 apples, how many apples are there altogether? Give the final number.')),180000));assert.deepEqual(external,[]);await report();
 evidence.technicalExecutionPassed=true;evidence.actualRuntimeFaultAndRecoveryPassed=true;evidence.performanceGate=evaluatePerformance(evidence.outputs,thresholds);evidence.externalRequests=external;await report();
 evidence.stage='reasoning-correctness';await report();
 if(evidence.performanceGate.passed){
  for(const fixture of (mode==='heldout'?heldoutQuestions:DEEPSEEK_FIXTURES)){
   evidence.activeFixture=fixture.id;await report();
   const question=mode==='strict'?compactQuestion(fixture):fixture.question;
   const output=await bounded('quality '+fixture.id,()=>page.evaluate(q=>window.pilot.run(q,{budget:256,quality:true}),question),240000);
   const result=mode==='heldout'?captureResponse(fixture,output,checkTermination):mode==='native'?scoreNativeFixtureV2(fixture,output,checkTermination):scoreCompactFixture(fixture,output);evidence.qualityResults.push(result);
   if(mode==='heldout'){evidence.heldoutCapture=captureGate(evidence.qualityResults,heldoutQuestions);evidence.assessmentRows=evidence.qualityResults.map(row=>assessResponse(row,{executionVerified:evidence.technicalExecutionPassed}));evidence.assessment=summarizeAssessment(evidence.assessmentRows,heldoutQuestions.map(q=>q.id));}else evidence.qualityGate=mode==='native'?nativeQualityGate(evidence.qualityResults,DEEPSEEK_FIXTURES):compactQualityGate(evidence.qualityResults);assert.deepEqual(external,[]);await report();
   console.log('Compact fixture disposition: '+JSON.stringify({id:result.id,completed:result.completed,formatPassed:result.formatPassed??null,rubricVersion:result.rubricVersion??null,baselineV1:result.baselineV1??null,extractionMethod:result.extractionMethod??null,mathStatus:result.mathStatus,terminationAccepted:result.terminationAccepted,passed:result.passed}));
   if(mode!=='heldout'&&evidence.qualityResults.length===1&&!compactScreenAllowsRemaining(evidence.qualityResults)){
    evidence.qualityNotRunReason='First original fixture failed; remaining cases unverified, no retry';
    evidence.unverifiedFixtures=DEEPSEEK_FIXTURES.slice(1).map(f=>f.id);
    await report();break;
   }
  }
 }else{evidence.qualityNotRunReason='performance gate failed';}
 evidence.activeFixture=null;
 evidence.stage='removal';assert.equal(await bounded('removal',()=>page.evaluate(()=>window.pilot.remove()),30000),true);evidence.removalPassed=true;evidence.externalRequests=external;await report();
 evidence.stage='performance-acceptance';assert.deepEqual(external,[]);assert.equal(evidence.performanceGate.passed,true,'Both fixed performance samples must pass independently');
 if(mode==='heldout'){
  evidence.stage='heldout-capture-review-pending';
  assert.equal(evidence.heldoutCapture?.captureComplete,true,'All six held-out responses must be captured');
  evidence.heldoutCaptureComplete=true;await report();
  assert.equal(evidence.heldoutCapture?.completionPassed,true,'All captured held-out responses must genuinely terminate');
 }else{
  evidence.stage='reasoning-correctness';assert.equal(evidence.qualityGate?.passed,true,'All six '+mode+' correctness and EOS fixtures must pass');
  evidence.stage='isolated-acceptance-complete';if(mode==='native'){evidence.nativeAcceptancePassed=true;}else{evidence.isolatedAcceptancePassed=true;evidence.rawStrictFormatCertified=true;}await report();
 }
 // Release remains blocked by independent legal, provenance, integrated and physical-device acceptance.

}catch(error){evidence.error=String(error);evidence.externalRequests=external;if(page)evidence.pageEvidence=await Promise.race([page.evaluate(()=>({storage:window.storageEvidence??null,runtime:window.runtimeEvidence??null})).catch(()=>null),new Promise(r=>{const timer=setTimeout(()=>r(null),3000);timer.unref?.();})]);await report();throw error;}finally{if(context)await Promise.race([context.close().catch(()=>{}),new Promise(r=>{const timer=setTimeout(r,10000);timer.unref?.();})]);server?.close();if(temp)await rm(temp,{recursive:true,force:true});}
