import { auth, db } from '../firebaseConfig';
import { doc, getDoc, setDoc } from 'firebase/firestore';

/**
 * Invite codes live in their own collection, keyed by the code itself:
 *   inviteCodes/{code} -> { childId, createdBy }
 *
 * Firestore rules only allow fetching a code by its exact value (no listing),
 * so codes can't be enumerated the way a query on `children` would allow.
 */

/** Resolves an invite code to a childId, or null if the code doesn't exist. */
export async function lookupInviteCode(code: string): Promise<string | null> {
    const snap = await getDoc(doc(db, 'inviteCodes', code));
    return snap.exists() ? (snap.data().childId as string) : null;
}

/** True if no child has registered this code yet. */
export async function isInviteCodeAvailable(code: string): Promise<boolean> {
    const snap = await getDoc(doc(db, 'inviteCodes', code));
    return !snap.exists();
}

/**
 * Registers the child's invite code if it isn't registered yet. Safe to call
 * repeatedly; used at startup to backfill codes for child profiles created
 * before the inviteCodes collection existed.
 */
export async function ensureInviteCodeRegistered(childId: string, code: string | null | undefined): Promise<void> {
    const uid = auth.currentUser?.uid;
    if (!uid || !code) return;
    const ref = doc(db, 'inviteCodes', code);
    const snap = await getDoc(ref);
    if (snap.exists()) return;
    await setDoc(ref, { childId, createdBy: uid });
}
