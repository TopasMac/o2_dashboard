# Independent photo backup and recovery

Proposed operating plan. No backup jobs, IAM grants, storage resources or retention rules were activated. Require separate budget, destination, privacy and change approval. Keep original source files and the private pilot package until independent recovery has passed.

## Decision

- Keep the existing 30-day noncurrent version lifecycle for prompt file recovery. Protect the full hausin-property-media bucket with a daily periodic AWS Backup recovery point in a dedicated encrypted vault in us-east-2. Retain local points for 7 days. Copy each point to a separate recovery account with 35-day retention. This includes development objects, previous versions and delete markers. Confirm consent and cost for that scope. The retention of deleted data can extend beyond 35 days while versions continue to be included in later points.
- Keep a matching encrypted MySQL snapshot, recovery manifest and integrity record in the recovery account under the same 35-day policy. Use a separate restricted destination for these files with independently controlled encryption keys and retention. The existing daily SQL dump alone is insufficient. Verify its completeness and consistency before reusing it. Do not grant the dashboard, instance profile or media role access to recovery storage or keys.
- Use dedicated backup, copy and restore identities. Permit only approved copy-in from the source. Require a separate MFA-protected recovery operator for restore. Review vault access, key recovery, retention protection and deny destructive permissions to source operators. In particular the instance profile currently has broad S3 permissions. Do not put the only backup in another bucket accessible through that profile.
- Confirm a second AWS account in the same AWS Organization, eligible region, cross-account backup support and available keys. If unavailable, use an independently administered encrypted offline repository outside the production account for the matched manifest, database and all current ready and archived variants. Verify it with the same drill. A same-account recovery point alone does not meet this plan. No irreversible lock or organization-wide setting is authorized.
- Target at most 24 hours of lost changes and recovery within four hours for the current portfolio. These are objectives to measure in a drill. The release operator owns alerts until a named backup owner is assigned. Review storage and request costs monthly, including development data, versions, restores, copies and KMS.

## Matched recovery point

1. Schedule a daily quiet window coordinated with the existing 02:30 server-local database job. Confirm timezone and actual completion. Take another matched point after major imports and before destructive work. Pause photo and property writers, imports and cleanup. Check recovery status, retain queue state and stop on pending or inconsistent work. Never infer a matched snapshot from timestamps alone.
2. Capture a consistent database backup including legacy parents, users, configuration, assignments, channels, all media tables, events, migration history and recovery journal. Generate the following report from that same snapshot or its isolated restore. Save the count separately. Export the second result as private ASCII TSV without column headers. A missing variant must fail verification.

```sql
SELECT COUNT(*) FROM media_asset WHERE state IN ('ready','archived');

SELECT a.id, a.generation, v.variant, v.object_key, v.checksum, v.byte_size
FROM media_asset a
LEFT JOIN media_variant v ON v.asset_id = a.id
WHERE a.state IN ('ready','archived')
ORDER BY a.id, v.variant;
```

3. While the source is quiescent, establish the S3 snapshot and record a consistent recovery boundary. Keep writes paused through source capture unless a tested version-pinning procedure guarantees the same set. If the window is impractical, require a tested alternative before automation. Record UTC, release SHA, database backup ID and SHA-256, manifest SHA-256, asset count, source recovery point and completed destination copy ARN. Store this record independently from the restored files. Resume writers after consistent capture. Verify copy completion separately.
4. Alert on failed, partial or expired jobs, missing keys, mismatched counts, failed verification or no completed matched copy within 24 hours. Notify the designated operator immediately. Retain the last known-good pair during investigation. Include checks of copy and key access, not just source job status.

## Restore acceptance

Before relying on backups, after material changes and quarterly, restore a matched pair into isolated MySQL and a new private, blocked-public-access bucket. Disable mail, external integrations, writes and cleanup. Never restore directly over live data. Keep any extra versions, pending objects and tombstones outside the verification directory. Reconcile discrepancies and review intentional deletions since the snapshot before any promotion.

Recreate the manifest and count from restored SQL and compare both with the independently retained record. Stage the matching current production/media objects in a clean, protected local directory using their opaque basenames. Check every object, including archived photos. For a nonempty snapshot run from the repository root with the approved values.

```sh
python3 -B scripts/verify_property_restore.py "$MANIFEST" "$RESTORED_MEDIA" \\
  --sha256 "${APPROVED_MANIFEST_SHA256:?}" --assets "${APPROVED_ASSET_COUNT:?}"
```

Require exactly one original, preview and thumbnail for every asset, with the correct key, size and SHA-256. Empty prelaunch databases require a separate zero-count check. Check rooms, shared ownership, bilingual text, covers, channel order and archive visibility using an isolated application. Measure elapsed recovery time and document discrepancies. Follow the [recovery procedure](../property-media-recovery.md) before separately approved live recovery. Keep cleanup disabled until the recovery journal is reconciled.

Local checks used a synthetic test suite and all 60 files of the 20-photo pilot ZIP with synthetic generation IDs. This did not test an actual vault copy, database dump or hosted restore.

## AWS references

Review [S3 backup scope and versioning](https://docs.aws.amazon.com/aws-backup/latest/devguide/s3-backups.html), [cross-account requirements](https://docs.aws.amazon.com/aws-backup/latest/devguide/create-cross-account-backup.html) and [isolated restore options](https://docs.aws.amazon.com/aws-backup/latest/devguide/restoring-s3.html) before provisioning.
