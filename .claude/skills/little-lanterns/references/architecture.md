# Architecture

## Stack

- Expo SDK 54, React Native 0.81 (new architecture), React 19, TypeScript, React Compiler enabled
- expo-router (file-based routes, typed routes), NativeWind / Tailwind 3 for styling
- Firebase JS SDK 12: Auth (anonymous + Google) and Firestore. No Storage, no Functions called from the app
- `@react-native-google-signin/google-signin` for native Google sign-in
- EAS for builds (`eas.json`, project ID in `app.config.js`); `ios/` and `android/` are **generated** by
  prebuild and gitignored. Change native settings in `app.config.js` / config plugins, not in those folders

## Layout

```
app/
  _layout.tsx          Root: fonts, splash, auth + child-profile lookup, ChildContext provider,
                       redirect to /child-setup if no child. GoogleSignin.configure() lives here.
  child-setup.tsx      Google sign-in, create a child profile, join with an invite code, wait for approval.
                       Also migrateExistingData (legacy userId-only records -> childId).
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
components/            StatusModal, ConfirmModal (use these for feedback), SeizureRecorder, themed bits.
hooks/use-child.tsx    ChildContext: { childId, childName, inviteCode, setChild }.
lib/
  inviteCodes.ts       lookup / availability / ensureInviteCodeRegistered for the inviteCodes collection.
  videoStorage.ts      Local-only seizure videos: files in documentDirectory/seizure-videos/, index in
                       AsyncStorage '@seizure_videos', each entry tagged with childId.
constants/             calmCategories (calm-factor keys + labels), colors, theme.
firebaseConfig.js      initializeApp from EXPO_PUBLIC_FIREBASE_* env vars; exports auth (AsyncStorage
                       persistence) and db (long polling forced).
firestore.rules        Source of truth for access control. See data-and-rules.md.
backend/functions/     One scheduled function (re-engagement push). It reads a `users` collection the
                       app never writes, so it does nothing today. Its packages install separately.
```

## Where the app talks to Firebase

No data layer yet: screens call Firestore directly. This is the list the planned `DataStore` refactor
has to cover (search for `firebase/firestore` imports to confirm):

- `app/_layout.tsx`: getDoc child, query children `array-contains` uid, invite-code backfill
- `app/child-setup.tsx`: query children by caregiver, addDoc child, inviteCodes, joinRequests setDoc,
  getDoc child (approval check), migration query + updateDoc
- `app/(tabs)/index.tsx`: addDoc episodes
- `app/(tabs)/gi-log.tsx`: onSnapshot / addDoc / deleteDoc gi_logs
- `app/(tabs)/daily-health.tsx`: onSnapshot / addDoc / deleteDoc health_notes
- `app/(tabs)/review.tsx`: onSnapshot episodes + gi_logs (date range)
- `app/(tabs)/tips.tsx`: joinRequests onSnapshot / delete, arrayUnion caregivers, clear data, seed data
- Auth: `_layout.tsx`, `child-setup.tsx`, `(tabs)/_layout.tsx` (logout), `tips.tsx` + `(tabs)/index.tsx` (link Google)

## Startup and auth flow (`app/_layout.tsx`)

1. Existing `auth.currentUser` (persisted) → continue. Otherwise try `GoogleSignin.signInSilently()` →
   `signInWithCredential`; otherwise `signInAnonymously`.
2. Child lookup: AsyncStorage `@child_id` → getDoc and confirm uid is in `caregivers`; otherwise query
   `children` where `caregivers array-contains uid`. Nothing found → `/child-setup`.
3. Linking Google to an anonymous account uses `linkWithCredential`. If the Google account already
   exists (`auth/credential-already-in-use`), the app signs in to that account and the anonymous one is abandoned.
4. Logout: Google signOut → signInAnonymously → clear `@child_id` → `/child-setup`.

## Running

- `npx expo start` (dev client: `expo-dev-client` is installed, so Expo Go won't work for native modules)
- `npx expo run:ios` / `run:android` for local native builds; `eas build` for store builds
- Env: `.env` / `.env.local` with the six `EXPO_PUBLIC_FIREBASE_*` values (see README.md)
