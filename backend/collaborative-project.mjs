// Operator-provisioned project collaboration. No provider, tool or delivery authority.
import {createHash,randomBytes,createCipheriv,createDecipheriv} from "node:crypto";
import {inspect} from "../site/fact-check/orchestrator.mjs";
const DAY=86400000,MAX=80000;
const hash=s=>createHash("sha256").update(s).digest("hex");
const fail=(status,code)=>{throw Object.assign(Error(code),{status,code});};
const own=(v,keys)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
const projectId=x=>typeof x==="string"&&/^[a-f0-9]{32}$/.test(x);
const subject=x=>typeof x==="string"&&/^github:[1-9][0-9]{0,19}$/.test(x);
const entryId=x=>typeof x==="string"&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(x);
function policy(env,now){
 let raw;try{const text=env.GATEWAY_PROJECT_GRANTS||"[]";if(Buffer.byteLength(text)>32000)throw Error();raw=JSON.parse(text);}catch{fail(503,"project_policy_invalid");}
 if(!Array.isArray(raw)||raw.length>8)fail(503,"project_policy_invalid");
 const ids=new Set();
 for(const p of raw){
  if(!own(p,["id","expires","members"])||!projectId(p.id)||ids.has(p.id)||!Number.isSafeInteger(p.expires)||p.expires>now+30*DAY||!Array.isArray(p.members)||!p.members.length||p.members.length>12)fail(503,"project_policy_invalid");
  ids.add(p.id);const users=new Set();let owners=0;
  for(const m of p.members){
   if(!own(m,["subject","role","expires"])||!subject(m.subject)||users.has(m.subject)||!["owner","editor","viewer"].includes(m.role)||!Number.isSafeInteger(m.expires)||m.expires>p.expires)fail(503,"project_policy_invalid");
   users.add(m.subject);if(m.role==="owner")owners++;
  }
  if(owners!==1)fail(503,"project_policy_invalid");
 }
 return raw;
}
function context({session,env,store,clock=Date.now,checkSession}){
 if(!subject(session?.subject)||!Number.isSafeInteger(session.expires)||session.expires<=clock())fail(401,"identity_required");
 return {session,env,store,clock,checkSession};
}
function membership(c,id){
 if(c.env.GATEWAY_PROJECT_COLLABORATION_ENABLED!=="true")fail(503,"project_collaboration_disabled");
 if(c.session.expires<=c.clock())fail(401,"identity_required");
 const now=c.clock(),p=policy(c.env,now).find(p=>p.id===id&&p.expires>now),m=p?.members.find(m=>m.subject===c.session.subject&&m.expires>now);
 if(!m)fail(404,"project_not_found");
 return {p,m};
}
async function fresh(c,id,role,expires){
 if(c.checkSession)await c.checkSession();
 const current=membership(c,id);
 if(current.m.role!==role||current.p.expires!==expires)fail(409,"project_policy_changed");
}
function cryptoKey(c){
 const raw=c.env.GATEWAY_PROJECT_COLLABORATION_KEY||"",key=Buffer.from(raw,"base64");
 if(key.length!==32||key.toString("base64")!==raw)fail(503,"project_key_unavailable");
 return key;
}
function encode(c,ref,state,revision,expires){
 const plain=Buffer.from(JSON.stringify(state));if(plain.length>MAX)fail(413,"project_size_limit");
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",cryptoKey(c),iv);
 cipher.setAAD(Buffer.from(ref+":"+revision+":"+expires));
 const data=Buffer.concat([cipher.update(plain),cipher.final()]);
 return {revision,expires,sealed:[iv,cipher.getAuthTag(),data].map(b=>b.toString("base64url")).join(".")};
}
function decode(c,ref,row){
 try{
  if(!Number.isSafeInteger(row.revision)||row.revision<1||!Number.isSafeInteger(row.expires)||typeof row.sealed!=="string"||row.sealed.length>MAX*2)throw Error();
  const parts=row.sealed.split("."),[iv,tag,data]=parts.map(x=>Buffer.from(x,"base64url"));
  if(parts.length!==3||iv.length!==12||tag.length!==16||data.length>MAX||[iv,tag,data].some((b,i)=>b.toString("base64url")!==parts[i]))throw Error();
  const d=createDecipheriv("aes-256-gcm",cryptoKey(c),iv);d.setAAD(Buffer.from(ref+":"+row.revision+":"+row.expires));d.setAuthTag(tag);
  const state=JSON.parse(Buffer.concat([d.update(data),d.final()]).toString("utf8"));
  if(!state||typeof state.deleted!=="boolean"||!Array.isArray(state.entries)||state.entries.length>20)throw Error();
  return state;
 }catch{fail(503,"project_state_unavailable");}
}
function entry(raw){
 if(!own(raw,["id","kind","sourceRef","text"])||!entryId(raw.id)||!["requirement","decision","reference","constraint","evidence-note"].includes(raw.kind)||typeof raw.sourceRef!=="string"||!raw.sourceRef.trim()||raw.sourceRef.length>250||/[\x00-\x1f]/.test(raw.sourceRef)||typeof raw.text!=="string"||!raw.text.trim()||raw.text.length>3000)fail(400,"invalid_project_entry");
 if([raw.sourceRef,raw.text].some(s=>inspect(s).findings.some(f=>f.rule==="possible-secret")))fail(400,"possible_project_credential");
 return {...raw,sha256:hash(raw.text)};
}
function view(id,m,row,state,expires){
 return {schema:"gateway.collaborative-project.v1",id,role:m.role,revision:row?.revision??0,expires:Math.min(expires,m.expires,row?.expires??expires),deleted:state.deleted,entries:state.entries,provenance:"member-supplied-unverified",trust:"untrusted-reference-data",modelSharingAuthorized:false,providerRequests:0};
}
export async function collaborativeProject(ctx,action,request){
 const c=context(ctx);
 if(action==="list"){
  if(c.env.GATEWAY_PROJECT_COLLABORATION_ENABLED!=="true")return {enabled:false,projects:[]};
  cryptoKey(c);
  const now=c.clock(),projects=policy(c.env,now).filter(p=>p.expires>now).flatMap(p=>p.members.filter(m=>m.subject===c.session.subject&&m.expires>now).map(m=>({id:p.id,role:m.role,expires:m.expires})));
  if(c.checkSession)await c.checkSession();
  return {enabled:true,projects};
 }
 const keys=action==="read"?["id"]:action==="put"?["id","revision","entry","shareConsent"]:action==="remove"?["id","revision","entryId"]:action==="delete"?["id","revision","confirmDelete"]:null;
 if(!keys)fail(404,"not_found");
 if(!own(request,keys)||!projectId(request.id))fail(400,"invalid_project_request");
 const {p,m}=membership(c,request.id);cryptoKey(c);
 if(typeof c.store?.read!=="function"||typeof c.store?.create!=="function"||typeof c.store?.compareAndSwap!=="function")fail(503,"project_store_unavailable");
 const ref="collaboration/"+request.id,row=await c.store.read(ref);
 // Never reuse a project ID for a different group. A changed expiry requires a new ID.
 if(row&&row.expires!==p.expires)fail(409,"project_expiry_changed");
 const state=row?decode(c,ref,row):{deleted:false,entries:[]};
 if(action==="read"){await fresh(c,request.id,m.role,p.expires);return view(request.id,m,row,state,p.expires);}
 if(m.role==="viewer"||action==="delete"&&m.role!=="owner")fail(403,"project_role_forbidden");
 if(!Number.isSafeInteger(request.revision)||request.revision!==(row?.revision??0))fail(409,"project_revision_conflict");
 if(state.deleted)fail(409,"project_deleted");
 let next;
 if(action==="put"){
  if(request.shareConsent!==true)fail(400,"project_share_consent_required");
  const e=entry(request.entry),entries=state.entries.filter(x=>x.id!==e.id);entries.push(e);
  if(entries.length>20)fail(413,"project_entry_limit");
  next={deleted:false,entries};
 }else if(action==="remove"){
  if(!entryId(request.entryId)||!state.entries.some(x=>x.id===request.entryId))fail(404,"project_entry_not_found");
  next={deleted:false,entries:state.entries.filter(x=>x.id!==request.entryId)};
 }else{
  if(request.confirmDelete!==true)fail(400,"project_delete_confirmation_required");
  next={deleted:true,entries:[]};
 }
 const sealed=encode(c,ref,next,request.revision+1,p.expires);
 // Bounded write reservations; failed competing updates may consume a slot.
 const day=Math.floor(c.clock()/DAY);let reserved=false;
 for(let i=0;i<30;i++)if(await c.store.create("collaboration-rate/"+request.id+"/"+day+"/"+i,{expires:(day+1)*DAY})){reserved=true;break;}
 if(!reserved)fail(429,"project_write_limit");
 await fresh(c,request.id,m.role,p.expires);
 const ok=row?await c.store.compareAndSwap(ref,row.revision,sealed):await c.store.create(ref,sealed);
 if(!ok)fail(409,"project_revision_conflict");
 return view(request.id,m,sealed,next,p.expires);
}
