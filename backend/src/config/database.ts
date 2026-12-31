import sql from 'mssql';

/**
 * Connection parameters accepted from either environment variables or a
 * saved connection profile (see services/connection-settings.service.ts).
 */
export interface SqlConnectionInput {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  encrypt: boolean;
  trustServerCertificate: boolean;
  poolMin: number;
  poolMax: number;
}

export type SqlPoolConfig = Omit<sql.config, 'options'> & {
  server: string;
  options: sql.IOptions & Record<string, unknown>;
};

export function readEnvConnectionInput(): SqlConnectionInput {
  return {
    host: process.env.DB_HOST || '',
    port: parseInt(process.env.DB_PORT || '1433', 10),
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || '',
    encrypt: process.env.DB_ENCRYPT !== 'false',
    trustServerCertificate: process.env.DB_TRUST_CERT === 'true', // Default false for production security
    poolMin: parseInt(process.env.DB_POOL_MIN || '2', 10),
    poolMax: parseInt(process.env.DB_POOL_MAX || '10', 10),
  };
}

export function buildSqlConfig(input: SqlConnectionInput): SqlPoolConfig {
  return {
    server: input.host,
    port: input.port,
    user: input.user,
    password: input.password,
    database: input.database,
    options: {
      encrypt: input.encrypt,
      trustServerCertificate: input.trustServerCertificate,
      enableKeepAlive: true,
      keepAliveInitialDelaySeconds: 30,
      connectionTimeout: 60000, // Increased to 60 seconds
      requestTimeout: 60000,
    },
    pool: {
      min: input.poolMin,
      max: input.poolMax,
      idleTimeoutMillis: 30000,
    },
  };
}

/**
 * SQL Server Connection Pool Configuration from environment variables.
 * This is the default; an admin may activate a saved profile at runtime.
 */
export const sqlConfig: SqlPoolConfig = buildSqlConfig(readEnvConnectionInput());

let activeConfig: SqlPoolConfig = sqlConfig;
let pool: sql.ConnectionPool | null = null;

export function getActiveSqlConfig(): SqlPoolConfig {
  return activeConfig;
}

/**
 * Replace the connection config used by all subsequent queries.
 * Closes the current pool so the next getConnectionPool() reconnects.
 */
export async function setActiveSqlConfig(config: SqlPoolConfig): Promise<void> {
  activeConfig = config;
  await closeConnectionPool();
}

/**
 * Initialize and return SQL Server connection pool.
 * Automatically reconnects if the pool is closed or broken.
 */
export async function getConnectionPool(): Promise<sql.ConnectionPool> {
  // Reconnect if pool is null, not connected, or in a broken state
  if (pool && (pool as any).connected) {
    return pool;
  }

  // If pool exists but is not connected, close it gracefully first
  if (pool) {
    console.warn('⚠️  Pool exists but is not connected — reconnecting...');
    try { await pool.close(); } catch { /* ignore close errors */ }
    pool = null;
  }

  try {
    pool = new sql.ConnectionPool(activeConfig);

    pool.on('error', (err: Error) => {
      console.error('SQL Server Connection Pool Error:', err);
      pool = null; // Reset pool on error so next call reconnects
    });

    await pool.connect();
    console.log('✅ Connected to SQL Server:', activeConfig.server);
    return pool;
  } catch (error) {
    pool = null;
    console.error('❌ Failed to connect to SQL Server:', error);
    throw error;
  }
}

/**
 * Close the connection pool
 */
export async function closeConnectionPool(): Promise<void> {
  if (pool) {
    try {
      await pool.close();
      pool = null;
      console.log('✅ SQL Server connection pool closed');
    } catch (error) {
      console.error('❌ Error closing connection pool:', error);
    }
  }
}

/**
 * Execute a raw SQL query
 */
export async function executeQuery<T = any>(
  query: string,
  params?: Record<string, any> | any[]
): Promise<T[]> {
  try {
    const connPool = await getConnectionPool();
    const request = connPool.request();

    // Add parameters if provided
    if (params) {
      if (Array.isArray(params)) {
        // Legacy array-based parameters
        params.forEach((param, index) => {
          request.input(`param${index}`, param);
        });
      } else if (typeof params === 'object') {
        // Named parameters object - pass value directly
        Object.keys(params).forEach((key) => {
          request.input(key, params[key]);
        });
      }
    }

    const result = await request.query(query);
    return result.recordset as T[];
  } catch (error) {
    console.error('❌ Query execution error:', error);
    throw error;
  }
}

/**
 * Execute a stored procedure
 */
export async function executeStoredProcedure<T = any>(
  procedureName: string,
  params?: Record<string, any>
): Promise<T[]> {
  try {
    const connPool = await getConnectionPool();
    const request = connPool.request();

    // Add parameters if provided
    if (params) {
      Object.keys(params).forEach((key) => {
        request.input(key, params[key]);
      });
    }

    const result = await request.execute(procedureName);
    return result.recordset as T[];
  } catch (error) {
    console.error(`❌ Stored procedure '${procedureName}' error:`, error);
    throw error;
  }
}

/**
 * Execute a transaction
 */
export async function executeTransaction(callback: (request: sql.Request) => Promise<void>): Promise<void> {
  const connPool = await getConnectionPool();
  const transaction = new sql.Transaction(connPool);

  try {
    await transaction.begin();
    const request = transaction.request();
    await callback(request);
    await transaction.commit();
  } catch (error) {
    await transaction.rollback();
    console.error('❌ Transaction error:', error);
    throw error;
  }
}
