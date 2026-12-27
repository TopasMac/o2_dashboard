# HausIn Communications Inbox

The certificate client is limited in code to the contact@myhausin.com Inbox by Exchange object ID. Keep Exchange application RBAC scoped to this mailbox. Review Entra API permissions separately because application grants are additive. Leave Power Automate report delivery, Airbnb imports and website previews independent.

Run `php scripts/verify_contact.php` only for an authorized live check. It signs a short-lived assertion using OpenSSL with the external development key in `~/.config/hausin/graph/`, requests a token and selects only the Inbox folder ID. Do not enable HTTP tracing. Keep private.pem owner-only alongside certificate.pem. For production generate a distinct key and certificate on the production host and register only its public certificate on HausIn - Communications.

## Import is off by default

Before enabling, approve access and retention for personal mail, review and apply Version20261227000100 through the release process, and disable SQL parameter logging and debug profiling. No scheduled task is installed. The CLI command `app:communications:sync-inbox --no-debug` requires process environment HAUSIN_GRAPH_IMPORT=1, HAUSIN_GRAPH_DIRECTORY (absolute external certificate directory) and HAUSIN_GRAPH_SINCE_UTC (approved first import date YYYY-MM-DD at midnight UTC). The first successful page fixes that cutoff. Subsequent runs resume from the database. Protect backups, cursor URLs and message payloads. Treat all message content as untrusted. Never render raw HTML.

Each run processes at most ten pages. Retry transient failures after backoff. On HTTP 410 inspect the expired checkpoint before a separately approved reset of cursor_url to NULL with a revision increment, retaining since_utc and message history. Outlook deletions and moves retain local history. No attachments, sending or read-state writes. No mailbox content is exposed through dashboard routes.
