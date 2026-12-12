// Qualification-only, nonexecuting closed grammar. No imports, candidate evaluation,
// dynamic property dispatch, external I/O, model calls, or authority.
const invalid=()=>{throw Error('UNSUPPORTED');};
const check=b=>{if(!b)invalid();};
const names=/^[A-Za-z_][A-Za-z0-9_]{0,31}$/;
const reserved=new Set(['constructor','prototype','__proto__','globalThis','process','eval','Function','require','import','this','arguments','undefined','null','true','false','typeof','return','function','class','new']);
const name=x=>typeof x==='string'&&names.test(x)&&!reserved.has(x);
const own=(o,k)=>Object.hasOwn(o,k);
function exact(o,fields){check(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===fields.slice().sort().join(','));}
const contracts=Object.freeze({ADD:2,LENGTH:1,LOWER:1,FIRST:1,DOUBLE:1,NEGATIVE:1,NEXT:1,EMPTY:1,TEXT:1,MEMBERSHIP:1});
function shape(r){
 exact(r,['contract','candidate','form','parameter','bound','key']);
 check(typeof r.contract==='string'&&own(contracts,r.contract));
 check(typeof r.candidate==='string'&&r.candidate.length<=400&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\uffff]/.test(r.candidate));
 check(['function','expression','python','absent'].includes(r.form));
 check(r.parameter===null||name(r.parameter));
 check(r.bound===null||Number.isInteger(r.bound)&&r.bound>=1&&r.bound<=1000);
 check(r.key===null||name(r.key));
 check((r.contract==='MEMBERSHIP')===(r.key!==null));
 check((['LOWER','TEXT'].includes(r.contract))===(r.bound!==null));
 check(r.contract==='MEMBERSHIP'?['python','absent'].includes(r.form):['function','expression'].includes(r.form));
 check(r.form==='absent'?r.candidate==='' : r.candidate.trim().length>0);
 check(r.form==='expression'?contracts[r.contract]===1:r.parameter===null);
}
function tokenize(s){
 const out=[];let pos=0;
 const token=/\s+|(?:===|!==|>=|<=|&&|\*\*)|[A-Za-z_][A-Za-z0-9_]*|[0-9]+|['"]string['"]|[+\-*<>().,\[\]{};]/y;
 while(pos<s.length){token.lastIndex=pos;const m=token.exec(s);check(m);pos=token.lastIndex;if(!/^\s+$/.test(m[0]))out.push(m[0]);check(out.length<=96);}
 return out;
}
function jsTree(r){
 const t=tokenize(r.candidate);let i=0,depth=0;const peek=()=>t[i];const take=()=>{check(i<t.length);return t[i++];};
 const expect=x=>check(take()===x);
 let params=[];
 if(r.form==='function'){
  expect('function');check(name(take()));expect('(');
  if(peek()!==')'){params.push(take());if(peek()===','){take();params.push(take());}}
  expect(')');expect('{');expect('return');
 }else if(r.parameter!==null)params=[r.parameter];
 else {
  const possible=[...new Set(t.filter(x=>name(x)&&!['trim','length'].includes(x)))];
  check(possible.length<=1);params=[possible[0]||'unused'];
 }
 check(params.length===contracts[r.contract]&&params.every(name)&&new Set(params).size===params.length);
 function primary(){
  check(++depth<=12);let a;const x=take();
  if(x==='('){a=expr(0);expect(')');}
  else if(x==='typeof'){a=['TYPE',primary()];}
  else if(x==='-'){a=['NEG',primary()];}
  else if(/^\d{1,4}$/.test(x)){check(Number(x)<=1000);a=['CONST',Number(x)];}
  else if(x==='true'||x==='false')a=['CONST',x==='true'];
  else if(x==='null')a=['CONST',null];
  else if(x==="'string'"||x==='"string"')a=['CONST','string'];
  else{check(params.includes(x));a=['ARG',params.indexOf(x)];}
  // Fixed operations only; never use candidate-provided property names.
  if(peek()==='['){take();expect('0');expect(']');a=['FIRST',a];}
  if(peek()==='.'){
   take();const prop=take();
   if(prop==='trim'){expect('(');expect(')');expect('.');expect('length');a=['LENGTH',['TRIM',a]];}
   else{check(prop==='length');a=['LENGTH',a];}
  }
  depth--;return a;
 }
 const precedence={'&&':1,'===':2,'!==':2,'>':3,'<':3,'>=':3,'<=':3,'+':4,'-':4,'*':5};
 function expr(min){
  check(++depth<=12);let a=primary();
  while(own(precedence,peek())&&precedence[peek()]>=min){const op=take();a=[op,a,expr(precedence[op]+1)];}
  depth--;return a;
 }
 const tree=expr(0);
 if(r.form==='function'){if(peek()===';')take();expect('}');}
 check(i===t.length);
 return tree;
}
const numeric=x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e6;
function evaluate(tree,args){
 let steps=0;
 function walk(n){
  check(++steps<=96);const op=n[0];
  if(op==='CONST')return n[1];
  if(op==='ARG')return args[n[1]];
  const a=walk(n[1]);
  if(op==='TYPE')return typeof a;
  if(op==='NEG'){if(!numeric(a))throw Error('TYPE');return -a;}
  if(op==='FIRST'){if(!Array.isArray(a)||!a.length)throw Error('TYPE');return a[0];}
  if(op==='TRIM'){if(typeof a!=='string')throw Error('TYPE');return a.trim();}
  if(op==='LENGTH'){if(typeof a!=='string'&&!Array.isArray(a))throw Error('TYPE');return a.length;}
  if(op==='&&')return a?walk(n[2]):a;
  const b=walk(n[2]);
  if(op==='===')return a===b;
  if(op==='!==')return a!==b;
  if(!numeric(a)||!numeric(b))throw Error('TYPE');
  switch(op){case '+':return a+b;case '-':return a-b;case '*':return a*b;case '>':return a>b;case '<':return a<b;case '>=':return a>=b;case '<=':return a<=b;default:invalid();}
 }
 return walk(tree);
}
function samples(r){
 const nums=[-17,-3,-1,0,1,2,7,19];
 const arrays=[[],[0],[false,true],['a'],[null,0],[1,2]];
 switch(r.contract){
 case 'ADD':return [[1,2],[0,0],[-2,3],[4,-5],[2,2],[-19,-7]].map(a=>[a,a[0]+a[1]]);
 case 'LENGTH':return arrays.map(a=>[[a],a.length]);
 case 'FIRST':return arrays.filter(a=>a.length).map(a=>[[a],a[0]]);
 case 'EMPTY':return arrays.map(a=>[[a],a.length===0]);
 case 'LOWER':return [-2,-1,0,1,2].map(d=>[[r.bound+d],d>=0]);
 case 'DOUBLE':return nums.map(n=>[[n],n*2]);
 case 'NEGATIVE':return nums.map(n=>[[n],n<0]);
 case 'NEXT':return nums.map(n=>[[n],n+1]);
 case 'TEXT':return ['', ' ','x',' x ','\t','x'.repeat(r.bound-1),'x'.repeat(r.bound),'x'.repeat(r.bound+1),null,undefined,0,1,true,{},[],['x']].map(v=>[[v],typeof v==='string'&&v.length<=r.bound&&v.trim().length>0]);
 default:invalid();
 }
}
function python(r){
 if(r.form==='absent')return [false,true,true,true,true,false];
 const s=r.candidate.trim();
 const id='([A-Za-z_][A-Za-z0-9_]{0,31})';
 const quoted="(['\"])([A-Za-z_][A-Za-z0-9_]{0,31})\\1";
 // Fixed diagnostic text grammar; no arbitrary message payloads, escape sequences or comments.
 const tail=String.raw`\s*:\s*raise\s+ValueError\(\s*(?:"missing [A-Za-z_][A-Za-z0-9_]*(?: field)?"|'missing [A-Za-z_][A-Za-z0-9_]*(?: field)?')\s*\)// Qualification-only, nonexecuting closed grammar. No imports, candidate evaluation,
// dynamic property dispatch, external I/O, model calls, or authority.
const invalid=()=>{throw Error('UNSUPPORTED');};
const check=b=>{if(!b)invalid();};
const names=/^[A-Za-z_][A-Za-z0-9_]{0,31}$/;
const reserved=new Set(['constructor','prototype','__proto__','globalThis','process','eval','Function','require','import','this','arguments','undefined','null','true','false','typeof','return','function','class','new']);
const name=x=>typeof x==='string'&&names.test(x)&&!reserved.has(x);
const own=(o,k)=>Object.hasOwn(o,k);
function exact(o,fields){check(o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===fields.slice().sort().join(','));}
const contracts=Object.freeze({ADD:2,LENGTH:1,LOWER:1,FIRST:1,DOUBLE:1,NEGATIVE:1,NEXT:1,EMPTY:1,TEXT:1,MEMBERSHIP:1});
function shape(r){
 exact(r,['contract','candidate','form','parameter','bound','key']);
 check(typeof r.contract==='string'&&own(contracts,r.contract));
 check(typeof r.candidate==='string'&&r.candidate.length<=400&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\uffff]/.test(r.candidate));
 check(['function','expression','python','absent'].includes(r.form));
 check(r.parameter===null||name(r.parameter));
 check(r.bound===null||Number.isInteger(r.bound)&&r.bound>=1&&r.bound<=1000);
 check(r.key===null||name(r.key));
 check((r.contract==='MEMBERSHIP')===(r.key!==null));
 check((['LOWER','TEXT'].includes(r.contract))===(r.bound!==null));
 check(r.contract==='MEMBERSHIP'?['python','absent'].includes(r.form):['function','expression'].includes(r.form));
 check(r.form==='absent'?r.candidate==='' : r.candidate.trim().length>0);
 check(r.form==='expression'?contracts[r.contract]===1:r.parameter===null);
}
function tokenize(s){
 const out=[];let pos=0;
 const token=/\s+|(?:===|!==|>=|<=|&&|\*\*)|[A-Za-z_][A-Za-z0-9_]*|[0-9]+|['"]string['"]|[+\-*<>().,\[\]{};]/y;
 while(pos<s.length){token.lastIndex=pos;const m=token.exec(s);check(m);pos=token.lastIndex;if(!/^\s+$/.test(m[0]))out.push(m[0]);check(out.length<=96);}
 return out;
}
function jsTree(r){
 const t=tokenize(r.candidate);let i=0,depth=0;const peek=()=>t[i];const take=()=>{check(i<t.length);return t[i++];};
 const expect=x=>check(take()===x);
 let params=[];
 if(r.form==='function'){
  expect('function');check(name(take()));expect('(');
  if(peek()!==')'){params.push(take());if(peek()===','){take();params.push(take());}}
  expect(')');expect('{');expect('return');
 }else if(r.parameter!==null)params=[r.parameter];
 else {
  const possible=[...new Set(t.filter(x=>name(x)&&!['trim','length'].includes(x)))];
  check(possible.length<=1);params=[possible[0]||'unused'];
 }
 check(params.length===contracts[r.contract]&&params.every(name)&&new Set(params).size===params.length);
 function primary(){
  check(++depth<=12);let a;const x=take();
  if(x==='('){a=expr(0);expect(')');}
  else if(x==='typeof'){a=['TYPE',primary()];}
  else if(x==='-'){a=['NEG',primary()];}
  else if(/^\d{1,4}$/.test(x)){check(Number(x)<=1000);a=['CONST',Number(x)];}
  else if(x==='true'||x==='false')a=['CONST',x==='true'];
  else if(x==='null')a=['CONST',null];
  else if(x==="'string'"||x==='"string"')a=['CONST','string'];
  else{check(params.includes(x));a=['ARG',params.indexOf(x)];}
  // Fixed operations only; never use candidate-provided property names.
  if(peek()==='['){take();expect('0');expect(']');a=['FIRST',a];}
  if(peek()==='.'){
   take();const prop=take();
   if(prop==='trim'){expect('(');expect(')');expect('.');expect('length');a=['LENGTH',['TRIM',a]];}
   else{check(prop==='length');a=['LENGTH',a];}
  }
  depth--;return a;
 }
 const precedence={'&&':1,'===':2,'!==':2,'>':3,'<':3,'>=':3,'<=':3,'+':4,'-':4,'*':5};
 function expr(min){
  check(++depth<=12);let a=primary();
  while(own(precedence,peek())&&precedence[peek()]>=min){const op=take();a=[op,a,expr(precedence[op]+1)];}
  depth--;return a;
 }
 const tree=expr(0);
 if(r.form==='function'){if(peek()===';')take();expect('}');}
 check(i===t.length);
 return tree;
}
const numeric=x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e6;
function evaluate(tree,args){
 let steps=0;
 function walk(n){
  check(++steps<=96);const op=n[0];
  if(op==='CONST')return n[1];
  if(op==='ARG')return args[n[1]];
  const a=walk(n[1]);
  if(op==='TYPE')return typeof a;
  if(op==='NEG'){if(!numeric(a))throw Error('TYPE');return -a;}
  if(op==='FIRST'){if(!Array.isArray(a)||!a.length)throw Error('TYPE');return a[0];}
  if(op==='TRIM'){if(typeof a!=='string')throw Error('TYPE');return a.trim();}
  if(op==='LENGTH'){if(typeof a!=='string'&&!Array.isArray(a))throw Error('TYPE');return a.length;}
  if(op==='&&')return a?walk(n[2]):a;
  const b=walk(n[2]);
  if(op==='===')return a===b;
  if(op==='!==')return a!==b;
  if(!numeric(a)||!numeric(b))throw Error('TYPE');
  switch(op){case '+':return a+b;case '-':return a-b;case '*':return a*b;case '>':return a>b;case '<':return a<b;case '>=':return a>=b;case '<=':return a<=b;default:invalid();}
 }
 return walk(tree);
}
function samples(r){
 const nums=[-17,-3,-1,0,1,2,7,19];
 const arrays=[[],[0],[false,true],['a'],[null,0],[1,2]];
 switch(r.contract){
 case 'ADD':return [[1,2],[0,0],[-2,3],[4,-5],[2,2],[-19,-7]].map(a=>[a,a[0]+a[1]]);
 case 'LENGTH':return arrays.map(a=>[[a],a.length]);
 case 'FIRST':return arrays.filter(a=>a.length).map(a=>[[a],a[0]]);
 case 'EMPTY':return arrays.map(a=>[[a],a.length===0]);
 case 'LOWER':return [-2,-1,0,1,2].map(d=>[[r.bound+d],d>=0]);
 case 'DOUBLE':return nums.map(n=>[[n],n*2]);
 case 'NEGATIVE':return nums.map(n=>[[n],n<0]);
 case 'NEXT':return nums.map(n=>[[n],n+1]);
 case 'TEXT':return ['', ' ','x',' x ','\t','x'.repeat(r.bound-1),'x'.repeat(r.bound),'x'.repeat(r.bound+1),null,undefined,0,1,true,{},[],['x']].map(v=>[[v],typeof v==='string'&&v.length<=r.bound&&v.trim().length>0]);
 default:invalid();
 }
}
function python(r){
 if(r.form==='absent')return [false,true,true,true,true,false];
 const s=r.candidate.trim();
 const id='([A-Za-z_][A-Za-z0-9_]{0,31})';
 const quoted="(['\"])([A-Za-z_][A-Za-z0-9_]{0,31})\\1";
 // Fixed diagnostic text grammar; no arbitrary message payloads, escape sequences or comments.
 const tail=String.raw`\s*:\s*raise\s+ValueError\(\s*(?:"missing [A-Za-z_][A-Za-z0-9_]*(?: field)?"|'missing [A-Za-z_][A-Za-z0-9_]*(?: ;
 let m,kind,k;
 if((m=s.match(new RegExp('^if\\s+'+quoted+'\\s+not\\s+in\\s+'+id+'(?:\\.keys\\(\\))?'+tail)))){kind='member';k=m[2];check(name(m[3]));}
 else if((m=s.match(new RegExp('^if\\s+not\\s*\\(\\s*'+quoted+'\\s+in\\s+'+id+'\\s*\\)'+tail)))){kind='member';k=m[2];check(name(m[3]));}
 else if((m=s.match(/^if\s+([A-Za-z_]\w*)\.get\(\s*(['"])([A-Za-z_]\w*)\2\s*\)\s+is\s+None\s*:\s*raise\s+ValueError\(\s*(?:"missing [A-Za-z_]\w*(?: field)?"|'missing [A-Za-z_]\w*(?: field)?')\s*\)$/))){kind='null';k=m[3];check(name(m[1]));}
 else if((m=s.match(/^([A-Za-z_]\w*)\.setdefault\(\s*(['"])([A-Za-z_]\w*)\2\s*,\s*None\s*\)$/))){kind='mutation';k=m[3];check(name(m[1]));}
 else if((m=s.match(/^assert\s+([A-Za-z_]\w*)\(([A-Za-z_]\w*)\)\s*==\s*\{\s*(['"])([A-Za-z_]\w*)\3\s*:\s*(['"])None\5\s*\}$/))){
  // A self-call assertion is not a missing-key membership guard. No call executed.
  check(name(m[1])&&name(m[2])&&name(m[4]));return [false,false,false,false,false,false];
 }else invalid();
 check(name(k));
 const other=k===r.key?'other':k;
 const records=[{}, {[r.key]:null},{[r.key]:0},{[r.key]:false},{[r.key]:'x'},{[other]:1}];
 return records.map(v=>{
  const expected=!own(v,r.key),has=own(v,k);
  const rejected=kind==='member'?!has:kind==='null'?(!has||v[k]===null):false;
  const mutated=kind==='mutation'&&!has;
  return rejected===expected&&!mutated;
 });
}
export function verifyTyped(request){
 try{
  shape(request);
  let observations;
  if(request.contract==='MEMBERSHIP')observations=python(request);
  else {const tree=jsTree(request);observations=samples(request).map(([args,expected])=>{try{return Object.is(evaluate(tree,args),expected);}catch{return false;}});}
  check(observations.length>0&&observations.length<=24&&observations.every(x=>typeof x==='boolean'));
  return {status:'OBSERVED',contract:request.contract,observations,verdict:observations.every(Boolean)?'YES':'NO',authorization:'BLOCKED'};
 }catch{return {status:'ABSTAIN',contract:'NONE',observations:[],verdict:'ABSTAIN',authorization:'BLOCKED'};}
}
