// Actual native language probability vectors, not synthetic classifications.
import {chromium,webkit,firefox} from 'playwright';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';
const root=resolve('acceptance-xlmr-language-detection'),engine=process.env.LOCAL_QA_ENGINE;
assert(Object.hasOwn({chromium,webkit,firefox},engine),'Unknown browser engine');
const manifest=JSON.parse(await readFile(resolve(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'onnx-community/xlm-roberta-base-language-detection-ONNX');assert.equal(manifest.revision,'919c87aa2749131ae1ab709931a16bf1cc9774ea');assert.equal(manifest.productionApproved,false);
const evidence={scope:'isolated-xlmr-private-language-detection',engine,sha:process.env.GATEWAY_TEST_SHA,model:manifest.model,revision:manifest.revision,physicalDevice:false,productionApproved:false,redistributionApproved:false,qualityCertified:false,outbound:[],cases:[]};
const cases=[
 {id:'english',input:'The train leaves the station every morning at eight o clock.',expected:'en'},
 {id:'spanish',input:'Mañana iremos al mercado para comprar frutas y verduras frescas.',expected:'es'},
 {id:'french',input:'Nous allons préparer le dîner avant de regarder un film ce soir.',expected:'fr'},
 {id:'german',input:'Die Kinder spielen jeden Nachmittag im Garten hinter dem Haus.',expected:'de'},
 {id:'japanese',input:'明日は友達と一緒に図書館へ行って本を借ります。',expected:'ja'},
 {id:'arabic',input:'سوف نذهب إلى المكتبة صباح الغد لقراءة الكتب الجديدة.',expected:'ar'},
 {"id":"mandarin","input":"明天早上我们要去火车站接朋友，然后一起吃午饭。","expected":"zh"},
 {"id":"hindi","input":"कल सुबह हम अपने परिवार के साथ बाजार जाकर ताज़ी सब्ज़ियाँ खरीदेंगे।","expected":"hi"},
 {"id":"portuguese","input":"Amanhã de manhã vamos visitar os nossos amigos e preparar o almoço juntos.","expected":"pt"},
 {"id":"urdu","input":"کل صبح ہم اپنے دوستوں کے ساتھ بازار جائیں گے اور تازہ پھل خریدیں گے۔","expected":"ur"},
 {"id":"dutch","input":"Morgen gaan we met onze vrienden naar de markt om verse groenten te kopen.","expected":"nl"},
 {"id":"polish","input":"Jutro rano pojedziemy z przyjaciółmi do miasta, aby kupić świeże warzywa.","expected":"pl"},
 {"id":"italian","input":"Domani mattina andremo al mercato per comprare la frutta e le verdure fresche.","expected":"it"},
 {"id":"turkish","input":"Yarın sabah arkadaşlarımızla birlikte pazara gidip taze sebzeler alacağız.","expected":"tr"},
 {"id":"greek","input":"Αύριο το πρωί θα πάμε με τους φίλους μας στην αγορά για να αγοράσουμε φρέσκα λαχανικά.","expected":"el"},
 {"id":"bulgarian","input":"Утре сутрин ще отидем на пазара с приятелите си, за да купим пресни зеленчуци.","expected":"bg"},
 {"id":"russian","input":"Завтра утром мы поедем на рынок вместе с друзьями, чтобы купить свежие овощи.","expected":"ru"},
 {"id":"thai","input":"พรุ่งนี้เช้าพวกเราจะไปตลาดกับเพื่อนเพื่อซื้อผักและผลไม้สด","expected":"th"},
 {"id":"swahili","input":"Kesho asubuhi tutaenda sokoni pamoja na marafiki zetu kununua mboga na matunda.","expected":"sw"},
 {"id":"vietnamese","input":"Sáng mai chúng tôi sẽ cùng bạn bè đi chợ để mua rau và trái cây tươi.","expected":"vi"}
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
  const rows=JSON.parse(raw);assert(Array.isArray(rows)&&rows.length===20);assert.deepEqual(rows.map(x=>x.label).sort(),cases.map(c=>c.expected).sort());
  assert(rows.every(x=>typeof x.label==='string'&&Number.isFinite(x.score)&&x.score>=0&&x.score<=1));assert(Math.abs(rows.reduce((n,x)=>n+x.score,0)-1)<0.001);
  const ranked=rows.slice().sort((a,b)=>b.score-a.score);
  evidence.cases.push({id:c.id,raw:rows,expected:c.expected,observed:ranked[0].label,correct:ranked[0].label===c.expected&&ranked[0].score>ranked[1].score});

 }
 assert.deepEqual(evidence.outbound,[]);assert.equal(new Set(evidence.cases.map(c=>c.expected)).size,20);
 assert(evidence.cases.length===20&&evidence.cases.every(c=>c.correct),'Frozen language classification fixture failed');
 evidence.fixtureGatePassed=true;evidence.passed=true;
}catch(e){evidence.passed=false;evidence.failure=String(e);evidence.terminal=await page?.locator('#status').innerText({timeout:3000}).catch(()=>null);throw e;}
finally{
 await mkdir('xlmr-language-detection-evidence',{recursive:true});await writeFile('xlmr-language-detection-evidence/'+engine+'.json',JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));await browser?.close();server.close();
}
