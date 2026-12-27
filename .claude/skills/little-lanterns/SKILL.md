---
name: little-lanterns
description: How the Little Lanterns app is built and the rules for changing it. Use for any work in this repo: features, bug fixes, refactors (e.g. the DataStore / self-hosted server work), Firestore rules, the household web page (`lanterns-home`), security or accessibility reviews, releases. Covers app structure, the Firestore data model and sharing rules, project conventions, and a script that tests firestore.rules in the local emulator.
---

# Little Lanterns

An Expo / React Native app for families caring for a child with SCN2A. Caregivers log seizure
episodes ("storms"), GI logs (Bristol scale) and health/medication notes, and review them as
charts and a CSV for the child's healthcare team. Several caregivers share one child's data.

**This is health data about a child.** Treat privacy and correctness as the top priority: never log
or display data beyond what the feature needs, never upload what's meant to stay on the device, and
never weaken the Firestore rules to make something work.

## Read the reference you need

| Task | Read |
|---|---|
| Finding where something lives, app startup, auth, navigation, Firebase calls | [references/architecture.md](references/architecture.md) |
| Anything touching data, sharing/joining, `firestore.rules`, or the home server | [references/data-and-rules.md](references/data-and-rules.md) and `docs/self-hosted-server.md` |
| The household web page: how it behaves, how to change, test and update it | [references/household-page.md](references/household-page.md) |
| Writing or reviewing UI or app code (i18n, accessibility, errors, local files) | [references/conventions.md](references/conventions.md) |

## Must-do checks

- **After any change:** run `npx tsc --noEmit` and `npx expo lint`. Lint must have 0 errors; a few
  warnings already exist.
- **After any change to `firestore.rules`:** run `.claude/skills/little-lanterns/scripts/test-rules.sh`
  and add a case for the new behaviour, both allow *and* deny. See data-and-rules.md.
- **Rules deploy before the app ships:** `firebase deploy --only firestore:rules` must run before the
  matching app build is released. Never deploy rules without the user's go-ahead.
- **New native module** (e.g. `expo-camera`, `expo-crypto`): tell the user a new development build is needed.
- Install packages with `npx expo install <pkg>` so versions match the Expo SDK (currently 54).
  Never run `npm audit fix --force`: it installs breaking Expo / React Native versions.
- Never commit `google-services.json`, `.env*`, keystores or service-account keys (they're in `.gitignore`).

## Current branches and plans (check `git branch -vv`; this may be out of date)

- `security-fixes`: the 2026-12 security work (new rules, `inviteCodes`, recording feature). Not yet
  merged into `main`; the rules are not yet deployed.
- `storage-options` (from `security-fixes`): the `DataStore` layer, the "My own server" (PocketBase)
  option in setup and Preferences, the offline queue, and copying data between backends. The app side
  is built; the PocketBase server is built by the session on the user's home server to match
  `docs/self-hosted-server.md`, which lists 27 rule tests it must pass.
- Still planned: care log (feeds, diapers, sleep, growth, meds given-by-whom), Frigate camera events
  as *suggested* entries, a fall/slump alert. New data must go through `DataStore` in both backends.
- An older `self-hosted` branch exists only on the home server (started from `main`); prefer
  `storage-options`.
- The security history is in `Little-Lanterns-Security-Accessibility-Scan.md` (repo root), including
  open items that need the Firebase console.
