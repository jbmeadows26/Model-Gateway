// Isolated testing release only. Never run for the production project.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cpSync,existsSync,mkdtempSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
const root=process.cwd(),temp=mkdtempSync(join(tmpdir(),'eg-testing-alpha-'));
const modelSha='c410e593e9e4257d90613b3733286e70fe9b72f3',licenseSha='47d421732e16bf40e814c30067006d4cd0469120';
const run=(cmd,args,cwd=root,env=process.env)=>execFileSync(cmd,args,{cwd,env,stdio:'inherit'});
const checkout=(name,sha)=>{
 const dir=join(temp,name);run('git',['init','--quiet',dir]);
 run('git',['fetch','--depth=1','https://github.com/jbmeadows26/Model-Gateway.git',sha],dir);
 run('git',['checkout','--quiet','--detach','FETCH_HEAD'],dir);
 assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:dir,encoding:'utf8'}).trim(),sha);
 return dir;
};
try{
 assert.equal(process.env.VERCEL_PROJECT_ID??'prj_2IziE9jeSBACABKBWVPnpqBxQDX1','prj_2IziE9jeSBACABKBWVPnpqBxQDX1','Testing project only');
 const env={...process.env,GATEWAY_LOCAL_LAB_PREVIEW:'0',GATEWAY_LOCAL_CANDIDATE:'smollm2'};
 run(process.execPath,['scripts/build-vercel-public.mjs'],root,env);
 const model=checkout('models',modelSha),license=checkout('notices',licenseSha);
 for(const [candidate,dest] of [['smollm2','acceptance-smollm2'],['qwen-coder','acceptance-qwen-coder']]){
  run(process.execPath,['scripts/build-local-lab.mjs'],model,{...env,GATEWAY_LOCAL_CANDIDATE:candidate});
  cpSync(join(model,'.local-lab-build'),join(root,dest),{recursive:true,errorOnExist:true,force:false});
 }
 run(process.execPath,['scripts/collect-local-license-evidence.mjs'],license,env);
 run(process.execPath,[join(license,'scripts/package-local-notices.mjs'),join(root,'acceptance-smollm2'),join(license,'local-license-evidence')],root,env);
 const coder=join(root,'acceptance-qwen-coder');
 assert(existsSync(join(coder,'MODEL-LICENSE.txt')));
 const coderHtml=join(coder,'index.html');
 writeFileSync(coderHtml,readFileSync(coderHtml,'utf8').replace('</main>','<p><a href="./MODEL-LICENSE.txt">Upstream model license</a> · <a href="./MODEL-CARD.md">Conversion model card</a> · <a href="/local-lab/notices/index.html">Shared runtime notices</a>. Testing only; final redistribution review pending.</p></main>'));
 run(process.execPath,['scripts/stage-private-dual-preview.mjs'],root,env);
 const dual=join(root,'private-dual-preview'),out=join(root,'vercel-public');
 for(const name of ['app.mjs','workspace.html','private-dual-config.mjs','private-dual-workspace.mjs','local-lab','local-coder'])cpSync(join(dual,name),join(out,name),{recursive:true,force:true});
 const workspace=join(out,'workspace.html');
 const html=readFileSync(workspace,'utf8');
 assert(html.includes('id="workspace-subtitle"'));
 writeFileSync(workspace,html.replace('<p id="workspace-subtitle"','<p class="note">Alpha 1 · isolated testing only. Install the private models below. Hosted providers and account APIs are disabled; results require review.</p><p id="workspace-subtitle"'));
 // Restrict workspace network access to the test origin. Lab downloads use pinned publisher URLs.
 const restricted=readFileSync(workspace,'utf8').replace(/connect-src 'self'[^;]*;/,"connect-src 'self';");
 writeFileSync(workspace,restricted);
 assert(readFileSync(join(out,'app.mjs'),'utf8').includes('mountPrivateDual'));
 for(const scope of ['local-lab','local-coder'])assert(existsSync(join(out,scope,'manifest.json')));
 writeFileSync(join(out,'testing-release.json'),JSON.stringify({release:'Alpha 1',scope:'isolated-testing-only',workspaceSource:'61840aff6ee7d68ca7de963482659599ee6802cf',modelSource:modelSha,licenseSource:licenseSha,hostedInference:false,productionReady:false,physicalDeviceVerified:false,redistributionApproved:false},null,2));
 console.log('Isolated Alpha 1 staged; no hosted inference or production release.');
}finally{rmSync(temp,{recursive:true,force:true});}
