import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Writes to a home server that couldn't be sent (no Wi-Fi at home, Tailscale
 * off, server down). They're kept on the phone in order and sent when the
 * server is reachable again.
 *
 * An entry the server *rejects* (not a network failure) is never dropped
 * silently: it's marked `failed` and kept until the caregiver retries or
 * discards it from Preferences, because this is health data.
 */

export type QueuedWrite =
    | { op: 'create'; collection: string; id: string; body: Record<string, unknown>; failed?: string }
    | { op: 'delete'; collection: string; id: string; failed?: string };

const KEY = '@server_write_queue';
type Listener = () => void;

let cache: QueuedWrite[] | null = null;
let flushing: Promise<void> | null = null;
const listeners = new Set<Listener>();

async function load(): Promise<QueuedWrite[]> {
    if (cache) return cache;
    try {
        const raw = await AsyncStorage.getItem(KEY);
        cache = raw ? (JSON.parse(raw) as QueuedWrite[]) : [];
    } catch {
        cache = [];
    }
    return cache;
}

async function save(items: QueuedWrite[]): Promise<void> {
    cache = items;
    await AsyncStorage.setItem(KEY, JSON.stringify(items));
    listeners.forEach(l => l());
}

export const offlineQueue = {
    async all(): Promise<QueuedWrite[]> {
        return [...(await load())];
    },

    async enqueue(item: QueuedWrite): Promise<void> {
        await save([...(await load()), item]);
    },

    /** Removes a queued create (e.g. deleted before it was ever sent). Returns true if found. */
    async removeCreate(collection: string, id: string): Promise<boolean> {
        const items = await load();
        const next = items.filter(i => !(i.op === 'create' && i.collection === collection && i.id === id));
        if (next.length === items.length) return false;
        await save(next);
        return true;
    },

    /**
     * Sends queued writes in order. Stops at the first network failure (still
     * offline). A rejected write is marked failed and skipped.
     */
    async flush(send: (item: QueuedWrite) => Promise<'ok' | 'offline' | { rejected: string }>): Promise<void> {
        // One flush at a time, so two screens refreshing together can't send
        // the same entry twice.
        if (flushing) return flushing;
        flushing = (async () => {
            const items = await load();
            if (!items.some(i => !i.failed)) return;
            const outcome = new Map<QueuedWrite, QueuedWrite | null>(); // null = sent
            for (const item of items) {
                if (item.failed) continue;
                const result = await send(item);
                if (result === 'offline') break;
                outcome.set(item, result === 'ok' ? null : { ...item, failed: result.rejected });
            }
            // Only save (and notify listeners) when something changed; otherwise
            // listeners refresh, flush again while offline, and loop forever.
            if (outcome.size === 0) return;
            // Re-read so entries added or removed while sending aren't lost.
            const latest = await load();
            const next = latest
                .map(i => (outcome.has(i) ? outcome.get(i)! : i))
                .filter((i): i is QueuedWrite => i !== null);
            await save(next);
        })();
        try {
            await flushing;
        } finally {
            flushing = null;
        }
    },

    async failedCount(): Promise<number> {
        return (await load()).filter(i => i.failed).length;
    },

    async pendingCount(): Promise<number> {
        return (await load()).length;
    },

    /** Clears the failed flag so failed writes are tried again on the next flush. */
    async retryFailed(): Promise<void> {
        await save((await load()).map(({ failed: _failed, ...rest }) => rest as QueuedWrite));
    },

    async discardFailed(): Promise<void> {
        await save((await load()).filter(i => !i.failed));
    },

    async clear(): Promise<void> {
        await save([]);
    },

    subscribe(listener: Listener): () => void {
        listeners.add(listener);
        return () => { listeners.delete(listener); };
    },
};
