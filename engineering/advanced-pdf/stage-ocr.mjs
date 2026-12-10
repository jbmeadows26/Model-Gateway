import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const root='acceptance-florence-ocr/',dir=root+'pdf-assets/';
await mkdir(dir,{recursive:true});
const sources={'owned-parser.mjs':'engineering/advanced-pdf/owned-parser.mjs','ingest.mjs':'engineering/advanced-pdf/ingest.mjs','ocr-pipeline.mjs':'engineering/advanced-pdf/ocr-pipeline.mjs','pdf.mjs':'node_modules/pdfjs-dist/legacy/build/pdf.mjs','pdf.worker.mjs':'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs','device-resource-lease.mjs':'resource-track/scripts/device-resource-lease.mjs','device-pdf-resource.mjs':'resource-track/scripts/device-pdf-resource.mjs'};
const manifest=JSON.parse(await readFile(root+'manifest.json','utf8'));
assert.equal(manifest.model,'onnx-community/Florence-2-base-ft');assert.equal(manifest.revision,'e88a44eaf3791a35eae0c5a47b3dbcd36e67eb6f');assert.equal(manifest.runtime,'3.8.1');
const assets={};for(const [name,src] of Object.entries(sources)){await copyFile(src,dir+name);assets[name]=createHash('sha256').update(await readFile(dir+name)).digest('hex');}
manifest.runtimeFiles=[...manifest.runtimeFiles,...Object.keys(sources).map(x=>'pdf-assets/'+x)];
await writeFile(root+'manifest.json',JSON.stringify(manifest,null,2));
// Only isolated copied worker: emit disposal settlement, no model logic or generation changes.
const path=root+'worker.mjs';let worker=await readFile(path,'utf8');const old='finally{await modelInstance?.dispose?.();running=false;}';
assert(worker.includes(old),'pinned worker settlement anchor changed');
worker=worker.replace(old,'finally{try{await modelInstance?.dispose?.();self.postMessage({type:"settled"});}catch{self.postMessage({type:"disposal-failed"});}running=false;}');
// The base worker starts the ONNX module import asynchronously. Require the
// import to settle before offline mode, without initializing WASM or a model.
assert.equal(worker.split('const runtimeReady=import(runtimeModule).then(()=>true,()=>false);').length,2);
worker += '\nvoid runtimeReady.then(ok=>self.postMessage({type:ok?"runtime-preloaded":"runtime-preload-failed"}));\n';
await writeFile(path,worker);
await mkdir('advanced-pdf-ocr-evidence',{recursive:true});
const pkg=JSON.parse(await readFile('node_modules/pdfjs-dist/package.json','utf8'));assert.equal(pkg.version,'6.5.438');assert.equal(pkg.license,'Apache-2.0');
await writeFile('advanced-pdf-ocr-evidence/staged-assets.json',JSON.stringify({assets,model:manifest.model,revision:manifest.revision,runtime:manifest.runtime,modelFiles:manifest.files,parserPackage:{version:pkg.version,license:pkg.license,dependencies:pkg.dependencies,optionalDependencies:pkg.optionalDependencies},resourceCommit:'0a954c03512ff140368130615a8f41e5c8ef205e',notice:'observed digests; independent expected parser integrity/security/license review pending'},null,2));
