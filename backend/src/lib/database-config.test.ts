import { describe, expect, it, vi } from 'vitest';
import { getRuntimeDatabaseUrl, verifyDatabaseConnection, type DatabaseConnectionClient } from './database-config';

describe('PostgreSQL runtime configuration', () => {
  it('uses demo mode only when DATABASE_URL is absent', () => {
    expect(getRuntimeDatabaseUrl({})).toBeUndefined();
  });

  it('accepts PostgreSQL and postgres connection strings without exposing them', () => {
    const value = 'postgresql://user:secret@example.test:5432/powercircle';
    expect(getRuntimeDatabaseUrl({ DATABASE_URL: `  ${value}  ` })).toBe(value);
    expect(getRuntimeDatabaseUrl({ DATABASE_URL: 'postgres://user:secret@example.test:5432/powercircle' })).toContain('postgres://');
  });

  it('rejects blank, malformed, and non-PostgreSQL URLs', () => {
    expect(() => getRuntimeDatabaseUrl({ DATABASE_URL: ' ' })).toThrow('DATABASE_URL is set but empty');
    expect(() => getRuntimeDatabaseUrl({ DATABASE_URL: 'not a url' })).toThrow('valid PostgreSQL connection string');
    expect(() => getRuntimeDatabaseUrl({ DATABASE_URL: 'https://example.test' })).toThrow('postgresql:// or postgres://');
  });
});

describe('PostgreSQL startup probe', () => {
  function client(overrides: Partial<DatabaseConnectionClient> = {}): DatabaseConnectionClient {
    return {
      $connect: vi.fn().mockResolvedValue(undefined),
      $queryRawUnsafe: vi.fn().mockResolvedValue([]),
      $disconnect: vi.fn().mockResolvedValue(undefined),
      ...overrides,
    };
  }

  it('requires a real database round trip', async () => {
    const connection = client();
    await verifyDatabaseConnection(connection);
    expect(connection.$connect).toHaveBeenCalledOnce();
    expect(connection.$queryRawUnsafe).toHaveBeenCalledWith('SELECT 1');
  });

  it('fails closed without logging the underlying connection error', async () => {
    const connection = client({ $queryRawUnsafe: vi.fn().mockRejectedValue(new Error('password=do-not-log')) });
    const error = await verifyDatabaseConnection(connection).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('PostgreSQL connectivity check failed');
    expect((error as Error).message).not.toContain('do-not-log');
    expect(connection.$disconnect).toHaveBeenCalled();
  });
});
