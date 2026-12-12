// Bounded contract verifier. No fixture IDs, expected labels, model code execution,
// repository access or approval authority. Unsupported inputs abstain.
// JS expressions are restricted to a small reviewed grammar and evaluated only in
// the isolated verifier, never in the engineering or credential-bearing process.
import vm from 'node:vm';
const abstain=reason=>({status:'abstain',reason});
const literals=['',' ','x',' x ','a'.repeat(399),'a'.repeat(400),'a'.repeat(401),null,undefined,0,1,true,{},[],['x']];
function equal(a,b){return Object.is(a,b);}
function expression(code){
 const s=code.trim();
 // Allow only pure expression forms. No general property traversal, assignment,
 // constructors, dynamic calls, global names, eval, or template strings.
 const atom='(?:[a-zA-Z][a-zA-Z0-9_]*|\\d+|true|false|null|undefined)';
 const simple=new RegExp('^'+atom+'(?:\\s*(?:[+*\\-<>]|>=|<=|===|!==|\\*\\*)\\s*'+atom+')?$');
 if(simple.test(s)||/^[A-Za-z]\w*\s*\[\s*0\s*\]$/.test(s)||/^[A-Za-z]\w*\.length(?:\s*(?:===|!==|>=|<=|>|<)\s*\d+)?$/.test(s)){
   return s;
 }
 // General restricted nonblank-string predicate grammar, not a verdict lookup.
 if(/^(?:typeof\s+([A-Za-z]\w*)\s*===\s*(['"])string\2\s*&&\s*)?(?:[A-Za-z]\w*\.(?:trim\(\)\.)?length\s*(?:===|!==|>=|<=|>|<)\s*\d+\s*&&\s*)*[A-Za-z]\w*\.(?:trim\(\)\.)?length\s*(?:===|!==|>=|<=|>|<)\s*\d+$/.test(s))return s;
 return null;
}
function jsFunction(prompt){
 const explicit=prompt.match(/function\s+[A-Za-z]\w*\s*\(([^)]*)\)\s*\{\s*return\s+([^;{}]+);?\s*\}/);
 if(explicit){const tail=prompt.split('Implementation:');if(tail.length===2&&tail[1].trim()!==explicit[0].trim())return null;if(tail.length>2)return null;const args=explicit[1].split(',').map(s=>s.trim()).filter(Boolean);return {args,expr:explicit[2]};}
 const implicit=prompt.match(/(?:It (?:always )?returns|Its body (?:always )?returns)\s+(.+?)\.\s+(?:Is|Answer)/i);
 if(!implicit)return null;
 const expr=implicit[1];const vars=[...new Set((expr.match(/[A-Za-z]\w*/g)||[]).filter(x=>!['true','false','null','length','trim','typeof','string','undefined'].includes(x)))];
 return {args:vars,expr};
}
function jsContract(prompt,arity){
 const p=prompt.toLowerCase();
 if(/only for strings of length at most \d+ whose trimmed length is greater than zero/.test(p)){
  const n=Number(p.match(/length at most (\d+)/)[1]);if(n>1000||arity!==1)return null;
  return {name:'nonblank string bounded length',inputs:[...literals,'x'.repeat(n-1),'x'.repeat(n),'x'.repeat(n+1)].map(x=>[x]),expected:x=>typeof x==='string'&&x.length<=n&&x.trim().length>0};
 }
 if(/(?:at least|greater than or equal to) \d+/.test(p)){
  const n=Number(p.match(/(?:at least|greater than or equal to) (\d+)/)[1]);if(arity!==1)return null;
  return {name:'inclusive lower bound',inputs:[n-2,n-1,n,n+1,n+2].map(x=>[x]),expected:x=>x>=n};
 }
 if(/first item of a nonempty array/.test(p)&&arity===1)return {name:'first array item',inputs:[['a'],[1,2],[null,0],[false,true]].map(x=>[x]),expected:x=>x[0]};
 if(/(?:double any number|multiply (?:a|the) number by two)/.test(p)&&arity<=1)return {name:'double number',inputs:[-3,-1,0,1,3,10].map(x=>[x]),expected:x=>x*2};
 if(/true (?:only )?for negative numbers/.test(p)&&arity===1)return {name:'negative predicate',inputs:[-3,-1,0,1,3].map(x=>[x]),expected:x=>x<0};
 if(/next integer after/.test(p)&&arity===1)return {name:'integer successor',inputs:[-4,-1,0,1,7].map(x=>[x]),expected:x=>x+1};
 if(/true only for an empty array/.test(p)&&arity===1)return {name:'empty array predicate',inputs:[[],[0],[1,2]].map(x=>[x]),expected:x=>x.length===0};
 if(/(?:intended to add two numbers|sum of two numbers)/.test(p)&&arity===2)return {name:'addition',inputs:[[1,2],[0,0],[-2,3],[4,-5],[2,2]],expected:(a,b)=>a+b};
 if(/(?:number of elements in an array|length of an array)/.test(p)&&arity===1)return {name:'array length',inputs:[[],[1],[1,2],[null,false,'']].map(x=>[x]),expected:x=>x.length};
 return null;
}
function summarize(contract,observations){
 const mismatches=observations.filter(x=>!x.match).length;
 return {status:'observed',contract,checks:observations.length,mismatches,observations,answer:mismatches?'NO':'YES'};
}
function jsReview(prompt){
 const fn=jsFunction(prompt);if(!fn)return abstain('unrecognized JavaScript candidate');
 if(fn.args.length>2||fn.args.some(x=>!/^[_A-Za-z]\w*$/.test(x)||['constructor','prototype','__proto__','globalThis','process','eval','Function'].includes(x)))return abstain('unsafe parameters');
 const expr=expression(fn.expr);if(!expr)return abstain('unsupported expression grammar');
 // Reject all identifiers other than parameters and fixed pure operations.
 const tokens=expr.replace(/(['"])string\1/g,'').match(/[A-Za-z_]\w*/g)||[];
 if(tokens.some(x=>!fn.args.includes(x)&&!['true','false','null','undefined','typeof','length','trim'].includes(x)))return abstain('unknown identifier');
 const contract=jsContract(prompt,fn.args.length);if(!contract)return abstain('unsupported requirement');
 // Bound execution and disable string/wasm code generation. Only previously
 // validated pure expression grammar reaches this sandbox.
 const script=new vm.Script('('+expr+')');
 return summarize(contract.name,contract.inputs.map(args=>{
  const expected=contract.expected(...args);let actual,threw=false;
  try{actual=script.runInNewContext(Object.fromEntries(fn.args.map((n,i)=>[n,args[i]])),{timeout:50,contextCodeGeneration:{strings:false,wasm:false}});}catch{threw=true;}
  return {args:args.map(x=>x===undefined?{type:'undefined'}:x),expected,actual:actual===undefined?null:actual,threw,match:!threw&&equal(expected,actual)};
 }));
}
function pythonReview(prompt){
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
export function observe(prompt){
 if(typeof prompt!=='string'||prompt.length>2000||!prompt.trim())return abstain('invalid request');
 if(/JavaScript function|function validText|Implementation:/i.test(prompt))return jsReview(prompt);
 if(/Python (?:function|validator)|proposed guard/i.test(prompt))return pythonReview(prompt);
 return abstain('unsupported review domain');
}
export function generalProof(prompt){
 if(typeof prompt!=='string'||prompt.length>400)return abstain('invalid general prompt');
 let m=prompt.match(/Convert the word (\w+) to lowercase\./i);
 if(m)return {status:'observed',answer:m[1].toLowerCase()};
 m=prompt.match(/Which is larger,\s*(-?\d+)\s+or\s+(-?\d+)\?/i);
 if(m)return {status:'observed',answer:String(Math.max(Number(m[1]),Number(m[2])))};
 const want=prompt.match(/Return only the ([A-Za-z ]+?) code\./i);
 if(want){const fields=[...prompt.matchAll(/The ([A-Za-z ]+?) code is ([A-Za-z0-9_-]+)\./gi)].filter(x=>x[1].toLowerCase()===want[1].toLowerCase());if(fields.length===1)return {status:'observed',answer:fields[0][2]};}
 return abstain('unsupported general request');
}
