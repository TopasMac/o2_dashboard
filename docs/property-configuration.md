# Property configuration • Phases 3A and 3B

The development dashboard can use MySQL for configuration and retain its SQLite photo library. No HTTP route, listener, cron job or migration invokes the new backfill. No photo files, area descriptions, contacts or listing data are transferred. Do not copy the pilot database into MySQL. The future cutover must verify owner IDs and map pilot room IDs to the new IDs before linking media.

## Storage contract

Doctrine migration Version20261227000400 adds five InnoDB tables. The DBAL adapter in src/Service/PropertyConfiguration owns them. They are outside ORM metadata. Reject any generated schema diff that proposes to remove them.

- unit_layout uses the existing unit ID. Null means unanswered. Zero bedrooms means studio. The optional parking answer applies only to assigned parking. Keep the condo's first-come and no-parking rules in the existing resolution layer.
- unit_room derives a stable active identity from unit, type and number. Bedroom 1 is the main bedroom. Removed rooms retire with their bed rows. Recreating a retired room allocates a fresh ID. Before media cutover, require explicit handling of assigned pictures when retiring rooms.
- unit_room_bed tracks quantities per bed type. Only sofa beds are accepted for living rooms.
- condo_configuration stores paired coordinates. condo_area keeps a stable ID per amenity code, including disabled amenities, with pool counts, parking policy, boolean answers and notes. Shared laundry access remains distinct from an in-unit machine. No coordinates are guessed from URLs.
- ConfigurationStore accepts full snapshots. Revision zero creates a snapshot. Later writes compare and increment the revision inside a transaction. For independent editors, merge the edited part into the full snapshot at the revision the editor opened. Never fill omitted beds, coordinates or notes with empty values during a partial edit.

## Local activation and recovery

This worktree opted in via the ignored file var/private/property-photos/mysql.enabled. The dev-only adapter checks 127.0.0.1:3308/owners2_dev before use. Other checkouts share this database but do not activate the bridge automatically. Keep the marker and library together. Never point an unrelated pilot or a different database snapshot at them.

For a new pilot, pause editing, back up both stores, check parent identities and compare the complete scope before any transfer. Apply only the reviewed migration locally with approval. LocalConfiguration::import copies complete plans, beds, amenity answers, notes, pins and existing revision numbers into empty destination records in one transaction. Run once, verify the stored snapshots and photo assignments, then enable the marker. Never run this automatically on startup or after restoring a snapshot. The legacy suggestion backfill is separate and was not run.

MySQL revisions govern the SQLite projection used by galleries, warnings and legacy readers. Active rooms are matched by owner, type and sequence. Local room IDs, names, display order and media links stay in SQLite. Map and amenity changes share a condo revision. The controller merges the unchanged part before saving. A stale MySQL write rolls back the pending SQLite edit.

The two databases cannot commit atomically. MySQL commits first. At library startup a newer MySQL snapshot is replayed through room validation. A missing or older MySQL revision blocks reads for that library. If recovery encounters a linked room it cannot safely remove, pause edits and reconcile using both backups. Compare snapshots after any restore, even when revision numbers match. For local rollback verify both copies and disable the marker only with writers stopped. Preserve populated tables and the original library.

## Local rehearsal

On macOS with Docker Desktop, the existing mysql:8.0.43 image and Composer dev dependencies, run `bash scripts/rehearse_property_configuration.sh`. This uses a labelled, loopback-only disposable container with in-memory storage and synthetic parents. It checks migration up, empty down, up again, dry run, repeat backfill, room identity, conflict handling, constraints, populated down refusal, transactional rollback and final empty down. Verify the cleanup message. The standard PHPUnit suite covers suggestion rules separately.

LayoutSuggestions::run() previews eligible IDs, unsupported types and fields to review. Only explicitly Active units with no end date and no layout qualify. The separate run(true) operation creates suggestions only. It locks source rows during the transaction. Studio and 1–4 Bdr are recognized. Full baths and capacity must be in range. Only matching non-sofa bed totals for a single sleeping room are proposed. Review all suggestions before treating them as authoritative. Legacy data remains unchanged. No automatic synchronization occurs if legacy values change later.

## Release handoff

Follow the [existing-data handover](property-release.md). Transfer the approved pilot before general suggestions and review a fresh preview on the target.

1. Follow DEPLOYMENT.md in the release chat with explicit authorization. Verify backup, target revision, InnoDB parent IDs (signed INT), table names, MySQL version and absence of conflicting tables. Review pending SQL and rehearse on a compatible snapshot before release. MySQL DDL can partially commit. Inspect any partial failure before retrying.
2. Deploy additive tables separately from data transfer and application activation. Verify foreign keys and checks. The migration alone creates no configuration rows. Review deletion workflows before inserting any data because foreign keys restrict parent deletion.
3. Schedule an approved, write-paused data rehearsal and review the preview report. Reconcile pilot records separately. Confirm admin access, legacy readers, photo dependencies and rollback before enabling the MySQL adapter. There is no production activation switch in this phase.
4. For application rollback stop configuration writes and retain populated tables. Empty down is only for a verified empty schema with writers stopped, a current backup and explicit approval. Do not force schema synchronization or delete legacy columns.
