import * as Crypto from 'expo-crypto';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/**
 * Invite code like "LL-7K3MX9QP": 8 characters from a 32-character alphabet
 * (no 0/O/1/I), ~1.1 trillion combinations, from a cryptographically secure
 * source. 32 divides 256 evenly, so `byte % 32` has no modulo bias.
 */
export function generateInviteCode(): string {
    const bytes = Crypto.getRandomBytes(8);
    let code = 'LL-';
    for (let i = 0; i < 8; i++) code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    return code;
}

export const INVITE_CODE_PATTERN = /^LL-[A-Z2-9]{8}$/;

/**
 * A PocketBase-style record id (15 chars, a–z0–9), generated on the phone so
 * entries saved offline already have their final id.
 * Rejection sampling avoids modulo bias (36 doesn't divide 256).
 */
export function generateRecordId(): string {
    let id = '';
    while (id.length < 15) {
        for (const b of Crypto.getRandomBytes(32)) {
            if (b < 252 && id.length < 15) id += ID_ALPHABET[b % 36];
        }
    }
    return id;
}
