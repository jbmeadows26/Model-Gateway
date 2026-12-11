/* BEGIN NEON PUBLISHER NOTICE
MIT License

Copyright (c) 2022 - 2025 Neon Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
END NEON PUBLISHER NOTICE */
// Fixed queries only; values are bound through Neon's parameterized SQL tag.
export function makeNeonStore(sql){
 const expiry=value=>{if(!Number.isFinite(value?.expires))throw Error("expiry required");return new Date(value.expires).toISOString();};
 return {
  async read(key){const rows=await sql`SELECT value FROM gateway_store WHERE key=${key} AND expires_at > now()`;return rows[0]?.value??null;},
  async create(key,value){const rows=await sql`INSERT INTO gateway_store(key,value,expires_at) VALUES (${key},${JSON.stringify(value)}::jsonb,${expiry(value)}::timestamptz) ON CONFLICT(key) DO NOTHING RETURNING key`;return rows.length===1;},
  async consume(key,limit,expires){
   if(!Number.isSafeInteger(limit)||limit<1||limit>200||!Number.isFinite(expires))throw Error("invalid usage reservation");
   const until=new Date(expires).toISOString(),value=JSON.stringify({count:1,expires});
   const rows=await sql`INSERT INTO gateway_store(key,value,expires_at) VALUES (${key},${value}::jsonb,${until}::timestamptz) ON CONFLICT(key) DO UPDATE SET value=jsonb_set(gateway_store.value,'{count}',to_jsonb((gateway_store.value->>'count')::int+1)) WHERE gateway_store.expires_at > now() AND (gateway_store.value->>'count')::int < ${limit} RETURNING key`;
   return rows.length===1;
  },
  async compareAndSwap(key,revision,value){
   if(!Number.isSafeInteger(revision)||revision<1||value?.revision!==revision+1)throw Error("invalid revision");
   const rows=await sql`UPDATE gateway_store SET value=${JSON.stringify(value)}::jsonb,expires_at=${expiry(value)}::timestamptz WHERE key=${key} AND expires_at > now() AND value->>'revision'=${String(revision)} RETURNING key`;
   return rows.length===1;
  },
  async removeIfRevision(key,revision){
   if(!Number.isSafeInteger(revision)||revision<1)throw Error("invalid revision");
   const rows=await sql`DELETE FROM gateway_store WHERE key=${key} AND expires_at > now() AND value->>'revision'=${String(revision)} RETURNING key`;
   return rows.length===1;
  },
  async write(key,value){await sql`INSERT INTO gateway_store(key,value,expires_at) VALUES (${key},${JSON.stringify(value)}::jsonb,${expiry(value)}::timestamptz) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,expires_at=EXCLUDED.expires_at`;},
  async remove(key){await sql`DELETE FROM gateway_store WHERE key=${key}`;},
  async cleanup(){const rows=await sql`DELETE FROM gateway_store WHERE key IN (SELECT key FROM gateway_store WHERE expires_at <= now() ORDER BY expires_at LIMIT 100) RETURNING key`;return rows.length;},
  async check(){const rows=await sql`SELECT count(*)::int AS ok FROM (SELECT key FROM gateway_store LIMIT 1) t`;return Number.isInteger(rows[0]?.ok);}
 };
}
