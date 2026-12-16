// Isolated preview download lane. No prompt, account data, token, arbitrary
// URL, or caller-selected revision can cross this boundary.
const base="https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct/resolve/12fd25f77366fa6b3b4b768ec3050bf629380bac/";
const files=Object.freeze(["config.json","generation_config.json","tokenizer.json","tokenizer_config.json","special_tokens_map.json","onnx/model_quantized.onnx"]);
const redirects=new Set(["huggingface.co","cas-bridge.xethub.hf.co","us.aws.cdn.hf.co","cdn-lfs.huggingface.co","cdn-lfs.hf.co","cdn-lfs-us-1.hf.co","cdn-lfs-eu-1.hf.co"]);
let busy=false;
self.onmessage=async({data})=>{
 if(busy)return;
 busy=true;
 try{
  if(!data||Object.keys(data).length!==1||!Number.isInteger(data.index)||data.index<0||data.index>=files.length)throw Error("Invalid fixed artifact request");
  const res=await fetch(base+files[data.index],{method:"GET",credentials:"omit",referrerPolicy:"no-referrer",redirect:"follow",cache:"no-store"});
  const url=new URL(res.url);
  if(!res.ok||url.protocol!=="https:"||!redirects.has(url.hostname)||url.port||url.username||url.password)throw Error("Unapproved artifact response");
  // Limit allocation even if the publisher sends a misleading length header.
  const limit=200000000,reader=res.body?.getReader();if(!reader)throw Error("Unreadable artifact response");
  let length=0;const parts=[];
  try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>limit)throw Error("Artifact too large");parts.push(value);}}
  finally{await reader.cancel().catch(()=>{});}
  const bytes=await new Blob(parts).arrayBuffer();
  self.postMessage({index:data.index,bytes},[bytes]);
 }catch{self.postMessage({error:"Pinned model download failed"});}
 finally{busy=false;}
};