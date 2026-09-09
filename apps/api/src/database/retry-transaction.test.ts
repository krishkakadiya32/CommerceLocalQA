import { describe, expect, it, vi } from 'vitest';
import { retryTransaction } from './retry-transaction.js';
import { AppException } from '../common/app.exception.js';

describe('aborted serializable transaction retries', () => {
  it.each([
    { code: 'P2034' },
    { cause: { kind: 'TransactionWriteConflict', originalCode: '40001' } },
  ])('restarts the entire callback after a confirmed conflict', async (conflict) => {
    const transaction = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(conflict)
      .mockResolvedValue('committed');
    await expect(retryTransaction(transaction)).resolves.toBe('committed');
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it.each([
    { code: 'P2002' },
    new AppException(403, { code: 'FORBIDDEN', title: 'Denied', detail: 'Denied' }),
    new Error('connection lost'),
  ])('does not replay unrelated or ambiguous failures', async (failure) => {
    const transaction = vi.fn().mockRejectedValue(failure);
    await expect(retryTransaction(transaction)).rejects.toBe(failure);
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('bounds retries and returns a safe actionable error after repeated conflicts', async () => {
    const transaction = vi.fn().mockRejectedValue({ code: 'P2034' });
    const failure = await retryTransaction(transaction).catch((error: unknown) => error);
    expect(transaction).toHaveBeenCalledTimes(5);
    expect(failure).toBeInstanceOf(AppException);
    expect((failure as AppException).getStatus()).toBe(503);
    expect((failure as AppException).getResponse()).toMatchObject({ code: 'TRANSACTION_BUSY' });
  });
});
