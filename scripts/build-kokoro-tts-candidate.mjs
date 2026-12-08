// QA only: isolated dictionary-backed English text-to-speech.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {parseDictionary,toTokens} from './kokoro-english-phonemes.mjs';
const model='onnx-community/Kokoro-82M-v1.0-ONNX',revision='1939ad2a8e416c0acfeecc08a694d14ef25f2231';
const weights={'onnx/model_quantized.onnx':'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478','voices/af_heart.bin':'d583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b'};
const source='acceptance-smollm2',out='acceptance-kokoro-tts';assert(!existsSync(out));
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
// Pin the complete permissively licensed dictionary and license by Git object identity.
const dictRevision='74790861f652b15e4ac49015a90074ad62a27690';
const dictFiles={'cmudict.dict':'2c0411740cce3e2026a80b90b650d5f6a7258164','LICENSE':'81a0ae8ec00962d2ccce9f93c1dcb17d3cb57abb'};
const assets={};
for(const [name,expected] of Object.entries(dictFiles)){
 const bytes=Buffer.from(await(await get('https://raw.githubusercontent.com/cmusphinx/cmudict/'+dictRevision+'/'+name)).arrayBuffer());
 const gitHash=createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');assert.equal(gitHash,expected,'CMUdict asset integrity: '+name);
 assets[name]=bytes;
}
assert(assets.LICENSE.toString().includes('Carnegie Mellon University'));assert(assets.LICENSE.toString().includes('Redistribution and use in source and binary forms'));
const dictionary=parseDictionary(assets['cmudict.dict'].toString());
const tokenizer=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/tokenizer.json')).json();
const vocab=tokenizer.model?.vocab;assert(vocab&&typeof vocab==='object'&&!Array.isArray(vocab));
for(const word of ['hello','world','sun','shining','sky','blue'])assert(toTokens(word,dictionary,vocab).tokens.length);
const dictionaryDigest=createHash('sha256').update(assets['cmudict.dict']).digest('hex');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
writeFileSync(join(out,'cmudict.dict'),assets['cmudict.dict']);
writeFileSync(join(out,'CMUDICT-LICENSE'),assets.LICENSE);
cpSync('scripts/kokoro-english-phonemes.mjs',join(out,'kokoro-english-phonemes.mjs'));
const replace=(s,a,b)=>{assert(s.includes(a),'Pinned shell drift: '+a);return s.replace(a,b);};
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-kokoro-tts').replaceAll('eg-local-shell-v1','eg-local-shell-v1-kokoro-tts').replaceAll('SmolLM2 135M Instruct','Kokoro English text-to-speech (evaluation)').replaceAll('value="smollm2"','value="kokoro-tts"');
 if(name==='sw.js')content=replace(content,'"manifest.json",...m.runtimeFiles','"manifest.json","cmudict.dict","CMUDICT-LICENSE","kokoro-english-phonemes.mjs",...m.runtimeFiles');
 if(name==='lab.mjs'){
  content=replace(content,'manifest.files.length!==6','manifest.files.length!=='+files.length);
  content=replace(content,'const $=id=>document.getElementById(id);',[
   'const $=id=>document.getElementById(id);',
   'const player=document.createElement("audio");player.id="speech-player";player.controls=true;player.hidden=true;',
   'const download=document.createElement("a");download.id="speech-download";download.download="kokoro-speech.wav";download.textContent="Download WAV";download.hidden=true;',
   '$("answer").after(player,download);$("answer").hidden=true;',
   'let audioURL;',
   'function clearSpeech(){player.pause();player.removeAttribute("src");player.hidden=true;download.removeAttribute("href");download.hidden=true;if(audioURL)URL.revokeObjectURL(audioURL);audioURL=undefined;}',
   'function showSpeech(raw){const r=JSON.parse(raw);const binary=atob(r.pcm16);if(r.sampleRate!==24000||binary.length!==r.samples*2)throw Error("Invalid speech result");const bytes=new Uint8Array(44+binary.length),v=new DataView(bytes.buffer);',
   'const str=(off,s)=>{for(let i=0;i<s.length;i++)bytes[off+i]=s.charCodeAt(i);};str(0,"RIFF");v.setUint32(4,bytes.length-8,true);str(8,"WAVEfmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,24000,true);v.setUint32(28,48000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);str(36,"data");v.setUint32(40,binary.length,true);for(let i=0;i<binary.length;i++)bytes[44+i]=binary.charCodeAt(i);',
   'clearSpeech();audioURL=URL.createObjectURL(new Blob([bytes],{type:"audio/wav"}));player.src=audioURL;download.href=audioURL;player.hidden=false;download.hidden=false;}',
   'addEventListener("pagehide",clearSpeech);'
  ].join('\n'));
  content=replace(content,'busy=true;controls();$("answer").textContent="";status("Loading local model…");','busy=true;controls();clearSpeech();$("answer").textContent="";status("Loading local model…");');
  content=replace(content,'$("answer").textContent=e.data.answer;status("Local response received; quality not certified.");','try{$("answer").textContent=e.data.answer;showSpeech(e.data.answer);status("Local speech ready; quality not certified.");}catch(error){clearSpeech();status(error.message);finish(true);return;}');
  // Expected input rejection is not a failed runtime. Preserve the already-loaded
  // offline module worker; real integrity and inference faults remain fatal.
  content=replace(content,'finish(e.data.type!=="result");','finish(e.data.type!=="result"&&e.data.inputRejected!==true);');
  content=replace(content,'status("Model removed.");','clearSpeech();status("Model removed.");');
  content=replace(content,'status("Local execution cancelled.");','clearSpeech();status("Local execution cancelled.");');
 }
 if(name==='index.html')content=content.replace('maxlength="2000"','maxlength="160"').replace('placeholder="Enter a local task"','placeholder="Enter supported English text"').replace('>Task</label>','>English text (dictionary-backed; unknown words and numbers rejected)</label>');
 if(name==='worker.mjs'){
  content=replace(content,'import {env,pipeline}','import {env,StyleTextToSpeech2Model,Tensor}');
  content='import {parseDictionary,toTokens} from "./kokoro-english-phonemes.mjs";\n'+content;
  content=replace(content,'pipe=await pipeline("text-generation","'+model+'",{device:"wasm",dtype:"q8",local_files_only:true});','pipe=await StyleTextToSpeech2Model.from_pretrained("'+model+'",{device:"wasm",dtype:"q8",local_files_only:true});');
  const start=content.indexOf('const out=await pipe([{role:'),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(start>=0&&end>start,'Generation shell drift');
  const lines=[
   'const dictionaryResponse=await (await caches.open("eg-local-shell-v1-kokoro-tts")).match(new URL("cmudict.dict",import.meta.url).href);',
   'if(!dictionaryResponse)throw Error("Verified dictionary missing.");',
   'const dictionaryBytes=await dictionaryResponse.arrayBuffer();',
   'const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",dictionaryBytes)),x=>x.toString(16).padStart(2,"0")).join("");',
   'if(hash!=="'+dictionaryDigest+'")throw Error("Dictionary integrity failure.");',
   'const lexicon=parseDictionary(new TextDecoder().decode(dictionaryBytes));',
   'const tokenizerResponse=await env.customCache.match(new URL("'+model+'/tokenizer.json",env.localModelPath).href);',
   'if(!tokenizerResponse)throw Error("Verified tokenizer missing.");',
   'const vocab=(await tokenizerResponse.json()).model.vocab;',
   'let converted;try{converted=toTokens(data.prompt,lexicon,vocab);}catch(error){self.postMessage({type:"error",inputRejected:true,message:String(error.message||error).slice(0,240)});return;}',
   'const {phones,tokens}=converted;',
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
   'const answer=JSON.stringify({sampleRate:24000,samples:samples.length,pcm16:btoa(binary),phonemes:phones,tokenCount:tokens.length});'
  ];
  // Complete dictionary/token validation before loading the acoustic ONNX model.
  const validationEnd=lines.findIndex(line=>line.startsWith('const voiceURL='));
  assert(validationEnd>0);
  const loadStart=content.indexOf('  self.postMessage({type:"progress",message:"Initializing private CPU/WASM model…"});');
  assert(loadStart>=0&&loadStart<start,'Pinned runtime initialization drift');
  content=content.slice(0,loadStart)+'  '+lines.slice(0,validationEnd).join('\n  ')+'\n'+content.slice(loadStart,start)+lines.slice(validationEnd).join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,candidate:'kokoro-tts',task:'dictionary-english-text-to-speech',dictionaryRevision:dictRevision,dictionaryDigest,productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 model conversion; CMUdict permissive license included; exact voice/runtime notice review pending'},null,2));
console.log(JSON.stringify({model,revision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
