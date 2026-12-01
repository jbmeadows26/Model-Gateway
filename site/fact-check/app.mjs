import {discoverProviders,run,route,MAX_MODELS} from "./engine.mjs";
import {MODES,orchestrate,handoff,workflowDefaults,WORKFLOW_ROLES,inspect} from "./orchestrator.mjs";
const $=id=>document.getElementById(id);
let available=[], report=null, original=null, busy=false, discovery=0;
let signedKey="",signedUntil=0,authTimer=null,authPending=false,taskController=null,queryAuto=true;
const oauthStorage="model-gateway.openrouter.pkce.v1";
const keyValue=()=>signedKey&&Date.now()<signedUntil?signedKey:"";
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
function authUI(){
 const connected=Boolean(keyValue());
 $("openrouter-login").textContent=authPending?"Connecting…":connected?"Sign out":"Sign in with OpenRouter";
 $("openrouter-login").setAttribute("aria-label",connected?"Disconnect OpenRouter":"Sign in to OpenRouter");
 $("openrouter-login").setAttribute("aria-pressed",String(connected));
 $("openrouter-login").disabled=authPending||busy;
 $("account-status").textContent=connected?"Signed in":authPending?"Authorizing":"Signed out";
 $("account-connection-state").textContent=connected?"Connected":authPending?"Authorizing":"Not connected";
 $("account-note").textContent=connected?"All eligible free models · one account":"One account. All eligible free models.";
 $("openrouter-manage").hidden=!connected;
 $("search").disabled=authPending||busy;
}
function disconnect(){
 signedKey="";signedUntil=0;clearTimeout(authTimer);authTimer=null;authUI();
 $("progress").textContent="OpenRouter disconnected locally. Revoke the generated key at OpenRouter if desired.";
 void refreshCatalog();
}
async function exchangeAuthorization(code,verifier){
 const response=await fetch("https://openrouter.ai/api/v1/auth/keys",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code,code_verifier:verifier,code_challenge_method:"S256"}),credentials:"omit",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error("Exchange failed");const data=await response.json();if(typeof data.key!=="string"||!data.key.trim()||data.key.length>1024)throw Error("Invalid key");
 const check=await fetch("https://openrouter.ai/api/v1/key",{headers:{Authorization:"Bearer "+data.key},credentials:"omit",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!check.ok||!(await check.json()).data)throw Error("Credential verification failed");
 signedKey=data.key;signedUntil=Date.now()+3600000;clearTimeout(authTimer);authTimer=setTimeout(disconnect,3600000);
 $("progress").textContent="OpenRouter connected · free-only routing enforced.";
}
async function signIn(){
 if(busy||authPending)return;
 if(signedKey&&Date.now()<signedUntil){disconnect();return;}
 if($("prompt").value.trim()&&!window.confirm("Sign-in redirects this tab. Your unsaved task will be cleared. Continue?"))return;
 try{
  authPending=true;authUI();
  const verifier=base64url(crypto.getRandomValues(new Uint8Array(32)));
  const state=base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge=base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
  const callback=new URL(location.href);callback.search="";callback.hash="";
  sessionStorage.setItem(oauthStorage,JSON.stringify({verifier,state,created:Date.now(),callback:callback.href}));
  const url=new URL("https://openrouter.ai/auth");
  url.search=new URLSearchParams({callback_url:callback.href,code_challenge:challenge,code_challenge_method:"S256",state,key_label:"Model Gateway (free-only routing)",expiration:"1-hour"}).toString();
  location.assign(url.href);
 }catch{authPending=false;authUI();$("progress").textContent="Unable to start OpenRouter sign-in. Retry in your browser.";}
}
async function finishSignIn(){
 const url=new URL(location.href),codes=url.searchParams.getAll("code"),states=url.searchParams.getAll("state");
 if(!codes.length&&!url.searchParams.has("error")&&!url.searchParams.has("state")){try{if(sessionStorage.getItem(oauthStorage)){sessionStorage.removeItem(oauthStorage);$("progress").textContent="Sign-in interrupted. Select OpenRouter and retry.";}}catch{}return;}
 const denied=url.searchParams.has("error");
 for(const name of ["code","state","error","error_description"])url.searchParams.delete(name);
 history.replaceState(null,"",url.pathname+url.search+url.hash);
 authPending=true;authUI();$("search").disabled=true;
 try{
  const stored=sessionStorage.getItem(oauthStorage);sessionStorage.removeItem(oauthStorage);
  const pending=JSON.parse(stored||"null");
  const callback=new URL(location.href);callback.search="";callback.hash="";
  if(denied||codes.length!==1||states.length!==1||!pending||pending.state!==states[0]||pending.callback!==callback.href||!Number.isFinite(pending.created)||Date.now()-pending.created<0||Date.now()-pending.created>600000||! /^[A-Za-z0-9_-]{43}$/.test(pending.verifier)||!codes[0]||codes[0].length>2048)throw Error("Invalid authorization response");
  await exchangeAuthorization(codes[0],pending.verifier);
 }catch{$("progress").textContent="OpenRouter sign-in was not completed. Select OpenRouter to retry.";}
 finally{authPending=false;authUI();}
}
$("openrouter-login").addEventListener("click",signIn);

const text=(tag,value,cls)=>{const el=document.createElement(tag);el.textContent=String(value??"Unavailable");if(cls)el.className=cls;return el;};
const mode=()=>document.querySelector("input[name=mode]:checked").value;
const selected=()=>Array.from($("models").querySelectorAll("input:checked"),x=>x.value);
const session=()=>({allowTraining:$("allow-training").checked});
const providerSummary=states=>Object.entries(states).map(([p,s])=>p+": "+s).join(" · ");
function showStates(states){
 const state=states.openrouter||"unavailable",el=$("state-openrouter");
 el.dataset.state=state;
 el.textContent=state==="listed"?(keyValue()?"Free routes listed · signed in":"Free routes listed · sign in to run"):state==="discovering"?"Discovering eligible models":state==="no-eligible-models"?"No eligible free models currently listed":"Model catalog unavailable";
}
const modelFamily=id=>id.split("/")[0]||"model";
function modelMark(id){
 const family=modelFamily(id),mark=text("span",family.slice(0,2).toUpperCase(),"model-mark");mark.title=family;mark.setAttribute("aria-hidden","true");return mark;
}
const collectionSpecs=[
 {id:"coding",label:"Coding",match:/coder|code|devstral|codestral|starcoder/i},
 {id:"reasoning",label:"Reasoning",match:/reason|thinking|deepseek-r1|qwq|o[134](?:-|:|$)/i},
 {id:"lightweight",label:"Lightweight",match:/mini|lite|flash|small|nano|[1-9]b(?:-|:|$)/i},
 {id:"compare",label:"Compare models",match:/.*/}
];
function collectionModels(spec){
 const candidates=available.filter(m=>route(m.id)?.provider==="openrouter"&&spec.match.test(m.id+" "+m.name));
 const chosen=[],families=new Set();
 for(const m of candidates){const family=modelFamily(m.id);if(!families.has(family)){chosen.push(m);families.add(family);}if(chosen.length===3)return chosen;}
 for(const m of candidates){if(!chosen.includes(m))chosen.push(m);if(chosen.length===3)break;}
 return chosen;
}
function applyCollection(models){
 if(busy||!models.length)return;
 const ids=new Set(models.map(m=>m.id));for(const cb of $("models").querySelectorAll("input"))cb.checked=ids.has(cb.value);
 updateReviewer();$("progress").textContent="Collection selected · "+selected().length+" model(s)";
}
function renderCollections(){
 for(const id of ["workspace-collections","picker-collections"]){
  const root=$(id);root.replaceChildren();root.hidden=["deliver","automate","workflow"].includes(mode());
  for(const spec of collectionSpecs){
   const models=collectionModels(spec),button=document.createElement("button");button.type="button";button.className="collection-choice quiet";button.dataset.collection=spec.id;button.disabled=!models.length||busy;
   const icons=document.createElement("span");icons.className="model-marks";models.forEach(m=>icons.append(modelMark(m.id)));
   button.append(text("strong",spec.label),icons,text("small",models.length?models.length+" eligible":"None listed"));
   button.title=models.length?models.map(m=>m.name).join(" · "):"No matching eligible free models";button.setAttribute("aria-label",spec.label+" collection, "+models.length+" eligible models");
   button.onclick=()=>applyCollection(models);root.append(button);
  }
 }
}
function renderSelected(ids){
 const marks=$("model-marks"),tray=$("selected-tray");marks.replaceChildren();tray.replaceChildren();
 ids.slice(0,3).forEach(id=>marks.append(modelMark(id)));
 if(!ids.length){tray.append(text("p","No models selected. Choose a collection or search below.","note"));return;}
 for(const id of ids){
  const row=document.createElement("div");row.className="selected-model";const m=available.find(x=>x.id===id);
  const name=text("span",m?.name||id);name.title=id;
  const remove=text("button","×","quiet");remove.type="button";remove.setAttribute("aria-label","Remove "+(m?.name||id));remove.onclick=()=>{const cb=[...$("models").querySelectorAll("input")].find(x=>x.value===id);if(cb){cb.checked=false;updateReviewer();}};
  row.append(modelMark(id),name,remove);tray.append(row);
 }
}
function updateCount(){const ids=selected(),count=ids.length;$("selection-count").textContent=count+" / "+MAX_MODELS+" selected";$("picker-count").textContent=count+" of "+MAX_MODELS+" selected";$("model-summary").textContent=count?count+" selected":(["answer","develop"].includes(mode())?"Auto · or choose":"Choose up to 6");const names=ids.map(id=>available.find(m=>m.id===id)?.name||id);$("selected-names").textContent=names.join(" · ");$("pick-models").title=names.join(" · ");$("selected-names").hidden=!count||["deliver","automate","workflow"].includes(mode());renderSelected(ids);renderCollections();}

function filter(){const q=$("model-filter").value.toLowerCase();for(const l of $("models").children)l.hidden=!(l.textContent+" "+l.title).toLowerCase().includes(q);}
$("model-filter").addEventListener("input",filter);
function updateReviewer(){
 updateCount();
 const prior=$("reviewer").value;$("reviewer").replaceChildren();
 for(const id of selected()){const o=text("option",id);o.value=id;$("reviewer").append(o);}
 if(selected().includes(prior))$("reviewer").value=prior;
}
let workflowSteps=workflowDefaults("answer"),stageNumber=2;
function resetWorkflow(){workflowSteps=workflowDefaults($("workflow-kind").value);stageNumber=workflowSteps.length+1;renderWorkflow();}
function option(value,label=value){const e=text("option",label);e.value=value;return e;}
function renderWorkflow(){
 const mode=$("workflow-mode").value,root=$("workflow-stages");root.replaceChildren();
 const auto=mode==="automatic",manual=mode==="manual";
 $("add-stage").hidden=auto;$("add-stage").disabled=workflowSteps.length>=6;
 $("workflow-failover").disabled=manual;
 $("workflow-note").textContent=auto?"Automatically chooses eligible models. Independent stages run concurrently. Capability ranking is heuristic, not benchmarked.":"Assign an exact model per stage; select prior outputs as dependencies.";
 const stages=auto?workflowDefaults($("workflow-kind").value):workflowSteps;
 $("routing-quick").value=mode;
 updateWorkflowPreview(stages);
 stages.forEach((s,i)=>{
  const row=document.createElement("div");row.className="workflow-stage";
  const role=document.createElement("select");role.setAttribute("aria-label","Stage "+(i+1)+" responsibility");
  Object.keys(WORKFLOW_ROLES).forEach(r=>role.append(option(r)));role.value=s.role;role.disabled=auto;role.onchange=()=>{s.role=role.value;updateWorkflowPreview(stages);};
  const model=document.createElement("select");model.setAttribute("aria-label","Stage "+(i+1)+" model");model.append(option("auto",manual?"Choose exact model":"Automatic selection"));available.forEach(m=>model.append(option(m.id,m.name+" · "+m.provider)));
  if(s.model!=="auto"&&!available.some(m=>m.id===s.model))model.append(option(s.model,s.model+" (unavailable)"));
  model.value=s.model;model.disabled=auto;model.onchange=()=>{s.model=model.value;updateWorkflowPreview(stages);};
  const dep=document.createElement("select");dep.multiple=true;dep.size=Math.min(3,Math.max(1,i));dep.setAttribute("aria-label","Stage "+(i+1)+" dependencies");dep.title="Select prior stages; none means independent";
  stages.slice(0,i).forEach(x=>{const e=option(x.id,x.id+" · "+x.role);e.selected=s.dependsOn.includes(x.id);dep.append(e);});
  dep.disabled=auto||i===0;dep.onchange=()=>{s.dependsOn=Array.from(dep.selectedOptions,x=>x.value);};
  const del=text("button","×","quiet");del.type="button";del.setAttribute("aria-label","Remove stage "+(i+1));del.disabled=auto||stages.length===1;del.onclick=()=>{workflowSteps=workflowSteps.filter(x=>x.id!==s.id).map(x=>({...x,dependsOn:x.dependsOn.filter(id=>id!==s.id)}));renderWorkflow();};
  row.append(text("span",s.id,"note"),role,model);if(i>0)row.append(dep);if(!auto)row.append(del);root.append(row);
 });
}
$("workflow-mode").onchange=renderWorkflow;$("workflow-kind").onchange=resetWorkflow;
$("add-stage").onclick=()=>{if(workflowSteps.length<6){workflowSteps.push({id:"s"+stageNumber++,role:"review",model:"auto",dependsOn:[]});renderWorkflow();}};
function updateWorkflowPreview(stages){
 const root=$("workflow-preview");root.replaceChildren();
 stages.forEach((s,i)=>{const item=document.createElement("span");item.className="planned-stage";item.append(text("b",String(i+1)),text("span",s.role));item.title=s.model==="auto"?"Automatic model selection":s.model;root.append(item);});
}
$("routing-quick").onchange=()=>{$("workflow-mode").value=$("routing-quick").value;renderWorkflow();};
function workflowConfig(){return {mode:$("workflow-mode").value,kind:$("workflow-kind").value,strategy:$("workflow-strategy").value,failover:$("workflow-failover").checked,steps:workflowSteps};}
function setMode(){
 const m=mode(),engineering=MODES.includes(m),local=m==="deliver"||m==="automate";
 $("engineering-settings").hidden=!engineering||m==="workflow";
 $("workflow-settings").hidden=m!=="workflow";
 $("routing-inline").hidden=m!=="workflow";$("workflow-preview").hidden=m!=="workflow";$("empty-title").textContent=m==="workflow"?"Planned workflow · not run":"No results yet";
 if(m==="workflow")renderWorkflow();
 $("share-label").hidden=m!=="develop";
 $("hosted-consent").hidden=local;
 $("prompt").maxLength=engineering?12000:3000;
 const copy={answer:["Compare answers","Your question","Ask multiple models the same question…","Compare answers","Enter a question and choose models."],"fact-check":["Fact-check a claim","Claim or question","What claim should be checked?","Check claims","Choose at least two models and a source query."],develop:["Generate code","Development requirements","Describe the desired code change…","Generate proposal","Model output is a proposal, not tested code."],examine:["Review code","Source code or defect","Paste code or describe a defect…","Review code","No model selection runs local pattern checks."],deliver:["Prepare code handoff","Code or task to package","Paste code or task for the handoff…","Prepare JSON","Download a handoff for manual transfer. Nothing is sent."],automate:["Plan an automation","Automation requirements","What should run, when, and with what output?","Create plan","Creates a plan, not a scheduled job."],workflow:["Workflow","Workflow task","Describe the engineering or analysis task…","Run workflow","Choose routing and stages. Build, tests and delivery are not executed here."]}[m];
 $("setup").textContent=copy[0];$("prompt-label").textContent=copy[1];$("prompt").placeholder=copy[2];$("empty-instructions").textContent=copy[4];$("settings-open").hidden=m==="answer";$("settings-open").textContent=m==="workflow"?"Stages":m==="fact-check"?"Evidence options":local?"Handoff options":"Task options";$("pick-models").hidden=local||m==="workflow";$("selected-names").hidden=local||m==="workflow"||!selected().length;$("consent-copy").textContent=m==="fact-check"?"Send task to models, search terms to Wikipedia, and answers/excerpts to the reviewer.":"Send my non-sensitive task to selected authorized models.";
 $("engineering-note").textContent=m==="develop"?"First selected model in library order develops; others independently examine. No build or merge is implied.":m==="examine"?"Select models for hosted review, or no models for local pattern checks.":m==="deliver"?"Packages the entered code or task into a JSON handoff. The destination is a label, not an integration. Nothing is uploaded, committed or deployed.":"Prepare an automation plan for installation. No scheduler is started.";
 $("search").textContent=copy[3];
 $("search").disabled=busy||authPending;

 $("review-settings").hidden=mode()!=="fact-check";
 if(mode()==="fact-check"&&queryAuto)syncQuery();
 updateReviewer();
}
function syncQuery(){const p=$("prompt").value.trim();$("query").value=p.length<=250?p:"";}
$("prompt").addEventListener("input",()=>{if(queryAuto)syncQuery();});
$("query").addEventListener("input",()=>{queryAuto=!$("query").value.trim();if(queryAuto)syncQuery();});
document.querySelectorAll("input[name=mode]").forEach(x=>x.addEventListener("change",setMode));
function renderCatalog(found){
 const prior=new Set(selected());available=found.models;$("models").replaceChildren();
 for(const m of available){
  const l=text("label",""),cb=document.createElement("input");cb.type="checkbox";cb.value=m.id;cb.checked=prior.has(m.id);
  const name=text("span",m.name+" · "+m.provider);name.title=m.id;
  cb.setAttribute("aria-label",m.name+" · "+m.provider+" · "+m.id);
  cb.addEventListener("change",()=>{if(selected().length>MAX_MODELS){cb.checked=false;$("progress").textContent="Maximum six models.";}updateReviewer();});
  l.append(cb,modelMark(m.id),name);l.title=m.id;$("models").append(l);
 }
 renderWorkflow();
 $("catalog-status").textContent=available.length+" eligible candidates · availability not guaranteed";
 showStates(found.states);filter();updateReviewer();
}
async function refreshCatalog(){
 if(busy||authPending)return;
 const generation=++discovery;
 $("load").disabled=true;
 $("catalog-status").textContent="Discovering eligible models…";
 const active=session();
 showStates({openrouter:"discovering"});
 try{
  const found=await discoverProviders(active);
  if(generation!==discovery||busy)return;
  renderCatalog(found);
 }catch{
  if(generation!==discovery||busy)return;
  renderCatalog({models:[],states:{openrouter:"unavailable"}});
  $("catalog-status").textContent="Catalog unavailable. No models inferred or substituted.";
 }finally{if(generation===discovery&&!busy){$("load").disabled=false;$("search").disabled=authPending;}}
}
$("load").addEventListener("click",refreshCatalog);
function details(title,body){const d=document.createElement("details");d.append(text("summary",title),text("pre",body));return d;}
function answerCard(a){
 const box=document.createElement("article");box.append(text("h3",a.requestedModel),text("p",a.status+(a.reason?" — "+a.reason:""),"note"),text("pre",a.answer??"No response returned."));
 box.append(details("Response metadata and model-provided citations",JSON.stringify({...a,answer:undefined},null,2)));return box;
}
function renderTask(r){
 const root=$("results");root.replaceChildren();root.hidden=false;$("empty-state").hidden=true;
 root.append(text("h2",r.mode+" · "+r.status),text("p","Target: "+r.target+(r.destination?" · "+r.destination:"")+" · No external delivery","note"));
 const evidence=document.createElement("div");evidence.className="evidence-strip";evidence.setAttribute("aria-label","Execution evidence");
 for(const [label,value] of [["Model responses",String(r.answers.filter(x=>x.status==="answered").length)+"/"+r.answers.length+" complete"],["Build / tests","Not executed"],["Delivery","Not sent"]]){const cell=document.createElement("div");cell.append(text("small",label),text("strong",value));evidence.append(cell);}root.append(evidence);
 const pipeline=document.createElement("div");pipeline.className="pipeline developer-pipeline";r.stages.forEach(s=>{const stage=document.createElement("div");stage.append(text("strong",s.name),text("span",s.status));pipeline.append(stage);});root.append(pipeline);
 if(r.local){root.append(text("h2","Local examination"),text("p",r.local.limitations,"note"));for(const f of r.local.findings)root.append(text("p",f.rule+" — "+f.detail));if(!r.local.findings.length)root.append(text("p","No configured patterns detected. This is not a security clearance.","note"));}
 if(r.answers.length){const cards=document.createElement("div");cards.className="answers";r.answers.forEach(a=>cards.append(answerCard(a)));root.append(cards);}
 if(r.workflow)root.append(details("Workflow routing and limitations",JSON.stringify(r.workflow,null,2)));
 if(r.plan)root.append(text("h2","Automation plan"),text("pre",JSON.stringify(r.plan,null,2)));
 root.append(details("Full task and handoff package",JSON.stringify(handoff(r),null,2)));$("export").disabled=false;
}
function render(r){
 if(r.schema==="model-gateway.task.v1"){renderTask(r);return;}

 const root=$("results");root.replaceChildren();root.hidden=false;$("empty-state").hidden=true;
 root.append(text("h2",r.mode==="fact-check"?"Fact-check report":"Independent answers"),
 text("p",r.answers.filter(a=>a.status==="answered").length+"/"+r.models.length+" complete responses. A missing answer is not disagreement.","note"));
 if(r.original){root.append(details("Original answer (not sent to independent models)",JSON.stringify(r.original,null,2)));}
 const cards=document.createElement("div");cards.className="answers";r.answers.forEach(a=>cards.append(answerCard(a)));root.append(cards);
 if(r.mode==="fact-check"){
  root.append(text("h2","Evidence and claim comparison"),text("p","Source retrieval: "+r.sourceStatus+". Review: "+(r.comparison?.status||"unavailable")+". No numerical accuracy score is inferred.","note"));
  for(const c of r.comparison?.claims||[]){
   const art=document.createElement("article");art.append(text("h3",c.claim),text("p",c.assessment+" — provisional comparison","note"));
   for(const p of c.positions)art.append(text("p",p.model+": "+p.position));
   for(const e of c.evidence)art.append(text("blockquote",e.sourceId+" — "+e.quote));
   art.append(text("p",c.explanation),text("p",c.label,"note"));root.append(art);
  }
  if(r.comparison?.limitations?.length)root.append(text("p",r.comparison.limitations.join(" • "),"note"));
  root.append(text("h2","Retrieved source material"));
  for(const s of r.sources){
   const art=document.createElement("article"),link=text("a",s.title);link.href=s.url;link.target="_blank";link.rel="noopener noreferrer";
   art.append(text("h3",s.id),link,text("p","Revision: "+s.revisionAt+" | Retrieved: "+s.retrievedAt,"note"),text("pre",s.excerpt));root.append(art);
  }
  if(r.review)root.append(details("Full comparison model response and metadata",JSON.stringify(r.review,null,2)));
 }
 root.append(details("Full report data",JSON.stringify(r,null,2)));$("export").disabled=false;
}
function showTaskError(message,action){
 const root=$("results");root.replaceChildren();const panel=document.createElement("article");panel.className="task-error";panel.setAttribute("role","alert");panel.append(text("h3","Task not completed"),text("p",message));
 if(action){const button=text("button",action==="provider"?"Sign in with OpenRouter":action==="models"?"Choose models":"Review task options","quiet");button.type="button";button.onclick=()=>{if(action==="provider")void signIn();else if(action==="models")$("pick-models").click();else showDialog("task-settings");};panel.append(button);}
 root.append(panel);root.hidden=false;$("empty-state").hidden=true;$("progress").textContent=message;
}
$("prompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();$("search").click();}});
$("search").addEventListener("click",async()=>{
 if(busy||authPending||$("search").disabled)return;
 const p=$("prompt").value,m=mode(),active=session();let models=selected();
 report=null;$("export").disabled=true;
 if(!p.trim()){$("results").replaceChildren();$("results").hidden=true;$("empty-state").hidden=false;$("progress").textContent="Enter a task before submitting.";return;}
 const local=["deliver","automate"].includes(m)||(m==="examine"&&!models.length);
 const authorized=id=>route(id)?.provider==="openrouter"&&Boolean(keyValue());
 if(!local){
  if(!keyValue()){showTaskError("Sign in with OpenRouter once to run any eligible free model.","provider");return;}
  if(!$("consent").checked){showTaskError("Enable the hosted processing consent checkbox, then submit again.");$("consent").focus();return;}
  if(m!=="workflow"&&models.some(id=>!authorized(id))){showTaskError("A selected model has no authorized provider. Connect its provider or change selection.","models");return;}
  if(m==="fact-check"&&models.length<2){showTaskError("Select at least two distinct models for fact checking.","models");return;}
  if(m==="workflow"&&workflowConfig().steps.some(s=>s.dependsOn.length)&&!$("workflow-share").checked){showTaskError("Authorize sharing prior outputs in Stages before running dependent stages.","options");return;}
 }
 busy=true;++discovery;
 taskController=new AbortController();const signal=taskController.signal;
 const taskFetch=(url,opts={})=>signal.aborted?Promise.reject(new DOMException("Cancelled","AbortError")):fetch(url,{...opts,signal:opts.signal?AbortSignal.any([signal,opts.signal]):signal});
 report=null;$("results").replaceChildren();$("results").hidden=true;$("empty-state").hidden=false;$("export").disabled=true;
 const controls=[...document.querySelectorAll("input,textarea,select,button")].map(x=>[x,x.disabled]);controls.forEach(([x])=>x.disabled=true);$("cancel").hidden=false;$("cancel").disabled=false;
 $("progress").textContent="Preparing task…";
 try{
   // Refresh prices immediately before hosted dispatch.
   if(!local){
    if(inspect(p).findings.some(f=>f.rule==="possible-secret"))throw Error("Possible embedded credential. Remove it before hosted processing.");
    const found=await discoverProviders(active,taskFetch);if(signal.aborted)throw Error("Task cancelled");available=found.models;$("catalog-status").textContent=providerSummary(found.states);showStates(found.states);
    if(!available.some(x=>authorized(x.id)))throw Error("No authorized eligible free model is currently available. Check provider access and try again.");
    if(!models.length&&["answer","develop"].includes(m)){models=[available.find(x=>authorized(x.id)).id];$("progress").textContent="Automatically selected "+models[0];}
   }
   const config={signal,session:active,prompt:p,models,mode:m,available,key:keyValue(),consent:$("consent").checked,query:$("query").value,reviewer:$("reviewer").value,original:m==="fact-check"&&original?.prompt===p?original:null,target:$("target").value,destination:$("destination").value,shareCandidate:m==="workflow"?$("workflow-share").checked:$("share-candidate").checked,workflow:m==="workflow"?workflowConfig():undefined};
   report=await (MODES.includes(m)?orchestrate:run)(config,taskFetch,s=>{if(!signal.aborted)$("progress").textContent=s;});
   if(m==="answer"){const first=report.answers.find(a=>a.status==="answered");original=first?{prompt:p,model:first.requestedModel,answer:first.answer}:null;}
   render(report);$("export").textContent=report.schema==="model-gateway.task.v1"?"Download handoff":"Download results";$("progress").textContent=signal.aborted?"Cancelled · partial report retained":MODES.includes(m)?"Task recorded · "+report.status:report.status==="blocked-provider-policy"?"Provider policy blocked task":report.answers.every(a=>a.status==="answered")?"Responses complete · review limitations":"Incomplete responses · review errors";
 }catch(e){showTaskError(signal.aborted?"Task cancelled":e.message||"Task failed. Please retry.");}
 finally{busy=false;taskController=null;controls.forEach(([x,disabled])=>x.disabled=disabled);$("load").disabled=false;$("search").disabled=false;$("cancel").hidden=true;$("cancel").disabled=true;authUI();renderWorkflow();const local=["deliver","automate"].includes(m)||(m==="examine"&&!selected().length);if(!local){for(const id of ["consent","allow-training","share-candidate","workflow-share"])$(id).checked=false;}$("export").disabled=!report;void refreshCatalog();}
});
$("cancel").onclick=()=>{if(taskController){taskController.abort();$("cancel").disabled=true;$("progress").textContent="Cancelling… already submitted requests may finish at the provider.";}};
$("export").addEventListener("click",()=>{
 if(!report)return;
 const url=URL.createObjectURL(new Blob([JSON.stringify(report.schema==="model-gateway.task.v1"?handoff(report):report,null,2)],{type:"application/json"}));
 const a=document.createElement("a");a.href=url;a.download=report.schema==="model-gateway.task.v1"?"model-gateway-handoff.json":"model-gateway-comparison.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
const showDialog=id=>{const d=$(id);if(!d.open)d.showModal();};
$("pick-models").onclick=()=>{$("model-filter").value="";filter();showDialog("model-picker");};
const hostedOrigin="https://model-gateway-two.vercel.app";
const hostedRuntime=location.origin===hostedOrigin;
$("free-catalog").onclick=()=>{ $("model-filter").value="";filter();showDialog("model-picker"); };
$("providers-open").onclick=()=>showDialog("provider-picker");
$("settings-open").onclick=()=>showDialog("task-settings");
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>$(b.dataset.close).close());

// Bug reports are local drafts. Only explicitly entered text and opt-in coarse diagnostics are included.
const bugIssueBase="https://github.com/jbmeadows26/Model-Gateway/issues/new";
const bugBrowser=()=>/Firefox\//.test(navigator.userAgent)?"Firefox":/Edg\//.test(navigator.userAgent)?"Edge":/Chrome\//.test(navigator.userAgent)?"Chromium":/Safari\//.test(navigator.userAgent)?"Safari/WebKit":"Other";
function bugDraft(){
 const description=$("bug-description").value.trim(),area=$("bug-area").value;
 const browser=bugBrowser();
 const body=["## Area",area,"","## What happened",description||"(Describe the issue)","","## Diagnostics",$("bug-diagnostics").checked?"Browser family: "+browser+"\\nViewport: "+innerWidth+" × "+innerHeight:"Not included"].join("\\n").replaceAll("\\n","\n");
 return {title:"Bug: "+area,body,valid:Boolean(description)};
}
let bugSending=false,bugReceipt=null;
function updateBug(){
 const draft=bugDraft();$("bug-preview").value=draft.body;
 const link=$("bug-github");
 link.href=draft.valid?bugIssueBase+"?"+new URLSearchParams({title:draft.title,body:draft.body}):bugIssueBase;
 link.setAttribute("aria-disabled",String(!draft.valid));link.tabIndex=draft.valid?0:-1;$("bug-download").disabled=!draft.valid;
 $("bug-submit").disabled=!draft.valid||bugSending||bugReceipt===draft.body;
}
$("bug-submit").onclick=async()=>{
 const draft=bugDraft();if(!draft.valid||bugSending||bugReceipt===draft.body)return;
 bugSending=true;updateBug();$("bug-status").textContent="Submitting report…";
 try{
  const endpoint=hostedRuntime?"/api/gateway/bug-report":hostedOrigin+"/api/gateway/bug-report";
  const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},credentials:"omit",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000),body:JSON.stringify({area:$("bug-area").value,description:$("bug-description").value.trim(),diagnostics:$("bug-diagnostics").checked?{width:innerWidth,height:innerHeight,browser:bugBrowser()}:null})});
  const data=await r.json();
  if(r.status!==201||typeof data.receipt!=="string"||!/^bug_[A-Za-z0-9_-]{43}$/.test(data.receipt))throw Error(r.status===429?"Reporting is temporarily rate-limited. Please retry later.":data.error==="possible_secret"?"Remove possible credentials from the description.":"Report could not be submitted. Retry or download the draft.");
  bugReceipt=draft.body;$("bug-status").textContent="Report submitted. Reference: "+data.receipt;
 }catch(e){$("bug-status").textContent=/^(Reporting|Remove possible)/.test(e.message||"")?e.message:"Report not submitted. Retry or download the draft.";}
 finally{bugSending=false;updateBug();}
};
$("bug-open").onclick=()=>{updateBug();showDialog("bug-picker");};
for(const id of ["bug-area","bug-description","bug-diagnostics"])$(id).addEventListener("input",updateBug);
$("bug-github").addEventListener("click",e=>{if(!bugDraft().valid)e.preventDefault();});
$("bug-download").onclick=()=>{
 const d=bugDraft();if(!d.valid)return;
 const url=URL.createObjectURL(new Blob([d.title+"\n\n"+d.body+"\n"],{type:"text/plain;charset=utf-8"}));
 const link=document.createElement("a");link.href=url;link.download="model-gateway-bug-report.txt";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 $("bug-status").textContent="Report prepared for download. No report has been submitted.";
};

setMode();
authUI();
window.addEventListener("pageshow",e=>{if(e.persisted){authPending=false;authUI();void finishSignIn().finally(refreshCatalog);}});
void finishSignIn().finally(refreshCatalog);
