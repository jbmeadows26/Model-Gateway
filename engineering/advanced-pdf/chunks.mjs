import {LIMITS,PARSER_VERSION,PdfError} from './ingest.mjs';
const reject=()=>{throw new PdfError('invalid-extraction-record');};
// Offsets are UTF-16 indices into exact original span text, not a reconstructed reading order.
export function chunkPdf(record,{maxChars=1024}={}){
 if(!Number.isSafeInteger(maxChars)||maxChars<2||maxChars>8192)throw new PdfError('invalid-chunk-limit');
 if(!record||record.schema!=='gateway.pdf-extraction.candidate.v1'||record.parserVersion!==PARSER_VERSION||
 !/^[a-f0-9]{64}$/.test(record.sha256??'')||!Array.isArray(record.pages)||record.pages.length<1||record.pages.length>LIMITS.pages)reject();
 const pages=[],chunks=[];let spans=0,characters=0;
 for(let i=0;i<record.pages.length;i++){
  const p=record.pages[i];
  if(!p||p.number!==i+1||p.source!=='pdf-text-layer'||p.order!=='parser-content-order-unverified'||!Array.isArray(p.spans))reject();
  let textPresent=false,current=null,ordinal=0;
  const flush=()=>{if(!current)return;chunks.push({id:record.sha256+':p'+p.number+':c'+ordinal++,documentSha256:record.sha256,page:p.number,text:current.text,
    citations:current.citations,source:p.source,order:p.order,interpretation:'none'});current=null;};
  for(let j=0;j<p.spans.length;j++){
   const s=p.spans[j];if(!s||s.index!==j||typeof s.text!=='string'||++spans>LIMITS.spans)reject();
   characters+=s.text.length;if(characters>LIMITS.characters)reject();
   if(s.text.trim())textPresent=true;
   let start=0;
   // Preserve exact spans and avoid splitting surrogate pairs. No invented separators.
   while(start<s.text.length){
    current??={text:'',citations:[]};
    let end=Math.min(s.text.length,start+maxChars-current.text.length);
    if(end<s.text.length&&end>start&&/[\uD800-\uDBFF]/.test(s.text[end-1])&&/[\uDC00-\uDFFF]/.test(s.text[end]))end--;
    if(end===start){flush();continue;}
    const chunkStart=current.text.length;
    current.text+=s.text.slice(start,end);
    current.citations.push({span:j,start,end,chunkStart,chunkEnd:current.text.length});
    start=end;
    if(current.text.length===maxChars)flush();
   }
  }
  flush();
  const classification=textPresent?'text-present':'needs-ocr-or-empty';
  if(p.classification!==classification)reject();
  pages.push({page:p.number,classification,chunkCount:ordinal,needsFurtherAssessment:!textPresent});
 }
 return {schema:'gateway.pdf-chunks.candidate.v1',documentSha256:record.sha256,pages,chunks,order:'parser-content-order-unverified',mixedContent:'not-assessed'};
}
