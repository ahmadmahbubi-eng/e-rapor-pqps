import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

/**
 * Creates a singleton PostgreSQL connection pool optimized for:
 * - Neon PostgreSQL & Supabase PostgreSQL Connection Pooler via DATABASE_URL
 * - Standard PostgreSQL / Cloud SQL via SQL_HOST, SQL_PORT, SQL_USER, SQL_PASSWORD, SQL_DB_NAME
 * - Vercel Serverless Functions (small max pool size + allowExitOnIdle to prevent connection exhaustion)
 */
export const createPool = () => {
  if (!global._postgresPool) {
    const isServerless = process.env.VERCEL === '1' || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);
    const databaseUrl = (process.env.DATABASE_URL || '').trim();
    const useSsl =
      process.env.SQL_SSL === 'true' ||
      databaseUrl.includes('neon.tech') ||
      databaseUrl.includes('supabase.co') ||
      databaseUrl.includes('supabase.com') ||
      databaseUrl.includes('sslmode=require') ||
      (isServerless && process.env.SQL_SSL !== 'false');

    const sslConfig = useSsl
      ? { rejectUnauthorized: process.env.SQL_SSL_REJECT_UNAUTHORIZED === 'true' }
      : undefined;

    const baseConfig: PoolConfig = {
      max: Number(process.env.SQL_POOL_MAX || (isServerless ? 3 : 10)),
      idleTimeoutMillis: isServerless ? 10000 : 30000,
      connectionTimeoutMillis: 15000,
      allowExitOnIdle: isServerless,
      ssl: sslConfig,
    };

    const poolConfig: PoolConfig = databaseUrl
      ? {
          ...baseConfig,
          connectionString: databaseUrl,
        }
      : {
          ...baseConfig,
          host: process.env.SQL_HOST,
          port: process.env.SQL_PORT ? Number(process.env.SQL_PORT) : 5432,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
        };

    global._postgresPool = new Pool(poolConfig);

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
