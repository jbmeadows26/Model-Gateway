// Read-only discovery. Catalog visibility never authorizes inference or spend.
export const PROVIDERS = Object.freeze({
  openrouter: {url:"https://openrouter.ai/api/v1/models?output_modalities=all",docs:"https://openrouter.ai/docs/api/api-reference/models/get-models"},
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
const validId=x=>typeof x==="string" && /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,255}$/.test(x);
const validTags=x=>Array.isArray(x)?x.filter(v=>typeof v==="string"&&/^[a-z0-9-]{1,80}$/.test(v)):[];
const positive=x=>Number.isSafeInteger(x)&&x>0?x:null;
const money=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0?x:null;
function normalize(provider,row){
  if(!row||typeof row!=="object")return null;
  const id=provider==="gemini"?row.name?.replace(/^models\//,""):provider==="fireworks"?row.name:row.id;
  if(!validId(id)||id.split("/").some(s=>s==="."||s==="..")||provider==="openrouter"&&!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.:-]+$/.test(id))return null;
  const tags=validTags([row.pipeline_tag]);
  if(provider==="together"&&row.type==="chat")tags.push("text-generation");
  if(provider==="together"&&row.type==="image")tags.push("text-to-image");
  const methods=Array.isArray(row.supportedGenerationMethods)?row.supportedGenerationMethods.filter(x=>typeof x==="string"&&/^[A-Za-z]{1,50}$/.test(x)):[];
  if(methods.includes("embedContent"))tags.push("feature-extraction");
  const input=validTags(row.architecture?.input_modalities),output=validTags(row.architecture?.output_modalities);
  if(output.includes("text")&&input.includes("text"))tags.push("text-generation");
  if(output.includes("text")&&input.includes("image"))tags.push("image-text-to-text");
  if(input.includes("text")&&output.includes("image"))tags.push("text-to-image");
  if(input.includes("text")&&output.includes("video"))tags.push("text-to-video");
  if(input.includes("text")&&output.includes("audio"))tags.push("text-to-speech");
  if(input.includes("audio")&&output.includes("text"))tags.push("automatic-speech-recognition");
  const p=row.pricing,price=v=>(typeof v==="number"||typeof v==="string"&&v.trim()!=="")&&Number.isFinite(Number(v))&&Number(v)>=0;
  const listedPrice=provider!=="openrouter"?"unknown":!p||!["prompt","completion"].every(k=>price(p[k]))?"unknown":Object.values(p).some(v=>price(v)&&Number(v)>0)?"nonzero-reported":Object.values(p).every(v=>v==null||price(v)&&Number(v)===0)?"zero-reported":"unknown";
  const routes=provider==="hf-router"&&Array.isArray(row.providers)?row.providers.filter(x=>validId(x?.provider)).map(x=>({provider:x.provider,status:x.status==="live"?"listed-live":"unknown",contextLength:positive(x.context_length),reportedPricing:{input:money(x.pricing?.input),output:money(x.pricing?.output)},supportsTools:x.supports_tools===true,supportsStructuredOutput:x.supports_structured_output===true,executionAuthorized:false})):[];
  return {key:provider+":"+id,provider,id,listedPrice,tags:[...new Set(tags)],inputModalities:input,outputModalities:output,reportedMethods:methods,contextLength:positive(row.inputTokenLimit),routes,discoveryStatus:"listed-not-inference-tested",billingStatus:"unknown",commercialStatus:"unreviewed",executionAuthorized:false};
}
async function readJSON(response,limit=8_000_000){
  if(!response.ok)throw Error("http-"+response.status);
  if(!response.body)throw Error("missing-body");
  const reader=response.body.getReader(),decoder=new TextDecoder();
  let size=0,raw="";
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)throw Error("response-limit");raw+=decoder.decode(value,{stream:true});}return JSON.parse(raw+decoder.decode());}
  finally{await reader.cancel().catch(()=>{});}
}
export async function discoverProvider(provider,{credentials={},fetcher=fetch,maxPages=10}={}){
  if(!Object.hasOwn(PROVIDERS,provider))throw Error("Unknown provider");
  if(!Number.isInteger(maxPages)||maxPages<1||maxPages>20)throw Error("Invalid page limit");
  const spec=PROVIDERS[provider],key=spec.env?credentials[provider]:null;
  const base={provider,source:spec.docs,models:[],pages:0};
  if(spec.env&&(typeof key!=="string"||!key.trim()))return {...base,status:"authorization-required"};
  const headers={Accept:"application/json"};
  if(key){if(provider==="anthropic"){headers["x-api-key"]=key;headers["anthropic-version"]="2023-06-01";}else if(provider==="gemini")headers["x-goog-api-key"]=key;else headers.Authorization="Bearer "+key;}
  const origin=new URL(spec.url),seen=new Set(),models=new Map();
  let url=new URL(origin),pages=0;
  try{
    while(url&&pages<maxPages){
      if(url.origin!==origin.origin||url.pathname!==origin.pathname||url.username||url.password||seen.has(url.href))throw Error("invalid-pagination");
      seen.add(url.href);
      const res=await fetcher(url.href,{method:"GET",headers,redirect:"error",signal:AbortSignal.timeout(15000)});
      const data=await readJSON(res,provider==="openrouter"?16_000_000:8_000_000);
      const rows=provider==="hf-hub"?data:provider==="gemini"||provider==="fireworks"?data.models:provider==="together"&&Array.isArray(data)?data:data.data;
      if(!Array.isArray(rows))throw Error("invalid-catalog");
      for(const row of rows){const model=normalize(provider,row);if(model)models.set(model.key,model);}
      pages++;
      let next=null;
      if(spec.pagination==="anthropic"&&data.has_more===true){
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
export async function discoverRegistry({credentials={},fetcher=fetch,providers=Object.keys(PROVIDERS),maxPages=10}={}){
  const sources=await Promise.all([...new Set(providers)].map(p=>discoverProvider(p,{credentials,fetcher,maxPages})));
  return {schema:"model-gateway.independent-registry.v1",checkedAt:new Date().toISOString(),policy:{inference:false,additionalSpendLimit:0,paidFallback:false},sources,coverage:assessCoverage(sources),limitations:["Catalog metadata is not account entitlement, pricing approval, benchmark or inference evidence.","Model IDs are provider-qualified; identical names across providers are not proof of identical weights.","Coverage measures only reported task tags; unknown capabilities require evaluation.","No model is enabled for dispatch by this registry."]};
}
