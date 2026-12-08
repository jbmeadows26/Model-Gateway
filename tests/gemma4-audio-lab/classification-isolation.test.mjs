import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
test('Failed Gemma sound classification remains separately blocked; ASR cannot replace that gate',()=>{
 const w=read('.github/workflows/gemma4-audio-litert.yml'),t=read('tests/gemma4-audio.browser.mjs'),a=read('tests/gemma4-audio-lab/app.mjs'),d=read('docs/qa/new-model-commercial-use-preflight.md');
 assert(d.includes('47753474787')&&d.includes('16032015287'));
 assert(w.includes("if: github.event_name == 'workflow_dispatch' && inputs.requalify_classification == true"));
 assert(w.includes('run: node tests/gemma4-audio.browser.mjs')&&w.includes('run: node tests/gemma4-audio-lab/asr.browser.mjs'));
 assert(!w.includes('continue-on-error: true'));
 assert(t.includes("evidence.cases.length===3")&&t.includes("Audio changes must change answers under the same prompt")&&t.includes("result.answer.trim()===c.expected"));
 for(const id of ['audio-speech','audio-tone','audio-silence'])assert(t.includes(id));
 assert(a.includes("maxOutputTokens:48")&&a.includes("audioBackend:Backend.CPU"));
 for(const path of ['scripts/build-vercel-public.mjs','scripts/stage-private-dual-preview.mjs','scripts/build-local-lab.mjs','local-lab/lab.mjs','local-lab/worker.mjs','site/fact-check/app.mjs'])for(const needle of ['gemma4-audio-lab','acceptance-gemma4-audio','gemma4-asr-evidence','gemma4-audio.browser.mjs'])assert(!read(path).includes(needle),path+' exposes blocked or unqualified audio path');
});
