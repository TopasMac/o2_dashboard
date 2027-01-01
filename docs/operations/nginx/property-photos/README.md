# Dashboard photo request limits

Verified on 2027-01-01 for dashboard release `f5735f8` (#250). The existing application accepts raw JPEG, PNG and WebP bodies up to 20 MiB, 32 million pixels and 16,000 pixels per side. The importer accepts up to 25 photos, 128 MiB compressed and 128 MiB total extracted including metadata. Its binary POST also carries a JSON line under 512 KiB. Both preview and confirmation send the archive.

| Scope | Production setting |
| --- | --- |
| Unit or condo single upload | 20 MiB body |
| Unit or condo import | 130 MiB body including framing. Application ZIP limit stays 128 MiB |
| Unit or condo restore | 130 MiB per POST including framing, up to eight 128 MiB chunks per 1 GiB backup for preview and again for confirmation |
| Unit or condo backup | Inherited 100 MiB request limit. The ZIP is the response. |
| These POSTs only | PHP post_max_size 130M, memory_limit 512M and max_execution_time 120 seconds |
| Shared admission | Two simultaneous photo POSTs across the two desktop aliases. Excess requests receive 429 |
| Matched routes | Buffered FastCGI, 60 seconds client body idle, 180 seconds FastCGI send/read idle |

These are idle and PHP execution limits, not an end-to-end deadline. The endpoints use raw bodies, so upload_max_filesize and max_file_uploads do not need changing. Keep other hosts, PHP pools and the current global 100M limit unchanged. The 512M ceiling allows headroom for large rotated images. PHP does not necessarily account for native GD allocations. Two requests can consume about 1 GiB or more plus the other workers. Admission is before application authentication, so monitor 429s and keep existing protections.

## Production routing and recovery

Only HTTPS POSTs on `dashboard.myhausin.com` and `dashboard.owners2.com` use the host and method map in `/etc/nginx/conf.d/hausin-photo-limits.conf`. Each dashboard virtual host rewrites the unit and condo photo routes, including `/import`, `/backup` and `/restore`, to internal locations before body-size checks. The live snippets are `hausin-photo-locations.conf` and `hausin-photo-fastcgi.conf` under `/etc/nginx/snippets/`. The latter restores the original URI for PHP 8.3-FPM. The global limit and other hosts were unchanged.

Nginx validation and reload passed with existing TLS protocol warnings. Header-only checks on both hosts verified the restore and import boundaries and rejection above the single upload, backup and unrelated route limits. These checks sent no photo bodies. At preflight, 22 GiB was free and the web worker could create private staging under `var/`. See [archive limits](../../../PHOTO_PACKAGE.md#recovery-requirements) for temporary space and transfer requirements.

The production secret in the protected `.env.prod.local` supplies Symfony `kernel.secret` for encrypted property backups and short-lived Unit Inventory PDF signatures. Earlier file contents and read permissions were preserved. A root-only recovery copy and pre-change configuration snapshots are on EC2 under `/etc/owners2/photo-backup-pre250-b7pf7m21/`. On 2027-01-01 the owner verified that a separate private Bitwarden copy matched production after sync and readback. The local archive reader then used the hidden field in that verified entry to open a synthetic ZIP created with the production key. Both metadata and image bytes matched. Repeat this check after moving the recovery copy. A similarly named note alone does not establish key identity. Never put the key in Git, logs, tickets or a property ZIP.

Preserve the working secret during an application or Nginx rollback. Restoring the entire old environment file would remove it. Losing or replacing the key prevents reading earlier archives and invalidates outstanding signed links. With separate rollback approval, restore only the affected Nginx files, validate and reload, then recheck both hosts. Verify key continuity privately and use synthetic data to check signed links and archive recovery.

## Local checks

Run `/usr/bin/time -l php -d memory_limit=512M scripts/rehearse_photo_limits.php` on the prepared Mac. The synthetic 20 MiB, 32 MP rotated JPEG and the 25-file, 134155189-byte ZIP preview passed. The test rejected a file one byte over limit, an oversized pixel count and a ZIP one byte over limit. Total peak resident memory across fixture creation and processing was about 404 MiB. The archive uses small padded JPEGs. This is not a production benchmark for 25 high-resolution photos or S3 throughput.

A disposable Nginx container passed syntax and HTTP Expect header checks for the 20 and 130 MiB thresholds, rejection one byte above each, and preservation of the 100 MiB export route limit. The header test did not send full bodies to FPM. Container cleanup was verified.

## Future configuration changes

1. Obtain separate approval and capture the active virtual hosts, includes and upstream settings. The adjacent repository `.conf` files are earlier design examples. Installing them over production would omit the host-specific internal routing and backup and restore support.
2. Compare the live host and method selection, location precedence, authentication headers, TLS and FastCGI parameters before applying changes. Keep integration, mobile and development sites outside this scope.
3. Validate the rendered configuration with nginx -t before a controlled reload. No global PHP configuration edit is proposed. Verify private temporary storage for both workers with at least 2 GiB free, plus normal database and log headroom. Monitor FPM worker RSS, queue depth, temporary files, request duration and 413/429/5xx responses.
4. In approved staging test authenticated and unauthorized requests, both hosts, both owner types, preview and apply. Include two concurrent high-resolution batches, a third rejected request, ZIP header overhead and requests above the limits. Require stable memory and successful verification of each stored variant. Test the dashboard and unrelated endpoints. If real batches exceed runtime, reduce batch size or use background processing before rollout.
5. On failure pause uploads, restore the saved virtual hosts and includes, validate and reload. Check recovery queues before retrying anything. Do not replay timed-out imports blindly.
