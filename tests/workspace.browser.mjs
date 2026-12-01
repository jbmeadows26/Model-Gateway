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
    await page.route("https://openrouter.ai/api/v1/models",r=>r.fulfill({json:{data:[1,2,3,4,5,6,7].map(n=>({id:"test/model-"+n+":free",name:"Fixture "+n,pricing:{prompt:"0",completion:"0",request:"0"},architecture:{input_modalities:["text"],output_modalities:["text"]}}))},headers:{"access-control-allow-origin":"*"}}));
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
    assert.match(layout.note,/not provider account sign-in/);
    const accounts=page.locator(".account-grid .account-choice");
    assert.equal(await accounts.count(),4);
    for(const item of await accounts.all()){const b=await item.boundingBox();assert.ok(b&&b.height>=44&&b.width>=44);}
    assert.equal(await page.locator(".account-grid a").count(),0);
    assert.equal(await page.locator("#oauth-title").textContent(),"Account sign-in");
    assert.equal(await page.locator("#api-title").textContent(),"API & other access");
    const before=page.url();
    await page.locator("#api-open").click();
    assert.equal(await page.locator("#api-picker .api-provider").count(),8);
    for(const name of ["OpenAI / ChatGPT","Anthropic / Claude","Google / Gemini","DeepSeek","xAI / Grok","GitHub Copilot","Groq","AIHubMix"])assert.equal(await page.locator("#api-picker .api-provider strong").filter({hasText:name}).count(),1,name);
    await page.locator("#groq-access").click();assert.match(await page.locator("#direct-status").textContent(),/hosted Gateway/);assert.equal(await page.locator("#direct-key").isVisible(),false);
    await page.locator("#api-picker [data-close]").click();
    assert.equal(page.url(),before);
    await page.locator("#free-catalog").click();assert.ok(await page.locator("#model-picker").isVisible());assert.equal(await page.locator("#model-filter").inputValue(),"");await page.locator("#done-models").click();
    assert.equal(await page.locator("#key").isVisible(),false);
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
    await page.locator("#bug-picker [data-close]").click();assert.equal(await page.locator("#prompt").inputValue(),"PRIVATE-PROMPT-FIXTURE");await page.locator("#prompt").fill("Test without provider");await page.locator("#search").click();await page.getByRole("alert").filter({hasText:"GitHub sign-in alone"}).waitFor();await page.locator("#prompt").fill("");
    await page.locator("#pick-models").click();await page.locator("#models input").first().waitFor();
    assert.equal(await page.locator("#models input").count(),7);
    const fits=await page.evaluate(()=>({height:document.documentElement.scrollHeight,width:document.documentElement.scrollWidth,viewH:innerHeight,viewW:innerWidth}));
    assert.ok(fits.height<=fits.viewH+1,JSON.stringify(fits));assert.ok(fits.width<=fits.viewW+1,JSON.stringify(fits));
    for(const id of ["model-filter","done-models"])assert.ok(await page.locator("#"+id).isVisible(),id);
    for(const label of await page.locator("#models label").all()){await label.scrollIntoViewIfNeeded();const b=await label.boundingBox();assert.ok(b&&b.height>=44);assert.ok(await label.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return hit===el||el.contains(hit);}));}
    await page.locator("#model-filter").fill("model-2");assert.equal(await page.locator("#models label:visible").count(),1);
    await page.locator("#model-filter").fill("");for(let n=0;n<7;n++){const cb=page.locator("#models input").nth(n);await cb.scrollIntoViewIfNeeded();await cb.click();}
    assert.equal(await page.locator("#models input:checked").count(),6);
    await page.locator("#models input").nth(1).uncheck();assert.equal(await page.locator("#picker-count").textContent(),"5 of 6 selected");
    await page.locator("#done-models").click();
    for(const id of ["prompt","pick-models","search","output-title"]){const b=await page.locator("#"+id).boundingBox();assert.ok(b&&b.y>=0&&b.y+b.height<=viewport.height+1,JSON.stringify({id,b,viewport}));}
    await page.locator(".taskbar label").filter({hasText:"Fact check"}).click();await page.locator("#settings-open").click();assert.ok(await page.locator("#review-settings").isVisible());await page.locator("#task-settings [data-close]").click();
    await page.locator("#prompt").fill("Updated evidence claim");assert.equal(await page.locator("#query").inputValue(),"Updated evidence claim");
    await page.locator(".taskbar label").filter({hasText:"Answers"}).click();assert.equal(await page.locator("#review-settings").isVisible(),false);
    await page.locator("#providers-open").click();assert.equal(await page.locator("#account-connection-state").textContent(),"Not connected");assert.ok(await page.locator("#settings-openrouter-login").isVisible());assert.equal(await page.locator("#openrouter-manual").isVisible(),false);await page.locator("#manual-access summary").click();assert.equal(await page.locator("#groq-key").isVisible(),false);assert.equal(await page.locator("#gemini-key").isVisible(),false);assert.equal(await page.locator(".account-grid button").filter({hasText:"DeepSeek"}).count(),0);assert.equal(await page.locator("#key").isVisible(),false);await page.locator("#openrouter-manual").click();await page.locator("#key").fill("fixture-only");await page.locator("#provider-picker [data-close]").click();await page.locator("#prompt").fill("Test question");
    await page.locator("#consent").check();await page.locator("#search").click();
    await page.locator("#results").waitFor();assert.ok((await page.locator("#results").textContent()).includes("Fixture answer"));
    assert.equal(await page.locator("#key").inputValue(),"");assert.equal(await page.locator("#consent").isChecked(),false);assert.equal(await page.locator("#export").isEnabled(),true);
    await page.locator(".taskbar label").filter({hasText:"Workflow"}).click();assert.ok(await page.locator("#routing-quick").isVisible());await page.locator("#routing-quick").selectOption("manual");assert.equal(await page.locator("#workflow-mode").inputValue(),"manual");await page.locator("#settings-open").click();await page.locator("#workflow-stages select[aria-label='Stage 1 model']").selectOption("test/model-1:free");await page.locator("#task-settings [data-close]").click();await page.locator("#providers-open").click();await page.locator("#key").fill("fixture-only");await page.locator("#key").blur();await page.locator("#provider-picker [data-close]").click();await page.locator("#search").waitFor({state:"visible"});await page.locator("#consent").check();assert.ok(await page.locator("#consent").isChecked());await page.locator("#search").click();await page.getByText("workflow · review-required").waitFor();assert.match(await page.locator(".evidence-strip").textContent(),/Not executed/);assert.match(await page.locator(".evidence-strip").textContent(),/Not sent/);assert.ok((await page.locator("#results").textContent()).includes("Fixture answer"));await page.locator(".taskbar label").filter({hasText:"Code handoff"}).click();assert.equal(await page.locator("#pick-models").isVisible(),false);assert.equal(await page.locator("#search").textContent(),"Prepare JSON");await page.locator("#prompt").fill("const x = 1;");await page.locator("#search").click();await page.getByText("deliver · prepared-not-delivered").waitFor();assert.ok((await page.locator("#results").textContent()).includes("No external delivery"));assert.deepEqual(errors,[]);
    // An invalid new task must not expose the previous export.
    await page.locator("#prompt").fill("");await page.locator("#search").click();assert.equal(await page.locator("#export").isDisabled(),true);assert.equal(await page.locator("#results").isVisible(),false);
    // Exercise the redirect and code exchange without real credentials or provider spend.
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
    await page.locator("#prompt").fill("");await page.locator("#providers-open").click();await page.locator("#settings-openrouter-login").click();
    await page.getByRole("button",{name:"Disconnect OpenRouter",exact:true}).waitFor();assert.equal(exchangeCount,1);await page.locator("#providers-open").click();assert.equal(await page.locator("#account-connection-state").textContent(),"Connected");assert.equal(await page.locator("#manual-access").isVisible(),false);await page.locator("#provider-picker [data-close]").click();
    assert.equal(new URL(page.url()).searchParams.has("code"),false);
    assert.equal(await page.evaluate(()=>JSON.stringify({...sessionStorage,...localStorage}).includes("oauth-fixture-key")),false);
    assert.equal(await page.locator("#key").isVisible(),false);
    await page.locator("#pick-models").click();await page.locator("#models input").first().waitFor();for(const cb of await page.locator("#models input:checked").all())await cb.uncheck();await page.locator("#done-models").click();await page.locator("#prompt").fill("Signed-in fixture");await page.locator("#consent").check();await page.locator("#search").click();await page.getByText("Independent answers",{exact:true}).waitFor();assert.ok((await page.locator("#results").textContent()).includes("Fixture answer"));
    await page.getByRole("button",{name:"Disconnect OpenRouter",exact:true}).click();
    await page.getByRole("button",{name:"Sign in to OpenRouter",exact:true}).waitFor();
    // Recovery uses a one-time authorization code and the same PKCE/key verification.
    await page.locator("#providers-open").click();
    await page.locator("#code-recovery summary").click();await page.locator("#prepare-code").click();await page.locator("#code-provider").waitFor();
    const recoveryUrl=new URL(await page.locator("#code-provider").getAttribute("href"));
    assert.equal(recoveryUrl.origin,"https://openrouter.ai");assert.equal(recoveryUrl.searchParams.has("callback_url"),false);expectedChallenge=recoveryUrl.searchParams.get("code_challenge");
    await page.locator("#auth-code").fill("fixture-code");await page.locator("#exchange-code").click();
    await page.getByRole("button",{name:"Disconnect OpenRouter",exact:true}).waitFor();assert.equal(exchangeCount,2);
    assert.equal(await page.locator("#auth-code").inputValue(),"");
    await page.getByRole("button",{name:"Disconnect OpenRouter",exact:true}).click();
    await page.getByRole("button",{name:"Sign in to OpenRouter",exact:true}).waitFor();
    assert.deepEqual(errors,[]);await page.close();
   }
  }finally{await browser.close();}
 }
}finally{server.close();}
