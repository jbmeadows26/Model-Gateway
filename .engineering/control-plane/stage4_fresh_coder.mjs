import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {env,pipeline} from '@huggingface/transformers';
import {assistantContinuation} from './cpu-output-adapter.mjs';
import {verifyTyped} from './typed-contract-verifier.mjs';
const manifest=JSON.parse(await readFile('/model-manifest.json','utf8'));
assert.equal(manifest.model,'onnx-community/Qwen2.5-Coder-1.5B-Instruct');
assert.equal(manifest.revision,'774cc908b6c2be23bc4e8d4e401e4f8b8fba7daf');
env.allowRemoteModels=false;env.allowLocalModels=true;env.localModelPath='/models/';
env.useFSCache=false;env.useBrowserCache=false;
const messages=[{role:'user',content:"For an engineering assignment's display text, return only a JavaScript function validText(value). Return true exactly when value is a string of length at most 160 UTF-16 code units and is nonblank after trim. Return false otherwise. Use a single return expression. Do not add commentary."}];
let generator;
try{
 generator=await pipeline('text-generation','coder',{dtype:'q4',device:'cpu',local_files_only:true});
 const answer=assistantContinuation(await generator(messages,{max_new_tokens:128,do_sample:false,return_full_text:false}),messages);
 const bytes=Buffer.from(answer,'utf8');assert(bytes.length>0&&bytes.length<=4096);
 await writeFile('/result/candidate.bin',bytes,{flag:'wx'});
 // Preserve raw answer. Only extract an exact whole fenced block or plain text.
 const fence=answer.trim().match(/^```(?:js|javascript)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/);
 const candidate=(fence?fence[1]:answer).trim();
 const typed=verifyTyped({contract:'TEXT',candidate,form:'function',parameter:null,bound:160,key:null});
 const result={role:'multi-model',checkoutHead:process.env.GITHUB_SHA,model:manifest.model,revision:manifest.revision,
  nativeInference:true,historicalReplay:false,rawCandidateSha256:createHash('sha256').update(bytes).digest('hex'),
  typed,contractBound:160,guardCorroborationQualified:false,threeModelQualification:false,
  authorization:'BLOCKED',parityCredit:0,additionalInferenceSpend:0,productionApproved:false};
 await writeFile('/result/result.json',JSON.stringify(result),{flag:'wx'});
 console.log('STAGE4 FRESH NATIVE:',JSON.stringify(result));
 // An abstention or negative result is a failed role check; never manufacture a PASS.
 assert.equal(typed.status,'OBSERVED');assert.equal(typed.verdict,'YES');assert.equal(typed.authorization,'BLOCKED');
}finally{await generator?.dispose();}
