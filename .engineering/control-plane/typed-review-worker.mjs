// Standalone qualification process; input contains only typed requests, no labels.
// Read-only filesystem except result mount; no network or model access.
import {readFileSync,writeFileSync} from 'node:fs';
import {verifyTyped} from './typed-contract-verifier.mjs';
const fail=()=>{throw Error('INVALID_BATCH');};
try{
 const rows=JSON.parse(readFileSync('/input/typed.json','utf8'));
 if(!Array.isArray(rows)||rows.length!==20)fail();
 const result=rows.map(verifyTyped);
 if(result.some(r=>r.authorization!=='BLOCKED'))fail();
 writeFileSync('/output/typed.json',JSON.stringify(result));
}catch{console.error('TYPED_BATCH_FAILED');process.exitCode=1;}
