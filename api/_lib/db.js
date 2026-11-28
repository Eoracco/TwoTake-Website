// One query helper for every function. Production talks to Neon over HTTP;
// local tests swap in an in-memory Postgres through globalThis.__TT_DB__.
import { neon } from '@neondatabase/serverless';

let sql;

export async function q(text, params = []) {
  if (globalThis.__TT_DB__) return (await globalThis.__TT_DB__.query(text, params)).rows;
  if (!sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw Object.assign(new Error('DATABASE_URL is not set'), { status: 503 });
    sql = neon(url);
  }
  return sql.query(text, params);
}
