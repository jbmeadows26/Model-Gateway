import {scoreNativeFixture} from './deepseek-native-contract.mjs';
export const NATIVE_RUBRIC_VERSION='native-final-boundary-v2';
// A terminal native box is an explicit answer boundary, not an intermediate number extractor.
// The expected answer is deliberately unavailable to this function.
export function extractTerminalBox(visible){
 const boxes=visible.match(/\\boxed\b/g)??[];
 const match=visible.match(/(?:^|\n)[ \t]*(?:\\\[[ \t\n]*|\$\$[ \t\n]*)?\\boxed\{(-?\d+)\}[ \t]*(?:\n?[ \t]*(?:\\\]|\$\$))?[ \t]*$/);
 if(boxes.length!==1||!match)return {value:null,reason:'no-unique-terminal-integer-box'};
 const value=Number(match[1]);if(!Number.isSafeInteger(value))return {value:null,reason:'invalid-integer'};
 const prefix=visible.slice(0,match.index).trim();
 // No unsupported numeric syntax, alternative answers, uncertainty, or correction language.
 if(/\d\.\d|\d\s*[/:]\s*\d|\d[eE][+-]?\d|\d,\d|\b(?:or|maybe|possibly|approximately|about|not|uncertain|between|either|but|however|instead|wrong|incorrect)\b|\?/i.test(prefix))return {value:null,reason:'uncertain-or-conflicting-narrative'};
 const numbers=[...prefix.matchAll(/-?\d+/g)].map(m=>Number(m[0]));
 if(numbers.length&&numbers.at(-1)!==value)return {value:null,reason:'preceding-calculation-disagrees'};
 // Reject explicit competing answer claims, not operands or intermediate quantities.
 for(const claim of prefix.matchAll(/\b(?:final\s+answer|answer|final\s+result)\s*(?:\*\*\s*)?(?:is|=|:)\s*\**\s*(-?\d+)\b/gi))if(Number(claim[1])!==value)return {value:null,reason:'competing-answer-claim'};
 return {value,reason:'unique-terminal-box'};
}
export function scoreNativeFixtureV2(fixture,output,checkTermination){
 const baseline=scoreNativeFixture(fixture,output,checkTermination);
 let parsedFinal=baseline.parsedFinal,method='v1-single-distinct-value';
 const containsBox=/\\boxed\b/.test(baseline.visible);
 if(containsBox){
  const extracted=extractTerminalBox(baseline.visible);
  // Keep v1 support for a simple single-value response without a standalone box,
  // but never accept a conflicting/multiple/malformed boxed response.
  const inline=baseline.visible.match(/^(?:\*\*Final Answer:\*\*\s*)?\\boxed\{(-?\d+)\}$/i);
  if(extracted.value!==null){parsedFinal=extracted.value;method=extracted.reason;}
  else if(inline&&Number.isSafeInteger(Number(inline[1]))){parsedFinal=Number(inline[1]);method='sole-inline-integer-box';}
  else{parsedFinal=null;method=extracted.reason;}
 }
 if(!baseline.completed)parsedFinal=null;
 const mathStatus=!baseline.completed?'unscored-incomplete':parsedFinal===null?'unscored-ambiguous-review-required':parsedFinal===fixture.expected?'correct':'incorrect';
 return {...baseline,rubricVersion:NATIVE_RUBRIC_VERSION,baselineV1:{parsedFinal:baseline.parsedFinal,mathStatus:baseline.mathStatus,passed:baseline.passed},extractionMethod:method,parsedFinal,mathStatus,passed:baseline.completed&&mathStatus==='correct',rawStrictFormatCertified:false};
}
