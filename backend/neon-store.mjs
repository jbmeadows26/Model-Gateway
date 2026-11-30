// Fixed queries only; values are bound through Neon's parameterized SQL tag.
export function makeNeonStore(sql){
 const expiry=value=>{if(!Number.isFinite(value?.expires))throw Error("expiry required");return new Date(value.expires).toISOString();};
 return {
  async read(key){const rows=await sql`SELECT value FROM gateway_store WHERE key=${key} AND expires_at > now()`;return rows[0]?.value??null;},
  async create(key,value){const rows=await sql`INSERT INTO gateway_store(key,value,expires_at) VALUES (${key},${JSON.stringify(value)}::jsonb,${expiry(value)}::timestamptz) ON CONFLICT(key) DO NOTHING RETURNING key`;return rows.length===1;},
  async write(key,value){await sql`INSERT INTO gateway_store(key,value,expires_at) VALUES (${key},${JSON.stringify(value)}::jsonb,${expiry(value)}::timestamptz) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,expires_at=EXCLUDED.expires_at`;},
  async remove(key){await sql`DELETE FROM gateway_store WHERE key=${key}`;},
  async cleanup(){const rows=await sql`DELETE FROM gateway_store WHERE key IN (SELECT key FROM gateway_store WHERE expires_at <= now() ORDER BY expires_at LIMIT 100) RETURNING key`;return rows.length;},
  async check(){const rows=await sql`SELECT count(*)::int AS ok FROM (SELECT key FROM gateway_store LIMIT 1) t`;return Number.isInteger(rows[0]?.ok);}
 };
}
