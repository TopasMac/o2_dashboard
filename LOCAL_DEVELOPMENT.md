# Owners2 local development

This setup runs the application on a Mac while keeping the production server and database isolated. MySQL and Mailpit run in Docker; PHP and Node run on the Mac.

## Requirements

- PHP 8.2 or newer and Composer 2
- Docker Desktop
- nvm with the Node version from `.nvmrc`

## Initial setup

1. Create ignored local environment files:

   ```bash
   cp .env.example .env
   cp .env.local.example .env.local
   ```

   Replace every `replace-with-...` value in `.env.local`. Keep the database password identical in `OWNERS2_DB_PASSWORD` and `DATABASE_URL`. Use URL-safe characters in that password.

2. Start the local infrastructure:

   ```bash
   docker compose --env-file .env.local -f compose.dev.yaml up -d
   docker compose --env-file .env.local -f compose.dev.yaml ps
   ```

   MySQL listens only on `127.0.0.1:3308`. Mailpit listens on `127.0.0.1:1025`, with its web interface at <http://127.0.0.1:8025>.

3. Install backend dependencies and generate local JWT keys:

   ```bash
   composer install --no-scripts
   php -d memory_limit=512M bin/console cache:clear
   php bin/console lexik:jwt:generate-keypair
   ```

4. Install frontend dependencies:

   ```bash
   . "$HOME/.nvm/nvm.sh"
   nvm use
   npm --prefix frontend ci
   ```

## Local database

The preferred development database is an approved snapshot restored into `owners2_dev`. Never point `DATABASE_URL` at the production database.

After restoring a snapshot, add or refresh the local-only administrator without purging imported data:

```bash
php bin/console doctrine:fixtures:load --append --no-interaction
```

Local administrator login:

- Email: `admin@owners2.local`
- Password: `Owners2Local!2026`

Local Cleaner login:

- Email: `cleaner@owners2.local`
- Password: `Owners2Local!2026`
- Mobile access: Cleanings only
- City scope: Playa del Carmen

The fixture refuses to run when `APP_ENV=prod`.

For an empty disposable database, create the current mapped schema and baseline the historical migrations:

```bash
php bin/console doctrine:database:create --if-not-exists
php -d memory_limit=512M bin/console doctrine:schema:create
php bin/console doctrine:migrations:sync-metadata-storage
php bin/console doctrine:migrations:version --add --all --no-interaction
php bin/console doctrine:fixtures:load --no-interaction
```

The historical migration chain cannot currently build the schema from zero. Do not repair or squash it as part of unrelated feature work.

## Run the application

Linked dashboard features use [dashboard photo previews](#dashboard-photo-previews) by default. Use the following plain backend command only for other checkouts, explicit opt-out, iPhone testing or the documented fallback. Run only one backend.

```bash
PHP_CLI_SERVER_WORKERS=4 php -d memory_limit=512M -d display_errors=0 -S 127.0.0.1:8001 -t public public/router.php
```

The HOA Report Preview makes a second request to the backend while generating the PDF. Multiple PHP workers let it serve both requests. PHP diagnostics go to the server log so they don't corrupt binary responses. Install wkhtmltopdf for PDF previews and set `WKHTMLTOPDF_BINARY` in `.env.local` if the binary is outside `/usr/local/bin/wkhtmltopdf`. For the logo in local PDFs, copy `frontend/public/img/company-logo.png` to `public/img/company-logo.png`.

Frontend terminal:

```bash
cd frontend
. "$HOME/.nvm/nvm.sh"
nvm use
O2_API_TARGET=http://127.0.0.1:8001 BROWSER=none npm start
```

Open <http://localhost:3000>.

## Public HausIn website

The Astro site builds independently of Symfony, Docker and the React dashboard.
From the repository root in a separate terminal, use the website's own Node pin.

```bash
cd website
. "$HOME/.nvm/nvm.sh"
nvm install
npm ci
npm run build
```

The static output stays in `website/dist/`. For an optional local preview of the
build, run `npm run preview`. For live editing, run `npm run dev` instead.
Both default to <http://127.0.0.1:4322>. The dashboard startup remains separate.
For website integration only, after the usual Symfony safety and port checks,
run `npm run backend` from `website/` for a separate listener on 127.0.0.1:8002.
It shares the local database with the dashboard. Neither Astro command starts PHP.
Both forms require the website migration and the PHP listener. The Astro proxy
forwards only the inquiry endpoint. See [website inquiries](docs/website-inquiries.md)
for synthetic tests and Mailpit delivery.

## Safety rules

### Property photo safeguards

Real photo management takes place in production only. Keep development S3 off for local work, including Start, Finish, Cleanup and post-release refreshes. Only the dedicated read-only preview workflow below may access production photo derivatives. The approved transfer of a database backup from the backup bucket is separate from photo access.

1. Before local startup, check for `var/private/property-photos/development-s3.enabled` without changing it. Its presence can direct writes to real development objects even when legacy S3 listeners are disabled. Preserve marked worktrees and use an unmarked worktree for routine development. If the requested worktree is marked, report it before starting it and ask how to proceed. Do not silently switch worktrees, remove markers, copy them into another checkout, renew AWS sessions or enable a bridge.
2. Import the selected SQL backup with its photo metadata intact. It contains references to private objects. The image bytes are separate. An empty local gallery or a mismatch with the old pilot generation is expected. Continue normal startup and unrelated development when the other safety and schema checks pass. Report genuine failures separately.
3. Do not automatically run the pilot transfer, reconcile generations, bulk fetch or duplicate images, retry media jobs or alter restored records. Preserve the original SQLite databases, pilot packages, markers and source files through cleanup and refresh. Any exception requires separate explicit owner authorization for that action.
4. For photo tests, use synthetic files and isolated local storage with no AWS access. The historical [pilot handover](docs/property-release.md) and [storage notes](docs/private-photo-storage.md) describe separate operations and do not authorize them.

### Dashboard photo previews

Use this workflow for every trusted linked `feature/*` dashboard worktree on the operator Mac, including restarts. Exclude website branches as defined in AGENTS.md, main, detached checkouts, tests, builds and the database import itself. Keep `HAUSIN_LOCAL_PHOTO_PREVIEWS` out of environment files. For iPhone testing or local synthetic gallery editing, stop the supervised backend first and use the plain backend without this flag. Never expose the preview backend via a LAN proxy.

1. Verify the normal local environment, Mailpit, MySQL target, disabled S3 listeners, absent development bridge marker and port ownership including LAN listeners. Do not start if these checks fail. Use only the trusted installed helper. If missing, report setup needed and run the plain loopback backend without AWS. Never bootstrap credentials, install a worktree copy on Start or use another AWS profile.
2. From this worktree root, run the first command below in a persistent terminal instead of plain PHP. Start React as usual on localhost:3000. Run the second command separately after startup and verify normal API connectivity. Reuse only a verified healthy supervisor and matching PHP workers in this worktree.

   ```bash
   "$HOME/.local/bin/hausin-preview" serve
   "$HOME/.local/bin/hausin-preview" check
   ```

3. The supervisor runs Symfony on 127.0.0.1:8001 with four workers and a process-only preview flag. It removes group/other write bits on the owned worktree `var/` if needed and requires private directories (0700) and session files (0600). A per-worktree lock prevents duplicate supervisors. On unsafe paths, branch or bridge conflicts, stop and report. Do not weaken permissions. The check reports local session status only. It does not read S3.
4. While PHP runs the helper uses only the cached dedicated login, renews the one-hour role five minutes early and checks elapsed wall time after sleep. On authentication or network failure it retries every five minutes without opening a browser. The dashboard stays running and galleries stay read-only. Images may be unavailable after expiry. Report this separately. No downloads or reconciliation on startup.
5. For **Renew photo previews**, run `"$HOME/.local/bin/hausin-preview" identity`. If the dedicated login expired, run `"$HOME/.local/bin/hausin-preview" login` and let the operator complete MFA as `hausin-photo-preview`. Then run `"$HOME/.local/bin/hausin-preview" renew`, wait for the supervisor to confirm renewal and run `check` again. Reload the gallery. Never supply static keys. Login is shared across worktrees until expiration.
6. Stop the verified supervisor with Ctrl-C or SIGTERM. It stops its PHP group and removes its worktree session. After abnormal shutdown, verify all of its workers have stopped before running `"$HOME/.local/bin/hausin-preview" stop` from the same feature root. This removes only the private local session and pending request, preserving the operator login. Never remove another checkout's files.

See [access limits and installation](docs/local-photo-previews.md). Previously issued URLs can remain usable for up to 60 seconds.

### Local configuration bridge

See [activation and recovery](docs/property-configuration.md) before refreshing the shared database. With the existing `mysql.enabled` worktree marker enabled, configuration writes go to local MySQL and the photo library keeps a revision-checked SQLite copy. Without markers, the photo library uses the ignored `var/private/property-photos/library.sqlite` file. Do not copy the marker across worktrees.

### Condo Details (local development only)

The Location card stores one latitude/longitude pair per condo ID in local SQLite (migration 14, condo_locations). Manual entry and PUT to the details endpoint's /map subroute stay local. Explicit link lookup (POST) can send a saved share token to maps.app.goo.gl. Opening Condo Overview with a saved pin automatically sends the coordinates to Google Maps through the embedded map. Verify the pin before saving. Changing the original link does not overwrite coordinates.

Open Management → Condos as a desktop admin and select a row outside its buttons. The name opens the existing edit drawer. Overview shows the saved Google Maps link and units with Active status and no management end date. Existing condo and contact forms write to local MySQL. The new GET and PUT endpoint at `/api/admin/condo-details/{id}` is admin-only in dev. PUT saves amenities with a revision check. In MySQL mode the map and amenities share a revision. Blank pool counts and unknown amenities differ from confirmed zero or No.

Confirmed amenities populate the shared area names used in Pictures and linked unit tours. Regular and rooftop pools have separate counts, with one shared photo area per kind. Removing an amenity does not delete existing photos or area descriptions. No AWS calls or production database migration are required. The local frontend suite includes `CondoDetails.test.jsx` and the in-memory API test covers condo reads and amenity updates.

### Isolated property photo tests

Use the following examples only in an isolated local fixture with synthetic data and no storage markers or AWS access. For manual checks, sign in as a local administrator, select a row under Units or Condos and open Pictures.

- PHP needs PDO SQLite and GD with WebP support. EXIF enables orientation correction for JPEG previews. Uploads are sequential raw image requests, up to 20 MiB and 32 megapixels each, with a maximum edge of 16,000 pixels. JPEG, PNG and WebP are supported. Originals retain their metadata. Previews and thumbnails are re-encoded.
- Saving Unit Information, Management & Financial, Access & Connectivity or Services updates the unit in local MySQL (`owners2_dev`). The existing edit drawer also writes there. Use synthetic records for testing.
- Unit Details → Configuration uses the selected local configuration store. The existing admin-only rooms endpoint reads unit type, bathrooms, beds, bed configuration and capacity from MySQL. Review the bedroom and bathroom counts and confirm the suggested living room. Kitchen starts as Unknown until Full kitchen or Kitchenette is chosen. Unknown values remain distinct from No and zero. Save Layout and Save Rooms accept incomplete configurations and apply changes immediately. No changes are written to the MySQL unit, purchase lists or published listings. The first save of either card makes Configuration authoritative for the local dashboard. Check the original bed list before saving. Assign beds to rooms manually. An empty assignment list counts as zero, and historical entries remain available for comparison. Reload after a conflict. The development-only LayoutProjection supplies compatibility values on reads without setting mapped fields. Raw SQL outside integrated readers still sees the original records. Reassign linked pictures before removing rooms. Legacy archived pictures may still need to be moved first.
- Pictures opens Photo Tour. Save a layout in Configuration to create room destinations. Upload multiple photos to Unassigned, or open a room to upload directly. Select photos and choose Move to… to reassign them. Other is an intentional category. Duplicate originals keep their existing assignments. The eighth local SQLite migration stores tour order and covers separately from channel settings.
- New uploads store their original basename in the local SQLite registry (migration 10). Re-uploading a duplicate preserves the first name. Older records without filename metadata show “Not recorded”. Download names use the current saved unit or condo, area and position in Photo Tour (source order for condo pictures). Original files keep their format, legacy enhanced copies use the same stem plus `_enhanced` and their own format, and archived photos have a separate Archived sequence.
- [Import from ChatGPT](docs/PHOTO_PACKAGE.md) needs PHP ZipArchive. Preview and import each send a JSON line and the ZIP to the local admin endpoint. Preview uses transient storage. Import validates the ZIP again and saves each selected enhanced file as the only original with one preview and one thumbnail in one SQLite transaction. Version 2 includes only final photos and metadata. Keep source files separately. Version 1 ZIPs remain supported. Existing dual-file records are preserved. Migration 11 stores Spanish text. Older adjustment records remain read-only. The retired selective interior lift is no longer applied to legacy previews or exports.
- Migration 12 stores bilingual descriptions by unit and saved room ID, or by condo and exact area name. In Photo Tour open a saved room → Room description. In Condo Details → Pictures, use Shared areas to add or edit an area. Assign that exact name to shared photos. Each linked unit shows a separate Shared tile. A new name creates a separate area.
- Unit Pictures → Photo Tour and All Photos offer Download All for active unit and condo pictures and archived unit pictures. Pictures → Airbnb Photos → Download Airbnb saves the selected Airbnb photos once each without branding in Unit and Condo room folders. Airbnb Listing → Photos → Export Airbnb Photos retains the First 5, Unit and Shared layout. Export selected uses a one-time selection without changing labels and provides individual EN/ES copy buttons and a ZIP with up to 100 active full-size images, folders by area, global sequence numbers and Descriptions.txt. The download includes embedded photo metadata. Use only photos cleared for the listing. Legacy numeric edits are browser-only and are not rendered in this export. Nothing is sent to Airbnb.
- For shared uploads use Condo Details → Pictures. Unit Details → All Photos → Condo Pictures links to that condo. Unit and All views upload to the selected unit. Each unit automatically sees its linked condo pictures. A shared photo has one original, room, caption, alt text and archive state. Archive affects every linked unit. Restore recovers the saved channel selections. To remove a photo from a listing only, clear the corresponding label instead.
- Internal includes all active sources. Use listing labels or select several photos to populate Airbnb and HausIn. Select a channel, then drag to order or use the tile menu for moves and main picture selection. Each channel stores its own order and main picture per unit. These choices are independent of the source library's cover and sort settings. Existing unit labels are respected. Condo library labels never automatically select pictures for client units. The second local SQLite migration adds picture_channels on first use. No hosted infrastructure or shared MySQL changes are involved.
- Unit and condo galleries have independent order and cover choices. Re-uploading identical bytes in one gallery keeps the existing record. Archived is a separate Photo Tour group excluded from All Photos and channels. Moving unit photos there clears room assignments. Move them back to any saved room, Other or Unassigned. Confirmed Delete permanently removes all image bytes, metadata and links in one transaction while retaining the file ID and audit trail. SQLite can reuse freed space without immediately shrinking the database file. Shared condo deletion affects all linked units. Unit photo assignments use saved room IDs. Condo labels remain free text. Airbnb and HausIn can both be selected or both be empty and never grant access.
- Verify with `php -d memory_limit=512M vendor/bin/phpunit tests/Service/PropertyPhotos` and from frontend with pinned Node, `CI=true npm test -- --watch=false --runInBand PropertyPhotos unitOverview photoLibrary`. The API test uses an isolated synthetic kernel and SQLite. No application data or AWS access is needed.

### Existing services

- Local outgoing email goes to Mailpit.
- Development service configuration disables the S3 media update and delete listeners.
- No production cron jobs run on the Mac.
- Do not run integration commands that read external mailboxes or calendars unless that test is intentional.
- Do not run `doctrine:schema:update --force`. The production-derived schema has known drift, and the generated SQL includes destructive unrelated changes.
- Never commit `.env`, `.env.local`, JWT private keys, database dumps, or production credentials.

## Git workflow

See [Feature chat shortcuts](AGENTS.md#feature-chat-shortcuts) for `Start feature/<name>`, `Finish` and `Cleanup`. Finish supplies a PR summary. The owner opens the PR. Cleanup leaves shared Docker services running and retains the linked directory for archival.

Use short-lived feature branches and promote changes in this order:

```text
feature branch -> pull request into main (squash merge) -> local verification -> explicit production deployment
```

Merging into `main` does not deploy automatically. Database changes require a focused, reviewed Doctrine migration and a production backup before deployment.

The production deployment script builds the React application in `frontend/build/` and then publishes that build into Symfony's `public/` directory without deleting backend entry points or uploaded files. Generated frontend files in `public/` are ignored by Git; Symfony's `public/index.php`, `public/router.php`, and `public/.htaccess` remain versioned. The separate mobile S3 upload and CloudFront invalidation are still required after releases that change the frontend. The `deploy.sh` completion message covers the server deployment only. See [DEPLOYMENT.md](DEPLOYMENT.md) for the complete production procedure.

## Stop local services

```bash
docker compose --env-file .env.local -f compose.dev.yaml down
```

This preserves the MySQL Docker volume. Add `--volumes` only when intentionally deleting the disposable local database.

## Occasionally replace the local Docker database

The repository script `scripts/refresh_local_database.py` replaces **only** the
existing `owners2_dev` database in `owners2-mysql-dev` on `127.0.0.1:3308`.
It discards local testing data without creating a recovery backup. This is the
local-only exception documented in `AGENTS.md`; production rules remain in force.

1. Copy a trusted, complete plain SQL backup into:
   `/Users/topas/Library/CloudStorage/OneDrive-Owners2/4.CODEX/HausIn_Portal/Database_Refresh/incoming/`.
   Keep backups outside Git. Select an exact file; nothing watches this folder
   and the script never automatically selects the newest backup.
2. Stop the local frontend, backend, and any other database writers. Keep the
   Docker database running. Verify your ignored local environment still uses
   `APP_ENV=dev`, `127.0.0.1:3308/owners2_dev`, and
   `MAILER_DSN=smtp://127.0.0.1:1025`. Preserve the development S3 safeguards.
3. From this repository, validate the file and live Docker target without writes:

   ```bash
   python3 scripts/refresh_local_database.py \
     "/Users/topas/Library/CloudStorage/OneDrive-Owners2/4.CODEX/HausIn_Portal/Database_Refresh/incoming/owners2_dashboard_2026-11-26-02-30.sql" --check
   ```

4. Run the same command without `--check`. Review the displayed file and target,
   then type `replace owners2_dev` to authorize deletion and import.
5. Inspect local migration status with
   `php bin/console doctrine:migrations:status`. Review pending migration SQL
   separately before deciding to apply it. The script runs no migrations or
   fixtures. Existing backup accounts remain available for local login.
6. Restart the application using the commands above and check login, Bookings,
   and Housekeeping. If an import fails after deletion, the database can be
   incomplete: leave the application stopped, resolve the error and repeat the
   import from the same complete backup.

The command requires Python 3 and Docker. It verifies the pinned MySQL image,
loopback port, named development volume, Compose service, and database name.
After confirmation, a temporary import account receives privileges only on
`owners2_dev` and is removed afterward. Root creates/removes that account and
runs the fixed database drop/create statements. Production view `DEFINER`
clauses are changed in memory to `CURRENT_USER` with `SQL SECURITY INVOKER`
for local compatibility (views execute with the caller’s permissions); the
backup file is unchanged. Dumps selecting/creating databases, routines,
triggers, events, or file operations are rejected. This is a trusted-backup
workflow, not a sandbox for arbitrary SQL. Container credentials are read inside
Docker and never printed. SQL error output is suppressed because it can include
customer data; investigate failures locally without publishing raw diagnostics.

The Docker database is shared across worktrees using this container. Coordinate
with other local sessions before replacing it. Copying a backup does not import
it, and no old local database copy is retained.

### Requests handled by future Codex chats

When the owner asks **“Refresh the local database using [filename] in incoming,
then restart local”**, treat that as authorization to replace disposable local
`owners2_dev` from that exact backup, discard existing testing data without a
backup, and restart both local servers. Follow this sequence:

1. Resolve the exact filename inside
   `/Users/topas/Library/CloudStorage/OneDrive-Owners2/4.CODEX/HausIn_Portal/Database_Refresh/incoming/`.
   Do not select another file automatically. If it is missing, ask for the correct
   filename. Keep SQL backups and credentials outside Git.
2. Inspect ports 3000 and 8001 and identify each process and its working directory.
   Stop only servers belonging to the current worktree. If another worktree or
   application owns either port, report the conflict and ask how to proceed.
   Coordinate other database writers because the Docker database is shared.
3. Check this worktree's dependencies, local JWT keys, ignored environment files,
   Docker MySQL, and Mailpit using this guide. A new worktree may lack `vendor`,
   `frontend/node_modules`, `.env`, `.env.local`, or JWT keys. Reuse verified local
   configuration when appropriate; never copy production configuration. Preserve
   existing files and secrets. Before any Symfony command, verify the effective
   environment is `dev`, DATABASE_URL targets `127.0.0.1:3308/owners2_dev`, mail
   routes to Mailpit, and [property photo safeguards](#property-photo-safeguards) and legacy S3 protections remain active. Older local
   configurations may target `owners2_dev_20261105`: explicitly correct the local
   database name to `owners2_dev` for this workflow, without changing credentials.
   Do not print environment files or connection strings containing passwords.
4. Run `python3 scripts/refresh_local_database.py "<exact backup path>" --check`.
   If it passes and the local writers are stopped, run without `--check`. The
   owner's explicit refresh request authorizes entering `replace owners2_dev`
   at the script prompt; no additional chat confirmation is needed.
5. On failure, leave the application stopped and report it. Do not automatically
   retry a destructive import. On success, run
   `php bin/console doctrine:migrations:status` against `owners2_dev`. If migrations
   are pending or unavailable, report them and obtain a separate decision before
   applying migrations or restarting against an incompatible schema. Never use
   schema synchronization to resolve a mismatch.
6. With compatible schema, start both servers from this worktree using the pinned
   Node version, frontend port 3000, backend `127.0.0.1:8001`, and
   `O2_API_TARGET=http://127.0.0.1:8001`. Keep persistent sessions, verify both
   respond and the frontend API proxy reaches Symfony, and report both URLs.
   Do not run fixtures or create local accounts unless separately requested.

This request authorizes only the local refresh and restart. It does not authorize
production access, external integration tests, commits, pushes, PRs, or deployment.
