# Little Lanterns: to-do

Updated 2026-12-26. Items from the December security work (`security-fixes`) and the home-server option (`storage-options`).
Order within each section is the suggested order. Tick the box when done.

## Next up: the household web page

The browser version comes first. The app tasks further down are on hold until it works well.

### For the family to do

| Done | Item | Where | Details |
|---|---|---|---|
| ☐ | Fix the test doses | History | Doses tapped only to test the buttons: Reset or delete them, so the record is right. |
| ☐ | Check the hours for each time of day | Show all meds > Edit > Edit times | Morning 6-10 AM, Mid-day 11 AM-2 PM, Evening 4-7 PM, Bedtime 7-10 PM were our guess. They set the button colors. |
| ☐ | Test the PDF report on a phone | Statistics | Save it, then send it to yourself by email and by text. |
| ☐ | Test the icon on each kind of device | Overview | iPhone, Android and a computer. An iPhone will probably ask to sign in once more. |

### To build

| Done | Item | Where | Details |
|---|---|---|---|
| ☑ | Medicine buttons, Overview, Diaper, Food, History, Statistics with PDF, Help, icon bar | Web page | |
| ☐ | Show doses given, late and missed in Statistics and the report | Web page | Only what was logged; "late" depends on the hours above. |
| ☐ | Try the page on a Raspberry Pi and the old iPad | Devices | Then a screen, and later voice, where the meds are kept. |

### To share it with other families

| Done | Item | Where | Details |
|---|---|---|---|
| ☑ | License: Apache 2.0, credited to The Little Lanterns project | Both repos | |
| ☑ | First draft of the setup guide, with the stack | `docs/household-page-setup.md` | |
| ☐ | Find a simple way to get a secure address | `lanterns-home` | Families won't have a domain and a proxy. Probably Tailscale. |
| ☐ | Make our own settings into options | `lanterns-home` | Network name, time zone, user 1000, and the alert address in `scripts/backup.sh`. |
| ☐ | Let a family reset a forgotten password | `lanterns-home` | No email is set up on the server, so today only the administrator can do it. |
| ☐ | Follow the guide from scratch on a clean computer | Test machine | Fix every step that doesn't work as written, including a restore. |
| ☐ | Full privacy check, then make `lanterns-home` public | GitHub | Files and history. Decide first: once public, it can't be taken back. |
| ☐ | Put the setup guide on the information website | Website | After the clean-computer test. |

## Website (littlelanterns.info)

The code is in the `little-lanterns-info` repo. Steps for uploading it are in its README.

| Done | Item | Where | Details |
|---|---|---|---|
| ☐ | Upload the new build | SFTP | Everything inside `dist/`, including the hidden `.htaccess`. Then delete the old files in `assets/`. |
| ☐ | Allow the website to use Google sign-in | Firebase console > Authentication > Settings > Authorized domains | Add `littlelanterns.info` and `www.littlelanterns.info`. |
| ☐ | Set up email for the domain | Hosting panel | Mailbox or forwarding for `community@`, plus SPF and DMARC. Then send a test through each form. |
| ☐ | Check the quotes under "Tips from the Community" | Website | Remove any that aren't from real families who agreed to it. |
| ☐ | Retool the site around our caregiving journey | Website | For SCN2A families: what we set up and how it helped us. Topics so far: installing the household web page (from `docs/household-page-setup.md`), cameras with Frigate, the caregiver site, feeding. More to come. |
| ☐ | Keep the journey pages informational | Website | Written as "what we did", not "what you should do". No medical advice or doses, and a clear note on each page: not medical advice, ask your care team; cameras don't replace watching your child or a medical alarm. This lowers the legal risk but doesn't remove it, so have a lawyer look before launch. |
| ☐ | Find a lawyer for a short, free or low-cost review | Before launch | Try in this order, and check each one's current rules: 1) FamilieSCN2A Foundation or another rare disease group (may have a lawyer or standard wording to share); 2) a law school clinic (small business, nonprofit or technology; ask early, they follow semesters); 3) the state or county bar's lawyer referral service (often a short first consultation, free or for a small fee); 4) other SCN2A families, friends, or a legal benefit at work; 5) pro bono groups such as Pro Bono Partnership (usually nonprofits only). |
| ☐ | Prepare a short packet for the lawyer | Before the call | Two or three draft pages, the disclaimer, and these questions: Is the disclaimer clear and in the right places? Do the camera, feeding and medicine pages need different wording? Does sharing the software add risk beyond what Apache 2.0 covers? Own name, LLC or nonprofit? What do the contact forms and Google sign-in require, such as a privacy policy? |
| ☐ | Privacy check before each journey page goes up | Website | No child's name, face, medicines, doctors, camera pictures of the home, or home network addresses. |

## Accounts, app test and moving the data

| Done | Item | Where | Details |
|---|---|---|---|
| ☑ | Open the web page on a phone and add a photo | Phone | |
| ☑ | Save the home server's admin password | Password manager | |
| ☐ | Check the first nightly backup | Server: `~/lanterns-backup.log` | The morning of 2026-12-27: look for a line with `ok` from about 3:45 AM. |
| ☐ | Sign up the rest of the family | Web page, each person's device | They enter the invite code from the family screen, then someone already in approves them there. |
| ☐ | Set the current meds and check the seizure types | Web page | The meds are in. Left: check each dose and strength against the pharmacy label, and the seizure types (family screen > Edit seizure types). |
| ☐ | Make a new app build and test it with a made-up child | Phone | Include a move from the cloud to the home server. See also "Make a new development build" below. |
| ☐ | Merge pull request #4 | GitHub | Only after the phone test. https://github.com/bigfootBob/little-lanterns/pull/4 |
| ☐ | Move the real data to the home server | App: Preferences | Last. Other caregivers then rejoin in the app with the new invite code. |
| ☐ | Find the old iPad's model and iOS version | iPad: Settings > General > About | Decides whether it can run the web page. |
| ☐ | Sign this computer out of Firebase (optional) | Server | `npx firebase-tools@16.0.1 logout` |

## Before the next app release

| Done | Item | Where | Details |
|---|---|---|---|
| ☐ | Decide: keep "joining needs Google sign-in"? | Decision | Anonymous users have no email, so the approving caregiver would see nobody. Keeping it is safer; dropping it means approvals are blind again. |
| ☐ | Make a new development build | EAS / `npx expo run:ios` | Needed for the new native modules `expo-camera` and `expo-crypto`. |
| ☐ | Test on a phone | Device | Record and share a video; create a profile; join with an invite code (Google account) and approve it; delete all data; CSV export; logout then check videos don't show for another profile. |
| ☐ | Check no old records are missing a `childId` | Firebase console | Records from before child profiles only have `userId`. The migration path couldn't be tested in the emulator. |
| ☑ | Deploy the Firestore rules | `firebase deploy --only firestore:rules` | Must happen **before** the app release. Old app versions lose invite-code joins until they update. |
| ☑ | Redeploy the Cloud Functions | `backend/functions` | Not needed: Cloud Functions are off in the Firebase project and nothing is deployed. Update the packages before ever turning them on. |
| ☑ | Merge `security-fixes` into `main` | GitHub PR | Merged as #2. |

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
| ☐ | Bring current meds, med ratings and seizure types to the app | App | On the web page only for now. Until then, a dose ticked in the app doesn't lock the web page's button (it does show in its 24-hour list). Moving from the server back to the cloud would drop the seizure type, the meds list and the med ratings. |
| ☐ | Decide how to estimate when to order more of a medicine | Web page | For now the "Order more by" date is typed in. An estimate needs the amount on hand and the doses per day; as-needed medicines have no fixed rate. |
| ☐ | Suggest medicine names in the app too | App | Done on the web page: names and strengths come from the National Library of Medicine as you type. The dose always comes from the pharmacy label. |
| ☐ | Show the household log types in the app | App | Feeding, diaper, sleep, growth and custom types are only on the web page for now. |
| ☐ | Test the app against the server | Phone + server | Setup with "My own server"; create/join/approve; add entries at home and away (Tailscale off) and check they send later; switch cloud → server and back; logout with unsent entries. |
| ☐ | Translate the new setup / Preferences strings | `app/i18n.ts` | ~50 new English keys (storage*, server*, pref*, switch*); add de, it, es, da, uk. |
| ☐ | Decide: live updates over realtime instead of polling | App + server | The app polls every 15 s. PocketBase realtime would need an EventSource polyfill (`react-native-sse`). |
| ☐ | Install the Firebase CLI and Java 21+ | Server | Needed for `.claude/skills/little-lanterns/scripts/test-rules.sh`. |
| ☐ | Copy the personal Claude rules file to the server | Server: `~/.claude/CLAUDE.md` | So Claude there also uses one table row per item. |
| ☐ | Give the Frigate bridge its own narrow account | PocketBase | It should only create *suggested* entries, never read health data. |
