import assert from 'node:assert/strict';
import {assistantContinuation} from './cpu-output-adapter.mjs';
import {env,pipeline} from '@huggingface/transformers';
import {readFile,writeFile} from 'node:fs/promises';
import {qualityCases,assessQualityCase} from './private-quality-fixtures.mjs';
import {extra} from './frozen-extra.mjs';
const manifest=JSON.parse(await readFile('/model-manifest.json','utf8'));
assert.equal(manifest.model,'HuggingFaceTB/SmolLM3-3B-ONNX');assert.equal(manifest.revision,'6683eeac9d6cc20643987e2585e0003e6b479476');assert.equal(manifest.license,'Apache-2.0');
env.allowRemoteModels=false;env.allowLocalModels=true;env.localModelPath='/models/';env.useFSCache=false;env.useBrowserCache=false;
const frozen=qualityCases.filter(c=>c.role!=='coding'),cases=[...frozen,...extra];assert.equal(cases.length,19);assert.equal(new Set(cases.map(c=>c.id)).size,19);
const evidence={scope:'isolated-cpu-smollm3-review',model:manifest.model,revision:manifest.revision,runtime:'Transformers.js 3.8.1 CPU',network:'docker-none',sha:process.env.GITHUB_SHA,outbound:[],cases:[],passed:false,independentHumanApproval:false,nativeNaturalCompletionVerified:false,productionApproved:false};
let generator;
try{
 generator=await pipeline('text-generation','reviewer',{dtype:'q4',device:'cpu',local_files_only:true});
 for(const c of cases){
  const messages=[{role:'system',content:'/no_think'},{role:'user',content:c.prompt}];
  const start=Date.now(),r=await generator(messages,{max_new_tokens:48,do_sample:false,return_full_text:false});
  const answer=assistantContinuation(r,messages),verdict=frozen.includes(c)?assessQualityCase(c.id,answer):{status:answer.trim()===c.expected?'conforms':'nonconforming'};
  const row={id:c.id,answer,expected:c.expected,verdict,elapsedMs:Date.now()-start};evidence.cases.push(row);console.log('NATIVE CPU REVIEW:',JSON.stringify(row));
 }
 assert(evidence.cases.length===19&&evidence.cases.every(c=>c.verdict.status==='conforms'),'Frozen strict review controls failed');evidence.passed=true;
}catch(e){evidence.failure=String(e);throw e;}
finally{await writeFile('/result/evidence.json',JSON.stringify(evidence,null,2));console.log('CPU REVIEW EVIDENCE:',JSON.stringify(evidence));await generator?.dispose();}
