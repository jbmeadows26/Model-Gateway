// Local open-weight execution boundary. No provider or network fallback.
// The loader must be supplied by the bundled, verified runtime integration.
export function createLocalExecutor({load,models}){
 if(typeof load!=="function"||!Array.isArray(models))throw new TypeError("Invalid local runtime");
 const approved=new Map(models.filter(m=>m.license==="Apache-2.0"&&/^[a-f0-9]{40}$/.test(m.revision)&&m.verified===true).map(m=>[m.id,Object.freeze({...m})]));
 let active=false;
 return Object.freeze({async run(id,prompt,{allowDownload=false,signal,onProgress}={}){
  const model=approved.get(id);
  if(!model)throw Error("Local artifact not approved");
  if(typeof prompt!=="string"||!prompt.trim()||prompt.length>12000)throw Error("Invalid prompt");
  if(active)throw Error("Local runtime busy");
  signal?.throwIfAborted();
  active=true;let session;
  try{
   session=await load(model,{localOnly:!allowDownload,signal,onProgress});
   signal?.throwIfAborted();
   const answer=await session.generate(prompt,{signal,maxNewTokens:512});
   signal?.throwIfAborted();
   if(typeof answer!=="string"||!answer.trim())throw Error("Empty local response");
   return {requestedModel:id,model:id,provider:"device",status:"answered",answer,costBasis:"Local inference"};
  }finally{try{await session?.dispose?.();}finally{active=false;}}
 }});
}
