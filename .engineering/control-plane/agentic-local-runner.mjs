import assert from 'node:assert/strict';
import {env,pipeline} from '@huggingface/transformers';
import {readFile,writeFile} from 'node:fs/promises';
import {assistantContinuation} from './cpu-output-adapter.mjs';
// A fixed, reviewed task is the only input; no remote prompts, tools or shell.
const manifest=JSON.parse(await readFile('/model-manifest.json','utf8'));
assert.equal(manifest.model,'onnx-community/Qwen2.5-Coder-1.5B-Instruct');
assert.equal(manifest.revision,'774cc908b6c2be23bc4e8d4e401e4f8b8fba7daf');
env.allowRemoteModels=false;env.allowLocalModels=true;env.localModelPath='/models/';env.useFSCache=false;env.useBrowserCache=false;
const prompt="Python supervisor currently uses collect(api, track) in ThreadPoolExecutor.map; one exception stops all results. Write only a Python function def collect_track(api, track): which tries to return (True, collect(api, track)), and if Exception occurs returns (False, track[1]). Do not log, expose, or return exception text. Do not import anything or call anything else.";
const messages=[{role:'user',content:prompt}];
let generator;
try{
 generator=await pipeline('text-generation','coder',{dtype:'q4',device:'cpu',local_files_only:true});
 const result=await generator(messages,{max_new_tokens:128,do_sample:false,return_full_text:false});
 const answer=assistantContinuation(result,messages);
 assert(typeof answer==='string'&&answer.length>0&&answer.length<=2000);
 await writeFile('/result/agentic-candidate.json',JSON.stringify({schema:1,model:manifest.model,revision:manifest.revision,head:process.env.GITHUB_SHA,task:'supervisor-partial-failure-isolation',answer,network:'docker-none',nativeInference:true,productionApproved:false},null,2),{flag:'wx'});
 console.log('NATIVE LOCAL AGENT CANDIDATE:',JSON.stringify({task:'supervisor-partial-failure-isolation',model:manifest.model,revision:manifest.revision,answer}));
}finally{await generator?.dispose();}
