import { randomBytes } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { Store, User } from '../types.js';

export interface AuthRequest extends Request { user: User; store: Store; }
// Demo mode may use an ephemeral secret. Deployments should set AUTH_SECRET.
const secret = process.env.AUTH_SECRET || randomBytes(32).toString('hex');

export function signSession(user: User): string {
  return jwt.sign({ sub: user.id, role: user.role }, secret, { expiresIn: '7d', algorithm: 'HS256' });
}

export function requireAuth(store: Store) {
  return (req: Request, res: Response, next: NextFunction) => {
    // Browser CORS preflight requests never include Authorization. Let the
    // application-level CORS middleware answer OPTIONS before route auth.
    if (req.method === 'OPTIONS') return next();
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'Sign in required.' });

    let subject: string;
    try {
      const verified = jwt.verify(header.slice(7), secret, { algorithms: ['HS256'] });
      if (typeof verified === 'string' || typeof verified.sub !== 'string' || !verified.sub) {
        return res.status(401).json({ error: 'Session is invalid or expired.' });
      }
      subject = verified.sub;
    } catch {
      return res.status(401).json({ error: 'Session is invalid or expired.' });
    }

    // Only malformed/expired JWTs are authentication failures. Database
    // outages/schema errors must reach the API error handler as 500s, not be
    // mislabeled as 401 and silently look like an invalid browser session.
    void store.findUserById(subject).then((user) => {
      if (!user) return res.status(401).json({ error: 'Session is no longer valid.' });
      (req as AuthRequest).user = user;
      (req as AuthRequest).store = store;
      next();
    }).catch(next);
  };
}

export function requireRole(...roles: User['role'][]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as AuthRequest).user;
    if (!roles.includes(user.role)) return res.status(403).json({ error: 'You do not have permission for this action.' });
    next();
  };
}
