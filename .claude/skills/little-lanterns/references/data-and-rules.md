# Data model and access rules

The same data model exists in two backends: **Firestore** (below) and a family's **PocketBase** home
server (`docs/self-hosted-server.md`, snake_case fields: `child`, `added_by`, `invite_code`,
`created_by`). Both must enforce the same guarantees. Change them together.

Data belongs to a **child profile**, not a user. Anyone whose uid is in the child's `caregivers` can
read and write that child's records.

## Collections

```
children/{childId}
  name         string, 1–100 chars (first name only)
  inviteCode   "LL-XXXXXXXX" (8 chars, alphabet without 0/O/1/I; very old profiles may have 4 chars)
  caregivers   uid[] (1–20)
  createdBy    uid        (immutable)
  createdAt    timestamp  (immutable)
  movedAt      timestamp  only while/after moving to a home server: no new records or join requests

children/{childId}/joinRequests/{uid}
  uid, requesterEmail (must be the requester's verified Google email), requestedAt (server time)

inviteCodes/{code}          code -> child, fetched by exact code only (never listed)
  childId, createdBy

episodes/{id}       childId, addedBy, duration_seconds, notes, calmed_by (CALM_CATEGORIES key),
                    variant ("LoF"), timestamp
gi_logs/{id}        childId, addedBy, type (1–7 Bristol), notes, timestamp
health_notes/{id}   childId, addedBy, note (free text or "Medication Given: <slot>"), timestamp
```

Legacy records (from before child profiles existed) have `userId` and no `childId`.
`migrateExistingData` stamps `childId` onto those **only**; it must never re-stamp records that already
belong to a child.

Composite indexes used (managed in the Firebase console, not in the repo): episodes childId+timestamp
ASC; gi_logs childId+timestamp ASC and DESC; health_notes childId+timestamp DESC.

## Sharing flow

1. Create: `children` doc with `caregivers: [uid]`, then `inviteCodes/{code}` (lib/inviteCodes.ts).
2. Join: requires Google sign-in (anonymous users have no email). Look up `inviteCodes/{code}` → getDoc
   the child → write `joinRequests/{uid}`. Knowing the code never grants access by itself.
3. An existing caregiver sees the request on the Tips tab and approves (`arrayUnion` into `caregivers`)
   or denies (deletes it).
4. Older profiles get their code registered in `inviteCodes` when a caregiver opens the app.

## What the rules guarantee (keep these true)

- Listing `children` is only allowed for queries limited to `caregivers array-contains <own uid>`.
  Firestore rules can't inspect query filters (`request.query` only has limit/offset/orderBy), so
  write list rules as conditions on `resource.data` that the query provably satisfies.
- Invite codes can't be listed. They can only be created by a caregiver of that child, and only if the
  code matches the child's `inviteCode`.
- Child updates may only change `caregivers`, `name` and `movedAt` (server time, or removed).
- Health records: create needs `addedBy == request.auth.uid`; update needs caregiver of **both** the old
  and the new `childId` and can't change `addedBy`; free text is capped at 5,000 chars.
- Legacy records: the author (`userId`) can read them, and may add `childId` + `addedBy` once, for a child
  they care for, changing nothing else.
- Everything else is denied by the catch-all match.

Anything that reads or writes data must work under these rules. If a feature seems to need a looser
rule, stop and discuss it with the user instead of relaxing it.

## Testing the rules

```
.claude/skills/little-lanterns/scripts/test-rules.sh
```

This starts the Firestore emulator under an offline `demo-lanterns` project (it never touches the real
project), runs `scripts/rules.test.cjs`, and exits non-zero on any failure. It needs the `firebase` CLI
(`npm i -g firebase-tools` or Homebrew), Java 21+, and `npm install` already run in the repo root.

When changing rules, add cases to `rules.test.cjs` with `expectAllowed` / `expectDenied`: always
include the attack the rule prevents, not just the happy path. The emulator can't create legacy
(`userId`-only) records without going through the rules, so the legacy migration *update* is untested.
Check it by hand if you change it.

## Testing a move between cloud and home server

`.claude/skills/little-lanterns/scripts/move-test/run.sh` runs the app's own `lib/data` code against the
Firebase emulators and a throwaway home server (needs Docker and the `lanterns-home` repo next to this
one). Run it after any change to `lib/data/` or the `movedAt` rules. The Node Firestore client
occasionally reports `RESOURCE_EXHAUSTED: Received message larger than max`; that's its gRPC connection
to the emulator, which phones don't use. Rerun it.

## Deploying

`firebase deploy --only firestore:rules`, only with the user's go-ahead, and **before** releasing the
app version that depends on it. Old app versions keep running against the new rules, so say what breaks
for them (e.g. invite-code joins on versions from before `inviteCodes`).
