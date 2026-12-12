import assert from 'node:assert/strict';
import {assistantContinuation} from './cpu-output-adapter.mjs';
import {env,pipeline} from '@huggingface/transformers';
import {readFile,writeFile} from 'node:fs/promises';
import {codingCases,gradeCoding} from './qwen3-coding-fixtures.mjs';
import {gradeEngineering} from './qwen3-engineering.mjs';
const manifest=JSON.parse(await readFile('/model-manifest.json','utf8'));
const spec=JSON.parse(await readFile(new URL('./qwen3-engineering.json',import.meta.url),'utf8'));
assert.equal(manifest.revision,'774cc908b6c2be23bc4e8d4e401e4f8b8fba7daf');
env.allowRemoteModels=false;env.allowLocalModels=true;env.localModelPath='/models/';env.useFSCache=false;env.useBrowserCache=false;
const cases=[...codingCases,{id:spec.id,partition:'actual-historical-engineering',prompt:spec.prompt}];
assert.equal(cases.length,10);
const evidence={scope:'isolated-cpu-qwen25-coder-1.5b',model:manifest.model,revision:manifest.revision,runtime:'Transformers.js 3.8.1 CPU',sha:process.env.GITHUB_SHA,network:'docker-none',outbound:[],cases:[],passed:false,independentReview:false,nativeNaturalCompletionVerified:false,productionApproved:false,redistributionApproved:false};
let generator;
try{
 generator=await pipeline('text-generation','coder',{dtype:'q4',device:'cpu',local_files_only:true});
 for(const c of cases){
  const start=Date.now();
  const messages=[{role:'user',content:c.prompt}];
  const result=await generator(messages,{max_new_tokens:96,do_sample:false,return_full_text:false});
  const answer=assistantContinuation(result,messages);
  const verdict=c.id===spec.id?gradeEngineering(answer):gradeCoding(c.id,answer);
  const row={id:c.id,partition:c.partition,answer,verdict,correct:verdict.status==='conforms',elapsedMs:Date.now()-start};evidence.cases.push(row);
  console.log('NATIVE CPU CODING:',JSON.stringify(row));
 }
 assert(evidence.cases.length===10&&evidence.cases.every(x=>x.correct),'Frozen strict controls failed');
 evidence.passed=true;
}catch(e){evidence.failure=String(e);throw e;}
finally{await writeFile('/result/evidence.json',JSON.stringify(evidence,null,2));console.log('CPU CODING EVIDENCE:',JSON.stringify(evidence));await generator?.dispose();}
