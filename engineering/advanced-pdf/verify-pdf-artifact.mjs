import {createHash} from 'node:crypto';
import {readFile,mkdtemp,writeFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
export const PDF_RELEASE=Object.freeze({version:'6.5.438',sourceCommit:'0a4153349dc473ba950fc17941c5ca7eda43c1de',license:'Apache-2.0',licenseBlob:'f433b1a53f5b830a205fd2df78e2b34974656c7b',legacyZipSha256:'55138aa33b5f1f6f68809895338b947f395f344eb6381d424b2420d6daa6a844',url:'https://github.com/mozilla/pdf.js/releases/download/v6.5.438/pdfjs-6.5.438-legacy-dist.zip'});
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export function verifyReleaseBytes(bytes,expected=PDF_RELEASE.legacyZipSha256){
 if(!Buffer.isBuffer(bytes)||!/^[a-f0-9]{64}$/.test(expected)||sha(bytes)!==expected)throw Error('Official PDF.js archive integrity mismatch');
 return sha(bytes);
}
export function compareModule(official,installed){
 if(!Buffer.isBuffer(official)||!Buffer.isBuffer(installed)||official.length===0||!official.equals(installed))throw Error('Installed PDF.js module differs from official verified release');
 return {sha256:sha(official),bytes:official.length};
}
export async function verifyInstalledPdf({packageRoot='node_modules/pdfjs-dist',archivePath,reportPath='advanced-pdf-ocr-evidence/pdf-integrity.json',stageOfficialRelease=false}={}){
 const pkg=JSON.parse(await readFile(join(packageRoot,'package.json'),'utf8'));
 if(pkg.version!==PDF_RELEASE.version||pkg.license!==PDF_RELEASE.license)throw Error('Unexpected PDF.js package identity');
 const dir=await mkdtemp(join(tmpdir(),'pdf-release-'));
 try{
  let zip;
  if(archivePath){zip=await readFile(archivePath);}else{
   const response=await fetch(PDF_RELEASE.url,{signal:AbortSignal.timeout(120000),redirect:'follow'});
   if(!response.ok)throw Error('Official PDF.js release unavailable: '+response.status);
   const reader=response.body.getReader(),chunks=[];let size=0;
   try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>80*1024*1024)throw Error('Archive download limit');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
   zip=Buffer.concat(chunks,size);
  }
  verifyReleaseBytes(zip);
  const path=join(dir,'release.zip');await writeFile(path,zip);
  // Use the runner's Python standard library; never extract archive paths to disk.
  const extract=`import sys,zipfile\nwith zipfile.ZipFile(sys.argv[1]) as z:\n    matches=[i for i in z.infolist() if i.filename==sys.argv[2]]\n    if len(matches)!=1 or not 0<matches[0].file_size<=32*1024*1024:\n        raise ValueError('Missing, ambiguous or oversized official module')\n    with z.open(matches[0]) as f:\n        data=f.read(32*1024*1024+1)\n    if len(data)!=matches[0].file_size: raise ValueError('Archive member length mismatch')\n    sys.stdout.buffer.write(data)\n`;
  const modules={},npmModules={};
  for(const name of ['pdf.mjs','pdf.worker.mjs']){
   const member='build/'+name;
   const official=execFileSync('python3',['-I','-c',extract,path,member],{maxBuffer:32*1024*1024});
   const installedPath=join(packageRoot,'legacy','build',name);
   const npmBytes=await readFile(installedPath);
   npmModules[name]={sha256:sha(npmBytes),bytes:npmBytes.length,identicalToOfficialRelease:npmBytes.equals(official),approved:false};
   // The npm build was rejected in run 48250491420. This explicit, isolated
   // candidate stages the exact bytes extracted from the independently pinned
   // Mozilla archive, rather than declaring the mismatched npm bytes approved.
   if(stageOfficialRelease===true){
    await writeFile(installedPath,official);
   }
   modules[name]=compareModule(official,await readFile(installedPath));
  }
  const report={release:PDF_RELEASE,modules,npmModules,candidateOrigin:stageOfficialRelease?'mozilla-pinned-legacy-release':'npm-byte-comparison',originalNpmBuildApproved:false,packageDependencies:pkg.dependencies??{},optionalDependencies:pkg.optionalDependencies??{},integrityVerified:true,securityAuditApproved:false,redistributionApproved:false};
  await mkdir(dirname(reportPath),{recursive:true});await writeFile(reportPath,JSON.stringify(report,null,2));return report;
 }finally{await rm(dir,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await verifyInstalledPdf({stageOfficialRelease:true});
