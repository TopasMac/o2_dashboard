# Private photo recovery

## Safety and scope

Follow the [matched backup and restore plan](operations/property-photo-backup.md) for daily protection, independent copy requirements and offline file verification.

Apply the reviewed schema Version20261227000600 after the configuration and media migrations. The local recovery rehearsal uses disposable MySQL, synthetic photos and a private disk. It does not validate live S3 access. Never set local DATABASE_URL to a hosted database. Do not restore or delete production files, change IAM or install scheduled jobs without the separate release authorization.

The dashboard and direct repository register the expected key and SHA-256 before uploading any variant. MySQL locks the intent while the upload runs. The final metadata transaction claims all variants together. A crash leaves a durable intent. A competing recovery that already reclaimed an intent prevents the late writer from committing. Application-level retries during a normal failure try to remove uncommitted objects immediately. A timed-out object may remain queued for one hour.

The explicit pilot transfer has separate recovery semantics. A staging import reserves its own generation. Preserve the verified source snapshot and rerun the same approved transfer with the same source digest. Investigate mismatches before resuming. The cleanup worker never sweeps the bucket. Historical objects without a recorded intent or deletion job require a separately authorized inventory comparison.

## Check health

Use the dashboard worktree and its configured PHP runtime. The default command reads MySQL only.

    php bin/console app:property-media:recovery

- Check the environment, active plus archived asset count and variant count. All retained photos should have an original, preview and thumbnail.
- Investigate incomplete assets, unqueued deletions, failed jobs and overdue jobs. Current uploads can appear briefly in pending. Review staging imports against the transfer log.
- A clean report cannot establish that the bytes exist. A full read requires an authorized file-access session. It consumes bandwidth and may take time. Pause concurrent edits for a consistent verification.

## Explicit development file operations

These commands access development S3. Use them only for an authorized storage check or recovery. The CLI requires the development marker to match the local database. The production kernel requires a separate production target, enabled storage, verified database and the restricted production role. Never use a development checkout to run hosted recovery.

    php bin/console app:property-media:recovery --verify --target=development
    php bin/console app:property-media:recovery --retry --target=development --limit=20

Verification checks keys, byte counts and SHA-256, including archived files. The S3 adapter also requires encryption and a version ID. The output reports the first 20 failed asset/variant identifiers. A failure can mean expired authorization, connectivity problems, a missing object or damaged bytes. Keep the original metadata intact during diagnosis.

Retry is a write operation. It handles at most 100 jobs per invocation. Old unreferenced intents become eligible after one hour. A committed asset reference with the same key and checksum releases only the intent. A conflicting checksum or inconsistent owner record requires review. Each committed deletion removes one verified current variant at a time and records progress separately. An explicit missing key or confirmed delete marker is safe to retry. A 403 is ambiguous under restricted permissions and remains a failure. Never broaden list permissions or clear the queue just to suppress an error.

Failed jobs back off from five minutes to six hours. Backoff controls eligibility on the next invocation. No scheduler is installed by this feature. A proposed release schedule is one bounded retry pass every five minutes, with monitoring of failed jobs, overdue counts and nonzero exit status. Review recurring jobs before enabling a schedule. Re-run the report after recovery and verify the affected assets.

## Recover a file or a database snapshot

1. Pause uploads, edits, imports and cleanup. Record the app revision, database identity, storage prefix, affected opaque IDs and the last known good time. Keep a fresh private backup of the current metadata and queue. Preserve local markers and both SQLite files for a pilot restore.
2. Check access and service health before assuming data loss. Cross-check the owner, assignment, archive state, object key, size and digest in the matching metadata backup. Check deletion history to avoid resurrecting intentionally deleted media.
3. For a missing or corrupt object, have the authorized storage operator locate a known-good historical version or independent backup. Verify the bytes against the recorded digest in isolation. Preserve the current version. Restore only the approved key as a new current version. The dashboard role does not manage historical versions. Previous S3 versions have limited retention and are not an independent backup.
4. For database recovery, rehearse the matched snapshot and object manifest in isolation before any live replacement. Include unit and condo parents, layouts, rooms, amenities, all media tables and the recovery journal at the same recovery point. Reconcile newer uploads, outstanding deletion jobs and staged imports before enabling cleanup. Never replay an old deletion queue blindly.
5. Check the metadata report and full file verification. Smoke-test admin access, room assignments, shared ownership, archived visibility, channel covers, previews and export. Resume reads and then writes only after reconciliation. Re-enable cleanup last.
6. For an application rollback, stop writers and retain the populated tables. MySQL DDL can partially commit. Inspect the actual schema before retrying either statement of the recovery migration. Its reverse migration refuses pending jobs.

## Offline rehearsal

Run `bash scripts/rehearse_property_configuration.sh --media` on the prepared local Docker Desktop environment. It checks journal rollback refusal, interrupted uploads, referenced-object protection, stale writes, corrupt and missing file detection, restoration from a verified copy, partial deletion retries and disposal of the fixture.
