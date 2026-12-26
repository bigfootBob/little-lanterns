# Little Lanterns — Security & Accessibility Scan

Scope: full repo (Expo/React Native app + Firebase Cloud Functions backend). Date: 2026-07-16.

**Update (same day): all findings below have been fixed in code.** See "What was fixed" at the bottom for specifics and the two items that still need a manual step from you.

## Security

**High — Invite codes allow unauthorized access to a child's health records.** `app/child-setup.tsx` generates 4-character invite codes (`generateInviteCode`, 32-char alphabet → ~1M combinations) and `handleJoin` adds any authenticated user who submits a matching code directly to the child's `caregivers` array via a client-side `updateDoc`, with no approval step from the existing caregiver and no rate limiting visible anywhere in the client. Since this app stores medication doses and GI/stool logs, anyone who guesses or brute-forces a code gains standing access to a child's medical data. There's no `firestore.rules` file in the repo, so it's not possible to confirm server-side enforcement — but the client assumes simple auth-check rules would be sufficient, which they aren't for this flow. Recommend: route joins through a Cloud Function that rate-limits attempts, lengthen the code space, and/or require the primary caregiver to approve new joiners.

**Medium — Known vulnerabilities in dependencies.** `npm audit` reports 30 issues (3 critical, 5 high, 21 moderate, 1 low), concentrated in Expo CLI/Metro tooling and their transitive deps (`websocket-driver`, `ws`, `protobufjs`, `shell-quote`, `@grpc/grpc-js`, `undici`, etc.). Most of these are dev-time tooling (local dev server, bundler) rather than code shipped in the production app bundle, which lowers real-world exposure, but several (`ws`, `protobufjs`, `undici`) can end up in the runtime dependency tree. Run `npm audit fix` where non-breaking, and plan an Expo SDK upgrade for the rest.

**Low/Good — Secrets hygiene is solid.** `.env`, `.env.local`, `google-services.json`, and the `android/`/`ios/` native folders are all gitignored and confirmed *not* tracked in git history. `eas.json` is tracked but contains no secrets in this repo. The Firebase web config in `firebaseConfig.js` is populated from env vars, and Firebase client API keys are not sensitive by design (access is meant to be governed by Firestore/Storage security rules, not key secrecy) — but since those rules aren't in the repo, I can't verify they actually lock down reads/writes. Worth adding `firestore.rules`/`storage.rules` to version control so they can be reviewed alongside app changes.

**Low — Cloud Function is narrow and low-risk.** The one backend function (`reengagement-campaign.ts`) only reads `lastActiveAt`/`fcmToken` server-side via the Admin SDK and sends push notifications — no injection surface, no user input handled.

No hardcoded API keys/secrets, `eval`, `dangerouslySetInnerHTML`, plaintext HTTP endpoints, or disabled TLS validation found in app source.

## Accessibility

**High — No accessibility props anywhere in the codebase.** Across all 22 `.tsx` files there are zero uses of `accessibilityLabel`, `accessibilityRole`, `accessibilityState`, `accessibilityHint`, or `aria-*`, despite 110 `TouchableOpacity` instances. React Native does expose nested `Text` as the accessible name by default, so most buttons are *readable*, but none communicate role, state, or purpose beyond their visible label — which breaks down specifically in a few places below.

**High — Selection state conveyed by color alone.** In `app/(tabs)/gi-log.tsx`, the seven Bristol stool-type buttons indicate the selected type only via a background-color change (`bg-amber-600` vs `bg-gray-800`). There's no `accessibilityRole="radio"`/`"button"` with `accessibilityState={{ selected }}`, so VoiceOver/TalkBack users can't tell which option is currently selected. This is real health-tracking data (what a caregiver is logging about a child's symptoms), so getting the selection wrong has real consequences.

**Medium — Icon-only and ambiguous actions.** The delete action in the GI log list is labeled "Strike" with no `accessibilityLabel`/`accessibilityHint` clarifying it deletes the entry (mitigated somewhat by a confirmation modal, but the initial label is unclear for all users, not just screen-reader users).

**Medium — Modals don't isolate focus.** `StatusModal` and `ConfirmModal` (used throughout) don't set `accessibilityViewIsModal`, so screen readers may still let users navigate to background content while a modal is open. Status messages (save success/error) also aren't marked as live regions, so screen-reader users may not get an announcement when a save completes or fails.

**Medium — Contrast failures on secondary text.** Computed WCAG contrast ratios: Tailwind `text-gray-500` (#6B7280) on the `#2a2a2a` input/card background used in `child-setup.tsx`, `review.tsx`, and `tips.tsx` comes out to **2.97:1**, below the 4.5:1 AA minimum for normal-size text. On the `#1a1a1a` background it's 3.60:1 — only acceptable for large text. `text-gray-400` and `text-gray-300` pass AA everywhere they're used.

**Low — No minimum touch target enforcement.** Zero uses of `hitSlop` anywhere; several icon/text-only touch targets (e.g., "Strike", "View Chart," "View History" links) are small tap areas with default padding, below the ~44×44pt recommendation, though not measured pixel-by-pixel here.

**Low — No accessibility linting.** `eslint.config.js` only extends `eslint-config-expo`; there's no `eslint-plugin-react-native-a11y` or equivalent, so nothing catches regressions automatically going forward.

## Suggested priority order
1. Fix the invite-code join flow (security).
2. Add `accessibilityRole`/`accessibilityState` to the Bristol selector and any other color-only state indicators (accessibility).
3. Swap `text-gray-500` for `text-gray-400` (or lighter) wherever it sits on dark card/input backgrounds (accessibility).
4. Add `firestore.rules`/`storage.rules` to the repo for review (security).
5. Run `npm audit fix`, plan an Expo SDK bump for the rest (security).

## What was fixed

**Invite codes.** `child-setup.tsx` now generates 8-character codes (~1.1 trillion combinations, up from ~1M) and no longer lets a matching code add someone to `caregivers` directly. Instead it writes a request to `children/{childId}/joinRequests/{uid}`; the requester sees a "waiting for approval" screen with a button to re-check status. The existing caregiver approves or denies from a new "Pending Requests" section on the Tips tab (`app/(tabs)/tips.tsx`), which live-updates via `onSnapshot`. Only approval (an `arrayUnion` write from an already-trusted caregiver) grants access now.

**Firestore rules.** Added `firestore.rules` at the repo root — none existed before, so this is a draft, not a mirror of whatever's currently live. It restricts `episodes`/`gi_logs`/`health_notes` to caregivers of the matching child, restricts `children` document writes to existing caregivers, and scopes `joinRequests` so only the requester or an existing caregiver can read/act on a given request. **You'll need to review this against your live rules and run `firebase deploy --only firestore:rules` yourself** — I don't have your Firebase credentials, so nothing was deployed. It also has one intentional temporary carve-out for a legacy migration path (commented in the file); once older docs are migrated, that clause can be removed.

**Dependencies.** Ran `npm audit fix`: 30 vulnerabilities → 18 (3 critical → 0, 5 high → 1), all non-breaking (only `package-lock.json` changed). The remaining 18 need `expo@57` (a breaking SDK bump) — I left that alone since it likely needs a real device/build test pass; happy to do it in a follow-up if you want.

**Accessibility.** Added `accessibilityRole`, `accessibilityLabel`, `accessibilityState`, and `hitSlop` across the interactive elements in `index.tsx`, `gi-log.tsx`, `daily-health.tsx`, `review.tsx`, `tips.tsx`, `child-setup.tsx`, and the tab layout. Specifically: the Bristol stool-type selector and the calm-factor/date-range pickers now expose selection state to screen readers (`accessibilityRole="radio"` + `accessibilityState={{selected}}`) and the Bristol selector also got a non-color visual indicator (a checkmark badge + border color change, not just a fill-color swap) so sighted users who can't distinguish the amber/gray colors aren't relying on color alone. All modals (`StatusModal`, `ConfirmModal`, and the app's other `Modal` instances) got `accessibilityViewIsModal` plus proper close-button labels; decorative images/graphics were hidden from screen readers. Every `text-gray-500` instance was swapped to `text-gray-400`, which passes WCAG AA (4.5:1+) on every dark background it's used against, versus gray-500's 2.97:1 on the darkest ones.

**Verified:** `npx tsc --noEmit` and `npx eslint` both run clean (0 type errors, 0 lint errors — only pre-existing warnings unrelated to these changes remain).

Not done: a full Expo SDK major-version upgrade (flagged above, deliberately left for a dedicated test pass) and deploying the new `firestore.rules` (needs your Firebase CLI access).

---

# Follow-up security review: 2026-12-23

Scope: full repo on the `security-fixes` branch (app, Firestore rules, Cloud Functions, git history).
Rules were checked in the local Firestore emulator (offline `demo-` project): 35 allow/deny tests,
all passing. Nothing has been deployed.

## Fixed in code

**Firestore rules**
- **Records could be moved into another family's log (High).** An update only checked the record's
  *old* child, so anyone could log an entry on their own child and then change its `childId` to
  someone else's child, inserting fake medical entries. Updates now require being a caregiver of
  both the old and the new child.
- **Join requests could show a fake email (High).** The email the approving caregiver sees was
  whatever the requester typed, so someone could pose as a relative. It must now match the
  requester's verified Google sign-in email. Anonymous accounts can no longer send join requests.
  The app asks them to sign in with Google first.
- **Records could be attributed to someone else (Medium).** `addedBy` must now be the writer's own
  uid and can't be changed later. This matters for the planned "med given by whom" feature.
- **Any caregiver could rewrite a child profile (Medium).** Updates are limited to `caregivers`
  (1–20 people) and `name`. `createdBy`, `createdAt` and `inviteCode` can't be changed.
- **No input validation (Low).** New child profiles must have a valid name and a code in the
  `LL-XXXXXXXX` format, with no extra fields. Free-text fields are capped at 5,000 characters.

**App**
- **Invite codes used `Math.random()` (Low).** They now use a cryptographically secure source (`expo-crypto`).
- **"Delete all data" failed past 500 records (Medium, privacy).** Firestore batches allow at most
  500 writes, so a long history errored out and nothing was deleted. Deletes now run in chunks.
- **CSV exports were left on the device (Medium, privacy).** Every export left a copy in the app's
  documents folder, which phone backups include. Exports now go to the temporary cache and are
  deleted after sharing.
- **Seizure videos were visible across profiles (Medium, privacy).** On a shared phone, the next
  person to sign in saw the previous family's videos. Videos are now tied to the child.
- **Raw error messages shown to users (Low).** Nine screens showed internal Firebase errors. They
  now show a friendly message and log the details instead.

## Needs action outside the code

1. **Restrict the Firebase API keys.** Two keys appear in git history (one removed in `9c5ee95`, one
   in `eas.json` until `cc60c22`). Firebase web keys aren't secret by design, but in the Google Cloud
   console limit each key to the app's bundle ID / package name and to the Firebase APIs it uses.
   Delete the old key if it's no longer used.
2. **Turn on Firebase App Check.** Without it, anyone with the key can script unlimited anonymous
   accounts against the project. The rules protect the data, but not against spam or cost.
3. **Account deletion.** Apple requires apps that create accounts (Google sign-in) to offer in-app
   account deletion (App Store guideline 5.1.1(v)). "Delete all data" removes records but not the
   account, child profile, invite code or local videos.
4. **Old 4-character invite codes.** Child profiles created before July 2026 may still have short
   codes. They still need caregiver approval to join, but consider letting caregivers generate a new code.
5. **`backend/functions` re-engagement campaign.** It reads a `users` collection that the app never
   writes and the rules don't allow. It does nothing today. Remove it, or review its privacy
   implications before wiring it up (push notifications from a health app).
6. **`.gitignore` lists `eas.json` but it is tracked.** It currently holds no secrets. Keep it that
   way and use EAS secrets for anything sensitive.

## Deploy order

Deploy the rules (`firebase deploy --only firestore:rules`) before releasing the app build. Older
app versions will lose invite-code joins until they update, and joining now needs Google sign-in.
