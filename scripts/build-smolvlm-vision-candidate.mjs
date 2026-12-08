// QA-only, pinned vision package. No production publication.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='HuggingFaceTB/SmolVLM-256M-Instruct',revision='c2bf2d847b92fbb2abe5a5b6e8825c99efcfade2';
const weights={
 'onnx/decoder_model_merged_quantized.onnx':'c3d19fafe563a1277492b94a562eda7c5c01a27373b2ee4cb4e716713d261a93',
 'onnx/embed_tokens_quantized.onnx':'4b919b829fe2bf225e42431230c56891116f0149e5170e36c99bcc0cfae0d2ef',
 'onnx/vision_encoder_quantized.onnx':'f82adc84246fbfe8651038470166385452682cc889538f5106544e622e5f1595'
};
const source='acceptance-smollm2',out='acceptance-smolvlm-vision';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const identity=await(await get('https://huggingface.co/api/models/'+model+'/revision/'+revision)).json();
assert.equal(identity.id,model);assert.equal(identity.sha,revision);assert.equal(identity.cardData?.license,'apache-2.0');
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','generation_config.json','preprocessor_config.json','processor_config.json','chat_template.json','tokenizer.json','tokenizer_config.json','special_tokens_map.json','added_tokens.json','merges.txt','vocab.json',...Object.keys(weights)];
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
assert(/^license:\s*apache-2\.0\s*$/m.test(card));
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'idefics3');
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
const replace=(s,a,b)=>{assert(s.includes(a),'Pinned shell drift: '+a);return s.replace(a,b);};
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-smolvlm-vision').replaceAll('eg-local-shell-v1','eg-local-shell-v1-smolvlm-vision').replaceAll('SmolLM2 135M Instruct','SmolVLM 256M (evaluation)').replaceAll('value="smollm2"','value="smolvlm-vision"');
 if(name==='lab.mjs'){
  content=replace(content,'manifest.files.length!==6','manifest.files.length!=='+files.length);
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
  content=replace(content,'import {env,pipeline}','import {env,AutoProcessor,AutoModelForVision2Seq,RawImage}');
  content=replace(content,'let pipe;','let modelInstance,processor;');
  content=replace(content,'data.prompt.length>2000','data.prompt.length>2000||!(data.image instanceof Uint8Array)||!Number.isInteger(data.width)||!Number.isInteger(data.height)||data.width<1||data.height<1||data.width>512||data.height>512||data.image.length!==data.width*data.height*3');
  const start=content.indexOf('pipe=await pipeline('),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(start>=0&&end>start,'Pinned generation shell drift');
  content=content.slice(0,start)+[
   'processor=await AutoProcessor.from_pretrained("'+model+'",{local_files_only:true});',
   'modelInstance=await AutoModelForVision2Seq.from_pretrained("'+model+'",{device:"wasm",dtype:{embed_tokens:"q8",vision_encoder:"q8",decoder_model_merged:"q8"},local_files_only:true});',
   'const image=new RawImage(data.image,data.width,data.height,3);',
   'const messages=[{role:"user",content:[{type:"image"},{type:"text",text:data.prompt}]}];',
   'const text=processor.apply_chat_template(messages,{add_generation_prompt:true});',
   'const inputs=await processor(text,[image],{do_image_splitting:false});',
   'const generated=await modelInstance.generate({...inputs,max_new_tokens:48,do_sample:false});',
   'const answer=processor.batch_decode(generated.slice(null,[inputs.input_ids.dims.at(-1),null]),{skip_special_tokens:true})[0];',
   'if(typeof answer!=="string"||!answer.trim())throw Error("No native vision response.");'
  ].join('\n  ')+'\n  '+content.slice(end);
  content=replace(content,'await pipe?.dispose?.();','await modelInstance?.dispose?.();');
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,candidate:'smolvlm-vision',task:'image-text-to-text',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 declared; exact notices and runtime review pending'},null,2));
console.log(JSON.stringify({model,revision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
