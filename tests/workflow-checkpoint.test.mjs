import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,statSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {openPrivateCheckpoint,digest} from "../scripts/workflow-checkpoint.mjs";
const url="/api/gateway/native/infer",request=n=>({method:"POST",body:JSON.stringify({model:"fixture",prompt:"test "+n,consent:true})});
const response=n=>Response.json({answer:"result "+n,model:"fixture"});
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),"gateway-recovery-")),workspace=join(root,"workspace"),directory=join(root,"private");mkdirSync(workspace);
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const binding=digest({task:"example",subject:"automation:fixture"}),opts={directory,workspace,binding,encryptionKey:Buffer.alloc(32,7).toString("base64")};
 return {root,workspace,directory,binding,opts,open:()=>openPrivateCheckpoint(opts)};
}
test("recorded responses survive a new process-style session without provider calls; new work dispatches once",async t=>{
 const f=fixture(t);let c=f.open(),calls=0;
 const dispatch=async()=>{calls++;return response(calls);};
 assert.equal((await (await c.transport(url,request(1),dispatch)).json()).answer,"result 1");c.close();
 c=f.open();
 try{
  assert.equal((await (await c.transport(url,request(1),dispatch)).json()).answer,"result 1");
  assert.equal((await (await c.transport(url,request(2),dispatch)).json()).answer,"result 2");
  assert.deepEqual(c.finish(),{schema:"gateway.private-checkpoint-summary.v2",replayed:1,dispatched:1,encryption:"aes-256-gcm",validation:"not-executed",billingVerified:false});
  assert.equal(calls,2);assert.equal(statSync(join(f.directory,"journal.json")).mode&0o777,0o600);
 }finally{c.close();}
});
test("uncertain provider failure survives restart and blocks another dispatch",async t=>{
 const f=fixture(t);const c=f.open();let calls=0;
 try{
  await assert.rejects(c.transport(url,request(1),async()=>{calls++;throw Error("lost reply");}));
  await assert.rejects(c.transport(url,request(2),async()=>{calls++;return response(2);}));
  assert.throws(()=>c.finish());assert.equal(calls,1);
 }finally{c.close();}
 assert.throws(f.open,/unresolved/);
});
test("changed binding, active lock, workspace path and stale authorization fail closed",async t=>{
 const f=fixture(t),c=f.open();
 try{
  assert.throws(f.open);
  assert.throws(()=>openPrivateCheckpoint({...f.opts,directory:join(f.workspace,"bad")}),/outside/);
  await assert.rejects(c.transport(url,request(1),()=>{throw Error("must not call");},()=>false),/authorization/);
 }finally{c.close();}
 assert.throws(()=>openPrivateCheckpoint({...f.opts,binding:digest("new task")}),/does not match/);
});
test("recorded provider policy failures replay without resending; changed routing stops",async t=>{
 const f=fixture(t);let c=f.open();
 try{assert.equal((await c.transport(url,request(1),async()=>Response.json({error:"model_identity_mismatch"},{status:502}))).status,502);}finally{c.close();}
 c=f.open();
 try{await assert.rejects(c.transport(url,request(2),()=>{throw Error("must not call");}),/diverged/);}finally{c.close();}
 c=f.open();
 try{assert.equal((await c.transport(url,request(1),()=>{throw Error("must not call");})).status,502);assert.equal(c.finish().replayed,1);}finally{c.close();}
});
test("identical request occurrences remain distinct and replay in order",async t=>{
 const f=fixture(t);let c=f.open(),calls=0;const dispatch=async()=>response(++calls);
 try{await c.transport(url,request(1),dispatch);await c.transport(url,request(1),dispatch);assert.equal(calls,2);}finally{c.close();}
 c=f.open();
 try{
  const values=await Promise.all([c.transport(url,request(1),dispatch),c.transport(url,request(1),dispatch)]);
  assert.deepEqual(await Promise.all(values.map(async x=>(await x.json()).answer)),["result 1","result 2"]);
  assert.equal(c.finish().replayed,2);assert.equal(calls,2);
 }finally{c.close();}
});
test("journal encrypts provider output and request digests",async t=>{
 const f=fixture(t),c=f.open();
 try{
  await c.transport(url,request(9),async()=>response(9));
  const body=readFileSync(join(f.directory,"journal.json"),"utf8");
  assert.ok(!body.includes("test 9"));assert.ok(!body.includes("result 9"));assert.equal(JSON.parse(body).schema,"gateway.private-checkpoint.encrypted.v2");
 }finally{c.close();}
});
test("unclassified server failure is not retried",async t=>{
 const f=fixture(t),c=f.open();
 try{await assert.rejects(c.transport(url,request(1),async()=>Response.json({error:"provider_unavailable"},{status:502})));assert.throws(()=>c.finish());}finally{c.close();}
 assert.throws(f.open,/unresolved/);
});

test("wrong key, missing key, modified ciphertext and legacy plaintext fail closed",async t=>{
 const f=fixture(t);let c=f.open();try{await c.transport(url,request(1),async()=>response(1));}finally{c.close();}
 const path=join(f.directory,"journal.json"),original=readFileSync(path,"utf8");
 assert.throws(()=>openPrivateCheckpoint({...f.opts,encryptionKey:undefined}),/encryption key/);
 assert.throws(()=>openPrivateCheckpoint({...f.opts,encryptionKey:Buffer.alloc(32,8).toString("base64")}),/authentication failed/);
 const raw=JSON.parse(original);raw.data=(raw.data[0]==="A"?"B":"A")+raw.data.slice(1);writeFileSync(path,JSON.stringify(raw));
 assert.throws(f.open,/authentication failed/);assert.equal(readFileSync(path,"utf8"),JSON.stringify(raw));
 writeFileSync(path,JSON.stringify({schema:"gateway.private-checkpoint.v1",binding:f.binding,entries:[]}));
 assert.throws(f.open,/Legacy or unsupported/);
 writeFileSync(path,original);c=f.open();
 try{await c.transport(url,request(1),()=>{throw Error("must not call");});assert.equal(c.finish().replayed,1);}finally{c.close();}
});
test("generic 403 may follow a provider dispatch and must not be replayed",async t=>{
 const f=fixture(t),c=f.open();try{await assert.rejects(c.transport(url,request(1),async()=>Response.json({error:"native_execution_blocked"},{status:403})));assert.throws(()=>c.finish());}finally{c.close();}
 assert.throws(f.open,/unresolved/);
});
test("authorization exception is fatal and cannot be ignored by caller",async t=>{
 const f=fixture(t),c=f.open();try{await assert.rejects(c.transport(url,request(1),()=>{throw Error("must not call");},()=>{throw Error("policy lookup failed");}),/authorization/);assert.throws(()=>c.finish());}finally{c.close();}
});
test("definitive quota rejection is recorded without a second request",async t=>{
 const f=fixture(t);let c=f.open();try{await c.transport(url,request(1),async()=>Response.json({error:"gateway_quota_exhausted"},{status:429}));}finally{c.close();}
 c=f.open();try{assert.equal((await c.transport(url,request(1),()=>{throw Error("must not call");})).status,429);assert.equal(c.finish().replayed,1);}finally{c.close();}
});
