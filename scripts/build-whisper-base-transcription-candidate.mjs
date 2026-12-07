// QA only: stage a pinned Whisper browser candidate, never a production asset.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='Xenova/whisper-base',revision='64da57285918e20ea79ea5c88eed7197933abaa8';
const upstream='openai/whisper-base',upstreamRevision='e37978b90ca9030d5170a5c07aadb050351a65bb';
const licenseRevision='64da57285918e20ea79ea5c88eed7197933abaa8';
const weights={
 'onnx/encoder_model_quantized.onnx':'3e345e977b55620a37c0c2b2af0644e019afdfad562dcf71eb929bb7274285f9',
 'onnx/decoder_model_merged_quantized.onnx':'a6beb6baabb66f00b6a686d828c95ffca6146d51900cbad0266cad38f64cf861'
};
const source='acceptance-smollm2',out='acceptance-whisper-base-transcription';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const identity=await(await get('https://huggingface.co/api/models/'+model+'/revision/'+revision)).json();
assert.equal(identity.id,model);assert.equal(identity.sha,revision);
// Both selected artifacts and license are pinned at the same verified revision.
assert.equal(identity.cardData?.license,'apache-2.0');assert(!identity.gated);
const licensed=await(await get('https://huggingface.co/api/models/'+model+'/revision/'+licenseRevision)).json();
assert.equal(licensed.id,model);assert.equal(licensed.sha,licenseRevision);
const licenseCard=await(await get('https://huggingface.co/'+model+'/resolve/'+licenseRevision+'/README.md')).text();
assert(/^license:\s*apache-2\.0\s*$/m.test(licenseCard),'Pinned conversion license missing');
assert(licenseCard.includes(upstream),'Pinned conversion lineage missing');
const original=await(await get('https://huggingface.co/api/models/'+upstream+'/revision/'+upstreamRevision)).json();
assert.equal(original.id,upstream);assert.equal(original.sha,upstreamRevision);assert.equal(original.cardData?.license,'apache-2.0');
const licensedTree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+licenseRevision+'?recursive=true&expand=false')).json();
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','generation_config.json','preprocessor_config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','added_tokens.json','merges.txt','vocab.json','normalizer.json',...Object.keys(weights)];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 const licensedFile=licensedTree.find(x=>x.path===path&&x.type==='file');
 assert(licensedFile,'No artifact under explicitly licensed revision: '+path);
 assert.equal(licensedFile.size,f.size,'Licensed artifact size differs: '+path);
 assert.equal(licensedFile.lfs?.oid??licensedFile.oid,hash,'Licensed artifact digest differs: '+path);
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(weights[path]){assert.equal(kind,'sha256');assert.equal(hash,weights[path]);assert.equal(f.size,path.includes('encoder')?23200850:53707539);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<100000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(card.includes(upstream),'Conversion lineage not documented');
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'whisper');assert(config.architectures?.includes('WhisperForConditionalGeneration'));
const processor=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/preprocessor_config.json')).json();
assert.equal(processor.sampling_rate,16000);
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
const replace=(s,a,b)=>{assert(s.includes(a),'Pinned shell drift: '+a);return s.replace(a,b);};
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-whisper-base-transcription').replaceAll('eg-local-shell-v1','eg-local-shell-v1-whisper-base-transcription').replaceAll('SmolLM2 135M Instruct','Whisper Base (evaluation)').replaceAll('value="smollm2"','value="whisper-base-transcription"');
 if(name==='lab.mjs'){
  content=replace(content,'manifest.files.length!==6','manifest.files.length!=='+files.length);
  content=replace(content,'Apache-2.0 ·','Apache-2.0 artifact declarations · notice review pending ·');
  content=replace(content,'$("run").onclick=()=>{','const audioInput=document.createElement("input");audioInput.type="file";audioInput.id="audio-file";audioInput.accept="audio/wav";audioInput.setAttribute("aria-label","Choose local WAV audio");$("prompt").before(audioInput);$("prompt").hidden=true;\n$("run").onclick=async()=>{');
  content=replace(content,'const prompt=$("prompt").value.trim();if(busy||!installed||!prompt)return;','const file=audioInput.files?.[0];if(busy||!installed||!file)return;');
  content=replace(content,'current.postMessage({prompt});',[
   'try{',
   ' if(file.size>5000000||file.size<44)throw Error("Audio file outside candidate bounds.");',
   ' const audioContext=new OfflineAudioContext(1,16000,16000);',
   ' const decoded=await audioContext.decodeAudioData(await file.arrayBuffer());',
   ' if(decoded.sampleRate!==16000||decoded.duration>30||decoded.duration<0.25)throw Error("Unsupported audio duration or sample rate.");',
   ' const samples=new Float32Array(decoded.length);',
   ' for(let channel=0;channel<decoded.numberOfChannels;channel++){const values=decoded.getChannelData(channel);for(let i=0;i<samples.length;i++)samples[i]+=values[i]/decoded.numberOfChannels;}',
   ' if(worker!==current||!busy)return;',
   ' current.postMessage({audio:samples},[samples.buffer]);',
   '}catch(error){if(worker===current){status("Local audio decode failed: "+error.message);finish(true);}}'
  ].join('\n '));
 }
 if(name==='worker.mjs'){
  content=replace(content,'typeof data?.prompt!=="string"||!data.prompt.trim()||data.prompt.length>2000','!(data?.audio instanceof Float32Array)||data.audio.length<4000||data.audio.length>480000||!data.audio.every(Number.isFinite)');
  content=replace(content,'pipeline("text-generation",','pipeline("automatic-speech-recognition",');
  const generation='const out=await pipe([{role:"user",content:data.prompt}],{max_new_tokens:48,do_sample:false,return_full_text:false});';
  const start=content.indexOf(generation),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(start>=0&&end>start,'Generation shell drift');
  content=content.slice(0,start)+'const out=await pipe(data.audio,{max_new_tokens:128,do_sample:false,return_timestamps:false});\n  const answer=out?.text;\n  if(typeof answer!=="string")throw Error("No native transcript.");\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'LICENSE-DECLARATION-CARD.md'),licenseCard);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,licenseRevision,candidate:'whisper-base-transcription',task:'automatic-speech-recognition',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 HF upstream and matching conversion artifacts; OpenAI original project MIT; notices pending'},null,2));
console.log(JSON.stringify({model,revision,upstream,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
