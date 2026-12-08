// Stage only existing pinned Kokoro output; leave inference and original scoring untouched.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const root='acceptance-kokoro-tts',manifest=JSON.parse(readFileSync(root+'/manifest.json','utf8'));
assert.equal(manifest.model,'onnx-community/Kokoro-82M-v1.0-ONNX');assert.equal(manifest.revision,'1939ad2a8e416c0acfeecc08a694d14ef25f2231');assert.equal(manifest.productionApproved,false);
const path=root+'/lab.mjs';let lab=readFileSync(path,'utf8');
function replace(a,b){assert(lab.includes(a),'Pinned Kokoro shell drift: '+a);lab=lab.replace(a,b);}
replace('player.controls=true;player.hidden=true;','player.controls=true;player.preload="metadata";player.setAttribute("aria-label","Locally generated speech");player.hidden=true;');
replace('$("answer").after(player,download);',[
 'const playbackStatus=document.createElement("p");playbackStatus.id="playback-status";playbackStatus.setAttribute("role","status");',
 'const playbackButton=(id,label)=>{const b=document.createElement("button");b.type="button";b.id=id;b.textContent=label;b.disabled=true;return b;};',
 'const play=playbackButton("speech-play","Play speech"),stop=playbackButton("speech-stop","Stop speech"),discard=playbackButton("speech-discard","Discard speech"),regenerate=playbackButton("speech-regenerate","Regenerate speech");',
 '$("answer").after(player,download,play,stop,discard,regenerate,playbackStatus);',
 'let playbackGeneration=0;',
 'play.onclick=async()=>{const epoch=++playbackGeneration;try{await player.play();if(epoch===playbackGeneration)playbackStatus.textContent="Playing local speech.";}catch(e){if(epoch===playbackGeneration)playbackStatus.textContent="Playback unavailable: "+e.message;}};',
 'stop.onclick=()=>{playbackGeneration++;player.pause();if(Number.isFinite(player.duration))player.currentTime=0;playbackStatus.textContent="Speech stopped.";};',
 'discard.onclick=()=>{clearSpeech();$("answer").textContent="";};',
 'regenerate.onclick=()=>{if(!busy&&!$("run").disabled)$("run").click();};',
 'player.addEventListener("ended",()=>{playbackStatus.textContent="Speech finished.";});'
].join('\n'));
replace('function clearSpeech(){player.pause();player.removeAttribute("src");','function clearSpeech(){playbackGeneration++;player.pause();player.removeAttribute("src");player.load();for(const b of [play,stop,discard,regenerate])b.disabled=true;playbackStatus.textContent="";');
replace('player.hidden=false;download.hidden=false;}','player.hidden=false;download.hidden=false;for(const b of [play,stop,discard,regenerate])b.disabled=false;playbackStatus.textContent="Local speech ready. Press Play."; }');
replace('const binary=atob(r.pcm16);if(r.sampleRate!==24000||binary.length!==r.samples*2)','if(!Number.isSafeInteger(r.samples)||r.samples<1200||r.samples>720000||typeof r.pcm16!=="string"||r.pcm16.length>1920000)throw Error("Invalid speech result bounds");const binary=atob(r.pcm16);if(r.sampleRate!==24000||binary.length!==r.samples*2)');
replace('addEventListener("pagehide",clearSpeech);','addEventListener("pagehide",clearSpeech);document.addEventListener("visibilitychange",()=>{if(document.visibilityState!=="visible"&&!player.paused)stop.click();});');
writeFileSync(path,lab);
