// QA-only coverage and conservative routing acceptance. Not a production router.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const engine=process.env.LOCAL_QA_ENGINE;
const x=JSON.parse(readFileSync('xlmr-language-detection-evidence/'+engine+'.json','utf8'));
const h=JSON.parse(readFileSync('horizon-language-coverage-evidence/'+engine+'.json','utf8'));
const top10=['eng_Latn','zho_Hani','hin_Deva','spa_Latn','arb_Arab','fra_Latn','ben_Beng','por_Latn','ind_Latn','urd_Arab'];
assert(x.passed&&h.passed&&x.engine===engine&&h.engine===engine);
assert.equal(x.sha,process.env.GATEWAY_TEST_SHA);assert.equal(h.sha,x.sha);
assert.deepEqual(x.outbound,[]);assert.deepEqual(h.outbound,[]);
assert.equal(new Set(x.cases.map(c=>c.expected)).size,20);
assert(top10.every(label=>h.cases.some(c=>c.expected===label&&c.correct)));
const qualified=new Set(top10);
// Open-set caution: no unconditional closed-set assignment; these fixed thresholds are
// a proposed conservative routing contract, not a demonstrated universal unknown detector.
function route(rows){
 if(!Array.isArray(rows)||rows.length!==183||new Set(rows.map(r=>r.label)).size!==183||rows.some(r=>typeof r.label!=='string'||!Number.isFinite(r.score)||r.score<0||r.score>1)||Math.abs(rows.reduce((n,r)=>n+r.score,0)-1)>0.001)return 'unknown';
 const [a,b]=rows.slice().sort((a,b)=>b.score-a.score);
 return qualified.has(a.label)&&a.score>=0.65&&a.score-b.score>=0.15?a.label:'unknown';
}
const decisions=h.cases.map(c=>({id:c.id,expected:qualified.has(c.expected)?c.expected:'unknown',observed:route(c.raw)}));
assert(decisions.every(c=>c.expected===c.observed),'Frozen top-ten routing/contrast gate failed');
assert.equal(route([]),'unknown');assert.equal(route(null),'unknown');
const low=h.cases[0].raw.map(r=>({...r,score:1/183}));assert.equal(route(low),'unknown');
console.log(JSON.stringify({scope:'isolated-top-ten-language-coverage',engine,sha:x.sha,xlmrCases:x.cases.length,horizonCases:h.cases.length,top10,decisions,passed:true,productionApproved:false,physicalDevice:false}));
