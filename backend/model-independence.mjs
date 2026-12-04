// Reviewed model lineage and infrastructure independence. No inferred family names.
const label=x=>typeof x==="string"&&/^[a-z0-9][a-z0-9._-]{0,79}$/.test(x);
const ref=x=>typeof x==="string"&&/^[A-Za-z0-9._:/-]{1,200}$/.test(x);
export function reviewedIdentity(approval,now){
 const e=approval?.independence;
 if(e?.schema!=="gateway.reviewed-independence.v1"||e.provider!==approval.provider||e.model!==approval.model||
 !label(e.lineage)||!label(e.failureDomain)||!ref(e.evidenceRef)||
 !Number.isSafeInteger(e.reviewedAt)||!Number.isSafeInteger(e.expires)||e.reviewedAt>now||e.expires<=now||e.expires-e.reviewedAt>30*86400000)return null;
 return {provider:e.provider,model:e.model,lineage:e.lineage,failureDomain:e.failureDomain,evidenceRef:e.evidenceRef,expires:e.expires};
}
export function independentFrom(candidate,ancestors,now){
 const valid=x=>x&&label(x.provider)&&typeof x.model==="string"&&label(x.lineage)&&label(x.failureDomain)&&ref(x.evidenceRef)&&Number.isSafeInteger(x.expires)&&x.expires>now;
 return valid(candidate)&&Array.isArray(ancestors)&&ancestors.length>0&&ancestors.every(a=>valid(a)&&a.provider!==candidate.provider&&a.failureDomain!==candidate.failureDomain&&a.lineage!==candidate.lineage);
}
