import {discoverProviders,run,route,MAX_MODELS,nativeInventory,rankModels,analyzeAttachment,localAvailability,runLocalPrompt,mediaInventory,generateMedia,pollMedia} from "./engine.mjs";
import {MODES,orchestrate,handoff,workflowDefaults,WORKFLOW_ROLES,inspect,exportWorkflowTemplate,importWorkflowTemplate} from "./orchestrator.mjs";
const $=id=>document.getElementById(id);
let mediaRows=[],mediaJob=null,mediaArtifact=null,accountRequest=0;
let nativeRows=[],nativeAccount=false,gatewaySignedIn=false,gatewayIdentityState="checking";
let available=[], inventory=[], independentState="not checked", activeCollection="compare", report=null, original=null, busy=false, discovery=0;
let authPending=false,taskController=null,specialistController=null,queryAuto=true;
function authUI(){
 $("development-gemini").hidden=!(hostedRuntime&&gatewaySignedIn);if(!hostedRuntime||!gatewaySignedIn)clearGeminiCheck();
 if(hostedRuntime){
  const connected=gatewaySignedIn;
  $("project-collaboration").hidden=!connected;
  if(!connected)clearProjects();else projectControls();
  const login=$("openrouter-login");
  login.textContent=authPending?"Connecting…":connected?"Sign out":"Sign in to Gateway";
  login.setAttribute("aria-label",connected?"Sign out of Elephant Gateway":"Sign in to Elephant Gateway");
  login.setAttribute("aria-pressed",String(connected));login.disabled=authPending||busy;
  $("account-status").textContent=connected?"Signed in":gatewayIdentityState==="unavailable"?"Unavailable":"Signed out";
  $("account-connection-state").textContent=connected?"Connected":"Not connected";
  $("account-note").textContent=connected?"One account · approved direct models":"One account. Direct AI access.";
  $("account-provider-name").textContent="Elephant Gateway";
  $("account-provider-description").textContent="Sign in through GitHub to your Gateway account. Provider credentials are managed server-side; no model API key is entered here.";
  $("account-provider-privacy").textContent="The server session expires after one hour. Sign-out revokes the session. Provider access requires separate operator approval; a Gateway login alone does not grant inference.";
  $("search").disabled=authPending||busy;
  return;
 }
 const login=$("openrouter-login");
 if(testingRuntime){
  login.textContent="Testing environment";login.setAttribute("aria-label","Testing environment · hosted sign-in disabled");login.disabled=true;login.setAttribute("aria-pressed","false");
  $("account-status").textContent="Testing";$("account-connection-state").textContent="Isolated";$("account-note").textContent="Testing only · no hosted inference";
  $("account-provider-name").textContent="Elephant Gateway testing";$("account-provider-description").textContent="Local and visual testing only. Hosted sign-in and model access are disabled.";$("account-provider-privacy").textContent="No production account, catalog or bug-report requests are made from this testing workspace.";$("search").disabled=busy;return;
 }
 login.textContent="Open Elephant Gateway";login.setAttribute("aria-label","Open Elephant Gateway");login.setAttribute("aria-pressed","false");login.disabled=busy;
 $("account-status").textContent="Local only";
 $("account-connection-state").textContent="Not connected";
 $("account-note").textContent="One account. Hosted workspace.";
 $("account-provider-name").textContent="Elephant Gateway";
 $("account-provider-description").textContent="This address supports local tools and discovery only. Open the hosted Gateway to sign in and run approved models.";
 $("account-provider-privacy").textContent="No hosted task or legacy authorization is sent from this address.";
 $("search").disabled=busy;
}
async function refreshGatewayIdentity(){
 if(!hostedRuntime)return;
 try{
  const r=await fetch("/api/gateway/session",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});
  if(r.status===401){gatewaySignedIn=false;gatewayIdentityState="signed-out";return;}
  if(!r.ok)throw Error("session unavailable");
  const data=await r.json();gatewaySignedIn=data.signedIn===true;gatewayIdentityState=gatewaySignedIn?"signed-in":"signed-out";
 }catch{gatewaySignedIn=false;gatewayIdentityState="unavailable";}
 finally{if(!gatewaySignedIn){nativeAccount=false;nativeRows=[];clearMedia();clearDurable();}authUI();}
}
async function signIn(){
 if(busy||authPending||durableBusy||testingRuntime)return;
 if(hostedRuntime){
  if(gatewaySignedIn){
   authPending=true;authUI();
   try{
    const r=await fetch("/api/gateway/logout",{method:"POST",credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});
    if(!r.ok||(await r.json()).signedIn!==false)throw Error("sign-out failed");
    gatewaySignedIn=false;gatewayIdentityState="signed-out";nativeRows=[];nativeAccount=false;clearMedia();clearDurable();
    $("progress").textContent="Gateway session ended.";
   }catch{$("progress").textContent="Sign-out not confirmed. Retry to revoke the server session.";}
   finally{authPending=false;authUI();void refreshCatalog();}
   return;
  }
  if($("prompt").value.trim()&&!window.confirm("Sign-in redirects this tab. Your unsaved task will be cleared. Continue?"))return;
  authPending=true;authUI();
  try{
   const r=await fetch("/api/gateway/health",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});
   if(!r.ok||(await r.json()).identityConfigured!==true)throw Error("Gateway identity not configured");
   location.assign("/api/gateway/login");
  }catch{authPending=false;gatewayIdentityState="unavailable";authUI();$("progress").textContent="Gateway sign-in is not configured or unavailable. No provider credentials were sent.";}
  return;
 }
 if($("prompt").value.trim()&&!window.confirm("Opening Gateway leaves this page. Your unsaved task will not be transferred. Continue?"))return;
 location.assign(hostedOrigin+"/workspace");
}
async function finishSignIn(){
 if(hostedRuntime){await refreshGatewayIdentity();return;}
 // Retire any pending legacy authorization locally; never exchange or forward it.
 try{sessionStorage.removeItem("model-gateway.openrouter.pkce.v1");}catch{}
 const url=new URL(location.href);
 if(["code","state","error","error_description"].some(k=>url.searchParams.has(k))){
  for(const k of ["code","state","error","error_description"])url.searchParams.delete(k);
  history.replaceState(null,"",url.pathname+url.search+url.hash);
 }
}
$("openrouter-login").addEventListener("click",signIn);

const text=(tag,value,cls)=>{const el=document.createElement(tag);el.textContent=String(value??"Unavailable");if(cls)el.className=cls;return el;};
const mode=()=>document.querySelector("input[name=mode]:checked").value;
const tabRail=document.querySelector(".task-rail");const mobileRail=matchMedia("(min-width:370px) and (max-width:720px) and (min-height:780px)");function revealTab(input){if(!input||!tabRail.clientWidth||tabRail.scrollWidth<=tabRail.clientWidth+1)return;const tab=input.closest("label"),r=tabRail.getBoundingClientRect(),b=tab.getBoundingClientRect();if(b.left<r.left)tabRail.scrollLeft+=b.left-r.left;else if(b.right>r.right)tabRail.scrollLeft+=b.right-r.right;}tabRail.addEventListener("focusin",e=>{if(e.target.matches("input[name=mode]"))revealTab(e.target);});
const selected=()=>Array.from($("models").querySelectorAll("input:checked"),x=>x.value);
const session=()=>({allowTraining:false,native:nativeAccount,nativeOnly:true,nativeLimits:Object.fromEntries(nativeRows.map(m=>[m.id,m.maxOutputTokens]))});
const providerSummary=states=>Object.entries(states).map(([p,s])=>p+": "+s).join(" · ");
function showStates(){
 $("state-openrouter").textContent=hostedRuntime?(gatewaySignedIn?(nativeRows.length?nativeRows.length+" direct routes approved; live inference unverified":"No approved direct models available"):"Sign in to view account-approved models"):"Hosted inference is unavailable at this address.";
}
const modelFamily=id=>id.split("/")[0]||"model";
// Brand glyphs: Simple Icons CC0 collection, pinned 2890d4bd37a8a7262442a0d558325cd040217522. Marks identify model families, not endorsements.
const brandPaths=Object.freeze({"google":"M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58 12.3 12.3 0 0 1-2.58-3.81Q12 2.49 12 0q0 2.49-.96 4.68-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96 2.19.93 3.81 2.55t2.55 3.81","anthropic":"M17.3041 3.541h-3.6718l6.696 16.918H24Zm-10.6082 0L0 20.459h3.7442l1.3693-3.5527h7.0052l1.3693 3.5528h3.7442L10.5363 3.5409Zm-.3712 10.2232 2.2914-5.9456 2.2914 5.9456Z","meta-llama":"M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z","mistralai":"M17.143 3.429v3.428h-3.429v3.429h-3.428V6.857H6.857V3.43H3.43v13.714H0v3.428h10.286v-3.428H6.857v-3.429h3.429v3.429h3.429v-3.429h3.428v3.429h-3.428v3.428H24v-3.428h-3.43V3.429z","deepseek":"M23.748 4.651c-.254-.124-.364.113-.512.233-.051.04-.094.09-.137.137-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.155-.708-.311-.955-.65-.172-.24-.219-.509-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.094.172.187.129.323-.082.28-.18.553-.266.833-.055.179-.137.218-.328.14a5.5 5.5 0 0 1-1.737-1.179c-.857-.828-1.631-1.743-2.597-2.46a12 12 0 0 0-.689-.47c-.985-.957.13-1.743.387-1.836.27-.098.094-.433-.778-.428-.872.003-1.67.295-2.687.685a3 3 0 0 1-.465.136 9.6 9.6 0 0 0-2.883-.101c-1.885.21-3.39 1.1-4.497 2.622C.082 8.776-.231 10.854.152 13.02c.403 2.284 1.568 4.175 3.36 5.653 1.857 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.132-.284 4.994-1.86.47.234.962.328 1.78.398.629.058 1.235-.031 1.705-.129.735-.155.684-.836.418-.961-2.155-1.004-1.682-.595-2.112-.926 1.095-1.295 2.768-3.598 3.284-6.733.05-.346.115-.834.108-1.114-.004-.171.035-.238.23-.257a4.2 4.2 0 0 0 1.545-.475c1.397-.763 1.96-2.016 2.093-3.517.02-.23-.004-.467-.247-.588M11.58 18.168c-2.088-1.642-3.101-2.183-3.52-2.16-.39.024-.32.472-.234.763.09.288.207.487.371.74.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.168-1.361-.801-2.5-1.86-3.301-3.306-.775-1.393-1.225-2.888-1.299-4.482-.02-.385.094-.522.477-.592a4.7 4.7 0 0 1 1.53-.038c2.131.311 3.946 1.264 5.467 2.774.868.86 1.525 1.887 2.202 2.89.72 1.066 1.494 2.082 2.48 2.915.348.291.626.513.892.677-.802.09-2.14.109-3.055-.615zm1.001-6.44a.306.306 0 0 1 .415-.287.3.3 0 0 1 .113.074.3.3 0 0 1 .086.214c0 .17-.136.307-.308.307a.303.303 0 0 1-.306-.307m3.11 1.596c-.2.081-.4.151-.591.16a1.25 1.25 0 0 1-.798-.254c-.274-.23-.47-.358-.551-.758a1.7 1.7 0 0 1 .015-.588c.07-.327-.007-.537-.238-.727-.188-.156-.426-.199-.689-.199a.6.6 0 0 1-.254-.078.253.253 0 0 1-.114-.358 1 1 0 0 1 .192-.21c.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.392.451.462.576.685.915.176.264.336.536.446.848.066.194-.02.353-.25.45"});
function modelMark(id){
 const family=modelFamily(id),mark=text("span","","model-mark");mark.title=family;mark.setAttribute("aria-hidden","true");
 const d=Object.hasOwn(brandPaths,family)?brandPaths[family]:null;
 if(d){const svg=document.createElementNS("http://www.w3.org/2000/svg","svg"),path=document.createElementNS("http://www.w3.org/2000/svg","path");svg.setAttribute("viewBox","0 0 24 24");svg.setAttribute("aria-hidden","true");path.setAttribute("d",d);svg.append(path);mark.dataset.family=family;mark.append(svg);}
 else mark.textContent=family.slice(0,2).toUpperCase();
 return mark;
}
const collectionSpecs=[
 {id:"coding",label:"Coding",match:/coder|coding|code|devstral|codestral|starcoder|codex/i},
 {id:"reasoning",label:"Reasoning",match:/reason|thinking|deepseek-r1|qwq|o[134](?:-|:|$)/i},
 {id:"lightweight",label:"Lightweight",match:/mini|lite|flash|small|nano|[1-9]b(?:-|:|$)/i},
 {id:"compare",label:"All models",match:/.*/}
];
function collectionModels(spec){return inventory.filter(m=>spec.match.test(m.id+" "+m.name));}
function showCollection(id){
 if(busy)return;activeCollection=id;$("access-filter").value="all";$("model-filter").value="";
 renderCollections();filter();showDialog("model-picker");$("pick-models").setAttribute("aria-expanded","true");
}
function renderCollections(){
 for(const id of ["workspace-collections","picker-collections"]){
  const root=$(id);root.replaceChildren();root.hidden=id==="workspace-collections"&&["deliver","automate","workflow"].includes(mode());
  for(const spec of collectionSpecs){
   const models=collectionModels(spec),button=document.createElement("button");button.type="button";button.className="collection-choice quiet";button.dataset.collection=spec.id;button.disabled=!models.length||busy;
   const icons=document.createElement("span");icons.className="model-marks";const families=new Set();for(const m of models){const family=modelFamily(m.id);if(!families.has(family)){families.add(family);if(families.size<=5)icons.append(modelMark(m.id));}}
   button.append(text("strong",spec.label),icons,text("small",models.length?models.length+" listed · "+models.filter(m=>m.freeRunnable).length+" free":"None listed"));
   button.title="Browse all "+models.length+" matching catalog entries";button.setAttribute("aria-label",spec.label+", "+models.length+" listed models");if(id==="picker-collections")button.setAttribute("aria-pressed",String(activeCollection===spec.id));
   button.onclick=()=>showCollection(spec.id);root.append(button);
  }
 }
}
function renderSelected(ids){
 const marks=$("model-marks"),tray=$("selected-tray");tray.replaceChildren();if(mode()!=="workflow"){marks.replaceChildren();ids.slice(0,3).forEach(id=>marks.append(modelMark(id)));}
 if(!ids.length){tray.append(text("p","Select free models below, or let Gateway choose automatically.","note"));return;}
 for(const id of ids){
  const row=document.createElement("div");row.className="selected-model";const m=inventory.find(x=>x.id===id);const name=text("span",m?.name||id);name.title=id;
  const remove=text("button","×","quiet");remove.type="button";remove.setAttribute("aria-label","Remove "+(m?.name||id));remove.onclick=()=>{if(busy)return;const cb=[...$("models").querySelectorAll("input")].find(x=>x.value===id);if(cb){cb.checked=false;updateReviewer();const next=tray.querySelector("button");if(next)next.focus();else $("model-filter").focus();}};
  row.append(modelMark(id),name,remove);tray.append(row);
 }
}
function updateCount(){const ids=selected(),count=ids.length;$("selection-count").textContent=count+" / "+MAX_MODELS+" selected";$("picker-count").textContent=count+" of "+MAX_MODELS+" selected";$("browse-label").textContent=inventory.length?"Browse all models ("+inventory.length+")":"Browse all models";$("model-summary").textContent=mode()==="workflow"?"Assign in stages":count?count+" selected":(["answer","develop"].includes(mode())?"Auto · or choose":"Choose up to 6");const names=ids.map(id=>available.find(m=>m.id===id)?.name||id);$("selected-names").textContent=names.join(" · ");$("pick-models").title=names.join(" · ");$("selected-names").hidden=!count||["deliver","automate","workflow"].includes(mode());renderSelected(ids);renderCollections();}

function filter(){
 const q=$("model-filter").value.toLowerCase().trim(),access=$("access-filter").value,spec=collectionSpecs.find(s=>s.id===activeCollection)||collectionSpecs[3],byId=new Map(inventory.map(m=>[m.id,m]));
 let visible=0;
 for(const row of $("models").children){const m=byId.get(row.dataset.model);const tags=(m?.tags||[]).join(" ")+" "+(m?.outputModalities||[]).join(" ");const matches=m&&spec.match.test(m.id+" "+m.name)&&(access==="all"||access===m.access||(access==="other"&&!["free","paid"].includes(m.access))||(access==="vision"&&(m.attachmentMimeTypes?.length||/image-text|image-to-text|document-question/.test(tags)))||(access==="media"&&/text-to-image|image-to-image|text-to-video|image-to-video/.test(tags))||(access==="audio"&&/speech|audio/.test(tags)))&&(m.name+" "+m.id).toLowerCase().includes(q);row.hidden=!matches;if(matches)visible++;}
 $("catalog-status").textContent=inventory.length?visible+" of "+inventory.length+" listed · "+inventory.filter(m=>m.freeRunnable).length+" eligible free text models · independent catalog "+independentState:"No catalog entries available · independent catalog "+independentState;
}
$("model-filter").addEventListener("input",filter);$("access-filter").addEventListener("change",filter);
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
 $("workflow-note").textContent=auto?"Automatically chooses eligible models. Independent stages run concurrently. Uses reviewed capability evidence when available; otherwise heuristic ranking.":"Assign an exact model per stage; select prior outputs as dependencies.";
 const stages=auto?workflowDefaults($("workflow-kind").value):workflowSteps;
 $("routing-quick").value=mode;syncQuickWorkflow();
 updateWorkflowPreview(stages);
 stages.forEach((s,i)=>{
  const row=document.createElement("div");row.className="workflow-stage";
  const role=document.createElement("select");role.setAttribute("aria-label","Stage "+(i+1)+" responsibility");
  Object.keys(WORKFLOW_ROLES).forEach(r=>role.append(option(r)));role.value=s.role;role.disabled=auto;role.onchange=()=>{$("workflow-preset").value="";s.role=role.value;updateWorkflowPreview(stages);};
  const model=document.createElement("select");model.setAttribute("aria-label","Stage "+(i+1)+" model");model.append(option("auto",manual?"Choose exact model":"Automatic selection"));available.forEach(m=>model.append(option(m.id,m.name+" · "+m.provider)));
  if(s.model!=="auto"&&!available.some(m=>m.id===s.model))model.append(option(s.model,s.model+" (unavailable)"));
  model.value=s.model;model.disabled=auto||!available.length;model.title=available.length?"Select an eligible model":"No eligible models available";if(!available.length&&s.model==="auto")model.options[0].textContent="No eligible models available";model.onchange=()=>{$("workflow-preset").value="";s.model=model.value;updateWorkflowPreview(stages);};
  const dep=document.createElement("select");dep.multiple=true;dep.size=Math.min(3,Math.max(1,i));dep.setAttribute("aria-label","Stage "+(i+1)+" dependencies");dep.title="Select prior stages; none means independent";
  stages.slice(0,i).forEach(x=>{const e=option(x.id,x.id+" · "+x.role);e.selected=s.dependsOn.includes(x.id);dep.append(e);});
  dep.disabled=auto||i===0;dep.onchange=()=>{$("workflow-preset").value="";s.dependsOn=Array.from(dep.selectedOptions,x=>x.value);if(s.when&&!s.dependsOn.includes(s.when.stage))delete s.when;$("workflow-share").checked=false;renderWorkflow();};
  const del=text("button","×","quiet");del.type="button";del.setAttribute("aria-label","Remove stage "+(i+1));del.disabled=auto||stages.length===1;del.onclick=()=>{$("workflow-preset").value="";workflowSteps=workflowSteps.filter(x=>x.id!==s.id).map(x=>{const next={...x,dependsOn:x.dependsOn.filter(id=>id!==s.id)};if(next.when?.stage===s.id)delete next.when;return next;});$("workflow-share").checked=false;renderWorkflow();};
  row.append(text("span",s.id,"note"),role,model);if(i>0)row.append(dep);
  if(!auto&&i>0){
   const condition=document.createElement("select");condition.setAttribute("aria-label","Stage "+(i+1)+" condition");condition.style.gridColumn="1 / -1";
   condition.append(option("","Always, when dependencies succeed"));
   for(const id of s.dependsOn){condition.append(option(id+":local-findings",id+" · local patterns detected"),option(id+":no-local-findings",id+" · no local patterns detected"));}
   condition.value=s.when?s.when.stage+":"+s.when.check:"";condition.disabled=!s.dependsOn.length;
   condition.onchange=()=>{if(condition.value){const [stage,check]=condition.value.split(":");s.when={stage,check};}else delete s.when;$("workflow-preset").value="";$("workflow-share").checked=false;updateWorkflowPreview(stages);};
   row.append(condition);
  }
  if(!auto)row.append(del);root.append(row);
 });
}
const engineeringPresets=Object.freeze({
 implementation:[["develop",[]],["review",["s1"]],["test",["s1"]],["consolidate",["s1","s2","s3"]]],
 testing:[["test",[]],["review",["s1"]],["consolidate",["s1","s2"]]],
 audit:[["review",[]],["review",[]],["consolidate",["s1","s2"]]]
});
function applyWorkflowPreset(id){
 if(busy||!Object.hasOwn(engineeringPresets,id))return;
 $("workflow-kind").value="engineering";$("workflow-mode").value="hybrid";$("workflow-preset").value=id;
 workflowSteps=engineeringPresets[id].map(([role,dependsOn],i)=>({id:"s"+(i+1),role,model:"auto",dependsOn:[...dependsOn]}));stageNumber=workflowSteps.length+1;
 $("workflow-share").checked=false;renderWorkflow();$("progress").textContent="Preset configured · review stages and consent";
}
$("workflow-preset").onchange=()=>applyWorkflowPreset($("workflow-preset").value);
$("workflow-mode").onchange=()=>{$("workflow-preset").value="";renderWorkflow();};$("workflow-kind").onchange=()=>{$("workflow-preset").value="";resetWorkflow();};
$("add-stage").onclick=()=>{if(workflowSteps.length<6){$("workflow-preset").value="";workflowSteps.push({id:"s"+stageNumber++,role:"review",model:"auto",dependsOn:[]});renderWorkflow();}};
function syncQuickWorkflow(){
 $("priority-quick").value=$("workflow-strategy").value;
 $("share-quick").checked=$("workflow-share").checked;$("quick-share-state").textContent=$("workflow-share").checked?"On":"Off";
 $("priority-quick").disabled=busy;$("share-quick").disabled=busy;
}
const roomyWorkflow=matchMedia("(min-width: 1px)");
function positionRouting(){
 const parent=roomyWorkflow.matches?$("workflow-quick"):$("composer-head");
 const routing=$("routing-inline");
 if(routing.parentNode!==parent){if(roomyWorkflow.matches)parent.prepend(routing);else parent.insertBefore(routing,$("settings-open"));}
}
const compactWorkflow=matchMedia("(min-width:370px) and (max-width:720px) and (min-height:780px)");
function positionBrowse(){
 const picker=$("pick-models"),head=$("composer-head"),body=document.querySelector(".composer-scroll");
 if(roomyWorkflow.matches&&mode()==="workflow"){if(picker.parentNode!==head)head.insertBefore(picker,$("settings-open"));}
 else if(picker.parentNode!==body)body.insertBefore(picker,$("selected-names"));
}
compactWorkflow.addEventListener("change",positionBrowse);
roomyWorkflow.addEventListener("change",()=>{positionRouting();positionBrowse();});
$("priority-quick").onchange=()=>{if(!busy)$("workflow-strategy").value=$("priority-quick").value;};
$("share-quick").onchange=()=>{if(!busy)$("workflow-share").checked=$("share-quick").checked;syncQuickWorkflow();};
$("workflow-strategy").addEventListener("change",syncQuickWorkflow);
$("workflow-share").addEventListener("change",syncQuickWorkflow);
function modelDisplay(id){return id==="auto"?"Auto":(available.find(m=>m.id===id)?.name||id.split("::").at(-1)||id).replace(/ · [^·]+$/,"");}
function updateWorkflowPreview(stages){
 const root=$("workflow-preview");root.replaceChildren();syncQuickWorkflow();
 const strip=$("workflow-model-strip");strip.replaceChildren();
 if(mode()==="workflow"){
  $("model-marks").replaceChildren();
  const ids=[...new Set(stages.map(s=>s.model).filter(id=>id!=="auto"))];
  for(const id of ids){const chip=text("button",modelDisplay(id),"assigned-chip quiet");chip.type="button";chip.title=id;chip.setAttribute("aria-label","Edit stage assignments for "+modelDisplay(id));chip.disabled=busy;chip.onclick=()=>showDialog("task-settings");strip.append(chip);}
  if(!ids.length)strip.append(text("span","Automatic model selection","assigned-auto"));
  const add=text("button","+","assigned-add quiet");add.type="button";add.setAttribute("aria-label","Configure workflow models");add.disabled=busy;add.onclick=()=>showDialog("task-settings");strip.append(add);
 }
 const labels={develop:"Draft",review:"Review",test:"Test plan",consolidate:"Consolidate",answer:"Answer",research:"Research",verify:"Verify",analyze:"Analyze"};
 const descriptions={develop:"Propose improvements and implementation.",review:"Review for correctness, security and edge cases.",test:"Propose tests and validation checks.",consolidate:"Merge findings and produce the final response.",answer:"Generate an independent response.",research:"Research the task and identify relevant evidence.",verify:"Check key claims and identify uncertainty.",analyze:"Analyze the inputs and identify findings."};
 stages.forEach((s,i)=>{
  const item=document.createElement("button");item.type="button";item.className="planned-stage quiet";item.disabled=busy;
  const label=labels[s.role]||s.role,body=document.createElement("span");body.className="stage-copy";
  const dependency=s.dependsOn.length?"Depends on "+s.dependsOn.join(", ")+(s.when?" · conditional":""):"Independent stage";
  body.append(text("strong",label),text("small",descriptions[s.role]||dependency),text("small",dependency,"stage-dependency"));
  item.title=dependency+" · "+(s.model==="auto"?"Automatic model selection":s.model);
  item.append(text("b",String(i+1)),body,text("span",s.model==="auto"?available.length?"Auto":"No eligible models":available.some(m=>m.id===s.model)?modelDisplay(s.model):modelDisplay(s.model)+" · unavailable","stage-model"),text("span","⌄","stage-chevron"));
  item.setAttribute("aria-label","Configure stage "+(i+1)+": "+label+" · "+(descriptions[s.role]||"")+" · "+dependency+" · "+modelDisplay(s.model));item.onclick=()=>{if(!busy){showDialog("task-settings");const role=document.querySelector('#workflow-stages select[aria-label="Stage '+(i+1)+' responsibility"]');if(role&&!role.disabled)role.focus();}};root.append(item);
 });
}
$("routing-quick").onchange=()=>{$("workflow-preset").value="";$("workflow-mode").value=$("routing-quick").value;renderWorkflow();};
function workflowConfig(){return {mode:$("workflow-mode").value,kind:$("workflow-kind").value,strategy:$("workflow-strategy").value,failover:$("workflow-failover").checked,maxAttempts:Number($("workflow-budget").value),independentReview:$("workflow-independent").checked,steps:workflowSteps};}
$("workflow-export").onclick=()=>{
 if(busy)return;
 try{
  const template=exportWorkflowTemplate(workflowConfig()),url=URL.createObjectURL(new Blob([JSON.stringify(template,null,2)],{type:"application/json"}));
  const link=document.createElement("a");link.href=url;link.download="model-gateway-workflow.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  $("workflow-template-status").textContent="Configuration exported; no task, consent or credential included.";
 }catch(e){$("workflow-template-status").textContent=e.message;}
};
$("workflow-import").onchange=async()=>{
 const input=$("workflow-import"),file=input.files?.[0];if(!file||busy)return;
 try{
  if(file.size>24000)throw Error("Workflow template exceeds size limit");
  const w=importWorkflowTemplate(await file.text());if(busy)return;
  $("workflow-mode").value=w.mode;$("workflow-kind").value=w.kind;$("workflow-strategy").value=w.strategy;
  $("workflow-budget").value=String(w.maxAttempts);$("workflow-independent").checked=w.independentReview;$("workflow-failover").checked=w.failover;
  workflowSteps=w.steps;stageNumber=Math.max(...w.steps.map(s=>Number(s.id.slice(1))))+1;
  $("workflow-preset").value="";$("workflow-share").checked=false;$("consent").checked=false;renderWorkflow();
  $("workflow-template-status").textContent="Template loaded. Review models, conditions and consent before running.";
 }catch(e){$("workflow-template-status").textContent=e.message;}finally{input.value="";}
};
// One set of real controls. Keep the fixed mobile toolbar outside the
// composer scroll container; restore the original desktop DOM on mode/size change.
const executionRailMedia=matchMedia("(max-width:720px)");
const executionRail=document.querySelector(".action-row");
const executionWorkspace=document.querySelector(".workspace");
const executionComposer=document.querySelector(".composer");
function measureExecutionRail(){
 if(executionRail.parentElement===executionWorkspace)document.documentElement.style.setProperty("--mobile-rail-height",Math.ceil(executionRail.getBoundingClientRect().height)+"px");
 else document.documentElement.style.removeProperty("--mobile-rail-height");
}
function syncExecutionRail(){
 const host=executionRailMedia.matches&&executionWorkspace.dataset.mode==="workflow"?executionWorkspace:executionComposer;
 if(executionRail.parentElement!==host)host.append(executionRail);
 measureExecutionRail();
}
executionRailMedia.addEventListener("change",syncExecutionRail);
if(typeof ResizeObserver==="function")new ResizeObserver(measureExecutionRail).observe(executionRail);
// Keep the previous report exportable, but never identify its coverage as
// execution of a changed draft. The draft snapshot stays in tab memory only.
let lastWorkflowDraft=null;
function workflowDraftKey(prompt=$("prompt").value,config=workflowConfig()){
 return JSON.stringify([prompt,config]);
}
function updateMobileExecution(){
 const status=$("mobile-execution-state");if(!status)return;
 const result=report?.mode==="workflow"?report:null,e=result?.workflow?.execution;
 const label=result?(result.status==="review-required"?"Review required":result.status.replaceAll("-"," ")):"";
 const changed=Boolean(result&&lastWorkflowDraft!==null&&lastWorkflowDraft!==workflowDraftKey());
 const activeWorkflow=mode()==="workflow";
 // The mobile rail already communicates the running or completed summary.
 // Keep actionable/error messages visible and the original status live region intact.
 executionRail.dataset.summaryOnly=String(activeWorkflow&&Boolean(result)&&!busy&&!$("results").querySelector(".task-error")&&$("progress").textContent.startsWith("Task recorded · "));
 status.textContent=busy?"Running · "+$("progress").textContent:changed?"Draft not run · last run "+(e?e.respondedStages+"/"+e.plannedStages:label):e?e.respondedStages+"/"+e.plannedStages+" stages responded · "+label:result?"Workflow "+label:$("results").querySelector(".task-error")?"Task not completed":"No workflow has been run";
 if(activeWorkflow&&e&&!busy){
  const state=$("run-state");state.hidden=false;state.textContent=changed?"Previous run · "+label:label;state.dataset.status=result.status;
 }
}
function setMode(){
 const m=mode(),engineering=MODES.includes(m),local=m==="deliver"||m==="automate";
 $("engineering-settings").hidden=!engineering||m==="workflow";
 $("workflow-settings").hidden=m!=="workflow";
 $("routing-inline").hidden=m!=="workflow";$("inline-workflow").hidden=m!=="workflow";$("workflow-model-strip").hidden=m!=="workflow";$("run-state").hidden=true;document.querySelector(".workspace").dataset.mode=m;syncExecutionRail();revealTab(document.querySelector("input[name=mode]:checked"));$("empty-title").textContent=m==="workflow"?"Planned workflow · not run":"No results yet";
 if(m==="workflow")renderWorkflow();
 $("share-label").hidden=m!=="develop";
 $("hosted-consent").hidden=local;
 $("prompt").maxLength=engineering?12000:3000;
 const copy={answer:["Compare answers","Your question","Ask multiple models the same question…","Compare answers","Enter a question and choose models."],"fact-check":["Fact-check a claim","Claim or question","What claim should be checked?","Check claims","Choose at least two models and a source query."],develop:["Generate code","Development requirements","Describe the desired code change…","Generate proposal","Model output is a proposal, not tested code."],examine:["Review code","Source code or defect","Paste code or describe a defect…","Review code","No model selection runs local pattern checks."],deliver:["Prepare code handoff","Code or task to package","Paste code or task for the handoff…","Prepare JSON","Download a handoff for manual transfer. Nothing is sent."],automate:["Plan an automation","Automation requirements","What should run, when, and with what output?","Create plan","Creates a plan, not a scheduled job."],workflow:["Build workflow","Workflow task","Describe the engineering or analysis task…","Run workflow","Choose routing and stages. Build, tests and delivery are not executed here."]}[m];
 positionRouting();positionBrowse();$("setup").textContent=copy[0];$("output-title").textContent=m==="workflow"?"Execution overview":"Results";$("workspace-subtitle").textContent=m==="workflow"?"Coordinate model stages, review and consolidate results.":m==="answer"?"Compare perspectives across eligible models.":copy[4];$("prompt-label").textContent=copy[1];$("prompt").placeholder=copy[2];$("empty-instructions").textContent=copy[4];$("settings-open").hidden=m==="answer";$("settings-open").textContent=m==="workflow"?"Stages":m==="fact-check"?"Evidence options":local?"Handoff options":"Task options";$("pick-models").hidden=local;$("selected-names").hidden=local||m==="workflow"||!selected().length;$("consent-copy").textContent=m==="fact-check"?"Send task to models, search terms to Wikipedia, and answers/excerpts to the reviewer.":"Send my non-sensitive task to selected authorized models.";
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
async function independentCatalog(){
 if(testingRuntime)return {rows:[],state:"isolated testing"};
 const endpoint=(hostedRuntime?location.origin:hostedOrigin)+"/api/gateway/catalog";
 const res=await fetch(endpoint,{credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
 if(!res.ok)throw Error("Independent catalog unavailable");
 const raw=await res.json();
 if(raw.schema!=="model-gateway.independent-registry.v1"||!Array.isArray(raw.sources))throw Error("Invalid independent catalog");
 const rows=[];
 for(const source of raw.sources){
  if(!["hf-hub","hf-router"].includes(source.provider)||!Array.isArray(source.models))continue;
  for(const m of source.models.slice(0,500)){
   if(typeof m.id!=="string"||! /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/.test(m.id)||m.executionAuthorized!==false)continue;
   rows.push({id:"registry::"+source.provider+"::"+m.id,name:m.id,sourceId:m.id,provider:source.provider,access:"not-approved",freeRunnable:false,tags:Array.isArray(m.tags)?m.tags:[],outputModalities:Array.isArray(m.outputModalities)?m.outputModalities:[]});
  }
 }
 const complete=!raw.stale&&raw.sources.filter(s=>["hf-hub","hf-router"].includes(s.provider)).every(s=>s.status==="listed-not-inference-tested"&&!s.truncated);
 return {rows:[...new Map(rows.map(m=>[m.id,m])).values()],state:complete?"listed":"partial or stale"};
}
function renderCatalog(rows){
 const prior=new Set(selected());inventory=rows;available=rows.filter(m=>m.freeRunnable);$("models").replaceChildren();
 for(const m of inventory){
  const row=document.createElement(m.freeRunnable?"label":"div");row.className="catalog-model";row.dataset.model=m.id;row.title=m.id;
  const name=text("span",m.name,"catalog-name");name.title=m.id;
  const status=m.native?"Direct · approved, not live-tested":"Hugging Face · listed only · authorization required";
  const copy=document.createElement("span");copy.className="catalog-copy";copy.append(name,text("small",status,"note"));
  if(m.freeRunnable){
   const cb=document.createElement("input");cb.type="checkbox";cb.value=m.id;cb.checked=prior.has(m.id)&&$("models").querySelectorAll("input:checked").length<MAX_MODELS;cb.setAttribute("aria-label",m.name+" · "+m.id);
   cb.addEventListener("change",()=>{if(selected().length>MAX_MODELS){cb.checked=false;$("progress").textContent="Maximum six models.";}updateReviewer();});
   row.append(cb,modelMark(m.id),copy);
  }else{
   const link=text("a","Open ↗","catalog-open");link.href="https://huggingface.co/"+m.sourceId.split("/").map(encodeURIComponent).join("/");link.target="_blank";link.rel="noopener noreferrer";link.setAttribute("aria-label","Open "+m.name+" on "+"Hugging Face"+" (account or credits may be required)");row.append(modelMark(m.sourceId||m.id),copy,link);
  }
  $("models").append(row);
 }
 $("inventory-total").textContent=inventory.length+" listed";renderWorkflow();showStates({openrouter:available.length?"listed":"no-eligible-models"});filter();updateReviewer();
}
async function refreshCatalog(){
 if(busy||authPending)return;const generation=++discovery;$("load").disabled=true;$("catalog-status").textContent="Discovering all listed models…";showStates({openrouter:"discovering"});
 try{
  const [independent,native]=await Promise.allSettled([independentCatalog(),hostedRuntime&&gatewaySignedIn?nativeInventory():Promise.resolve({enabled:false,models:[]})]);
  if(generation!==discovery||busy)return;
  independentState=independent.status==="fulfilled"?independent.value.state:"unavailable";
  nativeRows=native.status==="fulfilled"?native.value.models:[];nativeAccount=(!hostedRuntime||gatewaySignedIn)&&native.status==="fulfilled"&&native.value.enabled;
  const rows=[...nativeRows,...(independent.status==="fulfilled"?independent.value.rows:[])];
  renderCatalog(rows);refreshSpecialistControls();
  if(!rows.length)$("catalog-status").textContent="Catalog unavailable or empty. No model substitutions.";
 }
 catch{if(generation!==discovery||busy)return;renderCatalog([]);showStates({openrouter:"unavailable"});$("inventory-total").textContent="Catalog unavailable";$("catalog-status").textContent="Catalog unavailable. No model substitutions.";}
 finally{if(generation===discovery&&!busy){$("load").disabled=false;$("search").disabled=authPending;}}
}
$("load").addEventListener("click",refreshCatalog);
function details(title,body){const d=document.createElement("details");d.append(text("summary",title),text("pre",body));return d;}
function answerCard(a){
 const box=document.createElement("article");box.append(text("h3",a.requestedModel),text("p",a.status+(a.reason?" — "+a.reason:""),"note"),text("pre",a.answer??"No response returned."));
 box.append(details("Response metadata and model-provided citations",JSON.stringify({...a,answer:undefined},null,2)));return box;
}
function workflowStageStatus(status){
 const labels={"responses-received":"Response received","skipped-condition":"Skipped by condition","not-executed":"Not executed","blocked-dependency-or-policy":"Blocked · dependency or policy","blocked-condition-input":"Blocked · condition input","blocked-context-or-credential":"Blocked · input safety","blocked-no-eligible-model":"Blocked · no eligible model","blocked-attempt-budget":"Blocked · attempt budget",incomplete:"Incomplete",cancelled:"Cancelled",pending:"Pending"};
 return labels[status]||String(status||"Unknown").replaceAll("-"," ");
}
function workflowTrace(report){
 const trace=document.createElement("section");trace.className="workflow-trace";trace.setAttribute("aria-label","Execution evidence and trace");
 const heading=document.createElement("div");heading.className="trace-heading";heading.append(text("h3","Evidence / trace"),text("span","Recorded events · verification separate","note"));trace.append(heading);
 const names={develop:"Draft",review:"Review",test:"Test plan",consolidate:"Consolidate",answer:"Answer",research:"Research",verify:"Verify",analyze:"Analyze"};
 const list=document.createElement("ol");list.className="trace-timeline";trace.append(list);
 function row(title,status,state,description){
  const item=document.createElement("li");item.className="trace-row";item.dataset.state=state;
  const line=document.createElement("div");line.className="trace-line";
  const mark=text("span",state==="responses-received"?"✓":state==="incomplete"||state.startsWith("blocked")?"!":"○","trace-indicator");mark.setAttribute("aria-hidden","true");
  const copy=document.createElement("div");copy.className="trace-copy";copy.append(text("strong",title));if(description)copy.append(text("small",description));
  line.append(mark,copy,text("span",status,"trace-status"));item.append(line);list.append(item);return item;
 }
 const dateLabel=value=>{const d=typeof value==="string"?new Date(value):null;return d&&Number.isFinite(d.getTime())?d.toISOString().replace("T"," ").slice(0,19)+" UTC":"Time not recorded";};
 for(const s of report.stages){
  if(!s.id)continue;
  const attempts=s.attempts||[],dependency=s.dependsOn?.length?"After "+s.dependsOn.map(id=>"stage "+id.replace(/^s/,"")).join(", "):"Independent stage";
  const context=[attempts.length+" logical attempt"+(attempts.length===1?"":"s"),dependency,s.condition?"Local condition "+(s.condition.matched?"matched":"not matched"):null,s.reviewPolicy?.distinctFromDependencyModels?"Distinct-model rule applied":null].filter(Boolean).join(" · ");
  const item=row("Stage "+s.id.replace(/^s/,"")+" · "+(names[s.name]||s.name),workflowStageStatus(s.status),s.status,attempts.length?"":context);
  if(!attempts.length){item.append(text("p","No model attempt recorded.","trace-attempts"));continue;}
  const entries=document.createElement("ul");entries.className="trace-attempts";
  attempts.forEach((attempt,i)=>{
   const observed=report.answers?.find(a=>a.stageId===s.id&&a.attempt===i+1&&a.requestedModel===attempt.model);
   const receipt=attempt.receipt||observed?.receipt,usage=receipt?.usage||observed?.usage;
   const details=document.createElement("li");const primary=document.createElement("div");primary.className="trace-attempt-primary";
   primary.append(text("strong",modelDisplay(attempt.model)));if(attempt.status!=="answered"||s.status!=="responses-received")primary.append(text("span",attempt.status.replaceAll("-"," ")));
   details.append(primary,text("small","Attempt "+(i+1)+" · "+dateLabel(receipt?.finishedAt||observed?.finishedAt)));if(i===0)details.append(text("small",context));
   if(Number.isSafeInteger(receipt?.durationMs))details.append(text("small",receipt.durationMs+" ms · server-recorded"));
   if(usage&&[usage.input,usage.output].some(Number.isSafeInteger))details.append(text("small","Reported tokens: "+(usage.input??"unknown")+" in / "+(usage.output??"unknown")+" out"));
   if(attempt.reason)details.append(text("small",attempt.reason));entries.append(details);
  });item.append(entries);
 }
 row("Route policy","No paid fallback","policy","Eligible free routes only · actual billing unverified");
 row("Validation / delivery","Not executed","not-executed","Builds, tests and external delivery are separate from model responses.");
 return trace;
}

function renderTask(r){
 const root=$("results");root.replaceChildren();root.hidden=false;$("empty-state").hidden=true;
 const state=$("run-state");state.hidden=!r.workflow?.execution;state.textContent=r.status==="review-required"?"Review required":r.status.replaceAll("-"," ");state.dataset.status=r.status;
 root.append(text("h2",r.mode+" · "+r.status,"run-status"),text("p","Target: "+r.target+(r.destination?" · "+r.destination:"")+" · No external delivery","note run-target"));
 const evidence=document.createElement("div");evidence.className="evidence-strip";evidence.setAttribute("aria-label","Execution evidence");
 for(const [label,value] of [["Model responses",String(r.answers.filter(x=>x.status==="answered").length)+"/"+r.answers.length+" complete"],["Build / tests","Not executed"],["Delivery","Not sent"]]){const cell=document.createElement("div");cell.append(text("small",label),text("strong",value));evidence.append(cell);}root.append(evidence);
 const pipeline=document.createElement("div");pipeline.className="pipeline developer-pipeline";
 if(r.workflow?.execution){
  const titles={develop:"Implementation notes",review:"Independent review findings",test:"Test plan",consolidate:"Consolidated response",answer:"Model response"};
  const trace=workflowTrace(r);
  for(const s of r.stages){
   if(s.id){
    const card=document.createElement("article");card.className="stage-result";card.dataset.role=s.name;card.dataset.state=s.status;
    const head=document.createElement("div");head.className="stage-result-head";
    const glyph=text("span",s.name==="review"?"⌕":s.name==="consolidate"?"◇":"‹/›","stage-result-icon");glyph.setAttribute("aria-hidden","true");
    const labels=document.createElement("div");labels.append(text("h3",titles[s.name]||s.name),text("p","Stage "+s.id.replace(/^s/,"")+" · "+s.name+" · "+(s.attempts?.map(a=>modelDisplay(a.model)).join(", ")||s.requested||"No model dispatched"),"note"));
    head.append(glyph,labels,text("span",workflowStageStatus(s.status),"stage-state"));
    if(typeof s.answer==="string"&&s.answer){
     const response=document.createElement("details");response.className="stage-response";
     const summary=document.createElement("summary");const arrow=text("span","›","response-chevron");arrow.setAttribute("aria-hidden","true");head.append(arrow);
     summary.append(head,text("p",s.answer.slice(0,220)+(s.answer.length>220?"…":""),"stage-excerpt"));response.append(summary,text("pre",s.answer));card.append(response);
    }else card.append(head);
    root.append(card);
   }
  }
  root.append(trace);
 }else{r.stages.forEach(s=>{const stage=document.createElement("div");stage.append(text("strong",s.name),text("span",s.status));pipeline.append(stage);});root.append(pipeline);}
 if(r.local){root.append(text("h2","Local examination"),text("p",r.local.limitations,"note"));for(const f of r.local.findings)root.append(text("p",f.rule+" — "+f.detail));if(!r.local.findings.length)root.append(text("p","No configured patterns detected. This is not a security clearance.","note"));}
 if(r.answers.length){const cards=document.createElement("div");cards.className="answers";r.answers.forEach(a=>cards.append(answerCard(a)));if(r.workflow?.execution){const expanded=document.createElement("details");expanded.append(text("summary","All model responses and metadata"),cards);root.append(expanded);}else root.append(cards);}
 if(r.workflow?.execution){const e=r.workflow.execution;const metrics=document.createElement("div");metrics.className="run-metrics";metrics.setAttribute("aria-label","Recorded workflow outcomes");for(const [label,value] of [["Stages answered",e.respondedStages+"/"+e.plannedStages],["Logical attempts",e.dispatchAttempts+"/"+e.attemptBudget],["Incomplete",String(e.incompleteStages)]]){const cell=document.createElement("div");cell.append(text("strong",value),text("small",label));metrics.append(cell);}const progress=document.createElement("progress");progress.max=Math.max(1,e.plannedStages);progress.value=e.respondedStages;progress.setAttribute("aria-label","Stages with responses");const progressGroup=document.createElement("div");progressGroup.className="metric-progress";progressGroup.append(text("small","Response coverage"),progress,text("span",e.respondedStages+"/"+e.plannedStages+" responses"));metrics.append(progressGroup);root.insertBefore(metrics,evidence);root.append(text("p",e.respondedStages+"/"+e.plannedStages+" stages answered · "+e.skippedStages+" skipped · "+e.incompleteStages+" incomplete · "+e.dispatchAttempts+"/"+e.attemptBudget+" logical attempts","note"),text("p","Quality and actual billing not independently verified.","note"));}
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
 if(action){const button=text("button",action==="provider"?(hostedRuntime?"Sign in to Gateway":"Open Elephant Gateway"):action==="models"?"Choose models":action==="local"?"Enable on-device AI":"Review task options","quiet");button.type="button";button.onclick=()=>{if(action==="provider")void signIn();else if(action==="models")openModelLibrary();else if(action==="local"){$("specialist-prompt").value=$("prompt").value;$("local-run").closest("details").open=true;$("providers-open").click();$("local-state").scrollIntoView({block:"center"});}else showDialog("task-settings");};panel.append(button);}
 root.append(panel);root.hidden=false;$("empty-state").hidden=true;$("progress").textContent=message;
}
$("prompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&(e.ctrlKey||e.metaKey)){e.preventDefault();$("search").click();}});
$("search").addEventListener("click",async()=>{
 if(busy||durableBusy||authPending||$("search").disabled)return;
 const p=$("prompt").value,m=mode(),active=session();let models=selected();
 report=null;$("export").disabled=true;
 if(!p.trim()){$("results").replaceChildren();$("results").hidden=true;$("empty-state").hidden=false;$("progress").textContent="Enter a task before submitting.";return;}
 // Auto answer may use an already installed browser model, with no login,
 // provider request or download. Never replace an explicit model selection.
 let deviceStatus="unavailable";
 if(m==="answer"&&!models.length&&(!$("consent").checked||!gatewaySignedIn||!nativeRows.length)){
  busy=true;$("search").disabled=true;
  try{deviceStatus=await localAvailability();}finally{busy=false;$("search").disabled=false;}
 }
 const useBrowserLocal=deviceStatus==="available";
 if(!useBrowserLocal&&["downloadable","downloading"].includes(deviceStatus)&&(!gatewaySignedIn||!nativeRows.length||!$("consent").checked)){
  showTaskError("On-device AI needs a browser-managed model download. Your task has not been sent anywhere.","local");return;
 }
 const local=useBrowserLocal||["deliver","automate"].includes(m)||(m==="examine"&&!models.length);
 const authorized=id=>Boolean(route(id)?.native&&active.native&&nativeRows.some(m=>m.id===id));
 if(!local){
  if(hostedRuntime&&!gatewaySignedIn){showTaskError("Sign in to Elephant Gateway to run approved models.","provider");return;}
  if(hostedRuntime&&!nativeRows.length){showTaskError("No direct model routes have been approved for this account. No inference was attempted.");return;}
  if(!hostedRuntime){if(testingRuntime)showTaskError("Hosted inference is disabled in this isolated testing environment.");else showTaskError("Open Elephant Gateway to run approved models.","provider");return;}
  if(!$("consent").checked){showTaskError("Enable the hosted processing consent checkbox, then submit again.");$("consent").focus();return;}
  if(m!=="workflow"&&models.some(id=>!authorized(id))){showTaskError("A selected model has no authorized provider. Connect its provider or change selection.","models");return;}
  if(m==="fact-check"&&models.length<2){showTaskError("Select at least two distinct models for fact checking.","models");return;}
  if(m==="workflow"&&(workflowConfig().mode==="automatic"?workflowDefaults(workflowConfig().kind):workflowConfig().steps).some(s=>s.dependsOn.length)&&!$("workflow-share").checked){showTaskError("Authorize sharing prior outputs in Stages before running dependent stages.","options");return;}
 }
 busy=true;++discovery;
 taskController=new AbortController();const signal=taskController.signal;
 const taskFetch=(url,opts={})=>signal.aborted?Promise.reject(new DOMException("Cancelled","AbortError")):fetch(url,{...opts,signal:opts.signal?AbortSignal.any([signal,opts.signal]):signal});
 report=null;$("results").replaceChildren();$("results").hidden=true;$("empty-state").hidden=false;$("export").disabled=true;
 const controls=[...document.querySelectorAll("input,textarea,select,button")].map(x=>[x,x.disabled]);controls.forEach(([x])=>x.disabled=true);$("cancel").hidden=false;$("cancel").disabled=false;
 $("progress").textContent="Preparing task…";
 try{
   if(useBrowserLocal){
    $("progress").textContent="Running privately on this device…";
    const answer=await runLocalPrompt(p,{signal,allowDownload:false});
    if(signal.aborted)throw Error("Task cancelled");
    report={schema:"ea.fact-check.v1",mode:"answer",prompt:p,models:[answer.requestedModel],answers:[answer],sourceStatus:"not-requested",createdAt:new Date().toISOString(),completedAt:new Date().toISOString()};
    original={prompt:p,model:answer.requestedModel,answer:answer.answer};
    render(report);$("export").textContent="Download results";$("progress").textContent="On-device response complete · no hosted inference";
    return;
   }
   // Refresh prices immediately before hosted dispatch.
   if(!local){
    if(inspect(p).findings.some(f=>f.rule==="possible-secret"))throw Error("Possible embedded credential. Remove it before hosted processing.");
    const found=await discoverProviders(active,taskFetch);if(signal.aborted)throw Error("Task cancelled");available=found.models.filter(x=>authorized(x.id));$("catalog-status").textContent=providerSummary(found.states);showStates(found.states);
    if(!available.some(x=>authorized(x.id)))throw Error("No authorized eligible free model is currently available. Check provider access and try again.");
    if(!models.length&&["answer","develop"].includes(m)){models=[rankModels(available.filter(x=>authorized(x.id)),{role:m==="develop"?"develop":"answer"})[0].id];$("progress").textContent="Automatically selected "+models[0];}
   }
   const config={signal,session:active,prompt:p,models,mode:m,available,key:"",consent:$("consent").checked,query:$("query").value,reviewer:$("reviewer").value,original:m==="fact-check"&&original?.prompt===p?original:null,target:$("target").value,destination:$("destination").value,shareCandidate:m==="workflow"?$("workflow-share").checked:$("share-candidate").checked,workflow:m==="workflow"?workflowConfig():undefined};
   const submittedDraft=m==="workflow"?workflowDraftKey(p,config.workflow):null;
   report=await (MODES.includes(m)?orchestrate:run)(config,taskFetch,s=>{if(!signal.aborted)$("progress").textContent=s;});
   lastWorkflowDraft=submittedDraft;
   if(m==="answer"){const first=report.answers.find(a=>a.status==="answered");original=first?{prompt:p,model:first.requestedModel,answer:first.answer}:null;}
   render(report);$("export").textContent=report.schema==="model-gateway.task.v1"?"Download handoff":"Download results";$("progress").textContent=signal.aborted?"Cancelled · partial report retained":MODES.includes(m)?"Task recorded · "+report.status:report.status==="blocked-provider-policy"?"Provider policy blocked task":report.answers.every(a=>a.status==="answered")?"Responses complete · review limitations":"Incomplete responses · review errors";
 }catch(e){showTaskError(signal.aborted?"Task cancelled":e.message||"Task failed. Please retry.");}
 finally{busy=false;taskController=null;controls.forEach(([x,disabled])=>x.disabled=disabled);$("load").disabled=false;$("search").disabled=false;$("cancel").hidden=true;$("cancel").disabled=true;authUI();renderWorkflow();const local=["deliver","automate"].includes(m)||(m==="examine"&&!selected().length);if(!local){for(const id of ["consent","share-candidate","workflow-share"])$(id).checked=false;}syncQuickWorkflow();$("export").disabled=!report;updateMobileExecution();void refreshCatalog();}
});
$("cancel").onclick=()=>{if(taskController){taskController.abort();$("cancel").disabled=true;$("progress").textContent="Cancelling… already submitted requests may finish at the provider.";}};
$("export").addEventListener("click",()=>{
 if(!report)return;
 const url=URL.createObjectURL(new Blob([JSON.stringify(report.schema==="model-gateway.task.v1"?handoff(report):report,null,2)],{type:"application/json"}));
 const a=document.createElement("a");a.href=url;a.download=report.schema==="model-gateway.task.v1"?"model-gateway-handoff.json":"model-gateway-comparison.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
const showDialog=id=>{const d=$(id);if(!d.open)d.showModal();};
function openModelLibrary(){showCollection("compare");}
$("pick-models").onclick=()=>{if(!busy)openModelLibrary();};
$("model-picker").addEventListener("close",()=>{$("pick-models").setAttribute("aria-expanded","false");});
const hostedOrigin="https://elephantgateway.com";
const hostedRuntime=[hostedOrigin,"https://model-gateway-two.vercel.app"].includes(location.origin);
const testingRuntime=location.protocol==="https:"&&/^elephant-gateway-testing(?:-[a-z0-9-]+-jbmeadows26s-projects|-jbmeadows26s-projects)?\.vercel\.app$/.test(location.hostname);

let projectEpoch=0,projectBusy=false,activeProject=null;
function clearProjectMaterial(){
 activeProject=null;$("project-result").textContent="";$("project-entry-id").value="";$("project-source").value="";$("project-text").value="";$("project-consent").checked=false;$("project-editor").hidden=true;$("project-delete").hidden=true;
}
let geminiRequest=0,geminiReady=false,geminiBusy=false;
function clearGeminiCheck(){geminiRequest++;geminiReady=false;geminiBusy=false;$("gemini-consent").checked=false;$("gemini-run").disabled=true;$("gemini-check").disabled=false;$("gemini-status").textContent="";}
function geminiControls(){$("gemini-run").disabled=!geminiReady||geminiBusy||!$("gemini-consent").checked||!gatewaySignedIn;$("gemini-check").disabled=geminiBusy;}
async function geminiCheck(run=false){
 if(!hostedRuntime||!gatewaySignedIn||geminiBusy||run&&(!geminiReady||!$("gemini-consent").checked))return;
 const generation=++geminiRequest;geminiBusy=true;geminiControls();$("gemini-status").textContent=run?"Sending one fixed test…":"Checking…";
 try{
  const res=await fetch("/api/gateway/native/development/gemini",{method:run?"POST":"GET",credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(35000),...(run?{headers:{"Content-Type":"application/json"},body:JSON.stringify({adultUSDeveloper:true,confirmFreeProject:true,consent:true})}:{})});
  const d=await res.json();if(generation!==geminiRequest||!gatewaySignedIn)return;
  if(!res.ok)throw Error("check rejected");
  geminiReady=d.enabled===true&&d.available===true;
  const allowed=["fixture-passed","fixture-not-passed","identity-mismatch","cost-policy-rejected","quota-rejected","authorization-rejected","uncertain","reserved-uncertain"];
  $("gemini-status").textContent=!d.enabled?"No current development grant.":geminiReady?"Ready for one fixed test.":allowed.includes(d.status)?"Test: "+d.status+". Billing not independently verified. No automatic retry.":"Test unavailable.";
 }catch{if(generation===geminiRequest){geminiReady=false;$("gemini-status").textContent="Check failed or outcome unknown. Refresh status; do not retry automatically.";}}
 finally{if(generation===geminiRequest){geminiBusy=false;if(run)$("gemini-consent").checked=false;geminiControls();}}
}
$("gemini-check").onclick=()=>geminiCheck(false);
$("gemini-consent").onchange=geminiControls;
$("gemini-run").onclick=()=>geminiCheck(true);
function clearProjects(){
 projectEpoch++;projectBusy=false;clearProjectMaterial();$("project-select").replaceChildren(option("","Choose project"));$("project-status").textContent="";projectControls();
}
function projectControls(){
 const locked=projectBusy||!gatewaySignedIn||!hostedRuntime;
 for(const id of ["project-list","project-select","project-entry-id","project-kind","project-source","project-text","project-consent","project-put","project-remove","project-delete"])$(id).disabled=locked;
 $("project-read").disabled=locked||!$("project-select").value;
}
function showProject(r){
 if(r?.schema!=="gateway.collaborative-project.v1"||r.id!==$("project-select").value||!Number.isSafeInteger(r.revision)||!["owner","editor","viewer"].includes(r.role)||!Array.isArray(r.entries))throw Error("invalid_project_response");
 activeProject=r;$("project-result").textContent=r.entries.map(e=>e.id+" · "+e.kind+"\nSource: "+e.sourceRef+"\n"+e.text).join("\n\n");
 $("project-status").textContent=r.deleted?"Project deleted.":r.role+" · revision "+r.revision+" · "+r.entries.length+" references · unverified source material";
 $("project-editor").hidden=r.deleted||r.role==="viewer";$("project-delete").hidden=r.deleted||r.role!=="owner";$("project-consent").checked=false;
}
async function projectRequest(action,data){
 if(projectBusy||!hostedRuntime||!gatewaySignedIn)return;
 projectBusy=true;const epoch=projectEpoch;projectControls();$("project-status").textContent="Requesting project information…";
 try{
  const opts={credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)};
  if(data!==undefined)Object.assign(opts,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
  const response=await fetch("/api/gateway/native/project/"+action,opts),r=await response.json();
  if(epoch!==projectEpoch||!gatewaySignedIn)return;
  if(!response.ok)throw Error(typeof r.error==="string"&&/^[a-z_]+$/.test(r.error)?r.error:"project_unavailable");
  if(action==="list"){
   clearProjectMaterial();$("project-select").replaceChildren(option("","Choose project"));
   if(r.enabled!==true){$("project-status").textContent="Shared projects pilot disabled.";return;}
   if(!Array.isArray(r.projects))throw Error("invalid_project_response");
   for(const p of r.projects)if(/^[a-f0-9]{32}$/.test(p.id)&&["owner","editor","viewer"].includes(p.role))$("project-select").append(option(p.id,p.id.slice(0,8)+"… · "+p.role));
   $("project-status").textContent=r.projects.length?"Choose an approved project and load references.":"No approved projects.";
  }else{showProject(r);if(action!=="read"){$("project-entry-id").value="";$("project-source").value="";$("project-text").value="";}}
 }catch(e){if(epoch===projectEpoch){clearProjectMaterial();$("project-status").textContent="Request not confirmed: "+e.message+". Refresh project access and revision before editing.";}}
 finally{if(epoch===projectEpoch){projectBusy=false;projectControls();}}
}
$("project-list").onclick=()=>void projectRequest("list");
$("project-select").onchange=()=>{clearProjectMaterial();$("project-status").textContent="Load selected project.";projectControls();};
$("project-read").onclick=()=>void projectRequest("read",{id:$("project-select").value});
$("project-put").onclick=()=>{
 const p=activeProject;if(!p||p.role==="viewer"||!$("project-consent").checked){$("project-status").textContent="Confirm member sharing before saving.";return;}
 void projectRequest("put",{id:p.id,revision:p.revision,shareConsent:true,entry:{id:$("project-entry-id").value,kind:$("project-kind").value,sourceRef:$("project-source").value,text:$("project-text").value}});
};
$("project-remove").onclick=()=>{const p=activeProject;if(p&&p.role!=="viewer"&&window.confirm("Remove this reference from the shared project?"))void projectRequest("remove",{id:p.id,revision:p.revision,entryId:$("project-entry-id").value});};
$("project-delete").onclick=()=>{const p=activeProject;if(p?.role==="owner"&&window.confirm("Delete all shared project references? Prior copies cannot be recalled."))void projectRequest("delete",{id:p.id,revision:p.revision,confirmDelete:true});};
$("provider-picker").addEventListener("close",()=>{if(!$("provider-picker").open){clearProjects();clearGeminiCheck();}});


// Saved workflow pilot is intentionally separate from the normal in-tab run action.
let durableRun=null,durableBusy=false,durableEnabled=false,durableEpoch=0;
function clearDurable(){
 durableEpoch++;durableRun=null;durableEnabled=false;durableBusy=false;
 $("durable-workflow").hidden=true;$("durable-consent").checked=false;$("durable-id").value="";
 $("durable-result").textContent="";$("durable-message").textContent="";durableControls();
}
function durableControls(){
 const valid=/^[a-f0-9]{32}$/.test($("durable-id").value),r=durableRun?.id===$("durable-id").value?durableRun:null,locked=durableBusy||busy||!gatewaySignedIn;
 $("durable-id").disabled=durableBusy;$("durable-consent").disabled=durableBusy;
 $("durable-start").disabled=locked||!durableEnabled;
 $("durable-status").disabled=locked||!valid;
 const canRetry=r?.status==="blocked"&&/^s[0-9]{1,6}$/.test(r.retryStage||"");
 $("durable-advance").disabled=locked||!durableEnabled||!(r?.status==="awaiting-approval"||canRetry);
 $("durable-advance").textContent=canRetry?"Retry stage "+r.retryStage:r?.nextStage?"Approve stage "+r.nextStage:"Approve next stage";
 $("durable-cancel").disabled=locked||!r||!["awaiting-approval","running","uncertain"].includes(r.status);
 $("durable-delete").disabled=locked||!r||r.status==="running";
 $("durable-export").disabled=locked||!r;
}
async function durableAPI(action,data){
 const opts={credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(["advance","retry"].includes(action)?65000:10000)};
 if(data!==undefined)Object.assign(opts,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
 const response=await fetch("/api/gateway/native/workflow/"+action,opts),body=await response.json();
 if(!response.ok)throw Error(typeof body.error==="string"&&/^[a-z_]+$/.test(body.error)?body.error:"saved_workflow_unavailable");
 return body;
}
async function durableCapabilities(){
 if(!hostedRuntime||!gatewaySignedIn){clearDurable();return;}
 $("durable-workflow").hidden=false;const epoch=durableEpoch;
 try{const c=await durableAPI("capabilities");if(epoch!==durableEpoch||!gatewaySignedIn)return;durableEnabled=c.enabled===true;$("durable-capability").textContent=durableEnabled?"Available · exact native models, manual stages only. No background execution.":"Pilot disabled. Existing run IDs may still be loaded or deleted.";}
 catch{$("durable-capability").textContent="Saved workflow availability unknown.";durableEnabled=false;}
 durableControls();
}
function showDurable(r){
 if(r?.schema!=="gateway.hosted-workflow.v1"||r.id!==$("durable-id").value||!Number.isSafeInteger(r.revision))throw Error("invalid_saved_workflow_response");
 durableRun=r;
 $("durable-result").textContent=JSON.stringify(r,null,2);
 const receipts=r.stages.filter(s=>s.receipt?.schema==="gateway.execution-receipt.v1").length;
 $("durable-message").textContent=r.status+" · "+r.dispatchAttempts+" attempts · "+receipts+" recorded provider receipts · "+(r.retryStage?"Safe retry available for "+r.retryStage+" · ":"")+"no build, delivery or independent verification";
}
async function durableAction(action,data){
 if(durableBusy||busy||!gatewaySignedIn)return;durableBusy=true;const epoch=durableEpoch;durableControls();
 $("durable-message").textContent="Requesting "+action+"…";
 try{
  const r=await durableAPI(action,data);if(epoch!==durableEpoch||!gatewaySignedIn)return;
  if(action==="delete"){if(r.deleted!==true)throw Error("deletion_not_confirmed");durableRun=null;$("durable-result").textContent="";$("durable-id").value="";$("durable-message").textContent="Saved run deleted.";}
  else showDurable(r);
 }catch(e){if(epoch===durableEpoch){durableRun=null;$("durable-result").textContent="";$("durable-message").textContent="Request not confirmed: "+e.message+". Load the run ID before taking further action; never blindly retry an uncertain stage.";}}
 finally{if(epoch===durableEpoch){durableBusy=false;durableControls();}}
}
$("durable-id").oninput=()=>{durableRun=null;$("durable-result").textContent="";durableControls();};
$("durable-start").onclick=()=>{
 const workflow=workflowConfig();
 if(!durableEnabled||workflow.mode!=="manual"||!$("consent").checked||!$("durable-consent").checked||!$("prompt").value.trim()||workflow.steps.some(s=>s.dependsOn.length)&&!$("workflow-share").checked){$("durable-message").textContent="Select manual exact native models, enter a task and authorize hosted processing, sharing where needed, and encrypted retention.";return;}
 const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,"0")).join("");
 $("durable-id").value=id;$("durable-consent").checked=false;
 const consent=$("consent").checked,shareCandidate=$("workflow-share").checked;$("consent").checked=false;$("workflow-share").checked=false;syncQuickWorkflow();
 void durableAction("start",{id,task:$("prompt").value,workflow,consent,shareCandidate,persistConsent:true});
};
$("durable-status").onclick=()=>void durableAction("status",{id:$("durable-id").value});
$("durable-advance").onclick=()=>{
 const r=durableRun;if(!r)return;
 const retry=r.status==="blocked"&&/^s[0-9]{1,6}$/.test(r.retryStage||"");
 const stage=retry?r.retryStage:r.nextStage;if(!stage)return;
 const question=retry?"Retry this stage only? Its prior failure is retained. Approval and remaining free-route quota will be checked again.":"Approve the next exact-model stage and its inference request?";
 if(window.confirm(question))void durableAction(retry?"retry":"advance",{id:r.id,revision:r.revision,stageId:stage,approve:true});
};
$("durable-cancel").onclick=()=>{const r=durableRun;if(r&&window.confirm("Cancel this run? Already submitted provider requests may finish."))void durableAction("cancel",{id:r.id,revision:r.revision});};
$("durable-delete").onclick=()=>{const r=durableRun;if(r&&window.confirm("Delete the saved task and responses?"))void durableAction("delete",{id:r.id});};
$("durable-export").onclick=()=>{const r=durableRun;if(!r||!gatewaySignedIn)return;const url=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:"application/json"}));const link=document.createElement("a");link.href=url;link.download="gateway-saved-workflow.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};


function clearMedia(){
 accountRequest++;$("account-entitlement").textContent="Sign in to view your Gateway account.";
 mediaRows=[];mediaJob=null;mediaArtifact=null;
 if($("media-model")){$("media-model").replaceChildren(option("","No approved routes"));$("media-start").disabled=true;$("media-poll").hidden=true;$("media-download").hidden=true;$("media-status").textContent="";}
}
async function refreshAccount(){
 const el=$("account-entitlement"),requestId=++accountRequest;
 if(!hostedRuntime||!gatewaySignedIn){el.textContent=hostedRuntime?"Sign in to view your Gateway account.":"Account entitlements are available only in the hosted Gateway.";return;}
 el.textContent="Checking account…";
 try{
  const res=await fetch("/api/gateway/native/account",{credentials:"same-origin",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(8000)});
  if(!res.ok)throw Error("unavailable");
  const data=await res.json();
  if(requestId!==accountRequest||!gatewaySignedIn)return;
  if(!["free","pro","teams","enterprise"].includes(data.tier)||data.billingEnabled!==false||!["preview","operator-pilot"].includes(data.grant))throw Error("invalid");
  const details=data.limitsEnabled&&data.usage?["text","media"].map(k=>{const x=data.usage[k];if(!Number.isSafeInteger(x?.reserved)||!Number.isSafeInteger(x?.limit))throw Error("invalid");return k+" "+x.reserved+"/"+x.limit+" reserved";}).join(" · "):"Account daily meter not enabled";
  el.textContent=data.tier.toUpperCase()+" · "+(data.grant==="operator-pilot"?"Operator pilot, not a paid subscription":"Free preview")+" · "+details+". No payment collection. Provider approval is separate.";
 }catch{if(requestId===accountRequest)el.textContent="Account usage unavailable. No subscription or provider access inferred.";}
}
async function refreshMedia(){
 if(!hostedRuntime||!gatewaySignedIn){clearMedia();return;}
 try{
  const rows=await mediaInventory();
  if(!gatewaySignedIn)return;
  mediaRows=rows;const select=$("media-model"),prior=select.value;
  select.replaceChildren(option("","Choose approved media route"));
  rows.forEach(r=>select.append(option(r.kind+"::"+r.provider+"::"+r.model,r.kind+" · "+r.model+" · "+r.provider)));
  if([...select.options].some(x=>x.value===prior))select.value=prior;
  $("media-start").disabled=busy||!select.value;
  if(!rows.length)$("media-status").textContent="No separately approved generation routes.";
 }catch{mediaRows=[];$("media-model").replaceChildren(option("","Inventory unavailable"));$("media-start").disabled=true;$("media-status").textContent="Media inventory unavailable.";}
}
function displayMedia(result,route){
 const status=$("media-status");mediaArtifact=null;
 $("media-download").hidden=true;
 if(["submitted","processing"].includes(result.status)){
  mediaJob={route,id:result.jobId};
  $("media-poll").hidden=false;
  status.textContent="Video job "+result.status+". Use Check status; no automatic resubmission.";
 }else{
  mediaJob=null;$("media-poll").hidden=true;
  status.textContent=result.status==="completed"?"Artifact available. Provider billing and returned model identity may be unverified.":"Generation "+result.status+".";
  if(result.status==="completed"){mediaArtifact=result.artifact;$("media-download").hidden=false;}
 }
}
async function mediaAction(poll){
 if(busy||!gatewaySignedIn)return;
 if(!poll&&mediaJob){$("media-status").textContent="Check the pending video job before submitting another.";return;}
 const val=$("media-model").value,route=poll?mediaJob?.route:val===""?null:mediaRows.find(r=>r.kind+"::"+r.provider+"::"+r.model===val);
 const prompt=$("specialist-prompt").value.trim();
 if(!route||(!poll&&(!$("media-consent").checked||!prompt||inspect(prompt).findings.some(f=>f.rule==="possible-secret")))){$("media-status").textContent="Choose an approved route, enter a non-sensitive prompt and grant consent.";return;}
 busy=true;authUI();$("media-start").disabled=true;$("media-poll").disabled=true;$("media-status").textContent="Requesting provider…";
 try{displayMedia(poll?await pollMedia(route,mediaJob.id):await generateMedia(route,prompt,true),route);}
 catch(e){$("media-status").textContent=(e.message||"Media request failed.")+" Do not assume a submitted request was cancelled.";}
 finally{busy=false;authUI();$("media-start").disabled=!$("media-model").value;$("media-poll").disabled=false;$("media-consent").checked=false;void refreshAccount();}
}
$("media-model").onchange=()=>{$("media-start").disabled=busy||!$("media-model").value;};
$("media-start").onclick=()=>mediaAction(false);
$("media-poll").onclick=()=>mediaAction(true);
$("media-download").onclick=()=>{
 const a=mediaArtifact;if(!a)return;
 if(a.url){const link=document.createElement("a");link.href=a.url;link.target="_blank";link.rel="noopener noreferrer";link.click();return;}
 const bytes=Uint8Array.from(atob(a.data),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:a.mimeType}));
 const link=document.createElement("a");link.href=url;link.download=a.mimeType==="image/png"?"gateway-image.png":"gateway-speech.mp3";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
function refreshSpecialistControls(){
 const s=$("attachment-model"),prior=s.value;
 s.replaceChildren(option("","Choose approved model"));
 for(const m of nativeRows.filter(m=>m.attachmentMimeTypes?.length))s.append(option(m.id,m.name));
 if([...s.options].some(x=>x.value===prior))s.value=prior;
 $("attachment-run").disabled=!s.value||busy;
}
$("attachment-model").onchange=()=>{$("attachment-run").disabled=!$("attachment-model").value||busy;};
function showSpecialistAnswer(answer,prompt){
 report={schema:"ea.fact-check.v1",mode:"answer",prompt,models:[answer.requestedModel],answers:[answer],sourceStatus:"not-requested",createdAt:new Date().toISOString()};
 render(report);$("export").textContent="Download results";$("progress").textContent=answer.status==="answered"?"Specialist response complete":"Specialist response incomplete";$("provider-picker").close();
}
async function runSpecialist(kind){
 if(busy)return;
 const prompt=$("specialist-prompt").value.trim();
 if(!prompt){$("specialist-status").textContent="Enter a specialist task.";return;}
 if(kind==="attachment"&&inspect(prompt).findings.some(f=>f.rule==="possible-secret")){$("specialist-status").textContent="Remove possible credentials before uploading.";return;}
 busy=true;authUI();const controller=new AbortController();
 taskController=controller;specialistController=controller;$("cancel").hidden=false;$("cancel").disabled=false;
 $("specialist-cancel").hidden=false;$("specialist-cancel").disabled=false;
 $("local-run").disabled=true;$("attachment-run").disabled=true;
 $("specialist-status").textContent="Processing…";
 try{
  let answer;
  if(kind==="local"){
   $("local-state").textContent="Preparing the browser-managed model…";
   answer=await runLocalPrompt(prompt,{allowDownload:$("local-download").checked,signal:controller.signal,onProgress:f=>{$("local-state").textContent=f===1?"Download complete · preparing model":"Model download: "+Math.floor(f*100)+"%";}});
  }else{
   const model=nativeRows.find(m=>m.id===$("attachment-model").value),file=$("attachment-file").files[0];
   if(!gatewaySignedIn||!model||!file||file.size>1048576||!model.attachmentMimeTypes.includes(file.type)||!$("attachment-consent").checked)throw Error("Choose an approved route and a supported file up to 1 MiB, then authorize sending it.");
   const bytes=new Uint8Array(await file.arrayBuffer());let binary="";for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
   answer=await analyzeAttachment(model,prompt,{mimeType:file.type,data:btoa(binary)},true,(url,opts={})=>fetch(url,{...opts,signal:opts.signal?AbortSignal.any([opts.signal,controller.signal]):controller.signal}));
  }
  if(!controller.signal.aborted)showSpecialistAnswer(answer,prompt);
 }catch(e){const message=controller.signal.aborted?(kind==="local"?"Local task cancelled. Your browser may continue its model download.":"Cancelled. A submitted provider request may still finish."):e.message||"Specialist task unavailable.";$("specialist-status").textContent=message;if(kind==="local")$("local-state").textContent=message;}
 finally{busy=false;taskController=null;specialistController=null;$("specialist-cancel").hidden=true;$("specialist-cancel").disabled=true;authUI();$("cancel").hidden=true;$("cancel").disabled=true;$("attachment-file").value="";$("attachment-consent").checked=false;$("local-download").checked=false;refreshSpecialistControls();const status=await localAvailability();$("local-run").disabled=status==="unavailable"||busy;}
}
$("local-run").onclick=()=>runSpecialist("local");
$("specialist-cancel").onclick=()=>{if(specialistController){specialistController.abort();$("specialist-cancel").disabled=true;$("specialist-status").textContent="Cancelling…";}};
$("provider-picker").addEventListener("close",()=>{specialistController?.abort();});
$("attachment-run").onclick=()=>runSpecialist("attachment");
$("providers-open").onclick=async()=>{
 showDialog("provider-picker");projectControls();refreshSpecialistControls();void refreshMedia();void refreshAccount();
 const status=await localAvailability();
 $("local-state").textContent=status==="available"?"Local model available":status==="unavailable"?"Local model unavailable on this browser/device":"Browser model download required";
 $("local-run").disabled=status==="unavailable"||busy;
};
$("settings-open").onclick=()=>{showDialog("task-settings");if(mode()==="workflow")void durableCapabilities();};
document.querySelectorAll("[data-close]").forEach(b=>b.onclick=()=>{if(b.dataset.close==="provider-picker"){clearProjects();clearGeminiCheck();}$(b.dataset.close).close();});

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
 $("bug-submit").disabled=testingRuntime||!draft.valid||bugSending||bugReceipt===draft.body;
 if(testingRuntime){link.setAttribute("aria-disabled","true");link.tabIndex=-1;$("bug-status").textContent="Testing only · download a local report draft. Submission is disabled."; }
}
$("bug-submit").onclick=async()=>{
 const draft=bugDraft();if(testingRuntime||!draft.valid||bugSending||bugReceipt===draft.body)return;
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
$("bug-github").addEventListener("click",e=>{if(testingRuntime||!bugDraft().valid)e.preventDefault();});
$("bug-download").onclick=()=>{
 const d=bugDraft();if(!d.valid)return;
 const url=URL.createObjectURL(new Blob([d.title+"\n\n"+d.body+"\n"],{type:"text/plain;charset=utf-8"}));
 const link=document.createElement("a");link.href=url;link.download="model-gateway-bug-report.txt";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 $("bug-status").textContent="Report prepared for download. No report has been submitted.";
};

setMode();
authUI();
const executionObserver=new MutationObserver(updateMobileExecution);executionObserver.observe($("progress"),{childList:true,characterData:true,subtree:true});executionObserver.observe($("results"),{childList:true,attributes:true,attributeFilter:["hidden"]});executionObserver.observe(document.querySelector(".workspace"),{attributes:true,attributeFilter:["data-mode"]});executionObserver.observe($("workflow-preview"),{childList:true});document.addEventListener("input",updateMobileExecution);document.addEventListener("change",updateMobileExecution);updateMobileExecution();
window.addEventListener("pageshow",e=>{if(e.persisted){authPending=false;authUI();void finishSignIn().finally(refreshCatalog);}});
void finishSignIn().finally(refreshCatalog);
