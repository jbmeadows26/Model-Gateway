// Post-launch enterprise administration candidate. Offline, read-only policy diff.
// Accepts operator-selected grant configurations in the documented collaboration format.
// Never reads environment variables, writes permissions, performs inference, or contacts a network.
// The caller must provide an explicit timestamp and keep inputs/reports private.
// This is a conservative review helper, not a substitute for runtime validation or approval.
export function reviewProjectGrants(current,proposed,now){
 if(!Number.isSafeInteger(now)||now<0||now>Number.MAX_SAFE_INTEGER-30*86400000)throw Error("Explicit valid review time required");
 const roles={viewer:1,editor:2,owner:3};
 function parse(input,active){
  if(!Array.isArray(input)||input.length>8)throw Error("Invalid project count");
  const projects=new Map();
  const validExpiry=x=>Number.isSafeInteger(x)&&x>0&&(!active||(x>now&&x<=now+30*86400000));
  for(const p of input){
   if(!p||typeof p!=="object"||Object.keys(p).sort().join(",")!=="expires,id,members"||typeof p.id!=="string"||!/^[a-f0-9]{32}$/.test(p.id)||projects.has(p.id)||!validExpiry(p.expires)||!Array.isArray(p.members)||p.members.length<1||p.members.length>12)throw Error("Invalid project grant");
   const members=new Map();
   for(const m of p.members){
    if(!m||typeof m!=="object"||Object.keys(m).sort().join(",")!=="expires,role,subject"||typeof m.subject!=="string"||!/^github:[1-9][0-9]{0,19}$/.test(m.subject)||members.has(m.subject)||!Object.hasOwn(roles,m.role)||!validExpiry(m.expires)||m.expires>p.expires)throw Error("Invalid project member");
    members.set(m.subject,{role:m.role,expires:m.expires});
   }
   if([...members.values()].filter(m=>m.role==="owner").length!==1)throw Error("Exactly one owner required");
   projects.set(p.id,{expires:p.expires,members});
  }
  return projects;
 }
 const before=parse(current,false),after=parse(proposed,true),changes=[];
 const add=(project,kind,expandsAccess,details={})=>changes.push({project,kind,expandsAccess,...details});
 for(const [id,p] of before){
  if(!after.has(id)){add(id,"project-removed",false);continue;}
  const next=after.get(id);
  if(p.expires<=now||next.expires>p.expires)throw Error("Existing project IDs cannot be revived or extended");
  if(next.expires!==p.expires)add(id,"project-expiry-shortened",false,{before:p.expires,after:next.expires});
  for(const [subject,m] of p.members){
   const n=next.members.get(subject);
   if(!n){add(id,"member-removed",false,{subject});continue;}
   if(m.role!==n.role)add(id,"role-changed",roles[n.role]>roles[m.role],{subject,before:m.role,after:n.role});
   if(m.expires!==n.expires)add(id,"member-expiry-changed",n.expires>m.expires,{subject,before:m.expires,after:n.expires});
  }
  for(const [subject,m] of next.members)if(!p.members.has(subject))add(id,"member-added",true,{subject,role:m.role});
 }
 for(const [id,p] of after)if(!before.has(id))add(id,"project-added",true,{memberCount:p.members.size});
 return {schema:"gateway.project-policy-review.v1",status:"review-only",requiresOperatorApproval:true,applied:false,accessExpansions:changes.filter(c=>c.expandsAccess).length,changes,limitations:["No runtime authorization or historical project-ID verification","No policy changes applied","Previously disclosed data and in-flight requests cannot be recalled"]};
}
