// QA-only patch to the actual staged workspace/installer. Never invoked by production.
import {cpSync,readFileSync,writeFileSync} from 'node:fs';import {join} from 'node:path';import {createHash} from 'node:crypto';import assert from 'node:assert/strict';
const root='vercel-public',lab=join(root,'local-lab');
const modules=['device-adaptive-admission.mjs','device-resource-lease.mjs','device-resource-lifecycle.mjs','device-resource-worker.mjs','device-resource-install.mjs','device-resource-profiles.mjs','resource-preview-bridge.mjs'];
const digest=createHash('sha256').update(readFileSync(join(lab,'manifest.json'))).digest('hex');
for(const dir of [root,lab]){for(const f of modules)cpSync(join('scripts',f),join(dir,f));writeFileSync(join(dir,'resource-preview-pin.mjs'),'export const EXPECTED_MANIFEST_DIGEST='+JSON.stringify(digest)+';\n');}
cpSync('scripts/resource-preview-workspace.mjs',join(root,'local-workspace.mjs'));cpSync('scripts/resource-preview-lab.mjs',join(lab,'lab.mjs'));
const sw=join(lab,'sw.js'),s=readFileSync(sw,'utf8'),anchor='"manifest.json",...m.runtimeFiles';
assert.equal(s.split(anchor).length,2,'lab SW anchor drift');writeFileSync(sw,s.replace(anchor,'"manifest.json",'+[...modules,'resource-preview-pin.mjs'].map(JSON.stringify).join(',')+',...m.runtimeFiles'));
// Existing base preview SW has an older digest; this QA bridge does not claim cold offline shell acceptance.
// Avoid registering the workspace SW in the replacement mount; installer SW still controls exact model/runtime cache.
console.log(JSON.stringify({manifestDigest:digest,scope:'isolated actual workspace and installer resource QA',memoryPeakBytes:null,physicalDevice:false}));
