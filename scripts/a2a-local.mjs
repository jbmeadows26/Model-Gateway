// A2A 1.0 JSON-RPC local development subset: direct one-shot Message replies only.
// No public listener, remote client, task persistence, file/URL retrieval, or inference.
import {createServer} from "node:http";
import {randomUUID,timingSafeEqual} from "node:crypto";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {createToolSession,policyFromEnv,validRPC,validRPCId,rpcError,rpcResult} from "./agent-tools.mjs";
const MAX_BYTES=65536;
const own=(v,keys)=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k));
function card(session,base){
 return {name:"Model Gateway Local Agent",description:"Local deterministic workflow planning and inspection; no inference, external execution or retained tasks.",version:"1.0.0",supportedInterfaces:[{url:base+"/rpc",protocolBinding:"JSONRPC",protocolVersion:"1.0"}],capabilities:{streaming:false,pushNotifications:false,extendedAgentCard:false},defaultInputModes:["text/plain"],defaultOutputModes:["text/plain"],securitySchemes:{localBearer:{httpAuthSecurityScheme:{scheme:"Bearer"}}},securityRequirements:[{schemes:{localBearer:{list:[]}}}],skills:session.list().map(t=>({id:t.name,name:t.name,description:t.description,tags:["local","read-only"]}))};
}
export function createA2AHandler(session){
 return r=>{
  if(!validRPC(r)||!validRPCId(r.id))return rpcError(null,-32600,"Invalid request");
  if(r.method!=="SendMessage")return rpcError(r.id,-32601,"Unsupported operation");
  const p=r.params,m=p?.message;
  if(!own(p,["message"])||!own(m,["messageId","role","parts"])||typeof m.messageId!=="string"||!m.messageId||m.messageId.length>128||m.role!=="ROLE_USER"||!Array.isArray(m.parts)||m.parts.length!==1||!own(m.parts[0],["text"])||typeof m.parts[0].text!=="string"||m.parts[0].text.length>MAX_BYTES)return rpcError(r.id,-32602,"One standalone text message required");
  let cmd;try{cmd=JSON.parse(m.parts[0].text);}catch{return rpcError(r.id,-32602,"Expected JSON tool request in text part");}
  if(!own(cmd,["tool","arguments"])||typeof cmd.tool!=="string")return rpcError(r.id,-32602,"Invalid tool request");
  try{return rpcResult(r.id,{message:{messageId:randomUUID(),role:"ROLE_AGENT",parts:[{text:JSON.stringify(session.call(cmd.tool,cmd.arguments))}]}});}
  catch(e){return rpcError(r.id,-32000,/^[a-z_]+$/.test(e.code||"")?e.code:"tool_rejected");}
 };
}
export function createLocalA2AServer({session,token}){
 if(typeof token!=="string"||! /^[A-Za-z0-9_-]{43}$/.test(token))throw Error("Dedicated random 32-byte base64url bearer required");
 const expected=Buffer.from("Bearer "+token),handler=createA2AHandler(session);
 const server=createServer({requestTimeout:10000,headersTimeout:5000,maxHeaderSize:8192},async(req,res)=>{
  const send=(status,value)=>{res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});res.end(JSON.stringify(value));};
  try{
   const addr=server.address(),base="http://127.0.0.1:"+addr.port;
   // Reject non-loopback Host, browser origins and forwarded/proxy requests.
   if(req.socket.remoteAddress!=="127.0.0.1"||req.headers.host!=="127.0.0.1:"+addr.port||req.headers.origin!==undefined||req.headers["x-forwarded-for"]!==undefined||req.headers.forwarded!==undefined)return send(403,{error:"local_only"});
   const presented=Buffer.from(req.headers.authorization||"");
   if(presented.length!==expected.length||!timingSafeEqual(presented,expected))return send(401,{error:"authorization_required"});
   if(req.method==="GET"&&req.url==="/.well-known/agent-card.json")return send(200,card(session,base));
   if(req.method!=="POST"||req.url!=="/rpc")return send(404,{error:"not_found"});
   if(req.headers["a2a-version"]!=="1.0"||req.headers["a2a-extensions"]!==undefined||!/^application\/json(?:;|$)/i.test(req.headers["content-type"]||""))return send(400,{error:"unsupported_protocol"});
   const chunks=[];let size=0;
   for await(const b of req){size+=b.length;if(size>MAX_BYTES){send(413,{error:"message_size_limit"});return;}chunks.push(b);}
   let message;try{message=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{return send(200,rpcError(null,-32700,"Parse error"));}
   return send(200,handler(message));
  }catch{if(!res.headersSent)send(503,{error:"local_agent_unavailable"});else res.end();}
 });
 server.maxConnections=8;server.setTimeout(10000,socket=>socket.destroy());return server;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const session=createToolSession({...policyFromEnv(process.env),audit:event=>process.stderr.write(JSON.stringify(event)+"\n")});
  const port=Number(process.env.GATEWAY_LOCAL_A2A_PORT||"43118");if(!Number.isInteger(port)||port<1024||port>65535)throw Error();
  const server=createLocalA2AServer({session,token:process.env.GATEWAY_LOCAL_A2A_TOKEN});
  server.on("error",()=>{process.stderr.write("Local A2A listener unavailable.\n");process.exitCode=1;});
  server.listen(port,"127.0.0.1",()=>process.stderr.write("Local A2A development agent listening on 127.0.0.1:"+port+"\n"));
 }catch{process.stderr.write("Local A2A server refused to start.\n");process.exitCode=1;}
}
