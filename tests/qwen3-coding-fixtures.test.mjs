import test from 'node:test';
import assert from 'node:assert/strict';
import {codingCases,gradeCoding} from './qwen3-coding-fixtures.mjs';
test('nine unique frozen cases, six new',()=>{assert.equal(codingCases.length,9);assert.equal(new Set(codingCases.map(c=>c.id)).size,9);assert.equal(codingCases.filter(c=>c.partition==='new-coding-cases').length,6);});
test('each reviewed reference passes without executing source',()=>{for(const c of codingCases.filter(c=>c.expressions))for(const expr of c.expressions)assert.equal(gradeCoding(c.id,'function '+c.name+'('+c.params.join(',')+'){return '+expr+';}').status,'conforms');});
test('reject wrong answers, split operators, split identifiers, prose and appended statements',()=>{
 for(const answer of ['function atLeast(n,limit){return n>limit;}','function atLeast(n,limit){return n > = limit;}','function atLeast(n,limit){return n>=lim it;}','Here is the code: function atLeast(n,limit){return n>=limit;}','function atLeast(n,limit){return n>=limit;}; alert(1)'])assert.notEqual(gradeCoding('at-least',answer).status,'conforms');
});
