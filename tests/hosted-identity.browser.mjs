import {chromium,webkit,firefox} from "playwright";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
const origins=["https://elephantgateway.com","https://model-gateway-two.vercel.app"];
const model="native::openai::fixture-model";
const engines={chromium,webkit,firefox},requested=process.env.GATEWAY_QA_ENGINE;
if(requested&&!Object.hasOwn(engines,requested))throw Error("Unknown browser engine");
const profiles=process.env.GATEWAY_EXTENDED_QA==="1"?[{width:768,height:1024},{width:1024,height:768},{width:430,height:932}]:[{width:390,height:844},{width:1280,height:800}];
for(const origin of origins)for(const engine of requested?[engines[requested]]:[chromium,webkit]){
 const browser=await engine.launch();
 try{
  for(const viewport of profiles){
   console.log("Hosted identity browser QA:",origin,engine.name(),viewport.width,viewport.height);
   const page=await browser.newPage({viewport,...(process.env.GATEWAY_EXTENDED_QA==="1"&&engine!==firefox?{hasTouch:true}:{})});let signed=false,loginCount=0,inferences=0,mediaEnabled=false,mediaCalls=0,unexpected=[],saved=null,savedDispatches=0;const errors=[];
   await page.addInitScript(()=>{globalThis.__qaLocalAvailable=false;Object.defineProperty(globalThis,"LanguageModel",{configurable:true,value:{availability:async()=>globalThis.__qaLocalAvailable?"available":"unavailable",create:async()=>{if(!globalThis.__qaLocalAvailable)throw Error("Local model not available");return {prompt:async p=>"Local fixture: "+p,destroy(){}};}}});});
   page.on("pageerror",e=>errors.push(e.message));
   await page.route("**/*",async r=>{
    const u=new URL(r.request().url()),path=u.pathname;
    if(u.origin!==origin){unexpected.push(u.origin);return r.abort();}
    if(path==="/api/gateway/session")return r.fulfill({status:signed?200:401,json:signed?{signedIn:true,issuer:"github",expires:Date.now()+3600000}:{error:"sign_in_required"}});
    if(path==="/api/gateway/health")return r.fulfill({json:{status:"available",identityConfigured:true}});
    if(path==="/api/gateway/login"){signed=true;loginCount++;return r.fulfill({contentType:"text/html",body:'<!doctype html><meta http-equiv="refresh" content="0;url=/workspace"><title>Identity fixture</title>'});}
    if(path==="/api/gateway/logout"){assert.equal(r.request().method(),"POST");signed=false;return r.fulfill({json:{signedIn:false}});}
    if(path==="/api/gateway/catalog")return r.fulfill({json:{schema:"model-gateway.independent-registry.v1",sources:[{provider:"hf-hub",status:"listed-not-inference-tested",models:[{id:"fixture/vision",executionAuthorized:false,tags:["image-text-to-text"]}]},{provider:"hf-router",status:"listed-not-inference-tested",models:[]}]}});
    if(path==="/api/gateway/native/development/gemini"){assert.equal(signed,true);if(r.request().method()==="GET")return r.fulfill({json:{enabled:true,available:true,status:"ready",model:"gemini-4-hydrogen"}});assert.deepEqual(r.request().postDataJSON(),{adultUSDeveloper:true,confirmFreeProject:true,consent:true});return r.fulfill({json:{enabled:true,available:false,status:"fixture-passed",accountCostVerified:false}});}
    if(path==="/api/gateway/native/account"){assert.equal(signed,true);return r.fulfill({json:{tier:"free",grant:"preview",billingEnabled:false,limitsEnabled:false,usage:null}});}
    if(path==="/api/gateway/native/models"){assert.equal(signed,true);return r.fulfill({json:{enabled:true,models:[{provider:"openai",model:"fixture-model",status:"approved-not-live-tested",expires:Date.now()+600000,maxOutputTokens:512},...(mediaEnabled?[{provider:"gemini",model:"media-fixture",status:"approved-not-live-tested",expires:Date.now()+600000,maxOutputTokens:512,attachmentMimeTypes:["image/png"]}]:[])]}});}
    if(path.startsWith("/api/gateway/native/project/")){
     assert.equal(signed,true);const id="a".repeat(32),action=path.split("/").at(-1);
     if(action==="list")return r.fulfill({json:{enabled:true,projects:[{id,role:"viewer",expires:Date.now()+60000}]}});
     assert.equal(action,"read");assert.equal(r.request().postDataJSON().id,id);
     return r.fulfill({json:{schema:"gateway.collaborative-project.v1",id,role:"viewer",revision:1,entries:[{id:"ref",kind:"reference",sourceRef:"fixture",text:"Shared project fixture note"}],deleted:false,modelSharingAuthorized:false}});
    }
    if(path.startsWith("/api/gateway/native/workflow/")){
     assert.equal(signed,true);const action=path.split("/").at(-1);
     if(action==="capabilities")return r.fulfill({json:{enabled:true,manualOnly:true,retentionHours:24}});
     const data=r.request().postDataJSON();
     if(action==="start"){assert.equal(data.persistConsent,true);assert.equal(data.consent,true);assert.equal(data.workflow.steps[0].model,model);assert.equal(data.workflow.mode,"manual");saved={schema:"gateway.hosted-workflow.v1",id:data.id,revision:1,expires:Date.now()+86400000,status:"awaiting-approval",task:data.task,workflow:data.workflow,stages:[],dispatchAttempts:0,nextStage:"s1",validation:"not-executed",delivery:"not-sent"};}
     else{assert.equal(data.id,saved.id);if(action==="advance"){assert.equal(data.revision,saved.revision);assert.equal(data.stageId,"s1");assert.equal(data.approve,true);savedDispatches++;saved={...saved,revision:3,status:"blocked",nextStage:null,retryStage:"s1",dispatchAttempts:1,stages:[{id:"s1",retryable:true,status:"blocked-provider"}]};}
      if(action==="retry"){assert.equal(data.revision,saved.revision);assert.equal(data.stageId,"s1");assert.equal(data.approve,true);savedDispatches++;saved={...saved,revision:5,status:"review-required",retryStage:null,dispatchAttempts:2,retryHistory:saved.stages,stages:[{id:"s1",answer:"Saved workflow fixture answer",receipt:{schema:"gateway.execution-receipt.v1"}}]};}
      if(action==="delete"){saved=null;return r.fulfill({json:{deleted:true,id:data.id}});}}
     return r.fulfill({json:saved});
    }
    if(path==="/api/gateway/native/infer"){assert.equal(signed,true);const data=r.request().postDataJSON();if(data.model==="media-fixture"){assert.equal(mediaEnabled,true);assert.equal(data.provider,"gemini");assert.equal(data.consent,true);assert.equal(data.attachment.mimeType,"image/png");mediaCalls++;return r.fulfill({json:{provider:"gemini",model:"media-fixture",answer:"Media fixture answer",status:"answered"}});}assert.equal(data.model,"fixture-model");assert.equal(data.consent,true);assert.equal(r.request().headers().authorization,undefined);inferences++;return r.fulfill({json:{provider:"openai",model:"fixture-model",answer:"Native fixture answer",status:"answered"}});}
    if(path==="/favicon.ico")return r.fulfill({status:204,body:""});
    const name=path==="/workspace"?"index.html":path.slice(1);
    if(!["index.html","style.css","app.mjs","engine.mjs","orchestrator.mjs"].includes(name))return r.fulfill({status:404,body:"Not found"});
    return r.fulfill({contentType:name.endsWith(".mjs")?"text/javascript":name.endsWith(".css")?"text/css":"text/html",body:await readFile(new URL("../site/fact-check/"+name,import.meta.url))});
   });
   await page.goto(origin+"/workspace");
   const login=page.getByRole("button",{name:"Sign in to Elephant Gateway",exact:true});await login.waitFor();
   // Explicitly test a signed-out hosted request with no installed local model.
   await page.locator("#prompt").fill("No session");await page.locator("#search").click();await page.getByRole("alert").filter({hasText:"Sign in to Elephant Gateway"}).waitFor();assert.equal(inferences,0);assert.equal(loginCount,0);
   // A local-only answer must NOT require a hosted session or send inference.
   await page.evaluate(()=>{globalThis.__qaLocalAvailable=true;});await page.locator("#prompt").fill("Private local answer");await page.locator("#search").click();await page.getByText("Local fixture: Private local answer",{exact:true}).first().waitFor();assert.equal(inferences,0);assert.equal(loginCount,0);await login.waitFor();await page.evaluate(()=>{globalThis.__qaLocalAvailable=false;});
   await page.locator("#prompt").fill("");await login.click();
   await page.getByRole("button",{name:"Sign out of Elephant Gateway",exact:true}).waitFor();
   await page.locator("#pick-models").click();const choice=page.locator('#models input[value="'+model+'"]');await choice.waitFor();await choice.check();await page.locator("#done-models").click();
   assert.equal(await page.locator("input[type=password]").count(),0);
   await page.locator("#prompt").fill("First request");await page.locator("#consent").check();await page.locator("#search").click();await page.getByText("Native fixture answer",{exact:true}).first().waitFor();
   await page.reload();await page.getByRole("button",{name:"Sign out of Elephant Gateway",exact:true}).waitFor();
   await page.locator("#pick-models").click();await page.locator('#models input[value="'+model+'"]').waitFor();await page.locator("#done-models").click();
   await page.locator("#prompt").fill("Second request");await page.locator("#consent").check();await page.locator("#search").click();await page.getByText("Native fixture answer",{exact:true}).first().waitFor();
   assert.equal(loginCount,1);assert.equal(inferences,2);
   await page.locator("#providers-open").click();await page.locator("#gemini-check").click();await page.getByText("Ready for one fixed test.",{exact:true}).waitFor();assert.equal(await page.locator("#gemini-run").isDisabled(),true);await page.locator("#gemini-consent").check();await page.locator("#gemini-run").click();await page.getByText("Test: fixture-passed. Billing not independently verified. No automatic retry.",{exact:true}).waitFor();assert.equal(await page.locator("#gemini-run").isDisabled(),true);assert.equal(await page.locator("#project-list").isEnabled(),true);assert.equal(await page.locator("#project-read").isEnabled(),false);await page.locator("#project-list").click();
   await page.locator("#project-select option[value='"+ "a".repeat(32) +"']").waitFor({state:"attached"});
   await page.locator("#project-select").selectOption("a".repeat(32));await page.locator("#project-read").click();
   await page.locator("#project-result").filter({hasText:"Shared project fixture note"}).waitFor({state:"visible"});
   assert.equal(await page.locator("#project-editor").isVisible(),false);assert.equal(await page.locator("#project-delete").isVisible(),false);
   await page.locator("#provider-picker [data-close]").click();assert.equal(await page.locator("#project-result").textContent(),"");assert.equal(inferences,2);
   await page.locator("#providers-open").click();assert.equal(await page.locator("#project-list").isEnabled(),true);assert.equal(await page.locator("#project-read").isEnabled(),false);await page.locator("#provider-picker [data-close]").click();
   await page.locator(".taskbar label").filter({hasText:"Workflow"}).click();
   await page.locator("#prompt").fill("Saved workflow fixture");await page.locator("#consent").check();
   await page.locator("#settings-open").click();await page.locator("#workflow-mode").selectOption("manual");
   await page.locator("#workflow-stages select[aria-label='Stage 1 model']").selectOption(model);
   await page.locator("#durable-start").waitFor({state:"visible"});await page.locator("#durable-consent").check();await page.locator("#durable-start").click();
   await page.locator("#durable-message").filter({hasText:"awaiting-approval"}).waitFor({state:"visible",timeout:15000});
   const savedId=await page.locator("#durable-id").inputValue();assert.match(savedId,/^[a-f0-9]{32}$/);assert.equal(savedDispatches,0);
   await page.reload();await page.getByRole("button",{name:"Sign out of Elephant Gateway",exact:true}).waitFor();
   await page.locator(".taskbar label").filter({hasText:"Workflow"}).click();await page.locator("#settings-open").click();
   await page.locator("#durable-id").fill(savedId);await page.locator("#durable-status").click();
   await page.locator("#durable-message").filter({hasText:"awaiting-approval"}).waitFor({state:"visible",timeout:15000});
   page.once("dialog",d=>d.accept());await page.locator("#durable-advance").click();
   await page.locator("#durable-message").filter({hasText:"Safe retry available for s1"}).waitFor({state:"visible",timeout:15000});assert.equal(savedDispatches,1);assert.equal(await page.locator("#durable-advance").innerText(),"Retry stage s1");page.once("dialog",d=>d.accept());await page.locator("#durable-advance").click();await page.locator("#durable-result").filter({hasText:"Saved workflow fixture answer"}).waitFor({state:"visible",timeout:15000});assert.equal(savedDispatches,2);assert.match(await page.locator("#durable-message").innerText(),/1 recorded provider receipts/);
   page.once("dialog",d=>d.accept());await page.locator("#durable-delete").click();
   await page.locator("#durable-message").filter({hasText:/^Saved run deleted\.$/}).waitFor({state:"visible",timeout:15000});assert.equal(saved,null);
   await page.locator("#task-settings [data-close]").click();
   mediaEnabled=true;await page.reload();await page.getByRole("button",{name:"Sign out of Elephant Gateway",exact:true}).waitFor();
   await page.locator("#providers-open").click();if(!(await page.locator("#provider-picker details").getAttribute("open"))&&!(await page.locator("#provider-picker details").evaluate(el=>el.open)))await page.getByText("Specialist tools",{exact:true}).click();
   await page.locator("#attachment-model option[value=\"native::gemini::media-fixture\"]").waitFor({state:"attached"});
   await page.locator("#attachment-model").selectOption("native::gemini::media-fixture");await page.locator("#specialist-prompt").fill("Describe the image");await page.locator("#attachment-file").setInputFiles({name:"fixture.png",mimeType:"image/png",buffer:Buffer.from("iVBORw0KGgo=","base64")});await page.locator("#attachment-consent").check();await page.locator("#attachment-run").click();await page.getByText("Media fixture answer",{exact:true}).first().waitFor();assert.equal(mediaCalls,1);
   await page.getByRole("button",{name:"Sign out of Elephant Gateway",exact:true}).click();await login.waitFor();
   await page.locator("#pick-models").click();await page.locator("#model-picker").waitFor({state:"visible"});assert.equal(await page.locator('#models [data-model^="registry::"]').count(),0,"Discovery-only models must remain hidden after sign-out");assert.equal(await page.locator("#models input").count(),0);assert.equal(await page.locator("#models .catalog-model").count(),0);await page.locator("#done-models").click();
   await page.evaluate(()=>{globalThis.__qaLocalAvailable=true;});await page.locator("#providers-open").click();if(!(await page.locator("#provider-picker details").getAttribute("open"))&&!(await page.locator("#provider-picker details").evaluate(el=>el.open)))await page.getByText("Specialist tools",{exact:true}).click();await page.locator("#specialist-prompt").fill("private task");await page.locator("#local-run").click();await page.getByText("Local fixture: private task",{exact:true}).first().waitFor();assert.equal(inferences,2);assert.equal(mediaCalls,1);
   assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
   await page.close();
  }
 }finally{await browser.close();}
}
