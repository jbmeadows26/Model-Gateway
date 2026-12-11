import test from 'node:test';import assert from 'node:assert/strict';import {assertBackendArtifact} from './eg78-qwen35-backend-policy.mjs';
const mixed='Qwen3.5-0.8B_mixed48_h1024.litertlm';
test('historical incompatible pairing is rejected',()=>assert.throws(()=>assertBackendArtifact(mixed,'GPU_ARTISAN'),/mismatch/));
test('ordinary artifact can be screened on standard GPU only',()=>assert.equal(assertBackendArtifact(mixed,'GPU'),true));
test('GPU_ARTISAN suffix is necessary not proof of compatibility',()=>assert.equal(assertBackendArtifact('Qwen3.5-0.8B-gpu.litertlm','GPU_ARTISAN'),true));
test('standard GPU rejects ARTISAN artifact',()=>assert.throws(()=>assertBackendArtifact('model-gpu.litertlm','GPU'),/mismatch/));
test('unknown backend and hardware-specific artifacts fail closed',()=>{assert.throws(()=>assertBackendArtifact(mixed,'AUTO'));assert.throws(()=>assertBackendArtifact('model-npu.litertlm','GPU'));});
