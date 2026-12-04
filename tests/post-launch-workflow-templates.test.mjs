import test from "node:test";
import assert from "node:assert/strict";
import {compileTemplate,listTemplates} from "../scripts/post-launch/workflow-templates.mjs";
import {importWorkflowTemplate} from "../site/fact-check/orchestrator.mjs";
const a="native::groq::fixture-a",b="native::cerebras::fixture-b",c="native::gemini::fixture-c";

test("all five templates round-trip through the existing workflow importer",()=>{
 const catalog=listTemplates();
 assert.equal(catalog.length,5);
 for(const entry of catalog){
  const assignments=entry.stages.length===4?[a,b,c,a]:[a,b,a];
  const result=compileTemplate(entry.id,assignments);
  assert.deepEqual(importWorkflowTemplate(JSON.stringify(result)),result.workflow);
  assert.equal(result.workflow.maxAttempts,entry.stages.length);
  assert.equal(result.workflow.failover,false);
  assert.equal(result.workflow.independentReview,true);
  assert.deepEqual(Object.keys(result).sort(),["schema","workflow"]);
  assert.equal(JSON.stringify(result).includes("allowHosted"),false);
  assert.equal(JSON.stringify(result).includes("shareCandidate"),false);
 }
});
test("invalid assignments and untrusted identifiers fail closed",()=>{
 for(const invalid of [
  ()=>compileTemplate("constructor",[a]),
  ()=>compileTemplate("release-review",[a,a,c,b]),
  ()=>compileTemplate("evidence-synthesis",[a,a,c,b]),
  ()=>compileTemplate("requirements-test-plan",[a,b,b,a]),
  ()=>compileTemplate("release-review",[a,b,c,"auto"]),
  ()=>compileTemplate("release-review",[a,b,c,"native::groq::a/../b"]),
  ()=>compileTemplate("release-review",[a,b,c]),
  ()=>compileTemplate("data-reconciliation",[a,b,"chatgpt::fixture"]),
  ()=>compileTemplate("data-reconciliation",[a,,c])
 ])assert.throws(invalid);
});
test("catalog and generated workflow mutations cannot change later templates",()=>{
 const catalog=listTemplates();
 catalog[0].stages[0].role="answer";
 const input=[a,b,c,a];
 const result=compileTemplate("release-review",input);
 input[0]=b;
 result.workflow.steps[0].role="answer";
 result.workflow.steps[1].dependsOn.push("s99");
 const next=compileTemplate("release-review",[a,b,c,a]);
 assert.equal(next.workflow.steps[0].role,"develop");
 assert.deepEqual(next.workflow.steps[1].dependsOn,["s1"]);
 assert.equal(next.workflow.steps[0].model,a);
});
