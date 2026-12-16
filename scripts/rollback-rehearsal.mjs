import {readFile,mkdir,copyFile,writeFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const sha=process.env.GITHUB_SHA;
assert.match(sha||"",/^[a-f0-9]{40}$/);
const prior=execFileSync("git",["rev-parse",sha+"^1"],{encoding:"utf8"}).trim();
assert.match(prior,/^[a-f0-9]{40}$/);
const get=p=>execFileSync("git",["show",prior+":"+p],{maxBuffer:10*1024*1024});
const raw=get("upstream-release.json"),manifest=JSON.parse(raw);
// Explicit known historical asset sets; never trust arbitrary manifest paths.
const known=[
 ["app.mjs","engine.mjs","index.html","orchestrator.mjs","style.css"],
 ["app.mjs","engine.mjs","index.html","local-executor.mjs","orchestrator.mjs","style.css"],
 ["app.mjs","engine.mjs","index.html","local-executor.mjs","orchestrator.mjs","private-portfolio-ui.mjs","private-portfolio.mjs","style.css"]
];
const expected=Object.keys(manifest.assets).sort();
assert(known.some(k=>JSON.stringify(k)===JSON.stringify(expected)),"Unreviewed previous release asset set");
const listing=execFileSync("git",["ls-tree","--name-only",prior+":site/fact-check"],{encoding:"utf8"}).trim().split("\n").sort();
assert.deepEqual(listing,expected,"Previous tree and manifest differ");
for(const name of expected)assert.match(manifest.assets[name],/^[a-f0-9]{64}$/);
await mkdir("rollback-rehearsal",{recursive:true});
for(const name of expected){
 const data=get("site/fact-check/"+name);
 assert.equal(createHash("sha256").update(data).digest("hex"),manifest.assets[name]);
 await writeFile("rollback-rehearsal/"+name,data);
}
await writeFile("rollback-rehearsal/upstream-release.json",raw);
await writeFile("rollback-rehearsal/.nojekyll","");
await writeFile("rollback-rehearsal-report.json",JSON.stringify({current:sha,previous:prior,at:new Date().toISOString(),passed:true,scope:"Previous first-parent artifact rebuilt and hash verified; no live rollback performed"},null,2)+"\n");
