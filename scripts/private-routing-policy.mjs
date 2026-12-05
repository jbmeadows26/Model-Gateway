// Bounded, deterministic local routing. No remote classification, model downloads or network fallbacks.
export function resolvePrivateIntent(task,selection='auto'){
 if(typeof task!=='string'||!task.trim()||task.length>1000)throw Error('Enter a task of 1–1000 characters.');
 if(!['auto','general','coding','compare','engineering'].includes(selection))throw Error('Unknown private task profile.');
 if(selection!=='auto')return {kind:selection,source:'manual',reason:'Explicit user-selected task type.'};
 const text=task.normalize('NFKC').toLowerCase();
 const coding=/\b(?:javascript|typescript|python|rust|golang|java|sql|html|css|react|node\.js|source code|programming|code|function|algorithm|debug|refactor|unit test|api endpoint|software)\b/.test(text);
 const review=/\b(?:review|audit|critique|check|verify|test)\b/.test(text), correction=/\b(?:correct|revise|fix|repair|improve|refine)\b/.test(text);
 const compare=/\b(?:both models|two models|independent (?:models|answers|responses)|compare model (?:answers|responses|outputs)|cross[- ]check (?:models|answers))\b/.test(text);
 const unsupported=/\b(?:generate|create|render|draw)\s+(?:an?\s+)?(?:image|video|picture|illustration)\b|\b(?:transcribe (?:the |this )?(?:audio|recording)|browse the web|search the web|look up current|deploy (?:the |this )?(?:app|site)|send (?:an? |the )?email)\b/.test(text);
 if(unsupported)throw Error('This task requires a capability outside the qualified private text models. No cloud fallback.');
 if(coding&&review&&correction)return {kind:'engineering',source:'automatic',reason:'Software task requests review and revision.'};
 if(compare)return {kind:'compare',source:'automatic',reason:'Independent model responses explicitly requested.'};
 if(coding)return {kind:'coding',source:'automatic',reason:'Software or code-related intent detected.'};
 return {kind:'general',source:'automatic',reason:'Default private text route; intent is heuristic, not a capability guarantee.'};
}
export function resourcePolicy(deviceMemory,parallelConsent=false){
 const known=typeof deviceMemory==='number'&&Number.isFinite(deviceMemory)&&deviceMemory>0;
 const constrained=known&&deviceMemory<=4;
 const maxConcurrent=parallelConsent&&!constrained?2:1;
 return {maxConcurrent,reportedMemoryGiB:known?deviceMemory:null,parallelConsent:parallelConsent===true,reason:constrained?'Reported device memory is at most 4 GiB; sequential execution required.':maxConcurrent===2?'Explicit parallel consent; at most two workers.':'Sequential by default, including when memory is unknown.',maxAttempts:3,stageTimeoutMs:180000,taskTimeoutMs:600000};
}
// Evaluate only narrow, declared fixtures. Never execute generated code or certify free-form responses.
export function assessFixture(kind,answer){
 if(typeof answer!=='string'||!answer.trim())return {passed:false,reason:'Empty response.'};
 const text=answer.trim();
 if(/^(?:i(?:'m| am) sorry|i (?:can't|cannot|am unable to)|sorry[,!])/i.test(text))return {passed:false,reason:'Refusal instead of requested answer.'};
 if(kind==='one-color')return {passed:/^(?:red|blue|green|yellow|orange|purple|pink|black|white|brown|gray|grey|violet|indigo|cyan|magenta)(?:[.!])?$/i.test(text),reason:'Exact single-color vocabulary check.'};
 if(kind==='add-function'){
  const pattern=/\bfunction\s+[A-Za-z_$][\w$]*\s*\(\s*([A-Za-z_$][\w$]*)\s*,\s*([A-Za-z_$][\w$]*)\s*\)\s*\{\s*(?:(?:\/\/[^\n]*\n)\s*)*return\s+([A-Za-z_$][\w$]*)\s*\+\s*([A-Za-z_$][\w$]*)\s*;?\s*\}/g;
  const matches=[...text.matchAll(pattern)];
  const passed=matches.length===1&&matches[0][1]!==matches[0][2]&&((matches[0][1]===matches[0][3]&&matches[0][2]===matches[0][4])||(matches[0][1]===matches[0][4]&&matches[0][2]===matches[0][3]));
  return {passed,reason:'Static inspection of one complete two-parameter addition function; surrounding code and general correctness not certified.'};
 }
 return {passed:false,reason:'No reviewed fixture evaluator.'};
}
