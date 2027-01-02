// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createPlanProofDocument } from './planProofDocument';

describe('private plan proof document', () => {
  it('creates a Word-compatible DOCX document, not JSON', async () => {
    const blob = await createPlanProofDocument({
      commitment: 'a'.repeat(64),
      salt: 'b'.repeat(64),
      createdAt: '2026-12-31T20:23:17.000Z',
      transactionHash: 'c'.repeat(64),
      address: 'GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTUVWXYZ2345',
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    expect(Array.from(bytes.slice(0, 2))).toEqual([0x50, 0x4b]);
    expect(blob.size).toBeGreaterThan(1000);
  });
});
