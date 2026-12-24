# Little Lanterns: to-do

Updated 2026-12-23. Items left from the December security work (branch `security-fixes`, commit `713a81f`).
Order within each section is the suggested order. Tick the box when done.

## Before the next app release

| Done | Item | Where | Details |
|---|---|---|---|
| ☐ | Decide: keep "joining needs Google sign-in"? | Decision | Anonymous users have no email, so the approving caregiver would see nobody. Keeping it is safer; dropping it means approvals are blind again. |
| ☐ | Make a new development build | EAS / `npx expo run:ios` | Needed for the new native modules `expo-camera` and `expo-crypto`. |
| ☐ | Test on a phone | Device | Record and share a video; create a profile; join with an invite code (Google account) and approve it; delete all data; CSV export; logout then check videos don't show for another profile. |
| ☐ | Check no old records are missing a `childId` | Firebase console | Records from before child profiles only have `userId`. The migration path couldn't be tested in the emulator. |
| ☐ | Deploy the Firestore rules | `firebase deploy --only firestore:rules` | Must happen **before** the app release. Old app versions lose invite-code joins until they update. |
| ☐ | Redeploy the Cloud Functions | `backend/functions` | Picks up the patched dependencies (4 critical issues fixed). |
| ☐ | Merge `security-fixes` into `main` | GitHub PR | https://github.com/bigfootBob/little-lanterns/pull/new/security-fixes |

## Firebase / Google Cloud console

| Done | Item | Where | Details |
|---|---|---|---|
| ☐ | Restrict the Firebase API keys | Google Cloud console → Credentials | Two keys are in git history. Limit each to the app's bundle ID / package and the Firebase APIs it uses. Delete the old one if it's unused. |
| ☐ | Turn on App Check | Firebase console | Stops scripted abuse with the API key (fake accounts, spam join requests). Needs an app update too. |

## App work

| Done | Item | Where | Details |
|---|---|---|---|
| ☐ | In-app account deletion | App + Firebase | Apple requires it for apps with sign-in (guideline 5.1.1(v)). "Delete all data" doesn't remove the account, child profile, invite code or local videos. |
| ☐ | Translate the new strings | `app/i18n.ts` | Recording, videos and `genericError` keys exist in English only; add de, it, es, da, uk. |
| ☐ | Let caregivers make a new invite code | App + rules | Profiles from before July 2026 may still have 4-character codes. |
| ☐ | Remove or review the re-engagement function | `backend/functions` | It reads a `users` collection the app never writes, so it does nothing. Push nudges from a health app need a privacy review. |
| ☐ | Expo SDK 58 upgrade (+ firebase 13, expo-router 58) | `package.json` | Clears most of the remaining 33 app audit warnings (no criticals). Needs a full test pass. |
| ☐ | firebase-admin 14 | `backend/functions` | Clears the remaining 10 moderate backend warnings. Breaking change. |
| ☐ | Keep secrets out of `eas.json` | Repo | It's tracked even though `.gitignore` lists it. Use EAS secrets for anything sensitive. |

## Home server (self-hosted plan)

| Done | Item | Where | Details |
|---|---|---|---|
| ☐ | Switch the server clone to `security-fixes` | Server: `~/workspace/little-lanterns` | `git fetch origin && git switch security-fixes && npm install` |
| ☐ | Rebuild `self-hosted` on top of `security-fixes` | Server | It started from `main`, so it lacks the new rules and the recording feature. Recreate or rebase it. |
| ☐ | Install the Firebase CLI and Java 21+ | Server | Needed for `.claude/skills/little-lanterns/scripts/test-rules.sh`. |
| ☐ | Copy the personal Claude rules file to the server | Server: `~/.claude/CLAUDE.md` | So Claude there also uses one table row per item. |
| ☐ | Decide: save to both cloud and home server, or either one? | Decision | Both means two-way sync and conflict handling; either-or plus an offline queue is much simpler. |
| ☐ | Decide how families work across backends | Decision | A caregiver on the cloud can't join a child stored on the home server. Sign-in and invites must be part of `DataStore`. |
| ☐ | Give the Frigate bridge its own narrow account | PocketBase | It should only create *suggested* entries, never read health data. |
