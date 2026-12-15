import { chromium, webkit, firefox } from "playwright";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdir} from "node:fs/promises";
const server=createServer(async(req,res)=>{
 try{const p=req.url.split("?")[0];const f=p==="/"?"index.html":p.slice(1);if(!["index.html","style.css","app.mjs","engine.mjs","orchestrator.mjs"].includes(f))throw Error("missing");
 res.setHeader("Content-Type",f.endsWith(".mjs")?"text/javascript":f.endsWith(".css")?"text/css":"text/html");
 res.end(await readFile(new URL("../site/fact-check/"+f,import.meta.url)));}catch{res.writeHead(404).end();}
});
await mkdir("design-qa",{recursive:true});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const url="http://127.0.0.1:"+server.address().port,origin="https://elephantgateway.com";
try{
 const engines={chromium,webkit,firefox},requested=process.env.GATEWAY_QA_ENGINE;
 if(requested&&!Object.hasOwn(engines,requested))throw Error("Unknown browser engine");
 const profiles=process.env.GATEWAY_EXTENDED_QA==="1"?[{width:768,height:1024},{width:1024,height:768},{width:1920,height:1080}]:[{width:1440,height:900},{width:1280,height:800},{width:390,height:844},{width:430,height:932},{width:320,height:568},{width:956,height:440},{width:667,height:375}];
 for(const engine of requested?[engines[requested]]:[chromium,webkit]){
  const browser=await engine.launch();
  try{
   for(const viewport of profiles){
    console.log("Workspace browser QA:",engine.name(),viewport.width,viewport.height);
    const page=await browser.newPage({viewport,...(process.env.GATEWAY_EXTENDED_QA==="1"&&engine!==firefox&&viewport.width<=1024?{hasTouch:true}: {})});
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    let signed=false,exchangeCount=0,inferenceCount=0;const unexpected=[];
    const freeRows=[1,2,3,4,5,6,7].map(n=>({provider:"openai",model:"model-"+n,status:"approved-not-live-tested",expires:Date.now()+600000,maxOutputTokens:512}));
    await page.route("**/*",async r=>{
     const u=new URL(r.request().url()),path=u.pathname;
     if(u.origin===url)return r.continue();
     if(u.origin!==origin){unexpected.push(u.origin);return r.abort();}
     if(path==="/api/gateway/session")return r.fulfill({status:signed?200:401,json:signed?{signedIn:true,issuer:"github",expires:Date.now()+3600000}:{error:"sign_in_required"}});
     if(path==="/api/gateway/health")return r.fulfill({json:{status:"available",identityConfigured:true}});
     if(path==="/api/gateway/login"){signed=true;exchangeCount++;return r.fulfill({contentType:"text/html",body:'<!doctype html><meta http-equiv="refresh" content="0;url=/"><title>Gateway fixture</title>'});}
     if(path==="/api/gateway/logout"){signed=false;return r.fulfill({json:{signedIn:false}});}
     if(path==="/api/gateway/native/models"){assert.equal(signed,true);return r.fulfill({json:{enabled:true,models:freeRows}});}
     if(path==="/api/gateway/native/account")return r.fulfill({json:{tier:"free",grant:"preview",billingEnabled:false,limitsEnabled:false,usage:null}});
     if(path==="/api/gateway/native/media")return r.fulfill({json:{enabled:false,models:[]}});
     if(path==="/api/gateway/native/workflow/capabilities")return r.fulfill({json:{enabled:false}});
     if(path==="/api/gateway/native/infer"){inferenceCount++;assert.equal(signed,true);const b=r.request().postDataJSON();assert.equal(b.consent,true);assert.equal(r.request().headers().authorization,undefined);return r.fulfill({json:{provider:b.provider,model:b.model,answer:"Fixture answer",status:"answered",receipt:{schema:"gateway.execution-receipt.v1",provider:b.provider,requestedModel:b.model,reportedModel:b.model,status:"answered",executionId:"aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",promptSha256:"a".repeat(64),outputSha256:"b".repeat(64),durationMs:31,usage:{input:7,output:3},finishedAt:"2026-12-02T00:00:00.000Z"}}});}
     if(path==="/api/gateway/catalog")return r.fulfill({headers:{"access-control-allow-origin":"*"},json:{schema:"model-gateway.independent-registry.v1",sources:[{provider:"hf-hub",status:"listed-not-inference-tested",models:[{id:"fixture/speech",executionAuthorized:false,tags:["automatic-speech-recognition"]},{id:"fixture/coding-pro",executionAuthorized:false,tags:["text-generation"]},{id:"fixture/image-pro",executionAuthorized:false,tags:["text-to-image"]}]},{provider:"hf-router",status:"listed-not-inference-tested",models:[]}]}});
     if(path==="/api/gateway/bug-report"){const data=r.request().postDataJSON();assert.equal(data.description,"Picker does not open");assert.ok(!JSON.stringify(data).includes("PRIVATE-PROMPT-FIXTURE"));return r.fulfill({status:201,json:{receipt:"bug_"+"a".repeat(43),status:"submitted"}});}
     if(path==="/favicon.ico")return r.fulfill({status:204,body:""});
     const name=path==="/"?"index.html":path.slice(1);if(!["index.html","style.css","app.mjs","engine.mjs","orchestrator.mjs","private-portfolio.mjs","private-portfolio-ui.mjs"].includes(name))return r.fulfill({status:404,body:"Not found"});
     return r.fulfill({contentType:name.endsWith(".mjs")?"text/javascript":name.endsWith(".css")?"text/css":"text/html",body:await readFile(new URL("../site/fact-check/"+name,import.meta.url))});
    });
    await page.addInitScript(()=>{Object.defineProperty(window,"LanguageModel",{configurable:true,writable:true,value:undefined});});
    await page.goto(origin+"/");
    await page.getByRole("button",{name:"Sign in to Elephant Gateway",exact:true}).waitFor();
    // Check the actual primary screen before scrolling or opening any menu.
    const assertWorkspace=async()=>{
     const state=await page.evaluate(()=>{
      const rail=document.querySelector(".task-rail"),rr=rail.getBoundingClientRect(),horizontalRail=rail.clientWidth>0&&rail.scrollWidth>rail.clientWidth+1;const flow=document.querySelector(".workspace").dataset.mode==="workflow"&&(innerWidth<=720||innerHeight<=740);
      const controls=[...document.querySelectorAll(".account-grid .account-choice,.taskbar label,#bug-open,#providers-open,#prompt,#pick-models,#settings-open,#hosted-consent,#search,#output-title,#export")].filter(el=>!el.hidden&&el.getClientRects().length).filter(el=>{if(!horizontalRail||!el.matches(".taskbar label"))return true;const b=el.getBoundingClientRect();return el.querySelector("input").checked||b.left>=rr.left-1&&b.right<=rr.right+1;});
      const inaccessible=controls.flatMap(el=>{if(flow)el.scrollIntoView({block:"center",inline:"nearest"});const b=el.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);const undersized=el.matches(".account-choice")&&(b.width<44||b.height<44);return b.x<0||b.y<0||b.right>innerWidth+1||b.bottom>innerHeight+1||undersized||!(hit===el||el.contains(hit))?[{id:el.id||el.textContent,rect:b.toJSON(),hit:hit?.id||hit?.className||hit?.tagName,undersized}]:[];});
      const composer=document.querySelector(".composer");const hiddenDescriptions=innerWidth<=720&&document.querySelector(".workspace").dataset.mode==="workflow"?[...composer.querySelectorAll(".stage-copy small:not(.stage-dependency)")].map(el=>({overflow:getComputedStyle(el).overflowY,whiteSpace:getComputedStyle(el).whiteSpace})):[];const cb=composer.getBoundingClientRect();const layoutDiagnostics=[composer,...composer.querySelectorAll("*")].filter(el=>el.getClientRects().length).map(el=>{const b=el.getBoundingClientRect(),s=getComputedStyle(el);return {element:el.id||el.className||el.tagName,top:Math.round(b.top-cb.top),bottom:Math.round(b.bottom-cb.top),height:Math.round(b.height),clientHeight:el.clientHeight,scrollHeight:el.scrollHeight,position:s.position,display:s.display,overflow:s.overflowY,cssHeight:s.height,minHeight:s.minHeight,maxHeight:s.maxHeight};}).filter(x=>x.bottom>cb.height+1||x.scrollHeight>x.clientHeight+1).slice(0,30);
      if(flow)window.scrollTo(0,0);return {flow,inaccessible,vertical:document.documentElement.scrollHeight-innerHeight,horizontal:document.documentElement.scrollWidth-innerWidth,composerOverflow:composer.scrollHeight-composer.clientHeight,composerHeight:composer.clientHeight,railParent:document.querySelector(".action-row").parentElement.className,railPosition:getComputedStyle(document.querySelector(".action-row")).position,layoutDiagnostics,hiddenDescriptions,scrollY};
     });
     if(state.inaccessible.length||state.horizontal>1||(!state.flow&&state.vertical>1)||state.composerOverflow>1){await page.screenshot({path:"design-qa/"+engine.name()+"-"+viewport.width+"-workspace-failure.png",animations:"disabled"});}
     assert.deepEqual(state.inaccessible,[],JSON.stringify({viewport,state}));assert.ok(state.hiddenDescriptions.every(x=>x.overflow==="hidden"&&x.whiteSpace==="nowrap"),JSON.stringify({viewport,state}));
     assert.ok((state.flow||state.vertical<=1)&&state.horizontal<=1&&state.composerOverflow<=1&&state.scrollY===0,JSON.stringify({viewport,state}));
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
    assert.ok([...layout.accountRows,...layout.modeRows].every(h=>h>=44&&h<=48),JSON.stringify(layout));assert.equal(layout.modeRows.length,7);
    assert.ok(layout.css.includes("?v=")&&layout.js.includes("?v="),"Release assets must be versioned");
    assert.match(layout.note,/One account/);
    const accounts=page.locator(".account-grid .account-choice");
    assert.equal(await accounts.count(),1);assert.equal(await page.locator("#free-catalog,#quick-model-picker").count(),0);
    for(const item of await accounts.all()){const b=await item.boundingBox();assert.ok(b&&b.height>=44&&b.width>=44);}
    assert.equal(await page.locator(".account-grid a").count(),0);
    assert.equal(await page.locator("#openrouter-login").count(),1);
    assert.equal(await page.locator("#account-status").textContent(),"Signed out");
    assert.equal(await page.locator("input[type=password],#gateway-login,#api-open,#api-picker,#chatgpt-login,#openrouter-manual").count(),0);
    await page.locator("#pick-models").click();assert.ok(await page.locator("#model-picker").isVisible());assert.equal(await page.locator("#model-filter").inputValue(),"");const catalog=page.locator("#private-portfolio");await catalog.locator("summary").filter({hasText:"20 preliminary on-device models"}).waitFor();assert.equal(await catalog.locator("[data-portfolio-list] li").count(),20);assert.equal(await catalog.locator("[data-open-install]").isVisible(),false);await catalog.locator("summary").click();assert.equal(await catalog.locator("[data-portfolio-list] li:visible").count(),20);await catalog.locator("summary").click();await page.locator("#done-models").click();
    assert.equal(await page.locator("input[type=password]").count(),0);
    for(const name of ["Fact check","Write code","Review code","Code handoff","Plan jobs","Workflow","Answers"]){const tab=page.locator(".taskbar label").filter({hasText:name});await tab.click();assert.ok(await tab.locator("input").isChecked());await assertWorkspace();if(name==="Workflow"&&[1440,390].includes(viewport.width)){assert.ok(!(await page.locator(".composer").innerText()).includes("Fixture"));await page.screenshot({path:"design-qa/"+engine.name()+"-"+viewport.width+"-signed-out-empty-workflow.png",animations:"disabled"});}if(viewport.width<=720){assert.equal(await page.locator(".action-row").evaluate(el=>el.parentElement.matches(".workspace")),name==="Workflow");assert.equal(await page.locator("#search").count(),1);assert.equal(await page.locator("#cancel").count(),1);}}
    const bug=page.locator("#bug-open");const bb=await bug.boundingBox();assert.ok(bb&&bb.width>=44&&bb.height>=44&&bb.x+bb.width<=viewport.width);
    await page.locator("#prompt").fill("PRIVATE-PROMPT-FIXTURE");
    await bug.click();assert.equal(await page.locator("#bug-diagnostics").isChecked(),false);assert.ok(await page.locator("#bug-download").isDisabled());
    await page.locator("#bug-description").fill("Picker does not open");
    let draft=await page.locator("#bug-preview").inputValue();assert.ok(draft.includes("Picker does not open"));assert.ok(!draft.includes("PRIVATE-PROMPT-FIXTURE"));assert.ok(draft.includes("Not included"));
    await page.locator("#bug-diagnostics").check();draft=await page.locator("#bug-preview").inputValue();assert.ok(draft.includes("Viewport:"));assert.ok(!draft.includes("PRIVATE-PROMPT-FIXTURE"));
    const issue=new URL(await page.locator("#bug-github").getAttribute("href"));assert.equal(issue.origin,"https://github.com");assert.equal(issue.pathname,"/jbmeadows26/Model-Gateway/issues/new");assert.equal(issue.searchParams.get("body"),draft);
    const downloadPromise=page.waitForEvent("download");await page.locator("#bug-download").click();const download=await downloadPromise;assert.equal(download.suggestedFilename(),"model-gateway-bug-report.txt");
    const submit=page.locator("#bug-submit");const sb=await submit.boundingBox();assert.ok(sb&&sb.y>=0&&sb.y+sb.height<=viewport.height+1);await submit.click();await page.getByText("Report submitted. Reference:",{exact:false}).waitFor();assert.ok(await submit.isDisabled());
    await page.locator("#bug-picker [data-close]").click();assert.equal(await page.locator("#prompt").inputValue(),"PRIVATE-PROMPT-FIXTURE");await page.locator("#prompt").fill("Test without provider");await page.locator("#search").click();await page.getByRole("alert").filter({hasText:"Sign in to Elephant Gateway"}).waitFor();
    // No provider account or hosted consent is needed for an installed local model.
    if([1280,1440,390].includes(viewport.width)){
     await page.evaluate(()=>{window.__localCalls={created:0,prompted:0,destroyed:0};window.LanguageModel={availability:async()=>"available",create:async()=>{window.__localCalls.created++;return {prompt:async(p)=>{window.__localCalls.prompted++;return "Local fixture: "+p;},destroy:()=>window.__localCalls.destroyed++};}};});
     await page.locator("#prompt").fill("Device-only answer");await page.locator("#search").click();
     await page.getByText("Local fixture: Device-only answer",{exact:true}).waitFor();
     assert.equal(exchangeCount,0);assert.equal(inferenceCount,0);
     assert.equal(await page.locator("#consent").isChecked(),false);
     assert.deepEqual(await page.evaluate(()=>window.__localCalls),{created:1,prompted:1,destroyed:1});
     assert.match(await page.locator("#progress").textContent(),/no hosted inference/);
     // A download must not start automatically; the existing opt-in is retained.
     await page.evaluate(()=>{window.LanguageModel.availability=async()=>"downloadable";});
     await page.locator("#prompt").fill("No implicit model download");await page.locator("#search").click();
     await page.getByRole("alert").filter({hasText:"model download"}).waitFor();
     await page.getByRole("button",{name:"Enable on-device AI"}).click();
     assert.equal(await page.locator("#specialist-prompt").inputValue(),"No implicit model download");
     assert.equal(await page.locator("#local-download").isChecked(),false);
     assert.ok(await page.locator("#local-download").isVisible());
     assert.ok(await page.locator("#local-run").isVisible());
     assert.equal(await page.evaluate(()=>window.__localCalls.created),1);
     assert.equal(inferenceCount,0);
     await page.locator("#provider-picker [data-close]").click();
     await page.evaluate(()=>{window.LanguageModel=undefined;});
    }
    await page.locator("#prompt").fill("");
    await page.getByRole("button",{name:"Sign in to Elephant Gateway",exact:true}).click();await page.getByRole("button",{name:"Sign out of Elephant Gateway",exact:true}).waitFor();assert.equal(exchangeCount,1);
    await page.locator("#pick-models").click();assert.ok(await page.locator("#model-picker").isVisible());await page.locator("#models input").first().waitFor();
    assert.equal(await page.locator("#models input").count(),7);
    assert.equal(await page.locator("#models .catalog-model").count(),7);
    assert.equal(await page.locator('#models [data-model^="registry::"]').count(),0,"Discovery-only entries must not appear in the operational picker");
    const coding=page.locator("#picker-collections [data-collection=coding]");assert.equal(await coding.isDisabled(),true);assert.match(await coding.getAttribute("aria-label"),/0 listed models/);assert.equal(await page.locator("#models input:checked").count(),0);
    await page.locator("#picker-collections [data-collection=compare]").click();assert.equal(await page.locator("#models .catalog-model:visible").count(),7);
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
    assert.equal(await page.locator("#account-connection-state").textContent(),"Connected");
    assert.equal(await page.locator("input[type=password]").count(),0);
    await page.locator("#provider-picker [data-close]").click();
    // A single Gateway session authorizes all approved models, no provider key.
    assert.equal(exchangeCount,1);
    assert.equal(await page.locator("#account-status").textContent(),"Signed in");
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
    const template={schema:"model-gateway.workflow-template.v1",workflow:{mode:"manual",kind:"answer",strategy:"balanced",maxAttempts:1,independentReview:true,steps:[{id:"s1",role:"answer",model:"native::openai::model-1",dependsOn:[]}]}};
    await page.locator("#workflow-import").setInputFiles({name:"workflow.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(template))});
    await page.locator("#workflow-template-status").filter({hasText:"Template loaded."}).waitFor({state:"visible"});
    assert.equal(await page.locator("#workflow-budget").inputValue(),"1");assert.equal(await page.locator("#workflow-independent").isChecked(),true);assert.equal(await page.locator("#consent").isChecked(),false);
    await page.locator("#workflow-kind").selectOption("answer");await page.locator("#workflow-mode").selectOption("manual");await page.locator("#workflow-stages select[aria-label='Stage 1 model']").selectOption("native::openai::model-1");await page.locator("#task-settings [data-close]").click();if(viewport.width===390&&viewport.height===844)assert.match(await page.locator("#mobile-execution-state").innerText(),/No workflow has been run/);await page.locator("#consent").check();await page.locator("#search").click();await page.getByText("workflow · review-required").waitFor();assert.match(await page.locator(".evidence-strip").textContent(),/Not executed/);assert.match(await page.locator(".evidence-strip").textContent(),/Not sent/);assert.ok((await page.locator("#results").textContent()).includes("Fixture answer"));assert.match(await page.locator("#results").textContent(),/1\/1 logical attempts/);assert.equal(exchangeCount,1);
    if((viewport.width===390&&viewport.height===844)||[1280,1440].includes(viewport.width)){
      const fixture={schema:"model-gateway.workflow-template.v1",workflow:{mode:"manual",kind:"engineering",strategy:"quality",maxAttempts:4,independentReview:true,steps:[{id:"s1",role:"develop",model:"native::openai::model-1",dependsOn:[]},{id:"s2",role:"review",model:"native::openai::model-2",dependsOn:["s1"]},{id:"s3",role:"test",model:"native::openai::model-3",dependsOn:["s1"]},{id:"s4",role:"consolidate",model:"native::openai::model-4",dependsOn:["s1","s2","s3"]}]}};
      await page.locator("#settings-open").click();
      await page.locator("#workflow-import").setInputFiles({name:"design-qa-fixture.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(fixture))});
      await page.locator("#workflow-template-status").filter({hasText:"Template loaded."}).waitFor();
      await page.locator("#task-settings [data-close]").click();
      await page.locator("#prompt").fill("Design QA fixture: review authentication and routing. All responses are test data.");
      assert.equal(await page.locator("#priority-quick").inputValue(),"quality");
      await page.locator("#priority-quick").selectOption("efficiency");assert.equal(await page.locator("#workflow-strategy").inputValue(),"efficiency");
      await page.locator("#priority-quick").selectOption("quality");
      const bounds=await page.locator("#workflow-preview").evaluate(el=>({visible:el.clientHeight,total:el.scrollHeight,items:[...el.children].map(c=>{const b=c.getBoundingClientRect(),r=el.getBoundingClientRect();return b.top>=r.top-1&&b.bottom<=r.bottom+1;})}));
      await page.screenshot({path:"design-qa/"+engine.name()+"-"+viewport.width+"-layout-diagnostic.png",animations:"disabled"});
      assert.ok(bounds.items.length===4&&bounds.items.every(Boolean),JSON.stringify({viewport,bounds}));
      await page.locator("#share-quick").check();assert.ok(await page.locator("#workflow-share").isChecked());
      await page.locator("#consent").check();await assertWorkspace();if(viewport.width===390){assert.equal(await page.locator(".workarea").evaluate(el=>getComputedStyle(el).display),"block");assert.equal(await page.locator(".action-row").evaluate(el=>getComputedStyle(el).position),"fixed");assert.equal(await page.locator(".action-row").evaluate(el=>el.parentElement.matches(".workspace")),true);const b=await page.locator("#search").boundingBox(),s=await page.locator(".mobile-execution").boundingBox();assert.ok(b&&s&&b.y>=0&&b.y+b.height<=viewport.height&&s.y>=0&&s.y+s.height<=viewport.height);assert.match(await page.locator("#mobile-execution-state").innerText(),/Draft not run · last run 1\/1/);assert.match(await page.locator("#run-state").innerText(),/Previous run/);assert.ok((await page.locator("#results").textContent()).includes("Fixture answer"));assert.ok(await page.locator("#export").isEnabled());}
      await page.screenshot({path:"design-qa/"+engine.name()+"-"+viewport.width+"-planned-fixture.png",animations:"disabled"});
      await page.locator("#search").click();await page.getByText("workflow · review-required").waitFor();
      assert.equal(await page.locator(".stage-result").count(),4);const response=page.locator("details.stage-response").first();assert.equal(await page.locator("details.stage-response").count(),4);await response.locator("summary").click();assert.ok(await response.evaluate(el=>el.open));assert.ok((await response.locator("pre").innerText()).length>0);await response.locator("summary").click();assert.ok(!(await response.evaluate(el=>el.open)));await page.evaluate(()=>{window.scrollTo(0,0);document.querySelector(".output-body").scrollTop=0;});assert.equal(await page.locator(".workflow-trace .trace-row").count(),6);assert.match(await page.locator(".workflow-trace").textContent(),/Not executed/);assert.equal(await page.locator("details.trace-row").count(),0);assert.equal(await page.locator(".trace-timeline .trace-attempt-primary").count(),4);assert.match(await page.locator(".trace-timeline .trace-attempts").first().innerText(),/Attempt 1/);assert.match(await page.locator(".metric-progress").innerText(),/Response coverage/);await page.evaluate(()=>window.scrollTo(0,0));assert.match(await page.locator(".workflow-trace").textContent(),/logical attempt/);assert.match(await page.locator(".workflow-trace").textContent(),/31 ms · server-recorded/);assert.match(await page.locator(".workflow-trace").textContent(),/Reported tokens: 7 in \/ 3 out/);
      assert.match(await page.locator(".run-metrics").textContent(),/4\/4/);
      const hierarchy=await page.locator("#results").evaluate(el=>{const cards=[...el.querySelectorAll(":scope > .stage-result")],trace=el.querySelector(":scope > .workflow-trace");return {ordered:cards.every(c=>c.getBoundingClientRect().bottom<=trace.getBoundingClientRect().top+1),allAttempts:trace.querySelectorAll(".trace-attempt-primary").length};});assert.ok(hierarchy.ordered,JSON.stringify(hierarchy));assert.equal(hierarchy.allAttempts,4);
      if(viewport.width>=1100){const button=await page.locator("#search").boundingBox(),composer=await page.locator(".composer").boundingBox();assert.ok(button.width>=composer.width*.9,JSON.stringify({button,composer}));}
      assert.ok(!(await page.locator("#share-quick").isChecked()));
      if(viewport.width===390){assert.match(await page.locator("#mobile-execution-state").innerText(),/4\/4 stages responded/);await page.locator(".mobile-execution").click();await page.locator(".run-metrics").scrollIntoViewIfNeeded();const summary=await page.locator(".run-metrics").evaluate(el=>{const b=el.getBoundingClientRect();return {visible:b.top>=-1&&b.bottom<=innerHeight+1,metric:b.toJSON()};});assert.ok(summary.visible,JSON.stringify({viewport,summary}));await page.evaluate(()=>window.scrollTo(0,0));}
      await page.screenshot({path:"design-qa/"+engine.name()+"-"+viewport.width+"-completed-fixture.png",animations:"disabled"});if(viewport.width<=720)await page.screenshot({path:"design-qa/"+engine.name()+"-"+viewport.width+"-completed-full-content-fixture.png",animations:"disabled",fullPage:true});
      // Record scrollable execution content separately; never crop the viewport screenshot.
      const evidence=await page.locator(".output-body").evaluate(el=>({clientHeight:el.clientHeight,scrollHeight:el.scrollHeight,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth}));
      assert.ok(evidence.scrollWidth<=evidence.clientWidth+1,JSON.stringify({viewport,evidence}));
      await page.locator(".workflow-trace").scrollIntoViewIfNeeded();await page.screenshot({path:"design-qa/"+engine.name()+"-"+viewport.width+"-evidence-viewport.png",animations:"disabled"});await page.locator(".output-body").evaluate(el=>el.scrollTop=el.scrollHeight);
      await page.screenshot({path:"design-qa/"+engine.name()+"-"+viewport.width+"-completed-results-bottom.png",animations:"disabled"});
      await page.locator(".output-body").evaluate(el=>el.scrollTop=0);
    }
    await page.getByRole("button",{name:"Sign out of Elephant Gateway",exact:true}).click();await page.getByRole("button",{name:"Sign in to Elephant Gateway",exact:true}).waitFor();
    await page.locator(".taskbar label").filter({hasText:"Code handoff"}).click();assert.equal(await page.locator("#pick-models").isVisible(),false);assert.equal(await page.locator("#search").textContent(),"Prepare JSON");await page.locator("#prompt").fill("const x = 1;");await page.locator("#search").click();await page.getByText("deliver · prepared-not-delivered").waitFor();assert.ok((await page.locator("#results").textContent()).includes("No external delivery"));
    await page.locator("#prompt").fill("");await page.locator("#search").click();assert.equal(await page.locator("#export").isDisabled(),true);assert.equal(await page.locator("#results").isVisible(),false);
    // The old static origin cannot run a hosted task or exchange a legacy callback.
    await page.goto(url+"/?code=retired-fixture&state=old");await page.getByRole("button",{name:"Open Elephant Gateway",exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.has("code"),false);
    await page.locator("#prompt").fill("Retired hosted path");await page.locator("#search").click();await page.getByRole("alert").filter({hasText:"Open Elephant Gateway to run approved models."}).waitFor();
    assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);await page.close();
    // Test-domain browser isolation: all production/network API calls fail this fixture.
    const stage=await browser.newPage({viewport});const external=[],stageErrors=[];const stageOrigin="https://elephant-gateway-testing.vercel.app";
    stage.on("pageerror",e=>stageErrors.push(e.message));
    try{
     await stage.addInitScript(()=>{Object.defineProperty(window,"LanguageModel",{configurable:true,writable:true,value:undefined});});
     await stage.route("**/*",async r=>{
      const u=new URL(r.request().url());if(u.origin!==stageOrigin||u.pathname.startsWith("/api/")){external.push(u.origin+u.pathname);return r.abort();}
      if(u.pathname==="/favicon.ico")return r.fulfill({status:204,body:""});
      const f=u.pathname==="/workspace"?"index.html":u.pathname.slice(1);
      if(!["index.html","style.css","app.mjs","engine.mjs","orchestrator.mjs"].includes(f))return r.fulfill({status:404,body:"missing"});
      return r.fulfill({contentType:f.endsWith(".mjs")?"text/javascript":f.endsWith(".css")?"text/css":"text/html",body:await readFile(new URL("../site/fact-check/"+f,import.meta.url))});
     });
     await stage.goto(stageOrigin+"/workspace");
     await stage.getByRole("button",{name:"Testing environment · hosted sign-in disabled"}).waitFor();assert.ok(await stage.locator("#openrouter-login").isDisabled());
     await stage.locator("#prompt").fill("Synthetic test task");await stage.locator("#search").click();await stage.getByRole("alert").filter({hasText:"Hosted inference is disabled"}).waitFor();
     await stage.locator("#bug-open").click();await stage.locator("#bug-description").fill("Synthetic staging bug");assert.ok(await stage.locator("#bug-submit").isDisabled());assert.equal(await stage.locator("#bug-github").getAttribute("aria-disabled"),"true");
     assert.deepEqual(external,[]);assert.deepEqual(stageErrors,[]);
    }finally{await stage.close();}
   }
  }finally{await browser.close();}
 }
}finally{server.close();}
