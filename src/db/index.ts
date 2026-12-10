import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

/**
 * Builds a pg PoolConfig that:
 * - Uses strict TLS certificate verification (rejectUnauthorized: true) whenever SSL is enabled.
 * - Strips legacy `sslmode=require` / `prefer` / `verify-ca` from DATABASE_URL before passing
 *   to node-postgres so pg-connection-string does not emit deprecation warnings or weaken TLS.
 * - Supports Neon PostgreSQL, Supabase Pooler, and local non-SSL Cloud SQL / PostgreSQL cleanly.
 * - Tunes pool limits and statement_timeout for Vercel Serverless Functions.
 */
export function buildPoolConfigFromEnv(env: NodeJS.ProcessEnv = process.env): PoolConfig {
  const isServerless = env.VERCEL === '1' || Boolean(env.AWS_LAMBDA_FUNCTION_NAME);
  const rawDatabaseUrl = (env.DATABASE_URL || '').trim();

  let parsedUrl: URL | null = null;
  let urlSslMode = '';
  let hostname = '';

  if (rawDatabaseUrl) {
    try {
      parsedUrl = new URL(rawDatabaseUrl);
      hostname = parsedUrl.hostname.toLowerCase();
      urlSslMode = (parsedUrl.searchParams.get('sslmode') || '').trim().toLowerCase();
    } catch {
      parsedUrl = null;
    }
  }

  const isLocalHost =
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '::1' ||
    (!rawDatabaseUrl &&
      (!env.SQL_HOST ||
        env.SQL_HOST === 'localhost' ||
        env.SQL_HOST === '127.0.0.1' ||
        env.SQL_HOST.startsWith('/cloudsql/')));

  const isManagedCloudHost =
    hostname.endsWith('.neon.tech') ||
    hostname.includes('neon.tech') ||
    hostname.endsWith('.supabase.co') ||
    hostname.endsWith('.supabase.com');

  const sslExplicitlyDisabled = env.SQL_SSL === 'false' || urlSslMode === 'disable';

  const useSsl =
    !sslExplicitlyDisabled &&
    (env.SQL_SSL === 'true' ||
      isManagedCloudHost ||
      urlSslMode === 'require' ||
      urlSslMode === 'verify-ca' ||
      urlSslMode === 'verify-full' ||
      urlSslMode === 'prefer' ||
      (isServerless && !isLocalHost));

  const customCa = (env.SQL_SSL_CA || '').trim();
  const sslConfig: PoolConfig['ssl'] = useSsl
    ? {
        rejectUnauthorized: true,
        ...(customCa ? { ca: customCa.replace(/\\n/g, '\n') } : {}),
      }
    : undefined;

  let normalizedConnectionString = rawDatabaseUrl;
  if (parsedUrl && useSsl) {
    // Strip sslmode / uselibpqcompat from query string so pg uses our explicit verified TLS config
    // without emitting pg-connection-string's sslmode=require deprecation warning.
    parsedUrl.searchParams.delete('sslmode');
    parsedUrl.searchParams.delete('uselibpqcompat');
    normalizedConnectionString = parsedUrl.toString();
  }

  const maxPool = Math.max(
    1,
    Math.min(20, Number(env.SQL_POOL_MAX || (isServerless ? 5 : 10)) || (isServerless ? 5 : 10))
  );

  const baseConfig: PoolConfig = {
    max: maxPool,
    idleTimeoutMillis: isServerless ? 10000 : 30000,
    connectionTimeoutMillis: 15000,
    statement_timeout: Number(env.SQL_STATEMENT_TIMEOUT_MS || 25000),
    allowExitOnIdle: isServerless,
    ssl: sslConfig,
  };

  if (normalizedConnectionString) {
    return {
      ...baseConfig,
      connectionString: normalizedConnectionString,
    };
  }

  return {
    ...baseConfig,
    host: env.SQL_HOST,
    port: env.SQL_PORT ? Number(env.SQL_PORT) : 5432,
    user: env.SQL_USER,
    password: env.SQL_PASSWORD,
    database: env.SQL_DB_NAME,
  };
}

/**
 * Creates a singleton PostgreSQL connection pool optimized for:
 * - Neon PostgreSQL & Supabase PostgreSQL Connection Pooler via DATABASE_URL
 * - Standard PostgreSQL / Cloud SQL via SQL_HOST, SQL_PORT, SQL_USER, SQL_PASSWORD, SQL_DB_NAME
 * - Vercel Serverless Functions (bounded pool size + allowExitOnIdle to prevent connection exhaustion)
 */
export const createPool = () => {
  if (!global._postgresPool) {
    const poolConfig = buildPoolConfigFromEnv(process.env);
    global._postgresPool = new Pool(poolConfig);

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err.message);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();

export const db = drizzle(pool, { schema });

