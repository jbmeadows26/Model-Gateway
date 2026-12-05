// Explicit QA-only staging. Never called by production build or deployment.
import {cpSync,existsSync,mkdirSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
const out=resolve('private-dual-preview');assert(!existsSync(out),'Preview already exists');
mkdirSync(out);cpSync('site/fact-check',out,{recursive:true});
renameSync(join(out,'index.html'),join(out,'workspace.html'));
const specs=[
 {key:'general',directory:'acceptance-smollm2',scope:'/local-lab/',shell:'eg-local-shell-v1',cache:'eg-local-model-v1-smollm2',model:'HuggingFaceTB/SmolLM2-135M-Instruct',revision:'12fd25f77366fa6b3b4b768ec3050bf629380bac'},
 {key:'coding',directory:'acceptance-qwen-coder',scope:'/local-coder/',shell:'eg-local-shell-v1-qwen-coder',cache:'eg-local-model-v1-qwen-coder',model:'onnx-community/Qwen2.5-Coder-0.5B-Instruct',revision:'604bb1988ff789d5024d589c63cf9ae81c0c8ab5'}
];
const config=specs.map(({directory,...s})=>{
 const manifest=JSON.parse(readFileSync(join(directory,'manifest.json'),'utf8'));
 assert.equal(manifest.model,s.model);assert.equal(manifest.revision,s.revision);assert.equal(manifest.runtime,'3.8.1');assert.equal(manifest.license,'Apache-2.0');
 const target=join(out,s.scope.slice(1,-1));cpSync(directory,target,{recursive:true,errorOnExist:true,force:false});
 // Model/runtime provenance stays pinned. This preview changes only Qwen's generation ceiling.
 const maxNewTokens=s.key==='coding'?128:48;
 const workerPath=join(target,'worker.mjs'),source=readFileSync(workerPath,'utf8');
 assert.equal(source.split('max_new_tokens:48').length,2,'Pinned generation setting drifted');
 if(maxNewTokens!==48)writeFileSync(workerPath,source.replace('max_new_tokens:48','max_new_tokens:'+maxNewTokens));
 return {...s,manifest,maxNewTokens};
});
writeFileSync(join(out,'private-dual-config.mjs'),'export default '+JSON.stringify(config)+';\n');
cpSync('scripts/private-dual-workspace.mjs',join(out,'private-dual-workspace.mjs'));
cpSync('scripts/private-routing-policy.mjs',join(out,'private-routing-policy.mjs'));
const app=join(out,'app.mjs');
const appSource=readFileSync(app,'utf8'),catalogAnchor='async function independentCatalog(){';
assert(appSource.includes(catalogAnchor),'Private catalog guard requires review');
writeFileSync(app,appSource.replace(catalogAnchor,catalogAnchor+'\n if(!hostedRuntime||navigator.onLine===false)throw Error("Catalog unavailable in isolated private preview");')+`
import {mountPrivateDual} from "./private-dual-workspace.mjs";
mountPrivateDual({
 begin(){
  if(busy||durableBusy||authPending)return false;
  busy=true;report=null;original=null;
  $("results").replaceChildren();$("results").hidden=true;$("empty-state").hidden=false;
  $("export").disabled=true;$("progress").textContent="Running private workspace task…";authUI();
  return true;
 },
 complete(value){
  report=value;render(report);const incomplete=value.status==="incomplete-workflow";
  const experimentalReview=value.workflow?.reviewQualification?.qualified===false;
  $("export").textContent=incomplete?"Download diagnostic":experimentalReview?"Download unverified draft":"Download handoff";
  if(experimentalReview){
   const warning=document.createElement("p");warning.id="private-review-qualification";warning.className="note";warning.setAttribute("role","status");
   warning.textContent="Experimental review only — no qualified reviewer; human review required. Do not treat the output as validated.";
   $("results").prepend(warning);
   const title=$("results").querySelector('[data-role="review"] h3');if(title)title.textContent="Experimental reviewer response (unqualified)";
  }
  $("progress").textContent=incomplete?"Private workflow incomplete · no deliverable · diagnostic only":experimentalReview?"Private execution recorded · reviewer unqualified · human review required":"Private execution recorded · quality not verified";
  busy=false;authUI();updateMobileExecution();
 },
 fail(message){
  report=null;original=null;$("export").disabled=true;showTaskError(message);
  busy=false;authUI();updateMobileExecution();
 }
});
`);
console.log("Staged QA-only private dual-model workspace.");
