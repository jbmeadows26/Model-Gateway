import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const stager=fileURLToPath(new URL('./stage-evidence-review.mjs',import.meta.url));
test('real evidence stager rejects blank, oversized and non-string text without writing harness',()=>{
 const dir=mkdtempSync(join(tmpdir(),'eg94-stage-'));
 const h=join(dir,'h.mjs'),c=join(dir,'cases.json'),original='const types={};\nconst ok=evidence.cases.length===6&&true;\n';
 try{
  for(const field of ['premise','hypothesis']){
   for(const value of ['', '   ', '\t\n', 'x'.repeat(401), null, 123]){
    const cases=Array.from({length:8},(_,i)=>({id:'actual-'+i,premise:'Observed behavior',hypothesis:'A claim',expected:1}));
    cases[0][field]=value;
    writeFileSync(h,original);writeFileSync(c,JSON.stringify(cases));
    const p=spawnSync(process.execPath,[stager,h,c],{timeout:10000,encoding:'utf8'});
    assert.notEqual(p.status,0);assert.equal(readFileSync(h,'utf8'),original);
   }
   for(const value of ['observed','x'.repeat(400),'  meaningful  ']){
    const cases=Array.from({length:8},(_,i)=>({id:'actual-'+i,premise:'Observed behavior',hypothesis:'A claim',expected:1}));
    cases[0][field]=value;
    writeFileSync(h,original);writeFileSync(c,JSON.stringify(cases));
    const p=spawnSync(process.execPath,[stager,h,c],{timeout:10000,encoding:'utf8'});
    assert.equal(p.status,0,p.stderr);assert.match(readFileSync(h,'utf8'),/evidence.cases.length===14/);
   }
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});
