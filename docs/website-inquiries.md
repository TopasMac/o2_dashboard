# HausIn website inquiries

The Spanish and English proposal and contact forms post JSON to the same-origin
`/api/public/website/inquiries` route. A 201 response means the inquiry and two
outgoing jobs committed together. An identical retry with the same UUID returns
200. The UUID stays in browser memory while the same form remains open.
Changed payloads with an existing UUID return 409. The public endpoint cannot
list inquiries or choose the sender, subject or internal destination.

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
- Generate the separate production certificate on the production host as
  described in communications-inbox.md. Configure only the delivery process with
  HAUSIN_GRAPH_DIRECTORY and HAUSIN_WEBSITE_SEND=1. Keep debug off.
  Schedule `php bin/console app:website:deliver --env=prod --no-debug` every
  minute after authorization. No Power Automate flow is involved.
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
URLs and link previews after the public domain switches. Review old Wix links
for redirects and submit the sitemap to search engines after launch.

## Restricted hosted testing

Set HAUSIN_WEBSITE_ACCESS on both the web application and delivery worker to the
single approved visitor email address. Missing or invalid configuration closes
hosted forms. Never place the address in Astro environment variables or the ZIP.
Use PUBLIC_FORM_DEMO=false and HAUSIN_INDEX_SITE=false for the connected preview.
Restrict preview access separately because the email filter alone does not
authenticate the tester. Verify other addresses return 403 and no jobs are queued.
After separate public launch authorization, change HAUSIN_WEBSITE_ACCESS to
the literal public on both processes. To pause, set it to closed on both.

### Amplify preview cutover

Keep the simulation deployed until the restricted backend is verified. Build from
website/ with PUBLIC_FORM_DEMO=false HAUSIN_INDEX_SITE=false npm run build.
Archive only dist contents with index.html at the archive root. On the isolated
preview app, preserve existing rules and add an exact 200 rewrite before any
fallback from /api/public/website/inquiries to
https://dashboard.myhausin.com/api/public/website/inquiries. Confirm POST bodies
and response codes pass through before relying on the rewrite. A 200 HTML
fallback is a failure. Do not expose the backend to other preview paths.

Check a synthetic unauthorized address first (403), then one approved submission
per form and language (201). Replays of the same IDs should return 200. Confirm
four records and eight jobs before authorizing delivery. For a controlled test,
run the worker once with only the reviewed jobs pending, without installing cron.
Confirm receipt separately in both mailboxes. Disable the worker and close access
after testing. Restore the simulation ZIP and remove only the preview rewrite
if the test needs to be rolled back. Leave Wix and domain records unchanged.
