# Set up Little Lanterns at home

A private health log for a family caring for a child with seizures: medicines, storms (seizures), food, diapers,
sleep, growth and statistics, with a PDF report for the care team. It runs on a computer in your home, and everyone
opens it in the browser of a phone, tablet or laptop.

> **Status: draft, December 2026.** One family uses it today. The server code isn't public yet, and these steps
> haven't been followed from start to finish on a clean computer. Please don't rely on it as your only record.
>
> **Not a medical device.** It doesn't replace advice from your care team or pharmacist. Always check doses against
> the pharmacy label. In an emergency, call your local emergency number.

## What it's made of

| Part | What it uses | Why |
|---|---|---|
| Computer | An always-on PC running Linux, or a 64-bit Raspberry Pi (not tested yet) | Your data stays in your home |
| Container | Docker with Docker Compose, on Alpine Linux 3.22 | One command starts everything; about 60 MB |
| Server | PocketBase 0.40.6 | Sign-in, access rules and database in one small program |
| Database | SQLite, built into PocketBase | Nothing separate to install; one folder to back up |
| Server rules | PocketBase migrations and hooks, in JavaScript | Set up the data and decide who can see it |
| Web page | Plain HTML, CSS and JavaScript (ES5) | No framework or build step, and written to suit older tablets |
| Charts and PDF | Our own code, on the device | The report isn't sent anywhere to be made |
| Secure address (HTTPS) | A reverse proxy; we use Nginx Proxy Manager with our own domain | Phones need HTTPS to add the icon and to share the report |
| Away from home | Tailscale (optional) | Reach it without opening it to the internet |
| Medicine names | RxTerms, from the US National Library of Medicine | Free, no account or key |
| Backups | PocketBase's nightly zip, plus a script that copies it to another drive | Survives a broken disk |
| Tests (developers only) | Node.js, Playwright and acorn | Check the access rules and every screen |

## What stays private

- The health log is kept only on your computer, in the `data` folder.
- Each person has their own account. Only people someone in the family has approved can see anything.
- One thing leaves your home by itself: the letters typed in the Medicine box go to the National Library of Medicine
  for name suggestions, without anyone's name.
- Reports leave only when you send one. Email and text messages are not as private as the page.
- **Keep it on your home network or Tailscale.** Never put it behind a public tunnel or open a port on your router.

## What you need

- A computer that stays on, with Docker and Docker Compose installed
- About 1 GB of free space, and a second drive for backups
- A secure (HTTPS) address that works in your home (see step 4)

## Steps

The first commands go in a terminal on that computer, in the `lanterns-home` folder.

1. **Create the network and the data folder.** The container runs as user 1000, which must own `data`.

       docker network create homelab
       mkdir -p data

2. **Set your time zone** in `compose.yaml` (`TZ=`), then start it.

       docker compose up -d --build

   On that computer, the page is now at http://127.0.0.1:8091.

3. **Create the administrator.** Use a long password that you use nowhere else, and keep it in a password manager.
   This is not the account you log care with.

       docker compose exec lanterns pocketbase --dir=/pb_data superuser upsert you@example.com 'a-long-password'

4. **Give it a secure address.** With Nginx Proxy Manager on the same `homelab` network, add a proxy host:
   - Forward to `http`, `lanterns-home`, port `8090`, with your certificate and Force SSL on
   - Point the name at the computer's home address, so it only works inside your home
   - Under Advanced, block the administrator pages with the rule in the `lanterns-home` README

   This needs a domain name and a certificate. A simpler way, probably with Tailscale, is planned.

5. **Create your account** on the page, then your child's profile. Choose the medicines, and check each strength and
   dose against the pharmacy label.

6. **Add the family.** Each person creates an account and enters the invite code from the family screen (people icon).
   Approve them there.

7. **Turn on backups.** The server makes a zip every night and keeps 14. Copy them to another drive on a schedule:

       scripts/backup.sh /path/on/another/drive

   Check that a new copy appears the next day, and practice restoring one.

8. **Add the icon.** On each device, open Overview and tap **Save to desktop or home screen**.

## Using it

Tap the gear, then **Help**. It explains every screen.

## Updating

Back up first: stop the server, copy the `data` folder, then start the new version. Updates to the database can't be
undone, so the copy is the only way back.

    docker compose stop
    cp -a data "data-before-update-$(date +%F)"
    docker compose up -d --build

## License

Copyright 2026 The Little Lanterns project. Free to use, change and share under the [Apache License 2.0](../LICENSE).
