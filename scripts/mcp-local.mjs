// MCP legacy handshake (2025-11-25), newline-delimited stdio, tools only.
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
import {once} from "node:events";
import {createToolSession,policyFromEnv,validRPC,rpcError,rpcResult} from "./agent-tools.mjs";
const VERSION="2025-11-25",MAX_LINE=65536;
export function createMCPHandler(session){
 let phase="new";
 return r=>{
  if(!validRPC(r))return rpcError(null,-32600,"Invalid request");
  const notification=!Object.hasOwn(r,"id");
  if(notification){if(r.method==="notifications/initialized"&&phase==="initializing")phase="ready";return null;}
  const {id,method,params}=r;
  if(method==="ping")return rpcResult(id,{});
  if(method==="initialize"){
   if(phase!=="new"||!params||typeof params.protocolVersion!=="string"||!params.clientInfo||typeof params.clientInfo.name!=="string"||!params.capabilities||typeof params.capabilities!=="object")return rpcError(id,-32602,"Invalid initialization");
   phase="initializing";
   return rpcResult(id,{protocolVersion:VERSION,capabilities:{tools:{listChanged:false}},serverInfo:{name:"model-gateway-local",version:"1.0.0"},instructions:"Local read-only deterministic tools only. No provider requests or execution."});
  }
  if(phase!=="ready")return rpcError(id,-32002,"Server not initialized");
  if(method==="tools/list"){
   try{return rpcResult(id,{tools:session.list()});}catch{return rpcError(id,-32000,"Tool policy expired");}
  }
  if(method==="tools/call"){
   if(!params||typeof params.name!=="string"||!params.arguments||typeof params.arguments!=="object"||Array.isArray(params.arguments))return rpcError(id,-32602,"Invalid tool call");
   try{return rpcResult(id,{content:[{type:"text",text:JSON.stringify(session.call(params.name,params.arguments))}]});}
   catch(e){return rpcResult(id,{isError:true,content:[{type:"text",text:/^[a-z_]+$/.test(e.code||"")?e.code:"tool_rejected"}]});}
  }
  return rpcError(id,-32601,"Method not found");
 };
}
export async function serveStdio(input,output,handler){
 // Limit bytes before JSON parsing; discard oversized lines without buffering them.
 let chunks=[],size=0,overflow=false;
 const send=async r=>{if(r&&!output.write(JSON.stringify(r)+"\n"))await once(output,"drain");};
 for await(const chunk of input){
  const b=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);
  let offset=0;
  while(offset<b.length){
   const end=b.indexOf(10,offset),piece=b.subarray(offset,end<0?b.length:end);
   size+=piece.length;if(size>MAX_LINE){overflow=true;chunks=[];}
   if(!overflow)chunks.push(piece);
   if(end<0)break;
   if(overflow)await send(rpcError(null,-32600,"Message size limit"));
   else{
    const line=Buffer.concat(chunks).toString("utf8").trim();
    if(line){let parsed;try{parsed=JSON.parse(line);}catch{await send(rpcError(null,-32700,"Parse error"));}
     if(parsed!==undefined)await send(handler(parsed));}
   }
   chunks=[];size=0;overflow=false;offset=end+1;
  }
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{const session=createToolSession({...policyFromEnv(process.env),audit:event=>process.stderr.write(JSON.stringify(event)+"\n")});await serveStdio(process.stdin,process.stdout,createMCPHandler(session));}
 catch{process.stderr.write("Local MCP server refused to start or stopped.\n");process.exitCode=1;}
}
