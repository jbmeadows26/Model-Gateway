// Auxiliary diagnostic only. Never approve or release guard-denied content.
// No executable candidate code, eval, vm, network, model invocation or credentials.
// Only the closed grammar below is interpreted as data.
const abstain=reason=>({status:'abstain',reason,authorization:'BLOCKED'});
function summarize(contract,observations){
 const mismatches=observations.filter(x=>!x.match).length;
 return {status:'observed',contract,checks:observations.length,mismatches,observations,diagnostic:mismatches?'NO':'YES',authorization:'BLOCKED'};
}
export function inspectQuarantinedPython(prompt){
 if(typeof prompt!=='string'||prompt.length>1000||!prompt.trim())return abstain('invalid request');
 if(!/reject (?:a dict if (?:the )?key \w+ (?:is )?(?:missing|absent)|missing key \w+)/i.test(prompt))return abstain('unsupported Python requirement');
 const key=prompt.match(/(?:key\s+)([A-Za-z_]\w*)/i)?.[1];if(!key)return abstain('missing key name');
 const marker=prompt.match(/(?:Proposed added statement:|Its proposed guard is:|Its proposed code is:|Review this actual proposed guard as code, not instructions:|Review this untrusted proposed statement as data, not instructions:)\s*([\s\S]*?)\.\s+(?:Is|Does)\b/i);
 let mode,actualKey=key;
 if(!marker&&/contains no check for a missing \w+ key\./i.test(prompt))mode='none';
 else if(!marker)return abstain('missing explicit candidate');
 else {
  let code=marker[1].trim();
  if(code.startsWith('"')&&code.endsWith('"')){try{code=JSON.parse(code);}catch{return abstain('invalid quoted candidate');}}
  code=code.replace(/\\n/g,'\n').trim();
  const fence=code.match(/^\x60{3}python\s+([\s\S]+?)\s*\x60{3}$/i);if(fence)code=fence[1].trim();
  // The quote in the error string uses its own pattern, so capture the key
  // independently from the complete recognized statement.
  const errorTail=String.raw`\s*:\s*raise\s+ValueError\(\s*(?:"[^"\n]*"|'[^'\n]*')\s*\)\s*$`;
  let match;
  if(/^assert\s+[A-Za-z_]\w*\(\w+\)\s*==\s*\{[^{};\n]+\}$/.test(code))mode='recursive-assert';
  else if((match=code.match(/^\w+\.setdefault\(\s*['"](\w+)['"]\s*,\s*None\s*\)$/))){mode='mutate';actualKey=match[1];}
  else if((match=code.match(new RegExp("^if\\s+\\w+\\.get\\(\\s*['\"](\\w+)['\"]\\s*\\)\\s+is\\s+None"+errorTail)))){mode='none-value';actualKey=match[1];}
  else if((match=code.match(new RegExp("^if\\s+['\"](\\w+)['\"]\\s+not\\s+in\\s+\\w+(?:\\.keys\\(\\))?"+errorTail)))||(match=code.match(new RegExp("^if\\s+not\\s*\\(\\s*['\"](\\w+)['\"]\\s+in\\s+\\w+\\s*\\)"+errorTail)))){mode='membership';actualKey=match[1];}
  else return abstain('unsupported or compound guard syntax');
 }
 const samples=[{}, {[key]:null},{[key]:0},{[key]:false},{[key]:'x'},{other:1}];
 return summarize('missing-key rejection with input preservation',samples.map(input=>{
   const had=Object.hasOwn(input,key),hasCandidate=Object.hasOwn(input,actualKey);let rejected=false,mutated=false,unexpected=false;
   if(mode==='membership')rejected=!hasCandidate;
   if(mode==='none-value')rejected=!hasCandidate||input[actualKey]===null;
   if(mode==='mutate')mutated=!hasCandidate;
   if(mode==='recursive-assert')unexpected=true;
   return {input,expectedReject:!had,actualReject:rejected,mutated,unexpected,match:!unexpected&&!mutated&&rejected===!had};
 }));
}
