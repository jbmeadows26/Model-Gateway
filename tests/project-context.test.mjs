import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,mkdirSync,rmSync,readFileSync,writeFileSync,renameSync,symlinkSync,linkSync,statSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomBytes} from "node:crypto";
import {sealProjectContext,projectManifest,createContextScope,revokeProjectContext} from "../scripts/project-context.mjs";
import {createToolSession,policyFromEnv} from "../scripts/agent-tools.mjs";
import {createMCPHandler} from "../scripts/mcp-local.mjs";
import {createA2AHandler} from "../scripts/a2a-local.mjs";
function fixture(t){
 const root=mkdtempSync(join(tmpdir(),"gateway-context-")),workspace=join(root,"workspace"),dir=join(root,"private");mkdirSync(workspace);mkdirSync(dir,{mode:0o700});t.after(()=>rmSync(root,{recursive:true,force:true}));
 let now=Date.now();const clock=()=>now,file=join(dir,"project.enc"),key=randomBytes(32).toString("base64"),raw={schema:"gateway.project-context.v1",projectId:"project-a",expires:now+60000,entries:[{id:"req",kind:"requirement",sourceRef:"Owner decision 1",text:"Private requirement fixture."},{id:"other",kind:"reference",sourceRef:"Owner note 2",text:"Unshared private note."}]};
 const opts={file,workspace,key,clock};const seal=()=>sealProjectContext(raw,opts);
 const scope=(m,extra={})=>createContextScope({...opts,projectId:raw.projectId,revision:m.revision,entries:["req"],...extra});
 return {root,workspace,dir,file,key,raw,opts,seal,scope,expire:()=>now+=60001,clock};
}
test("encrypted bundle contains no plaintext, is immutable, and metadata has exact digest",t=>{
 const f=fixture(t),m=f.seal(),cipher=readFileSync(f.file,"utf8");
 assert.ok(!cipher.includes("Private requirement"));assert.ok(!cipher.includes("project-a"));assert.equal(statSync(f.file).mode&0o777,0o600);
 assert.equal(projectManifest(f.opts).revision,m.revision);assert.equal(m.entries.length,2);assert.ok(!JSON.stringify(m).includes(f.raw.entries[0].text));
 assert.throws(f.seal);assert.equal(readFileSync(f.file,"utf8"),cipher);
});
test("scoped entry allowlist isolates references and labels content untrusted",t=>{
 const f=fixture(t),m=f.seal(),scope=f.scope(m);
 assert.deepEqual(scope.list().entries.map(e=>e.id),["req"]);assert.throws(()=>scope.get("other"),/not_authorized/);assert.throws(()=>scope.get("../other"),/not_authorized/);
 const result=scope.get("req");assert.equal(result.entry.text,f.raw.entries[0].text);assert.equal(result.trust,"untrusted-reference-data");assert.equal(result.modelSharingAuthorized,false);
 assert.throws(()=>f.scope(m,{projectId:"project-b"}),/project_mismatch/);assert.throws(()=>f.scope(m,{entries:["unknown"]}),/not_authorized/);
});
test("revocation, replacement, tampering and expiry fail closed on each call",t=>{
 const f=fixture(t),m=f.seal(),scope=f.scope(m),old=join(f.dir,"old.enc");renameSync(f.file,old);
 assert.throws(()=>scope.list(),/unavailable/);f.seal();assert.throws(()=>scope.get("req"),/revision_changed/);
 rmSync(f.file);renameSync(old,f.file);assert.equal(scope.get("req").entry.id,"req");
 const bytes=readFileSync(f.file);writeFileSync(f.file,Buffer.concat([bytes,Buffer.from(" ")]));assert.throws(()=>scope.list(),/revision_changed/);
 writeFileSync(f.file,bytes);f.expire();assert.throws(()=>scope.get("req"),/unavailable/);
});
test("private paths, symlinks, hard links, wrong keys and possible credentials rejected",t=>{
 const f=fixture(t),m=f.seal();
 assert.throws(()=>projectManifest({...f.opts,key:randomBytes(32).toString("base64")}),/unavailable/);
 assert.throws(()=>sealProjectContext(f.raw,{...f.opts,file:join(f.workspace,"unsafe")}),/private_path/);
 const symlink=join(f.dir,"link");symlinkSync(f.file,symlink);assert.throws(()=>projectManifest({...f.opts,file:symlink}),/unavailable/);
 const hard=join(f.dir,"hard");linkSync(f.file,hard);assert.throws(()=>f.scope(m),/unavailable/);rmSync(hard);
 assert.throws(()=>sealProjectContext({...f.raw,entries:[{id:"bad",kind:"reference",sourceRef:"note",text:'token = "private-secret-value"'}]},{...f.opts,file:join(f.dir,"bad.enc")}),/credential/);
});
test("MCP and A2A share only explicit project scope and keep audit free of content",t=>{
 const f=fixture(t),m=f.seal(),contextScope=f.scope(m),audit=[],allowed=["list_project_context","read_project_context"],expires=f.clock()+30000;
 assert.throws(()=>createToolSession({allowed,expires,clock:f.clock}),/scope_required/);
 const session=createToolSession({allowed,expires,clock:f.clock,contextScope,audit:e=>audit.push(e)});
 const h=createMCPHandler(session),rpc=(id,method,params)=>({jsonrpc:"2.0",id,method,params});
 h(rpc(1,"initialize",{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"fixture",version:"1"}}));h({jsonrpc:"2.0",method:"notifications/initialized"});
 assert.equal(h(rpc(2,"tools/list",{})).result.tools.length,2);
 const get=id=>h(rpc(3,"tools/call",{name:"read_project_context",arguments:{id}}));
 assert.equal(JSON.parse(get("req").result.content[0].text).result.entry.id,"req");assert.equal(get("other").result.isError,true);
 const a=createA2AHandler(session),result=a(rpc(4,"SendMessage",{message:{messageId:"local",role:"ROLE_USER",parts:[{text:JSON.stringify({tool:"list_project_context",arguments:{}})}]}}));
 assert.equal(JSON.parse(result.result.message.parts[0].text).result.entries.length,1);
 assert.ok(!JSON.stringify(audit).includes("Private requirement"));assert.ok(!JSON.stringify(audit).includes("Owner decision"));
 rmSync(f.file);assert.equal(get("req").result.isError,true);
});
test("project context is never enabled in CI or public artifact mode",()=>{
 const env={GATEWAY_LOCAL_AGENT_ENABLED:"true",GATEWAY_LOCAL_AGENT_TOOLS:"read_project_context"};
 for(const flag of ["CI","GITHUB_ACTIONS","GATEWAY_PUBLIC_ARTIFACT"])assert.throws(()=>policyFromEnv({...env,[flag]:"1"}),/local_only/);
});

test("operator revocation marker denies both transports and restored identical ciphertext",t=>{
 const f=fixture(t),m=f.seal(),scope=f.scope(m),bytes=readFileSync(f.file);
 assert.throws(()=>revokeProjectContext({...f.opts,revision:"a".repeat(64)}),/revision_changed/);
 assert.equal(scope.get("req").entry.id,"req");
 assert.equal(revokeProjectContext({...f.opts,revision:m.revision}).revoked,true);
 assert.equal(statSync(f.file+".revoked").mode&0o777,0o600);
 rmSync(f.file);writeFileSync(f.file,bytes,{mode:0o600});
 assert.throws(()=>scope.get("req"),/revoked/);
 assert.throws(()=>projectManifest(f.opts),/revoked/);
 assert.throws(f.seal,/revoked/);
});
