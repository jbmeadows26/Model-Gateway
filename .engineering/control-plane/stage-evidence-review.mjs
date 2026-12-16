// Retain all original NLI tests and add the frozen engineering evidence controls.
// The pinned browser harness and model builder are otherwise unchanged.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const [source,casesPath]=process.argv.slice(2);
assert(source&&casesPath);
const validText=value=>typeof value==='string'&&value.length<=400&&value.trim().length>0;
const cases=JSON.parse(readFileSync(casesPath,'utf8'));
assert.equal(cases.length,8);
assert.equal(new Set(cases.map(x=>x.id)).size,8);
assert(cases.every(x=>x.id.startsWith('actual-')&&validText(x.premise)&&validText(x.hypothesis)&&[0,1,2].includes(x.expected)));
let s=readFileSync(source,'utf8');
const anchor="const types={";
assert.equal(s.split(anchor).length,2);
assert.equal(s.split('evidence.cases.length===6&&').length,2);
s=s.replace(anchor,'cases.push(...'+JSON.stringify(cases)+');\n'+anchor).replace('evidence.cases.length===6&&','evidence.cases.length===14&&');
writeFileSync(source,s);
console.log('Frozen original 6 and additional 8 independent claim checks staged; no threshold changes.');
