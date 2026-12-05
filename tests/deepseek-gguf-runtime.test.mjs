import test from 'node:test';
import assert from 'node:assert/strict';
import {executeRuntime} from './deepseek-gguf-runtime.mjs';
import {scoreNativeFixture,nativeQualityGate} from './deepseek-native-contract.mjs';
function fixture({stop=151643,abort=false,exitError=false,multithread=true}={}){
 const signal=new AbortController();let exits=0,received,clock=0,cursor=0;
 class Wllama{
  async loadModel(){}isMultithread(){return multithread}getLoadedContextInfo(){return {list_tokens_eog:[151643]}}getEOS(){return 151643}getEOT(){return -1}isTokenEOG(t){return t===151643}
  async samplingSample(){return {token:cursor++===0?42:stop}}
  async createCompletion(prompt,options){received={prompt,options};if(abort){signal.abort();return 'partial'};await this.samplingSample();options.onNewToken();const last=await this.samplingSample();if(!this.isTokenEOG(last.token))options.onNewToken();return 'synthetic';}
  async exit(){exits++;if(exitError)throw Error('cleanup failed')}
 }
 const run=()=>executeRuntime({request:{blob:new Blob(['model']),question:'Test question?',budget:96},loadRuntime:async()=>({Wllama}),signal:signal.signal,now:()=>++clock,baseUrl:'http://127.0.0.1/runtime-worker.mjs',isolated:true});
 return {run,get exits(){return exits},get received(){return received}};
}
test('runtime records genuine configured EOS sample and counts',async()=>{const x=fixture();const r=await x.run();assert.equal(r.termination.classification,'configured-eos-observed');assert.equal(r.termination.lastTokenId,151643);assert.equal(r.sampledTokens,2);assert.equal(r.generatedTokens,1);assert.equal(x.exits,1);});
test('runtime keeps unknown stop distinct from EOS and disposes',async()=>{const x=fixture({stop:42});const r=await x.run();assert.equal(r.termination.classification,'unknown-early-stop');assert.equal(r.qualityCertified,false);assert.equal(x.exits,1);assert.match(x.received.prompt,/Test question\?/);assert.equal(x.received.options.nPredict,96);assert(x.received.options.abortSignal);});
test('runtime cancellation cannot become a result',async()=>{const x=fixture({abort:true});await assert.rejects(x.run,{name:'AbortError'});assert.equal(x.exits,1);});
test('runtime refuses single-thread fallback',async()=>{const x=fixture({multithread:false});await assert.rejects(x.run,/no silent single-thread/);assert.equal(x.exits,1);});
test('runtime cleanup failure rejects result',async()=>{const x=fixture({stop:42,exitError:true});await assert.rejects(x.run,/cleanup failed/);assert.equal(x.exits,1);});
const f={id:'add',question:'3 plus 2?',expected:5},good={output:'reasoning</think>\n**Final Answer:** \\boxed{5}',tokenBudget:256,generatedTokens:12,sampledTokens:13,tokenLimitReached:false};const term=()=>({accepted:true,evidenceComplete:true});
test('native boxed and prose answers pass separate rubric',()=>{for(const output of [good.output,'reasoning</think>\nThere are 5 balls.']){const r=scoreNativeFixture(f,{...good,output},term);assert(r.passed);assert.equal(r.rawStrictFormatCertified,false);}});
test('native partial, conflicting, wrong, or negated answers cannot pass',()=>{for(const output of ['5','reasoning 5','reasoning</think>\n5 or 6','reasoning</think>\nnot 5','reasoning</think>\n5.5','reasoning</think>\n6','reasoning</think>\n5?'])assert.equal(scoreNativeFixture(f,{...good,output},term).passed,false);assert.equal(scoreNativeFixture(f,{...good,tokenLimitReached:true},term).passed,false);assert.equal(scoreNativeFixture(f,good,()=>({accepted:false,evidenceComplete:true})).passed,false);});
test('native gate refuses missing or duplicate cases',()=>{const row=scoreNativeFixture(f,good,term);assert(nativeQualityGate([row],[f]).passed);assert.equal(nativeQualityGate([],[f]).passed,false);assert.equal(nativeQualityGate([row,row],[f]).passed,false);});
