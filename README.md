# CoDH App

## Run a local demo

Install project dependencies, then start the local demo server:

```sh
npm install
npm run dev
```

The local demo stores its data in SQLite (Node.js 22.5 or later). On Windows,
the default database is `%LOCALAPPDATA%\CoDH\codh.sqlite`; on other platforms,
it is `data/codh.sqlite` in the project. On first startup, existing
`local-demo-data.json` data is imported automatically and future changes are
saved in SQLite. Set `LOCAL_DEMO_DATABASE_PATH` to use a different file. To
initialize the database without starting the server, run:

```sh
npm run db:setup:sqlite
```

This creates the SQLite schema, including the state table used by the local
demo (or at an optional path passed to `node scripts/setup-sqlite.mjs`). The
deployed API continues to use PostgreSQL.

Open [http://127.0.0.1:4173](http://127.0.0.1:4173) and sign in with:

- Email: `admin@codh.local`
- Password: `123456`

To make the local demo reachable from other devices on your trusted LAN, run
`npm run dev:lan`. The server prints the LAN URLs to use; allow Node.js through
Windows Defender Firewall on private networks if prompted. This exposes the
local demo and its data to that network, so do not enable it on public Wi-Fi.
On the other device, open the printed URL for the same network (not
`localhost`) and keep the server running. Both devices must be on the same
non-guest Wi-Fi/LAN; guest networks and router client isolation can block
device-to-device connections.
LAN access over plain HTTP may not support service-worker offline caching in
every browser; use `localhost` or a trusted HTTPS setup for offline mode.

The local demo also includes a Human Resource reviewer:

- Email: `hr@hospital.gov`
- Password: `password123`

Requests move through Department Head, Human Resource, Administrative Officer V,
and Chief of Hospital review in that order. On a deployed app, an administrator
must approve a Human Resource account before requests can be routed to it.
Approved Human Resource accounts can maintain the shared position title list;
registration and profile updates use these titles. Renaming a title updates
assigned profiles, and a title cannot be deleted while assigned to a user.
Supporting documents, profile photos, and e-signatures accept PNG and JPEG files
(up to 4 MB). Profile photos and e-signatures are uploaded when you save profile
changes. Their file metadata is stored in the `profile_media` database table,
and their image data is stored in private Vercel Blob storage.

Registration records a user's last, first, and optional middle name and position.
Deployed registration also collects requested role, department, and employment
type. These are requests only: new accounts remain pending Contract of Service
Employees without a department until an administrator reviews and assigns them.
Registration requires acknowledgment of the privacy notice. Approved users
create a six-digit web-app PIN after signing in; the server stores only a hash
and temporarily locks verification after five incorrect attempts.

The web app caches its shell and the signed-in user's latest data on that
device. When offline, saved data is read-only, attachments and approvals are
unavailable, and new requests without attachments can be queued for sync after
reconnection. After a PIN has been set or verified online on a device, a
PBKDF2-based verifier is stored in that browser's local data so the PIN can
unlock the cached session offline. Five incorrect offline attempts lock local
unlock for 15 minutes. Offline PIN checks are device-local and cannot enforce
account-wide lockouts; anyone with access to the browser profile may bypass
these client-side protections. Use offline access only on a trusted, private
device. Clearing site data removes the offline cache and verifier; offline
unlock must then be set up again while online.

The notice describes the deployed app's hosted database and private file
storage; this configuration does not promise that data is physically stored
inside the facility. The facility's Data Protection Officer should confirm
approved hosting, retention, and privacy practices before real personal data is
entered.
Permanent accounts can update their position and salary from My Profile; salary
changes are recorded in the profile's salary adjustment history.
All accounts can open the salary portal inside the app from the navigation or
My Profile to check their salary and payroll details.
Human Resource accounts can open the OIP Portal from the dashboard to access
the Provincial Budget Office System.

Only the System Admin account can generate a QR code and public link for
anonymous hospital suggestions. The public form accepts service categories, a
subject, and details without collecting submitter identity. Signed-in accounts
can read submitted suggestions; Human Resource, Administrative Officer V, and
Chief of Hospital accounts can update review status and internal resolution
notes. The suggestions view can be filtered by submission month and review
status.

Approved Admin and Human Resource accounts can publish, edit, and delete
announcements. All signed-in users can read them from the dashboard preview or
the Announcements page. Each new announcement requires an expiration date and
time in Philippine time. Expired announcements are removed from the database
and no longer appear in the app. A daily scheduled cleanup removes expired
records even when no one is using the app.

Leave applications use the CSC Form No. 6 for Permanent accounts. Contract of
Service accounts use a separate leave form with unpaid leave types, purpose,
inclusive dates, and optional temporary-reliever details. The account's
employment type determines which form is shown, and the selected form details
are included in request views and printouts.
For Contract of Service leave requests, Save as PDF opens the contractual form
with the request details filled in and opens the print dialog; HR assessment
and approved-days fields remain blank for staff to complete.
For Permanent leave requests, Save as PDF opens CSC Form No. 6 with the request
details filled in and opens the print dialog; leave credit and approval fields
remain blank for staff to complete.

Exchange-of-duty requests include the exchange date and an approved employee
selected to cover the duty. The selected employee must accept the request before
it proceeds to the Department Head and the remaining approval stages.

Employees can also submit IT service request tickets with a category, subject,
and issue details. Only an approved Department Head assigned to the Information
and Technology Department can manage these tickets and export monthly reports
with completion status, remarks, and time to resolution.

Approved Department Heads can upload one PDF, Excel, or image duty schedule per
department and month. Schedules are due before the month begins; an initial
late upload is allowed, but a submitted schedule cannot be replaced or deleted
once that month starts. A daily scheduled check creates one in-app and Web Push
alert for the Department Head, Administrative Officer V, and Chief of Hospital
when a department misses the deadline. The Department Head sees an attention
prompt until the current month's schedule is uploaded. Files are private and
limited to 4 MB.

Request slips can be printed or saved as PDF from the print dialog. The slip is
formatted for quarter-letter portrait (one quarter of an 8.5 × 11-inch bond
sheet) with borderless request details and evenly aligned approval and
signature sections. PDF output is constrained to one page.

The local demo API runs only on this computer and saves its data in the SQLite
database; uploads are stored in `local-demo-blobs/`. Both paths are ignored by
Git. The legacy `local-demo-data.json` file is retained as a one-time import
source and is not modified.

## Offline access

While unlocked, the app saves a device-local copy of the account's authorized
users, requests, notifications, and archives in IndexedDB. If the API becomes
unavailable during an unlocked session, a previously signed-in account can
view this saved data and submit new requests. New requests are saved in a
per-account IndexedDB queue and synced to the server when connectivity returns;
stable client-generated IDs prevent duplicate requests if the server accepts a
write but its response is lost. A sync failure remains queued and is shown in
the app for retry. Request edits, approvals, registrations, other account
changes, and attachments still require a live connection. Opening a locked
session and verifying its PIN also requires a connection.

Logging out removes the cached snapshot but retains queued requests on that
device until they sync; signing in again as the same account allows the app to
retry them. Protect devices that contain cached employee information, and
clear the browser or app data when retiring a device.

## Deploy from GitHub to Vercel

The Vercel configuration builds the static app into `dist/` and routes `/api/*`
to a Vercel Function. The API uses PostgreSQL provisioned through a Vercel
Marketplace integration and private Vercel Blob storage for uploaded documents
and profile media.

1. Import this repository in Vercel and select the branch to deploy. Set the
   build command to `npm run build`, output directory to `dist`, and Node.js to
   version 22.
2. Add a PostgreSQL database through the Vercel project's **Storage** or
   **Marketplace** page (for example, Neon) and connect it to the project for
   Production and Preview. The app reads `POSTGRES_URL` or `DATABASE_URL`.
3. Create a **private** Blob store and connect it to the project for Production
   and Preview. This supplies the function's Blob credentials. Do not make the
   store public.
4. Add `SYSTEM_ADMIN_PASSWORD` as a secret before the first API request.
   Set `SYSTEM_ADMIN_EMAIL` to the administrator sign-in email. If it is
   omitted, `admin@codh.local` is used. Keep these values out of Git and
   source code. The first request updates an existing administrator account to
   the configured email, so set `SYSTEM_ADMIN_EMAIL` before deploying.
5. To enable background browser notifications, add `VAPID_PUBLIC_KEY`,
   `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` as Vercel environment variables.
   Generate a VAPID key pair with a trusted Web Push key generator; keep the
   private key secret and use a `mailto:` or HTTPS contact for the subject.
   Push subscriptions are saved per account and removed for the current device
   when that account signs out.
6. Add `CRON_SECRET` as a secret environment variable for Production and
   Preview. Vercel Cron sends it as a Bearer token to protect the daily
   duty-schedule reminder endpoint.
7. Deploy the project. The API creates its tables and indexes on the first
   request after connecting to PostgreSQL. Existing records and uploaded files
   are not copied automatically; import them separately if they must remain
   available.

### Manual prebuilt deployment from VS Code

If Git-triggered deployments are blocked by a remote build limit, run **Tasks:
Run Task → Manual deploy to Vercel (prebuilt)** in VS Code. This task pulls the
Production settings, builds locally with the Vercel CLI, then uploads the
prebuilt output. The first run may ask you to authenticate with Vercel. The
`.vercel` directory stores local project settings and is ignored by Git; do
not commit it or any deployment credentials. Prebuilding can avoid Vercel's
remote build step, but cannot bypass account-level deployment or usage limits.

The deployed API uses expiring, HttpOnly sessions. New registrations are
Employees with no department assignment until an administrator reviews the
requested role, department, and employment type, assigns the final values, and
approves the account. Administrators manage all accounts and records; other
roles are limited to their own data and the requests assigned to their approval
workflow.

The app version is displayed below the app name as a short `major.minor`
number. The VS Code auto-sync task keeps edits that existed when it started
local, then merges only later saves onto the latest `origin/main`. If a later
edit conflicts with upstream, auto-sync stops without changing the workspace.
For successful saves, it increments the minor number and pushes to `main` (for
example, `1.0`, `1.1`, `1.2`). Vercel deploys the pushed version. Changes
pushed outside that auto-sync task do not increment the version automatically.

## Download the Android app

On Android, the Vercel site shows a **Download APK** button. It asks for
confirmation before downloading the latest APK attached to the GitHub
repository's release; Android separately asks before installing it. The
Android package opens the live Vercel site inside the app and needs an internet
connection, using the same API and database as the website.

The `Build Android APK` GitHub Actions workflow builds and publishes the APK
when changes are pushed to `main`. The repository must be public for people
without GitHub accounts to download its release asset. After the first
successful workflow run, `/download-app` on Vercel redirects to the APK.
Android may ask the user to allow app installs from their browser before
installing the downloaded APK. The workflow retains its debug signing key so
future APK builds can update the installed app; these builds are for direct
testing/download, not Google Play distribution.

The configured admin password must be entered as a Vercel secret; it cannot be
securely supplied by a GitHub pull or stored in source code. The local demo
server and its demo accounts remain separate from the deployed database.
