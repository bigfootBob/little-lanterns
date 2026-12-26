# Conventions

## Text and languages

- Every user-facing string goes in `app/i18n.ts` and is used via `i18n.t('key')`. Pass values with
  `i18n.t('key', { name })` and `%{name}` in the string.
- Add new keys to the `en` block at least. Fallback to English is on, so other languages show English
  until translated. Tell the user which keys still need translating (de, it, es, da, uk).
- Some older screens (child-setup, tips approvals) still have hard-coded English; move strings to i18n
  when you touch them.

## Errors

- Never show `e.message` to users: Firebase errors leak internals and aren't translated. Use
  `i18n.t('genericError')` or a specific key, and `console.error(...)` the real error.
- Feedback goes through `StatusModal` (success/error) and confirmations through `ConfirmModal`
  (or `Alert.alert` for destructive confirmations).

## Accessibility (WCAG AA is the bar)

- Every touchable has `accessibilityRole` and `accessibilityLabel`; add `accessibilityHint` when the
  result isn't obvious, and `accessibilityState` for selected / disabled / busy.
- Selection must never rely on color alone (see the Bristol selector: checkmark + border).
- Modals set `accessibilityViewIsModal`. Small text links get `hitSlop` (~44pt targets).
- Secondary text on dark backgrounds: `text-gray-400` or lighter (`text-gray-500` fails contrast).
- Hide decorative images from screen readers.

## Styling

- NativeWind classes; brand colors `lantern-light`, `lantern-marine`, and dark cards `#1a1a1a` / `#2a2a2a`.
  Fonts: `font-quicksand` (body), `font-castoro` (headings).

## Data and privacy

- Screens read and write through `useStore().store` only (see architecture.md). The stores add
  `childId`/`addedBy` (Firestore) or `child`/`added_by` (PocketBase) and the timestamp; both rule
  sets require them.
- Firestore batches: at most 500 writes. Chunk deletes and imports (450 per batch is used).
- Home-server writes may be queued offline and appear with `pending: true`. Show them, and never
  assume a write reached the server until the queue is empty.
- Server addresses must be HTTPS (`isAllowedServerUrl`); never add an http exception for release builds.
- Device-local files:
  - Exports and other temporary files go in `FileSystem.cacheDirectory` and are deleted after use.
  - Seizure videos stay on the device (`lib/videoStorage.ts`), are tied to a `childId`, and are only
    shared when the caregiver chooses to. Don't describe them as "only on this device": phone backups
    (iCloud / Google) can include the app's documents folder.
- CSV: build text fields with `csvField()` in review.tsx. It escapes quotes and neutralises
  spreadsheet formula injection.
- Random values that guard access (codes, tokens) use `expo-crypto`, never `Math.random()`.
- Dev-only tools stay behind `__DEV__`.

## Code style

- TypeScript; `npx tsc --noEmit` must pass. Prefer small helpers in `lib/` over more logic in screens
  (this also prepares for the `DataStore` refactor).
- `expo-file-system/legacy` is the file API in use; keep using it until the codebase migrates.
