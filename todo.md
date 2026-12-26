# Little Lanterns: to-do

Updated 2026-12-23. Items from the December security work (`security-fixes`) and the home-server option (`storage-options`).
Order within each section is the suggested order. Tick the box when done.

## Before the next app release

| Done | Item | Where | Details |
|---|---|---|---|
| ☐ | Decide: keep "joining needs Google sign-in"? | Decision | Anonymous users have no email, so the approving caregiver would see nobody. Keeping it is safer; dropping it means approvals are blind again. |
| ☐ | Make a new development build | EAS / `npx expo run:ios` | Needed for the new native modules `expo-camera` and `expo-crypto`. |
| ☐ | Test on a phone | Device | Record and share a video; create a profile; join with an invite code (Google account) and approve it; delete all data; CSV export; logout then check videos don't show for another profile. |
| ☐ | Check no old records are missing a `childId` | Firebase console | Records from before child profiles only have `userId`. The migration path couldn't be tested in the emulator. |
| ☑ | Deploy the Firestore rules | `firebase deploy --only firestore:rules` | Must happen **before** the app release. Old app versions lose invite-code joins until they update. |
| ☐ | Redeploy the Cloud Functions | `backend/functions` | Picks up the patched dependencies (4 critical issues fixed). |
| ☐ | Merge `security-fixes` into `main` | GitHub PR | https://github.com/bigfootBob/little-lanterns/pull/new/security-fixes |

## Firebase / Google Cloud console

| Done | Item | Where | Details |
|---|---|---|---|
| ☐ | Restrict the Firebase API keys | Google Cloud console → Credentials | Two keys are in git history. Delete any that's unused. For the live one, set **API restrictions** only (Identity Toolkit, Token Service, Cloud Firestore), then test sign-in and saving. Don't restrict it by bundle ID / package: the Firebase JS SDK doesn't send those, so sign-in would likely break. |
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
| ☑ | Build the PocketBase server to the spec | `~/workspace/lanterns-home` | Separate repo: server, access tests, backups, household web page. |
| ☑ | Run the 27 server rule tests | `lanterns-home/tests/run.sh` | All pass, plus extra cases. |
| ☑ | Add the HTTPS address for phones | Nginx Proxy Manager | Steps in the `lanterns-home` README. |
| ☑ | Schedule the off-drive backup | Server: cron | `lanterns-home/scripts/backup.sh`. Must be running **before** real data is moved. |
| ☑ | Deploy the updated Firestore rules | `firebase deploy --only firestore:rules` | Moving off the cloud fails (safely) until this is done. |
| ☐ | Show the household log types in the app | App | Feeding, diaper, sleep, growth and custom types are only on the web page for now. |
| ☐ | Test the app against the server | Phone + server | Setup with "My own server"; create/join/approve; add entries at home and away (Tailscale off) and check they send later; switch cloud → server and back; logout with unsent entries. |
| ☐ | Translate the new setup / Preferences strings | `app/i18n.ts` | ~50 new English keys (storage*, server*, pref*, switch*); add de, it, es, da, uk. |
| ☐ | Decide: live updates over realtime instead of polling | App + server | The app polls every 15 s. PocketBase realtime would need an EventSource polyfill (`react-native-sse`). |
| ☐ | Install the Firebase CLI and Java 21+ | Server | Needed for `.claude/skills/little-lanterns/scripts/test-rules.sh`. |
| ☐ | Copy the personal Claude rules file to the server | Server: `~/.claude/CLAUDE.md` | So Claude there also uses one table row per item. |
| ☐ | Give the Frigate bridge its own narrow account | PocketBase | It should only create *suggested* entries, never read health data. |
