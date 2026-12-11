import {readFileSync} from "node:fs";
// Keep the exact publisher notice in the function's traced file set.
// The build audit validates this notice against the locked installed package.
readFileSync(new URL("../licenses/neon/serverless-1.0.2.txt",import.meta.url));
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
