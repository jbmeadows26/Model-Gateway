import test from "node:test";
import assert from "node:assert/strict";
import {Readable,Writable} from "node:stream";
import {randomBytes} from "node:crypto";
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import {createToolSession,policyFromEnv} from "../scripts/agent-tools.mjs";
import {createMCPHandler,serveStdio} from "../scripts/mcp-local.mjs";
import {createLocalA2AServer,createA2AHandler} from "../scripts/a2a-local.mjs";
function fixture(allowed=["inspect_source","plan_workflow"],maxCalls=3){
 let now=Date.now();const audit=[];const session=createToolSession({allowed,expires:now+1000,maxCalls,clock:()=>now,audit:e=>audit.push(e)});return {session,audit,expire:()=>now+=1001};
}
const rpc=(id,method,params)=>({jsonrpc:"2.0",id,method,params});
test("policy deny by default, scoped list, no payload retention, expiry and budget",()=>{
 assert.throws(()=>policyFromEnv({}),/disabled/);
 assert.throws(()=>createToolSession({allowed:["shell"],expires:Date.now()+1000}),/invalid/);
 const f=fixture(["inspect_source"],1);
 assert.deepEqual(f.session.list().map(t=>t.name),["inspect_source"]);
 assert.throws(()=>f.session.call("plan_workflow",{kind:"answer"}),/not_authorized/);
 const secret='password = "fixture-secret-123"';const result=f.session.call("inspect_source",{source:secret});
 assert.equal(result.result.findings[0].rule,"possible-secret");assert.equal(result.providerRequests,0);assert.equal(result.validation,"not-executed");
 assert.ok(!JSON.stringify([result,f.audit]).includes(secret));
 assert.throws(()=>f.session.call("inspect_source",{source:"test"}),/budget/);f.expire();assert.throws(()=>f.session.list(),/expired/);
});
test("workflow normalization rejects injected tool permissions and never grants model access",()=>{
 const f=fixture(["validate_workflow"]);
 const workflow={mode:"automatic",kind:"research",strategy:"balanced"};
 assert.equal(f.session.call("validate_workflow",{workflow}).result.steps.length,3);
 assert.throws(()=>f.session.call("validate_workflow",{workflow:{...workflow,allowHosted:true}}),/invalid/);
});
test("MCP handshake requires initialization and exposes only authorized tools",()=>{
 const f=fixture(),h=createMCPHandler(f.session);
 assert.equal(h(rpc(1,"tools/list",{})).error.code,-32002);
 const init=h(rpc(2,"initialize",{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"fixture",version:"1"}}));
 assert.equal(init.result.protocolVersion,"2025-11-25");
 assert.equal(h({jsonrpc:"2.0",method:"notifications/initialized"}),null);
 assert.equal(h(rpc(3,"tools/list",{})).result.tools.length,2);
 const denied=h(rpc(4,"tools/call",{name:"execute_shell",arguments:{command:"never"}}));assert.equal(denied.result.isError,true);
 const result=h(rpc(5,"tools/call",{name:"plan_workflow",arguments:{kind:"engineering"}}));
 const plan=JSON.parse(result.result.content[0].text);
 assert.deepEqual(plan.result.steps.map(({id,role,dependsOn})=>({id,role,dependsOn})),[
  {id:"s1",role:"develop",dependsOn:[]},
  {id:"s2",role:"review",dependsOn:["s1"]},
  {id:"s3",role:"correct",dependsOn:["s1","s2"]}
 ]);
 assert.equal(plan.providerRequests,0);assert.equal(plan.validation,"not-executed");
 assert.equal(h(rpc(6,"resources/read",{})).error.code,-32601);
});
test("MCP stdio handles fragmented, malformed and oversized input without contaminating stdout",async()=>{
 const h=createMCPHandler(fixture().session);let out="";
 const output=new Writable({write(b,e,cb){out+=b.toString();cb();}});
 await serveStdio(Readable.from(['{"json','rpc":"2.0","id":1,"method":"ping"}\n','bad\n','x'.repeat(70000)+'\n','{"jsonrpc":"2.0","id":2,"method":"ping"}\n']),output,h);
 const rows=out.trim().split("\n").map(JSON.parse);assert.deepEqual(rows.map(r=>r.id),[1,null,null,2]);assert.equal(rows[1].error.code,-32700);assert.equal(rows[2].error.code,-32600);
});
const message=(tool,args)=>rpc(1,"SendMessage",{message:{messageId:"fixture",role:"ROLE_USER",parts:[{text:JSON.stringify({tool,arguments:args})}]}});
test("A2A direct message subset rejects task continuation, file parts, streaming and unauthorized tools",()=>{
 const h=createA2AHandler(fixture().session);
 assert.equal(h(rpc(2,"SendStreamingMessage",{})).error.code,-32601);
 assert.equal(h(message("shell",{})).error.code,-32000);
 const m=message("inspect_source",{source:"TODO: fixture"});m.params.message.taskId="other";assert.equal(h(m).error.code,-32602);
 delete m.params.message.taskId;m.params.message.parts.push({url:"https://example.com"});assert.equal(h(m).error.code,-32602);
 const result=h(message("inspect_source",{source:"TODO: fixture"})).result.message;assert.equal(result.role,"ROLE_AGENT");assert.equal(JSON.parse(result.parts[0].text).result.findings[0].rule,"unfinished-work");
});
test("A2A loopback HTTP protects discovery and calls; rejects browser origins and version mismatches",async t=>{
 const f=fixture(),token=randomBytes(32).toString("base64url"),server=createLocalA2AServer({session:f.session,token});
 await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const base="http://127.0.0.1:"+server.address().port,headers={Authorization:"Bearer "+token,"Content-Type":"application/json","A2A-Version":"1.0"};
 assert.equal((await fetch(base+"/.well-known/agent-card.json")).status,401);
 const card=await (await fetch(base+"/.well-known/agent-card.json",{headers})).json();assert.equal(card.supportedInterfaces[0].url,base+"/rpc");assert.equal(card.skills.length,2);assert.ok(!JSON.stringify(card).includes(token));
 const post=h=>fetch(base+"/rpc",{method:"POST",headers:h,body:JSON.stringify(message("plan_workflow",{kind:"answer"}))});
 assert.equal((await post({...headers,Origin:"https://evil.example"})).status,403);
 assert.equal((await post({...headers,"A2A-Version":"0.3"})).status,400);
 const result=await (await post(headers)).json();assert.equal(result.result.message.role,"ROLE_AGENT");
 assert.equal(f.audit.length,1);
});

test("real MCP subprocess refuses default startup and exchanges protocol frames under explicit policy",async()=>{
 const run=env=>new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[fileURLToPath(new URL("../scripts/mcp-local.mjs",import.meta.url))],{env,stdio:["pipe","pipe","pipe"]});
  let stdout="",stderr="";child.stdout.on("data",x=>stdout+=x);child.stderr.on("data",x=>stderr+=x);child.on("error",reject);child.stdin.on("error",()=>{});child.on("close",code=>resolve({code,stdout,stderr}));
  child.stdin.end([rpc(1,"initialize",{protocolVersion:"2025-11-25",capabilities:{},clientInfo:{name:"fixture",version:"1"}}),{jsonrpc:"2.0",method:"notifications/initialized"},rpc(2,"tools/call",{name:"inspect_source",arguments:{source:"TODO: private-source-fixture"}})].map(x=>JSON.stringify(x)).join("\n")+"\n");
 });
 const disabled=await run({});assert.equal(disabled.code,1);assert.equal(disabled.stdout,"");
 const enabled=await run({GATEWAY_LOCAL_AGENT_ENABLED:"true",GATEWAY_LOCAL_AGENT_TOOLS:"inspect_source",GATEWAY_LOCAL_AGENT_EXPIRES:String(Date.now()+60000)});
 assert.equal(enabled.code,0);const rows=enabled.stdout.trim().split("\n").map(JSON.parse);assert.equal(rows.length,2);assert.equal(JSON.parse(rows[1].result.content[0].text).providerRequests,0);assert.ok(!enabled.stdout.includes("private-source-fixture"));assert.ok(!enabled.stderr.includes("private-source-fixture"));
});
