# Property data release handover

**Protect the existing pilot.** The new property versions below are for a reviewed destination. The local pilot already has these tables under different migration IDs. Do not migrate it in place. Follow the [readiness review](property-readiness.md).

The rehearsal uses a read-only local snapshot, a disposable MySQL database and a private disk. Only the production CLI exposes the transfer. No HTTP endpoint, startup import, scheduled job or deployment hook invokes it. The package is private property media. Keep it outside Git and public directories.

## Prepare locally

Pause local edits. From the opted-in development worktree run `php scripts/prepare_property_release.php`. The command checks the local database, disabled legacy external writes and the pilot identity. It uses current MySQL metadata. The original SQLite copy supplies image bytes only when their size, SHA-256, dimensions and MIME type match the current manifest. This workflow never reads development S3. Stop and reconcile missing copies, changed owners, pending recovery or a changed pilot scope.

The command creates a new ignored directory under var/private with a restricted ZIP, JSON report, review worksheet and minimal local rehearsal data. Use only pilot.zip for the later transfer. Keep fixture.json, review.json and units.csv on the local machine. Independently retain the approved ZIP checksum and compare the manifest digest against a fresh export if there have been intervening edits. ZIP timestamps can differ even with an identical manifest.

Rehearse with `bash scripts/rehearse_property_configuration.sh --release var/private/property-release-XXXXXXXXXXXX` using the actual generated folder. Confirm cleanup. The fixture includes legacy layout fields and IDs, with synthetic names outside the pilot. Only the disposable database receives writes. Room and area IDs deliberately start at different offsets. Tests include wrong parent refusal, metadata and byte comparison, repeated execution, rejection of a stale review, preservation of existing columns and refusal to overwrite a later edit.

## What moves

The pilot is unit 1 (5aLia_13) linked to condo 3 (5aLia). Require an active, unended unit with that identity. The package carries the saved layout and beds, condo amenities and notes, coordinates, 13 unit and 7 shared photos, all three variants of each, original filenames, bilingual captions and visual descriptions, area descriptions, channel membership, ordering, covers and recommendations. Room type plus sequence and condo amenity code replace source foreign keys. Existing business fields, contacts, door codes, Wi-Fi credentials, bank details, historical audit logs and deleted files are outside the transfer. Preserve the original creator IDs only after verifying their production identities. The transfer records new pilot-import events. It never publishes to a listing or a website.

## Future release order

1. Use DEPLOYMENT.md and the Release & Deployment chat. Obtain explicit authorization for the exact production changes. Verify the approved code, backup, rollback point, account, database, target role, prefix, parent identities and source creator IDs. Review migrations 20261227000400, 20261227000500 and 20261227000600 and check for schema drift. DDL may partially commit. Keep writers and recovery jobs paused throughout the transfer.
2. After separate approval for secure delivery, stage only the private ZIP outside web roots. Verify the independently approved SHA-256. Never trust a checksum supplied only alongside an untrusted ZIP. Recheck that configuration, gallery, channels and enabled amenities are still current. Stop on differences.
3. Follow the CLI procedure below. A first preview checks the target and refuses existing configuration or media conflicts. An existing matching import verifies destination metadata and all files. Stop on conflicting data.
4. With transfer approval, run the pilot before any general suggestions. New objects are journaled, then configuration, metadata, assignments and events commit together. Inspect the result. A failed verification after commit needs reconciliation, not a blind retry. Reopening an unchanged package verifies all 60 files without duplicating them. Check the dashboard before continuing.
5. Use the backfill operation on the target for a **new** preview. Review eligible IDs, skipped types, incomplete fields, new condo IDs and the plan digest. Never reuse the local preview as authorization. On separate approval, apply the backfill using its own approval value. A change to the planned writes aborts the transaction. Active units without end dates or saved layouts receive suggestions only. Studio and 1–4 Bdr are supported. Capacity and bathrooms require valid values. Bed assignments require a single sleeping room, trusted types and matching totals. Unsupported types remain untouched. Missing condo profiles get unanswered settings, no coordinates and no invented amenities. Existing profiles are skipped. Original unit and condo columns remain intact.
6. Confirm no further eligible records on repeat preview and compare historical data to the pre-release baseline. Check both dashboards, warnings, admin access, shared ownership, exports, media status and archive behavior. Verify that no public delivery was enabled. Resume writers and recovery only after the release owner signs off.

For rollback pause writes, retain populated tables and objects, and follow the [media recovery procedure](property-media-recovery.md). Never drop populated tables, delete shared files or replay a stale recovery queue as a shortcut.

## Restricted CLI procedure

These commands are for an authorized release operator on the approved host. Never use them against the local pilot. Verify the backup and restore plan, installed migration history, creator identities, EC2 role and exact environment before proceeding. Keep traffic, other writers and cleanup paused. The advisory lock serializes release commands only. Set the approved HAUSIN_PROPERTY_DATABASE and enable HAUSIN_PRODUCTION_MEDIA only within the approved release window. The dashboard build switch is separate.

Stage the approved file at var/private/property-release/pilot.zip relative to the deployed project. Use a private directory (0700) and regular file (0600) owned by the operator, with no symlinks. Ensure the location is outside web roots. Set REVIEWED_DATABASE and REVIEWED_SHA256 from independent approved records. Keep all output private. Even preview contacts the production database and STS and can read existing S3 objects. A fresh preview cannot prove upload permission.

Run only the pilot preview first.

```sh
php bin/console app:property:release pilot --env=prod --no-debug --target=production \
  --database="${REVIEWED_DATABASE:?}" --sha256="${REVIEWED_SHA256:?}"
```

Confirm the server UUID, database, pilot ZIP hash and creator IDs. Check each ID against the intended person in both systems. The command checks for an enabled administrator and excludes automation accounts. It cannot establish that the same ID belongs to the same person across databases. The top-level approval digest binds the preview to these destination identities, the package, operation and proposed changes. It detects drift and does not grant authority. Do not pipe a generated value directly into an apply call.

Only after explicit approval for this exact pilot preview, repeat the same invocation with both `--apply` and `--approve="${REVIEWED_PILOT_APPROVAL:?}"`. A successful first write returns `transferred`. Repeat without either option and require `verified` before moving on. Confirm the dashboard and all 60 variants.

Preview the other properties separately.

```sh
php bin/console app:property:release backfill --env=prod --no-debug --target=production \
  --database="${REVIEWED_DATABASE:?}" --sha256="${REVIEWED_SHA256:?}"
```

Review the plan and obtain independent approval for the top-level `approval` value. The nested plan digest alone cannot authorize an apply. Repeat the backfill invocation with `--apply` and `--approve="${REVIEWED_BACKFILL_APPROVAL:?}"`. Require `applied`, then preview again and require `complete`. Review any skipped IDs separately. Retain the reviewed result and remove the staged copy under the approved release retention procedure.

Exit 2 indicates invalid arguments. Exit 1 indicates a failed check or operation. After any write attempt, assume a partial or committed result is possible until reconciled. Preserve the package and queues, inspect [recovery status](property-media-recovery.md), and stop before retrying. Never change migration records, clear a queue or replace a package simply to get past a check.
