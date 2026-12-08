import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {PDF_RELEASE,verifyReleaseBytes,compareModule} from './verify-pdf-artifact.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
test('exact trusted digest required',()=>{const a=Buffer.from('archive contract fixture');assert.equal(verifyReleaseBytes(a,sha(a)),sha(a));assert.throws(()=>verifyReleaseBytes(Buffer.from('tampered'),sha(a)),/integrity mismatch/);assert.throws(()=>verifyReleaseBytes(a,'bad'),/integrity mismatch/);});
test('byte-identical nonempty modules only',()=>{const a=Buffer.from('module contract fixture');assert.deepEqual(compareModule(a,Buffer.from(a)),{sha256:sha(a),bytes:a.length});assert.throws(()=>compareModule(a,Buffer.from('changed')),/differs/);assert.throws(()=>compareModule(Buffer.alloc(0),Buffer.alloc(0)),/differs/);});
test('pinned metadata is fixed and default rejects fixture bytes',()=>{assert.equal(PDF_RELEASE.version,'6.5.438');assert.match(PDF_RELEASE.legacyZipSha256,/^[a-f0-9]{64}$/);assert.throws(()=>verifyReleaseBytes(Buffer.from('not the release')),/integrity mismatch/);});
