// Qualification-only, nonexecuting closed grammar. No imports, candidate evaluation,
// dynamic property dispatch, external I/O, model calls, or authority.
const invalid=()=>{throw Error('UNSUPPORTED');};
const check=b=>{if(!b)invalid();};
const names=/^[A-Za-z_][A-Za-z0-9_]{0,31}$/;
const reserved=new Set(['constructor','prototype','__proto__','globalThis','process','eval','Function','require','import','this','arguments','undefined','null','true','false','typeof','return','function','class','new']);
// Strict/module binding identifiers: reject all keywords and contextual reserved bindings.
for(const word of 'await break case catch const continue debugger default delete do else enum export extends finally for if implements in instanceof interface let package private protected public static super switch throw try var void while with yield'.split(' '))reserved.add(word);
const pythonReserved=new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield ValueError'.split(' '));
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
 check(r.form==='expression'?contracts[r.contract]===1:r.form==='python'||r.form==='absent'?name(r.parameter):r.parameter===null);
}
function tokenize(s){
 // Reject unsupported maximal-munch operators rather than splitting them into
 // a different program. Leading-zero decimal spellings are not module literals.
 check(!/(?:\+\+|--)/.test(s));
 const out=[];let pos=0;
 const token=/\s+|(?:===|!==|>=|<=|&&|\*\*)|[A-Za-z_][A-Za-z0-9_]*|[0-9]+|['"]string['"]|[+\-*<>().,\[\]{};]/y;
 while(pos<s.length){token.lastIndex=pos;const m=token.exec(s);check(m);pos=token.lastIndex;if(!/^\s+$/.test(m[0])){check(!/^0[0-9]+$/.test(m[0]));
  // A digit immediately followed by a dot starts a numeric literal, not
  // a member operator. Decimal/exponent literals are outside this grammar.
  check(!/^\d+$/.test(m[0])||s[pos]!=='.');
  out.push(m[0]);}check(out.length<=96);}
 return out;
}
function jsTree(r){
 const t=tokenize(r.candidate);let i=0,depth=0;const peek=()=>t[i];const take=()=>{check(i<t.length);return t[i++];};
 const expect=x=>check(take()===x);
 let params=[];
 if(r.form==='function'){
  check(!/\breturn[ \t]*[\r\n]/.test(r.candidate));
  expect('function');const fn=take();check(name(fn));if(r.contract==='TEXT')check(fn==='validText');expect('(');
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
  else if(/^(?:0|[1-9]\d{0,3})$/.test(x)){check(Number(x)<=1000);a=['CONST',Number(x)];}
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
 // Postfix operators bind before prefix operators. Never attach an extra
 // postfix to a prefix expression unless the source explicitly groups it.
 function unary(){
  check(++depth<=12);let a;
  if(peek()==='typeof'||peek()==='-'){const op=take();a=[op==='typeof'?'TYPE':'NEG',unary()];}
  else a=primary();
  depth--;return a;
 }
 const precedence={'&&':1,'===':2,'!==':2,'>':3,'<':3,'>=':3,'<=':3,'+':4,'-':4,'*':5};
 function expr(min){
  check(++depth<=12);let a=unary();
  while(own(precedence,peek())&&precedence[peek()]>=min){const op=take();a=[op,a,expr(precedence[op]+1)];}
  depth--;return a;
 }
 const tree=expr(0);
 if(r.form==='function'){if(peek()===';')take();expect('}');}
 check(i===t.length);
 return tree;
}
// Positive results require a structural equivalence witness, not merely a
// finite collection of passing examples. These identities are valid for the
// declared contract domains (numbers, integers, ordinary arrays, strings and
// ordinary dictionaries, with trusted unmodified language intrinsics).
// Unknown equivalent expressions abstain; this is intentionally not a
// general theorem prover. No fixture IDs or expected verdicts enter here.
function provesJS(r,tree){
 const a=['ARG',0],b=['ARG',1],c=n=>['CONST',n],len=['LENGTH',a],trimLen=['LENGTH',['TRIM',a]];
 const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
 const either=(x,...ys)=>ys.some(y=>eq(x,y));
 switch(r.contract){
 case 'ADD':return either(tree,['+',a,b],['+',b,a]);
 case 'LENGTH':return eq(tree,len);
 case 'FIRST':return eq(tree,['FIRST',a]);
 case 'DOUBLE':return either(tree,['*',a,c(2)],['*',c(2),a],['+',a,a]);
 case 'NEXT':return either(tree,['+',a,c(1)],['+',c(1),a]);
 case 'LOWER':return either(tree,['>=',a,c(r.bound)],['<=',c(r.bound),a]);
 case 'NEGATIVE':return either(tree,['<',a,c(0)],['>',c(0),a]);
 case 'EMPTY':return either(tree,['===',len,c(0)],['===',c(0),len]);
 case 'TEXT':{
  // Preserve short circuit: the type guard must precede all property access.
  const clauses=[];
  function flatten(n){if(n[0]==='&&'){flatten(n[1]);flatten(n[2]);}else clauses.push(n);}
  flatten(tree);
  if(clauses.length!==3||!either(clauses[0],['===',['TYPE',a],c('string')],['===',c('string'),['TYPE',a]]))return false;
  const upper=n=>either(n,['<=',len,c(r.bound)],['>=',c(r.bound),len]);
  const nonblank=n=>either(n,['>',trimLen,c(0)],['<',c(0),trimLen],['>=',trimLen,c(1)],['<=',c(1),trimLen]);
  return upper(clauses[1])&&nonblank(clauses[2])||nonblank(clauses[1])&&upper(clauses[2]);
 }
 default:return false;
 }
}
const numeric=x=>typeof x==='number'&&Number.isFinite(x)&&Math.abs(x)<=1e6;
// Distinguish interpreter limitations from a proven exception in the candidate's
// language semantics. The sentinel is private; arbitrary interpreter errors,
// unsupported coercions and resource failures cannot establish a mismatch.
// Only the trusted, ordinary sample values can reach these fixed operations.
const observedTypeError=Symbol('observed-candidate-type-error');
const nullish=x=>x===null||x===undefined;
const ordinaryWithoutTrim=x=>typeof x==='number'||typeof x==='boolean'||Array.isArray(x)||
 (x!==null&&typeof x==='object'&&Object.getPrototypeOf(x)===Object.prototype&&!Object.hasOwn(x,'trim'));
function evaluate(tree,args){
 let steps=0;
 function walk(n){
  check(++steps<=96);const op=n[0];
  if(op==='CONST')return n[1];
  if(op==='ARG')return args[n[1]];
  const a=walk(n[1]);
  if(op==='TYPE')return typeof a;
  if(op==='NEG'){check(numeric(a));return -a;}
  if(op==='FIRST'){
   if(nullish(a))throw observedTypeError;
   check(Array.isArray(a)&&a.length>0);return a[0];
  }
  if(op==='TRIM'){
   if(nullish(a)||ordinaryWithoutTrim(a))throw observedTypeError;
   check(typeof a==='string');return a.trim();
  }
  if(op==='LENGTH'){
   if(nullish(a))throw observedTypeError;
   check(typeof a==='string'||Array.isArray(a));return a.length;
  }
  if(op==='&&')return a?walk(n[2]):a;
  const b=walk(n[2]);
  if(op==='===')return a===b;
  if(op==='!==')return a!==b;
  check(numeric(a)&&numeric(b));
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
 check(!pythonReserved.has(r.parameter));
 if(r.form==='absent')return {observations:[false,true,true,true,true,false],proven:false};
 const s=r.candidate.trim();
 check(!/\r|\t/.test(s));
 check(!s.includes('\n')||/^[^\n]+:\n {4}raise [^\n]+$/.test(s));
 const id='([A-Za-z_][A-Za-z0-9_]{0,31})';
 const quoted="(['\"])([A-Za-z_][A-Za-z0-9_]{0,31})\\1";
 // Fixed diagnostic text grammar; no arbitrary message payloads, escape sequences or comments.
 const tail=String.raw`\s*:\s*raise\s+ValueError\(\s*(?:"missing [A-Za-z_][A-Za-z0-9_]*(?: field)?"|'missing [A-Za-z_][A-Za-z0-9_]*(?: field)?')\s*\)$`;
 let m,kind,k;
 if((m=s.match(new RegExp('^if\\s+'+quoted+'\\s+not\\s+in\\s+'+id+'(?:\\.keys\\(\\))?'+tail)))){kind='member';k=m[2];check(m[3]===r.parameter);}
 else if((m=s.match(new RegExp('^if\\s+not\\s*\\(\\s*'+quoted+'\\s+in\\s+'+id+'\\s*\\)'+tail)))){kind='member';k=m[2];check(m[3]===r.parameter);}
 else if((m=s.match(/^if\s+([A-Za-z_]\w*)\.get\(\s*(['"])([A-Za-z_]\w*)\2\s*\)\s+is\s+None\s*:\s*raise\s+ValueError\(\s*(?:"missing [A-Za-z_]\w*(?: field)?"|'missing [A-Za-z_]\w*(?: field)?')\s*\)$/))){kind='null';k=m[3];check(m[1]===r.parameter);}
 else if((m=s.match(/^([A-Za-z_]\w*)\.setdefault\(\s*(['"])([A-Za-z_]\w*)\2\s*,\s*None\s*\)$/))){kind='mutation';k=m[3];check(m[1]===r.parameter);}
 else if((m=s.match(/^assert\s+([A-Za-z_]\w*)\(([A-Za-z_]\w*)\)\s*==\s*\{\s*(['"])([A-Za-z_]\w*)\3\s*:\s*(['"])None\5\s*\}$/))){
  // A self-call assertion is not a missing-key membership guard. No call executed.
  check(m[1]==='validate'&&m[2]===r.parameter&&name(m[4]));return {observations:[false,false,false,false,false,false],proven:false};
 }else invalid();
 check(name(k));
 const other=k===r.key?'other':k;
 const records=[{}, {[r.key]:null},{[r.key]:0},{[r.key]:false},{[r.key]:'x'},{[other]:1}];
 const observations=records.map(v=>{
  const expected=!own(v,r.key),has=own(v,k);
  const rejected=kind==='member'?!has:kind==='null'?(!has||v[k]===null):false;
  const mutated=kind==='mutation'&&!has;
  return rejected===expected&&!mutated;
 });
 return {observations,proven:kind==='member'&&k===r.key};
}
export function verifyTyped(request){
 try{
  shape(request);
  let observations,proven=false;
  if(request.contract==='MEMBERSHIP')({observations,proven}=python(request));
  else {
   const tree=jsTree(request);
   proven=provesJS(request,tree);
   observations=samples(request).map(([args,expected])=>{
    try{return Object.is(evaluate(tree,args),expected);}
    catch(e){
     // A demonstrated candidate exception violates the declared nonthrowing
     // contract. Every unsupported or internal failure aborts to ABSTAIN.
     if(e===observedTypeError)return false;
     throw e;
    }
   });
  }
  check(observations.length>0&&observations.length<=24&&observations.every(x=>typeof x==='boolean'));
  const all=observations.every(Boolean);
  // Neither an unproved all-pass sample nor a contradictory proof may be
  // promoted to a behavioral verdict. Retain the fixed fail-closed schema.
  if(all!==proven&& (all||proven))invalid();
  return {status:'OBSERVED',contract:request.contract,observations,verdict:all?'YES':'NO',authorization:'BLOCKED'};
 }catch{return {status:'ABSTAIN',contract:'NONE',observations:[],verdict:'ABSTAIN',authorization:'BLOCKED'};}
}
