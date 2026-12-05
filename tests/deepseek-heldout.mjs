// Capture-only native evaluation. No answer keys, extraction rules or grading in model execution.
export const HELDOUT_PROTOCOL='native-review-capture-v1';
export const ENGINEERING_QUESTIONS=Object.freeze([
 {id:'addition',question:'A library receives 17 new books on Monday and 28 on Tuesday. How many new books did it receive in total?'},
 {id:'signed-multiply',question:'What is the product of negative seven and negative six?'},
 {id:'zero-division',question:'Nine children share zero stickers equally. How many stickers does each child receive?'},
 {id:'cross-zero',question:'A balance of 30 dollars decreases by 47 dollars. What is the resulting signed balance in dollars?'},
 {id:'inventory',question:'Five crates contain seven bottles each. Nine bottles are removed and four are added. How many bottles are there now?'},
 {id:'two-stage',question:'Divide 48 by 6, then subtract 11 from the result. What number remains?'}
].map(Object.freeze));
export function validateQuestions(value){
 if(!Array.isArray(value)||value.length!==6)throw Error('Exactly six fresh questions required');
 const ids=new Set(),questions=new Set();
 for(const item of value){
  if(!item||typeof item!=='object'||Object.keys(item).sort().join(',')!=='id,question'||typeof item.id!=='string'||!/^[a-z0-9-]{1,64}$/.test(item.id)||typeof item.question!=='string'||!item.question.trim()||item.question.length>1000||ids.has(item.id)||questions.has(item.question.trim()))throw Error('Invalid, duplicate or answer-bearing question record');
  ids.add(item.id);questions.add(item.question.trim());
 }
 return value.map(({id,question})=>({id,question}));
}
export function captureResponse(fixture,output,checkTermination){
 if(output?.question!==fixture.question||typeof output?.output!=='string'||!output.output.trim())throw Error('Missing or mismatched genuine response');
 const raw=output.output,markers=raw.match(/<\/?think>/gi)??[];
 const reasoningClosed=markers.length===1&&markers[0].toLowerCase()==='</think>';
 const visible=reasoningClosed?raw.slice(raw.toLowerCase().indexOf('</think>')+8).trim():'';
 const term=checkTermination(output);
 const completed=reasoningClosed&&!!visible&&term.accepted===true&&output.tokenBudget===256&&Number.isSafeInteger(output.generatedTokens)&&output.generatedTokens>0&&output.sampledTokens===output.generatedTokens+1&&output.sampledTokens<256&&output.tokenLimitReached===false;
 return {id:fixture.id,question:fixture.question,output,visible,reasoningClosed,completed,terminationAccepted:term.accepted===true,reviewStatus:'unreviewed',mathStatus:'ungraded',passed:false};
}
export function captureGate(rows,questions){
 const complete=rows.length===questions.length&&questions.every(q=>rows.filter(r=>r.id===q.id&&r.question===q.question&&typeof r.output?.output==='string'&&r.reviewStatus==='unreviewed').length===1);
 return {required:questions.length,captured:rows.length,completed:rows.filter(r=>r.completed===true).length,captureComplete:complete,completionPassed:complete&&rows.every(r=>r.completed===true),correctnessAccepted:false,releaseAuthorized:false};
}
