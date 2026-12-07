import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('Ministral blocked software-GPU configuration stays isolated; strict tests unchanged',()=>{
 const w=read('.github/workflows/ministral3-3b-litert.yml'),b=read('scripts/build-ministral3-3b-candidate.mjs'),t=read('tests/ministral3-3b.browser.mjs'),a=read('tests/ministral3-lab/app.mjs'),d=read('docs/qa/new-model-commercial-use-preflight.md');
 const needles=['litert-community/Ministral-3-3B-Instruct-2512','4a82790a583e38c8101b7632aafa0ab84a7dea7d','eg-ministral3-3b-','acceptance-ministral3-3b','ministral3-lab'];
 assert(d.includes('47739536715')&&d.includes('4503031.605'));
 assert(w.includes("github.event_name == 'workflow_dispatch' && inputs.requalify == true"));
 assert(w.includes('Blocked Ministral isolation (not model acceptance)')&&!w.includes('continue-on-error: true'));
 assert(b.includes('productionApproved:false')&&b.includes('redistributionApproved:false'));
 assert(t.includes('evidence.cases.length===13')&&t.includes("assert(evidence.fixtureGatePassed,'Ministral 3 failed strict quality conformance; no promotion')"));
 assert(a.includes('maxOutputTokens:48')&&a.includes('maxNumTokens:1024'));
 for(const p of ['scripts/build-vercel-public.mjs','scripts/stage-private-dual-preview.mjs','scripts/build-local-lab.mjs','local-lab/lab.mjs','local-lab/worker.mjs','site/fact-check/app.mjs'])for(const needle of needles)assert(!read(p).includes(needle),p+' exposes blocked candidate '+needle);
});
