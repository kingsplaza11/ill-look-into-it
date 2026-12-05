import { store } from './store.js';

/** Manual decision: kept / dismissed ("not a promise") / open. Settles any "Looks done?" flag. */
export async function updateStatus(id, status, accountId, issueId) {
  if (!['kept', 'dismissed', 'open'].includes(status)) throw new Error('Invalid status');
  const promise = await store.getPromise(id);
  if (!promise || (issueId && promise.issueId !== issueId)) throw new Error('Promise not found');
  const { suggestedKept, ...rest } = promise;
  await store.savePromise({
    ...rest,
    status,
    keptAt: status === 'kept' ? new Date().toISOString() : undefined,
    keptHow: status === 'kept' ? 'manual' : undefined,
    updatedBy: accountId,
  });
}
