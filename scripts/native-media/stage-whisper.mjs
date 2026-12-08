// QA staging only. Reuse the pinned existing Whisper worker and its original strict test.
import assert from 'node:assert/strict';
import {copyFileSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
const root='acceptance-whisper-transcription';
const manifest=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
assert.equal(manifest.model,'Xenova/whisper-tiny.en');
assert.equal(manifest.revision,'2652e278597dfbdcae0e1fb71608abc7b39a991b');
assert.equal(manifest.runtime,'3.8.1');assert.equal(manifest.productionApproved,false);
for(const name of ['microphone','wav','recorded-audio'])copyFileSync('scripts/native-media/'+name+'.mjs',join(root,name+'.mjs'));
function replace(s,a,b){assert(s.includes(a),'Pinned shell drift: '+a);return s.replace(a,b);}
let sw=readFileSync(join(root,'sw.js'),'utf8');
sw=replace(sw,'"manifest.json",...m.runtimeFiles','"manifest.json","microphone.mjs","wav.mjs","recorded-audio.mjs",...m.runtimeFiles');
sw=replace(sw,'eg-local-shell-v1-whisper-transcription','eg-local-shell-v1-native-media-whisper');
writeFileSync(join(root,'sw.js'),sw);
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
