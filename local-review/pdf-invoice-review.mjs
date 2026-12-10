// Bind deterministic arithmetic to exact original PDF text-layer spans.
// This is an operator-defined labeled invoice schema, not general table extraction.
import {findLiteralAnchor} from './pdf-review-contract.mjs';
import {verifyInvoice} from './document-review.mjs';
const fields=[['currency','Currency','reference'],['date','Date','date'],['dueDate','Due Date','date'],['subtotal','Subtotal','amount'],['discount','Discount','amount'],['discountRate','Discount Rate','percent'],['tax','Tax','amount'],['taxRate','Tax Rate','percent'],['total','Total','amount'],['lineCount','Line Count','quantity']];
const lineFields=[['id','ID','reference'],['currency','Currency','reference'],['quantity','Quantity','quantity'],['unitPrice','Unit Price','amount'],['amount','Amount','amount']];
export function reviewPdfInvoice(source){
 const observations=[],invoice={},refs=new Map();
 const base={schema:'gateway.pdf-invoice-review.candidate.v1',documentSha256:source?.documentSha256,observations,arithmeticConsistent:null,documentVerified:false,sourceExtractionVerified:false,independentReviewVerified:false,checks:[]};
 const get=(id,label,type)=>{const a=findLiteralAnchor(source,{id,label,type});observations.push({field:id,status:a.status,classification:a.classification,source:a.source});if(a.status!=='literal-source-observation')return null;refs.set(id,a.source);return a.source.quote;};
 for(const [id,label,type] of fields)invoice[id]=get(id,label,type);
 if(observations.some(o=>o.status!=='literal-source-observation'))return {...base,status:'unresolved',reason:'missing-or-ambiguous-header'};
 const n=Number(invoice.lineCount);
 if(!Number.isSafeInteger(n)||n<1||n>40)return {...base,status:'unresolved',reason:'line-count-limit'};
 // Reject extra or malformed line labels even if the stated count appears valid.
 // This prevents silently dropping visible line items or accepting sparse numbering.
 // findLiteralAnchor first establishes that source is locally branded.
 for(const p of source.pages)for(const s of p.spans){
  const normalized=s.text.normalize('NFKC').trimStart();
  if(!/^line\s/i.test(normalized))continue;
  if(normalized.startsWith('Line Count: '))continue;
  const m=/^Line ([1-9]\d*) (ID|Currency|Quantity|Unit Price|Amount): /.exec(s.text);
  if(!m||Number(m[1])>n)return {...base,status:'unresolved',reason:'unexpected-line-label'};
 }
 invoice.lines=[];
 for(let i=1;i<=n;i++){const l={};for(const [id,label,type] of lineFields)l[id]=get('lines.'+(i-1)+'.'+id,'Line '+i+' '+label,type);invoice.lines.push(l);}
 if(observations.some(o=>o.status!=='literal-source-observation'))return {...base,status:'unresolved',reason:'missing-or-ambiguous-line'};
 let result;
 try{result=verifyInvoice(invoice);}catch{return {...base,status:'unresolved',reason:'unsupported-invoice-values'};}
 const checks=result.checks.map(c=>({...c,source:refs.get(c.field)??null,comparisonSources:(c.field==='dueDate'?['date']:c.field.endsWith('.currency')?['currency']:c.field.endsWith('.amount')?[c.field.replace(/amount$/,'quantity'),c.field.replace(/amount$/,'unitPrice')]:c.field.endsWith('.id')?[...refs.keys()].filter(x=>x.endsWith('.id')&&x!==c.field):['subtotal','discountRate','taxRate',...invoice.lines.flatMap((_,i)=>['lines.'+i+'.quantity','lines.'+i+'.unitPrice'])]).map(id=>({field:id,source:refs.get(id)??null}))}));
 return {...base,status:'arithmetic-checked-text-layer-only',arithmeticConsistent:result.arithmeticConsistent,policy:result.policy,checks};
}
