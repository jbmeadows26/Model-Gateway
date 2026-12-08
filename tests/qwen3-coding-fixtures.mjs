// Frozen engineering fixtures, separate from the rejected general-purpose gate.
import {qualityCases,assessQualityCase} from './private-quality-fixtures.mjs';
const prior=qualityCases.filter(c=>c.role==='coding').map(c=>({id:c.id,prompt:c.prompt,partition:'previous-baseline'}));
const newCases=[
 {id:'sum-pair',name:'sumPair',params:['a','b'],expressions:['a+b','b+a'],prompt:'Write only a JavaScript function named sumPair with parameters a and b that returns their sum. Use a single return statement. No examples or explanation.'},
 {id:'half-value',name:'halfValue',params:['n'],expressions:['n/2','n*0.5','0.5*n'],prompt:'Write only a JavaScript function named halfValue with parameter n that returns half of n. Use a single return statement. No examples or explanation.'},
 {id:'at-least',name:'atLeast',params:['n','limit'],expressions:['n>=limit','limit<=n'],prompt:'Write only a JavaScript function named atLeast with parameters n and limit that returns whether n is greater than or equal to limit. Use a single return statement. No examples or explanation.'},
 {id:'first-item',name:'firstItem',params:['items'],expressions:['items[0]','items.at(0)'],prompt:'Write only a JavaScript function named firstItem with parameter items, a nonempty array, that returns its first item. Use a single return statement. No examples or explanation.'},
 {id:'uppercase-word',name:'uppercaseWord',params:['word'],expressions:['word.toUpperCase()'],prompt:'Write only a JavaScript function named uppercaseWord with parameter word that returns the uppercase version of that string. Use a single return statement. No examples or explanation.'},
 {id:'is-even',name:'isEven',params:['n'],expressions:['n%2===0','0===n%2','n%2==0','0==n%2'],prompt:'Write only a JavaScript function named isEven with parameter n, an integer, returning a boolean indicating whether n is even. Use the remainder operator and a single return statement. No examples or explanation.'}
].map(c=>Object.freeze({...c,partition:'new-coding-cases',params:Object.freeze(c.params),expressions:Object.freeze(c.expressions)}));
export const codingCases=Object.freeze([...prior.map(Object.freeze),...newCases]);
export function gradeCoding(id,answer){
 const c=codingCases.find(x=>x.id===id);if(!c)throw Error('Unknown coding fixture');
 if(c.partition==='previous-baseline')return assessQualityCase(id,answer);
 if(typeof answer!=='string'||!answer.trim())return {status:'unscored',reason:'Missing native response'};
 const raw=answer.trim();
 const fence=raw.match(/^~~~(?:javascript|js)?[ \t]*\r?\n([\s\S]+?)\r?\n~~~$/i)||raw.match(new RegExp('^'+String.fromCharCode(96).repeat(3)+'(?:javascript|js)?[ \\t]*\\r?\\n([\\s\\S]+?)\\r?\\n'+String.fromCharCode(96).repeat(3)+'$','i'));
 const code=fence?fence[1].trim():raw;
 const m=code.match(/^function\s+([A-Za-z_$][\w$]*)\s*\(\s*([A-Za-z_$][\w$]*(?:\s*,\s*[A-Za-z_$][\w$]*)*)\s*\)\s*\{\s*return\s+([^\r\n;{}]+?)\s*;?\s*\}\s*$/);
 if(!m)return {status:'unscored',reason:'Not a single complete reviewed return function'};
 if(m[1]!==c.name||m[2].split(',').map(p=>p.trim()).join(',')!==c.params.join(','))return {status:'nonconforming',reason:'Function signature mismatch'};
 // Tokenize before comparison: never remove whitespace inside identifiers/operators
 // or execute arbitrary generated source. Only exact reviewed token sequences pass.
 const tokenize=s=>{
  const tokens=[];let rest=s.trim();
  while(rest){const m=rest.match(/^(===|==|>=|<=|[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|[+*/%.\[\]()])/);if(!m)return null;tokens.push(m[0]);rest=rest.slice(m[0].length).trimStart();}
  return tokens;
 };
 const actual=tokenize(m[3]);
 if(!actual)return {status:'unscored',reason:'Unreviewed expression syntax'};
 if(c.expressions.some(x=>JSON.stringify(tokenize(x))===JSON.stringify(actual)))return {status:'conforms',reason:'Matches reviewed expression tokens'};
 return {status:'nonconforming',reason:'Return expression differs from reviewed references'};
}
