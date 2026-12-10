// #82 isolated contract adapter; not connected to #84 execution or workspace.
// Only a caller-held, locally branded raster from verifyPageRaster is eligible.
// Mapping a digest is not decoded-pixel verification or execution provenance.
import {recordOcrObservation} from './pdf-review-contract.mjs';
const model='onnx-community/Florence-2-base-ft',revision='e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f';
const sha=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const invalid=()=>{throw Object.assign(new Error('invalid-pdf-pipeline-observation'),{code:'invalid-pdf-pipeline-observation'});};
export function recordPdfPipelineObservation(raster,run){
 if(!raster||run?.schema!=='gateway.pdf-ocr.candidate.v1'||run.complete!==false||run.qualityCertified!==false||run.reason!=='selected-pages-only-ocr-unverified'||!sha(run.documentSha256)||run.documentSha256!==raster.documentSha256)invalid();
 const selected=run.selectedPages,rows=run.pages;
 if(!Array.isArray(selected)||selected.length<1||selected.length>4||new Set(selected).size!==selected.length||!selected.every(n=>Number.isSafeInteger(n)&&n>=1&&n<=100)||!Array.isArray(rows)||rows.length!==selected.length)invalid();
 for(let i=0;i<selected.length;i++)if(rows[i]?.page!==selected[i])invalid();
 const row=rows.find(p=>p.page===raster.page);
 if(!row||row.status!=='ocr-unverified')invalid();
 const o=row.ocr;
 if(!o||o.verified!==false||o.model!==model||o.revision!==revision||!sha(o.pixelSha256)||Object.hasOwn(o,'workerPixelSha256')||typeof o.raw!=='string'||!o.raw.trim()||o.raw.length>4096)invalid();
 for(const k of ['documentSha256','page','imageSha256','width','height','rotation'])if(o[k]!==raster[k])invalid();
 // Do not consume parsed digits, self-reported confidence, or any authority
 // flags. Preserve the original raw observation, even when it is wrong.
 const observation=recordOcrObservation(raster,{documentSha256:o.documentSha256,page:o.page,imageSha256:o.imageSha256,model:o.model,revision:o.revision,workerPixelSha256:o.pixelSha256,raw:o.raw});
 return Object.freeze({...observation,decodedPixelsVerified:false,executionProvenanceVerified:false,independentReviewVerified:false});
}
