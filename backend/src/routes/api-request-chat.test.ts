import express, { type NextFunction, type Request, type Response } from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { DemoStore } from '../lib/demo-store';
import { DomainError } from '../lib/errors';
import { signSession } from '../middleware/auth';
import { createApiRouter } from './api';

let server: Server | undefined;
async function startApi(store: DemoStore): Promise<string> {
  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(store));
  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof DomainError) return res.status(error.statusCode).json({ error: error.message });
    return res.status(500).json({ error: 'Test server error.' });
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server!.once('listening', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
}
afterEach(async () => {
  if (!server) return;
  await new Promise<void>((resolve, reject) => server!.close((error) => error ? reject(error) : resolve()));
  server = undefined;
});

describe('request chat API authorization', () => {
  it('permits only the consumer and assigned provider to read or send request messages', async () => {
    const store = new DemoStore();
    const consumer = (await store.findUserById('demo-consumer'))!;
    const provider = (await store.findUserById('demo-user-greengrid'))!;
    const outsider = (await store.findUserById('demo-admin'))!;
    const request = await store.createRequest({
      consumer, providerId: 'demo-provider-greengrid', planId: 'demo-plan-greengrid-monthly',
      state: 'Enugu', city: 'Enugu', address: 'Demo request address',
    });
    const base = await startApi(store);
    const auth = (user: typeof consumer) => ({ Authorization: `Bearer ${signSession(user)}`, 'Content-Type': 'application/json' });

    const sent = await fetch(`${base}/requests/${request.id}/messages`, {
      method: 'POST', headers: auth(consumer), body: JSON.stringify({ body: 'Hello provider' }),
    });
    expect(sent.status).toBe(201);
    const message = (await sent.json() as { message: { senderId: string; body: string } }).message;
    expect(message).toMatchObject({ senderId: consumer.id, body: 'Hello provider' });

    const providerRead = await fetch(`${base}/requests/${request.id}/messages`, { headers: auth(provider) });
    expect(providerRead.status).toBe(200);
    expect((await providerRead.json() as { messages: unknown[] }).messages).toHaveLength(1);

    const outsiderRead = await fetch(`${base}/requests/${request.id}/messages`, { headers: auth(outsider) });
    expect(outsiderRead.status).toBe(403);
    const outsiderSend = await fetch(`${base}/requests/${request.id}/messages`, {
      method: 'POST', headers: auth(outsider), body: JSON.stringify({ body: 'Not allowed' }),
    });
    expect(outsiderSend.status).toBe(403);
    const invalid = await fetch(`${base}/requests/${request.id}/messages`, {
      method: 'POST', headers: auth(consumer), body: JSON.stringify({ body: '  ' }),
    });
    expect(invalid.status).toBe(400);
  });
});
