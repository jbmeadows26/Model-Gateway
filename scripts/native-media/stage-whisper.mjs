// QA staging only. Reuse the pinned existing Whisper worker and its original strict test.
import assert from 'node:assert/strict';
import {copyFileSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const root='acceptance-whisper-transcription';
const manifest=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'Xenova/whisper-tiny.en');
assert.equal(manifest.revision,'2652e278597dfbdcae0e1fb71608abc7b39a991b');
assert.equal(manifest.runtime,'3.8.1');assert.equal(manifest.productionApproved,false);
for(const name of ['microphone','wav','recorded-audio'])copyFileSync('scripts/native-media/'+name+'.mjs',join(root,name+'.mjs'));
function replace(s,a,b){assert(s.includes(a),'Pinned shell drift: '+a);return s.replace(a,b);}
let sw=readFileSync(join(root,'sw.js'),'utf8');
sw=replace(sw,'"manifest.json",...m.runtimeFiles','"manifest.json","microphone.mjs","wav.mjs","recorded-audio.mjs",...m.runtimeFiles');
const oldShell='eg-local-shell-v1-whisper-transcription';
const shell='eg-local-shell-v2-native-media-whisper';
sw=replace(sw,oldShell,shell);
// The base builder verified the npm tarball integrity before extraction. Pin
// the exact staged runtime bytes into the service worker and inference worker.
const required=['vendor/transformers.min.js','vendor/ort-wasm-simd-threaded.jsep.mjs','vendor/ort-wasm-simd-threaded.jsep.wasm'];
assert(required.every(path=>manifest.runtimeFiles.includes(path)),'Pinned runtime closure incomplete');
const runtimeDigests=Object.fromEntries(manifest.runtimeFiles.map(path=>{
 assert(/^vendor\/[a-zA-Z0-9._-]+$/.test(path),'Unexpected runtime path');
 const bytes=readFileSync(join(root,path));
 return [path,{size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}];
}));
const runtimeVerification=`async function verifyRuntime(cache){for(const [path,expected] of Object.entries(${JSON.stringify(runtimeDigests)})){const response=await cache.match(url(path));if(!response||!response.ok)throw Error("Runtime precache missing: "+path);const bytes=await response.arrayBuffer();const digest=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");if(bytes.byteLength!==expected.size||digest!==expected.sha256)throw Error("Runtime precache integrity failure: "+path);}}`;
sw=replace(sw,'self.addEventListener("install"',runtimeVerification+'\nself.addEventListener("install"');
sw=replace(sw,' await self.skipWaiting();',' try{await verifyRuntime(c);}catch(error){await caches.delete(shell);throw error;}\n await self.skipWaiting();');
let worker=readFileSync(join(root,'worker.mjs'),'utf8');
worker=replace(worker,oldShell,shell);
const wasm=runtimeDigests['vendor/ort-wasm-simd-threaded.jsep.wasm'];
worker=replace(worker,' env.backends.onnx.wasm.wasmBinary=await response.arrayBuffer();',[
 ' const bytes=await response.arrayBuffer();',
 ' const sha256=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),x=>x.toString(16).padStart(2,"0")).join("");',
 ' if(bytes.byteLength!=='+wasm.size+'||sha256!=='+JSON.stringify(wasm.sha256)+')throw Error("Cached ONNX WASM integrity failure.");',
 ' env.backends.onnx.wasm.wasmBinary=bytes;'
].join('\n'));
assert(!sw.includes(oldShell)&&!worker.includes(oldShell),'Runtime namespace drift');
writeFileSync(join(root,'sw.js'),sw);
writeFileSync(join(root,'worker.mjs'),worker);
console.log(JSON.stringify({scope:'native-media runtime closure',shell,runtimeIntegrity:manifest.runtimeIntegrity,runtimeDigests,productionApproved:false}));
let lab=readFileSync(join(root,'lab.mjs'),'utf8');
lab="import {startMicrophone,microphoneSupport} from './microphone.mjs';\nimport {wavForTranscription} from './wav.mjs';\nimport {recordingForTranscription} from './recorded-audio.mjs';\n"+lab;
lab=replace(lab,'$("run").onclick=async()=>{',[
 'let captureController,session,recordedBlob,decodeController;',
 'const media=document.createElement("fieldset");const legend=document.createElement("legend");legend.textContent="Private microphone recording";media.append(legend);',
 'const consentLabel=document.createElement("label"),captureConsent=document.createElement("input");captureConsent.type="checkbox";captureConsent.id="microphone-consent";consentLabel.append(captureConsent," I authorize this microphone recording.");media.append(consentLabel);',
 'const mk=(id,label)=>{const b=document.createElement("button");b.type="button";b.id=id;b.textContent=label;media.append(b);return b;};',
 'const capture=mk("microphone-start","Start recording"),stop=mk("microphone-stop","Stop recording"),discard=mk("microphone-discard","Cancel / discard recording");',
 'const mediaStatus=document.createElement("p");mediaStatus.id="microphone-status";mediaStatus.setAttribute("role","status");media.append(mediaStatus);audioInput.after(media);',
 'const supported=microphoneSupport();',
 'function mediaControls(){capture.disabled=busy||Boolean(captureController)||!captureConsent.checked||!supported.formats.length;stop.disabled=!session;discard.disabled=!captureController&&!recordedBlob;audioInput.disabled=Boolean(captureController)||busy;captureConsent.disabled=Boolean(captureController);if(captureController){$("run").disabled=true;$("install").disabled=true;$("remove").disabled=true;}}',
 'const originalControls=controls;controls=()=>{originalControls();mediaControls();};',
 'captureConsent.onchange=mediaControls;audioInput.onchange=()=>{recordedBlob=undefined;mediaStatus.textContent="Local file selected.";mediaControls();};',
 'capture.onclick=async()=>{if(capture.disabled)return;recordedBlob=undefined;audioInput.value="";const ctl=new AbortController();captureController=ctl;mediaStatus.textContent="Requesting microphone permission…";controls();try{session=await startMicrophone({consent:captureConsent.checked,signal:ctl.signal});mediaStatus.textContent="Recording locally…";mediaControls();const blob=await session.result;if(!ctl.signal.aborted){recordedBlob=blob;mediaStatus.textContent="Recording ready. Select Run privately to transcribe.";} }catch(e){mediaStatus.textContent=e.name==="AbortError"?"Recording cancelled.":e.message;}finally{session=undefined;captureController=undefined;captureConsent.checked=false;controls();}};',
 'stop.onclick=()=>session?.stop();discard.onclick=()=>{captureController?.abort();recordedBlob=undefined;mediaStatus.textContent="Recording discarded.";mediaControls();};',
 'addEventListener("pagehide",()=>{captureController?.abort();decodeController?.abort();recordedBlob=undefined;});',
 'mediaControls();',
 '$("run").onclick=async()=>{'
].join('\n'));
lab=replace(lab,'const file=audioInput.files?.[0];if(busy||!installed||!file)return;','const file=recordedBlob??audioInput.files?.[0];if(busy||captureController||!installed||!file)return;');
const a=lab.indexOf(' if(file.size>5000000'),b=lab.indexOf(' if(worker!==current||!busy)return;',a);
assert(a>=0&&b>a,'Original audio decode block missing');
lab=lab.slice(0,a)+[
 ' const ctl=new AbortController();decodeController=ctl;',
 ' let samples;',
 ' try{({samples}=await (file===recordedBlob?recordingForTranscription(file,{signal:ctl.signal}):wavForTranscription(file,{signal:ctl.signal})));}finally{if(decodeController===ctl)decodeController=undefined;}',
 ' ctl.signal.throwIfAborted();\n'
].join('\n')+lab.slice(b);
lab=replace(lab,'$("cancel").onclick=()=>{if(controller)','$("cancel").onclick=()=>{decodeController?.abort();if(controller)');
writeFileSync(join(root,'lab.mjs'),lab);
console.log('Staged isolated native-media Whisper shell with original model, runtime and integrity gates.');
