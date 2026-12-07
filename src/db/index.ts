import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const isUnixSocketHost = (host = process.env.SQL_HOST || ''): boolean =>
  host.startsWith('/');

export const createPool = () => {
  if (!global._postgresPool) {
    const host = process.env.SQL_HOST || '';
    const useTls = host.length > 0 && !isUnixSocketHost(host);
    global._postgresPool = new Pool({
      host,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      ...(useTls ? { ssl: { rejectUnauthorized: true } } : {}),
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
export * from './schema.ts';
