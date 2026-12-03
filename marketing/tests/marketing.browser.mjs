import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat,mkdir,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {chromium,webkit,firefox} from 'playwright';

const root=resolve('../vercel-public');
const routing=JSON.parse(await readFile('../vercel.json','utf8'));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8'};
const server=createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://127.0.0.1');
    const redirect=routing.redirects.find(r=>r.source===url.pathname);
    if(redirect){res.writeHead(redirect.permanent?308:307,{Location:redirect.destination+url.search}).end();return;}
    const rewrite=routing.rewrites.find(r=>r.source===url.pathname);
    let path=resolve(root,'.'+decodeURIComponent(rewrite?.destination??url.pathname));
    if(path!==root&&!path.startsWith(root+sep)){res.writeHead(403).end();return;}
    if((await stat(path)).isDirectory()){
      if(!url.pathname.endsWith('/')){res.writeHead(308,{Location:url.pathname+'/'+url.search}).end();return;}
      path=resolve(path,'index.html');
    }
    const data=await readFile(path);
    res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Content-Length':data.length});
    res.end(data);
  }catch{res.writeHead(404).end('Not found');}
});
const results=[];
const evidence={sourceCommit:process.env.GATEWAY_VISUAL_SOURCE_SHA||'local-unverified',reference:'elephant_gateway_see_the_whole_picture.png',referenceSha256:'beeb388d4f8e367b4ffb3189a82b654074a7e2ab3c63d4480529c7316216fd3e',capture:[]};
let failed=false;
await mkdir('test-results',{recursive:true});
await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
console.log('Local build serving at '+origin);
const visible=async locator=>{await locator.waitFor({state:'visible',timeout:5000});assert.ok(await locator.isVisible());};
const link='/workspace';
async function marketing(page,name){
 const errors=[],assets=[];
 const onError=e=>errors.push(e.message);
 const onResponse=r=>{if(r.url().includes('/_next/')&&r.status()>=400)assets.push(r.url());};
 page.on('pageerror',onError);page.on('response',onResponse);
 try{
   const landing=await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
   assert.equal(landing.status(),200);assert.equal(landing.request().redirectedFrom(),null,'Bare domain must not redirect');
   assert.equal(page.url(),origin+'/');
   await page.locator('.hero-art img').evaluate(img=>img.decode());
   await page.evaluate(()=>document.fonts.ready);
   await page.screenshot({path:'test-results/'+name+'-hero-review.png',animations:'disabled',timeout:10000});
   const layout=await page.evaluate(()=>Object.fromEntries(['.site-header','.hero-copy','.hero-art','.composer-demo','.value'].map(s=>{const r=document.querySelector(s).getBoundingClientRect();return [s,{x:r.x,y:r.y,width:r.width,height:r.height}]})));evidence.capture.push({name,viewport:page.viewportSize(),layout,file:name+'-hero-review.png'});await writeFile('test-results/visual-evidence.json',JSON.stringify(evidence,null,2));
   assert.equal(await page.title(),'Elephant Gateway | AI Orchestration, Model Discovery & Automation');
   assert.equal(await page.locator('main > section').count(),12);
   assert.match(await page.getByRole('heading',{level:1}).innerText(),/See the whole picture\./); await page.locator('.hero-art img').evaluate(img=>img.decode()); assert.equal(await page.locator('.hero-art img').evaluate(img=>img.naturalWidth),642); assert.equal(await page.locator('.hero-art img').evaluate(img=>img.naturalHeight),250);
   assert.equal(await page.locator('#capabilities article').count(),6);
   assert.equal(await page.getByRole('link',{name:'Get Started'}).getAttribute('href'),link);
   for(const title of ['Explore the Model Library','Explore Developer Tools','Open Elephant Gateway']){
     for(const item of await page.getByRole('link',{name:title,exact:true}).all())assert.equal(await item.getAttribute('href'),link);
   }
   await page.getByRole('link',{name:'Get Started'}).click();await page.waitForURL(origin+'/workspace');await visible(page.getByRole('heading',{name:'Compare answers'}));
   await page.goto(origin+'/workspace/',{waitUntil:'domcontentloaded'});assert.equal(page.url(),origin+'/workspace');
   for(const old of ['/marketing','/marketing/']){await page.goto(origin+old+'?source=legacy',{waitUntil:'domcontentloaded'});assert.equal(page.url(),origin+'/?source=legacy');await visible(page.getByRole('heading',{level:1}));}
   await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
   await page.getByRole('link',{name:'Explore Models',exact:true}).click();
   await page.waitForURL(/#models$/,{timeout:5000});
   await visible(page.locator('#models'));
   const overflow=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth,offenders:[...document.querySelectorAll('main *,header *')].map(el=>({tag:el.tagName,className:typeof el.className==='string'?el.className:'',right:el.getBoundingClientRect().right,left:el.getBoundingClientRect().left})).filter(e=>e.right>innerWidth+1||e.left < -1).slice(0,15)}));assert.ok(overflow.width-overflow.viewport<=1,JSON.stringify(overflow));
   await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
   await page.keyboard.press('Tab');
   assert.ok(await page.getByRole('link',{name:'Skip to content'}).evaluate(el=>document.activeElement===el),'Skip link must receive keyboard focus');
   await page.keyboard.press('Enter');
   await page.waitForURL(/#main$/,{timeout:5000});
   assert.equal(await page.locator('.hero').evaluate(el=>getComputedStyle(el).display),'grid');
   await page.getByRole('link',{name:'Elephant Gateway home'}).click();
   await page.waitForURL(origin+'/',{timeout:5000});
   assert.deepEqual(errors,[]);assert.deepEqual(assets,[]);
   await page.screenshot({path:'test-results/'+name+'-marketing.png',fullPage:true,animations:'disabled',timeout:10000});
 }finally{page.off('pageerror',onError);page.off('response',onResponse);}
}
async function workspace(page,width,name){
 await page.goto(origin+'/workspace',{waitUntil:'domcontentloaded'});
 assert.equal(page.url(),origin+'/workspace');
 await visible(page.getByRole('heading',{name:'Compare answers'}));
 const policy=page.locator('.topbar .policy');
 assert.equal(await policy.textContent(),'No paid fallback');
 if(width>720)await visible(policy);
 await visible(page.getByRole('button',{name:'Open Elephant Gateway',exact:true}));
 assert.equal(await page.locator('#account-status').textContent(),'Local only');
 assert.equal(await page.getByRole('button',{name:/OpenRouter/}).count(),0);
 await visible(page.getByRole('heading',{name:'Results',exact:true}));
 await visible(page.locator('.workspace'));
 await page.getByRole('button',{name:'Account and privacy settings'}).click();
 const settings=page.getByRole('dialog',{name:'Account & privacy'});
 await visible(settings);
 await visible(settings.getByText(/Only exact free model routes are allowed\. No paid fallback\./));
 await settings.getByRole('button',{name:'Done',exact:true}).click();
 await settings.waitFor({state:'hidden',timeout:5000});
 await page.locator('#prompt').fill('Retired static hosted task');await page.locator('#search').click();
 await visible(page.getByRole('alert').filter({hasText:'Open Elephant Gateway to run approved models.'}));
 await page.screenshot({path:'test-results/'+name+'-workspace.png',animations:'disabled',timeout:10000});
 await page.locator('.taskbar label').filter({hasText:'Workflow'}).click();
 await visible(page.getByRole('heading',{name:'Build workflow'}));
 await visible(page.getByRole('heading',{name:'Execution overview'}));
 await visible(page.locator('#search'));
 await visible(page.locator('#routing-quick'));
 await page.locator('#settings-open').click();
 await page.locator('#workflow-preset').selectOption('implementation');
 await page.locator('#task-settings [data-close]').click();
 assert.equal(await page.locator('#workflow-preview .planned-stage').count(),4);
 assert.equal(await page.locator('.taskbar label').count(),7);
 assert.match(await page.locator('#workflow-preview .planned-stage').first().getAttribute('aria-label'),/^Configure stage 1: Draft · .+ · Independent stage · Auto$/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth<=1),'Workflow horizontal overflow');
 await page.screenshot({path:'test-results/'+name+'-workflow.png',animations:'disabled',timeout:10000});
}
try{
 const engines={chromium,webkit,firefox},requested=process.env.GATEWAY_QA_ENGINE;
 if(requested&&!Object.hasOwn(engines,requested))throw Error("Unknown browser engine");
 const selected=requested?[[requested,engines[requested]]]:[['chromium',chromium],['webkit',webkit]];
 const profiles=process.env.GATEWAY_EXTENDED_QA==='1'?[768,1024,1920]:[320,390,1280,1672];
 for(const [engineName,engine] of selected){
   console.log('Launching '+engineName);
   const browser=await engine.launch({timeout:10000});
   try{
     for(const width of profiles){
       const name=engineName+'-'+width;
       const context=await browser.newContext({viewport:{width,height:width===1672?941:width===1280?900:width===768?1024:width===1024?768:width===1920?1080:844},...(engineName==='firefox'?{}:{isMobile:width<720,hasTouch:width<=1024})});
       await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort('blockedbyclient'));
       const page=await context.newPage();page.setDefaultTimeout(7000);page.setDefaultNavigationTimeout(10000);
       try{
         for(const [suite,run] of [['marketing',()=>marketing(page,name)],['workspace',()=>workspace(page,width,name)]]){
           console.log('START '+name+' '+suite);
           try{await run();results.push({name,suite,status:'pass'});console.log('PASS '+name+' '+suite);}
           catch(err){failed=true;results.push({name,suite,status:'fail',error:String(err.stack||err)});console.error('FAIL '+name+' '+suite+' '+String(err.stack||err));}
           await writeFile('test-results/results.json',JSON.stringify(results,null,2));
         }
       }finally{await context.close();}
     }
   }finally{await browser.close();}
 }
}finally{server.closeAllConnections();await new Promise(ok=>server.close(ok));}
assert.equal(results.length,(process.env.GATEWAY_QA_ENGINE?1:2)*(process.env.GATEWAY_EXTENDED_QA==='1'?3:4)*2,'Every browser/viewport/suite combination must run');
assert.equal(failed,false,'Browser checks failed; see results.json');
