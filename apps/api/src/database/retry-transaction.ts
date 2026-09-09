import { setTimeout } from 'node:timers/promises';
import { AppException } from '../common/app.exception.js';

function isAbortedConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  if ('code' in error && error.code === 'P2034') return true;
  // Prisma's PostgreSQL adapter can surface a commit-time serialization failure
  // directly instead of wrapping it in a PrismaClientKnownRequestError.
  if (!('cause' in error) || !error.cause || typeof error.cause !== 'object') return false;
  return (
    'kind' in error.cause &&
    error.cause.kind === 'TransactionWriteConflict' &&
    'originalCode' in error.cause &&
    error.cause.originalCode === '40001'
  );
}

/** Retry only a transaction that Prisma confirms was aborted. The callback must
 * contain database work only, including authorization and audit writes. */
export async function retryTransaction<T>(transaction: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await transaction();
    } catch (error) {
      if (!isAbortedConflict(error)) throw error;
      if (attempt === 4) {
        throw new AppException(503, {
          code: 'TRANSACTION_BUSY',
          title: 'Another update is in progress',
          detail: 'The change could not be saved because of concurrent updates. Please try again.',
        });
      }
      await setTimeout(10 * 2 ** attempt + Math.floor(Math.random() * 10));
    }
  }
}
