import test from "node:test";
import assert from "node:assert/strict";
import {reviewProjectGrants} from "../scripts/post-launch/project-policy-review.mjs";
const now=1796340000000;
const id="0123456789abcdef0123456789abcdef";
const owner={subject:"github:1",role:"owner",expires:now+10000};
const viewer={subject:"github:2",role:"viewer",expires:now+10000};
const base=[{id,expires:now+20000,members:[owner,viewer]}];
const withMembers=(...members)=>[{...base[0],members}];
test("unchanged policy has no changes and never applies",()=>{
 const r=reviewProjectGrants(base,base,now);
 assert.deepEqual(r.changes,[]);
 assert.equal(r.applied,false);
 assert.equal(r.requiresOperatorApproval,true);
});
test("elevation, additions, renewal and revocation are classified",()=>{
 const r=reviewProjectGrants(base,withMembers(owner,{...viewer,role:"editor",expires:now+15000},{subject:"github:3",role:"viewer",expires:now+10000}),now);
 assert.equal(r.accessExpansions,3);
 assert.deepEqual(r.changes.map(x=>x.kind),["role-changed","member-expiry-changed","member-added"]);
 const reduced=reviewProjectGrants(base,withMembers(owner),now);
 assert.equal(reduced.accessExpansions,0);
 assert.equal(reduced.changes[0].kind,"member-removed");
 assert.equal(reviewProjectGrants(base,[],now).changes[0].kind,"project-removed");
 assert.equal(reviewProjectGrants([],base,now).accessExpansions,1);
});
test("invalid and potentially revived project policies fail closed",()=>{
 for(const proposed of [
  [{...base[0],expires:now+30000}],
  withMembers(owner,{...viewer,role:"owner"}),
  withMembers(owner,owner),
  withMembers(owner,{...viewer,expires:now-1}),
  withMembers(owner,{...viewer,extra:"bad"}),
  withMembers(owner,{...viewer,role:"constructor"}),
  withMembers(owner,{...viewer,expires:now+30000}),
  withMembers(owner,{...viewer,subject:"email:example"}),
  [base[0],base[0]]
 ])assert.throws(()=>reviewProjectGrants(base,proposed,now));
 assert.throws(()=>reviewProjectGrants(base,base,NaN));
 const expired=[{id,expires:now-1,members:[{...owner,expires:now-2}]}];
 assert.throws(()=>reviewProjectGrants(expired,base,now));
});
test("role transfer detects promotion and demotion, without mutating inputs",()=>{
 const snapshot=JSON.stringify(base);
 const r=reviewProjectGrants(base,withMembers({...owner,role:"viewer"},{...viewer,role:"owner"}),now);
 assert.equal(r.accessExpansions,1);
 assert.deepEqual(r.changes.map(x=>x.expandsAccess),[false,true]);
 assert.equal(JSON.stringify(base),snapshot);
});
