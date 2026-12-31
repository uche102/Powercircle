// @vitest-environment node
import { Account, Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { describe, expect, it } from 'vitest';
import {
  buildPlanAnchorTransaction,
  createPlanCommitment,
  PLAN_ANCHOR_FEE_STROOPS,
  PLAN_DATA_KEY,
  verifyPlanCommitment,
} from './stellarPlanAnchor';

const plan = {
  appliances: [
    { name: 'LED bulb', watts: 10, hoursPerDay: 6, quantity: 3, backup: true },
    { name: 'Fan', watts: 75, hoursPerDay: 8, quantity: 1, backup: true },
  ],
  tariffNGN: 220,
};

describe('Stellar energy plan anchor', () => {
  it('creates a salted commitment that can be verified without exposing the plan on-chain', async () => {
    const commitment = await createPlanCommitment(plan);
    expect(commitment.commitment).toMatch(/^[0-9a-f]{64}$/);
    expect(commitment.salt).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifyPlanCommitment(plan, commitment)).toBe(true);
    expect(await verifyPlanCommitment({ ...plan, tariffNGN: 221 }, commitment)).toBe(false);
  });

  it('builds exactly one low-fee Manage Data operation and no payment operation', () => {
    const account = new Account(Keypair.random().publicKey(), '1');
    const tx = buildPlanAnchorTransaction(account, 'a'.repeat(64));
    const parsed = TransactionBuilder.fromXDR(tx.toXDR(), 'Test SDF Network ; September 2015');
    expect(parsed.fee).toBe(PLAN_ANCHOR_FEE_STROOPS);
    expect(parsed.operations).toHaveLength(1);
    expect(parsed.operations[0].type).toBe('manageData');
    const dataOperation = parsed.operations[0] as unknown as { name: string; value: Uint8Array };
    expect(dataOperation.name).toBe(PLAN_DATA_KEY);
    expect(Buffer.from(dataOperation.value).toString('utf8')).toBe('a'.repeat(64));
    expect(parsed.operations.some((operation) => operation.type === 'payment')).toBe(false);
  });
});
