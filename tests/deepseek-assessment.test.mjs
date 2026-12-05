import test from 'node:test';
import assert from 'node:assert/strict';
import {responseDigest,freezeExtraction,assessResponse,summarizeAssessment} from './deepseek-assessment.mjs';
function row(visible,overrides={}){return {id:'q',question:'Synthetic arithmetic question',output:{output:'trace</think>'+visible},visible,completed:true,terminationAccepted:true,...overrides};}
function review(r,value=8){return {responseDigest:responseDigest(r),reviewer:'synthetic reviewer',status:'extracted',value,quote:r.visible,offset:0};}
function grade(r,value=8,extra={}){return assessResponse(r,{executionVerified:true,extraction:review(r,value),reference:{id:r.id,value:8},...extra});}
test('plain text, boxed math, prose, and labels have identical accuracy',()=>{for(const s of ['8','There are eight apples.','The answer is 8.',String.raw`\boxed{8}`,'FINAL: 8'])assert.equal(grade(row(s)).accuracy,'correct');});
test('correct answer can independently fail required format',()=>{const r=grade(row('The answer is 8.'),8,{formatRequired:true,formatPassed:false});assert.equal(r.accuracy,'correct');assert.equal(r.formatting,'failed');assert.equal(r.releaseAuthorized,false);});
test('incorrect answer can independently pass format',()=>{const r=grade(row('FINAL: 7'),7,{formatRequired:true,formatPassed:true});assert.equal(r.accuracy,'incorrect');assert.equal(r.formatting,'passed');});
test('native presentation has no requested format',()=>assert.equal(grade(row('eight')).formatting,'not-applicable'));
test('no extraction is ungraded, not incorrect',()=>assert.equal(assessResponse(row('8'),{executionVerified:true}).accuracy,'ungraded'));
test('reviewer can abstain rather than guess conflicting output',()=>{const r=row('8 or 9');const extraction={responseDigest:responseDigest(r),reviewer:'synthetic',status:'abstain',reason:'conflicting'};assert.equal(assessResponse(r,{executionVerified:true,extraction,reference:{id:'q',value:8}}).accuracy,'unscored-ambiguous');});
test('incomplete or missing EOS cannot pass accuracy even with a correct extracted value',()=>{for(const patch of [{completed:false},{terminationAccepted:false}])assert.equal(grade(row('8',patch)).accuracy,'unscored-incomplete-or-unverified');});
test('unverified execution cannot pass accuracy',()=>assert.equal(grade(row('8'),8,{executionVerified:false}).accuracy,'unscored-incomplete-or-unverified'));
test('review bound to exact raw response and visible quote',()=>{const r=row('8');assert.throws(()=>freezeExtraction(r,{...review(r),quote:'9'}));assert.throws(()=>freezeExtraction(row('9'),review(r)));assert.throws(()=>freezeExtraction(r,{...review(r),value:8.5}));assert.throws(()=>freezeExtraction(r,{...review(r),offset:1}));});
test('grading reference must match question id and integer type',()=>{assert.throws(()=>grade(row('8'),8,{reference:{id:'other',value:8}}));assert.throws(()=>grade(row('8'),8,{reference:{id:'q',value:'8'}}));});
test('summary distinguishes coverage, accuracy, format and release',()=>{const r=grade(row('8'),8,{formatRequired:true,formatPassed:false});const s=summarizeAssessment([r],['q']);assert(s.accuracyPassed);assert.equal(s.formatFailed,1);assert.equal(s.releaseAuthorized,false);assert.equal(s.independentReviewApproved,false);assert.equal(summarizeAssessment([r,r],['q']).coverage,false);assert.equal(summarizeAssessment([],['q']).accuracyPassed,false);});
