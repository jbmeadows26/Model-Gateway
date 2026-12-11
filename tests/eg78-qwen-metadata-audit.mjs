import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {AutoTokenizer,env} from '@huggingface/transformers';

const sources={
 conversion:{model:'onnx-community/Qwen2.5-0.5B-Instruct',revision:'516c8d04add8a80c5228f32102b57953b8d421a9'},
 upstream:{model:'Qwen/Qwen2.5-0.5B-Instruct',revision:'f0ef055f4ec271c837b6d52bc7a4a94de0789a57'}
};
const files=['tokenizer.json','tokenizer_config.json','generation_config.json','config.json'];
const evidence={scope:'EG78-pinned-metadata-audit',head:process.env.GITHUB_SHA,baseline:'de14eeb6ff492adb06ebba5c0adb6d08232f8ac9',runtime:env.version,nativeInference:false,productionApproved:false,metadata:{},checks:{}};
const get=async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(45000)});assert(r.ok,'Metadata fetch failed '+r.status+' '+url);return r;};
try{
 assert.equal(env.version,'3.8.1');
 const parsed={};
 for(const [key,s] of Object.entries(sources)){
  const identity=await (await get('https://huggingface.co/api/models/'+s.model+'/revision/'+s.revision)).json();
  assert.equal(identity.id,s.model);assert.equal(identity.sha,s.revision);
  const tree=await (await get('https://huggingface.co/api/models/'+s.model+'/tree/'+s.revision+'?recursive=true&expand=false')).json();
  const dir='audit-assets/'+key;await mkdir(dir,{recursive:true});parsed[key]={};evidence.metadata[key]={...s,files:{}};
  for(const name of files){
   const item=tree.find(x=>x.path===name&&x.type==='file');
   assert(item&&Number.isSafeInteger(item.size)&&item.size>0&&item.size<20000000,'Missing/bounded metadata: '+name);
   const bytes=Buffer.from(await (await get('https://huggingface.co/'+s.model+'/resolve/'+s.revision+'/'+name)).arrayBuffer());
   assert.equal(bytes.length,item.size);
   const actual=item.lfs?createHash('sha256').update(bytes).digest('hex'):createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
   assert.equal(actual,item.lfs?.oid??item.oid);
   evidence.metadata[key].files[name]={size:bytes.length,digest:actual};
   await writeFile(dir+'/'+name,bytes);parsed[key][name]=JSON.parse(bytes);
  }
 }
 env.allowRemoteModels=false;env.allowLocalModels=true;env.localModelPath='./';env.useFSCache=false;env.useBrowserCache=false;
 const prompt='Return only the word amber.';
 const expected='<|im_start|>system\nYou are Qwen, created by Alibaba Cloud. You are a helpful assistant.<|im_end|>\n<|im_start|>user\n'+prompt+'<|im_end|>\n<|im_start|>assistant\n';
 for(const key of Object.keys(sources)){
  const p=parsed[key],tokenizer=await AutoTokenizer.from_pretrained('audit-assets/'+key,{local_files_only:true});
  const rendered=tokenizer.apply_chat_template([{role:'user',content:prompt}],{tokenize:false,add_generation_prompt:true});
  const ids=Array.from(tokenizer.encode(rendered,{add_special_tokens:false}));
  evidence.checks[key]={rendered,ids,expectedMatch:rendered===expected,assistantStart:ids.lastIndexOf(151644),endMarkerCount:ids.filter(n=>n===151645).length,generation:p['generation_config.json'],tokenizerSpecial:{eos:p['tokenizer_config.json'].eos_token,pad:p['tokenizer_config.json'].pad_token},modelSpecial:{eos:p['config.json'].eos_token_id,pad:p['config.json'].pad_token_id,bos:p['config.json'].bos_token_id}};
 }
 const a=evidence.checks.conversion,b=evidence.checks.upstream;
 evidence.checks.sameRendered=a.rendered===b.rendered;
 evidence.checks.sameIds=JSON.stringify(a.ids)===JSON.stringify(b.ids);
 evidence.checks.sameGeneration=JSON.stringify(a.generation)===JSON.stringify(b.generation);
 evidence.checks.sameTemplate=parsed.conversion['tokenizer_config.json'].chat_template===parsed.upstream['tokenizer_config.json'].chat_template;
 evidence.checks.sameTokenMap=JSON.stringify(a.tokenizerSpecial)===JSON.stringify(b.tokenizerSpecial);
 evidence.checks.workerOverride={do_sample:false,max_new_tokens:48,return_full_text:false};
 evidence.checks.markerContract=a.expectedMatch&&b.expectedMatch&&a.endMarkerCount===2&&b.endMarkerCount===2&&a.assistantStart>=0&&b.assistantStart>=0;
 evidence.auditCompleted=true;
 console.log(JSON.stringify(evidence));
 assert(evidence.checks.sameRendered&&evidence.checks.sameIds&&evidence.checks.markerContract,'Native template mismatch: investigate before changing generation');
}catch(e){evidence.error=String(e.stack??e);throw e;}
finally{await writeFile('eg78-qwen-metadata-evidence.json',JSON.stringify(evidence,null,2));}
