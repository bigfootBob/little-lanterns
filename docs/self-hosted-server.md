# Little Lanterns home server (PocketBase): spec

This is what the app (`lib/data/serverStore.ts`) expects from a family's own server. Build the
server to match it exactly. The access rules mirror `firestore.rules`: **only a child's caregivers
can read or write that child's data.**

Written for: whoever sets up the server (the Claude session on the home server, or another SCN2A
family later).

The working version is the separate `lanterns-home` repo (server, household web page, tests, backups).

## Requirements

| Item | Requirement |
|---|---|
| Server | PocketBase **v0.23 or newer** (uses `@request.body`, `:isset`, `:length`, editable `id` field). Pin the version in the Docker image |
| Address | **HTTPS only.** The app refuses plain `http://` in release builds, and iPhones block it anyway. A local name with a real certificate through a reverse proxy works for every device at home; `tailscale serve` works for devices on Tailscale |
| Reachability | Home network + Tailscale only. **Never through Cloudflare or any public tunnel.** Allow the port in the Tailscale ACL for the family members who log care |
| Admin UI (`/_/`) | Superuser with a long unique password (+ MFA if your version has it). Only reachable over Tailscale |
| Rate limiting | Allow at least 1,000 requests per 10 s in general, so a long history can be moved in. Turn on PocketBase's built-in rate limits (Settings → Rate limits), especially for auth and `invite_codes` |
| Backups | Back up the `pb_data` folder (it holds everything) on a schedule, and test a restore |
| Health check | `GET /api/health` returns 200. The app calls it before signing in; use it for Uptime Kuma too |
| SMTP | Optional. Without it accounts stay unverified, and the app warns caregivers when a join request comes from an unverified email. With it, enable verification emails and password reset |

## Collections

Field names are snake_case. Every base collection keeps PocketBase's default `id`, `created` and
`updated` fields unless noted. The app sends its own 15-character `[a-z0-9]` ids for records, so
entries saved offline keep their id. The default id settings already allow this.

### `users` (auth collection, built in)

| Setting | Value |
|---|---|
| Auth | Email + password on; password min length 8 |
| List / View rule | `@request.auth.id != "" && (id = @request.auth.id \|\| children_via_caregivers.caregivers.id ?= @request.auth.id)` (people see their own account and the names of caregivers of the same child; emails stay hidden) |
| Create rule | `""` (anyone who can reach the server can sign up), or `null` if the owner creates accounts in the admin UI. Both work with the app |
| Update / Delete rule | `id = @request.auth.id` |

### `children`

| Field | Type | Options |
|---|---|---|
| `name` | text | required, max 100 |
| `invite_code` | text | required, pattern `^LL-[A-Z2-9]{8}$`, **unique index** |
| `caregivers` | relation → users | multiple, required, min 1, max 20 |
| `created_by` | relation → users | single, required |
| `created` | autodate | on create |

| Rule | Expression |
|---|---|
| List / View | `caregivers.id ?= @request.auth.id` |
| Create | `@request.auth.id != "" && created_by = @request.auth.id && caregivers:length = 1 && caregivers.id ?= @request.auth.id` |
| Update | `caregivers.id ?= @request.auth.id && @request.body.created_by:isset = false && @request.body.invite_code:isset = false` |
| Delete | `null` (nobody) |

The app approves a join request with `{ "caregivers+": "<userId>" }`.

### `invite_codes` (maps a code to a child; looked up by exact code, never listed)

The record **id is the invite code itself**, so a code can be fetched with `getOne("LL-…")` but
the collection can't be searched or listed.

| Field | Type | Options |
|---|---|---|
| `id` | (system) | edit the id field: pattern `^LL-[A-Z2-9]{8}$`, min 11, max 11 |
| `child` | relation → children | single, required |
| `created_by` | relation → users | single, required |

| Rule | Expression |
|---|---|
| List | `null` (nobody) |
| View | `@request.auth.id != ""` |
| Create | `@request.body.created_by = @request.auth.id && @request.body.child.caregivers.id ?= @request.auth.id && @request.body.id = @request.body.child.invite_code` |
| Update / Delete | `null` |

If your PocketBase version can't use `@request.body.id` in a rule, keep the rest of the rule and
add a `pb_hooks` `onRecordCreateRequest("invite_codes")` hook that rejects the request unless
`e.record.id === child.invite_code`.

### `join_requests`

| Field | Type | Options |
|---|---|---|
| `child` | relation → children | single, required |
| `user` | relation → users | single, required |
| `email` | email | required |
| `verified` | bool | |
| (index) | | **unique** on (`child`, `user`) |

| Rule | Expression |
|---|---|
| List / View | `user = @request.auth.id \|\| child.caregivers.id ?= @request.auth.id` |
| Create | `@request.auth.id != "" && @request.body.user = @request.auth.id && @request.body.email = @request.auth.email && @request.body.verified = @request.auth.verified` |
| Update | `null` |
| Delete | `user = @request.auth.id \|\| child.caregivers.id ?= @request.auth.id` |

The email shown to the approving caregiver must be the requester's own account email, so nobody
can pose as a relative. `verified` must match the account, so the app can warn when it's false.

### Record collections: `episodes`, `gi_logs`, `health_notes`

Shared fields:

| Field | Type | Options |
|---|---|---|
| `child` | relation → children | single, required |
| `added_by` | relation → users | single, required |
| `added_by_name` | text | max 100. Stamped by a server hook from the author's account; clients can't set it |
| `original_author` | text | max 200. Who first logged it, when moved here from the cloud |
| `timestamp` | date | required |
| (index) | | on (`child`, `timestamp`) |

Extra fields:

| Collection | Field | Type | Options |
|---|---|---|---|
| `episodes` | `duration_seconds` | number | integer, min 0 (**not** "required": PocketBase treats 0 as empty) |
| `episodes` | `notes` | text | max 5000 |
| `episodes` | `calmed_by` | text | max 5000 |
| `episodes` | `variant` | text | max 20 |
| `gi_logs` | `type` | number | required, integer, min 1, max 7 |
| `gi_logs` | `notes` | text | max 5000 |
| `health_notes` | `note` | text | required, max 5000 |

Rules (same for all three):

| Rule | Expression |
|---|---|
| List / View / Delete | `child.caregivers.id ?= @request.auth.id` |
| Create | `@request.body.added_by = @request.auth.id && @request.body.child.caregivers.id ?= @request.auth.id` |
| Update | `child.caregivers.id ?= @request.auth.id && @request.body.added_by:isset = false && @request.body.added_by_name:isset = false && @request.body.original_author:isset = false && (@request.body.child:isset = false \|\| @request.body.child.caregivers.id ?= @request.auth.id)` |

Update blocks moving a record into another family's child and changing who added it.

### `categories` and `entries` (household web page; the app doesn't show these yet)

`categories` are a family's own log types (feeding, diaper, sleep, ...): `child`, `created_by`, `name`
(unique per child), `icon`, `fields` (JSON: `key`, `label`, `type` text/number/choice, `options`), `archived`.
They're archived, never deleted. `entries` have the shared record fields plus `category`, `values` (JSON
by field key) and `notes`. Same access rules as above; an entry's category must belong to its child.

### `medicines`, doses and seizure types (household web page)

`medicines` are the current meds: `child`, `created_by`, `name`, `strength` (optional text from the label, max 100), `dose` (text, e.g. `5.25 mL`), `times`
(`am`, `mid`, `pm`, `prn` for as needed, or `c1` to `c40` for the family's own), `prescriber` (max 100), `note` (max 500), `started` and `reorder_by` (`YYYY-MM-DD` text), all optional, and `archived`. They belong to
the child, so every caregiver shares one list. Archived, never deleted. Ticking one off adds a `health_notes` record with
a `dose_key`: `<medicine>:<YYYY-MM-DD>:<time>:<round>`, unique per child, so a dose can only be logged
once. Taking it back adds `Medication Unchecked: ...` with the same key plus `:reset`, and the next dose uses
the next round. The day runs from 4 AM to 4 AM. `children.med_times` is
the family's list of times (JSON `[{id, name, from, to, gone}]`, null for the starting list; `from` and `to` are `HH:MM`, and a time without them can be given any time that day); deleted times stay as `gone`
and ids are never reused. As needed (`prn`) doses never lock: each one takes the next round.
`children.foods` is the family's food list (JSON list of names, null for none yet); a feeding's mood is `mood` in the entry's `values`.
`children.seizure_types` is the family's list (JSON, null for
the starting list); `episodes.seizure_type` stores the words themselves (max 60).

`med_reviews` record how well a medicine is working over time: `child`, `medicine`, `added_by`,
`added_by_name` (set by the server), `timestamp`, `dose` (at the time), `rating` (`"0"` to `"5"`, or empty) and
`note` (max 5000). At least a rating or a note is required, and the medicine must belong to the child. Entries
can be added or deleted by any caregiver, never changed.

Medication is **not** a category: the web page writes `health_notes` starting with `Medication Given: `,
as the app does, so a dose logged in one place is visible in the other.

## Tests the server must pass

These mirror `.claude/skills/little-lanterns/scripts/rules.test.cjs` (the Firestore version).
Use three accounts: **alice** (caregiver of child A), **mallory** (an outsider with her own
child M), and an unverified account. Script them with the `pocketbase` JS SDK against a test
instance, not the live data.

| # | Who | Action | Expect |
|---|---|---|---|
| 1 | alice | create child A with herself as only caregiver | allow |
| 2 | alice | create a child with a badly formatted invite code | deny |
| 3 | alice | create a child listing mallory as a caregiver too | deny |
| 4 | alice | list children | only child A |
| 5 | mallory | list children / view child A by id | none / deny |
| 6 | alice | create `invite_codes` record for child A's code | allow |
| 7 | mallory | create an invite code pointing at child A | deny |
| 8 | alice | create an invite code that isn't child A's code | deny |
| 9 | mallory | view invite code by exact code | allow |
| 10 | mallory | list invite codes | deny |
| 11 | mallory | join request with her own email | allow |
| 12 | mallory | join request with someone else's email | deny |
| 13 | mallory | join request claiming `verified: true` on an unverified account | deny |
| 14 | mallory | add herself to child A's caregivers | deny |
| 15 | alice | list child A's join requests | allow |
| 16 | alice | approve: `caregivers+` mallory, then delete the request | allow |
| 17 | alice | change `created_by` or `invite_code` on child A | deny |
| 18 | alice | add an episode for child A with `added_by` = alice | allow |
| 19 | alice | add an episode with `added_by` = someone else | deny |
| 20 | alice | add an episode with 10,000-character notes | deny |
| 21 | mallory (before approval) | add or read child A's episodes | deny |
| 22 | mallory | move her own episode into child A (`child` = A) | deny |
| 23 | alice | edit her episode's notes | allow |
| 24 | alice | change `added_by` on an episode | deny |
| 25 | alice | delete her episode | allow |
| 26 | anyone | delete a child | deny |
| 27 | alice | create a record with her own 15-char id | allow |

## How the app uses the server

| Behavior | Detail |
|---|---|
| Sign-in | `users.authWithPassword`; the session is kept on the phone and renewed at startup |
| Updates from other caregivers | Polled every 15 s while a screen is open, plus on app foreground and after local writes (no realtime/SSE) |
| Offline | Writes that can't reach the server are queued on the phone and sent later. Rejected writes are kept and shown in Preferences, never dropped silently |
| Switching to or from the cloud | The app copies every record, compares the contents, then switches. A cloud copy is then removed automatically (only the compared records); a server copy only if the caregiver chooses. A nameless, locked profile stays in the cloud so other caregivers are told to re-join with the new invite code |
| Videos | Seizure videos stay on the phone; nothing is uploaded to the server (yet) |
