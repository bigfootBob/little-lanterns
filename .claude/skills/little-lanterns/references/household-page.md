# The household web page

A web page the family uses on the home network, served by the home server (PocketBase). It lives in its own
private repo, `lanterns-home`, next to this one. The data model is in `docs/self-hosted-server.md`. The stack and
the setup guide for other families are in `docs/household-page-setup.md`: keep it true when the setup changes.
How to use the page, for families: `README.md` in `lanterns-home`, and Settings (gear) > Help on the page itself.

**This repo is public.** Never put the child's name, medicines, doctors or the server's address in it.

## How it behaves

- **Bar:** icons only, in this order: Medication (pill bottle, the first screen), Overview, Food, Diaper, Storm,
  History, Statistics, Family, Settings. Names show on hover, on keyboard focus and while pressed; every button has an
  `aria-label`. Only Storm has a red ring, the others are muted green. Food and Diaper open the "Feeding" and
  "Diaper" log types.
- **Giving medicine:** one button per medicine and time of day. Green: within its hours. Yellow: within the hour
  before. Red: outside its hours ("Too early" or "Late"). The words always say the same as the color.
- **Given:** pressed in, with a check mark and who gave it. Tapping it only shows: "This has already been
  administered! Do not give an additional dose and contact {name} to clarify." Reset undoes it; both stay in history.
- **Same medicine again within 4 hours:** asks first and names both times of day, unless both doses are within their
  own hours. Each time of day has its own state.
- **Icon:** Overview has "Save to desktop or home screen" (`manifest.json`, `icon-*.png`), with steps where the
  browser can't do it by itself.
- **Times:** Morning 6-10, Mid-day 11-14, Evening 16-19, Bedtime 19-22, Anytime (no hours: green all day, once a
  day), until a family changes them under Edit times. "As needed" never locks. The day runs from 4 AM to 4 AM.
- **Overview:** meds still due today by time of day (same rules as the dose buttons, as needed left out), the last
  storm, feeding and diaper, then the log types that aren't in the bar. If it can't load, it never shows an old list.
- **Logs:** all are logged as now unless a half hour in the last 7 days, or an older date, is picked. Diaper is Wet,
  Dirty or Both. Food has a shared food list (`children.foods`) and an optional mood (`entries.values.mood`: Happy, Calm, Excited,
  Sleepy, Sad, Angry).
- **History:** grouped by day, two days with entries at a time.
- **Statistics:** last 30 days, last 90 days or this year. The same drawing code makes the charts on screen and in
  the PDF report. The PDF is written by hand in `app.js` (no library) and made on the device. On phones it goes to the
  share sheet for email or text; elsewhere it is saved and attached by hand. Its file name and the email never
  contain the child's name.
- **Unreachable server:** the dose buttons are hidden, never shown as they last were.
- **Medicine names:** suggestions come from the National Library of Medicine (RxTerms) through a server hook, so
  phones never contact it. They fill in the name and strength, **never a dose**.

## Changing it

- Plain ES5, no build step, no inline script or styles (strict security policy), family text only through
  `textContent`. It has to work on old iPads and at 320 px wide.
- The live server uses the `lanterns-home` folders directly, so a saved page file is live at once. Work in a copy,
  test, then copy over. Raise `?v=` in `index.html` each time.
- Changed `pb_migrations/` or `pb_hooks/`? Try it on a copy of the data first. Then stop the server, copy `data/`
  to `backups/`, copy the files in and start it. Migrations are never reversible.
- Tests: `tests/run.sh` (access rules), and with `PLAYWRIGHT=<folder>` also `tests/run.sh tests/page.test.mjs` (the page) and
  `tests/run.sh tests/logs.test.mjs` (diaper, food, history, statistics, PDF).
  They use a throwaway server and the made-up child "Testy".
- Changed how something works? Update the help: `HELP` in `pb_public/app.js` and the same text in the
  `lanterns-home` README. A test checks that they match.
- Home network and Tailscale only. Never through Cloudflare or any public tunnel.
