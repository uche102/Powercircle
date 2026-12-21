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
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const header = req.headers.authorization;
      if (!header?.startsWith('Bearer ')) return res.status(401).json({ error: 'Sign in required.' });
      const payload = jwt.verify(header.slice(7), secret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
      const user = await store.findUserById(payload.sub as string);
      if (!user) return res.status(401).json({ error: 'Session is no longer valid.' });
      (req as AuthRequest).user = user;
      (req as AuthRequest).store = store;
      next();
    } catch {
      return res.status(401).json({ error: 'Session is invalid or expired.' });
    }
  };
}

export function requireRole(...roles: User['role'][]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as AuthRequest).user;
    if (!roles.includes(user.role)) return res.status(403).json({ error: 'You do not have permission for this action.' });
    next();
  };
}
