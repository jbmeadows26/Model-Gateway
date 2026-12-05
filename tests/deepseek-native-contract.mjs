// Prospective, separate arithmetic native-response rubric; not raw FINAL-format acceptance.
// Only completed visible output may be scored. Never recover answers from the reasoning trace.
export function scoreNativeFixture(fixture,output,checkTermination){
 const raw=typeof output?.output==='string'?output.output.trim():'';
 const markers=raw.match(/<\/?think>/gi)??[];
 const reasoningClosed=markers.length===1&&markers[0].toLowerCase()==='</think>';
 const visible=reasoningClosed?raw.slice(raw.toLowerCase().indexOf('</think>')+8).trim():'';
 const termination=checkTermination(output);
 const budgetValid=output?.tokenBudget===256&&Number.isSafeInteger(output.sampledTokens)&&output.sampledTokens>0&&output.sampledTokens<256&&output.sampledTokens===output.generatedTokens+1&&output.tokenLimitReached===false;
 const completed=budgetValid&&reasoningClosed&&termination.accepted&&!!visible;
 // Deliberately conservative: a single unambiguous signed integer value in the visible answer,
 // including native boxed output or a prose answer with units; multiple distinct values require review.
 // Exclude decimal/fraction/exponent, ranges, alternatives, uncertainty and explicit negation.
 const ambiguous=/\d\s*[./:]\s*\d|\d\s*[-–—]\s*\d|\d[eE][+-]?\d|\d,\d|\b(?:or|maybe|possibly|approximately|about|not|uncertain|between|either)\b|\?/i.test(visible);
 const values=[...new Set((visible.match(/-?\d+/g)??[]).map(Number))];
 const parsedFinal=completed&&!ambiguous&&values.length===1&&Number.isSafeInteger(values[0])?values[0]:null;
 const mathStatus=!completed?'unscored-incomplete':parsedFinal===null?'unscored-ambiguous-review-required':parsedFinal===fixture.expected?'correct':'incorrect';
 return {id:fixture.id,expected:fixture.expected,prompt:fixture.question,output,visible,reasoningClosed,completed,parsedFinal,mathStatus,terminationEvidenceComplete:termination.evidenceComplete,terminationAccepted:termination.accepted,passed:completed&&mathStatus==='correct',rawStrictFormatCertified:false};
}
export function nativeQualityGate(results,fixtures){const ids=fixtures.map(f=>f.id);return {required:ids.length,attempted:results.length,completed:results.filter(r=>r.completed).length,correct:results.filter(r=>r.mathStatus==='correct').length,compositePasses:results.filter(r=>r.passed===true).length,passed:results.length===ids.length&&ids.every(id=>results.filter(r=>r.id===id&&r.passed===true).length===1),rawStrictFormatCertified:false};}
