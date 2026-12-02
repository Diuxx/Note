# Usage Guide

## Setup

Use Node.js 22.13+ and npm. Installation requires access to npm and GitHub.
Nicolabz Design System is pinned to commit
`3a27a6a1060f934d876184d62853893f6f8b82e2` in package.json and the lockfile.

```sh
npm ci
npm run dev
npm test
npm run build
```

Development runs at `http://localhost:8082`. The static build is in `dist/web/`,
separate from existing Neutralino releases. Serve this directory at the origin
root, not a subdirectory. Production requires HTTPS for PWA and clipboard APIs.

## Daily Notes

- Enter adds a note; Shift+Enter inserts a line break. IME composition does not submit.
- Choose Text, Code (with language), or Task, and a priority.
- `/task` and `/tache` create tasks; toggle their checkboxes to complete them.
- Visible Copy and Actions controls work without a context menu. Actions opens
  editing and deletion. Editing also changes type, language, and priority.
- Search filters content, language, and priority. Ctrl/Cmd+K opens search.
- Ctrl/Cmd+S exports a backup; Ctrl/Cmd+O opens the import picker.
- Settings contains themes, installation, backups, Google, and optional AI.
- Notes save after every change in IndexedDB. Input clears only after a successful
  save. Failed saves preserve the draft and display an error.

## Migration and Backups

Save each desktop notebook before migration. In Settings, import its v1 or v2
JSON file. Imports are additive and never modify the source file. IDs, dates,
types, priorities, languages, content, and task states are retained. Divergent
notes with the same ID are kept as separate variants. Repeated imports do not
create duplicate variants or overwrite a variant edited or deleted after import.
Legacy imports derive stable revisions from the normalized note content. The original source text
is saved in an IndexedDB backup transaction with the imported notes. Invalid
files are rejected in full. Limits: 20 MiB per import, 100,000 notes per document,
and 1,000,000 characters per note.

Normal exports use v3, retaining revision IDs, conflict references, and deletion
tombstones. Export for Note v2 produces a legacy-compatible copy of visible
notes without synchronization metadata. Neither includes AI settings, API keys,
account details, or session credentials. Keep regular JSON backups outside the
browser: clearing site data, private browsing, storage pressure, or changing the
origin can remove or hide local data.

The original desktop app remains available with `npm run setup`, `npm start`,
and `npm run build:desktop`. These commands are not needed for the PWA.

## Google Identity Configuration

The default public API URL is `https://auth.nicolabz.dev`. Override the public
build-time variable for local Identity:

```powershell
$env:NOTE_IDENTITY_URL = 'http://localhost:3000'
npm run dev
```

```sh
NOTE_IDENTITY_URL=http://localhost:3000 npm run dev
```

Add an application entry to the existing Identity `CLIENT_APPS_JSON`, retaining
all other application entries:

```json
{
  "id": "note",
  "origins": ["https://note.nicolabz.dev", "http://localhost:8082"],
  "requiresDrive": false,
  "multiple": true
}
```

Use a separate local configuration for localhost if production requires HTTPS
origins. Production Note and Identity must share the same site for SameSite=Lax
cookies. Use localhost consistently in development. Restart Identity after
configuration changes. No Identity repository or OAuth secret is changed here.

Login uses `/auth/google/start?app=note&return_to=...`; Drive authorization uses
`/auth/drive/start` separately. The app reads `/api/session` and posts to
`/api/logout`. Requests include session cookies, never Google tokens.
Authentication is optional. Login does not attach anonymous notes: Settings
provides a confirmed copy to the account, retaining the anonymous notebook.
Settings lets you select the anonymous or authenticated Google notebook without
logging out. Selection persists across reloads and foreground refreshes. An
explicit Google login opens that account's notebook; if a different Google
account is detected, the previous account's notebook is no longer automatically
selected (finish any active draft first). Offline startup opens the last
selected local partition. This is not encryption or protection against another
person using the same browser profile.

## Synchronization and Conflicts

The client uses `/api/sync/note/files` and `/api/sync/note/files/:name` with UTC
creation-month partitions such as `notes-2026-12.json`. Display dates use local
time. GET returns the server version; PUT sends
`{"version":N,"data":{"version":3,"notes":[...]}}`. New files use version 0.

Full sync runs at startup, on reconnect and foreground, and through the header
button. After edits, a 1.5-second debounce syncs only months differing from
their last acknowledged content; a queued full sync takes precedence. A full
refresh still reads every known remote month to discover external changes.
Typing does not wait for the network. The last
acknowledged content is a three-way merge base. Concurrent changes retain
recovery copies marked "Version conservée". Inspect these and delete unwanted
variants explicitly. Timestamps alone never resolve conflicts. Deletions use
retained tombstones; no Drive files are deleted. HTTP 409 causes a re-read and
up to three attempts. Failed or ambiguous uploads retain local work.

Identity limits requests to 1 MiB. The frontend refuses payloads over 1,000,000
UTF-8 bytes before uploading. An oversized month remains local with an explicit
error naming the affected month; other months continue to synchronize. Errors
in an individual file do not stop the rest of the batch, unless the account
or authorization can no longer be verified. Automatic subdivision is not
implemented. Export a backup and reduce unusually large note content before
retrying. Accumulated tombstones and
conflict variants also count toward this limit.

The client verifies the account before and after each remote operation and
before accepting remote data into the local notebook. Where Web Locks are
available, Note serializes synchronization and explicit logout across its own
tabs. Local partitions use stable Identity user IDs.

**Remaining server-side security requirement:** Identity does not currently bind
each request to the intended account. A cookie change between the verification
and a PUT may still send data to the wrong account; client checks cannot make
this atomic. Do not switch Google accounts in another application during sync.

Proposed compatible Identity contract (not implemented in Identity here):

- Accept an optional `X-Expected-User-Id` header for every synchronization
  route, including list, read, write, rename and delete, and allow it in CORS.
- Compare it to the authenticated session user ID on the server before any
  Drive operation; reject mismatches with HTTP 409 and
  `SYNC_ACCOUNT_MISMATCH`, without reading or mutating Drive.
- Advertise support via a session capability; Note can then require the header
  for its requests and fail closed if support is unavailable.
- Bind all Drive operations to the validated session's credentials and cover
  mismatched-account tests for both reads and writes.

The Identity repository has not been changed. Identity's single-writer
deployment constraints still apply.

## Optional AI

Configure an OpenAI Chat Completions-compatible URL, model, and JSON mode in
Settings. HTTPS is required except for localhost. The provider must allow the
browser origin through CORS. Only public preferences persist. The API key stays
in memory and must be entered again after reload.

| Action | French | English |
| --- | --- | --- |
| Correction | `/corrige text` | `/correct text` |
| Translation | `/traduit:anglais text` | `/translate:en text` |

Only explicitly submitted text is sent. Requests can be cancelled, time out
after 30 seconds, and are limited to 2,000 input characters and 768 output tokens.
Invalid or failed responses preserve the draft. Correction includes the changes;
translation produces only the translated text.

## PWA and Offline Use

Visit once online and let the static cache installation complete. Install from
the browser menu or Settings when the native prompt is available. On iOS, use
Safari's Share menu, then Add to Home Screen. Icons include 192px, 512px,
maskable, and Apple touch sizes.

The worker caches only build-listed same-origin static resources. It never
caches Identity, OAuth, AI, or remote personal-data responses. IndexedDB stores
local notes separately. No Background Sync API is required. A new build waits
for the update button; drafts block intentional reload. The worker is disabled
in local development unless the URL includes `?pwa=1`.

## Nginx and HTTPS Deployment

The script targets Linux with Node.js, npm, Git, rsync, Nginx, Certbot, and sudo.
Point DNS to the host and open ports 80/443. Review `ops/nginx.conf` for your
site directory and domain.

```sh
bash ops/deploy.sh
sudo cp ops/nginx.conf /etc/nginx/sites-available/note
sudo ln -s /etc/nginx/sites-available/note /etc/nginx/sites-enabled/note
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d note.nicolabz.dev --redirect
sudo certbot renew --dry-run
```

These are first-install instructions: preserve an existing HTTPS Nginx config
instead of copying over it. Certbot adds HTTPS and renewal. Subsequent releases
need only `bash ops/deploy.sh`. Tests and build precede an atomic switch of
`/var/www/note/current` to a new release. Previous releases remain for rollback.
Repoint the symlink atomically to a verified previous release for rollback.
The script does not configure Identity, clear browser data, or clean releases.
Deployment and Linux/Nginx execution have not been performed in this workspace.

## Verification and Known Limits

`npm test` covers legacy migration, validation, escaped code rendering, AI
contracts, IndexedDB transactions and account isolation, stale editor writes,
three-way merges, tombstones, retries, lost upload responses, and edits during
upload. Tests also cover repeated legacy/v3 imports, account changes during reads,
partial monthly failures, explicit notebook selection, and a synthetic
120-month history: one edited month requires one monthly read in dirty mode
versus 120 reads in full mode. Fake IndexedDB and mocked Identity tests do not
replace device testing.

The local browser has been checked for note creation, persistence after reload,
task commands/toggling, editing and priority changes, plus launch and note creation
with the local server stopped after PWA installation. Before production, verify live Google/Drive with the
registered application and test Chrome/Edge Windows, Chrome Android, and Safari
iOS: install, relaunch offline, edit tasks, import/export, reconnect, switch
accounts, and update with a draft. Real-device and live Google checks are not
claimed as completed by the automated suite.
