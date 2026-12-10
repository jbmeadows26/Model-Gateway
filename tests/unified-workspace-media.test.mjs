import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectMedia} from '../scripts/unified-workspace-media.mjs';
function png(w=512,h=512){const b=Buffer.alloc(33);Buffer.from([137,80,78,71,13,10,26,10]).copy(b);b.writeUInt32BE(13,8);b.write('IHDR',12);b.writeUInt32BE(w,16);b.writeUInt32BE(h,20);return b;}
function wav(seconds=1){const n=16000*2*seconds,b=Buffer.alloc(44+n);b.write('RIFF',0);b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(16000,24);b.writeUInt32LE(32000,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n,40);return b;}
test('PNG header dimensions bounded before decode',()=>{assert.deepEqual(inspectMedia(png(),'image/png'),{w:512,h:512});for(const b of [png(4097),png(0),Buffer.alloc(128)])assert.throws(()=>inspectMedia(b,'image/png'));});
test('JPEG dimensions bounded before decode',()=>{const b=Buffer.from([255,216,255,192,0,17,8,0,32,0,64,3,1,17,0,2,17,0,3,17,0]);assert.deepEqual(inspectMedia(b,'image/jpeg'),{w:64,h:32});b[9]=32;assert.throws(()=>inspectMedia(b,'image/jpeg'));});
test('WAV bounds and metadata consistency',()=>{assert.equal(inspectMedia(wav(),'audio/wav').duration,1);for(const b of [wav(31),wav(0.1),Buffer.alloc(128)])assert.throws(()=>inspectMedia(b,'audio/wav'));const b=wav();b.writeUInt32LE(1,28);assert.throws(()=>inspectMedia(b,'audio/wav'));});
test('mismatched mime, oversized and truncated reject',()=>{assert.throws(()=>inspectMedia(png(),'audio/wav'));assert.throws(()=>inspectMedia(Buffer.alloc(5000001),'image/png'));assert.throws(()=>inspectMedia(wav().subarray(0,50),'audio/wav'));});
