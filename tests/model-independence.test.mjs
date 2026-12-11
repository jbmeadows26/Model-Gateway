import test from "node:test";
import assert from "node:assert/strict";
import {reviewedIdentity,independentFrom} from "../backend/model-independence.mjs";
const now=1700000000000;
const proof=(provider,model,lineage,failureDomain)=>({provider,model,independence:{schema:"gateway.reviewed-independence.v1",provider,model,lineage,failureDomain,evidenceRef:"fixture/identity",reviewedAt:now-1000,expires:now+1000}});
test("distinct providers, lineages and failure domains required for every ancestor",()=>{
 const a=reviewedIdentity(proof("cerebras","qwen-a","qwen","cerebras"),now), b=reviewedIdentity(proof("openai","gpt-b","gpt","openai"),now);
 assert.equal(independentFrom(b,[a],now),true);
 for(const other of [{...b,provider:a.provider},{...b,lineage:a.lineage},{...b,failureDomain:a.failureDomain},{...b,expires:now},null])assert.equal(Boolean(independentFrom(other,[a],now)),false);
 assert.equal(Boolean(independentFrom(b,[a,null],now)),false);
 assert.equal(Boolean(independentFrom(b,[],now)),false);
 assert.equal(Boolean(independentFrom(b,[a,{...a,lineage:b.lineage}],now)),false);
});
test("identity proof rejects missing, mismatched and stale metadata",()=>{
 const a=proof("groq","qwen","qwen","groq");
 assert.equal(reviewedIdentity({...a,model:"different"},now),null);
 assert.equal(reviewedIdentity({...a,independence:{...a.independence,expires:now}},now),null);
 assert.equal(reviewedIdentity({...a,independence:{...a.independence,reviewedAt:now+1}},now),null);
 assert.equal(reviewedIdentity({provider:"groq",model:"qwen"},now),null);
});
