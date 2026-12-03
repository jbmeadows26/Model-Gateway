// Non-mutating unauthenticated production checks. No login or inference.
const origin="https://model-gateway-two.vercel.app";
const expected=[["session","GET",401],["native/project/list","GET",401],["native/models","GET",401],["native/account","GET",401],["native/media","GET",401],["native/workflow/capabilities","GET",401],["native/project/read","POST",403],["native/workflow/status","POST",403],["native/workflow/retry","POST",403],["native/infer","POST",403],["native/media/start","POST",403],["native/development/gemini","GET",401],["native/development/gemini","POST",403]];
export async function inspectSecurity({identityConfigured,fetcher=fetch}){
 const checks=[];
 for(const [path,method,expectedStatus] of expected){
  try{
   const response=await fetcher(origin+"/api/gateway/"+path,{method,redirect:"error",cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(10000),...(method==="POST"?{headers:{Origin:"https://gateway-probe.invalid","Content-Type":"application/json"},body:"{}"}:{})});
   const h=response.headers,headers=h.get("cache-control")?.includes("no-store")===true&&h.get("x-content-type-options")==="nosniff"&&h.get("referrer-policy")==="no-referrer"&&h.get("content-security-policy")?.includes("default-src 'none'")===true;
   checks.push({path,status:response.status,headers,passed:headers&&response.status===expectedStatus,blocked:!identityConfigured&&response.status===503});
   await response.body?.cancel();
  }catch{checks.push({path,status:null,headers:false,passed:false,blocked:false});}
 }
 return {schema:"gateway.hosted-security-observation.v1",checks,passed:checks.every(c=>c.passed),blocked:checks.some(c=>c.blocked),safe:checks.every(c=>c.passed||c.blocked&&c.headers),scope:"Unauthenticated and cross-origin rejection, not penetration testing, tenant isolation certification or live inference."};
}
