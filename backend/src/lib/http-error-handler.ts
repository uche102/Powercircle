import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { DomainError } from './errors.js';

function isRegistrationRequest(req: Request): boolean {
  return req.method === 'POST' && req.originalUrl.split('?')[0]?.endsWith('/auth/register') === true;
}

/** Return safe user-facing errors while adding a correlation ID to unexpected API failures. */
export function httpErrorHandler(error: unknown, req: Request, res: Response, _next: NextFunction): void {
  if (error instanceof DomainError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }

  const referenceId = randomUUID();
  res.setHeader('X-Request-ID', referenceId);
  // The request body is intentionally never logged (it contains credentials and contact details).
  console.error(`API failure ${referenceId} ${req.method} ${req.originalUrl}`, error);

  if (isRegistrationRequest(req)) {
    res.status(500).json({
      error: 'We could not finish signup. Try signing in with this email before registering again. If that does not work, contact support and share the reference ID.',
      referenceId,
    });
    return;
  }

  res.status(500).json({
    error: 'Something went wrong on our side. Please try again. If it keeps happening, contact support and share the reference ID.',
    referenceId,
  });
}
