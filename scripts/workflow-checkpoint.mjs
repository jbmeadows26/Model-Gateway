// Opt-in local request journal. Never put prompts or outputs in Git or public CI artifacts.
import {createHash,randomUUID,randomBytes,createCipheriv,createDecipheriv} from "node:crypto";
import {mkdirSync,lstatSync,realpathSync,openSync,closeSync,readFileSync,writeFileSync,fsyncSync,renameSync,unlinkSync,existsSync} from "node:fs";
import {resolve,relative,isAbsolute,join} from "node:path";
export const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const MAX_BYTES=2_000_000,MAX_DISK_BYTES=2_700_000,MAX_ATTEMPTS=12,MAX_RESPONSE=128_000;
const ENCRYPTED_SCHEMA="gateway.private-checkpoint.encrypted.v2";
function keyBytes(key){
 if(typeof key!=="string"||! /^[A-Za-z0-9+/]{43}=$/.test(key))throw Error("Checkpoint requires a dedicated base64-encoded 32-byte encryption key");
 const bytes=Buffer.from(key,"base64");if(bytes.length!==32||bytes.toString("base64")!==key)throw Error("Invalid checkpoint encryption key");return bytes;
}
function encode(state,key,binding){
 const plain=Buffer.from(JSON.stringify(state));if(plain.length>MAX_BYTES)throw Error("Checkpoint size limit");
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",key,iv);cipher.setAAD(Buffer.from(ENCRYPTED_SCHEMA+":"+binding));
 const data=Buffer.concat([cipher.update(plain),cipher.final()]);
 return JSON.stringify({schema:ENCRYPTED_SCHEMA,iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),data:data.toString("base64")});
}
function decode(body,key,binding){
 const raw=JSON.parse(body);if(raw?.schema!==ENCRYPTED_SCHEMA)throw Error("Legacy or unsupported checkpoint: preserve it for manual review; never restart an uncertain request");
 try{
  if(Object.keys(raw).length!==4||typeof raw.iv!=="string"||typeof raw.tag!=="string"||typeof raw.data!=="string")throw Error();
  const iv=Buffer.from(raw.iv,"base64"),tag=Buffer.from(raw.tag,"base64"),data=Buffer.from(raw.data,"base64");
  if(iv.length!==12||tag.length!==16||!data.length||data.length>MAX_BYTES||iv.toString("base64")!==raw.iv||tag.toString("base64")!==raw.tag||data.toString("base64")!==raw.data)throw Error();
  const decipher=createDecipheriv("aes-256-gcm",key,iv);decipher.setAAD(Buffer.from(ENCRYPTED_SCHEMA+":"+binding));decipher.setAuthTag(tag);
  return JSON.parse(Buffer.concat([decipher.update(data),decipher.final()]).toString("utf8"));
 }catch{throw Error("Checkpoint authentication failed: wrong key, binding does not match, or data changed");}
}
const inside=(root,path)=>{const rel=relative(root,path);return rel===""||(!rel.startsWith(".."+"/")&&rel!==".."&&!isAbsolute(rel));};
const privateEntry=(path,directory)=>{
 const s=lstatSync(path);
 if((directory?!s.isDirectory():!s.isFile())||s.isSymbolicLink()||(s.mode&0o077)!==0||(typeof process.getuid==="function"&&s.uid!==process.getuid()))throw Error("Checkpoint must be private and owned by the operator");
 return s;
};
const syncDirectory=path=>{const fd=openSync(path,"r");try{fsyncSync(fd);}finally{closeSync(fd);}};
function save(path,dir,state,key,binding){
 const body=encode(state,key,binding);
 if(Buffer.byteLength(body)>MAX_DISK_BYTES)throw Error("Checkpoint size limit");
 const temp=join(dir,".write-"+randomUUID());
 let fd;
 try{fd=openSync(temp,"wx",0o600);writeFileSync(fd,body);fsyncSync(fd);closeSync(fd);fd=undefined;renameSync(temp,path);syncDirectory(dir);}
 finally{if(fd!==undefined)closeSync(fd);if(existsSync(temp))unlinkSync(temp);}
}
function validate(state,binding){
 if(state?.schema!=="gateway.private-checkpoint.v1"||state.binding!==binding||!Array.isArray(state.entries)||state.entries.length>MAX_ATTEMPTS)throw Error("Checkpoint does not match the current task, identity, approved inventory or implementation");
 const ids=new Set();
 for(const e of state.entries){
  if(!e||typeof e.id!=="string"||!/^[a-f0-9]{64}:[1-9][0-9]?$/.test(e.id)||ids.has(e.id)||e.state!=="recorded"||!Number.isInteger(e.status)||e.status<200||e.status>599||typeof e.body!=="string"||Buffer.byteLength(e.body)>MAX_RESPONSE)throw Error("Checkpoint contains an unresolved or invalid attempt; do not automatically repeat it");
  JSON.parse(e.body);ids.add(e.id);
 }
}
export function openPrivateCheckpoint({directory,workspace,binding,encryptionKey}){
 const key=keyBytes(encryptionKey);
 if(typeof directory!=="string"||!isAbsolute(directory)||typeof binding!=="string"||!/^[a-f0-9]{64}$/.test(binding))throw Error("An absolute private checkpoint directory and valid binding are required");
 const dir=resolve(directory),root=realpathSync(workspace);
 if(inside(root,dir))throw Error("Checkpoint directory must be outside the workspace");
 if(!existsSync(dir))mkdirSync(dir,{mode:0o700});
 privateEntry(dir,true);
 if(realpathSync(dir)!==dir||inside(root,realpathSync(dir)))throw Error("Checkpoint directory must not use symbolic links or reside in the workspace");
 const lock=join(dir,"run.lock"),path=join(dir,"journal.json");
 const fd=openSync(lock,"wx",0o600);closeSync(fd);
 let state;
 try{
  if(existsSync(path)){
   if(privateEntry(path,false).size>MAX_DISK_BYTES)throw Error("Checkpoint size limit");
   state=decode(readFileSync(path,"utf8"),key,binding);validate(state,binding);
  }else{
   state={schema:"gateway.private-checkpoint.v1",binding,entries:[]};save(path,dir,state,key,binding);
  }
 }catch(e){unlinkSync(lock);throw e;}
 const original=new Set(state.entries.map(e=>e.id)),consumed=new Set(),occurrences=new Map();
 let fatal=false,closed=false,replayed=0,dispatched=0;
 const stop=message=>{fatal=true;throw Error(message);};
 return {
  async transport(url,opts,dispatch,authorize=()=>true){
   if(closed||fatal)throw Error("Checkpoint stopped");
   if(url!=="/api/gateway/native/infer"||opts?.method!=="POST")return dispatch(url,opts);
   let authorized=false;try{authorized=authorize()===true;}catch{}
   if(!authorized)return stop("Checkpoint authorization is no longer current");
   let request;try{request=JSON.parse(opts.body);}catch{return stop("Invalid checkpoint request");}
   const hash=digest(request),n=(occurrences.get(hash)||0)+1;occurrences.set(hash,n);
   const id=hash+":"+n,prior=state.entries.find(e=>e.id===id);
   if(prior){
    if(prior.state!=="recorded"||consumed.has(id))return stop("Checkpoint has an unresolved or repeated attempt");
    consumed.add(id);replayed++;
    return new Response(prior.body,{status:prior.status,headers:{"Content-Type":"application/json"}});
   }
   if([...original].some(k=>!consumed.has(k)))return stop("Workflow routing diverged from the recorded requests");
   if(state.entries.length>=MAX_ATTEMPTS)return stop("Checkpoint attempt limit");
   const entry={id,state:"pending"};state.entries.push(entry);
   try{
    save(path,dir,state,key,binding);dispatched++;
    const response=await dispatch(url,opts);
    const body=await response.text();
    if(Buffer.byteLength(body)>MAX_RESPONSE)throw Error("Checkpoint response limit");
    const parsed=JSON.parse(body);
    // Unknown server failures could follow an upstream dispatch. Do not retry.
    const definitivePolicyError=response.status===502&&["unexpected_reported_cost","model_identity_mismatch"].includes(parsed?.error);
    const definitiveRejection=(response.status===429&&["quota_exhausted","gateway_quota_exhausted","account_daily_limit"].includes(parsed?.error))||(response.status===401&&parsed?.error==="identity_required");
    if(!response.ok&&!definitivePolicyError&&!definitiveRejection)throw Error("Uncertain provider outcome");
    Object.assign(entry,{state:"recorded",status:response.status,body});save(path,dir,state,key,binding);
    return new Response(body,{status:response.status,headers:{"Content-Type":"application/json"}});
   }catch{fatal=true;throw Error("Checkpoint stopped: an attempt may have executed; inspect before starting a new run");}
  },
  finish(){
   if(fatal||state.entries.some(e=>e.state!=="recorded")||[...original].some(k=>!consumed.has(k)))throw Error("Checkpoint incomplete or divergent; no successful recovery is claimed");
   return {schema:"gateway.private-checkpoint-summary.v2",replayed,dispatched,encryption:"aes-256-gcm",validation:"not-executed",billingVerified:false};
  },
  close(){if(!closed){closed=true;unlinkSync(lock);}}
 };
}
