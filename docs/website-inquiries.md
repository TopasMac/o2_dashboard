# HausIn website inquiries

The Spanish and English proposal and contact forms post JSON to the same-origin
`/api/public/website/inquiries` route. A 201 response means the inquiry and two
outgoing jobs committed together. An identical retry with the same UUID returns
200. The UUID stays in browser memory while the same form remains open.
Changed payloads with an existing UUID return 409. The public endpoint cannot
list inquiries or choose the sender, subject or internal destination.

For contact, proposal and broker forms, the staff notification goes from
`contact@myhausin.com` to itself. Graph skips the Sent Items copy for that
notification. Replying from the Inbox still addresses the visitor. Visitor
confirmations retain their Sent Items copy and direct replies to the contact mailbox.

## Dashboard inquiry notifications

After a new website submission and both email jobs commit, the web request can
create one High notification for the assigned administrator. Proposal, broker
and message forms produce Management Inquiry, Broker Inquiry and General Inquiry.
Development enables all three with the configured recipient or local admin 1
when unset. Production defaults to off. Only a newly inserted submission (201)
qualifies. Existing UUIDs, including retries after enabling, never trigger alerts.
There is no historical scan, mailbox polling or additional worker.

The dashboard list includes a name and short summary. The assigned admin can
open the original submission in the same environment through
`GET /api/notifications/{id}/inquiry`. Opening the dialog marks the dashboard
alert read. Retry repeats failed reads for explicitly opened inquiries. Archive
is manual. Outlook read status stays independent.

### Production activation and rollback

1. Follow the [standalone activation procedure](../DEPLOYMENT.md#standalone-activation).
   After server and dashboard deployment, record pending activation in
   [project status](../PROJECT_STATUS.md#pending-production-activations).
   Verify the existing inquiry, mail queue and notification tables. No new migration
   or public website publication is required. Coordinate separate approved mobile
   publication before activation and refresh open dashboard and mobile sessions.
   Older clients can mark a visible or tapped inquiry read without opening it.
   Check the web process has the intended
   positive `DASHBOARD_NOTIFICATION_ADMIN_USER_ID`. It must identify an enabled
   `ROLE_ADMIN` without `ROLE_POWER_AUTOMATE`. Production has no fallback.
2. With separate owner approval, back up the private configuration and set
   `HAUSIN_INQUIRY_NOTIFICATIONS=1` in the server's ignored `.env.prod.local`
   or equivalent web runtime environment. Only literal `1` enables it. Refresh
   the effective web configuration as needed and verify the flag and recipient
   without printing other settings. Preserve website access, Graph and mail timers.
3. Observe the next genuine submission of each type or get separate authorization
   for live test submissions, which send mail. Verify one High alert per new UUID,
   correct recipient and language, both mail jobs, staff Reply-To and visitor
   confirmation. Confirm the alert stays unread until opened, remains active until
   archived and leaves Outlook unchanged. Record sanitized evidence only.
4. If a notification fails, the inquiry and email jobs remain committed. Check
   PHP error logs for `Website inquiry saved but dashboard notification failed.`
   Verify the recipient and use the staff email to follow up. A failure or process
   interruption after commit can leave a missing alert. No automatic replay occurs.
5. To roll back notification creation, restore `HAUSIN_INQUIRY_NOTIFICATIONS=0`
   and verify the effective setting on all web processes. Existing alerts stay
   accessible. Preserve submissions and queued deliveries. Disabling the flag
   leaves the staff Sent Items correction in place.

## Development

Run the focused tests without connecting to MySQL or Microsoft.

```sh
vendor/bin/phpunit --no-configuration --bootstrap vendor/autoload.php tests/Service/WebsiteInquiryTest.php tests/Service/ContactGraphTest.php tests/Service/ContactInboxTest.php
```

For persistent local use first verify the shared owners2_dev database, coordinate
with other worktrees and apply only the reviewed website migration
`DoctrineMigrations\Version20261227000200`. The Inbox migration is independent.
Use the website servers described in LOCAL_DEVELOPMENT.md. Use synthetic details
only. Run `php bin/console app:website:deliver` in dev to drain up to 50 due
jobs into Mailpit at 127.0.0.1:1025. Review both languages at http://127.0.0.1:8025.
Dev and test cannot select Graph. Each environment reads only its own jobs.

## Release checklist

- Follow DEPLOYMENT.md with separate authorization. Review the additive migration,
  back up, migrate, refresh Symfony caches and confirm the POST route.
  On rollback stop delivery and retain the inquiry tables.
- Configure the site host to reverse proxy the exact POST path over HTTPS to
  the Symfony backend before any static fallback. Preserve JSON, status and
  client IP through trusted infrastructure. Verify client IP handling before
  launch so the proxy does not share the 20/hour IP quota across visitors.
  The email quota is five per hour. Apply edge bot protection and request size
  limits. Keep request bodies and SQL parameters out of logs. Review the privacy
  notice, retention and staff access to inquiry data and backups.
- Verify the existing delivery timer and certificate described below. Do not
  add a second scheduler. No Power Automate flow is involved.
- Monitor nonzero exits, overdue jobs and jobs with eight attempts and no
  accepted_at. Investigate exhausted jobs before manually requeuing.
  Staff and visitor jobs retry independently. An ambiguous network failure
  after provider acceptance can cause a duplicate. Graph acceptance does not
  guarantee final delivery. Verify delivery and replies with approved addresses
  before switching DNS.

## Search and privacy

Default builds include noindex on every page. Before launch confirm the controller
name, full business address, provider disclosures and privacy contact. Use
HAUSIN_LEGAL_ADDRESS only to override the published address at build time. Only for
the approved public build set HAUSIN_INDEX_SITE=true. Serve /robots.txt,
/sitemap.xml and /hero.jpg directly. Check the Spanish and English canonical
URLs and link previews after publication. Review old Wix links
for redirects and submit the sitemap to search engines after launch.

## Connected preview

**Production mapping verified 2026-12-31.** The branch named `preview` now serves [www.myhausin.com](https://www.myhausin.com/) with indexing enabled. Its Amplify hostname redirects to www. Follow the [production publishing procedure](../DEPLOYMENT.md#3a-astro-website-publishing-separate-authorization).

For the original preview on 2026-12-27 the owner manually published `HausIn-connected-d120ec3.zip` to
[Amplify preview](https://preview.d16mi1r492iouw.amplifyapp.com/) on branch
`preview` of `hausin-website-preview` (`d16mi1r492iouw`, `us-east-1`).
Wix and DNS were unchanged. That build allowed public submissions with indexing disabled.

- Source was the `website/` archive from `d120ec3`, Node 26.15.0, `npm ci` and
  `PUBLIC_FORM_DEMO=false HAUSIN_INDEX_SITE=false npm run build`.
  The ZIP contains the contents of `dist/` with `index.html` at its root.
  SHA-256 was `cd12879181b80afa7e42b964ce6d3788c965460660c3db2d63a212f6a1106c46`.
- Preserve the existing exact Amplify 200 rewrite from
  `/api/public/website/inquiries` to
  `https://dashboard.myhausin.com/api/public/website/inquiries` ahead of
  the `/<*>` 404 fallback to `/404.html`. Do not forward other API paths.
- Production `.env.prod.local` supplies `HAUSIN_WEBSITE_ACCESS=public` to
  PHP-FPM and the worker. Both forms accept any valid visitor address subject
  to validation and quotas. The optional single-address mode requires a
  separate decision and matching web and worker settings.

### Delivery operations

The separate HausIn - Communications certificate expires **2027-12-27 at
06:38:08 UTC**. Rotate before expiry. Only the public certificate was registered
in Microsoft Entra. Keep the source in root-only `/etc/owners2/website-graph/`.
Systemd supplies credentials via `LoadCredential`. The wrapper
`/etc/owners2/website-delivery.sh` uses temporary mode 0600 copies on tmpfs.

The enabled `owners2-website-delivery.timer` triggers the oneshot
`owners2-website-delivery.service` every minute as `www-data`. It runs
`app:website:deliver --env=prod --no-debug --no-interaction`. Keep
`HAUSIN_WEBSITE_SEND=1` and `HAUSIN_GRAPH_DIRECTORY` confined to the worker.
`HAUSIN_GRAPH_IMPORT=0` and no Inbox schedule was installed. The checkpoint
remained at revision zero. Check timer activity and the last service result
without running the worker manually or printing credentials.

### Acceptance evidence

All four HTML pages and the inquiry script matched the artifact. Pages retained
noindex. Invalid payloads returned JSON with HTTP 422 through both the preview
and direct endpoint. The owner submitted one proposal and one message. Two
inquiries produced four jobs. Graph accepted both staff and visitor messages
on the first attempt with no pending jobs. The owner confirmed receipt in both
personal and business mailboxes. This did not test Inbox synchronization.

## Rollback

For a website rollback, restore the previous approved production build and its fallback as recorded in [project status](../PROJECT_STATUS.md). Preserve the inquiry rewrite and DNS. Simulation alone does
not disable the API. To pause production separately with authorization, set
`HAUSIN_WEBSITE_ACCESS=closed` for both processes, stop the timer, check for
in-flight delivery and verify effective settings. Preserve records and review
queued and accepted messages before resuming.
