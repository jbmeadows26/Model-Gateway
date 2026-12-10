// Decode original 16 kHz mono 16-bit FLAC using the existing pinned Chromium.
// Verify exact decoded PCM against the lossless source's embedded STREAMINFO MD5.
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
const [source,output]=process.argv.slice(2);
const raw=await readFile(source);
assert.equal(raw.subarray(0,4).toString(),'fLaC');
assert.equal(raw[4]&127,0);assert.equal(raw.readUIntBE(5,3),34);
const stream=raw.subarray(8,42),packed=stream.readBigUInt64BE(10);
const rate=Number(packed>>44n),channels=Number((packed>>41n)&7n)+1,bits=Number((packed>>36n)&31n)+1,n=Number(packed&((1n<<36n)-1n));
assert.equal(rate,16000);assert.equal(channels,1);assert.equal(bits,16);assert(n>=4000&&n<=480000);
const expected=stream.subarray(18,34).toString('hex');assert.notEqual(expected,'0'.repeat(32));
let browser;
try{
 browser=await chromium.launch({headless:true});const context=await browser.newContext({offline:true,serviceWorkers:'block'});
 const page=await context.newPage();
 const decoded=await page.evaluate(async({encoded,n})=>{
  const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  const ctx=new OfflineAudioContext(1,16000,16000),audio=await ctx.decodeAudioData(bytes.buffer);
  if(audio.numberOfChannels!==1||audio.sampleRate!==16000||audio.length!==n)throw Error('Decoded FLAC dimensions differ');
  const samples=audio.getChannelData(0),pcm=new Uint8Array(n*2),view=new DataView(pcm.buffer);
  for(let i=0;i<n;i++){const x=samples[i]*32768;if(!Number.isInteger(x)||x< -32768||x>32767)throw Error('PCM sample is not exact signed 16-bit');view.setInt16(i*2,x,true);}
  let binary='';for(let i=0;i<pcm.length;i+=8192)binary+=String.fromCharCode(...pcm.subarray(i,i+8192));return btoa(binary);
 },{encoded:raw.toString('base64'),n});
 const pcm=Buffer.from(decoded,'base64');assert.equal(pcm.length,n*2);
 assert.equal(createHash('md5').update(pcm).digest('hex'),expected,'Original FLAC PCM checksum mismatch');
 const header=Buffer.alloc(44);header.write('RIFF');header.writeUInt32LE(36+pcm.length,4);header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);header.writeUInt32LE(rate,24);header.writeUInt32LE(rate*2,28);header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);header.write('data',36);header.writeUInt32LE(pcm.length,40);
 await writeFile(output,Buffer.concat([header,pcm]),{flag:'wx'});
 console.log(JSON.stringify({source:source.split('/').at(-1),samples:n,pcmMD5:expected,browser:browser.version(),exactSourcePCM:true}));
}finally{await browser?.close();}
