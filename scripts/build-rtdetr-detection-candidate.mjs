// QA-only, pinned vision package. No production publication.
import assert from 'node:assert/strict';
import {cpSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
const model='onnx-community/rtdetr_v2_r18vd-ONNX',revision='1e28de7a962b74d55513849470a9d6c4e5f7d966';
const upstream='PekingU/rtdetr_v2_r18vd',upstreamRevision='5650961749fa93567c0d46fc7f43ea4f9e914107';
const weights={'onnx/model_quantized.onnx':'4b839c46187b77fc620c770de0be6790637b98afde9b386232b0fcf74382eb3c'};
const source='acceptance-smollm2',out='acceptance-rtdetr-detection';
assert(!existsSync(out));
const base=JSON.parse(readFileSync(join(source,'manifest.json'),'utf8'));
assert.equal(base.model,'HuggingFaceTB/SmolLM2-135M-Instruct');assert.equal(base.revision,'12fd25f77366fa6b3b4b768ec3050bf629380bac');assert.equal(base.runtime,'3.8.1');
const get=async url=>{const res=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(res.ok,'Pinned metadata unavailable: '+res.status);return res;};
const identity=await(await get('https://huggingface.co/api/models/'+model+'/revision/'+revision)).json();
assert.equal(identity.id,model);assert.equal(identity.sha,revision);assert.equal(identity.cardData?.license,'apache-2.0');assert(!identity.gated);
const original=await(await get('https://huggingface.co/api/models/'+upstream+'/revision/'+upstreamRevision)).json();assert.equal(original.id,upstream);assert.equal(original.sha,upstreamRevision);assert.equal(original.cardData?.license,'apache-2.0');assert(!original.gated);
const tree=await(await get('https://huggingface.co/api/models/'+model+'/tree/'+revision+'?recursive=true&expand=false')).json();
const names=['config.json','preprocessor_config.json',...Object.keys(weights)];
const files=names.map(path=>{
 const f=tree.find(x=>x.path===path&&x.type==='file');assert(f,'Missing pinned file '+path);
 const kind=f.lfs?'sha256':'git-sha1',hash=f.lfs?.oid??f.oid;
 assert(Number.isSafeInteger(f.size)&&f.size>0&&f.size<700000000);
 assert((kind==='sha256'?/^[a-f0-9]{64}$/:/^[a-f0-9]{40}$/).test(hash));
 if(weights[path]){assert.equal(kind,'sha256');assert.equal(hash,weights[path]);assert(f.size>20000000&&f.size<22000000);}
 return {path,size:f.size,kind,hash};
});
assert(files.reduce((n,f)=>n+f.size,0)<24000000);
const card=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/README.md')).text();
assert(/^license:\s*apache-2\.0\s*$/m.test(card));
const config=await(await get('https://huggingface.co/'+model+'/resolve/'+revision+'/config.json')).json();
assert.equal(config.model_type,'rt_detr_v2');assert(config.architectures?.some(x=>/^RTDetrV2ForObjectDetection$/i.test(x)));assert.equal(Object.keys(config.id2label).length,80);assert(Object.values(config.id2label).includes('bus'));assert(Object.values(config.id2label).includes('person'));assert(card.includes(upstream));
cpSync(source,out,{recursive:true,errorOnExist:true,force:false});
const replace=(s,a,b)=>{assert(s.includes(a),'Pinned shell drift: '+a);return s.replace(a,b);};
for(const name of ['lab.mjs','worker.mjs','sw.js','index.html']){
 const target=join(out,name);
 let content=readFileSync(target,'utf8').replaceAll(base.model,model).replaceAll(base.revision,revision).replaceAll('eg-local-model-v1-smollm2','eg-local-model-v1-rtdetr-detection').replaceAll('eg-local-shell-v1','eg-local-shell-v1-rtdetr-detection').replaceAll('SmolLM2 135M Instruct','RT-DETRv2 R18 (evaluation)').replaceAll('value="smollm2"','value="rtdetr-detection"');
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
  content=replace(content,'import {env,pipeline}','import {env,pipeline,RawImage}');
  content=replace(content,'data.prompt.length>2000','data.prompt.length>2000||!(data.image instanceof Uint8Array)||!Number.isInteger(data.width)||!Number.isInteger(data.height)||data.width<1||data.height<1||data.width>512||data.height>512||data.image.length!==data.width*data.height*3');
  const start=content.indexOf('pipe=await pipeline('),end=content.indexOf('self.postMessage({type:"result",answer});',start);
  assert(start>=0&&end>start);
  content=content.slice(0,start)+["pipe=await pipeline(\"object-detection\",\"onnx-community/rtdetr_v2_r18vd-ONNX\",{device:\"wasm\",dtype:\"q8\",local_files_only:true});","const image=new RawImage(data.image,data.width,data.height,3);","const out=await pipe(image,{threshold:0.5,percentage:false});","if(!Array.isArray(out)||out.length>300||out.some(x=>typeof x.label!==\"string\"||!x.label||!Number.isFinite(x.score)||x.score<0.5||x.score>1||!x.box||![\"xmin\",\"ymin\",\"xmax\",\"ymax\"].every(k=>Number.isFinite(x.box[k]))||x.box.xmax<=x.box.xmin||x.box.ymax<=x.box.ymin))throw Error(\"Invalid native detections.\");","const answer=JSON.stringify(out);"].join('\n  ')+'\n  '+content.slice(end);
 }
 writeFileSync(target,content);
}
writeFileSync(join(out,'MODEL-CARD.md'),card);
writeFileSync(join(out,'manifest.json'),JSON.stringify({...base,model,revision,files,upstream,upstreamRevision,candidate:'rtdetr-detection',task:'object-detection',productionApproved:false,redistributionApproved:false,distributionMode:'isolated-evaluation',license:'Apache-2.0 declared; exact notices and runtime review pending'},null,2));
console.log(JSON.stringify({model,revision,files,bytes:files.reduce((n,f)=>n+f.size,0),runtime:base.runtime,productionApproved:false}));
