import {extractPdf, LIMITS, PARSER_VERSION, PdfError} from '../advanced-pdf/ingest.mjs';
import {chunkPdf} from '../advanced-pdf/chunks.mjs';
const bad=()=>{throw new PdfError('invalid-layout-record');};
const finite=n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<=1e7;
const near=(a,b,t)=>Math.abs(a-b)<=t;
const citation=(s)=>({span:s.index,start:0,end:s.text.length});
// Deterministic geometric observations, NOT semantic reading-order/table verification.
// All visible text and offsets remain exact PDF text-layer observations.
export function structurePdf(record,{maxChars=1024}={}){
 if(!record||record.parserVersion!==PARSER_VERSION||!Array.isArray(record.pages)||record.pages.length>LIMITS.pages)bad();
 const chunks=chunkPdf(record,{maxChars});
 const pages=[];
 for(const page of record.pages){
  if(!Array.isArray(page.view)||page.view.length!==4||!page.view.every(finite)||page.view[2]<=page.view[0]||page.view[3]<=page.view[1]||![0,90,180,270].includes(page.rotation))bad();
  const rows=[],tables=[];
  const result={page:page.number,documentSha256:record.sha256,rows,tables,order:'geometric-candidate-unverified',complete:false,verified:false,reason:null};
  pages.push(result);
  const usable=[];
  for(const s of page.spans){
   if(!Array.isArray(s.transform)||s.transform.length!==6||!s.transform.every(finite)||!finite(s.width)||!finite(s.height)||s.width<0||s.height<0)bad();
   if(!s.text.trim())continue;
   const [a,b,c,d,x,y]=s.transform;
   if(s.direction!=='ltr'||a<=0||d<=0||Math.abs(b)>0.001||Math.abs(c)>0.001||s.width<=0||s.height<=0||x<page.view[0]-1||x+s.width>page.view[2]+1||y<page.view[1]-1||y+s.height>page.view[3]+1){
    result.reason='unsupported-or-ambiguous-geometry';continue;
   }
   usable.push({s,x,y,right:x+s.width,h:s.height});
  }
  if(page.rotation!==0){result.reason='rotated-page-layout-unresolved';continue;}
  if(result.reason)continue; // never return a partial layout as a complete row set.
  if(!usable.length){result.reason='empty-or-ocr-required';continue;}
  if(page.imageOperators==='image-operator-present'){result.reason='mixed-content-layout-unresolved';continue;}
  if(usable.length>1000){result.reason='layout-span-budget';continue;}
  const sorted=usable.sort((a,b)=>b.y-a.y||a.x-b.x||a.s.index-b.s.index);
  const bands=[];
  for(const item of sorted){
   const last=bands.at(-1);
   // Compare to fixed first baseline, not transitive drifting.
   if(last&&near(last.y,item.y,Math.min(2,item.h*.2,last.h*.2)))last.items.push(item);
   else bands.push({y:item.y,h:item.h,items:[item]});
  }
  let ambiguous=false;
  for(const band of bands){
   band.items.sort((a,b)=>a.x-b.x||a.s.index-b.s.index);
   for(let i=1;i<band.items.length;i++)if(band.items[i].x<band.items[i-1].right-.25)ambiguous=true;
  }
  if(ambiguous){result.reason='overlapping-spans-layout-unresolved';continue;}
  for(const [i,band] of bands.entries()){
   rows.push({id:record.sha256+':p'+page.number+':r'+i,page:page.number,baseline:band.y,
    spans:band.items.map(({s,x,y,right,h})=>({text:s.text,box:[x,y,right,y+h],citation:citation(s)}))});
  }
  // Only a rectangular grid of well-separated aligned single spans is a candidate.
  // Multi-column prose may look rectangular: this is never declared a confirmed table.
  const columns=bands[0].items.length;
  const qualifies=bands.length>=3&&bands.length<=100&&columns>=2&&columns<=12&&
   bands.every((b,i)=>b.items.length===columns&&b.items.every((x,j)=>
    near(x.x,bands[0].items[j].x,2)&&(j===0||x.x-b.items[j-1].right>=Math.max(8,x.h,b.items[j-1].h)))&&
    (i===0||near(bands[i-1].y-b.y,bands[0].y-bands[1].y,2)&&bands[i-1].y-b.y>=Math.max(b.h,bands[i-1].h)));
  if(qualifies)tables.push({id:record.sha256+':p'+page.number+':table0',page:page.number,kind:'aligned-grid-candidate',verified:false,header:'not-inferred',rows:rows.map(r=>({rowId:r.id,cells:r.spans.map((s,column)=>({column,text:s.text,box:s.box,citation:s.citation}))}))});
  result.reason=qualifies?'aligned-grid-not-semantically-verified':'table-structure-unresolved';
 }
 return {schema:'gateway.pdf-structure.candidate.v1',documentSha256:record.sha256,pages,chunks:chunks.chunks,complete:false,verified:false,order:'geometric-candidate-unverified',interpretation:'none'};
}
// Consumer entrypoint for local document extraction. All existing parser cancellation,
// admission, integrity and disposal behavior remains owned by extractPdf.
export async function extractStructuredPdf(file,{maxChars=1024,...options}={}){
 const extraction=await extractPdf(file,options);
 return {extraction,structure:structurePdf(extraction,{maxChars})};
}
