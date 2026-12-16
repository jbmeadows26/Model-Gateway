import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fetchEvidence} from './fetch-security-evidence.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
const gitBlob=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const revision='2c51902827a043df0646caf6a5ed8d812e7fb9b6';
const upstreamLockBlob='20deeea70f081ca9347184adbba72f6c7808c7aa';
const pins=[
  {
    "path": "node_modules/base64-js",
    "name": "base64-js",
    "version": "1.5.1",
    "url": "https://registry.npmjs.org/base64-js/-/base64-js-1.5.1.tgz",
    "integrity": "sha512-AKpaYlHn8t4SVbOHCy+b5+KKgvR4vrsD8vbvrbiQJps7fKDTkjkDry6ji0rUJjC0kzbNePLwzxq8iypo41qeWA==",
    "license": "MIT"
  },
  {
    "path": "node_modules/buffer",
    "name": "buffer",
    "version": "6.0.3",
    "url": "https://registry.npmjs.org/buffer/-/buffer-6.0.3.tgz",
    "integrity": "sha512-FTiCpNxtwiZZHEZbcbTIcZjERVICn9yq/pDFkTl95/AxzD1naBctN7YO68riM/gLSDY7sdrMby8hofADYuuqOA==",
    "license": "MIT"
  },
  {
    "path": "node_modules/buffer-writer",
    "name": "buffer-writer",
    "version": "2.0.0",
    "url": "https://registry.npmjs.org/buffer-writer/-/buffer-writer-2.0.0.tgz",
    "integrity": "sha512-a7ZpuTZU1TRtnwyCNW3I5dc0wWNC3VR9S++Ewyk2HHZdrO3CQJqSpd+95Us590V6AL7JqUAH2IwZ/398PmNFgw==",
    "license": "MIT"
  },
  {
    "path": "node_modules/events",
    "name": "events",
    "version": "3.3.0",
    "url": "https://registry.npmjs.org/events/-/events-3.3.0.tgz",
    "integrity": "sha512-mQw+2fkQbALzQ7V0MY0IqdnXNOeTtP4r0lN9z7AAawCXgqea7bDii20AYrIBrFd/Hx0M2Ocz6S111CaFkUcb0Q==",
    "license": "MIT"
  },
  {
    "path": "node_modules/fast-equals",
    "name": "fast-equals",
    "version": "5.2.2",
    "url": "https://registry.npmjs.org/fast-equals/-/fast-equals-5.2.2.tgz",
    "integrity": "sha512-V7/RktU11J3I36Nwq2JnZEM7tNm17eBJz+u25qdxBZeCKiX6BkVSZQjwWIr+IobgnZy+ag73tTZgZi7tr0LrBw==",
    "license": "MIT"
  },
  {
    "path": "node_modules/hextreme",
    "name": "hextreme",
    "version": "1.0.7",
    "url": "https://registry.npmjs.org/hextreme/-/hextreme-1.0.7.tgz",
    "integrity": "sha512-ccYjVs+ptfpybXoA4015VcF4Hd6extDnW7tPJNNCmDp5LpCHzt508BCMIB58vIN9i9bvgyzl/ZE+Q/lWZI8sGw==",
    "license": "MIT"
  },
  {
    "path": "node_modules/ieee754",
    "name": "ieee754",
    "version": "1.2.1",
    "url": "https://registry.npmjs.org/ieee754/-/ieee754-1.2.1.tgz",
    "integrity": "sha512-dcyqhDvX1C46lXZcVqCpK+FtMRQVdIMN6/Df5js2zouUsqG7I6sFxitIC+7KYK29KdXOLHdu9zL4sFnoVQnqaA==",
    "license": "BSD-3-Clause"
  },
  {
    "path": "node_modules/packet-reader",
    "name": "packet-reader",
    "version": "1.0.0",
    "url": "https://registry.npmjs.org/packet-reader/-/packet-reader-1.0.0.tgz",
    "integrity": "sha512-HAKu/fG3HpHFO0AA8WE8q2g+gBJaZ9MG7fcKk+IJPLTGAD6Psw4443l+9DGRbOIh3/aXr7Phy0TjilYivJo5XQ==",
    "license": "MIT"
  },
  {
    "path": "node_modules/pg",
    "name": "pg",
    "version": "8.8.0",
    "url": "https://registry.npmjs.org/pg/-/pg-8.8.0.tgz",
    "integrity": "sha512-UXYN0ziKj+AeNNP7VDMwrehpACThH7LUl/p8TDFpEUuSejCUIwGSfxpHsPvtM6/WXFy6SU4E5RG4IJV/TZAGjw==",
    "license": "MIT"
  },
  {
    "path": "node_modules/pg-connection-string",
    "name": "pg-connection-string",
    "version": "2.5.0",
    "url": "https://registry.npmjs.org/pg-connection-string/-/pg-connection-string-2.5.0.tgz",
    "integrity": "sha512-r5o/V/ORTA6TmUnyWZR9nCj1klXCO2CEKNRlVuJptZe85QuhFayC7WeMic7ndayT5IRIR0S0xFxFi2ousartlQ==",
    "license": "MIT"
  },
  {
    "path": "node_modules/pg-int8",
    "name": "pg-int8",
    "version": "1.0.1",
    "url": "https://registry.npmjs.org/pg-int8/-/pg-int8-1.0.1.tgz",
    "integrity": "sha512-WCtabS6t3c8SkpDBUlb1kjOs7l66xsGdKpIPZsg4wR+B3+u9UAum2odSsF9tnvxg80h4ZxLWMy4pRjOsFIqQpw==",
    "license": "ISC"
  },
  {
    "path": "node_modules/pg-pool",
    "name": "pg-pool",
    "version": "3.10.0",
    "url": "https://registry.npmjs.org/pg-pool/-/pg-pool-3.10.0.tgz",
    "integrity": "sha512-DzZ26On4sQ0KmqnO34muPcmKbhrjmyiO4lCCR0VwEd7MjmiKf5NTg/6+apUEu0NF7ESa37CGzFxH513CoUmWnA==",
    "license": "MIT"
  },
  {
    "path": "node_modules/pg-protocol",
    "name": "pg-protocol",
    "version": "1.10.0",
    "url": "https://registry.npmjs.org/pg-protocol/-/pg-protocol-1.10.0.tgz",
    "integrity": "sha512-IpdytjudNuLv8nhlHs/UrVBhU0e78J0oIS/0AVdTbWxSOkFUVdsHC/NrorO6nXsQNDTT1kzDSOMJubBQviX18Q==",
    "license": "MIT"
  },
  {
    "path": "node_modules/pg-types",
    "name": "pg-types",
    "version": "2.2.0",
    "url": "https://registry.npmjs.org/pg-types/-/pg-types-2.2.0.tgz",
    "integrity": "sha512-qTAAlrEsl8s4OiEQY69wDvcMIdQN6wdz5ojQiOy6YRMuynxenON0O5oCpJI6lshc6scgAY8qvJ2On/p+CXY0GA==",
    "license": "MIT"
  },
  {
    "path": "node_modules/pg-types/node_modules/postgres-array",
    "name": "postgres-array",
    "version": "2.0.0",
    "url": "https://registry.npmjs.org/postgres-array/-/postgres-array-2.0.0.tgz",
    "integrity": "sha512-VpZrUqU5A69eQyW2c5CA1jtLecCsN2U/bD6VilrFDWq5+5UIEVO7nazS3TEcHf1zuPYO/sqGvUvW62g86RXZuA==",
    "license": "MIT"
  },
  {
    "path": "node_modules/pgpass",
    "name": "pgpass",
    "version": "1.0.5",
    "url": "https://registry.npmjs.org/pgpass/-/pgpass-1.0.5.tgz",
    "integrity": "sha512-FdW9r/jQZhSeohs1Z3sI1yxFQNFvMcnmfuj4WBMUTxOrAyLMaTcE1aAMBiTlbMNaXvBCQuVi0R7hd8udDSP7ug==",
    "license": "MIT"
  },
  {
    "path": "node_modules/postgres-bytea",
    "name": "postgres-bytea",
    "version": "1.0.0",
    "url": "https://registry.npmjs.org/postgres-bytea/-/postgres-bytea-1.0.0.tgz",
    "integrity": "sha512-xy3pmLuQqRBZBXDULy7KbaitYqLcmxigw14Q5sj8QBVLqEwXfeybIKVWiqAXTlcvdvb0+xkOtDbfQMOf4lST1w==",
    "license": "MIT"
  },
  {
    "path": "node_modules/postgres-date",
    "name": "postgres-date",
    "version": "1.0.7",
    "url": "https://registry.npmjs.org/postgres-date/-/postgres-date-1.0.7.tgz",
    "integrity": "sha512-suDmjLVQg78nMK2UZ454hAG+OAW+HQPZ6n++TNDUX+L0+uUlLywnoxJKDou51Zm+zTCjrCl0Nq6J9C5hP9vK/Q==",
    "license": "MIT"
  },
  {
    "path": "node_modules/postgres-interval",
    "name": "postgres-interval",
    "version": "1.2.0",
    "url": "https://registry.npmjs.org/postgres-interval/-/postgres-interval-1.2.0.tgz",
    "integrity": "sha512-9ZhXKM/rw350N1ovuWHbGxnGh/SNJ4cnxHiM0rxE4VN41wsg8P8zWn9hv/buK00RP4WvlOyr/RBDiptyxVbkZQ==",
    "license": "MIT"
  },
  {
    "path": "node_modules/split2",
    "name": "split2",
    "version": "4.2.0",
    "url": "https://registry.npmjs.org/split2/-/split2-4.2.0.tgz",
    "integrity": "sha512-UcjcJOWknrNkF6PLX83qcHM6KHgVKNkV62Y8a5uYDVv9ydGQVwAHMKqHdJje1VTWpljG0WYpCDhrCdAOYH4TWg==",
    "license": "ISC"
  },
  {
    "path": "node_modules/subtls",
    "name": "subtls",
    "version": "0.5.0",
    "url": "https://registry.npmjs.org/subtls/-/subtls-0.5.0.tgz",
    "integrity": "sha512-RS4WpUm6MJ8QD6LqWWvrFpnsC6WtWTj6DwA0Bx3MD4BmdqYhTT+6aDjKlnqPDFz9NWrXFE3RiC0pGApE6el3YQ==",
    "license": "MIT"
  },
  {
    "path": "node_modules/xtend",
    "name": "xtend",
    "version": "4.0.2",
    "url": "https://registry.npmjs.org/xtend/-/xtend-4.0.2.tgz",
    "integrity": "sha512-LKYU1iAXJXUgAXn9URjiu+MWhyUXHsvfp7mcuYm9dSUKK0/CjtrUwFAxD82/mCWbtLsGjFIad0wIsod4zrTAEQ==",
    "license": "MIT"
  }
];
const out='security-license-evidence/release-source/neon-bundled';
await mkdir(out,{recursive:true});
const root='node_modules/@neondatabase/serverless';
const meta=JSON.parse(await readFile(join(root,'package.json')));
assert.equal(meta.version,'1.0.2');
const publisherBlobs={'index.js':'509f59335b19744bb5740aabe18bce1187de408d','index.mjs':'dbd561c2b6ae7a140ba688beef49e0c6121bc2f0'};
const bundleIdentity=[];
for(const [file,expected] of Object.entries(publisherBlobs)){
 const b=await readFile(join(root,file));
 assert.equal(gitBlob(b),expected,'Installed bundle differs from exact release source: '+file);
 bundleIdentity.push({file,sha256:hash(b),publisherBlob:expected});
}
const scratch=await mkdtemp(join(tmpdir(),'eg-neon-notices-'));
const results=[];
try{
 // Fetch release-pinned archives only, in bounded parallel batches. No package
 // installation, script execution or modification of the application lock.
 for(let i=0;i<pins.length;i+=5){
  const batch=await Promise.all(pins.slice(i,i+5).map(async (p,index)=>{
   const row={...p,notices:[],error:null};
   try{
    assert.equal(new URL(p.url).origin,'https://registry.npmjs.org');
    const bytes=Buffer.from(await (await fetchEvidence(p.url,{attempts:2})).arrayBuffer());
    assert(bytes.length<=16*1024*1024);
    assert.equal('sha512-'+createHash('sha512').update(bytes).digest('base64'),p.integrity,'Archive integrity mismatch');
    const archive=join(scratch,String(i+index)+'.tgz');
    await writeFile(archive,bytes);
    const members=execFileSync('tar',['-tzf',archive],{encoding:'utf8',maxBuffer:8*1024*1024}).trim().split('\n');
    assert(members.every(m=>!m.startsWith('/')&&!m.split('/').includes('..')));
    const candidates=members.filter(m=>/^package\/(?:license|licence|copying|notice|copyright|third[-_ ]?party)(?:[._ -].*)?$/i.test(m));
    for(const member of [...new Set(candidates)]){
     assert.equal(members.filter(m=>m===member).length,1);
     const b=execFileSync('tar',['-xOzf',archive,member],{maxBuffer:2*1024*1024});
     assert(b.length>0);
     const sha=hash(b),file=sha+'.txt';await writeFile(join(out,file),b);
     row.notices.push({member,sha256:sha,file,size:b.length});
    }
    if(!row.notices.length||p.name==='buffer-writer'){
     // Search only verified archive members, retaining original bytes, rather
     // than substitute a generic MIT template for an absent copyright notice.
     row.embeddedCandidates=[];
     const textMembers=members.filter(m=>/^package\/(?:.*\/)?[^/]+\.(?:md|txt|js|cjs|mjs|json)$/i.test(m)&&!m.includes('/node_modules/')).slice(0,120);
     for(const member of textMembers){
      if(members.filter(m=>m===member).length!==1)continue;
      const b=execFileSync('tar',['-xOzf',archive,member],{maxBuffer:2*1024*1024});
      const s=b.toString('utf8');
      if(!/copyright|permission is hereby granted|MIT licen[sc]e|SPDX-License-Identifier/i.test(s))continue;
      const sha=hash(b),file=sha+'.candidate.txt';await writeFile(join(out,file),b);
      row.embeddedCandidates.push({member,sha256:sha,file,fullMitText:/permission is hereby granted, free of charge/i.test(s)&&/copyright/i.test(s)&&/the software is provided/i.test(s)});
     }
     // Registry source revision, if supplied and integrity-linked, is recorded
     // for manual verification. Never infer a revision from a moving branch.
     try{
      const m=await (await fetchEvidence('https://registry.npmjs.org/'+encodeURIComponent(p.name)+'/'+p.version,{attempts:2})).json();
      assert.equal(m.name,p.name);assert.equal(m.version,p.version);assert.equal(m.dist.integrity,p.integrity);
      row.sourceMetadata={repository:m.repository??null,gitHead:/^[a-f0-9]{40}$/.test(m.gitHead??'')?m.gitHead:null};
     }catch(error){row.sourceMetadataError=String(error);}
    }
    const recovered=JSON.parse(await readFile('licenses/neon/bundled/inventory.json')).components.find(x=>x.path===p.path)?.notice;
    if(recovered?.sourceMemberSha256){
     const member=recovered.member;assert.equal(members.filter(m=>m===member).length,1);
     const original=execFileSync('tar',['-xOzf',archive,member],{maxBuffer:2*1024*1024});
     assert.equal(hash(original),recovered.sourceMemberSha256);
     const b=original.subarray(recovered.sourceByteOffset,recovered.sourceByteOffset+recovered.sourceByteLength);
     assert.equal(b.length,recovered.sourceByteLength);assert.equal(hash(b),recovered.sha256);
     assert.deepEqual(b,await readFile('licenses/neon/bundled/'+recovered.file));
     await writeFile(join(out,recovered.file),b);
     row.notices.push({...recovered,extractedFromVerifiedArchive:true});
    }
    row.archiveVerified=true;
   }catch(error){row.error=String(error);}
   return row;
  }));
  results.push(...batch);
 }
}finally{await rm(scratch,{recursive:true,force:true});}
const report={schema:'eg.neon-bundled-notice-candidates.v1',sourceCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),publisherRevision:revision,upstreamLockBlob,bundleIdentity,scope:'Conservative source-lock closure of pg, buffer, events, fast-equals, hextreme and subtls; candidate membership, not complete exact module map. Type-only dependencies excluded. Notices require review and delivery.',results,missing:results.filter(r=>!r.notices.length).map(r=>r.name),redistributionApproved:false,independentApproval:false};
await writeFile(join(out,'inventory.json'),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({candidatePackages:results.length,verifiedArchives:results.filter(r=>r.archiveVerified).length,noticeCandidates:results.filter(r=>r.notices.length).length,missing:report.missing,redistributionApproved:false}));
assert(results.every(r=>r.archiveVerified),'One or more pinned archives not verified; review preserved evidence');
