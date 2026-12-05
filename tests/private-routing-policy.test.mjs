import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePrivateIntent,resourcePolicy,assessFixture} from '../scripts/private-routing-policy.mjs';
test('route by prompt intent, preserve explicit overrides',()=>{
 for(const [prompt,expected] of [
 ['Name one color.','general'],['Write a Python function.','coding'],['Audit and fix this JavaScript code.','engineering'],
 ['Write code, review it and correct it.','engineering'],['Compare both models: write a function.','compare'],['Compare apples and oranges.','general'],
 ['Summarize the following paragraph.','general'],['Write a SQL query.','coding']
 ])assert.equal(resolvePrivateIntent(prompt).kind,expected,prompt);
 assert.deepEqual(resolvePrivateIntent('Write code','general'),{kind:'general',source:'manual',reason:'Explicit user-selected task type.'});
});
test('unsupported intent and invalid inputs fail closed',()=>{
 for(const prompt of ['Generate an image of a mountain.','Browse the web for news.','Send an email.',''])assert.throws(()=>resolvePrivateIntent(prompt));
 assert.throws(()=>resolvePrivateIntent('x'.repeat(1001)));assert.throws(()=>resolvePrivateIntent('hello','unknown'));
});
test('known constrained and unknown memory default to one worker; explicit consent bounded to two',()=>{
 for(const memory of [undefined,null,NaN,0,2,4,8])assert.equal(resourcePolicy(memory).maxConcurrent,1);
 assert.equal(resourcePolicy(2,true).maxConcurrent,1);assert.equal(resourcePolicy(4,true).maxConcurrent,1);
 assert.equal(resourcePolicy(undefined,true).maxConcurrent,2);assert.equal(resourcePolicy(8,true).maxConcurrent,2);
 assert.equal(resourcePolicy(8,true).maxAttempts,3);assert.equal(resourcePolicy(8,true).taskTimeoutMs,600000);
});
test('narrow fixture checks distinguish correct, wrong, incomplete and refusal responses',()=>{
 assert(assessFixture('one-color','Red').passed);assert(!assessFixture('one-color','I am sorry, I cannot assist.').passed);assert(!assessFixture('one-color','Car').passed);
 assert(assessFixture('add-function','function add(a,b){return a+b;}').passed);
 assert(assessFixture('add-function','function sum(x,y){ // sum\n return y+x; }').passed);
 for(const answer of ['function add(a,b){return a-b;}','function add(a,b){return a+b;','function add(a,b){return a+a;}','function add(a,a){return a+a;}','function add(a,b){return c+d;}','console.log(3)'])assert(!assessFixture('add-function',answer).passed,answer);
 assert(!assessFixture('unknown','Red').passed);
});
