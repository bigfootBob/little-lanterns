/**
 * Storage layer for Little Lanterns.
 *
 * Screens talk to a `DataStore` instead of Firebase directly, so a family can
 * keep their data either in the Little Lanterns cloud (Firebase) or on their
 * own home server (PocketBase). A child profile lives in exactly one place;
 * switching copies the data across (see lib/data/copyData.ts).
 */

export type BackendKind = 'cloud' | 'server';

export type BackendConfig =
    | { kind: 'cloud' }
    | { kind: 'server'; url: string };

export type StoreUser = {
    id: string;
    email: string | null;
    /** Cloud: Google-verified email. Server: verified flag on the PocketBase account. */
    emailVerified: boolean;
    /** Cloud only: anonymous Firebase account (no sign-in yet). */
    isAnonymous: boolean;
};

export type ChildProfile = {
    id: string;
    name: string;
    inviteCode: string;
    caregivers: string[];
    /** Cloud only: this family's data was moved to their own server. */
    moved?: boolean;
};

export type JoinRequest = {
    /** The requester's user id (also the request's id). */
    userId: string;
    email: string | null;
    /** False when the server account's email hasn't been verified. */
    emailVerified: boolean;
};

export type EpisodeFields = {
    duration_seconds: number;
    notes: string;
    calmed_by: string | null;
    variant: string;
};

export type GILogFields = {
    type: number;
    notes?: string;
};

export type HealthNoteFields = {
    note: string;
};

export type RecordFieldsMap = {
    episodes: EpisodeFields;
    gi_logs: GILogFields;
    health_notes: HealthNoteFields;
};

export type CollectionName = keyof RecordFieldsMap;

export const RECORD_COLLECTIONS: CollectionName[] = ['episodes', 'gi_logs', 'health_notes'];

/** The data fields of each record type (what gets copied between backends). */
export const RECORD_FIELDS: { [C in CollectionName]: (keyof RecordFieldsMap[C])[] } = {
    episodes: ['duration_seconds', 'notes', 'calmed_by', 'variant'],
    gi_logs: ['type', 'notes'],
    health_notes: ['note'],
};

export type StoredRecord<C extends CollectionName> = RecordFieldsMap[C] & {
    id: string;
    childId: string;
    addedBy: string | null;
    /** Home server only: the author's name, stamped by the server. */
    addedByName?: string;
    /** Who first logged it, if someone else moved it here from another backend. */
    originalAuthor?: string;
    /** Null only while a cloud write is waiting for its server timestamp. */
    timestamp: Date | null;
    /** True while a home-server write is queued on the phone (not sent yet). */
    pending?: boolean;
};

export type Episode = StoredRecord<'episodes'>;
export type GILog = StoredRecord<'gi_logs'>;
export type HealthNote = StoredRecord<'health_notes'>;

export type SubscribeOptions = {
    /** Only records at or after this time. */
    since?: Date;
    order: 'asc' | 'desc';
};

export type RecordIds = Record<CollectionName, string[]>;

export type CopiedRecordInfo = { id: string; originalAuthor?: string };

export type Unsubscribe = () => void;

export interface DataStore {
    readonly kind: BackendKind;

    /** The signed-in user for this backend, or null. */
    currentUser(): StoreUser | null;

    // --- Child profiles -----------------------------------------------------
    /** The first child profile the current user is a caregiver of. */
    findMyChild(): Promise<ChildProfile | null>;
    /** A child the current user can see, or null (missing or not allowed). */
    getChild(childId: string): Promise<ChildProfile | null>;
    /** Creates a profile with the current user as the only caregiver. */
    createChild(name: string): Promise<ChildProfile>;
    /** Called when a profile is opened, e.g. to backfill its invite code. */
    onChildOpened(child: ChildProfile): Promise<void>;

    // --- Joining a family ---------------------------------------------------
    /** Resolves an invite code to a child id, or null if unknown. */
    lookupInviteCode(code: string): Promise<string | null>;
    /** Whether the current user may send join requests (needs a known email). */
    canRequestToJoin(): boolean;
    requestToJoin(childId: string): Promise<void>;
    subscribeJoinRequests(childId: string, onChange: (requests: JoinRequest[]) => void): Unsubscribe;
    approveJoinRequest(childId: string, userId: string): Promise<void>;
    denyJoinRequest(childId: string, userId: string): Promise<void>;

    // --- Records ------------------------------------------------------------
    addRecord<C extends CollectionName>(
        collection: C,
        childId: string,
        fields: RecordFieldsMap[C],
        /** Defaults to now (cloud: server time). Used when copying data. */
        timestamp?: Date,
        /** Copying only. Adding the same id twice leaves one record. */
        copied?: CopiedRecordInfo,
    ): Promise<void>;
    deleteRecord(collection: CollectionName, id: string): Promise<void>;
    subscribeRecords<C extends CollectionName>(
        collection: C,
        childId: string,
        options: SubscribeOptions,
        onChange: (records: StoredRecord<C>[]) => void,
        onError?: (error: unknown) => void,
    ): Unsubscribe;
    /**
     * Every record of a child, oldest first (copying, deleting). Always asks
     * the backend, never a cache. Undated records come first, timestamp null.
     */
    listAllRecords<C extends CollectionName>(collection: C, childId: string): Promise<StoredRecord<C>[]>;
    /** Deletes only these records of a child; ids that are already gone are skipped. */
    deleteRecords(childId: string, ids: RecordIds): Promise<void>;
    /** Deletes all of a child's records in every collection. */
    deleteAllRecords(childId: string): Promise<void>;

    /** Signs out of this backend. */
    signOut(): Promise<void>;
}
