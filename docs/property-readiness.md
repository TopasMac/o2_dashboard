# Property dashboard release review

**Hold release.** This offline review compares the feature worktree with cached origin/main at 352832f. The branch is five commits behind that reference. Recheck the current remote before integration. The release record on that reference reports that Doctrine already executed the two website migrations below. No production state was queried.

## Phase 8A local integration

A temporary source tree combined cached main with the feature worktree using a three-way merge for overlapping files. This did not move either branch. The website migrations are unchanged. Their IDs end in 00100 and 00200. The isolated pilot had used those same IDs and 00300 for property tables. Leave 00300 unused.

| New property version | Purpose |
| --- | --- |
| 20261227000400 | Unit layouts and condo profiles |
| 20261227000500 | Private media metadata |
| 20261227000600 | Recovery journal |

**Protect the existing pilot.** Never run a general migration, downgrade or ledger sync against that database. Its execution records do not describe the website tables. Keep the private ZIP, database, original files, storage markers and configuration together. If a local transition is needed, first back up the complete source and rehearse a separate destination with the correct baseline. Confirm any changes since the export before considering replacement. Never mark a migration executed from its number alone.

The release fixture loads only the relevant migrations. When both website files are present, it uses Doctrine to apply them, reconnects to model a separate deployment, seeds synthetic records and requires exactly the three property migrations next. Verify that the output reports five preserved website tables. Zero website tables indicates a property-only run. Zero pending applies to this explicit set, not the entire historical chain.

Recheck the remote baseline before the eventual PR. The production-only CLI passed a disposable database rehearsal. Hosted identity, privileges and recovery remain unverified. Follow the [transfer handover](property-release.md).

## Before enabling writes

Review the [dashboard upload limits](operations/nginx/property-photos/README.md) and [independent photo backup](operations/property-photo-backup.md) before rollout. Local boundary and restore checks passed. Both live configuration and an independent matched restore remain pending.

- Follow the current main DEPLOYMENT.md. Review the exact release diff including untracked files. Exclude local exports, credentials, private photos and marker files. Server, mobile and Astro release approvals are separate.
- Verify a matched database and object recovery point and rehearse restoration. Record the previous code revision. Verify PHP dependencies, upload limits, private temporary capacity, MySQL temporary table permissions and connection headroom.
- The [production role changes](operations/property-media-iam/README.md) passed live synthetic verification. Retain the STS simulator discrepancy in the release record and verify the deployed adapter and independent recovery access before activation.
- Validate the expected database name, backend switch and frontend build switch in [storage instructions](private-photo-storage.md). Keep writers paused during migration and transfer. The production storage adapter needs the backend switch enabled for file operations. Restrict traffic during that window. Check role restrictions even with the UI switch off.
- Verify admin actions and denial for other roles, operational lookups, calendar, portfolio, shared photos, archive, deletion and exports. Compare the pilot with the latest approved source before transfer. Check all 60 files, both owners, mapping, ordering and descriptions before general backfill.
- Assign an operator for [recovery](property-media-recovery.md), alert handling and bounded retries. On failure pause writes and retries, preserve evidence and populated tables, disable the feature, restore the approved application revision and reconcile file and metadata state before resuming. Never drop tables to roll back the UI.

## Offline verification before integration

- Symfony container lint passed. PHPUnit ran 448 tests with 436 passing and 12 skipped.
- Node 20.19.3 ran 96 suites. 94 passed on the first run. ServiceJobs and SeeBookings.layout each exceeded the five-second limit once. All 20 tests in those two suites passed on a separate run with a 60-second timeout. No test settings changed in source.
- Default and dashboard-enabled React builds completed with warnings. These working-tree builds embed the previous commit ID and are unsuitable for release.
- The private pilot ZIP still matches SHA-256 aa95cc34cfcf6a455b6b8dd47f3892adcf8d0e99cb53afac645c0ba435b5cef1. This verifies the prepared file only. The combined rehearsal also checked the transferred copies against the manifest.
- Remote freshness, live privileges, backup restoration and browser checks against an integrated release remain unverified.

## Combined verification at 352832f

Symfony container lint passed with synthetic local settings. PHPUnit ran 461 tests with 449 passing and 12 skipped. Disposable MySQL 8.0.43 verified two website ledger entries, three additional property entries, five preserved website tables, repeat transfer, all 60 file variants, recovery and rollback safeguards. The initial run stopped because MySQL had implicitly committed the website DDL while Doctrine still reported a transaction. Reconnecting before the property deployment resolved this in the fixture. The transfer still refuses an active transaction. Container cleanup was verified.

## Phase 8B CLI verification

The combined source tree passed development and production container lint using local synthetic settings. PHPUnit ran 462 tests with 450 passing and 12 skipped. The disposable MySQL rehearsal exercised the command with private disk storage, checked lock contention, disabled and changed creators, stale plans, separate approvals, repeat behavior and 60 file variants. It preserved all five website tables. No AWS or hosted database calls were made.
