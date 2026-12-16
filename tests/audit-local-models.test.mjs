import test from "node:test";
import assert from "node:assert/strict";
import {auditLocalCandidates,CANDIDATES} from "../scripts/audit-local-models.mjs";
const revision="a".repeat(40);
function fake(mutate=()=>{}){
 const calls=[];
 const fetcher=async(url,o)=>{
  calls.push({url,o});
  const repo=new URL(url).pathname.slice("/api/models/".length);
  const c=CANDIDATES.find(c=>c.artifact===repo||c.upstream===repo);
  assert.ok(c);assert.equal(o.method,"GET");assert.equal(o.redirect,"error");assert.deepEqual(o.headers,{Accept:"application/json"});
  const converted=c.artifact===repo;
  const raw={id:repo,sha:revision,private:false,gated:false,disabled:false,cardData:{license:"apache-2.0",base_model:converted?[c.upstream]:[]},tags:["license:apache-2.0"],siblings:[{rfilename:"LICENSE"},{rfilename:"config.json"},{rfilename:"tokenizer.json"},{rfilename:"tokenizer_config.json"},{rfilename:"onnx/model_q4.onnx",size:1234,lfs:{sha256:"b".repeat(64)}}]};
  mutate(raw,converted,c);return Response.json(raw);
 };
 return {calls,fetcher};
}
test("public metadata checks every upstream and conversion pair without downloads or credentials",async()=>{const f=fake(),r=await auditLocalCandidates({fetcher:f.fetcher});assert.equal(CANDIDATES.length,4);assert.equal(f.calls.length,8);assert.equal(r.candidates.length,4);assert.deepEqual(f.calls.map(c=>new URL(c.url).pathname.slice("/api/models/".length)).sort(),CANDIDATES.flatMap(c=>[c.upstream,c.artifact]).sort());assert.equal(r.verifiedExecutableOptions,0);assert.ok(r.candidates.every(c=>c.status==="candidate-metadata-observed"&&c.artifactRevision===revision&&c.quantizedFiles[0].bytes===1234&&!c.executionAuthorized&&!c.downloadAuthorized&&!c.licenseReviewed&&!c.deviceVerified));assert.ok(f.calls.every(c=>c.url.startsWith("https://huggingface.co/api/models/")));});
test("license contradiction or missing conversion base provenance requires manual review",async()=>{for(const m of [r=>r.tags.push("license:other"),(r,converted)=>{if(converted)r.cardData.base_model=["wrong/model"];},r=>{r.siblings=r.siblings.filter(f=>f.rfilename!=="LICENSE");}]){const f=fake(m),r=await auditLocalCandidates({fetcher:f.fetcher});assert.ok(r.candidates.every(c=>c.status==="manual-review-required"));}});
test("gated, private, changed identity or invalid revision fail closed",async()=>{for(const m of [r=>r.gated=true,r=>r.private=true,r=>r.id="other/model",r=>r.sha="main"]){const f=fake(m),r=await auditLocalCandidates({fetcher:f.fetcher});assert.ok(r.candidates.every(c=>c.status==="metadata-unavailable"&&!c.executionAuthorized));}});
test("unknown file sizes remain unknown and unsafe paths are excluded",async()=>{const f=fake(r=>{r.siblings.push({rfilename:"../secret_q4.onnx",size:12});delete r.siblings.at(-2).size;});const r=await auditLocalCandidates({fetcher:f.fetcher});assert.ok(r.candidates.every(c=>c.quantizedFiles.length===1&&c.quantizedFiles[0].bytes===null&&c.allArtifactFilesSized===false));});
