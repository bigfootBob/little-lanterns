import { signInAnonymously, signOut as firebaseSignOut } from 'firebase/auth';
import {
    addDoc, arrayUnion, collection, deleteDoc, deleteField, doc, DocumentData, DocumentReference, getDoc, getDocs, getDocsFromServer,
    onSnapshot, orderBy, query, QueryConstraint, serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../../firebaseConfig';
import { generateInviteCode } from './ids';
import {
    ChildProfile, CollectionName, CopiedRecordInfo, DataStore, JoinRequest, RECORD_COLLECTIONS, RecordFieldsMap, RecordIds,
    StoredRecord, StoreUser, SubscribeOptions, Unsubscribe,
} from './types';

/** Firestore rejects `undefined` field values, so drop them. */
function clean<T extends object>(fields: T): Partial<T> {
    return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function toChild(id: string, data: DocumentData): ChildProfile {
    return { id, name: data.name, inviteCode: data.inviteCode, caregivers: data.caregivers ?? [], ...(data.movedAt ? { moved: true } : {}) };
}

function toRecord<C extends CollectionName>(id: string, data: DocumentData): StoredRecord<C> {
    const ts = data.timestamp;
    return {
        ...data,
        id,
        childId: data.childId,
        addedBy: data.addedBy ?? null,
        timestamp: ts instanceof Timestamp ? ts.toDate() : null,
    } as StoredRecord<C>;
}

/**
 * The Little Lanterns cloud: Firebase Auth (anonymous or Google) + Firestore.
 * Access control lives in firestore.rules; every write here must satisfy it.
 */
export class FirebaseStore implements DataStore {
    readonly kind = 'cloud' as const;

    currentUser(): StoreUser | null {
        const u = auth.currentUser;
        if (!u) return null;
        return { id: u.uid, email: u.email, emailVerified: u.emailVerified, isAnonymous: u.isAnonymous };
    }

    private uid(): string {
        const uid = auth.currentUser?.uid;
        if (!uid) throw new Error('Not signed in');
        return uid;
    }

    // --- Child profiles -----------------------------------------------------

    async findMyChild(): Promise<ChildProfile | null> {
        const q = query(collection(db, 'children'), where('caregivers', 'array-contains', this.uid()));
        const result = await getDocs(q);
        const open = result.docs.map(d => toChild(d.id, d.data())).find(c => !c.moved);
        return open ?? null;
    }

    async getChild(childId: string): Promise<ChildProfile | null> {
        const snap = await getDoc(doc(db, 'children', childId));
        return snap.exists() ? toChild(snap.id, snap.data()) : null;
    }

    async createChild(name: string): Promise<ChildProfile> {
        const uid = this.uid();
        // Pick a code nobody has registered (the rules won't let us overwrite one).
        let code = generateInviteCode();
        for (let i = 0; i < 5 && (await this.lookupInviteCode(code)) !== null; i++) {
            code = generateInviteCode();
        }
        const ref = await addDoc(collection(db, 'children'), {
            name,
            inviteCode: code,
            caregivers: [uid],
            createdBy: uid,
            createdAt: serverTimestamp(),
        });
        const child: ChildProfile = { id: ref.id, name, inviteCode: code, caregivers: [uid] };
        await this.registerInviteCode(child);
        await this.migrateLegacyRecords(ref.id);
        return child;
    }

    async onChildOpened(child: ChildProfile): Promise<void> {
        // Profiles created before the inviteCodes collection existed get their
        // code registered the first time a caregiver opens them.
        await this.registerInviteCode(child);
    }

    private async registerInviteCode(child: ChildProfile): Promise<void> {
        if (!child.inviteCode) return;
        const ref = doc(db, 'inviteCodes', child.inviteCode);
        if ((await getDoc(ref)).exists()) return;
        await setDoc(ref, { childId: child.id, createdBy: this.uid() });
    }

    /**
     * Records from before child profiles existed only have `userId`. Stamp
     * the new child's id onto those, and never touch records that already
     * belong to a child.
     */
    private async migrateLegacyRecords(childId: string): Promise<void> {
        const uid = this.uid();
        for (const coll of RECORD_COLLECTIONS) {
            try {
                const snap = await getDocs(query(collection(db, coll), where('userId', '==', uid)));
                await Promise.all(snap.docs
                    .filter(d => !d.data().childId)
                    .map(d => updateDoc(d.ref, { childId, addedBy: uid })));
            } catch (e) {
                console.error(`Legacy migration failed for ${coll}:`, e);
            }
        }
    }

    // --- Joining a family ---------------------------------------------------

    async lookupInviteCode(code: string): Promise<string | null> {
        const snap = await getDoc(doc(db, 'inviteCodes', code));
        return snap.exists() ? (snap.data().childId as string) : null;
    }

    canRequestToJoin(): boolean {
        // The approving caregiver sees the requester's verified Google email.
        const u = auth.currentUser;
        return !!u?.email && u.emailVerified;
    }

    async requestToJoin(childId: string): Promise<void> {
        const u = auth.currentUser;
        if (!u?.email) throw new Error('A verified email is required to join');
        await setDoc(doc(db, 'children', childId, 'joinRequests', u.uid), {
            uid: u.uid,
            requesterEmail: u.email,
            requestedAt: serverTimestamp(),
        });
    }

    subscribeJoinRequests(childId: string, onChange: (requests: JoinRequest[]) => void): Unsubscribe {
        const q = query(collection(db, 'children', childId, 'joinRequests'), orderBy('requestedAt', 'asc'));
        return onSnapshot(
            q,
            snapshot => onChange(snapshot.docs.map(d => ({
                userId: d.id,
                email: (d.data().requesterEmail as string | null) ?? null,
                emailVerified: true, // the rules only accept verified Google emails
            }))),
            error => console.error('Join requests listener failed:', error),
        );
    }

    async approveJoinRequest(childId: string, userId: string): Promise<void> {
        await updateDoc(doc(db, 'children', childId), { caregivers: arrayUnion(userId) });
        await deleteDoc(doc(db, 'children', childId, 'joinRequests', userId));
    }

    async denyJoinRequest(childId: string, userId: string): Promise<void> {
        await deleteDoc(doc(db, 'children', childId, 'joinRequests', userId));
    }

    // --- Records ------------------------------------------------------------

    async addRecord<C extends CollectionName>(
        coll: C, childId: string, fields: RecordFieldsMap[C], timestamp?: Date, copied?: CopiedRecordInfo,
    ): Promise<void> {
        const ref = copied ? doc(db, coll, copied.id) : doc(collection(db, coll));
        await setDoc(ref, {
            ...clean(fields),
            ...(copied?.originalAuthor ? { originalAuthor: copied.originalAuthor } : {}),
            childId,
            addedBy: this.uid(),
            timestamp: timestamp ? Timestamp.fromDate(timestamp) : serverTimestamp(),
        });
    }

    async deleteRecord(coll: CollectionName, id: string): Promise<void> {
        await deleteDoc(doc(db, coll, id));
    }

    subscribeRecords<C extends CollectionName>(
        coll: C,
        childId: string,
        options: SubscribeOptions,
        onChange: (records: StoredRecord<C>[]) => void,
        onError?: (error: unknown) => void,
    ): Unsubscribe {
        const constraints: QueryConstraint[] = [where('childId', '==', childId)];
        if (options.since) constraints.push(where('timestamp', '>=', Timestamp.fromDate(options.since)));
        constraints.push(orderBy('timestamp', options.order));
        return onSnapshot(
            query(collection(db, coll), ...constraints),
            // 'estimate' fills in a just-written serverTimestamp with local time
            // instead of null, so new entries show up immediately.
            snapshot => onChange(snapshot.docs.map(d => toRecord<C>(d.id, d.data({ serverTimestamps: 'estimate' })))),
            error => { console.error(`${coll} listener failed:`, error); onError?.(error); },
        );
    }

    async listAllRecords<C extends CollectionName>(coll: C, childId: string): Promise<StoredRecord<C>[]> {
        // Not orderBy('timestamp'): Firestore silently leaves out records that
        // have no timestamp, and a move must know about every record.
        const snap = await getDocsFromServer(query(collection(db, coll), where('childId', '==', childId)));
        return snap.docs.map(d => toRecord<C>(d.id, d.data()))
            .sort((a, b) => (a.timestamp?.getTime() ?? 0) - (b.timestamp?.getTime() ?? 0));
    }

    async deleteAllRecords(childId: string): Promise<void> {
        // Firestore batches are capped at 500 writes, so delete in chunks;
        // otherwise a long history fails and leaves everything in place.
        const refs: DocumentReference[] = [];
        for (const coll of RECORD_COLLECTIONS) {
            const snap = await getDocs(query(collection(db, coll), where('childId', '==', childId)));
            snap.forEach(d => refs.push(d.ref));
        }
        await this.deleteRefs(refs);
    }

    async deleteRecords(childId: string, ids: RecordIds): Promise<void> {
        const refs: DocumentReference[] = [];
        for (const coll of RECORD_COLLECTIONS) {
            const wanted = new Set(ids[coll]);
            const snap = await getDocsFromServer(query(collection(db, coll), where('childId', '==', childId)));
            snap.forEach(d => { if (wanted.has(d.id)) refs.push(d.ref); });
        }
        await this.deleteRefs(refs);
    }

    // --- Moving to a home server --------------------------------------------

    /** Waits until a saved sign-in has been restored. */
    async ready(): Promise<void> {
        await auth.authStateReady();
    }

    /** Locks (or unlocks) a profile: while locked, the rules refuse new records and join requests. */
    async setMoved(childId: string, moved: boolean): Promise<void> {
        await updateDoc(doc(db, 'children', childId), { movedAt: moved ? serverTimestamp() : deleteField() });
    }

    /**
     * Removes the moved records, pending join requests, invite code and the
     * child's name. The nameless profile stays, so other caregivers' phones
     * can tell them the family has moved.
     */
    async removeMovedChild(child: ChildProfile, ids: RecordIds): Promise<void> {
        await this.deleteRecords(child.id, ids);
        const requests = await getDocsFromServer(collection(db, 'children', child.id, 'joinRequests'));
        await this.deleteRefs(requests.docs.map(d => d.ref));
        if (child.inviteCode) {
            const code = doc(db, 'inviteCodes', child.inviteCode);
            if ((await getDoc(code)).exists()) await deleteDoc(code);
        }
        await updateDoc(doc(db, 'children', child.id), { name: 'Moved' });
    }

    private async deleteRefs(refs: DocumentReference[]): Promise<void> {
        for (let i = 0; i < refs.length; i += 450) {
            const batch = writeBatch(db);
            refs.slice(i, i + 450).forEach(ref => batch.delete(ref));
            await batch.commit();
        }
    }

    async signOut(): Promise<void> {
        // The cloud always has a user: drop back to a fresh anonymous account.
        await firebaseSignOut(auth);
        await signInAnonymously(auth);
    }

    /** Signs in anonymously if nobody is signed in yet. */
    async ensureSignedIn(): Promise<void> {
        if (!auth.currentUser) await signInAnonymously(auth);
    }
}
