// Public metadata only. Never fetch weights or run inference until exact manifest is reviewed.
import assert from 'node:assert/strict';
const candidates={
 coder:{id:'onnx-community/Qwen2.5-Coder-1.5B-Instruct',revPrefix:'774cc90',upstream:'Qwen/Qwen2.5-Coder-1.5B-Instruct',license:'apache-2.0',weights:{'onnx/model_q4.onnx':'3be13b6b30c1c152bd36e5a886a36800d404f56494c74e2fdf1d634d175372e1'}},
 reviewer:{id:'microsoft/Phi-4-mini-instruct-onnx',revPrefix:'fc04c8f',upstream:'microsoft/Phi-4-mini-instruct',license:'mit',cpuPrefix:'cpu_and_mobile/cpu-int4-rtn-block-32-acc-level-4/',weights:{}}
};
const role=process.argv[2],m=candidates[role];assert(m);
const get=async path=>{const r=await fetch('https://huggingface.co/'+path,{signal:AbortSignal.timeout(30000)});assert(r.ok,'public metadata HTTP '+r.status);return r;};
const latest=await(await get('api/models/'+m.id)).json();assert(/^[a-f0-9]{40}$/.test(latest.sha)&&latest.sha.startsWith(m.revPrefix),'publisher revision differs from reviewed current checkpoint');m.rev=latest.sha;
const card=await(await get('api/models/'+m.id+'/revision/'+m.rev)).json();
assert.equal(card.sha,m.rev);assert.equal(card.id,m.id);assert(!card.gated&&!card.private);
const upstream=await(await get('api/models/'+m.upstream)).json();assert.equal(upstream.id,m.upstream);assert(/^[a-f0-9]{40}$/.test(upstream.sha));
const tree=await(await get('api/models/'+m.id+'/tree/'+m.rev+'?recursive=true&expand=false')).json();assert(Array.isArray(tree));
const names=tree.filter(x=>x.type==='file'&&(m.cpuPrefix?x.path.startsWith(m.cpuPrefix):(/^(config|generation_config|tokenizer|tokenizer_config|special_tokens_map|added_tokens|vocab)\.json$/.test(x.path)||['merges.txt','tokenizer.model','README.md','LICENSE','LICENSE.txt','NOTICE','NOTICE.txt'].includes(x.path)||Object.hasOwn(m.weights,x.path)))).map(x=>({path:x.path,size:x.size,sha256:x.lfs?.oid??null,gitBlob:x.oid}));
for(const [p,sha] of Object.entries(m.weights))assert.equal(names.find(x=>x.path===p)?.sha256,sha,'publisher hash mismatch '+p);
if(m.cpuPrefix){assert(names.some(x=>x.path.endsWith('/genai_config.json'))&&names.some(x=>x.path.endsWith('/tokenizer.json'))&&names.some(x=>x.path.endsWith('.onnx')));assert(names.filter(x=>x.size>100_000_000).every(x=>/^[a-f0-9]{64}$/.test(x.sha256)));}else assert(names.some(x=>x.path==='config.json')&&names.some(x=>x.path==='tokenizer.json'));
const bytes=names.reduce((n,x)=>n+x.size,0);assert(bytes<4_000_000_000&&names.every(x=>Number.isSafeInteger(x.size)&&x.size>0&&/^[a-f0-9]{40}$/.test(x.gitBlob)));
const upstreamLicense=await(await get(m.upstream+'/resolve/'+upstream.sha+'/LICENSE')).text();
assert(m.license==='mit'?/MIT License/i.test(upstreamLicense):/Apache License/i.test(upstreamLicense));
const result={role,model:m.id,revision:m.rev,upstream:m.upstream,upstreamRevision:upstream.sha,declaredConversionLicense:card.cardData?.license??null,declaredUpstreamLicense:upstream.cardData?.license??null,bytes,files:names,productionApproved:false,redistributionApproved:false,nativeInference:false};
console.log('CPU_MODEL_MANIFEST:',JSON.stringify(result));
assert.equal(result.declaredConversionLicense,m.license,'explicit conversion license missing or different');
assert.equal(result.declaredUpstreamLicense,m.license,'upstream license declaration mismatch');
console.log('CPU MODEL METADATA PASS; actual inference remains required');
