import { ServerStore } from './serverStore';
import { offlineQueue } from './offlineQueue';
import { ChildProfile, CollectionName, DataStore, RECORD_COLLECTIONS, RECORD_FIELDS, RecordFieldsMap, StoredRecord } from './types';

export type CopyProgress = { done: number; total: number };

export type CopyResult = {
    newChild: ChildProfile;
    copied: number;
};

function fieldsOf<C extends CollectionName>(coll: C, record: StoredRecord<C>): RecordFieldsMap[C] {
    const out: Record<string, unknown> = {};
    for (const key of RECORD_FIELDS[coll] as string[]) {
        const value = (record as Record<string, unknown>)[key];
        if (value !== undefined) out[key] = value;
    }
    return out as RecordFieldsMap[C];
}

/**
 * Copies a child profile and all of its records to another backend.
 *
 * - The new profile has the current user as its only caregiver and a new
 *   invite code: other caregivers have accounts on the old backend, so they
 *   join again with the new code.
 * - Records keep their original times. They're attributed to the person
 *   copying (both backends' rules require `addedBy` to be the writer).
 * - Afterwards the record counts are compared. Nothing is deleted from the
 *   source; the caller offers that as a separate, optional step.
 */
export async function copyChildData(
    from: DataStore,
    to: DataStore,
    child: ChildProfile,
    onProgress: (p: CopyProgress) => void,
): Promise<CopyResult> {
    const records = {} as { [C in CollectionName]: StoredRecord<C>[] };
    for (const coll of RECORD_COLLECTIONS) {
        (records as Record<string, unknown>)[coll] = await from.listAllRecords(coll, child.id);
    }
    const total = RECORD_COLLECTIONS.reduce((n, c) => n + records[c].length, 0);
    let done = 0;
    onProgress({ done, total });

    const newChild = await to.createChild(child.name);

    try {
        for (const coll of RECORD_COLLECTIONS) {
            const list = records[coll] as StoredRecord<typeof coll>[];
            // Several at a time; a long history over a slow link still finishes.
            for (let i = 0; i < list.length; i += 8) {
                await Promise.all(list.slice(i, i + 8).map(r =>
                    to.addRecord(coll, newChild.id, fieldsOf(coll, r), r.timestamp ?? new Date())));
                done += Math.min(8, list.length - i);
                onProgress({ done, total });
            }
        }

        // A home server that dropped off mid-copy would have queued writes on
        // the phone instead of saving them. Treat that as a failed copy.
        if (to instanceof ServerStore) {
            await to.flushQueue();
            const stillQueued = (await offlineQueue.all()).filter(q => q.op === 'create' && q.body.child === newChild.id);
            if (stillQueued.length > 0) {
                throw new Error('The connection to your server dropped during the copy. Try again at home.');
            }
        }

        for (const coll of RECORD_COLLECTIONS) {
            const copied = (await to.listAllRecords(coll, newChild.id)).length;
            if (copied !== records[coll].length) {
                throw new Error(`Copy check failed for ${coll}: expected ${records[coll].length}, found ${copied}.`);
            }
        }
    } catch (e) {
        // Don't leave a half-copied history behind in the new place. (The
        // empty profile itself stays: neither backend lets clients delete one.)
        await to.deleteAllRecords(newChild.id).catch(err => console.warn('Cleanup after failed copy failed:', err));
        throw e;
    }

    return { newChild, copied: total };
}
