import {chromium,webkit} from "playwright";
import {writeFile,mkdir} from "node:fs/promises";
import assert from "node:assert/strict";
const base="https://jbmeadows26.github.io/Model-Gateway/",records=[];
await mkdir("production-smoke",{recursive:true});
for(const engine of [chromium,webkit]){
 const browser=await engine.launch();
 try{
  for(const viewport of [{width:390,height:844},{width:430,height:932},{width:1280,height:800}]){
   const page=await browser.newPage({viewport});
   let errors=0;
   page.on("pageerror",()=>errors++);
   // Retired static origin: public independent discovery and local tools only.
   const response=await page.goto(base,{waitUntil:"domcontentloaded"});
   assert.equal(response.status(),200);
   for(let visit=0;visit<2;visit++){
    if(visit)await page.reload({waitUntil:"domcontentloaded"});
    await page.getByRole("button",{name:"Open Elephant Gateway",exact:true}).waitFor();
    const layout=await page.evaluate(()=>{
     const rail=document.querySelector(".task-rail"),rr=rail.getBoundingClientRect(),scrollRail=rail.clientWidth>0&&rail.scrollWidth>rail.clientWidth+1;const targets=[...document.querySelectorAll(".account-grid button,.taskbar label,#prompt,#search,#output-title")].filter(e=>e.getClientRects().length).filter(e=>{if(!scrollRail||!e.matches(".taskbar label"))return true;const b=e.getBoundingClientRect();return e.querySelector("input").checked||b.left>=rr.left-1&&b.right<=rr.right+1;});
     return {overflow:document.documentElement.scrollHeight-innerHeight,wide:document.documentElement.scrollWidth-innerWidth,clipped:targets.filter(e=>{const r=e.getBoundingClientRect();return r.top<0||r.bottom>innerHeight+1||r.left<0||r.right>innerWidth+1;}).length};
    });
    assert.ok(layout.overflow<=1&&layout.wide<=1&&!layout.clipped,JSON.stringify(layout));
    await page.screenshot({path:"production-smoke/"+engine.name()+"-"+viewport.width+"-"+visit+".png"});
    assert.equal(await page.locator("#openrouter-login").count(),1);
    assert.equal(await page.locator("input[type=password],#gateway-login,#api-open,#api-picker,#chatgpt-login").count(),0);
    await page.locator("#providers-open").click();
    assert.equal(await page.locator("#provider-picker-title").textContent(),"Account & privacy");
    assert.equal(await page.locator("#account-connection-state").textContent(),"Not connected");
    await page.screenshot({path:"production-smoke/"+engine.name()+"-"+viewport.width+"-"+visit+"-accounts.png"});
    await page.locator("#provider-picker [data-close]").click();
    await page.locator("#bug-open").click();await page.locator("#bug-description").fill("Production UI smoke — not submitted");const submit=page.locator("#bug-submit");assert.ok(await submit.isEnabled());const sb=await submit.boundingBox();assert.ok(sb&&sb.y>=0&&sb.y+sb.height<=viewport.height+1);await page.locator("#bug-picker [data-close]").click();
    await page.locator("#prompt").fill("Production preflight — not sent");await page.locator("#search").click();await page.getByRole("alert").filter({hasText:"Open Elephant Gateway to run approved models."}).waitFor();
    assert.equal(errors,0);
    records.push({engine:engine.name(),viewport,visit:visit?"returning":"fresh",layout,pageErrors:errors,passed:true});
   }
   await page.close();
  }
 }finally{await browser.close();}
}
await writeFile("production-smoke/report.json",JSON.stringify({commit:process.env.GITHUB_SHA,at:new Date().toISOString(),scope:"Production browser engine smoke; not real iOS hardware or provider login",records},null,2)+"\n");
