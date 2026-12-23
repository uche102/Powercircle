import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { DomainError } from './errors';
import { httpErrorHandler } from './http-error-handler';

afterEach(() => vi.restoreAllMocks());

function responseMock() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    setHeader: vi.fn(),
  } as unknown as Response & { status: ReturnType<typeof vi.fn>; json: ReturnType<typeof vi.fn>; setHeader: ReturnType<typeof vi.fn> };
}

const next = vi.fn() as NextFunction;

describe('HTTP error responses', () => {
  it('preserves safe domain messages without disguising them as server errors', () => {
    const req = { method: 'POST', originalUrl: '/api/auth/register' } as Request;
    const res = responseMock();

    httpErrorHandler(new DomainError('An account with this email already exists.', 409), req, res, next);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: 'An account with this email already exists.' });
    expect(res.setHeader).not.toHaveBeenCalled();
  });

  it('gives failed signup a safe next step and a reference that can be matched to server logs', () => {
    const req = { method: 'POST', originalUrl: '/api/auth/register', body: { password: 'must-not-be-logged' } } as unknown as Request;
    const res = responseMock();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    httpErrorHandler(new Error('database failure'), req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    const payload = res.json.mock.calls[0][0] as { error: string; referenceId: string };
    expect(payload.error).toContain('Try signing in with this email');
    expect(payload.referenceId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-ID', payload.referenceId);
    expect(log).toHaveBeenCalledWith(expect.stringContaining(payload.referenceId), expect.any(Error));
    expect(JSON.stringify(log.mock.calls)).not.toContain('must-not-be-logged');
  });

  it('gives other unexpected failures a reference and a clear retry/support instruction', () => {
    const req = { method: 'GET', originalUrl: '/api/providers' } as Request;
    const res = responseMock();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    httpErrorHandler(new Error('failure'), req, res, next);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      error: expect.stringContaining('contact support'),
      referenceId: expect.any(String),
    }));
  });
});
