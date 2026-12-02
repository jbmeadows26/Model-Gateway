import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {collaborativeProject} from "../backend/collaborative-project.mjs";
const id="a".repeat(32),other="b".repeat(32);
function fixture(){
 let now=Date.now();const expires=now+86400000,rows=new Map();
 const grants=[{id,expires,members:[{subject:"github:1",role:"owner",expires},{subject:"github:2",role:"editor",expires},{subject:"github:3",role:"viewer",expires}]},{id:other,expires,members:[{subject:"github:4",role:"owner",expires}]}];
 const env={GATEWAY_PROJECT_COLLABORATION_ENABLED:"true",GATEWAY_PROJECT_COLLABORATION_KEY:randomBytes(32).toString("base64"),GATEWAY_PROJECT_GRANTS:JSON.stringify(grants)};
 const store={read:async k=>{const v=rows.get(k);return v?.expires>now?v:null;},create:async(k,v)=>{if(rows.has(k))return false;rows.set(k,v);return true;},compareAndSwap:async(k,rev,v)=>{if(rows.get(k)?.revision!==rev)return false;rows.set(k,v);return true;}};
 const call=(user,action,data)=>collaborativeProject({session:{subject:"github:"+user,expires:now+3600000},env,store,clock:()=>now},action,data);
 const entry={id:"req",kind:"requirement",sourceRef:"Owner decision",text:"Private project fixture"};
 const put=(user,revision=0,e=entry)=>call(user,"put",{id,revision,entry:e,shareConsent:true});
 return {env,grants,store,rows,call,put,entry,expires,advance:ms=>now+=ms,sync:()=>{env.GATEWAY_PROJECT_GRANTS=JSON.stringify(grants);}};
}
test("project list isolates memberships; disabled pilot grants nothing",async()=>{
 const f=fixture();assert.deepEqual((await f.call(3,"list")).projects.map(x=>x.id),[id]);assert.deepEqual((await f.call(4,"list")).projects.map(x=>x.id),[other]);
 await assert.rejects(f.call(4,"read",{id}),/not_found/);f.env.GATEWAY_PROJECT_COLLABORATION_ENABLED="false";assert.deepEqual(await f.call(1,"list"),{enabled:false,projects:[]});await assert.rejects(f.call(1,"read",{id}),/disabled/);
});
test("shared ciphertext, editor updates, viewer read-only and no model authority",async()=>{
 const f=fixture(),r=await f.put(2);assert.equal(r.revision,1);assert.equal(r.providerRequests,0);assert.equal(r.modelSharingAuthorized,false);
 assert.ok(!JSON.stringify([...f.rows.values()]).includes(f.entry.text));
 const read=await f.call(3,"read",{id});assert.equal(read.entries[0].text,f.entry.text);assert.equal(read.role,"viewer");
 await assert.rejects(f.put(3,1),/forbidden/);await assert.rejects(f.call(2,"delete",{id,revision:1,confirmDelete:true}),/forbidden/);
 assert.equal((await f.call(2,"remove",{id,revision:1,entryId:"req"})).entries.length,0);
});
test("explicit consent, credential rejection and server-owned permissions",async()=>{
 const f=fixture();await assert.rejects(f.call(1,"put",{id,revision:0,entry:f.entry}),/consent/);
 await assert.rejects(f.put(1,0,{...f.entry,text:'password = "fixture-secret-value"'}),/credential/);
 await assert.rejects(f.call(1,"put",{id,revision:0,entry:f.entry,shareConsent:true,role:"owner"}),/invalid/);assert.equal(f.rows.size,0);
});
test("concurrent edits fail on stale revision; deletion is permanent for active project ID",async()=>{
 const f=fixture(),results=await Promise.allSettled([f.put(1),f.put(2)]);assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
 await assert.rejects(f.put(1,0),/revision_conflict/);
 const deleted=await f.call(1,"delete",{id,revision:1,confirmDelete:true});assert.equal(deleted.deleted,true);assert.equal(deleted.entries.length,0);
 await assert.rejects(f.put(2,2),/deleted/);assert.equal((await f.call(3,"read",{id})).deleted,true);
});
test("membership removal, grant expiry and changed project expiry fail closed",async()=>{
 const f=fixture();await f.put(1);f.grants[0].members=f.grants[0].members.filter(m=>m.subject!=="github:2");f.sync();await assert.rejects(f.call(2,"read",{id}),/not_found/);
 f.grants[0].expires+=1000;f.sync();await assert.rejects(f.call(1,"read",{id}),/expiry_changed/);
 f.grants[0].expires=f.expires;f.sync();f.advance(86400001);await assert.rejects(f.call(1,"read",{id}),/not_found/);
});
test("tampered ciphertext and wrong key are unavailable",async()=>{
 const f=fixture();await f.put(1);const k="collaboration/"+id,row=f.rows.get(k);f.rows.set(k,{...row,revision:2});await assert.rejects(f.call(1,"read",{id}),/state_unavailable/);f.rows.set(k,row);
 f.env.GATEWAY_PROJECT_COLLABORATION_KEY=randomBytes(32).toString("base64");await assert.rejects(f.call(1,"read",{id}),/state_unavailable/);
});
test("session revocation immediately before mutation blocks storage",async()=>{
 const f=fixture();await assert.rejects(collaborativeProject({session:{subject:"github:1",expires:f.expires},env:f.env,store:f.store,checkSession:async()=>{throw Error("revoked");}},"put",{id,revision:0,entry:f.entry,shareConsent:true}),/revoked/);assert.equal(f.rows.has("collaboration/"+id),false);
});
