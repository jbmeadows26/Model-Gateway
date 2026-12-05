// Evaluation-only runtime adapter. No answer/reference values enter this module.
export async function executeRuntime({request,loadRuntime,progress=()=>{},signal,now=()=>performance.now(),baseUrl,isolated}){
 const {blob,question,budget=96,quality=false,fault=null}=request;
 if(!(blob instanceof Blob)||!blob.size||typeof question!=='string'||!question.trim()||![96,256].includes(budget)||!isolated)throw Error('Invalid isolated GGUF request');
 if(fault!==null&&fault!=='stall-after-token')throw Error('Unknown evaluation fault');
 signal.throwIfAborted();
 const {Wllama}=await loadRuntime();
 const llama=new Wllama({'single-thread/wllama.wasm':new URL('./runtime/single-thread/wllama.wasm',baseUrl).href,'multi-thread/wllama.wasm':new URL('./runtime/multi-thread/wllama.wasm',baseUrl).href},{suppressNativeLog:true});
 try{
  const started=now();await llama.loadModel([blob],{n_threads:2,n_ctx:1024,seed:42});
  signal.throwIfAborted();
  if(!llama.isMultithread())throw Error('Two-thread runtime not active; no silent single-thread fallback');
  const context=llama.getLoadedContextInfo();
  const eosIds=[...new Set([llama.getEOS(),llama.getEOT(),...(context.list_tokens_eog??[])].filter(x=>Number.isSafeInteger(x)&&x>=0))];
  if(!eosIds.length)throw Error('No configured end-of-generation IDs');
  const sample=llama.samplingSample.bind(llama);let lastTokenId=null,sampledTokens=0;
  llama.samplingSample=async()=>{const token=await sample();lastTokenId=token.token;sampledTokens++;return token;};
  const loaded=now();let first=null,last=null,tokens=0;
  const prompt='<｜begin▁of▁sentence｜><｜User｜>'+question+'<｜Assistant｜><think>\n';
  progress({phase:'runtime-loaded',threads:2});
  const output=await llama.createCompletion(prompt,{nPredict:budget,abortSignal:signal,sampling:{temp:0.6,top_p:0.95},onNewToken(){const t=now();first??=t;last=t;tokens++;if(tokens===1){progress({phase:'first-token',generatedTokens:tokens,lastTokenId});if(fault==='stall-after-token'){progress({phase:'stall-after-token',generatedTokens:tokens,lastTokenId});for(;;){}}}}});
  signal.throwIfAborted();
  if(!output.trim()||!tokens)throw Error('No genuine generated tokens');
  const observedEos=Number.isSafeInteger(lastTokenId)&&eosIds.includes(lastTokenId)&&llama.isTokenEOG(lastTokenId);
  if(sampledTokens!==tokens+(observedEos?1:0))throw Error('Inconsistent sampled token accounting');
  const tokenLimitReached=sampledTokens>=budget;
  return {question,output,tokens,generatedTokens:tokens,tokenBudget:budget,quality,loadMs:loaded-started,ttftMs:first-started,decodeTokensPerSecond:tokens>1&&last>first?(tokens-1)*1000/(last-first):null,totalMs:now()-started,threads:2,crossOriginIsolated:isolated,tokenLimitReached,termination:{classification:observedEos?'configured-eos-observed':tokenLimitReached?'budget-exhausted':'unknown-early-stop',lastTokenId,generationEos:eosIds,modelEos:[],tokenizerEos:[],observedEos},sampledTokens,qualityCertified:false};
 }finally{await llama.exit();}
}
