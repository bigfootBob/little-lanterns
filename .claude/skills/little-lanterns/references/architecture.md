# Architecture

## Stack

- Expo SDK 54, React Native 0.81 (new architecture), React 19, TypeScript, React Compiler enabled
- expo-router (file-based routes, typed routes), NativeWind / Tailwind 3 for styling
- Two storage backends behind one `DataStore` interface (`lib/data/`), chosen per family in setup and
  changeable in Preferences:
  - **Cloud**: Firebase JS SDK 12, Auth (anonymous + Google) and Firestore. No Storage, no Functions called from the app
  - **Home server**: PocketBase JS SDK (`pocketbase`), email + password accounts. Spec: `docs/self-hosted-server.md`
- `@react-native-google-signin/google-signin` for native Google sign-in
- EAS for builds (`eas.json`, project ID in `app.config.js`); `ios/` and `android/` are **generated** by
  prebuild and gitignored. Change native settings in `app.config.js` / config plugins, not in those folders

## Layout

```
app/
  _layout.tsx          Root: fonts, splash, auth + child-profile lookup, ChildContext provider,
                       redirect to /child-setup if no child. GoogleSignin.configure() lives here.
  child-setup.tsx      Step 1: choose cloud or own server (server: ServerConnectForm). Step 2: Google
                       sign-in (cloud), create a child profile, join with an invite code, wait for approval.
  preferences.tsx      Where data is kept; move it (copy → verify counts → switch → optionally delete
                       the old copy); offline-queue status (retry / discard rejected entries).
  i18n.ts              All UI strings (en, de, it, es, da, uk). English fallback enabled.
  modal.tsx            Template leftover.
  (tabs)/
    _layout.tsx        Tab bar, footer Login/Logout, privacy modal (AsyncStorage '@privacy_acknowledged').
    index.tsx          Tracker: storm timer (with negative start offset), calm factors, notes, save
                       episode; "Record Video" opens SeizureRecorder while a storm is active.
    gi-log.tsx         Bristol 1–7 GI log + history.
    daily-health.tsx   Medication schedule (device-local in AsyncStorage) + health notes (Firestore).
    review.tsx         Charts (react-native-gifted-charts), CSV export, local seizure videos list.
    tips.tsx           Invite code sharing, pending join requests (approve/deny), Google backup/link,
                       clear all data, dev-only "Seed Sample Data" (__DEV__).
components/            StatusModal, ConfirmModal (use these for feedback), SeizureRecorder,
                       ServerConnectForm (server address + email/password), themed bits.
hooks/use-child.tsx    ChildContext: { childId, childName, inviteCode, setChild(profile), clearChild }.
hooks/use-store.tsx    StoreContext: { store, config, setBackend }. Screens get the active DataStore here.
lib/data/
  types.ts             DataStore interface, record types (timestamps are JS Dates), BackendConfig.
  firebaseStore.ts     Cloud implementation (all Firestore access, invite-code backfill, legacy migration).
  serverStore.ts       PocketBase implementation: polling every 15 s, offline queue, HTTPS-only URLs.
  offlineQueue.ts      Unsent home-server writes (AsyncStorage); rejected writes kept as `failed`.
  copyData.ts          Copies a child + all records between backends, verifies counts, cleans up on failure.
  backend.ts           Saved backend choice ('@storage_backend') and cached child profile for offline start.
  ids.ts               Invite codes and client-side record ids (expo-crypto).
lib/
  videoStorage.ts      Local-only seizure videos: files in documentDirectory/seizure-videos/, index in
                       AsyncStorage '@seizure_videos', each entry tagged with childId.
constants/             calmCategories (calm-factor keys + labels), colors, theme.
firebaseConfig.js      initializeApp from EXPO_PUBLIC_FIREBASE_* env vars; exports auth (AsyncStorage
                       persistence) and db (long polling forced).
firestore.rules        Source of truth for access control. See data-and-rules.md.
backend/functions/     One scheduled function (re-engagement push). It reads a `users` collection the
                       app never writes, so it does nothing today. Its packages install separately.
```

## Data access rule

Screens never import `firebase/firestore` or `pocketbase`. They call `useStore().store` (a `DataStore`).
Only `lib/data/firebaseStore.ts` touches Firestore, and only `lib/data/serverStore.ts` touches PocketBase.
To add data features (e.g. the care log), extend `DataStore` and implement it in **both** stores, add
the collection to `RECORD_COLLECTIONS` / `RECORD_FIELDS` so copying includes it, update
`firestore.rules` + its tests, and update `docs/self-hosted-server.md`.

Remaining direct Firebase use in screens is Google sign-in/linking (`firebase/auth`), which only
applies to cloud families: `child-setup.tsx`, `(tabs)/index.tsx`, `tips.tsx`.

## Startup and auth flow (`app/_layout.tsx`)

1. Load the saved backend (`@storage_backend`, default cloud) and open its store.
   - Cloud: existing `auth.currentUser`, else `GoogleSignin.signInSilently()`, else anonymous.
   - Server: restore the saved PocketBase session and renew it (offline still counts as signed in).
2. Child lookup through the store: cached `@child_id` if this user is still a caregiver, otherwise the
   first profile they care for. If the backend can't be reached, the cached profile (`@child_profile`)
   is used. Nothing found → `/child-setup`.
3. Linking Google to an anonymous account uses `linkWithCredential`. If the Google account already
   exists (`auth/credential-already-in-use`), the app signs in to that account and the anonymous one is abandoned.
4. Logout (footer): cloud → Google signOut + fresh anonymous account; server → warns if entries are
   still queued, then clears the session and queue. Both clear the open child → `/child-setup`.

## Running

- `npx expo start` (dev client: `expo-dev-client` is installed, so Expo Go won't work for native modules)
- `npx expo run:ios` / `run:android` for local native builds; `eas build` for store builds
- Env: `.env` / `.env.local` with the six `EXPO_PUBLIC_FIREBASE_*` values (see README.md)
