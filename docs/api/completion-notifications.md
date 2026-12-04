# Completion notifications

HausIn posts completed cleaning and Service Job events to the shared Power
Automate flow. The flow uses the `environment` label to prefix local messages
with [TEST]. The HTTP trigger allowlist authorizes the DEV and PROD Entra service
principals.

## Enable locally

Apply migration `Version20261203000200` to the verified local `owners2_dev` only.
It creates `completion_notification` and baselines existing completed tasks as
`historical`, without sending them. The migration is forward-only: retain the
ledger on application rollback. Previously reopened records with all completion
audit fields already erased cannot be identified by the baseline.

The ignored, permission-0600 `.env.powerautomate.local` contains:

```dotenv
HAUSIN_PA_ENABLED=1
HAUSIN_PA_TENANT_ID=
HAUSIN_PA_CLIENT_ID=
HAUSIN_PA_CLIENT_SECRET=
HAUSIN_PA_TRIGGER_URL=
```

Development reads this file and sends `environment: local`. The Symfony
`prod` environment reads `/etc/owners2/completion-notifications.env` and sends
`environment: production`. Tests read neither file.

On EC2, provision the same variable names with the PROD app credentials and
shared trigger URL. Keep the file outside the checkout and grant read access
only to the PHP-FPM and retry command service identities (for example,
root-owned mode 0640 with a dedicated group). Provision with
`HAUSIN_PA_ENABLED=0`. Apply the ledger migration through the reviewed release
process before enabling. The command can be invoked once per minute from an
explicitly authorized production schedule using `APP_ENV=prod`.
Symfony uses an uninstrumented HTTP client to keep secrets and bearer tokens out
of profiler traces. The Entra scope is
`https://service.flow.microsoft.com//.default`.

## Completion and delivery

- A logged-in employee completing a cleaning is credited using their linked
  Employee, displayed with short name. Admin normal checkout/owner completion
  retains Rosario/Jovita defaults and the Playa unit-51 Admin exception.
- `done_by_user_id` records the authenticated actor. `completion_recorded_at`
  retains its UTC audit meaning; it is not repurposed as reported time. New
  cleaning completion `done_at` uses Cancun time, including checklist submission.
- The ORM completion listener records the first completion in the same database
  transaction as the completion audit. Legacy cleaning controllers that flush
  status before audit are captured only when the new audit timestamp is flushed.
- Admin completions are suppressed based on role. A later worker completion
  after reopening is a separate event.
- An event ID contains the task type, task ID and a random suffix. Each new
  completion gets a new ID. The dispatcher reuses the saved payload and ID on
  retries. Existing ledger rows keep their IDs. Historical completions are
  never queued by the migration.
- Reopening preserves the cleaning and reconciliation IDs. The existing
  accounting policy continues to determine whether the cleaning has a linked
  transaction. The main cleaning edit, complete and checklist submission
  routes lock the cleaning through their database writes.

- Non-admin completion payloads snapshot unit ID/name, actor ID/name, performer
  ID/name, notes, status and timestamps. Cleaner notes come from the latest
  checklist; job notes are `worker_notes`, separate from assignment instructions.
- Successful HTTP requests attempt one pending delivery on kernel termination,
  after commit. Requests ending with HTTP errors do not dispatch. Concurrent
  dispatchers serialize using a MySQL advisory lock. No network call occurs while
  the ORM completion transaction is active.
- HTTP 200 with `{"status":"received"}` marks an event delivered.
  Timeouts, HTTP 429 and HTTP 5xx can retry after one and five minutes,
  with a three-attempt total limit. A longer Retry-After applies up to one
  day. Other HTTP errors and invalid acknowledgements mark the event failed.
  Run the existing command to process due events:

```bash
php bin/console app:deliver-completion-notifications
```

The command processes up to ten due events. Failed events stay in the ledger
for review. The integration preserves completed tasks regardless of delivery
outcome. If Telegram accepts a message and the HTTP acknowledgement is lost,
a retry can send the same event again. The flow can accept the new event ID
format as a string and requires no deduplication store for this rollout.

## Verification and manual test

Automated tests cover payloads, Admin/missing-actor suppression, first-record
uniqueness, rollback, task-ID collisions, retry backoff, acknowledgement checking,
Entra request headers/scope, and legacy split-flush capture. The ledger migration
is tested on a separate disposable MySQL instance, never the shared snapshot.
A synthetic queued event was acknowledged by the DEV flow during initial connectivity testing. HTTP status classification is verified with simulated responses. No real task
was completed for that connectivity check.

Log in locally as a Cleaner, complete a synthetic pending cleaning with notes,
and check OPERATIONS__JobCompleted run history. Expect one event with the
cleaner's employee short name and authenticated user. Check an Admin completion
creates a suppressed ledger entry and no flow run. Reopen and complete as a worker to verify a separate
event with the same task ID. Repeat with an assigned synthetic Service Job.
Checklist testing must not upload files to S3. Do not use real production
callbacks, records or credentials for local verification.
