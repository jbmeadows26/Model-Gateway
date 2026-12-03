// Vercel standalone functions may not match nested catch-all paths.
 // Explicit same-application rewrites use this closed native route set.
 // A destination URL is not authentication: all routes still use makeHandler.
export const NATIVE_ROUTES=Object.freeze(["models","infer","account","access","media","media/start","media/status","workflow/capabilities","workflow/start","workflow/status","workflow/advance","workflow/retry","workflow/cancel","workflow/delete","project/list","project/read","project/put","project/remove","project/delete","development/gemini"]);
const prefix="/api/gateway/native/",dispatch="/api/gateway/dispatch",param="__gw_native";
export function normalizeNativeRequest(req){
 const u=new URL(req.url),values=u.searchParams.getAll(param);
 if(values.length>1)return null;
 if(u.pathname===dispatch){
  if(values.length!==1||!NATIVE_ROUTES.includes(values[0]))return null;
  u.pathname=prefix+values[0];
 }else if(u.pathname.startsWith(prefix)){
  const route=u.pathname.slice(prefix.length);
  if(!NATIVE_ROUTES.includes(route)||values.length&&values[0]!==route)return null;
 }else return null;
 u.searchParams.delete(param);
 // No user-supplied host, redirect or path is trusted. Preserve original
 // method, body, Origin and cookie for the shared authentication boundary.
 return new Request(u,req);
}
