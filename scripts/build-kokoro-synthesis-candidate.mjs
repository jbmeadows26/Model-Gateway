// QA only: isolated acoustic model, not end-to-end text-to-speech.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='onnx-community/Kokoro-82M-v1.0-ONNX',revision='1939ad2a8e416c0acfeecc08a694d14ef25f2231';
const weights={'onnx/model_quantized.onnx':'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478','voices/af_heart.bin':'d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b'};
const source='acceptance-smollm2',out='acceptance-kokoro-synthesis';assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const identity=await(await get('https://huggingface.co/api/models/'+model+'/revision/'+revision)).json();
assert.equal(identity.id,model);assert.equal(identity.sha,revision);assert.equal(identity.cardData?.license,'apache-2.0');
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(/^license:\s*apache-2\.0\s*$/m.test(card));assert(card.includes('hexgrad/Kokoro-82M'));
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','tokenizer.json','tokenizer_config.json',...Object.keys(weights)];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(weights[path]){assert.equal(kind,'sha256');assert.equal(hash,weights[path]);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<110000000);
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();assert.equal(config.model_type,'style_text_to_speech_2');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
const replace=(s,a,b)=>{assert(s.includes(a),'Pinned shell drift: '+a);return s.replace(a,b);};
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-kokoro-synthesis').replaceAll('eg-local-shell-v1','eg-local-shell-v1-kokoro-synthesis').replaceAll('SmolLM2 135M Instruct','Kokoro acoustic synthesis (evaluation)').replaceAll('value="smollm2"','value="kokoro-synthesis"');
 if(name==='lab.mjs')content=replace(content,'manifest.files.length!==6','manifest.files.length!=='+files.length);
 if(name==='worker.mjs'){
  content=replace(content,'import {env,pipeline}','import {env,StyleTextToSpeech2Model,Tensor}');
  content=replace(content,'pipe=await pipeline("text-generation","'+model+'",{device:"wasm",dtype:"q8",local_files_only:true});','pipe=await StyleTextToSpeech2Model.from_pretrained("'+model+'",{device:"wasm",dtype:"q8",local_files_only:true});');
  const start=content.indexOf('const out=await pipe([{role:'),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(start>=0&&end>start,'Generation shell drift');
  const lines=[
   'const tokens=JSON.parse(data.prompt);',
   'if(!Array.isArray(tokens)||tokens.length<1||tokens.length>200||tokens.some(t=>!Number.isInteger(t)||t<1||t>177))throw Error("Invalid acoustic token fixture.");',
   'const voiceURL=new URL("'+model+'/voices/af_heart.bin",env.localModelPath).href;',
   'const voiceResponse=await env.customCache.match(voiceURL);',
   'if(!voiceResponse)throw Error("Verified voice missing.");',
   'const voice=new Float32Array(await voiceResponse.arrayBuffer());',
   'const style=voice.slice(tokens.length*256,(tokens.length+1)*256);',
   'if(style.length!==256||!style.every(Number.isFinite))throw Error("Invalid voice style.");',
   'const input_ids=new Tensor("int64",BigInt64Array.from([0,...tokens,0],x=>BigInt(x)),[1,tokens.length+2]);',
   'const result=await pipe({input_ids,style:new Tensor("float32",style,[1,256]),speed:new Tensor("float32",[1],[1])});',
   'const samples=result.waveform?.data;',
   'if(!(samples instanceof Float32Array)||samples.length<1200||samples.length>720000||!samples.every(Number.isFinite))throw Error("Invalid native waveform.");',
   'const bytes=new Uint8Array(samples.length*2),view=new DataView(bytes.buffer);',
   'for(let i=0;i<samples.length;i++)view.setInt16(i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);',
   'let binary="";for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));',
   'const answer=JSON.stringify({sampleRate:24000,samples:samples.length,pcm16:btoa(binary)});'
  ];
  content=content.slice(0,start)+lines.join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,candidate:'kokoro-synthesis',task:'phoneme-token-to-waveform',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 conversion declared; exact upstream voice, notices and phonemizer review pending'},null,2));
console.log(JSON.stringify({model,revision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
