// Read-only discovery. Catalog visibility never authorizes inference or spend.
export const PROVIDERS = Object.freeze({
  openai: {url:"https://api.openai.com/v1/models",env:"OPENAI_API_KEY",docs:"https://developers.openai.com/api/reference/resources/models/methods/list"},
  anthropic: {url:"https://api.anthropic.com/v1/models",env:"ANTHROPIC_API_KEY",docs:"https://platform.claude.com/docs/en/api/models/list",pagination:"anthropic"},
  gemini: {url:"https://generativelanguage.googleapis.com/v1beta/models?pageSize=100",env:"GEMINI_API_KEY",docs:"https://ai.google.dev/api/models",pagination:"gemini"},
  deepseek: {url:"https://api.deepseek.com/models",env:"DEEPSEEK_API_KEY",docs:"https://api-docs.deepseek.com/api/list-models/"},
  groq: {url:"https://api.groq.com/openai/v1/models",env:"GROQ_API_KEY",docs:"https://console.groq.com/docs/models"},
  mistral: {url:"https://api.mistral.ai/v1/models",env:"MISTRAL_API_KEY",docs:"https://docs.mistral.ai/api/endpoint/models"},
  xai: {url:"https://api.x.ai/v1/models",env:"XAI_API_KEY",docs:"https://docs.x.ai/developers/rest-api-reference/inference/models"},
  cerebras: {url:"https://api.cerebras.ai/v1/models",env:"CEREBRAS_API_KEY",docs:"https://inference-docs.cerebras.ai/api-reference/models/list-models"},
  together: {url:"https://api.together.xyz/v1/models",env:"TOGETHER_API_KEY",docs:"https://docs.together.ai/docs/serverless/models"},
  fireworks: {url:"https://api.fireworks.ai/v1/accounts/fireworks/models?pageSize=200",env:"FIREWORKS_API_KEY",docs:"https://docs.fireworks.ai/api-reference/list-models",pagination:"fireworks"},
  alibaba: {url:"https://maas.aliyuncs.com/api/v1/models",env:"DASHSCOPE_API_KEY",docs:"https://docs.modelstudio.console.alibabacloud.com/en/model-studio/list-models",pagination:"alibaba"},
  "hf-router": {url:"https://router.huggingface.co/v1/models",docs:"https://huggingface.co/docs/inference-providers/hub-api"},
  "hf-hub": {url:"https://huggingface.co/api/models?inference_provider=all&limit=500",docs:"https://huggingface.co/docs/inference-providers/hub-api",pagination:"link"}
});
const tasks = {
  "answer-and-reason":{tags:["text-generation","text2text-generation"],tools:[],evaluation:"reasoning accuracy"},
  "fact-check":{tags:["text-generation","text2text-generation"],tools:["evidence retrieval","citation verification"],evaluation:"claim and source accuracy"},
  "research":{tags:["text-generation","text2text-generation"],tools:["search","source retrieval"],evaluation:"grounded synthesis"},
  "develop":{tags:["text-generation","text2text-generation"],tools:["repository access","isolated test runner"],evaluation:"code tests"},
  "examine":{tags:["text-generation","text2text-generation"],tools:["static analysis","isolated test runner"],evaluation:"defect detection"},
  "deliver":{tags:["text-generation"],tools:["approved destination connector"],evaluation:"verified artifact delivery"},
  "automate":{tags:["text-generation"],tools:["scheduler","scoped action tools"],evaluation:"verified task completion"},
  "documents":{tags:["image-to-text","image-text-to-text","document-question-answering","text-generation"],tools:["file parser","artifact exporter"],evaluation:"extraction and layout"},
  "data":{tags:["text-generation"],tools:["SQL or Python execution","validation"],evaluation:"numerical accuracy"},
  "image":{tags:["text-to-image","image-to-image"],tools:["artifact exporter"],evaluation:"visual fidelity"},
  "vision":{tags:["image-text-to-text","image-to-text","object-detection","image-classification"],tools:[],evaluation:"visual accuracy"},
  "video":{tags:["text-to-video","image-to-video","video-to-video"],tools:["artifact exporter"],evaluation:"temporal consistency"},
  "speech":{tags:["automatic-speech-recognition","text-to-speech","audio-to-audio"],tools:["audio processing"],evaluation:"speech fidelity"},
  "retrieval":{tags:["feature-extraction","sentence-similarity","text-ranking"],tools:["document index"],evaluation:"retrieval relevance"},
  "private-local":{tags:[],tools:["device capability probe","local runtime","license check"],evaluation:"on-device execution"}
};
export const TASKS = Object.freeze(tasks);
// Only a server-owned workspace identifier; no arbitrary endpoint or user URL.
export function alibabaWorkspaceOrigin(workspace){
  return typeof workspace==="string"&&/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(workspace)?"https://"+workspace+".ap-southeast-1.maas.aliyuncs.com":null;
}
const validId=x=>typeof x==="string" && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,255}$/.test(x);
const validTags=x=>Array.isArray(x)?x.filter(v=>typeof v==="string"&&/^[a-z0-9-]{1,80}$/.test(v)):[];
const positive=x=>Number.isSafeInteger(x)&&x>0?x:null;
const money=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0?x:null;
function normalize(provider,row){
  if(!row||typeof row!=="object")return null;
  const id=provider==="alibaba"?row.model:provider==="gemini"?row.name?.replace(/^models\//,""):provider==="fireworks"?row.name:row.id;
  if(!validId(id))return null;
  const tags=validTags([row.pipeline_tag]);
  if(provider==="together"&&row.type==="chat")tags.push("text-generation");
  if(provider==="together"&&row.type==="image")tags.push("text-to-image");
  const methods=Array.isArray(row.supportedGenerationMethods)?row.supportedGenerationMethods.filter(x=>typeof x==="string"&&/^[A-Za-z]{1,50}$/.test(x)):[];
  if(methods.includes("embedContent"))tags.push("feature-extraction");
  const modality=x=>Array.isArray(x)?x.filter(v=>["Text","Image","Audio","Video"].includes(v)).map(v=>v.toLowerCase()):[];
  const input=provider==="alibaba"?modality(row.inference_metadata?.request_modality):validTags(row.architecture?.input_modalities),output=provider==="alibaba"?modality(row.inference_metadata?.response_modality):validTags(row.architecture?.output_modalities);
  if(output.includes("text")&&input.includes("text"))tags.push("text-generation");
  if(output.includes("text")&&input.includes("image"))tags.push("image-text-to-text");
  const routes=provider==="hf-router"&&Array.isArray(row.providers)?row.providers.filter(x=>validId(x?.provider)).map(x=>({provider:x.provider,status:x.status==="live"?"listed-live":"unknown",contextLength:positive(x.context_length),reportedPricing:{input:money(x.pricing?.input),output:money(x.pricing?.output)},supportsTools:x.supports_tools===true,supportsStructuredOutput:x.supports_structured_output===true,executionAuthorized:false})):[];
  return {key:provider+":"+id,provider,id,tags:[...new Set(tags)],inputModalities:input,outputModalities:output,reportedMethods:methods,contextLength:positive(provider==="alibaba"?row.model_info?.context_window:row.inputTokenLimit),routes,discoveryStatus:"listed-not-inference-tested",billingStatus:"unknown",commercialStatus:"unreviewed",executionAuthorized:false};
}
async function readJSON(response){
  if(!response.ok)throw Error("http-"+response.status);
  if(!response.body)throw Error("missing-body");
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let size=0,raw="";
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>8_000_000)throw Error("response-limit");raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}
  finally{await reader.cancel().catch(()=>{});}
}
export async function discoverProvider(provider,{credentials={},workspaces={},fetcher=fetch,maxPages=10}={}){
  if(!Object.hasOwn(PROVIDERS,provider))throw Error("Unknown provider");
  if(!Number.isInteger(maxPages)||maxPages<1||maxPages>20)throw Error("Invalid page limit");
  const spec=PROVIDERS[provider],key=spec.env?credentials[provider]:null;
  const base={provider,source:spec.docs,models:[],pages:0};
  if(spec.env&&(typeof key!=="string"||!key.trim()))return {...base,status:"authorization-required"};
  const workspaceOrigin=provider==="alibaba"?alibabaWorkspaceOrigin(workspaces.alibaba):null;
  if(provider==="alibaba"&&!workspaceOrigin)return {...base,status:"authorization-required"};
  const headers={Accept:"application/json"};
  if(key){if(provider==="anthropic"){headers["x-api-key"]=key;headers["anthropic-version"]="2023-06-01";}else if(provider==="gemini")headers["x-goog-api-key"]=key;else headers.Authorization="Bearer "+key;}
  const origin=new URL(provider==="alibaba"?workspaceOrigin+"/api/v1/models?page_no=1&page_size=20":spec.url),seen=new Set(),models=new Map();
  let url=new URL(origin),pages=0;
  try{
    while(url&&pages<maxPages){
      if(url.origin!==origin.origin||url.pathname!==origin.pathname||url.username||url.password||seen.has(url.href))throw Error("invalid-pagination");
      seen.add(url.href);
      const res=await fetcher(url.href,{method:"GET",headers,redirect:"error",signal:AbortSignal.timeout(15000)});
      const data=await readJSON(res);
      const rows=provider==="alibaba"?data?.output?.models:provider==="hf-hub"?data:provider==="gemini"||provider==="fireworks"?data.models:provider==="together"&&Array.isArray(data)?data:data.data;
      if(!Array.isArray(rows))throw Error("invalid-catalog");
      if(provider==="alibaba"){
        const out=data.output,page=Number(url.searchParams.get("page_no"));
        if(data.success!==true||!Number.isSafeInteger(out.total)||out.total<0||out.page_no!==page||out.page_size!==20||rows.length>20||rows.length!==Math.min(20,Math.max(0,out.total-(page-1)*20)))throw Error("invalid-pagination");
      }
      for(const row of rows){const model=normalize(provider,row);if(model)models.set(model.key,model);}
      pages++;
      let next=null;
      if(spec.pagination==="alibaba"&&data.output.page_no*20<data.output.total){
        next=new URL(origin);next.searchParams.set("page_no",String(data.output.page_no+1));
      }else if(spec.pagination==="anthropic"&&data.has_more===true){
        if(!validId(data.last_id))throw Error("invalid-pagination");
        next=new URL(origin);next.searchParams.set("after_id",data.last_id);
      }else if(["gemini","fireworks"].includes(spec.pagination)&&data.nextPageToken){
        if(typeof data.nextPageToken!=="string"||data.nextPageToken.length>2000)throw Error("invalid-pagination");
        next=new URL(origin);next.searchParams.set("pageToken",data.nextPageToken);
      }else if(spec.pagination==="link"){
        const link=res.headers.get("link")?.match(/<([^>]+)>\s*;\s*rel="?next"?/i);
        if(link)next=new URL(link[1],origin);
      }
      url=next;
    }
    return {...base,pages,models:[...models.values()],status:url?"partial-page-limit":"listed-not-inference-tested"};
  }catch{return {...base,pages,models:[...models.values()],status:pages?"partial-source-error":"unavailable",error:"Catalog could not be fully retrieved; no provider response body or credentials retained."};}
}
export function assessCoverage(sources){
  const models=sources.flatMap(s=>s.models);
  return Object.entries(TASKS).map(([task,spec])=>{
    const candidates=models.filter(m=>spec.tags.some(t=>m.tags.includes(t)));
    return {task,candidateRouteCount:candidates.length,distinctListedIds:new Set(candidates.map(m=>m.id)).size,listedProviders:[...new Set(candidates.map(m=>m.provider))],requiredTools:spec.tools,evaluation:spec.evaluation,verifiedExecutableOptions:0,status:"verification-required"};
  });
}
export async function discoverRegistry({credentials={},workspaces={},fetcher=fetch,providers=Object.keys(PROVIDERS),maxPages=10}={}){
  const sources=await Promise.all([...new Set(providers)].map(p=>discoverProvider(p,{credentials,workspaces,fetcher,maxPages})));
  return {schema:"model-gateway.independent-registry.v1",checkedAt:new Date().toISOString(),policy:{inference:false,additionalSpendLimit:0,paidFallback:false},sources,coverage:assessCoverage(sources),limitations:["Catalog metadata is not account entitlement, pricing approval, benchmark or inference evidence.","Model IDs are provider-qualified; identical names across providers are not proof of identical weights.","Coverage measures only reported task tags; unknown capabilities require evaluation.","No model is enabled for dispatch by this registry."]};
}
