import AsyncStorage from '@react-native-async-storage/async-storage';
import PocketBase, { AsyncAuthStore, ClientResponseError, RecordModel } from 'pocketbase';
import { AppState } from 'react-native';
import { generateInviteCode, generateRecordId } from './ids';
import { offlineQueue, QueuedWrite } from './offlineQueue';
import {
    ChildProfile, CollectionName, CopiedRecordInfo, DataStore, JoinRequest, RECORD_COLLECTIONS, RecordFieldsMap, RecordIds,
    StoredRecord, StoreUser, SubscribeOptions, Unsubscribe,
} from './types';

/**
 * A family's own home server running PocketBase. The collections and access
 * rules it must have are specified in docs/self-hosted-server.md; they mirror
 * firestore.rules.
 *
 * - Sign-in: email + password accounts on the server (`users` collection).
 * - Live updates: polling every POLL_MS while a screen is subscribed, plus an
 *   immediate refresh after this phone writes or when the app comes back to
 *   the foreground. (PocketBase realtime needs EventSource, which React
 *   Native doesn't have.)
 * - Offline: writes that can't reach the server go to the offline queue and
 *   show up in lists straight away, marked `pending`.
 */

const AUTH_KEY = '@pb_auth';
const CACHE_PREFIX = '@server_cache:';
const POLL_MS = 15_000;

/** Fields that are bookkeeping, not record data. */
const META_FIELDS = new Set(['id', 'collectionId', 'collectionName', 'created', 'updated', 'child', 'added_by', 'added_by_name', 'original_author', 'timestamp', 'expand']);

export function isNetworkError(e: unknown): boolean {
    return e instanceof ClientResponseError && e.status === 0 && !e.isAbort;
}

function isNotUnique(e: unknown): boolean {
    return e instanceof ClientResponseError && e.status === 400
        && JSON.stringify(e.response?.data ?? {}).includes('validation_not_unique');
}

function isNotFound(e: unknown): boolean {
    return e instanceof ClientResponseError && (e.status === 404 || e.status === 403);
}

/** Normalises what the user typed: trims, drops trailing slashes. */
export function normaliseServerUrl(input: string): string {
    return input.trim().replace(/\/+$/, '');
}

/**
 * Only HTTPS is allowed: iPhones block plain HTTP, and health data must not
 * cross the network unencrypted. (HTTP is allowed in development builds for
 * testing against a local server.)
 */
export function isAllowedServerUrl(url: string): boolean {
    return /^https:\/\/[^\s/]+/i.test(url) || (__DEV__ && /^http:\/\/[^\s/]+/i.test(url));
}

/** True if a PocketBase server answers at this address. */
export async function checkServer(url: string): Promise<boolean> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
        const res = await fetch(`${url}/api/health`, { signal: controller.signal });
        return res.ok;
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
}

function toChild(r: RecordModel): ChildProfile {
    return { id: r.id, name: r.name, inviteCode: r.invite_code, caregivers: r.caregivers ?? [] };
}

function toRecord<C extends CollectionName>(r: Record<string, any>, pending = false): StoredRecord<C> {
    const fields: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(r)) if (!META_FIELDS.has(k)) fields[k] = v;
    return {
        ...fields,
        id: r.id,
        childId: r.child,
        addedBy: r.added_by || null,
        ...(r.added_by_name ? { addedByName: r.added_by_name } : {}),
        ...(r.original_author ? { originalAuthor: r.original_author } : {}),
        timestamp: r.timestamp ? new Date(r.timestamp) : null,
        ...(pending ? { pending: true } : {}),
    } as StoredRecord<C>;
}

function sortByTime<T extends { timestamp: Date | null }>(records: T[], order: 'asc' | 'desc'): T[] {
    const t = (r: T) => r.timestamp?.getTime() ?? 0;
    return records.sort((a, b) => (order === 'asc' ? t(a) - t(b) : t(b) - t(a)));
}

/**
 * Calls `refresh` now, every POLL_MS, on foreground, and on local writes.
 * Never runs two refreshes at once; a trigger during a run queues one more.
 */
function poll(refresh: () => Promise<void>): Unsubscribe {
    let running = false;
    let again = false;
    const run = async () => {
        if (running) { again = true; return; }
        running = true;
        try {
            do { again = false; await refresh(); } while (again);
        } finally {
            running = false;
        }
    };
    run();
    const timer = setInterval(run, POLL_MS);
    const appState = AppState.addEventListener('change', s => { if (s === 'active') run(); });
    const queueSub = offlineQueue.subscribe(run);
    const localSub = localChanges.subscribe(run);
    return () => { clearInterval(timer); appState.remove(); queueSub(); localSub(); };
}

/** Notifies subscribers when this phone wrote something, so lists refresh at once. */
const localChanges = (() => {
    const listeners = new Set<() => void>();
    return {
        emit: () => listeners.forEach(l => l()),
        subscribe: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    };
})();

export class ServerStore implements DataStore {
    readonly kind = 'server' as const;
    readonly url: string;
    private readonly pb: PocketBase;

    private constructor(url: string, initialAuth: string | null) {
        this.url = url;
        const store = new AsyncAuthStore({
            save: async serialized => AsyncStorage.setItem(AUTH_KEY, serialized),
            clear: async () => AsyncStorage.removeItem(AUTH_KEY),
            initial: initialAuth ?? undefined,
        });
        this.pb = new PocketBase(url, store);
        // Polling and parallel screens make identical requests; don't cancel them.
        this.pb.autoCancellation(false);
    }

    /** Creates the store with any saved sign-in restored. */
    static async open(url: string): Promise<ServerStore> {
        const saved = await AsyncStorage.getItem(AUTH_KEY);
        return new ServerStore(normaliseServerUrl(url), saved);
    }

    // --- Accounts ------------------------------------------------------------

    async signIn(email: string, password: string): Promise<void> {
        await this.pb.collection('users').authWithPassword(email.trim(), password);
    }

    async createAccount(email: string, password: string): Promise<void> {
        await this.pb.collection('users').create({ email: email.trim(), password, passwordConfirm: password });
        await this.signIn(email, password);
    }

    /**
     * Renews the saved sign-in. Returns false if the server says it's no
     * longer valid (signed out). Offline counts as still signed in.
     */
    async refreshSignIn(): Promise<boolean> {
        if (!this.pb.authStore.isValid) return false;
        try {
            await this.pb.collection('users').authRefresh();
            return true;
        } catch (e) {
            if (isNetworkError(e)) return true;
            this.pb.authStore.clear();
            return false;
        }
    }

    currentUser(): StoreUser | null {
        const r = this.pb.authStore.record;
        if (!r || !this.pb.authStore.isValid) return null;
        return { id: r.id, email: r.email ?? null, emailVerified: !!r.verified, isAnonymous: false };
    }

    private uid(): string {
        const u = this.currentUser();
        if (!u) throw new Error('Not signed in');
        return u.id;
    }

    async signOut(): Promise<void> {
        // Unsent entries belong to this account; the caller warns first.
        await offlineQueue.clear();
        this.pb.authStore.clear();
    }

    // --- Child profiles -----------------------------------------------------

    async findMyChild(): Promise<ChildProfile | null> {
        const list = await this.pb.collection('children').getList(1, 1, {
            filter: this.pb.filter('caregivers.id ?= {:uid}', { uid: this.uid() }),
            sort: 'created',
        });
        return list.items[0] ? toChild(list.items[0]) : null;
    }

    async getChild(childId: string): Promise<ChildProfile | null> {
        try {
            return toChild(await this.pb.collection('children').getOne(childId));
        } catch (e) {
            if (isNotFound(e)) return null;
            throw e;
        }
    }

    async createChild(name: string): Promise<ChildProfile> {
        const uid = this.uid();
        let code = generateInviteCode();
        for (let i = 0; i < 5 && (await this.lookupInviteCode(code)) !== null; i++) {
            code = generateInviteCode();
        }
        const record = await this.pb.collection('children').create({
            name,
            invite_code: code,
            caregivers: [uid],
            created_by: uid,
        });
        // The invite code's record id IS the code, so it can be fetched by
        // exact value but never listed (see docs/self-hosted-server.md).
        await this.pb.collection('invite_codes').create({ id: code, child: record.id, created_by: uid });
        return toChild(record);
    }

    async onChildOpened(): Promise<void> {
        // Nothing to backfill on a home server.
    }

    // --- Joining a family ---------------------------------------------------

    async lookupInviteCode(code: string): Promise<string | null> {
        try {
            const r = await this.pb.collection('invite_codes').getOne(code);
            return r.child as string;
        } catch (e) {
            if (isNotFound(e)) return null;
            throw e;
        }
    }

    canRequestToJoin(): boolean {
        return !!this.currentUser()?.email;
    }

    async requestToJoin(childId: string): Promise<void> {
        const u = this.currentUser();
        if (!u?.email) throw new Error('Not signed in');
        try {
            await this.pb.collection('join_requests').create({
                child: childId,
                user: u.id,
                email: u.email,
                verified: u.emailVerified,
            });
        } catch (e) {
            // Asking again (unique on child + user) just means it's already pending.
            if (isNotUnique(e)) return;
            throw e;
        }
    }

    subscribeJoinRequests(childId: string, onChange: (requests: JoinRequest[]) => void): Unsubscribe {
        let active = true;
        const stop = poll(async () => {
            try {
                const items = await this.pb.collection('join_requests').getFullList({
                    filter: this.pb.filter('child = {:childId}', { childId }),
                    sort: 'created',
                });
                if (active) onChange(items.map(r => ({ userId: r.user, email: r.email ?? null, emailVerified: !!r.verified })));
            } catch (e) {
                if (!isNetworkError(e)) console.error('Join requests refresh failed:', e);
            }
        });
        return () => { active = false; stop(); };
    }

    async approveJoinRequest(childId: string, userId: string): Promise<void> {
        await this.pb.collection('children').update(childId, { 'caregivers+': userId });
        await this.denyJoinRequest(childId, userId);
        localChanges.emit();
    }

    async denyJoinRequest(childId: string, userId: string): Promise<void> {
        const r = await this.pb.collection('join_requests').getFirstListItem(
            this.pb.filter('child = {:childId} && user = {:userId}', { childId, userId }),
        );
        await this.pb.collection('join_requests').delete(r.id);
        localChanges.emit();
    }

    // --- Records ------------------------------------------------------------

    async addRecord<C extends CollectionName>(
        coll: C, childId: string, fields: RecordFieldsMap[C], timestamp?: Date, copied?: CopiedRecordInfo,
    ): Promise<void> {
        const body: Record<string, unknown> = {
            ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)),
            ...(copied?.originalAuthor ? { original_author: copied.originalAuthor } : {}),
            id: copied?.id ?? generateRecordId(),
            child: childId,
            added_by: this.uid(),
            timestamp: (timestamp ?? new Date()).toISOString(),
        };
        try {
            await this.pb.collection(coll).create(body);
            localChanges.emit();
        } catch (e) {
            // Copied before, in an attempt that was interrupted.
            if (copied && isNotUnique(e)) return;
            if (!isNetworkError(e)) throw e;
            await offlineQueue.enqueue({ op: 'create', collection: coll, id: body.id as string, body });
        }
    }

    async deleteRecord(coll: CollectionName, id: string): Promise<void> {
        // Deleting something that was never sent just removes it from the queue.
        if (await offlineQueue.removeCreate(coll, id)) return;
        try {
            await this.pb.collection(coll).delete(id);
            localChanges.emit();
        } catch (e) {
            if (isNotFound(e)) return;
            if (!isNetworkError(e)) throw e;
            await offlineQueue.enqueue({ op: 'delete', collection: coll, id });
        }
    }

    /** Sends any queued writes. Safe to call often. */
    async flushQueue(): Promise<void> {
        await offlineQueue.flush(item => this.sendQueued(item));
    }

    private async sendQueued(item: QueuedWrite): Promise<'ok' | 'offline' | { rejected: string }> {
        try {
            if (item.op === 'create') await this.pb.collection(item.collection).create(item.body);
            else await this.pb.collection(item.collection).delete(item.id);
            return 'ok';
        } catch (e) {
            if (isNetworkError(e)) return 'offline';
            // Already applied (e.g. sent before the app was closed): done.
            if (item.op === 'delete' && isNotFound(e)) return 'ok';
            if (item.op === 'create' && isNotUnique(e)) return 'ok';
            const status = e instanceof ClientResponseError ? e.status : 'unknown';
            console.error('Queued write rejected:', status, e);
            return { rejected: `Server rejected it (${status})` };
        }
    }

    private async fetchRecords<C extends CollectionName>(
        coll: C, childId: string, options: SubscribeOptions,
    ): Promise<StoredRecord<C>[]> {
        const filter = options.since
            ? this.pb.filter('child = {:childId} && timestamp >= {:since}', { childId, since: options.since })
            : this.pb.filter('child = {:childId}', { childId });
        const items = await this.pb.collection(coll).getFullList({
            filter,
            sort: options.order === 'asc' ? 'timestamp' : '-timestamp',
        });
        return items.map(r => toRecord<C>(r));
    }

    /** Adds queued creates and hides queued deletes for this list. */
    private async withQueued<C extends CollectionName>(
        coll: C, childId: string, records: StoredRecord<C>[], options: SubscribeOptions,
    ): Promise<StoredRecord<C>[]> {
        const queued = await offlineQueue.all();
        const deleted = new Set(queued.filter(q => q.op === 'delete' && q.collection === coll).map(q => q.id));
        const ids = new Set(records.map(r => r.id));
        const pending = queued
            .filter((q): q is Extract<QueuedWrite, { op: 'create' }> =>
                q.op === 'create' && q.collection === coll && q.body.child === childId && !ids.has(q.id))
            .map(q => toRecord<C>(q.body, true))
            .filter(r => !options.since || (r.timestamp && r.timestamp >= options.since));
        return sortByTime([...records.filter(r => !deleted.has(r.id)), ...pending], options.order);
    }

    subscribeRecords<C extends CollectionName>(
        coll: C,
        childId: string,
        options: SubscribeOptions,
        onChange: (records: StoredRecord<C>[]) => void,
        onError?: (error: unknown) => void,
    ): Unsubscribe {
        let active = true;
        // The last list from the server is kept on the phone so history is
        // still visible away from home.
        const cacheKey = `${CACHE_PREFIX}${coll}:${childId}:${options.since?.toISOString() ?? 'all'}:${options.order}`;
        let lastFromServer: StoredRecord<C>[] | null = null;

        const refresh = async () => {
            try {
                await this.flushQueue();
                lastFromServer = await this.fetchRecords(coll, childId, options);
                AsyncStorage.setItem(cacheKey, JSON.stringify(lastFromServer)).catch(() => {});
            } catch (e) {
                if (!isNetworkError(e)) { console.error(`${coll} refresh failed:`, e); onError?.(e); }
                if (!lastFromServer) {
                    const raw = await AsyncStorage.getItem(cacheKey).catch(() => null);
                    lastFromServer = raw
                        ? (JSON.parse(raw) as StoredRecord<C>[]).map(r => ({ ...r, timestamp: r.timestamp ? new Date(r.timestamp) : null }))
                        : [];
                }
            }
            if (active) onChange(await this.withQueued(coll, childId, lastFromServer ?? [], options));
        };

        const stop = poll(refresh);
        return () => { active = false; stop(); };
    }

    async listAllRecords<C extends CollectionName>(coll: C, childId: string): Promise<StoredRecord<C>[]> {
        await this.flushQueue();
        const options: SubscribeOptions = { order: 'asc' };
        return this.withQueued(coll, childId, await this.fetchRecords(coll, childId, options), options);
    }

    async deleteRecords(childId: string, ids: RecordIds): Promise<void> {
        for (const coll of RECORD_COLLECTIONS) {
            const present = new Set((await this.fetchRecords(coll, childId, { order: 'asc' })).map(r => r.id));
            const wanted = ids[coll].filter(id => present.has(id));
            for (let i = 0; i < wanted.length; i += 5) {
                await Promise.all(wanted.slice(i, i + 5).map(id => this.pb.collection(coll).delete(id)));
            }
        }
        localChanges.emit();
    }

    /**
     * How many entries this child has in the household page's own log types
     * (feeding, sleep, ...). The cloud has no place for those.
     */
    async countHouseholdEntries(childId: string): Promise<number> {
        try {
            const page = await this.pb.collection('entries').getList(1, 1, { filter: this.pb.filter('child = {:childId}', { childId }) });
            return page.totalItems;
        } catch (e) {
            if (isNotFound(e)) return 0; // a server from before log types existed
            throw e;
        }
    }

    async deleteAllRecords(childId: string): Promise<void> {
        for (const coll of RECORD_COLLECTIONS) {
            const items = await this.pb.collection(coll).getFullList({
                filter: this.pb.filter('child = {:childId}', { childId }),
                fields: 'id',
            });
            // A few at a time, so a long history doesn't flood a small server.
            for (let i = 0; i < items.length; i += 5) {
                await Promise.all(items.slice(i, i + 5).map(r => this.pb.collection(coll).delete(r.id)));
            }
        }
        // Drop anything still queued for this child.
        const queued = await offlineQueue.all();
        for (const q of queued) {
            if (q.op === 'create' && q.body.child === childId) await offlineQueue.removeCreate(q.collection, q.id);
        }
        localChanges.emit();
    }
}
