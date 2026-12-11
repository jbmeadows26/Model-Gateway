import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {validate} from "../scripts/validate-acceptance.mjs";
const load=async()=>JSON.parse(await readFile(new URL("../governance/auth-acceptance.json",import.meta.url),"utf8"));
test("registry includes every provider and doesn't claim completed authentication",async()=>{const r=validate(await load());assert.equal(r.total,9);assert.equal(r.fullyVerified,false);});
test("reject omitted provider",async()=>{const r=await load();r.providers.pop();assert.throws(()=>validate(r));});
test("reject unsupported verification and paid fallback",async()=>{const r=await load();r.providers[0].status="verified";r.providers[0].blocker=null;assert.throws(()=>validate(r));r.providers[0].status="blocked";r.providers[0].blocker="pending";r.policy.paidFallback=true;assert.throws(()=>validate(r));});
test("reject fixture-based verification",async()=>{const r=await load(),p=r.providers[0];p.status="verified";p.blocker=null;p.evidence=[{type:"mobile-account",result:"pass",fixture:true,commit:"a".repeat(40),url:"https://example.com/evidence",verifier:"test",at:"2026-11-29T00:00:00Z"}];assert.throws(()=>validate(r));});

test("provider authorization capability is separate from verified entitlement and inference",async()=>{const r=await load();assert.equal(r.providers.find(p=>p.id==="groq").authorizationMode,"api-key-only");assert.equal(r.providers.find(p=>p.id==="gemini").authorizationMode,"official-oauth-pending");for(const p of r.providers){assert.equal(p.liveInferenceVerified,false);assert.equal(p.additionalSpendVerified,false);}const p=r.providers.find(p=>p.id==="groq");p.authorizationMode="official-oauth-pending";assert.throws(()=>validate(r));p.authorizationMode="api-key-only";p.liveInferenceVerified=true;assert.throws(()=>validate(r));});
