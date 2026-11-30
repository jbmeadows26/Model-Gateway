import {getStore} from "@netlify/blobs";
import {makeHandler} from "../../backend/gateway.mjs";
export const config={path:"/api/gateway/*"};
export default async function(req){
 const blobs=getStore({name:"gateway-private-v1",consistency:"strong"});
 const store={
  read:key=>blobs.get(key,{type:"json",consistency:"strong"}),
  create:async(key,value)=>(await blobs.setJSON(key,value,{onlyIfNew:true})).modified===true,
  write:(key,value)=>blobs.setJSON(key,value),
  remove:key=>blobs.delete(key)
 };
 return makeHandler({store,env:process.env})(req);
}
