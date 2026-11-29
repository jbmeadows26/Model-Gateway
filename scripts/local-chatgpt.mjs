// Official open-source Sign in with ChatGPT flow; local computer only.
// Credentials remain in the Node process and are never exposed to the browser.
import {createServer} from "node:http";
import {randomBytes,randomUUID,createHash,createPublicKey,verify} from "node:crypto";
import {readFile,mkdir,writeFile,lstat} from "node:fs/promises";
import {homedir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {inspect} from "../site/fact-check/orchestrator.mjs";
export const ORIGIN="http://127.0.0.1:43117",CALLBACK=ORIGIN+"/auth/callback";
const ISSUER="https://auth.openai.com",API="https://api.openai.com/v1";
const TOKEN=ISSUER+"/api/accounts/oauth/token",JWKS=ISSUER+"/.well-known/jwks.json";
const SCOPES="openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const random=()=>randomBytes(32).toString("base64url");
const modelId=s=>typeof s==="string"&&/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(s);
const issuedClient=s=>typeof s==="string"&&/^oaiapp_[A-Za-z0-9_-]{8,240}$/.test(s);
async function bounded(response,max=2000000){
 if(!response.ok)throw Error("HTTP "+response.status);
 if(!response.body)throw Error("Missing response body");
 let length=0;const chunks=[];
 for await(const chunk of response.body){length+=chunk.length;if(length>max)throw Error("Response exceeds local limit");chunks.push(chunk);}
 return Buffer.concat(chunks).toString("utf8");
}
export async function validateIdentity(jwt,clientId,nonce,fetcher=fetch,now=Date.now()){
 if(typeof jwt!=="string"||jwt.length>32000)throw Error("Invalid identity");
 const p=jwt.split(".");if(p.length!==3||p.some(x=>!/^[A-Za-z0-9_-]+$/.test(x)))throw Error("Invalid identity");
 const header=JSON.parse(Buffer.from(p[0],"base64url")),claim=JSON.parse(Buffer.from(p[1],"base64url"));
 if(header.alg!=="RS256"||typeof header.kid!=="string"||header.crit)throw Error("Unsupported identity signature");
 const keys=JSON.parse(await bounded(await fetcher(JWKS,{redirect:"error",signal:AbortSignal.timeout(15000)}),1000000)).keys;
 const candidates=keys.filter(k=>k.kid===header.kid&&k.kty==="RSA"&&(!k.alg||k.alg==="RS256")&&(!k.use||k.use==="sig"));
 if(candidates.length!==1||!verify("RSA-SHA256",Buffer.from(p[0]+"."+p[1]),createPublicKey({key:candidates[0],format:"jwk"}),Buffer.from(p[2],"base64url")))throw Error("Identity verification failed");
 const aud=Array.isArray(claim.aud)?claim.aud:[claim.aud],secs=now/1000;
 if(claim.iss!==ISSUER||!aud.includes(clientId)||(aud.length>1&&claim.azp!==clientId)||claim.nonce!==nonce||typeof claim.sub!=="string"||!claim.sub||!Number.isFinite(claim.exp)||claim.exp<=secs||!Number.isFinite(claim.iat)||claim.iat>secs+5||(claim.nbf!==undefined&&(!Number.isFinite(claim.nbf)||claim.nbf>secs+5)))throw Error("Identity claims rejected");
 return claim.sub;
}
export function parseResponseStream(raw,model){
 let answer="",terminal=null;
 for(const block of raw.split(/\r?\n\r?\n/)){
  const data=block.split(/\r?\n/).filter(l=>l.startsWith("data:")).map(l=>l.slice(5).trimStart()).join("\n");
  if(!data||data==="[DONE]")continue;
  const e=JSON.parse(data);
  if(["response.failed","response.incomplete","error"].includes(e.type))throw Error("Subscription response incomplete or quota exhausted");
  if(e.type==="response.output_text.delta"&&typeof e.delta==="string")answer+=e.delta;
  if(e.type==="response.completed"){if(terminal)throw Error("Duplicate completion");terminal=e.response;}
 }
 if(!terminal||terminal.status!=="completed"||terminal.model!==model||!answer.trim())throw Error("Missing completed exact-model response");
 return {status:"completed",model,answer,usage:terminal.usage||null};
}
export function createAccount({hostId,fetcher=fetch,now=Date.now,registration=null,saveRegistration=async()=>{}}){
 let pending=null,access=null,until=0,confirmed=false,message="",reg=registration,expiryTimer=null;
 const clear=()=>{clearTimeout(expiryTimer);expiryTimer=null;access=null;until=0;confirmed=false;};
 const status=()=>{if(access&&until<=now())clear();return {connected:!!access&&confirmed,confirmed:!!access&&confirmed,message};};
 const disconnect=()=>{pending=null;clear();message="ChatGPT disconnected locally.";};
 const begin=allow=>{
  if(allow!==true)throw Error("Confirm existing-plan-only usage first");
  disconnect();message="";
  const verifier=random(),state=random(),nonce=random(),clientId=reg?.clientId||"dynamic_agent_client";
  pending={verifier,state,nonce,clientId,created:now()};
  const u=new URL(ISSUER+"/api/accounts/authorize");
  u.search=new URLSearchParams({client_id:clientId,...(!reg?{agent_name_hint:"Model Gateway"}:{}),ext_agent_host_id:hostId,response_type:"code",redirect_uri:CALLBACK,scope:SCOPES,resource:API,state,nonce,code_challenge_method:"S256",code_challenge:createHash("sha256").update(verifier).digest("base64url")}).toString();
  return {url:u.href};
 };
 const complete=async query=>{
  const p=pending;
  if(!p||now()-p.created>600000||query.getAll("state").length!==1||query.get("state")!==p.state)throw Error("Invalid authorization state");
  pending=null;
  if(query.has("error")||query.getAll("code").length!==1||query.getAll("client_id").length>1)throw Error("Denied or malformed authorization");
  const code=query.get("code"),clientId=query.get("client_id")||reg?.clientId;
  if(!code||code.length>4096||!issuedClient(clientId)||(reg&&clientId!==reg.clientId))throw Error("Invalid issued registration");
  const form=new URLSearchParams({grant_type:"authorization_code",client_id:clientId,code,code_verifier:p.verifier,redirect_uri:CALLBACK,resource:API});
  const result=JSON.parse(await bounded(await fetcher(TOKEN,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:form,redirect:"error",signal:AbortSignal.timeout(15000)}),1000000));
  const subject=await validateIdentity(result.id_token,clientId,p.nonce,fetcher,now());
  if(reg&&subject!==reg.subject)throw Error("Account differs from existing registration");
  const scopes=typeof result.scope==="string"?result.scope.split(/\s+/):[];
  if(!["resource.invoke","chatgpt.tokens.use.direct"].every(s=>scopes.includes(s))||typeof result.access_token!=="string"||!result.access_token||result.token_type?.toLowerCase()!=="bearer"||!Number.isFinite(result.expires_in)||result.expires_in<=0)throw Error("Plan use not authorized");
  const validated={clientId,subject};await saveRegistration(validated);reg=validated;
  const duration=Math.min(result.expires_in,3600)*1000;
  access=result.access_token;until=now()+duration;confirmed=true;expiryTimer=setTimeout(()=>{clear();message="ChatGPT session expired. Sign in again.";},duration);expiryTimer.unref?.();
  message="Using authorized ChatGPT plan or existing credits. No API-key fallback.";
  return status();
 };
 const auth=()=>{if(!status().connected)throw Error("Account plan authorization required");return {Authorization:"Bearer "+access};};
 const models=async()=>{
  const data=JSON.parse(await bounded(await fetcher(API+"/models",{headers:auth(),redirect:"error",signal:AbortSignal.timeout(15000)})));
  if(!Array.isArray(data.models))throw Error("Invalid account catalog");
  return {models:data.models.filter(m=>m.visibility==="list"&&modelId(m.slug)).map(m=>({id:m.slug,name:typeof m.display_name==="string"?m.display_name.slice(0,200):m.slug}))};
 };
 const infer=async({model,messages,allowPlan},signal)=>{
  if(allowPlan!==true||!modelId(model)||!Array.isArray(messages)||messages.length<1||messages.length>8||messages.some(m=>!["user","assistant","system","developer"].includes(m?.role)||typeof m.content!=="string")||JSON.stringify(messages).length>48000)throw Error("Invalid or unauthorized task");
  // Examine the entire message in bounded overlapping segments, not just its prefix.
  for(const m of messages)for(let i=0;i<m.content.length;i+=11000){const s=m.content.slice(i,i+12000);if(s.trim()&&inspect(s).findings.some(f=>f.rule==="possible-secret"))throw Error("Possible credential in task");}
  const catalog=await models();if(!catalog.models.some(m=>m.id===model))throw Error("Model unavailable on this account");
  const body={model,input:messages.map(m=>({role:m.role==="system"?"developer":m.role,content:m.content})),store:false,stream:true};
  const timeout=AbortSignal.timeout(40000);
  const response=await fetcher(API+"/responses",{method:"POST",headers:{...auth(),"Content-Type":"application/json"},body:JSON.stringify(body),redirect:"error",signal:signal?AbortSignal.any([timeout,signal]):timeout});
  return parseResponseStream(await bounded(response,2000000),model);
 };
 return {status,begin,complete,disconnect,models,infer,fail(){clear();message="ChatGPT authorization failed or was denied. No connection established.";}};
}
const assets=new Set(["index.html","style.css","app.mjs","engine.mjs","orchestrator.mjs"]);
export function createLocalServer({hostId,registration,saveRegistration=async()=>{},fetcher=fetch}){
 const sessions=new Map();let registered=registration;
 const persist=async reg=>{await saveRegistration(reg);registered=reg;};
 const send=(res,code,data)=>{res.writeHead(code,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(data));};
 const readBody=async req=>{if(req.headers["content-type"]?.split(";")[0]!=="application/json")throw Error("Expected JSON");let n=0,parts=[];for await(const chunk of req){n+=chunk.length;if(n>65536)throw Error("Request too large");parts.push(chunk);}return JSON.parse(Buffer.concat(parts));};
 return createServer(async(req,res)=>{
  res.setHeader("Cache-Control","no-store");res.setHeader("Referrer-Policy","no-referrer");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("X-Frame-Options","DENY");
  if(req.headers.host!=="127.0.0.1:43117"){send(res,403,{error:"Loopback only"});return;}
  const url=new URL(req.url,ORIGIN);if(url.origin!==ORIGIN){send(res,403,{error:"Loopback only"});return;}
  const sid=(req.headers.cookie||"").split(";").map(x=>x.trim()).find(x=>x.startsWith("gateway_sid="))?.slice(12);
  let account=sessions.get(sid);
  try{
   if(req.method==="GET"&&(url.pathname==="/"||assets.has(url.pathname.slice(1)))){
    if(url.pathname==="/"&&!account){if(sessions.size>=8){send(res,429,{error:"Restart local runtime to clear unused sessions"});return;}const id=random();account=createAccount({hostId,registration:registered,saveRegistration:persist,fetcher});sessions.set(id,account);res.setHeader("Set-Cookie","gateway_sid="+id+"; HttpOnly; SameSite=Lax; Path=/");}
    const name=url.pathname==="/"?"index.html":url.pathname.slice(1),type=name.endsWith(".mjs")?"text/javascript":name.endsWith(".css")?"text/css":"text/html";
    const file=await readFile(new URL("../site/fact-check/"+name,import.meta.url));
    res.writeHead(200,{"Content-Type":type+"; charset=utf-8"});res.end(file);return;
   }
   if(!account){send(res,403,{error:"Open local workspace first"});return;}
   if(req.method==="GET"&&url.pathname==="/auth/callback"){
    try{await account.complete(url.searchParams);}catch{account.fail();}
    res.writeHead(303,{Location:"/"});res.end();return;
   }
   if(req.headers["sec-fetch-site"]&&req.headers["sec-fetch-site"]!=="same-origin"&&req.headers["sec-fetch-site"]!=="none"){send(res,403,{error:"Cross-site requests rejected"});return;}
   if(req.method==="GET"&&url.pathname==="/local/status"){send(res,200,account.status());return;}
   if(req.method==="GET"&&url.pathname==="/local/models"){send(res,200,await account.models());return;}
   if(req.method==="POST"&&url.pathname.startsWith("/local/")){
    if(req.headers.origin!==ORIGIN){send(res,403,{error:"Origin rejected"});return;}
    const body=await readBody(req);
    if(url.pathname==="/local/start"){send(res,200,account.begin(body.confirmed));return;}
    if(url.pathname==="/local/disconnect"){account.disconnect();send(res,200,account.status());return;}
    if(url.pathname==="/local/infer"){
     const ctl=new AbortController();res.on("close",()=>{if(!res.writableEnded)ctl.abort();});
     send(res,200,await account.infer(body,ctl.signal));return;
    }
   }
   send(res,404,{error:"Not found"});
  }catch(e){if(!res.headersSent)send(res,/authorization|quota|HTTP 429/i.test(e.message)?429:400,{error:"Request unavailable; no fallback executed"});else res.end();}
 });
}
async function main(){
 const dir=join(homedir(),".model-gateway");await mkdir(dir,{recursive:true,mode:0o700});
 const ds=await lstat(dir);if(!ds.isDirectory()||ds.isSymbolicLink()||(process.platform!=="win32"&&(ds.mode&0o077)))throw Error("Local account directory must be private");
 const hostFile=join(dir,"host-id"),regFile=join(dir,"chatgpt-registration.json");
 const safeRead=async f=>{const s=await lstat(f);if(!s.isFile()||s.isSymbolicLink()||(process.platform!=="win32"&&(s.mode&0o077)))throw Error("Unsafe local account metadata");return readFile(f,"utf8");};
 let hostId;try{hostId=(await safeRead(hostFile)).trim();}catch(e){if(e.code!=="ENOENT")throw e;hostId="urn:uuid:"+randomUUID();await writeFile(hostFile,hostId,{mode:0o600,flag:"wx"});}
 if(!/^urn:uuid:[0-9a-f-]{36}$/i.test(hostId))throw Error("Invalid host identity");
 let registration=null;try{registration=JSON.parse(await safeRead(regFile));if(!issuedClient(registration.clientId)||typeof registration.subject!=="string")throw Error("Invalid registration");}catch(e){if(e.code!=="ENOENT")throw e;}
 const saveRegistration=async reg=>{if(registration&&(reg.clientId!==registration.clientId||reg.subject!==registration.subject))throw Error("Account registration differs");if(!registration){await writeFile(regFile,JSON.stringify(reg),{mode:0o600,flag:"wx"});registration=reg;}};
 createLocalServer({hostId,registration,saveRegistration}).listen(43117,"127.0.0.1",()=>console.log("Open "+ORIGIN+" in a browser on this computer. Local runtime only."));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(()=>{console.error("Unable to start the private local account runtime.");process.exitCode=1;});
