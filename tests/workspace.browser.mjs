import { chromium, webkit } from "playwright";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {createHash} from "node:crypto";
const server=createServer(async(req,res)=>{
 try{const p=req.url.split("?")[0];const f=p==="/"?"index.html":p.slice(1);if(!["index.html","style.css","app.mjs","engine.mjs","orchestrator.mjs"].includes(f))throw Error("missing");
 res.setHeader("Content-Type",f.endsWith(".mjs")?"text/javascript":f.endsWith(".css")?"text/css":"text/html");
 res.end(await readFile(new URL("../site/fact-check/"+f,import.meta.url)));}catch{res.writeHead(404).end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const url="http://127.0.0.1:"+server.address().port;
try{
 for(const engine of [chromium,webkit]){
  const browser=await engine.launch();
  try{
   for(const viewport of [{width:1280,height:800},{width:390,height:844},{width:430,height:932},{width:320,height:568},{width:956,height:440},{width:667,height:375}]){
    console.log("Workspace browser QA:",engine.name(),viewport.width,viewport.height);
    const page=await browser.newPage({viewport});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    const freeRows=[1,2,3,4,5,6,7].map(n=>({id:"test/model-"+n+":free",name:"Fixture "+n,pricing:{prompt:"0",completion:"0",request:"0"},architecture:{input_modalities:["text"],output_modalities:["text"]}}));
    const otherRows=[{id:"anthropic/coding-pro",name:"Coding Pro",pricing:{prompt:"0.000001",completion:"0.000002"},architecture:{input_modalities:["text"],output_modalities:["text"]}},{id:"google/image-pro",name:"Image Pro",pricing:{prompt:"0",completion:"0",image:"0.01"},architecture:{input_modalities:["text"],output_modalities:["image"]}}];
    await page.route(/^https:\/\/openrouter\.ai\/api\/v1\/models(?:\?.*)?$/,r=>r.fulfill({json:{data:new URL(r.request().url()).searchParams.get("output_modalities")==="all"?[...freeRows,...otherRows]:freeRows},headers:{"access-control-allow-origin":"*"}}));
    await page.route("https://model-gateway-two.vercel.app/api/gateway/catalog",r=>r.fulfill({headers:{"access-control-allow-origin":"*"},json:{schema:"model-gateway.independent-registry.v1",sources:[{provider:"hf-hub",status:"listed-not-inference-tested",models:[{id:"fixture/speech",executionAuthorized:false,tags:["automatic-speech-recognition"]}]},{provider:"hf-router",status:"listed-not-inference-tested",models:[]}]}}));
    await page.route("https://openrouter.ai/api/v1/key",async r=>{if(r.request().method()==="OPTIONS")return r.fulfill({status:204,headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"GET, OPTIONS"}});return r.fulfill({json:{data:{label:"fixture",is_free_tier:true}},headers:{"access-control-allow-origin":"*"}});});
    await page.route("https://openrouter.ai/api/v1/chat/completions",async r=>{
     if(r.request().method()==="OPTIONS")return r.fulfill({status:204,headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"}});
     const body=r.request().postDataJSON();if(body.messages[0].content==="Signed-in fixture")assert.equal(r.request().headers().authorization,"Bearer oauth-fixture-key");assert.equal(body.provider.max_price.prompt,0);assert.equal(body.provider.allow_fallbacks,false);
     return r.fulfill({json:{model:body.model,usage:{cost:0},choices:[{finish_reason:"stop",message:{content:"Fixture answer"}}]},headers:{"access-control-allow-origin":"*"}});
    });
    await page.route("https://model-gateway-two.vercel.app/api/gateway/bug-report",async r=>{const headers={"access-control-allow-origin":"*","access-control-allow-headers":"Content-Type","access-control-allow-methods":"POST, OPTIONS"};if(r.request().method()==="OPTIONS")return r.fulfill({status:204,headers});const data=r.request().postDataJSON();assert.equal(data.description,"Picker does not open");assert.ok(!JSON.stringify(data).includes("PRIVATE-PROMPT-FIXTURE"));return r.fulfill({status:201,headers,json:{receipt:"bug_"+"a".repeat(43),status:"submitted"}});});
    await page.goto(url);
    assert.ok((await page.locator("#progress").textContent()).includes("Connect"));
    // Check the actual primary screen before scrolling or opening any menu.
    const assertWorkspace=async()=>{
     const state=await page.evaluate(()=>{
      const controls=[...document.querySelectorAll(".account-grid .account-choice,.taskbar label,#bug-open,#providers-open,#prompt,#pick-models,#settings-open,#hosted-consent,#search,#output-title,#export")].filter(el=>!el.hidden&&el.getClientRects().length);
      const inaccessible=controls.filter(el=>{const b=el.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return b.x<0||b.y<0||b.right>innerWidth+1||b.bottom>innerHeight+1||!(hit===el||el.contains(hit));}).map(el=>({id:el.id||el.textContent,rect:el.getBoundingClientRect().toJSON()}));
      const composer=document.querySelector(".composer");
      return {inaccessible,vertical:document.documentElement.scrollHeight-innerHeight,horizontal:document.documentElement.scrollWidth-innerWidth,composerOverflow:composer.scrollHeight-composer.clientHeight,scrollY};
     });
     assert.deepEqual(state.inaccessible,[],JSON.stringify({viewport,state}));
     assert.ok(state.vertical<=1&&state.horizontal<=1&&state.composerOverflow<=1&&state.scrollY===0,JSON.stringify({viewport,state}));
    };
    await assertWorkspace();
    const layout=await page.evaluate(()=>({
      grid:getComputedStyle(document.querySelector(".account-grid")).display,
      accountRows:[...document.querySelectorAll(".account-grid button")].map(el=>el.getBoundingClientRect().height),
      modeRows:[...document.querySelectorAll(".taskbar label")].map(el=>el.getBoundingClientRect().height),
      css:document.querySelector('link[rel="stylesheet"]').getAttribute("href"),
      js:document.querySelector('script[type="module"]').getAttribute("src"),
      note:document.querySelector("#account-note").textContent
    }));
    assert.equal(layout.grid,"grid");
    assert.ok([...layout.accountRows,...layout.modeRows].every(h=>h>=44&&h<=48),JSON.stringify(layout));
    assert.ok(layout.css.includes("?v=")&&layout.js.includes("?v="),"Release assets must be versioned");
    assert.match(layout.note,/One account/);
    const accounts=page.locator(".account-grid .account-choice");
    assert.equal(await accounts.count(),1);assert.equal(await page.locator("#free-catalog,#quick-model-picker").count(),0);
    for(const item of await accounts.all()){const b=await item.boundingBox();assert.ok(b&&b.height>=44&&b.width>=44);}
    assert.equal(await page.locator(".account-grid a").count(),0);
    assert.equal(await page.locator("#openrouter-login").count(),1);
    assert.equal(await page.locator("#account-status").textContent(),"Signed out");
    assert.equal(await page.locator("input[type=password],#gateway-login,#api-open,#api-picker,#chatgpt-login,#openrouter-manual").count(),0);
    await page.locator("#pick-models").click();assert.ok(await page.locator("#model-picker").isVisible());assert.equal(await page.locator("#model-filter").inputValue(),"");await page.locator("#done-models").click();
    assert.equal(await page.locator("input[type=password]").count(),0);
    for(const name of ["Fact check","Write code","Review code","Code handoff","Plan jobs","Workflow","Answers"]){await page.locator(".taskbar label").filter({hasText:name}).click();await assertWorkspace();}
    const bug=page.locator("#bug-open");const bb=await bug.boundingBox();assert.ok(bb&&bb.width>=44&&bb.height>=44&&bb.x+bb.width<=viewport.width);
    await page.locator("#prompt").fill("PRIVATE-PROMPT-FIXTURE");
    await bug.click();assert.equal(await page.locator("#bug-diagnostics").isChecked(),false);assert.ok(await page.locator("#bug-download").isDisabled());
    await page.locator("#bug-description").fill("Picker does not open");
    let draft=await page.locator("#bug-preview").inputValue();assert.ok(draft.includes("Picker does not open"));assert.ok(!draft.includes("PRIVATE-PROMPT-FIXTURE"));assert.ok(draft.includes("Not included"));
    await page.locator("#bug-diagnostics").check();draft=await page.locator("#bug-preview").inputValue();assert.ok(draft.includes("Viewport:"));assert.ok(!draft.includes("PRIVATE-PROMPT-FIXTURE"));
    const issue=new URL(await page.locator("#bug-github").getAttribute("href"));assert.equal(issue.origin,"https://github.com");assert.equal(issue.pathname,"/jbmeadows26/Model-Gateway/issues/new");assert.equal(issue.searchParams.get("body"),draft);
    const downloadPromise=page.waitForEvent("download");await page.locator("#bug-download").click();const download=await downloadPromise;assert.equal(download.suggestedFilename(),"model-gateway-bug-report.txt");
    const submit=page.locator("#bug-submit");const sb=await submit.boundingBox();assert.ok(sb&&sb.y>=0&&sb.y+sb.height<=viewport.height+1);await submit.click();await page.getByText("Report submitted. Reference:",{exact:false}).waitFor();assert.ok(await submit.isDisabled());
    await page.locator("#bug-picker [data-close]").click();assert.equal(await page.locator("#prompt").inputValue(),"PRIVATE-PROMPT-FIXTURE");await page.locator("#prompt").fill("Test without provider");await page.locator("#search").click();await page.getByRole("alert").filter({hasText:"Sign in with OpenRouter once"}).waitFor();await page.locator("#prompt").fill("");
    await page.locator("#pick-models").click();assert.ok(await page.locator("#model-picker").isVisible());await page.locator("#models input").first().waitFor();
    assert.equal(await page.locator("#models input").count(),7);
    assert.equal(await page.locator("#models .catalog-model").count(),10);
    const independent=page.locator('#models [data-model="registry::hf-hub::fixture/speech"]');assert.equal(await independent.count(),1);assert.equal(await independent.locator("input").count(),0);assert.equal(await independent.locator("a").getAttribute("href"),"https://huggingface.co/fixture/speech");
    await page.locator("#picker-collections [data-collection=coding]").click();assert.equal(await page.locator("#models .catalog-model:visible").count(),1);assert.equal(await page.locator("#models input:checked").count(),0);
    assert.match(await page.locator("#models .catalog-model:visible").textContent(),/Paid/);
    assert.equal(await page.locator("#models .catalog-model:visible a").getAttribute("href"),"https://openrouter.ai/anthropic/coding-pro");
    await page.locator("#picker-collections [data-collection=compare]").click();assert.equal(await page.locator("#models .catalog-model:visible").count(),10);
    await page.locator("#access-filter").selectOption("free");assert.equal(await page.locator("#models .catalog-model:visible").count(),7);
    await page.locator("#access-filter").selectOption("all");assert.equal(await page.locator("#models input:checked").count(),0);
    const fits=await page.evaluate(()=>({height:document.documentElement.scrollHeight,width:document.documentElement.scrollWidth,viewH:innerHeight,viewW:innerWidth}));
    assert.ok(fits.height<=fits.viewH+1,JSON.stringify(fits));assert.ok(fits.width<=fits.viewW+1,JSON.stringify(fits));
    for(const id of ["model-filter","done-models"])assert.ok(await page.locator("#"+id).isVisible(),id);
    for(const label of await page.locator("#models label").all()){await label.scrollIntoViewIfNeeded();const b=await label.boundingBox();assert.ok(b&&b.height>=44);assert.ok(await label.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===el||el.contains(hit);}));}
    await page.locator("#model-filter").fill("model-2");assert.equal(await page.locator("#models label:visible").count(),1);
    await page.locator("#model-filter").fill("");for(let n=0;n<7;n++){const cb=page.locator("#models input").nth(n);await cb.scrollIntoViewIfNeeded();await cb.click();}
    assert.equal(await page.locator("#models input:checked").count(),6);
    await page.locator("#models input").nth(1).uncheck();assert.equal(await page.locator("#picker-count").textContent(),"5 of 6 selected");
    await page.locator("#done-models").click();
    await page.locator("#pick-models").click();assert.equal(await page.locator("#selected-tray .selected-model").count(),5);await page.locator("#selected-tray button").first().click();assert.equal(await page.locator("#selected-tray .selected-model").count(),4);await page.locator("#done-models").click();
    for(const id of ["prompt","pick-models","search","output-title"]){const b=await page.locator("#"+id).boundingBox();assert.ok(b&&b.y>=0&&b.y+b.height<=viewport.height+1,JSON.stringify({id,b,viewport}));}
    await page.locator(".taskbar label").filter({hasText:"Fact check"}).click();await page.locator("#settings-open").click();assert.ok(await page.locator("#review-settings").isVisible());await page.locator("#task-settings [data-close]").click();
    await page.locator("#prompt").fill("Updated evidence claim");assert.equal(await page.locator("#query").inputValue(),"Updated evidence claim");
    await page.locator(".taskbar label").filter({hasText:"Answers"}).click();assert.equal(await page.locator("#review-settings").isVisible(),false);
    await page.locator("#providers-open").click();
    assert.equal(await page.locator("#account-connection-state").textContent(),"Not connected");
    assert.equal(await page.locator("input[type=password]").count(),0);
    await page.locator("#provider-picker [data-close]").click();
    // One OAuth authorization is used for multiple modes and models.
    let expectedChallenge,exchangeCount=0;
    await page.route("https://openrouter.ai/auth?**",async route=>{
      const u=new URL(route.request().url()),callback=new URL(u.searchParams.get("callback_url"));
      assert.equal(u.searchParams.get("code_challenge_method"),"S256");assert.equal(u.searchParams.get("code_challenge").length,43);
      callback.searchParams.set("code","fixture-code");callback.searchParams.set("state",u.searchParams.get("state"));
      expectedChallenge=u.searchParams.get("code_challenge");
      // WebKit interception cannot fulfill a 302. A real top-level
      // navigation from a simulated provider document preserves the round trip.
      const target=callback.href.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;");
      await route.fulfill({status:200,contentType:"text/html",body:'<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url='+target+'"><title>Authorization fixture</title>'});
    });
    await page.route("https://openrouter.ai/api/v1/auth/keys",async route=>{
      if(route.request().method()==="OPTIONS")return route.fulfill({status:204,headers:{"access-control-allow-origin":"*","access-control-allow-headers":"*","access-control-allow-methods":"POST, OPTIONS"}});
      const body=route.request().postDataJSON();assert.equal(body.code,"fixture-code");assert.equal(body.code_verifier.length,43);assert.equal(body.code_challenge_method,"S256");assert.equal(createHash("sha256").update(body.code_verifier).digest("base64url"),expectedChallenge);exchangeCount++;
      return route.fulfill({json:{key:"oauth-fixture-key"},headers:{"access-control-allow-origin":"*"}});
    });
    await page.locator("#prompt").fill("");await page.locator("#openrouter-login").click();
    await page.getByRole("button",{name:"Disconnect OpenRouter",exact:true}).waitFor();
    assert.equal(exchangeCount,1);
    assert.equal(await page.locator("#account-status").textContent(),"Signed in");
    assert.equal(new URL(page.url()).searchParams.has("code"),false);
    assert.equal(await page.evaluate(()=>JSON.stringify({...sessionStorage,...localStorage}).includes("oauth-fixture-key")),false);
    await page.locator("#pick-models").click();assert.ok(await page.locator("#model-picker").isVisible());await page.locator("#models input").first().waitFor();assert.equal(await page.locator("#models input:checked").count(),4);for(let remaining=4;remaining>0;remaining--){await page.locator("#models input:checked").first().uncheck();assert.equal(await page.locator("#models input:checked").count(),remaining-1);}await page.locator("#done-models").click();
    await page.locator("#prompt").fill("Signed-in fixture");await page.locator("#consent").check();await page.locator("#search").click();
    await page.getByText("Independent answers",{exact:true}).waitFor();assert.ok((await page.locator("#results").textContent()).includes("Fixture answer"));
    assert.equal(await page.locator("#consent").isChecked(),false);assert.equal(await page.locator("#export").isEnabled(),true);
    await page.locator("#pick-models").click();assert.ok(await page.locator("#model-picker").isVisible());await page.locator("#models input").nth(1).check();await page.locator("#models input").nth(2).check();await page.locator("#done-models").click();
    await page.locator("#prompt").fill("Second task");await page.locator("#consent").check();await page.locator("#search").click();
    await page.getByText("Independent answers",{exact:true}).waitFor();assert.match(await page.locator("#results").textContent(),/2\/2 complete responses/);assert.equal(exchangeCount,1);
    await page.locator(".taskbar label").filter({hasText:"Workflow"}).click();assert.ok(await page.locator("#routing-quick").isVisible());await page.locator("#routing-quick").selectOption("manual");assert.equal(await page.locator("#workflow-mode").inputValue(),"manual");await page.locator("#settings-open").click();await page.locator("#workflow-preset").selectOption("implementation");assert.equal(await page.locator("#workflow-mode").inputValue(),"hybrid");assert.equal(await page.locator("#workflow-stages .workflow-stage").count(),4);assert.equal(await page.locator("#workflow-stages select[aria-label='Stage 4 responsibility']").inputValue(),"consolidate");assert.equal(await page.locator("#workflow-share").isChecked(),false);
    await page.locator("#workflow-stages select[aria-label='Stage 2 condition']").selectOption("s1:local-findings");
    await page.locator("#workflow-budget").selectOption("2");await page.locator("#workflow-independent").check();
    const template={schema:"model-gateway.workflow-template.v1",workflow:{mode:"manual",kind:"answer",strategy:"balanced",maxAttempts:1,independentReview:true,steps:[{id:"s1",role:"answer",model:"test/model-1:free",dependsOn:[]}]}};
    await page.locator("#workflow-import").setInputFiles({name:"workflow.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(template))});
    await page.waitForFunction(()=>document.getElementById("workflow-template-status").textContent.startsWith("Template loaded."));
    assert.equal(await page.locator("#workflow-budget").inputValue(),"1");assert.equal(await page.locator("#workflow-independent").isChecked(),true);assert.equal(await page.locator("#consent").isChecked(),false);
    await page.locator("#workflow-kind").selectOption("answer");await page.locator("#workflow-mode").selectOption("manual");await page.locator("#workflow-stages select[aria-label='Stage 1 model']").selectOption("test/model-1:free");await page.locator("#task-settings [data-close]").click();await page.locator("#consent").check();await page.locator("#search").click();await page.getByText("workflow · review-required").waitFor();assert.match(await page.locator(".evidence-strip").textContent(),/Not executed/);assert.match(await page.locator(".evidence-strip").textContent(),/Not sent/);assert.ok((await page.locator("#results").textContent()).includes("Fixture answer"));assert.match(await page.locator("#results").textContent(),/1\/1 logical attempts/);assert.equal(exchangeCount,1);
    await page.getByRole("button",{name:"Disconnect OpenRouter",exact:true}).click();await page.getByRole("button",{name:"Sign in to OpenRouter",exact:true}).waitFor();
    await page.locator(".taskbar label").filter({hasText:"Code handoff"}).click();assert.equal(await page.locator("#pick-models").isVisible(),false);assert.equal(await page.locator("#search").textContent(),"Prepare JSON");await page.locator("#prompt").fill("const x = 1;");await page.locator("#search").click();await page.getByText("deliver · prepared-not-delivered").waitFor();assert.ok((await page.locator("#results").textContent()).includes("No external delivery"));
    await page.locator("#prompt").fill("");await page.locator("#search").click();assert.equal(await page.locator("#export").isDisabled(),true);assert.equal(await page.locator("#results").isVisible(),false);
    assert.deepEqual(errors,[]);await page.close();
   }
  }finally{await browser.close();}
 }
}finally{server.close();}
