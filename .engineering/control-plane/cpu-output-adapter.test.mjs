import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assistantContinuation as extract} from './cpu-output-adapter.mjs';
const input=[{role:'user',content:'Frozen prompt'}],text='  YES.\n';
test('native output extraction preserves raw format and rejects ambiguity',()=>{
 assert.equal(extract([{generated_text:text}],input),text);
 assert.equal(extract([{generated_text:[...input,{role:'assistant',content:text}]}],input),text);
 assert.equal(extract([[{generated_text:[{role:'assistant',content:text}]}]],input),text);
 for(const bad of [[],[{generated_text:[{role:'user',content:text}]}],[{generated_text:[{role:'user',content:'changed'},{role:'assistant',content:text}]}],[{generated_text:text},{generated_text:text}],[{generated_text:[{role:'assistant',content:'A'},{role:'assistant',content:'B'}]}]])assert.throws(()=>extract(bad,input));
});
