// Operator-owned, immutable, encrypted project context. No network or automatic inference.
import {createHash,randomBytes,createCipheriv,createDecipheriv} from "node:crypto";
import {constants,openSync,closeSync,fstatSync,lstatSync,realpathSync,readSync,writeFileSync,fsyncSync} from "node:fs";
import {resolve,dirname,relative,isAbsolute} from "node:path";
import {pathToFileURL} from "node:url";
import {inspect} from "../site/fact-check/orchestrator.mjs";
const DAY=86400000,MAX_PLAIN=160000,MAX_FILE=240000,SCHEMA="gateway.project-context.encrypted.v1";
const fail=code=>{throw Object.assign(Error(code),{code});};
const own=(v,keys)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
const ident=x=>typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(x);
const hex=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const hash=x=>createHash("sha256").update(x).digest("hex");
const inside=(root,p)=>{const rel=relative(root,p);return rel===""||(!isAbsolute(rel)&&rel!==".."&&!rel.startsWith("../"));};
function privatePath(path,workspace){
 if(typeof path!=="string"||!isAbsolute(path)||path!==resolve(path)||path===dirname(path)||inside(realpathSync(workspace),path))fail("context_private_path_required");
 const dir=dirname(path),st=lstatSync(dir);
 if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0||(typeof process.getuid==="function"&&st.uid!==process.getuid())||realpathSync(dir)!==dir)fail("context_private_directory_required");
 return path;
}
function checkRevocation(file){
 // Any marker (including an invalid file or symlink) is a deny signal.
 try{lstatSync(file+".revoked");}catch(e){if(e.code==="ENOENT")return;throw e;}
 fail("project_context_revoked");
}
function readPrivate(path,workspace,max=MAX_FILE){
 privatePath(path,workspace);
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const st=fstatSync(fd);if(!st.isFile()||st.nlink!==1||(st.mode&0o077)!==0||(typeof process.getuid==="function"&&st.uid!==process.getuid())||st.size<1||st.size>max)fail("context_private_file_required");
  const bytes=Buffer.alloc(st.size+1);let offset=0;
  while(offset<bytes.length){const n=readSync(fd,bytes,offset,bytes.length-offset,null);if(!n)break;offset+=n;}
  if(offset!==st.size)fail("context_file_changed");
  return bytes.subarray(0,offset);
 }finally{closeSync(fd);}
}
function writePrivate(path,workspace,bytes){
 privatePath(path,workspace);
 const fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
 try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
 const dir=openSync(dirname(path),"r");try{fsyncSync(dir);}finally{closeSync(dir);}
}
function keyBytes(value){
 if(typeof value!=="string"||!/^[A-Za-z0-9+/]{43}=$/.test(value))fail("context_key_required");
 const k=Buffer.from(value,"base64");if(k.length!==32||k.toString("base64")!==value)fail("context_key_required");return k;
}
function normalize(raw,now){
 if(!own(raw,["schema","projectId","expires","entries"])||raw.schema!=="gateway.project-context.v1"||!ident(raw.projectId)||!Number.isSafeInteger(raw.expires)||raw.expires<=now||raw.expires-now>30*DAY||!Array.isArray(raw.entries)||!raw.entries.length||raw.entries.length>24)fail("invalid_project_context");
 const ids=new Set(),entries=raw.entries.map(e=>{
  if(!own(e,["id","kind","sourceRef","text"])||!ident(e.id)||ids.has(e.id)||!["requirement","decision","reference","constraint","evidence-note"].includes(e.kind)||typeof e.sourceRef!=="string"||!e.sourceRef.trim()||e.sourceRef.length>250||/[\x00-\x1f]/.test(e.sourceRef)||typeof e.text!=="string"||!e.text.trim()||e.text.length>6000)fail("invalid_context_entry");
  if(inspect(e.text).findings.some(f=>f.rule==="possible-secret")||inspect(e.sourceRef).findings.some(f=>f.rule==="possible-secret"))fail("possible_context_credential");
  ids.add(e.id);return {id:e.id,kind:e.kind,sourceRef:e.sourceRef,text:e.text,sha256:hash(e.text)};
 });
 return {schema:raw.schema,projectId:raw.projectId,expires:raw.expires,entries};
}
export function sealProjectContext(raw,{file,workspace=process.cwd(),key,clock=Date.now}){
 privatePath(file,workspace);checkRevocation(file);
 const state=normalize(raw,clock()),plain=Buffer.from(JSON.stringify(state));if(plain.length>MAX_PLAIN)fail("context_size_limit");
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",keyBytes(key),iv);cipher.setAAD(Buffer.from(SCHEMA));
 const data=Buffer.concat([cipher.update(plain),cipher.final()]);
 const bytes=Buffer.from(JSON.stringify({schema:SCHEMA,iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),data:data.toString("base64")}));
 writePrivate(file,workspace,bytes);
 return manifest(state,hash(bytes));
}
function manifest(state,digest){return {schema:"gateway.project-context.manifest.v1",projectId:state.projectId,revision:digest,expires:state.expires,entries:state.entries.map(({id,kind,sourceRef,sha256})=>({id,kind,sourceRef,sha256})),provenance:"operator-supplied-unverified",providerRequests:0};}
function load({file,workspace,key,clock,revision,projectId}){
 try{
  privatePath(file,workspace);checkRevocation(file);
  const bytes=readPrivate(file,workspace),digest=hash(bytes);
  if(revision!==undefined&&digest!==revision)fail("context_revision_changed");
  const raw=JSON.parse(bytes.toString("utf8"));
  if(!own(raw,["schema","iv","tag","data"])||raw.schema!==SCHEMA||![raw.iv,raw.tag,raw.data].every(x=>typeof x==="string"))fail("invalid_context_envelope");
  const [iv,tag,data]=[raw.iv,raw.tag,raw.data].map(x=>Buffer.from(x,"base64"));
  if(iv.length!==12||tag.length!==16||data.length>MAX_PLAIN||[iv,tag,data].some((x,i)=>x.toString("base64")!==[raw.iv,raw.tag,raw.data][i]))fail("invalid_context_envelope");
  const d=createDecipheriv("aes-256-gcm",keyBytes(key),iv);d.setAAD(Buffer.from(SCHEMA));d.setAuthTag(tag);
  const state=JSON.parse(Buffer.concat([d.update(data),d.final()]).toString("utf8"));
  const canonical=normalize({...state,entries:state.entries.map(({id,kind,sourceRef,text})=>({id,kind,sourceRef,text}))},clock());
  if(JSON.stringify(state)!==JSON.stringify(canonical)||projectId!==undefined&&state.projectId!==projectId)fail("context_project_mismatch");
  checkRevocation(file);return {state,digest};
 }catch(e){if(["context_revision_changed","context_project_mismatch","project_context_revoked"].includes(e.code))throw e;fail("project_context_unavailable");}
}
export function projectManifest({file,workspace=process.cwd(),key,clock=Date.now}){
 const {state,digest}=load({file,workspace,key,clock});return manifest(state,digest);
}
export function revokeProjectContext({file,workspace=process.cwd(),key,revision,clock=Date.now}){
 if(!hex(revision))fail("invalid_context_revision");
 const {digest}=load({file,workspace,key,clock,revision});
 // The private marker remains even if the old ciphertext is later restored.
 writePrivate(file+".revoked",workspace,Buffer.from(JSON.stringify({schema:"gateway.project-context.revocation.v1",revision:digest,at:new Date(clock()).toISOString()})));
 return {revoked:true,revision:digest};
}
export function createContextScope({file,workspace=process.cwd(),key,projectId,revision,entries,clock=Date.now}){
 if(!ident(projectId)||!hex(revision)||!Array.isArray(entries)||!entries.length||entries.length>24||new Set(entries).size!==entries.length||!entries.every(ident))fail("invalid_context_scope");
 keyBytes(key);
 const read=()=>load({file,workspace,key,clock,projectId,revision});
 const initial=read();if(!entries.every(id=>initial.state.entries.some(e=>e.id===id)))fail("context_entry_not_authorized");
 const allowed=new Set(entries);
 return {
  list(){const {state,digest}=read();const m=manifest(state,digest);return {...m,entries:m.entries.filter(e=>allowed.has(e.id))};},
  get(id){if(!allowed.has(id))fail("context_entry_not_authorized");const {state,digest}=read(),e=state.entries.find(x=>x.id===id);
   if(!e)fail("context_entry_not_authorized");
   return {schema:"gateway.project-context.entry.v1",projectId,revision:digest,entry:{...e},trust:"untrusted-reference-data",provenance:"operator-supplied-unverified",modelSharingAuthorized:false,providerRequests:0};
  }
 };
}
export function contextScopeFromEnv(env,{workspace=process.cwd(),clock=Date.now}={}){
 return createContextScope({file:env.GATEWAY_PROJECT_CONTEXT_FILE,key:env.GATEWAY_PROJECT_CONTEXT_KEY,projectId:env.GATEWAY_PROJECT_CONTEXT_ID,revision:env.GATEWAY_PROJECT_CONTEXT_REVISION,entries:(env.GATEWAY_PROJECT_CONTEXT_ENTRIES||"").split(",").filter(Boolean),workspace,clock});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  if(process.env.CI||process.env.GITHUB_ACTIONS||process.env.GATEWAY_PUBLIC_ARTIFACT==="1")fail("private_context_local_only");
  const [action,file,destination]=process.argv.slice(2),workspace=process.cwd(),key=process.env.GATEWAY_PROJECT_CONTEXT_KEY;
  if(action==="seal"&&destination){const raw=JSON.parse(readPrivate(file,workspace,MAX_PLAIN).toString("utf8"));const result=sealProjectContext(raw,{file:destination,workspace,key});console.log(JSON.stringify({projectId:result.projectId,revision:result.revision,expires:result.expires,entryCount:result.entries.length},null,2));}
  else if(action==="manifest"&&!destination){const m=projectManifest({file,workspace,key});console.log(JSON.stringify({projectId:m.projectId,revision:m.revision,expires:m.expires,entries:m.entries.map(({id,kind,sha256})=>({id,kind,sha256}))},null,2));}
  else if(action==="revoke"&&destination){console.log(JSON.stringify(revokeProjectContext({file,workspace,key,revision:destination})));}
  else fail("invalid_context_command");
 }catch{console.error("Project context operation refused; check private paths, key, schema, expiry and permissions.");process.exitCode=1;}
}
