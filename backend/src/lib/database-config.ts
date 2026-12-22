export type DatabaseConnectionClient = {
  $connect: () => Promise<unknown>;
  $queryRawUnsafe: (query: string) => Promise<unknown>;
  $disconnect: () => Promise<unknown>;
};

/**
 * Resolve the runtime connection without ever including its value in an error.
 * An explicitly empty value is a configuration error, not an implicit demo mode.
 */
export function getRuntimeDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string | undefined {
  if (env.DATABASE_URL === undefined) return undefined;
  const value = env.DATABASE_URL.trim();
  if (!value) {
    throw new Error('DATABASE_URL is set but empty. Set a PostgreSQL connection string or explicitly leave it unset to use demo mode.');
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('DATABASE_URL must be a valid PostgreSQL connection string.');
  }
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new Error('DATABASE_URL must use the postgresql:// or postgres:// protocol for PrismaPg.');
  }
  return value;
}

/** Verify an actual PostgreSQL round trip before the API starts listening. */
export async function verifyDatabaseConnection(client: DatabaseConnectionClient): Promise<void> {
  try {
    await client.$connect();
    // $connect initializes the adapter; this query also verifies that the
    // configured database is reachable rather than merely syntactically valid.
    await client.$queryRawUnsafe('SELECT 1');
  } catch {
    try {
      await client.$disconnect();
    } catch {
      // Preserve the safe, actionable startup error without logging credentials.
    }
    throw new Error('PostgreSQL connectivity check failed. Check DATABASE_URL and database availability; the API will not start with an unverified connection.');
  }
}
