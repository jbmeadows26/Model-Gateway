import {catalog,aihubmixCatalog,DIRECT_MODELS} from "../site/fact-check/engine.mjs";
const sources=[["openrouter",catalog],["aihubmix",aihubmixCatalog]];
const requested=[
 ["Gemma 4",/gemma.4/i],["ERNIE",/ernie/i],["Nemotron",/nemotron/i],["Recursive Flint",/flint/i],["Particle-1",/particle.1/i],["Liquid LFM",/lfm/i],["GLM",/glm/i],["Kimi",/kimi/i],["MiniMax",/minimax/i],["DeepSeek",/deepseek/i],["Qwen",/qwen/i],["Mistral",/mistral/i],["Llama",/llama/i],["GPT-6",/gpt.6/i]
];
const results=await Promise.all(sources.map(async([provider,load])=>{try{return {provider,status:"listed",models:await load()};}catch(e){return {provider,status:"unavailable",error:String(e.message),models:[]};}}));
const all=results.flatMap(x=>x.models);
const coverage=requested.map(([family,re])=>({family,matches:all.filter(x=>re.test(x.id+" "+x.name)).map(x=>({provider:x.provider,id:x.id})),status:all.some(x=>re.test(x.id+" "+x.name))?"listed-not-inference-tested":results.some(x=>x.status==="unavailable")?"unknown-incomplete-source-coverage":"not-listed-by-checked-feeds"}));
console.log(JSON.stringify({schema:"model-gateway.coverage.v1",checkedAt:new Date().toISOString(),sources:results,coverage,directCandidates:DIRECT_MODELS,limitations:["Public catalog status only; no credentials, inference or billing tests.","Other providers, including Pollinations/Azure, require separate verification.","AIHubMix free trial and previously activated quotas differ.","Third-party tracker leads do not authorize dispatch."]},null,2));
if(results.some(x=>x.status!=="listed"))process.exitCode=1;
