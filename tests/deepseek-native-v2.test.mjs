import test from 'node:test';
import assert from 'node:assert/strict';
import {extractTerminalBox,scoreNativeFixtureV2,NATIVE_RUBRIC_VERSION} from './deepseek-native-v2.mjs';
import {scoreNativeFixture} from './deepseek-native-contract.mjs';
const f={id:'add',question:'3 plus 2?',expected:5};
const base={tokenBudget:256,generatedTokens:136,sampledTokens:137,tokenLimitReached:false};
const term=()=>({accepted:true,evidenceComplete:true});
const score=(visible,fixture=f,extra={})=>scoreNativeFixtureV2(fixture,{...base,output:'reasoning</think>\n'+visible,...extra},term);
const observed=String.raw`To determine the total number of balls in the box, let's add the number of red balls and blue balls together.

- Number of red balls = 3
- Number of blue balls = 2

Total number of balls = 3 (red) + 2 (blue) = 5

\boxed{5}`;
test('regression: prior raw answer rejected by v1 is classified under separate v2',()=>{const r=score(observed);assert.equal(r.rubricVersion,NATIVE_RUBRIC_VERSION);assert.equal(r.baselineV1.passed,false);assert.equal(r.baselineV1.mathStatus,'unscored-ambiguous-review-required');assert.equal(r.parsedFinal,5);assert(r.passed);assert.equal(r.rawStrictFormatCertified,false);assert.equal(scoreNativeFixture(f,r.output,term).passed,false);});
test('independent extraction does not use expected answer',()=>{const x=score(observed,{...f,expected:99});assert.equal(x.parsedFinal,5);assert.equal(x.mathStatus,'incorrect');assert.equal(x.passed,false);});
test('native subtraction, signed integer, and intermediate values',()=>{for(const [text,expected] of [[String.raw`12 - 4 = 8
\boxed{8}`,8],[String.raw`2 - 7 = -5
\boxed{-5}`,-5],[String.raw`4 * 6 = 24. 24 - 5 = 19.
\boxed{19}`,19]])assert(score(text,{...f,expected}).passed);});
test('preserves standalone prose and simple inline boxed answers',()=>{for(const text of ['There are 5 balls.',String.raw`**Final Answer:** \boxed{5}`,String.raw`\boxed{5}`])assert(score(text).passed);});
test('wrong explicit final answer fails',()=>{const r=score(String.raw`3 + 2 = 6
\boxed{6}`);assert.equal(r.mathStatus,'incorrect');assert.equal(r.passed,false);});
test('multiple boxes, trailing prose, conflicting conclusion, and mismatched calculation fail closed',()=>{for(const text of [String.raw`\boxed{6}
\boxed{5}`,String.raw`\boxed{5}
Correction: 6`,String.raw`The final answer is 6. 3 + 2 = 5
\boxed{5}`,String.raw`3 + 2 = 6
\boxed{5}`,String.raw`Maybe 5
\boxed{5}`,String.raw`3 + 2 = 5 or 6
\boxed{5}`,String.raw`3 + 2 = 5
\boxed{5.0}`,String.raw`3 + 2 = 5
\boxed{5/1}`])assert.equal(score(text).passed,false,text);});
test('incomplete reasoning or missing EOG cannot be rescued by a box',()=>{for(const extra of [{tokenLimitReached:true},{sampledTokens:256},{output:String.raw`reasoning \boxed{5}`},{output:String.raw`reasoning</think><think>\boxed{5}`}])assert.equal(score(observed,f,extra).passed,false);assert.equal(scoreNativeFixtureV2(f,{...base,output:'reasoning</think>\n'+observed},()=>({accepted:false,evidenceComplete:true})).passed,false);});
test('invalid values and nonterminal boxes require review',()=>{for(const text of [String.raw`\boxed{9007199254740992}`,String.raw`\boxed{5} \boxed{5}`,String.raw`\boxed{5} remaining words`])assert.equal(extractTerminalBox(text).value,null);});
