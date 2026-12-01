import test from "node:test";
import assert from "node:assert/strict";
import {makeNeonStore} from "../backend/neon-store.mjs";
test("store binds keys and values instead of concatenating SQL",async()=>{const calls=[],sql=async(strings,...values)=>{calls.push({query:strings.join("?"),values});return [{key:values[0],value:{expires:123}}];};const s=makeNeonStore(sql),key="a'; DROP TABLE gateway_store; --";assert.equal(await s.create(key,{expires:123}),true);assert.equal(calls[0].values[0],key);assert.ok(!calls[0].query.includes(key));assert.match(calls[0].query,/ON CONFLICT\(key\) DO NOTHING/);assert.deepEqual(await s.read(key),{expires:123});await s.write(key,{expires:123});await s.remove(key);assert.ok(calls.every(x=>!x.query.includes(key)));});
test("invalid expiry is rejected",async()=>{const s=makeNeonStore(async()=>[]);await assert.rejects(s.create("a",{}),/expiry required/);});

test("workflow CAS requires the exact prior revision and unexpired row",async()=>{const calls=[],s=makeNeonStore(async(q,...v)=>{calls.push({query:q.join("?"),v});return [{key:"job"}];});assert.equal(await s.compareAndSwap("job",1,{revision:2,expires:123,sealed:"fixture"}),true);assert.match(calls[0].query,/expires_at > now\(\)/);assert.match(calls[0].query,/value->>'revision'/);assert.ok(calls[0].v.includes("1"));await assert.rejects(s.compareAndSwap("job",1,{revision:3,expires:123}),/revision/);});

test("workflow delete is revision-conditional and parameterized",async()=>{const calls=[],s=makeNeonStore(async(q,...v)=>{calls.push({query:q.join("?"),v});return [{key:"job"}];});assert.equal(await s.removeIfRevision("job",7),true);assert.match(calls[0].query,/DELETE FROM gateway_store/);assert.match(calls[0].query,/value->>'revision'/);assert.deepEqual(calls[0].v,["job","7"]);});
