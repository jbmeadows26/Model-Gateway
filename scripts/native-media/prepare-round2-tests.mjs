// Preserve every frozen acceptance assertion; append separately attributable workflow checks.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
function inject(s,anchor,extra){assert(s.includes(anchor),'Frozen test anchor missing');return s.replace(anchor,extra+anchor);}
let asr=readFileSync('tests/whisper-private-transcription.browser.mjs','utf8');
// Native Firefox controlled navigation passed 4/4 without routing local URLs.
// Preserve the same external request policy, but leave local navigation to the SW.
const oldRoute="await context.route('**/*',r=>{const url=r.request().url();if(url.startsWith(origin+'/'))return r.continue();";
assert.equal(asr.split(oldRoute).length,2,'Frozen ASR route anchor drift');
asr=asr.replace(oldRoute,"await context.route(u=>u.origin!==origin,r=>{const url=r.request().url();");
// Chromium's prerecorded fake microphone is a native MediaRecorder stream, not mocked inference.
asr=asr.replace("browser=await {chromium,webkit,firefox}[engine].launch();",[
 "const launch={};if(engine==='chromium'){const capturePath=resolve('native-media-microphone.wav');await writeFile(capturePath,audio);launch.args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-audio-capture='+capturePath+'%noloop'];}",
 "browser=await {chromium,webkit,firefox}[engine].launch(launch);"
].join('\n'));
asr=inject(asr,' // Invalid audio must fail without dispatching model execution.',`
 // Capture workflow threshold preregistered: same pinned 11-second human speech, same WER <= 0.2.
 if(engine==='chromium'){
  const captureStart=await page.evaluate(()=>window.__runs.length);
  await page.locator('#microphone-consent').check();await page.locator('#microphone-start').click();
  await page.getByText('Recording locally…',{exact:true}).waitFor({timeout:15000});
  await page.waitForTimeout(12500);
  await page.locator('#microphone-stop').click();
  await page.getByText('Recording ready. Select Run privately to transcribe.',{exact:true}).waitFor({timeout:15000});
  assert.equal(await page.evaluate(()=>window.__runs.length),captureStart,'Recording must not dispatch inference');
  await page.locator('#run').click();
  await page.waitForFunction(()=>!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
  const captured=await page.evaluate(n=>window.__runs.slice(n),captureStart);
  assert.equal(captured.length,1);assert.equal(captured[0].terminal?.type,'result',captured[0].terminal?.message);
  const transcript=captured[0].terminal.answer,wordErrorRate=wer(fixture.reference,transcript);
  evidence.capture={source:'Chromium native prerecorded fake microphone; no physical microphone',transcript,wordErrorRate,samples:captured[0].samples,correct:wordErrorRate<=fixture.maxWER};
  assert(evidence.capture.correct,'Captured speech WER exceeded frozen gate');
  await page.locator('#microphone-discard').click();
 }else evidence.capture={status:'unverified',reason:'Pinned human speech microphone fixture not configured on this engine'};
`);
asr=inject(asr,' assert.deepEqual(evidence.outbound,[]);',`
 evidence.beforeOfflineReload=await page.evaluate(async()=>{const names=await caches.keys(),reg=await navigator.serviceWorker.getRegistration('./');const name='eg-local-shell-v2-native-media-whisper';let sha256=null;if(names.includes(name)){const r=await(await caches.open(name)).match(new URL('./',location.href).href);if(r)sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await r.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');}return {sha256,controller:navigator.serviceWorker.controller?.scriptURL??null,active:reg?.active?.scriptURL??null,online:navigator.onLine};});
 assert.equal(evidence.beforeOfflineReload.sha256,createHash('sha256').update(await readFile(resolve(root,'index.html'))).digest('hex'));
 const navigation=await page.reload();assert.equal(navigation?.status(),200);await page.getByText('Model stored on this device.',{exact:true}).waitFor({timeout:120000});
 const reloadStart=await page.evaluate(()=>window.__runs.length);
 await page.locator('#audio-file').setInputFiles({name:'speech.wav',mimeType:'audio/wav',buffer:audio});await page.locator('#run').click();
 await page.waitForFunction(()=>!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
 const reloaded=await page.evaluate(n=>window.__runs.slice(n),reloadStart);
 assert.equal(reloaded.length,1);assert.equal(reloaded[0].terminal?.type,'result',reloaded[0].terminal?.message);
 const reloadWER=wer(fixture.reference,reloaded[0].terminal.answer);
 evidence.offlineReload={transcript:reloaded[0].terminal.answer,wordErrorRate:reloadWER};assert(reloadWER<=fixture.maxWER);
`);
writeFileSync('tests/native-media-asr-round2.browser.mjs',asr);
let tts=readFileSync('tests/kokoro-private-tts.browser.mjs','utf8');
tts=inject(tts,' evidence.recoveredAfterInvalidText=true;',`
 const player=page.locator('#speech-player');
 assert(await player.evaluate(p=>p.paused),'No automatic playback');
 await page.locator('#speech-play').click();
 await page.waitForFunction(()=>{const p=document.querySelector('#speech-player');return !p.paused&&p.currentTime>0;},null,{timeout:10000});
 await page.locator('#speech-stop').click();
 await page.waitForFunction(()=>{const p=document.querySelector('#speech-player');return p.paused&&p.currentTime<0.1;},null,{timeout:10000});
 const oldURL=await player.getAttribute('src');
 const regenerateStart=await page.evaluate(()=>window.__runs.length);
 await page.locator('#speech-regenerate').click();
 await page.waitForFunction(()=>!document.querySelector('#run').disabled&&document.querySelector('#cancel').disabled,null,{timeout:180000});
 const regenerated=await page.evaluate(n=>window.__runs.slice(n),regenerateStart);
 assert.equal(regenerated.length,1);assert.equal(regenerated[0].terminal?.type,'result');
 assert.equal(createHash('sha256').update(Buffer.from(JSON.parse(regenerated[0].terminal.answer).pcm16,'base64')).digest('hex'),evidence.cases[0].sha256);
 assert.notEqual(await player.getAttribute('src'),oldURL);assert(await player.evaluate(p=>p.paused));
 await page.locator('#speech-discard').click();assert(await player.isHidden());assert.equal(await player.getAttribute('src'),null);assert(await page.locator('#speech-play').isDisabled());assert(await page.locator('#speech-download').isHidden());
 evidence.nativePlayback={played:true,stopped:true,regenerated:true,discarded:true,physicalListeningVerified:false};
`);
writeFileSync('tests/native-media-tts-round2.browser.mjs',tts);
