import {createHash} from 'node:crypto';
export const ASSESSMENT_VERSION='independent-dimensions-v1';
export function responseDigest(row){
 if(typeof row?.id!=='string'||typeof row.question!=='string'||typeof row.output?.output!=='string'||typeof row.visible!=='string')throw Error('Missing captured response');
 return createHash('sha256').update(JSON.stringify([row.id,row.question,row.output,row.visible])).digest('hex');
}
// Extraction is a separate review record, with an exact visible evidence span.
// It does not receive the reference answer, and no regex guesses a final number.
export function freezeExtraction(row,review){
 const digest=responseDigest(row);
 if(!review||review.responseDigest!==digest||typeof review.reviewer!=='string'||!review.reviewer.trim())throw Error('Review identity or response digest mismatch');
 if(review.status==='abstain')return Object.freeze({responseDigest:digest,reviewer:review.reviewer,status:'abstain',reason:String(review.reason??'unspecified')});
 if(review.status!=='extracted'||!Number.isSafeInteger(review.value)||typeof review.quote!=='string'||!review.quote.trim()||!Number.isSafeInteger(review.offset)||review.offset<0||row.visible.slice(review.offset,review.offset+review.quote.length)!==review.quote)throw Error('Invalid extracted value or visible evidence span');
 return Object.freeze({responseDigest:digest,reviewer:review.reviewer,status:'extracted',value:review.value,quote:review.quote,offset:review.offset});
}
// Accuracy depends on completed output and independently recorded value, never presentation.
export function assessResponse(row,{executionVerified=false,extraction=null,reference=null,formatRequired=false,formatPassed=null}={}){
 const execution=executionVerified===true?'passed':'unverified';
 const completion=row.completed===true&&row.terminationAccepted===true?'passed':'failed';
 const formatting=!formatRequired?'not-applicable':formatPassed===true?'passed':formatPassed===false?'failed':'unverified';
 let accuracy='ungraded';
 if(execution!=='passed'||completion!=='passed')accuracy='unscored-incomplete-or-unverified';
 else if(extraction){
  const frozen=freezeExtraction(row,extraction);
  if(frozen.status==='abstain')accuracy='unscored-ambiguous';
  else if(reference!==null){
   if(reference.id!==row.id||!Number.isSafeInteger(reference.value))throw Error('Invalid reference');
   accuracy=frozen.value===reference.value?'correct':'incorrect';
  }
 }
 return {id:row.id,responseDigest:responseDigest(row),execution,completion,accuracy,formatting,releaseAuthorized:false};
}
export function summarizeAssessment(rows,requiredIds){
 const coverage=rows.length===requiredIds.length&&requiredIds.every(id=>rows.filter(r=>r.id===id).length===1);
 const count=(key,value)=>rows.filter(r=>r[key]===value).length;
 return {version:ASSESSMENT_VERSION,required:requiredIds.length,coverage,executionPassed:count('execution','passed'),completed:count('completion','passed'),correct:count('accuracy','correct'),incorrect:count('accuracy','incorrect'),unscored:rows.filter(r=>!['correct','incorrect'].includes(r.accuracy)).length,formatPassed:count('formatting','passed'),formatFailed:count('formatting','failed'),formatNotApplicable:count('formatting','not-applicable'),accuracyPassed:coverage&&rows.every(r=>r.accuracy==='correct'),releaseAuthorized:false,independentReviewApproved:false};
}
