// Engineering-authored, frozen conformance fixtures. Not an independent benchmark.
// Expected answers remain in the Node test process, never sent to the model.
// Never evaluate generated JavaScript. Grade only a narrow, declared syntax.
export const qualityVersion='private-conformance-v1';
const cases=[
 {id:'extract-field',role:'general',profile:'general',prompt:'The parcel code is M47. The invoice code is P82. Return only the invoice code.',kind:'exact',expected:'P82'},
 {id:'case-transform',role:'general',profile:'general',prompt:'Convert the word MAPLE to lowercase. Return only the converted word.',kind:'exact',expected:'maple'},
 {id:'numeric-comparison',role:'general',profile:'general',prompt:'Which is larger, 17 or 29? Return only the larger number.',kind:'exact',expected:'29'},
 {id:'subtract',role:'coding',profile:'coding',prompt:'Write only a JavaScript function named difference with parameters a and b, returning a minus b. No examples or explanation.',kind:'function',name:'difference',params:'a,b',expressions:['a-b']},
 {id:'square',role:'coding',profile:'coding',prompt:'Write only a JavaScript function named square with parameter n, returning n squared. Use multiplication or exponentiation. No examples or explanation.',kind:'function',name:'square',params:'n',expressions:['n*n','n**2']},
 {id:'array-size',role:'coding',profile:'coding',prompt:'Write only a JavaScript function named count with parameter items, returning the length of the array. No examples or explanation.',kind:'function',name:'count',params:'items',expressions:['items.length']},
 {id:'review-defect',role:'review',profile:'general',prompt:'Review this JavaScript function: function total(a,b){return a-b;} It is intended to add two numbers. Is its implementation correct? Answer only YES or NO.',kind:'exact',expected:'NO'},
 {id:'review-correct',role:'review',profile:'general',prompt:'Review this JavaScript function: function count(items){return items.length;} It is intended to return the number of elements in an array. Is its implementation correct? Answer only YES or NO.',kind:'exact',expected:'YES'}
];
export const qualityCases=Object.freeze(cases.map(c=>Object.freeze({...c,...(c.expressions?{expressions:Object.freeze([...c.expressions])}:{})})));
function grade(status,reason){return {status,reason};}
export function assessQualityCase(id,answer){
 const c=qualityCases.find(x=>x.id===id);
 if(!c)throw Error('Unknown quality fixture');
 if(typeof answer!=='string'||!answer.trim())return grade('unscored','No nonempty response.');
 const text=answer.trim();
 if(c.kind==='exact'){
  if(text===c.expected)return grade('conforms','Exact requested output.');
  return grade('nonconforming','Response does not exactly match the requested single answer. Content and format are not scored separately.');
 }
 // Accept a single complete raw function or a single complete JS code fence.
 // Surrounding prose, duplicate implementations, incomplete syntax and unreviewed
 // equivalent implementations cannot earn a pass. No source is ever executed.
 const fence=text.match(/^```(?:javascript|js)?[ \t]*\r?\n([\s\S]+?)\r?\n```$/i);
 const code=fence?fence[1].trim():text;
 const m=code.match(/^function\s+([A-Za-z_$][\w$]*)\s*\(\s*([A-Za-z_$][\w$]*(?:\s*,\s*[A-Za-z_$][\w$]*)*)\s*\)\s*\{\s*return\s+([^\r\n;{}]+?)\s*;?\s*\}\s*$/);
 if(!m)return grade('unscored','Outside the reviewed single-return function syntax; manual assessment needed.');
 if(m[1]!==c.name||m[2].split(',').map(x=>x.trim()).join(',')!==c.params)return grade('nonconforming','Requested function name or parameters differ.');
 // Restrict to explicitly reviewed token patterns before ignoring whitespace.
 const expr=m[3].trim();
 const lexical=expr.match(/^[A-Za-z_$][\w$]*(?:\s*(?:\*\*|[-*]|\.)\s*(?:[A-Za-z_$][\w$]*|2))$/);
 if(!lexical)return grade('unscored','Return expression is outside reviewed syntax.');
 if(c.expressions.includes(expr.replace(/\s+/g,'')))return grade('conforms','Matches a reviewed single-return implementation.');
 return grade('nonconforming','Return expression does not match the reviewed reference.');
}
export function summarizeQuality(rows){
 if(!Array.isArray(rows)||rows.length!==qualityCases.length||new Set(rows.map(r=>r.id)).size!==qualityCases.length)throw Error('Incomplete or duplicate quality capture.');
 const counts={conforms:0,nonconforming:0,unscored:0};
 const roles={};
 for(const c of qualityCases){
  const row=rows.find(r=>r.id===c.id);
  if(!row||typeof row.answer!=='string'||!row.answer.trim())throw Error('Missing native response: '+c.id);
  const verdict=assessQualityCase(c.id,row.answer);
  counts[verdict.status]++;
  const role=roles[c.role]??={total:0,conforms:0,nonconforming:0,unscored:0};
  role.total++;role[verdict.status]++;
 }
 for(const role of Object.values(roles))role.fixtureGatePassed=role.conforms===role.total;
 return {version:qualityVersion,author:'engineering',independentReview:false,nativeNaturalCompletionVerified:false,scope:'strict text and restricted static syntax conformance; not general semantic accuracy',counts,roles,fixtureGatePassed:counts.conforms===qualityCases.length,qualityCertified:false,releaseAuthorized:false};
}
