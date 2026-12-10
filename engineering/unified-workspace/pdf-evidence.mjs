// Workspace-side PDF adapter boundary. Does not activate the candidate parser
// or OCR: production approval and actual resource reservation remain mandatory.
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const reject=()=>{throw Error('PDF evidence mismatch or unsupported workspace result.');};
export async function validateRasterReceipt(receipt,documentSha256,signal){
 signal?.throwIfAborted();
 if(!sha(documentSha256)||receipt?.documentSha256!==documentSha256||!sha(receipt.imageSha256)||
 !Number.isSafeInteger(receipt.page)||receipt.page<1||receipt.page>100||
 !Number.isSafeInteger(receipt.width)||!Number.isSafeInteger(receipt.height)||receipt.width<1||receipt.height<1||
 receipt.width>1024||receipt.height>1024||receipt.width*receipt.height>1048576||
 ![0,90,180,270].includes(receipt.rotation)||!Number.isFinite(receipt.scale)||receipt.scale<=0||receipt.scale>2||
 receipt.source!=='pdf-page-raster'||receipt.ocr!=='not-run'||!(receipt.blob instanceof Blob)||receipt.blob.type!=='image/png'||
 receipt.blob.size<33||receipt.blob.size>5000000)reject();
 const bytes=new Uint8Array(await receipt.blob.arrayBuffer());signal?.throwIfAborted();
 const d=new DataView(bytes.buffer);if(![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)||d.getUint32(8)!==13||String.fromCharCode(...bytes.slice(12,16))!=='IHDR'||d.getUint32(16)!==receipt.width||d.getUint32(20)!==receipt.height)reject();
 const actual=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');signal?.throwIfAborted();if(actual!==receipt.imageSha256)reject();
 return Object.freeze({page:receipt.page,documentSha256,imageSha256:actual,width:receipt.width,height:receipt.height,rotation:receipt.rotation,scale:receipt.scale,source:'pdf-page-raster',ocr:'not-run'});
}
export function summarizePdfEvidence(record,chunked,receipts){
 if(record?.schema!=='gateway.pdf-extraction.candidate.v1'||record.parserVersion!=='6.5.438'||!sha(record.sha256)||
 chunked?.schema!=='gateway.pdf-chunks.candidate.v1'||chunked.documentSha256!==record.sha256||!Array.isArray(record.pages)||!Array.isArray(receipts)||!Array.isArray(chunked.pages)||!Array.isArray(chunked.chunks)||record.pages.length<1||record.pages.length>100||chunked.pages.length!==record.pages.length)reject();
 const byPage=new Map();for(const r of receipts){if(r.documentSha256!==record.sha256||!sha(r.imageSha256)||byPage.has(r.page))reject();byPage.set(r.page,r);}
 const pages=record.pages.map((p,i)=>{
  const cp=chunked.pages[i],r=byPage.get(p.number);
  if(p.number!==i+1||cp.page!==p.number||!['text-present','needs-ocr-or-empty'].includes(p.classification)||cp.classification!==p.classification||!!p.raster!==!!r)reject();
  if(r&&['page','documentSha256','imageSha256','width','height','rotation','scale','source','ocr'].some(k=>p.raster[k]!==r[k]))reject();
  const needsOcr=p.classification==='needs-ocr-or-empty'||p.imageOperators!=='no-image-operator-observed'||!!r;
  return {page:p.number,classification:p.classification,chunkCount:cp.chunkCount,source:'pdf-text-layer',order:'parser-content-order-unverified',needsFurtherAssessment:needsOcr,raster:r??null};
 });
 if([...byPage.keys()].some(n=>!pages.some(p=>p.page===n)))reject();
 return {schema:'gateway.workspace.pdf-evidence.v1',documentSha256:record.sha256,parserVersion:record.parserVersion,pages,partial:pages.some(p=>p.needsFurtherAssessment),ocr:'not-run',productionApproved:false,qualityVerified:false,physicalDeviceVerified:false,interpretation:'none'};
}
