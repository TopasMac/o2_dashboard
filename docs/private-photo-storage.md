# Private property media • local architecture

The opted-in local dashboard uses MySQL metadata and private S3 objects under hausin-property-media/development/media/. Only development administrator routes serve them. Neither startup nor migrations upload files. The explicit CLI transfer verifies owners and all three variants.

The ignored mysql.enabled and development-s3.enabled markers in var/private/property-photos select the bridges. The latter pins the ready import generation. The dashboard projects metadata into media.sqlite for gallery queries. Uploads are staged during the SQLite transaction. The committed projection contains no image payloads. MySQL revision checks reject stale writes.

Pause writers before recovery. Preserve MySQL, both SQLite files, markers and versioned objects together. Removing only the development marker while stopped returns to the old library.sqlite snapshot and hides subsequent media changes. Reconcile changes before resuming writes or replacing owners2_dev.

## Production storage boundary (disabled)

ProductionStorage exposes ConfigurationStore independently of the photo switch. Both require the production kernel and a MySQL database matching HAUSIN_PROPERTY_DATABASE. The default is empty and blocks access. The production photo service additionally requires HAUSIN_PRODUCTION_MEDIA set to the literal 1. Leave it at 0 pending release review. No startup import or automatic IAM configuration exists.

ProductionS3 obtains the owners2-ec2-s3-role instance session through IMDSv2, checks the account and EC2 session with regional STS, then assumes HausInPropertyMedia-production for one hour. Only the verified assumed session can sign production/media/ requests. The adapter has no direct S3 fallback. The [IAM changes and live verification](operations/property-media-iam/README.md) passed the synthetic file check. Application activation remains separate.

## Dashboard integration

The React build flag REACT_APP_HAUSIN_PROPERTY_DASHBOARD=1 enables the desktop UI for administrators in a production build. The backend checks the production flag and database setting independently at route matching, then verifies the actual database on access. Leave the switches disabled until the separate release review. Rebuild the Symfony production cache for changed routing services. The local development pilot keeps its existing marker behavior.

MysqlWorkspace uses a second, nonpersistent PDO MySQL connection to the same schema. It requires CREATE TEMPORARY TABLES and capacity for the extra connection. The temporary unit_room shadows the durable table only on this connection. Never reuse it for ORM or authoritative writes. MySQL drops editing tables on disconnect. The main connection owns durable configuration, media revisions, channels and events. A fresh database needs no media seed. The first committed edit creates a revision row, while transferred photos keep their original generation and object keys. Native uploads use temporary streams for bytes. The PHP temp directory needs private writable space. Thumbnails and previews read exact owner records directly. No production route uses the local SQLite files or AWS CLI.

The dashboard reuses gallery validation, shared ownership, room descriptions, ordering, package imports, exports and warning logic. The local rehearsal exercises both storage paths using synthetic images and verifies a unit and shared photo export. Before release verify the database permissions, connection limits, private temp capacity, feature switches, EC2 identity, browser flows and recovery on an approved staging environment. Never use the production adapter with the pilot schema.

Use one dashboard writer path per environment. Do not mix direct repository mutations or the development projection with an active production workspace.

## Storage and ownership

Version20261227000600 adds the upload journal and deletion retry schedule. Read the [recovery procedure](property-media-recovery.md) before retrying jobs or restoring a snapshot.

Version20261227000500 follows the [configuration migration](property-configuration.md). These DBAL tables are outside ORM metadata. Reject schema diffs that remove them.

- media_import reserves a generation per source manifest. A retry of the same staging batch reuses immutable objects. A completed retry verifies the original manifest without writing. Use a new empty fixture for a changed source.
- media_asset retains the original source ID, one unit or condo owner, active or archived status, revision, creator, filename, captions and visual descriptions in both languages, labels, guide recommendation and gallery and tour order. Duplicate original hashes are scoped by owner. Deletion releases the duplicate constraint.
- media_variant holds checksums, byte counts, MIME types, dimensions and opaque storage keys for original, preview and thumbnail. The uploaded final image is the original. Bytes are kept outside MySQL. PrivateDisk uses a private directory outside public, exclusive staging files and atomic links. It verifies SHA-256 on read. Maintain a trusted application-owned parent directory.
- Room assignments resolve by unit, type and sequence. Amenity assignments resolve by condo and stable amenity code. Composite foreign keys prevent cross-owner assignment. media_description holds bilingual copy independently from photos. Review custom or unmapped areas and legacy image adjustments before transfer.
- media_channel holds independent Internal, Airbnb and HausIn selections, order and at most one cover per channel and unit. References to condo photos use the same asset. Membership writes, listing reads and unit file reads check the current condo. Labels and recommendations confer no publishing rights.
- media_event retains activity including events for already deleted files. media_cleanup queues irreversible object removal. Archive and delete clear selections. Restore does not automatically relist. Only the owner context can change state with a matching revision. Deletion clears descriptive text and filename while retaining an audit tombstone. Run cleanup only after commit. Failure leaves a retryable job. Backups have separate retention.

## Verification and next steps

Run `bash scripts/rehearse_property_configuration.sh --media` on the prepared local Docker Desktop environment. It uses synthetic images and a disposable MySQL 8.0.43 database with temporary objects. It checks empty rollback, failure after staging, retry, repeat import, shared ownership, condo reassignment, archive, restore, deletion, cleanup and refusal of populated rollback. Verify cleanup output. No shared database or pilot writes are needed.

A separate local rehearsal used a private copy of the current pilot and temporary configuration parents. It verified 20 photos, 60 variants, 13 room links, seven condo photos, bilingual metadata, recommendations, area description counts, audit counts and Internal gallery order and cover. The source SQLite checksum was unchanged. No retained second library exists.

Before production, review background cleanup and orphan reconciliation, credential delivery, concurrent writes and matched database and object recovery. Keep populated tables on rollback. MySQL DDL can partially commit. Production requires separate review and authorization.
