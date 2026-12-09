import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
const spec=JSON.parse(readFileSync(new URL('./qwen3-engineering.json',import.meta.url),'utf8'));
// Restrict the candidate to a single named return function and an explicitly
// reviewed lexical expression. Never evaluate unrestricted model output.
export function gradeEngineering(answer){
 if(typeof answer!=='string'||answer.length>500)return {status:'nonconforming',reason:'missing or oversized answer'};
 const fence=answer.trim().match(/^~~~(?:javascript|js)?\s*\n([\s\S]*?)\n~~~$/)||answer.trim().match(new RegExp('^'+String.fromCharCode(96).repeat(3)+'(?:javascript|js)?[ \\t]*\\r?\\n([\\s\\S]*?)\\r?\\n'+String.fromCharCode(96).repeat(3)+'$'));
 const code=(fence?fence[1]:answer).trim();
 const m=code.match(/^function\s+validText\s*\(\s*value\s*\)\s*\{\s*return\s+([^{};\r\n]+);?\s*\}$/);
 if(!m)return {status:'nonconforming',reason:'outside single-function contract'};
 const tokens=s=>s.match(/"string"|'string'|===|==|<=|>=|&&|\btypeof\b|\bvalue\b|\blength\b|\btrim\b|\d+|[.()> <]/g)?.filter(x=>x.trim())??[];
 // Tokenize losslessly and compare to fixed semantic forms. No hidden code.
 const raw=m[1].trim(),actual=tokens(raw).map(x=>x==="'string'"?'"string"':x).join(' ');
 if(tokens(raw).join('')!==raw.replace(/\s/g,''))return {status:'nonconforming',reason:'unreviewed expression'};
 const allowed=['typeof value === "string" && value.length <= 400 && value.trim().length > 0','typeof value === "string" && value.trim().length > 0 && value.length <= 400','typeof value === "string" && value.length <= 400 && value.trim().length >= 1','typeof value === "string" && value.trim().length >= 1 && value.length <= 400'];
 if(!allowed.some(x=>tokens(x).join(' ')===actual))return {status:'nonconforming',reason:'expression not in reviewed safe forms'};
 return {status:'conforms',code,reason:'strict structural candidate guard passed'};
}
function runStager(path,dir,text){
 const harness=join(dir,'harness.mjs'),cases=join(dir,'cases.json');
 writeFileSync(harness,'const types={};\nconst test= evidence.cases.length===6&&true;\n');
 const rows=Array.from({length:8},(_,i)=>({id:'actual-'+i,premise:i===0?text:'Observed behavior',hypothesis:'A claim',expected:1}));
 writeFileSync(cases,JSON.stringify(rows));
 return spawnSync(process.execPath,[path,harness,cases],{encoding:'utf8',timeout:10000});
}
export function verifyCandidate(baseline,answer){
 const original=readFileSync(baseline,'utf8'),verdict=gradeEngineering(answer);
 assert.equal(verdict.status,'conforms',verdict.reason);
 const anchor="typeof x.premise==='string'&&typeof x.hypothesis==='string'&&x.premise.length<=400&&x.hypothesis.length<=400";
 assert.equal(original.split(anchor).length,2);
 const candidate=original.replace(anchor,'validText(x.premise)&&validText(x.hypothesis)').replace('const cases=JSON.parse','\n'+verdict.code+'\nconst cases=JSON.parse');
 const dir=mkdtempSync(join(tmpdir(),'eg94-qwen3-'));
 try{
  const src=join(dir,'original.mjs'),dst=join(dir,'candidate.mjs');
  writeFileSync(src,original);writeFileSync(dst,candidate);
  assert.equal(runStager(src,dir,'   ').status,0,'real baseline no longer reproduces blank admission');
  for(const x of ['', '   ', '\t\n', 'x'.repeat(401), null, 123])assert.notEqual(runStager(dst,dir,x).status,0,'invalid input accepted');
  for(const x of ['observed','x'.repeat(400),'  meaningful  '])assert.equal(runStager(dst,dir,x).status,0,'valid input rejected');
  return {candidateSha256:createHash('sha256').update(candidate).digest('hex'),baseline:'blank input accepted',tests:'9/9',candidate:verdict.code,independentReviewRequired:true,repositoryWrites:0};
 }finally{rmSync(dir,{recursive:true,force:true});}
}
if(process.argv[2]==='verify'){
 const [baseline,result]=process.argv.slice(3);
 const data=JSON.parse(readFileSync(result,'utf8'));
 assert.equal(data.model,spec.model);assert.equal(data.revision,spec.revision);assert.equal(data.sha,process.env.GITHUB_SHA);assert.equal(data.passed,true);assert.deepEqual(data.outbound,[]);assert.equal(data.cases.length,10);assert(data.cases.every(c=>c.correct));
 const row=data.cases.find(c=>c.id===spec.id);assert(row);
 console.log('QWEN3 ENGINEERING CANDIDATE PASS:',JSON.stringify(verifyCandidate(baseline,row.answer)));
}
