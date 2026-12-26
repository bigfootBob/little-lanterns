import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { retagSeizureVideos } from '../videoStorage';
import { FirebaseStore } from './firebaseStore';
import { offlineQueue } from './offlineQueue';
import {
    BackendKind, ChildProfile, CollectionName, DataStore, RECORD_COLLECTIONS, RECORD_FIELDS, RecordFieldsMap, RecordIds, StoredRecord,
} from './types';

export type CopyProgress = { done: number; total: number };

export type MoveResult = {
    newChild: ChildProfile;
    copied: number;
    /** Records with no date. They can't be copied, so they're never deleted either. */
    leftBehind: number;
    /** The copied source records, for removing them later (server -> cloud). */
    sourceIds: RecordIds;
    /**
     * Cloud -> server only. 'removed': the cloud copy is gone. 'pending': it
     * couldn't be removed yet and is retried when the app next starts.
     */
    cloudRemoval: 'removed' | 'pending' | 'not-applicable';
};

/** A problem the caregiver can act on; `key` is an i18n key. */
export class MoveError extends Error {
    constructor(readonly key: string, message: string) { super(message); }
}

type AnyRecord = StoredRecord<CollectionName>;
type Snapshot = { [C in CollectionName]: AnyRecord[] };

/** What to finish or undo if the app closes in the middle of a move. */
type MoveMarker = {
    phase: 'locked' | 'remove';
    cloudUserId: string;
    child: ChildProfile;
    newChildId: string;
    ids: RecordIds;
};
const MARKER_KEY = '@cloud_move';

async function readMarker(): Promise<MoveMarker | null> {
    const raw = await AsyncStorage.getItem(MARKER_KEY);
    return raw ? (JSON.parse(raw) as MoveMarker) : null;
}
const writeMarker = (m: MoveMarker) => AsyncStorage.setItem(MARKER_KEY, JSON.stringify(m));
const clearMarker = () => AsyncStorage.removeItem(MARKER_KEY);

function fieldsOf(coll: CollectionName, record: AnyRecord): RecordFieldsMap[CollectionName] {
    const out: Record<string, unknown> = {};
    for (const key of RECORD_FIELDS[coll] as string[]) {
        const value = (record as unknown as Record<string, unknown>)[key];
        if (value !== undefined) out[key] = value;
    }
    return out as unknown as RecordFieldsMap[CollectionName];
}

/** Same contents = same string. The backends store "empty" differently (missing, null, '' or 0). */
function contents(coll: CollectionName, record: AnyRecord): string {
    const f = fieldsOf(coll, record) as unknown as Record<string, unknown>;
    return JSON.stringify([record.timestamp?.getTime(), ...(RECORD_FIELDS[coll] as string[]).map(k => f[k] || '')]);
}

/**
 * The id a record gets in the new place, always the same for the same source
 * record. Trying again after a failure therefore can't create duplicates.
 */
async function targetId(newChildId: string, coll: string, sourceId: string): Promise<string> {
    const hex = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${newChildId}:${coll}:${sourceId}`);
    return hex.slice(0, 15);
}

async function snapshot(store: DataStore, childId: string): Promise<Snapshot> {
    const out = {} as Snapshot;
    for (const coll of RECORD_COLLECTIONS) out[coll] = (await store.listAllRecords(coll, childId)) as AnyRecord[];
    return out;
}

function idsOf(s: Snapshot): RecordIds {
    return Object.fromEntries(RECORD_COLLECTIONS.map(c => [c, s[c].filter(r => r.timestamp).map(r => r.id)])) as RecordIds;
}

/** A small server may ask us to slow down (HTTP 429); wait and try again. */
async function patiently(write: () => Promise<void>): Promise<void> {
    for (let attempt = 0; ; attempt++) {
        try { return await write(); } catch (e) {
            if ((e as { status?: number })?.status !== 429 || attempt >= 15) throw e;
            await new Promise(resolve => setTimeout(resolve, 2000));
        }
    }
}

/**
 * Moves a child's history to another backend.
 *
 * 1. Copy every record, then compare the contents of each one.
 * 2. From the cloud: lock the cloud profile so other caregivers can't add to
 *    it, pick up anything they added meanwhile, and compare again.
 * 3. `commit` switches the app over.
 * 4. From the cloud: remove exactly the records that were compared.
 *
 * Any failure before step 3 unlocks the cloud and leaves it as it was. If the
 * account already has a profile with the same name in the new place (e.g. made
 * on the household web page), the history is added to that one.
 */
export async function moveChildData(
    from: DataStore,
    to: DataStore,
    child: ChildProfile,
    onProgress: (p: CopyProgress) => void,
    commit: (newChild: ChildProfile) => Promise<void>,
): Promise<MoveResult> {
    if (from instanceof FirebaseStore && await readMarker()) {
        throw new MoveError('switchUnfinished', 'An earlier move has not finished');
    }
    const me = from.currentUser()?.id;
    let source = await snapshot(from, child.id);

    const existing = await to.findMyChild();
    const sameName = existing && existing.name.trim().toLowerCase() === child.name.trim().toLowerCase();
    const newChild = sameName ? existing : await to.createChild(child.name);

    const written = Object.fromEntries(RECORD_COLLECTIONS.map(c => [c, new Set<string>()])) as Record<CollectionName, Set<string>>;
    let done = 0;

    const copyAndCompare = async () => {
        const total = RECORD_COLLECTIONS.reduce((n, c) => n + source[c].filter(r => r.timestamp).length, 0);
        onProgress({ done, total });
        const expected = {} as Record<CollectionName, Map<string, string>>;
        for (const coll of RECORD_COLLECTIONS) {
            const dated = source[coll].filter(r => r.timestamp);
            const withIds = await Promise.all(dated.map(async r => ({ r, id: await targetId(newChild.id, coll, r.id) })));
            expected[coll] = new Map(withIds.map(({ r, id }) => [id, contents(coll, r)]));
            const todo = withIds.filter(({ id }) => !written[coll].has(id));
            // Several at a time; a long history over a slow link still finishes.
            for (let i = 0; i < todo.length; i += 8) {
                const group = todo.slice(i, i + 8);
                group.forEach(({ id }) => written[coll].add(id));
                await Promise.all(group.map(({ r, id }) => patiently(() => to.addRecord(
                    coll, newChild.id, fieldsOf(coll, r), r.timestamp!,
                    { id, originalAuthor: r.originalAuthor || (r.addedBy !== me ? r.addedByName || r.addedBy || undefined : undefined) },
                ))));
                done += group.length;
                onProgress({ done, total });
            }
        }
        for (const coll of RECORD_COLLECTIONS) {
            const found = new Map((await to.listAllRecords(coll, newChild.id) as AnyRecord[]).map(r => [r.id, r]));
            // Deleted at the source while we were copying: don't bring it back.
            const gone = [...written[coll]].filter(id => !expected[coll].has(id) && found.has(id));
            for (const id of gone) await to.deleteRecord(coll, id);
            for (const [id, want] of expected[coll]) {
                const got = found.get(id);
                if (!got || got.pending) throw new MoveError('switchConnectionLost', `A copied ${coll} record did not arrive`);
                if (contents(coll, got) !== want) throw new MoveError('switchMismatch', `A copied ${coll} record differs from the original`);
            }
        }
    };

    const undoCopy = async () => {
        // Not deleteRecord(): while offline that queues the deletes, and they'd
        // run during the next attempt and remove what it had just copied.
        for (const coll of RECORD_COLLECTIONS) {
            for (const id of written[coll]) await offlineQueue.removeCreate(coll, id);
        }
        await to.deleteRecords(newChild.id, Object.fromEntries(RECORD_COLLECTIONS.map(c => [c, [...written[c]]])) as RecordIds);
    };

    let marker: MoveMarker | null = null;
    try {
        await copyAndCompare();
        if (from instanceof FirebaseStore) {
            marker = { phase: 'locked', cloudUserId: me!, child, newChildId: newChild.id, ids: idsOf(source) };
            await writeMarker(marker);
            await from.setMoved(child.id, true);
            source = await snapshot(from, child.id);
            await copyAndCompare();
            marker = { ...marker, phase: 'remove', ids: idsOf(source) };
            await writeMarker(marker);
        }
        await commit(newChild);
    } catch (e) {
        if (marker && from instanceof FirebaseStore) {
            // If this fails too (offline), recoverMove() does it at the next start.
            await writeMarker({ ...marker, phase: 'locked' });
            await from.setMoved(child.id, false).then(clearMarker)
                .catch(err => console.warn('Unlocking the cloud profile failed; will retry:', err));
        }
        await undoCopy().catch(err => console.warn('Cleanup after failed copy failed:', err));
        throw e;
    }

    const sourceIds = idsOf(source);
    const copied = RECORD_COLLECTIONS.reduce((n, c) => n + sourceIds[c].length, 0);
    const leftBehind = RECORD_COLLECTIONS.reduce((n, c) => n + source[c].filter(r => !r.timestamp).length, 0);
    await retagSeizureVideos(child.id, newChild.id).catch(err => console.warn('Retagging videos failed; will retry:', err));

    let cloudRemoval: MoveResult['cloudRemoval'] = 'not-applicable';
    if (marker) {
        cloudRemoval = await recoverMove('server').then(() => 'removed' as const).catch(e => {
            console.warn('Removing the cloud copy failed; will retry:', e);
            return 'pending' as const;
        });
    }
    return { newChild, copied, leftBehind, sourceIds, cloudRemoval };
}

/**
 * Finishes or undoes an interrupted move. Call at startup, once the cloud
 * sign-in is known. Throws if it couldn't finish; the marker stays for next time.
 *
 * `activeKind` is where the app keeps data now. Cloud records are only ever
 * removed when the app really did switch to the server.
 */
export async function recoverMove(activeKind: BackendKind): Promise<void> {
    const marker = await readMarker();
    if (!marker) return;
    const cloud = new FirebaseStore();
    await cloud.ready();
    if (cloud.currentUser()?.id !== marker.cloudUserId) throw new Error('The cloud account used for the move is not signed in');

    if (marker.phase === 'remove' && activeKind === 'server') {
        await retagSeizureVideos(marker.child.id, marker.newChildId);
        await cloud.removeMovedChild(marker.child, marker.ids);
    } else {
        await cloud.setMoved(marker.child.id, false);
    }
    await clearMarker();
}
