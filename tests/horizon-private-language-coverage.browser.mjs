// Actual native language probability vectors, not synthetic classifications.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('acceptance-horizon-language-coverage'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'Horizon-Labs/language-detection-small');assert.equal(manifest.revision,'f4bc3631fbc766b2ce1be9cfccb9707bad74ab09');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-horizon-private-language-coverage',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
const cases=[
 {
  "id": "english-coverage",
  "input": "Please send me the updated meeting schedule when you have finished checking the dates.",
  "expected": "eng_Latn"
 },
 {
  "id": "mandarin-coverage",
  "input": "今天下午我会在图书馆学习，晚上回家以后给家人打电话。",
  "expected": "zho_Hani"
 },
 {
  "id": "hindi-coverage",
  "input": "आज शाम हम घर पर खाना बनाएँगे और उसके बाद बच्चों के साथ कहानी पढ़ेंगे।",
  "expected": "hin_Deva"
 },
 {
  "id": "spanish-coverage",
  "input": "Esta tarde vamos a preparar la cena y después leeremos un cuento con los niños.",
  "expected": "spa_Latn"
 },
 {
  "id": "arabic-coverage",
  "input": "سنعود إلى المنزل بعد انتهاء العمل ونعد العشاء لجميع أفراد الأسرة.",
  "expected": "arb_Arab"
 },
 {
  "id": "french-coverage",
  "input": "Après le travail, nous passerons à la boulangerie pour acheter du pain frais.",
  "expected": "fra_Latn"
 },
 {
  "id": "bengali-coverage",
  "input": "আজ বিকেলে আমরা পরিবারের সবাই মিলে বাড়িতে খাবার রান্না করব এবং গল্প পড়ব।",
  "expected": "ben_Beng"
 },
 {
  "id": "portuguese-coverage",
  "input": "Depois do trabalho vamos passar pelo mercado para comprar os ingredientes do jantar.",
  "expected": "por_Latn"
 },
 {
  "id": "indonesian-coverage",
  "input": "Besok pagi kami akan pergi ke pasar bersama keluarga untuk membeli sayuran dan buah segar.",
  "expected": "ind_Latn"
 },
 {
  "id": "urdu-coverage",
  "input": "آج شام ہم گھر پر کھانا تیار کریں گے اور بچوں کے ساتھ کہانیاں پڑھیں گے۔",
  "expected": "urd_Arab"
 },
 {
  "id": "bengali-second",
  "input": "আগামীকাল সকালে আমি বন্ধুদের সঙ্গে বই কিনতে শহরের গ্রন্থাগারে যাব।",
  "expected": "ben_Beng"
 },
 {
  "id": "indonesian-second",
  "input": "Setelah selesai bekerja, saya akan menjemput anak-anak di sekolah dan memasak makan malam.",
  "expected": "ind_Latn"
 },
 {
  "id": "malay-contrast",
  "input": "Selepas tamat bekerja, saya akan singgah di kedai untuk membeli barang keperluan dapur.",
  "expected": "zsm_Latn"
 },
 {
  "id": "assamese-contrast",
  "input": "কাইলৈ ৰাতিপুৱা আমি বন্ধুসকলৰ সৈতে বজাৰলৈ গৈ সতেজ শাক-পাচলি কিনিম।",
  "expected": "asm_Beng"
 }
];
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
  const input=c.input;
  const start=await page.evaluate(()=>window.__runs.length);
  await page.locator('#prompt').fill(input);await page.locator('#run').click();
  await page.waitForFunction(()=>document.querySelector('#run')&&!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const runs=await page.evaluate(n=>window.__runs.slice(n),start);
  assert.equal(runs.length,1);assert.equal(runs[0].prompt,input);assert.equal(runs[0].terminal?.type,'result',runs[0].terminal?.message);
  const raw=runs[0].terminal.answer;assert.equal((await page.locator('#answer').innerText()).trim(),raw.trim());
  const rows=JSON.parse(raw);assert(Array.isArray(rows)&&rows.length===183);assert.equal(new Set(rows.map(x=>x.label)).size,183);
  assert(rows.every(x=>typeof x.label==='string'&&Number.isFinite(x.score)&&x.score>=0&&x.score<=1));assert(Math.abs(rows.reduce((n,x)=>n+x.score,0)-1)<0.001);
  const ranked=rows.slice().sort((a,b)=>b.score-a.score);
  evidence.cases.push({id:c.id,raw:rows,expected:c.expected,observed:ranked[0].label,correct:ranked[0].label===c.expected&&ranked[0].score>ranked[1].score});

 }
 assert.deepEqual(evidence.outbound,[]);
 assert(evidence.cases.length===14&&evidence.cases.every(c=>c.correct),'Frozen language classification fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('horizon-language-coverage-evidence',{recursive:true});await writeFile('horizon-language-coverage-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
