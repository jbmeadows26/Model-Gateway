// QA-only, pinned vision package. No production publication.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='onnx-community/Florence-2-base-ft',revision='e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f';
const upstream='microsoft/Florence-2-base-ft',upstreamRevision='f6c1a25888ffc1d945ee8a1a77ac833c7303d46e';
const weights={
 'onnx/decoder_model_merged_quantized.onnx':'f22f52f980c33df0efa15932c2f3db6d9d3595ce6387eca938b8cfe23dc4c641',
 'onnx/embed_tokens_quantized.onnx':'6b2258db1c8ee9b160576ccde3cd3814d83a2edaed0dd1c6ca9ff3c38fa62214',
 'onnx/encoder_model_quantized.onnx':'f4ad7a68f1fb875d3bcf735ea14a7021b7ba7e83baf7cf10289881b4ed6d9b85',
 'onnx/vision_encoder_quantized.onnx':'3b79d54f23f666f731549db23cb070c35a979ce19cbd9720e90e67a78dc9768c'
};
const source='acceptance-smollm2',out='acceptance-florence-ocr';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const identity=await(await get('https://huggingface.co/api/models/'+model+'/revision/'+revision)).json();
assert.equal(identity.id,model);assert.equal(identity.sha,revision);assert.equal(identity.cardData?.license,'mit');
const original=await(await get('https://huggingface.co/api/models/'+upstream+'/revision/'+upstreamRevision)).json();
assert.equal(original.id,upstream);assert.equal(original.sha,upstreamRevision);assert.equal(original.cardData?.license,'mit');
const license=await(await get('https://huggingface.co/'+upstream+'/resolve/'+upstreamRevision+'/LICENSE')).text();
assert(/MIT License/i.test(license)&&/Permission is hereby granted/i.test(license));
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','generation_config.json','preprocessor_config.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','added_tokens.json','merges.txt','vocab.json',...Object.keys(weights)];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(weights[path]){assert.equal(kind,'sha256');assert.equal(hash,weights[path]);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<300000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(/^license:\s*mit\s*$/m.test(card));assert(card.includes(upstream));
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'florence2');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
const replace=(s,a,b)=>{assert(s.includes(a),'Pinned shell drift: '+a);return s.replace(a,b);};
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-florence-ocr').replaceAll('eg-local-shell-v1','eg-local-shell-v1-florence-ocr').replaceAll('SmolLM2 135M Instruct','Florence-2 OCR (evaluation)').replaceAll('value="smollm2"','value="florence-ocr"');
 if(name==='lab.mjs'){
  content=replace(content,'manifest.files.length!==6','manifest.files.length!=='+files.length);
  content=replace(content,'Apache-2.0 ·','MIT upstream and conversion · notice review pending ·');
  content=replace(content,'$("run").onclick=()=>{','const imageInput=document.createElement("input");imageInput.type="file";imageInput.id="image-file";imageInput.accept="image/png,image/jpeg";imageInput.setAttribute("aria-label","Choose local image");$("prompt").before(imageInput);\n$("run").onclick=async()=>{');
  content=replace(content,'const prompt=$("prompt").value.trim();if(busy||!installed||!prompt)return;','const prompt=$("prompt").value.trim(),file=imageInput.files?.[0];if(busy||!installed||!prompt||!file)return;');
  content=replace(content,'current.postMessage({prompt});',[
   'try{',
   ' if(file.size>5000000||file.size<20||!["image/png","image/jpeg"].includes(file.type))throw Error("Invalid image file.");',
   ' const bitmap=await createImageBitmap(file);',
   ' try{',
   '  if(bitmap.width<1||bitmap.height<1||bitmap.width>4096||bitmap.height>4096)throw Error("Unsupported image dimensions.");',
   '  const scale=Math.min(1,512/Math.max(bitmap.width,bitmap.height));',
   '  const width=Math.max(1,Math.round(bitmap.width*scale)),height=Math.max(1,Math.round(bitmap.height*scale));',
   '  const canvas=document.createElement("canvas");canvas.width=width;canvas.height=height;',
   '  const ctx=canvas.getContext("2d",{willReadFrequently:true});ctx.fillStyle="#fff";ctx.fillRect(0,0,width,height);ctx.drawImage(bitmap,0,0,width,height);',
   '  const rgba=ctx.getImageData(0,0,width,height).data,rgb=new Uint8Array(width*height*3);',
   '  for(let i=0,j=0;i<rgba.length;i+=4){rgb[j++]=rgba[i];rgb[j++]=rgba[i+1];rgb[j++]=rgba[i+2];}',
   '  if(worker!==current||!busy)return;',
   '  current.postMessage({prompt,image:rgb,width,height},[rgb.buffer]);',
   ' }finally{bitmap.close();}',
   '}catch(error){if(worker===current){status("Local image decode failed: "+error.message);finish(true);}}'
  ].join('\n '));
 }
 if(name==='worker.mjs'){
  content=replace(content,'import {env,pipeline}','import {env,AutoProcessor,Florence2ForConditionalGeneration,RawImage}');
  content=replace(content,'let pipe;','let modelInstance,processor;');
  content=replace(content,'data.prompt.length>2000','data.prompt.length>2000||!(data.image instanceof Uint8Array)||!Number.isInteger(data.width)||!Number.isInteger(data.height)||data.width<1||data.height<1||data.width>512||data.height>512||data.image.length!==data.width*data.height*3');
  const start=content.indexOf('pipe=await pipeline('),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(start>=0&&end>start,'Pinned generation shell drift');
  content=content.slice(0,start)+[
   'processor=await AutoProcessor.from_pretrained("'+model+'",{local_files_only:true});',
   'modelInstance=await Florence2ForConditionalGeneration.from_pretrained("'+model+'",{device:"wasm",dtype:"q8",local_files_only:true});',
   'const image=new RawImage(data.image,data.width,data.height,3);',
   'if(data.prompt!=="<OCR>")throw Error("Unsupported OCR candidate task.");',
   'const task="<OCR>",prompts=processor.construct_prompts(task);',
   'const inputs=await processor(image,prompts);',
   'const generated=await modelInstance.generate({...inputs,max_new_tokens:64,do_sample:false});',
   'const raw=processor.batch_decode(generated,{skip_special_tokens:false})[0];',
   'const parsed=processor.post_process_generation(raw,task,image.size);',
   'const answer=parsed[task];',
   'if(typeof answer!=="string"||!answer.trim())throw Error("No native vision response.");'
  ].join('\n  ')+'\n  '+content.slice(end);
  content=replace(content,'await pipe?.dispose?.();','await modelInstance?.dispose?.();');
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'UPSTREAM-LICENSE'),license);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'florence-ocr',task:'ocr',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'MIT upstream and conversion declared; exact notices and runtime review pending'},null,2));
console.log(JSON.stringify({model,revision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
