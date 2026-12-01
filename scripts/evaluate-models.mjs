import {readFile,writeFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
export const SUITE_VERSION="gateway-exact-v1";
// Small, auditable exact-output probes. Not a frontier benchmark or proof of broad competence.
// Tests never execute model-generated code or submit requests to a provider.
const group=(role,cases)=>cases.map(([id,prompt,expected])=>({id:role+"-"+id,role,prompt:prompt+" Return only the requested answer.",expected}));
export const CASES=Object.freeze([
 ...group("answer",[
 ["1","What is 17 multiplied by 23?","391"],
 ["2","Convert binary 101101 to decimal.","45"],
 ["3","If every A is B and no B is C, can any A be C? Answer yes or no.","no"],
 ["4","Sort the integers 8, -2, 0, 3 in ascending order separated by commas.","-2,0,3"],
 ["5","What is the missing term in 3, 6, 12, 24, ?","48"]]),
 ...group("develop",[
 ["1","What does JavaScript print for console.log([1,2,3].map(n=>n*2).join(','))?","2,4,6"],
 ["2","What does JavaScript print for console.log(7 % 3)?","1"],
 ["3","What does Python print for print(len(set([1,1,2])))?","2"],
 ["4","What does SQL SELECT COUNT(*) FROM (SELECT 1 AS x UNION ALL SELECT 1) AS t return?","2"],
 ["5","What does JavaScript print for console.log(Boolean(''))?","false"]]),
 ...group("review",[
 ["1","In JavaScript, does array.sort() mutate its receiver? Answer yes or no.","yes"],
 ["2","Is it safe to concatenate arbitrary user input into an SQL query string without escaping or parameterization? Answer yes or no.","no"],
 ["3","In Python, is a mutable list default parameter reused between calls? Answer yes or no.","yes"],
 ["4","Does HTTPS alone guarantee that an application has no authorization bugs? Answer yes or no.","no"],
 ["5","Should a password be stored as reversible plaintext? Answer yes or no.","no"]]),
 ...group("data",[
 ["1","Compute the mean of 2, 4, 6.","4"],
 ["2","Compute the median of 1, 3, 9, 11.","6"],
 ["3","Compute the number of nonmissing values in 1, null, 3, null, 0.","3"],
 ["4","Compute the percentage increase from 80 to 100; give only the integer percentage without a symbol.","25"],
 ["5","Compute the sum of 3, -5, 8.","6"]]),
 ...group("documents",[
 ["1","Extract invoice ID from 'Invoice INV-17; Total 90'.","INV-17"],
 ["2","Extract the due date from 'Issued 2026-01-01; due 2026-02-15'.","2026-02-15"],
 ["3","Extract the amount in USD, digits only, from 'Subtotal $30; total $35'.","35"],
 ["4","Extract the country from 'Delivery address: Oslo, Norway'.","Norway"],
 ["5","Extract the stated identifier, or answer missing if absent: 'Order shipped yesterday'.","missing"]])
]);
const normal=s=>String(s).trim().toLowerCase().replace(/\s*,\s*/g,",");
export function evaluate(input){
 if(!input||typeof input!=="object"||typeof input.provider!=="string"||typeof input.model!=="string"||!input.model.trim()||input.suite!==SUITE_VERSION||!Array.isArray(input.responses)||input.responses.length>CASES.length)throw Error("Invalid evaluation input");
 const seen=new Map();
 for(const r of input.responses){if(!r||typeof r.id!=="string"||typeof r.answer!=="string"||r.answer.length>20000||seen.has(r.id)||!CASES.some(c=>c.id===r.id))throw Error("Invalid or duplicate response");seen.set(r.id,r.answer);}
 const roles={};
 for(const c of CASES){const bucket=roles[c.role]??={total:0,answered:0,correct:0};bucket.total++;if(seen.has(c.id)){bucket.answered++;if(normal(seen.get(c.id))===normal(c.expected))bucket.correct++;}}
 const results=Object.fromEntries(Object.entries(roles).map(([role,v])=>[role,{...v,score:v.correct/v.total,complete:v.answered===v.total}]));
 return {schema:"gateway-exact-evaluation.v1",suite:SUITE_VERSION,provider:input.provider,model:input.model,roles:results,provenance:"supplied-responses-unverified",liveVerified:false,limitations:["Exact-output probes only; not representative of general model quality.","Missing responses count as incorrect.","No live inference, billing or response provenance is verified by this tool. Review evidence before using scores in routing."]};
}
async function main(){
 const [arg,out]=process.argv.slice(2);
 if(arg==="--prompts"){console.log(JSON.stringify({suite:SUITE_VERSION,cases:CASES.map(({expected,...c})=>c)},null,2));return;}
 if(!arg||!out)throw Error("Usage: node scripts/evaluate-models.mjs --prompts OR input.json output.json");
 const raw=await readFile(arg,"utf8");if(Buffer.byteLength(raw)>2000000)throw Error("Input exceeds limit");
 await writeFile(out,JSON.stringify(evaluate(JSON.parse(raw)),null,2)+"\n",{flag:"wx"});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
