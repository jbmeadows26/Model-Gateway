// Pure local review primitives. No model dispatch, I/O, or automatic promotion.
const MAX=1000000;
const own=(o,k)=>Object.hasOwn(o,k);
const money=v=>{if(typeof v!=='string'||!/^(0|[1-9]\d{0,11})\.\d{2}$/.test(v))throw Error('Invalid decimal amount');return BigInt(v.replace('.',''));};
const fmt=n=>(n<0n?'-':'')+( (n<0n?-n:n)/100n)+'.'+String((n<0n?-n:n)%100n).padStart(2,'0');
const qty=v=>{if(typeof v!=='string'||!/^[1-9]\d{0,5}$/.test(v))throw Error('Invalid quantity');return BigInt(v);};
const rate=v=>{const x=money(v);if(x>10000n)throw Error('Invalid percentage');return x;};
const percent=(n,r)=>(n*r+5000n)/10000n; // explicit half-up, positive amounts only
const iso=s=>{if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===s;};
export function verifyInvoice(d){
 const checks=[];const add=(field,stated,computed,ok,reason)=>checks.push({field,stated,computed,status:ok?'match':'mismatch',reason});
 if(!d||typeof d!=='object'||Array.isArray(d))throw Error('Invalid invoice');
 const required=['currency','date','dueDate','lines','subtotal','discount','discountRate','tax','taxRate','total'];
 for(const k of required)if(!own(d,k))throw Error('Missing required field: '+k);
 if(!Array.isArray(d.lines)||d.lines.length<1||d.lines.length>1000)throw Error('Invalid line count');
 if(!['USD','EUR','GBP','CAD','AUD'].includes(d.currency))throw Error('Unsupported currency or scale');
 if(!iso(d.date)||!iso(d.dueDate))throw Error('Invalid date');
 add('dueDate',d.dueDate,d.date,d.dueDate>=d.date,'due date must not precede issue date');
 const ids=new Set();let subtotal=0n;
 for(const [i,l] of d.lines.entries()){
  if(!l||typeof l.id!=='string'||! /^[A-Za-z0-9_-]{1,80}$/.test(l.id))throw Error('Invalid line id');
  add('lines.'+i+'.id',l.id,null,!ids.has(l.id),'unique line identifier');ids.add(l.id);
  add('lines.'+i+'.currency',l.currency,d.currency,l.currency===d.currency,'currency consistency');
  const computed=qty(l.quantity)*money(l.unitPrice),stated=money(l.amount);subtotal+=computed;
  add('lines.'+i+'.amount',l.amount,fmt(computed),stated===computed,'quantity times unit price');
 }
 const discount=percent(subtotal,rate(d.discountRate)),tax=percent(subtotal-discount,rate(d.taxRate)),total=subtotal-discount+tax;
 for(const [k,n] of Object.entries({subtotal,discount,tax,total}))add(k,d[k],fmt(n),money(d[k])===n,'computed from extracted line quantities and prices; discount before tax, half-up to cents');
 return {checks,arithmeticConsistent:checks.every(c=>c.status==='match'),sourceExtractionVerified:false,documentVerified:false,policy:'two-decimal currencies; integer quantities; invoice-level discount before tax; half-up'};
}
// A reference is only valid against the original supplied text, not a model's quotation.
export function validateReference(pages,ref){
 if(!Array.isArray(pages)||pages.length>1000||!ref||!Number.isInteger(ref.page)||ref.page<1||ref.page>pages.length)return false;
 const s=pages[ref.page-1];return typeof s==='string'&&s.length<=MAX&&Number.isInteger(ref.start)&&Number.isInteger(ref.end)&&ref.start>=0&&ref.end>ref.start&&ref.end<=s.length&&typeof ref.quote==='string'&&s.slice(ref.start,ref.end)===ref.quote;
}
// Exact literal evidence only. Semantics, OCR and model family provenance require upstream verification.
export function compareField(pages,primary,secondary){
 const supported=x=>x&&typeof x.value==='string'&&x.value.length<=MAX&&validateReference(pages,x.source)&&x.source.quote===x.value;
 const a=supported(primary),b=supported(secondary);
 const base={primary:primary??null,secondary:secondary??null,documentVerified:false,correctedValue:null};
 if(!primary||!secondary)return {...base,classification:'missing information',status:'unresolved'};
 if(!a||!b)return {...base,classification:'insufficient evidence',status:'unresolved'};
 if(primary.value===secondary.value)return {...base,classification:'agreement',status:'source-literal-match'};
 if(primary.value.normalize('NFC').trim()===secondary.value.normalize('NFC').trim())return {...base,classification:'formatting difference',status:'source-literal-match'};
 return {...base,classification:'extraction disagreement',status:'unresolved'};
}

// Caller supplies a trusted field anchor (schema-selected source span), not a model-selected quote.
// No automatic promotion: source extraction and provenance still require separate qualification.
export function reconcileAnchoredField(pages,anchor,primary,secondary){
 const base={primary:primary??null,secondary:secondary??null,correctedValue:null,documentVerified:false};
 if(!validateReference(pages,anchor))return {...base,status:'unresolved',classification:'insufficient evidence'};
 if(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(anchor.quote))return {...base,status:'unresolved',classification:'source ambiguity'};
 const exact=x=>typeof x==='string'&&x===anchor.quote;
 if(exact(primary)&&exact(secondary))return {...base,status:'source-literal-match',classification:'agreement',source:anchor};
 if(exact(primary)||exact(secondary))return {...base,status:'source-corrected',classification:primary==null||secondary==null?'missing information':'extraction disagreement',correctedValue:anchor.quote,source:anchor,reason:'Exact schema-anchored original text, not model majority'};
 return {...base,status:'unresolved',classification:'extraction disagreement',source:anchor};
}
// Create only a bounded data pair for an explicitly selected local NLI adapter.
// No prompt interpolation, commands, external actions, tool definitions, or model-generated confidence.
export function buildClaimPair(pages,source,claim){
 if(!validateReference(pages,source)||source.quote.length>400||typeof claim!=='string'||!claim.trim()||claim.length>400)throw Error('Invalid claim evidence');
 return JSON.stringify([source.quote,claim]);
}
export function classifyClaimLogits(raw){
 let scores;try{scores=JSON.parse(raw);}catch{return {status:'unresolved',classification:'insufficient evidence',documentVerified:false};}
 if(!Array.isArray(scores)||scores.length!==3||!scores.every(Number.isFinite))return {status:'unresolved',classification:'insufficient evidence',documentVerified:false};
 const ranked=scores.map((score,i)=>({score,i})).sort((a,b)=>b.score-a.score);
 if(ranked[0].score===ranked[1].score)return {status:'unresolved',classification:'insufficient evidence',documentVerified:false};
 return {status:ranked[0].i===1?'model-entailment-candidate':'unresolved',classification:['semantic contradiction','model entailment','unsupported conclusion'][ranked[0].i],documentVerified:false};
}
