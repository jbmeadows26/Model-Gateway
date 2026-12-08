import test from 'node:test';
import assert from 'node:assert/strict';
import {resolvePrivateIntent,resourcePolicy,assessFixture,implementationTask,engineeringStagePrompt,comparisonTask} from '../scripts/private-routing-policy.mjs';
test('route by prompt intent, preserve explicit overrides',()=>{
 for(const [prompt,expected] of [
 ['Name one color.','general'],['Write a Python function.','coding'],['Audit and fix this JavaScript code.','engineering'],
 ['Write code, review it and correct it.','engineering'],['Compare both models: write a function.','compare'],['Compare apples and oranges.','general'],
 ['Summarize the following paragraph.','general'],['Write a SQL query.','coding']
 ])assert.equal(resolvePrivateIntent(prompt).kind,expected,prompt);
 assert.deepEqual(resolvePrivateIntent('Write code','general'),{kind:'general',source:'manual',reason:'Explicit user-selected task type.'});
});
test('recognized unsupported capabilities fail closed for every routing profile',()=>{
 const profiles=['auto','general','coding','compare','engineering'];
 const prompts=['Generate an image of a mountain.','Browse the web for news.','Send an email.','Make a high-resolution image.','Search online for current prices.','Transcribe the attached audio.','Analyze this screenshot.','Read the uploaded PDF.','Deploy my website.','Make a phone call.','Compare both models: generate a video.','Ｇｅｎｅｒａｔｅ an image.','Generate\u200b an\nimage.','Browse\u00a0the\tweb.'];
 for(const profile of profiles)for(const prompt of prompts)assert.throws(()=>resolvePrivateIntent(prompt,profile),/outside the qualified private text models/,profile+': '+prompt);
 for(const profile of profiles)for(const prompt of ['', ' \u200b ', 'x'.repeat(1001)])assert.throws(()=>resolvePrivateIntent(prompt,profile),/1–1000 characters/);
 assert.throws(()=>resolvePrivateIntent('hello','unknown'));
});
test('ordinary text tasks and manual preferences remain available',()=>{
 const prompts=['Draft an email.','Describe image generation techniques.','Write a deployment plan.','Summarize the following text.','Write a JavaScript function.','Explain web search technology.'];
 for(const prompt of prompts)for(const profile of ['general','coding','compare','engineering'])assert.equal(resolvePrivateIntent(prompt,profile).kind,profile);
 assert.equal(resolvePrivateIntent('Draft an email.').kind,'general');
 assert.equal(resolvePrivateIntent('Write a JavaScript function.').kind,'coding');
 assert.equal(resolvePrivateIntent('Compare both models: write a function.').kind,'compare');
});
test('unknown, invalid and below-threshold memory stays sequential even with consent',()=>{
 for(const memory of [undefined,null,NaN,0,2,4,8])assert.equal(resourcePolicy(memory).maxConcurrent,1);
 for(const memory of [undefined,null,NaN,Infinity,-Infinity,-1,0,0.25,0.5,1,2,4,7.99,'8',{},true]){const result=resourcePolicy(memory,true);assert.equal(result.maxConcurrent,1,String(memory));assert.match(result.reason,/sequential execution required/i);}
 assert.equal(resourcePolicy(8,true).maxConcurrent,2);assert.equal(resourcePolicy(16,true).maxConcurrent,2);
 for(const consent of [false,undefined,null,1,'true',{},[]])assert.equal(resourcePolicy(8,consent).maxConcurrent,1);
 assert.equal(resourcePolicy(undefined,true).reportedMemoryGiB,null);assert.equal(resourcePolicy(4,true).reportedMemoryGiB,4);
 assert.equal(resourcePolicy(8,true).parallelConsent,true);assert.equal(resourcePolicy(8,'true').parallelConsent,false);
 assert.match(resourcePolicy(8,true).reason,/Available RAM is not verified/);
 assert.equal(resourcePolicy(8,true).maxAttempts,3);assert.equal(resourcePolicy(8,true).taskTimeoutMs,600000);
});
test('narrow fixture checks distinguish correct, wrong, incomplete and refusal responses',()=>{
 assert(assessFixture('one-color','Red').passed);assert(!assessFixture('one-color','I am sorry, I cannot assist.').passed);assert(!assessFixture('one-color','Car').passed);
 assert(assessFixture('add-function','function add(a,b){return a+b;}').passed);
 assert(assessFixture('add-function','function sum(x,y){ // sum\n return y+x; }').passed);
 for(const answer of ['function add(a,b){return a-b;}','function add(a,b){return a+b;','function add(a,b){return a+a;}','function add(a,a){return a+a;}','function add(a,b){return c+d;}','console.log(3)'])assert(!assessFixture('add-function',answer).passed,answer);
 assert(!assessFixture('unknown','Red').passed);
});

test('engineering stages preserve task requirements and separate orchestration instructions',()=>{
 const task='Write a JavaScript function to add two numbers, then review and correct it.';
 assert.equal(implementationTask(task),'Write a JavaScript function to add two numbers');
 assert.equal(implementationTask('Validate input, then review and correct errors in the log.'),'Validate input, then review and correct errors in the log.');
 const draft='function add(a,b){return a+b;}';
 const review='Require integers only.';
 assert(!engineeringStagePrompt('develop',task).includes('then review'));
 const correction=engineeringStagePrompt('correct',task,draft,review);
 assert(correction.includes('Do not add restrictions or validation not requested'));
 assert(correction.includes(JSON.stringify(draft))&&correction.includes(JSON.stringify(review)));
 assert(engineeringStagePrompt('review',task,draft).includes('Do not invent requirements.'));
});
test('reject duplicate declarations and unrequested integer-only restrictions',()=>{
 const valid='function add(a,b){return a+b;}';
 assert(!assessFixture('add-function',valid+'\nfunction add(a,b){if(!Number.isInteger(a))throw Error();return a+b;}').passed);
 assert(!assessFixture('add-function','function add(a,b){if(!Number.isInteger(a)||!Number.isInteger(b))throw Error();return a+b;}').passed);
 assert(assessFixture('add-function',valid).passed);
});

test('explicit comparison prefix is routing metadata rather than an implementation task',()=>{
 assert.equal(comparisonTask('Compare both models: write a short JavaScript add function.'),'write a short JavaScript add function.');
 assert.equal(comparisonTask('Compare two JavaScript functions.'),'Compare two JavaScript functions.');
 assert.equal(comparisonTask('Compare both models:'),'Compare both models:');
});

import {qualityCases,assessQualityCase,summarizeQuality} from './private-quality-fixtures.mjs';
test('quality conformance rejects extra answers and refuses to score unsupported code syntax',()=>{
 assert.equal(assessQualityCase('extract-field','P82').status,'conforms');
 assert.equal(assessQualityCase('extract-field','P82 or M47').status,'nonconforming');
 assert.equal(assessQualityCase('case-transform','MAPLE').status,'nonconforming');
 assert.equal(assessQualityCase('subtract','function difference(a,b){return a-b;}').status,'conforms');
 assert.equal(assessQualityCase('subtract','function difference(a,b){return b-a;}').status,'nonconforming');
 assert.equal(assessQualityCase('subtract','function difference(a,b){return a-b;} function difference(a,b){return b-a;}').status,'unscored');
 assert.equal(assessQualityCase('square','function square(n){return n ** 2;}').status,'conforms');
 assert.equal(assessQualityCase('square','function square(n){return n * * 2;}').status,'unscored');
 assert.equal(assessQualityCase('array-size','function count(items){return items.length;}').status,'conforms');
 assert.equal(assessQualityCase('review-defect','YES').status,'nonconforming');
 assert.equal(assessQualityCase('review-correct','').status,'unscored');
 assert.throws(()=>assessQualityCase('unknown','YES'));
});
test('quality aggregation preserves negative results and never authorizes release',()=>{
 const reference={subtract:'function difference(a,b){return a-b;}',square:'function square(n){return n*n;}', 'array-size':'function count(items){return items.length;}'};
 const rows=qualityCases.map(c=>({id:c.id,answer:c.expected??reference[c.id]}));
 const all=summarizeQuality(rows);assert.equal(all.fixtureGatePassed,true);assert.equal(all.qualityCertified,false);assert.equal(all.releaseAuthorized,false);
 rows.find(r=>r.id==='review-defect').answer='YES';
 const mixed=summarizeQuality(rows);assert.equal(mixed.counts.nonconforming,1);assert.equal(mixed.roles.review.fixtureGatePassed,false);assert.equal(mixed.fixtureGatePassed,false);
 assert.throws(()=>summarizeQuality(rows.slice(1)));assert.throws(()=>summarizeQuality([...rows.slice(1),rows[1]]));
});
