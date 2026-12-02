import gateway from "./[...path].mjs";
import {normalizeNativeRequest} from "../../backend/vercel-native-route.mjs";
export const config={maxDuration:60};
export default {async fetch(req){
 const normalized=normalizeNativeRequest(req);
 if(!normalized)return Response.json({error:"not_found"},{status:404,headers:{"Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'"}});
 return gateway.fetch(normalized);
}};
