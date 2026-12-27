# Dashboard photo request limits

Prepared locally. No production settings have changed. The existing application accepts raw JPEG, PNG and WebP bodies up to 20 MiB, 32 million pixels and 16,000 pixels per side. The importer accepts up to 25 photos, 128 MiB compressed and 128 MiB total extracted including metadata. Its binary POST also carries a JSON line under 512 KiB. Both preview and confirmation send the archive.

| Scope | Target |
| --- | --- |
| Unit or condo single upload | 20 MiB body |
| Unit or condo import | 130 MiB body including framing. Application ZIP limit stays 128 MiB |
| These POSTs only | PHP post_max_size 130M, memory_limit 512M and max_execution_time 120 seconds |
| Shared admission | Two simultaneous photo POSTs across the two desktop aliases. Excess requests receive 429 |
| Matched routes | Buffered FastCGI, 60 seconds client body idle, 180 seconds FastCGI send/read idle |

These are idle and PHP execution limits, not an end-to-end deadline. The endpoints use raw bodies, so upload_max_filesize and max_file_uploads do not need changing. Keep other hosts, PHP pools and the current global 100M limit unchanged. The 512M ceiling allows headroom for large rotated images. PHP does not necessarily account for native GD allocations. Two requests can consume about 1 GiB or more plus the other workers. Admission is before application authentication, so monitor 429s and keep existing protections.

## Local checks

Run `/usr/bin/time -l php -d memory_limit=512M scripts/rehearse_photo_limits.php` on the prepared Mac. The synthetic 20 MiB, 32 MP rotated JPEG and the 25-file, 134155189-byte ZIP preview passed. The test rejected a file one byte over limit, an oversized pixel count and a ZIP one byte over limit. Total peak resident memory across fixture creation and processing was about 404 MiB. The archive uses small padded JPEGs. This is not a production benchmark for 25 high-resolution photos or S3 throughput.

A disposable Nginx container passed syntax and HTTP Expect header checks for the 20 and 130 MiB thresholds, rejection one byte above each, and preservation of the 100 MiB export route limit. The header test did not send full bodies to FPM. Container cleanup was verified.

## Future release only

1. Obtain separate approval. Capture both active HTTPS dashboard virtual hosts, the actual upstream, inherited headers and controls, PHP-FPM settings and includes. Compare the proposed snippets with the active configuration. Stop if the hosts route differently, existing access controls would be lost, or a global or pool override conflicts. Do not enable this on the integration API, mobile or development sites.
2. Include http.conf once in the Nginx http context. Install hausin-photo-fastcgi.conf under /etc/nginx/snippets. Include locations.conf inside each matching desktop HTTPS /api/ location that dispatches to Symfony. Preserve the existing front controller, authentication headers, TLS and any extra FastCGI parameters. Nested locations define their own fastcgi_param set. Recheck route precedence and inherited limit_conn directives. Confirm no overlapping .user.ini, php_admin_value, outer proxy or FPM termination limits.
3. Validate the rendered configuration with nginx -t before a controlled reload. No global PHP configuration edit is proposed. Verify private temporary storage for both workers with at least 2 GiB free, plus normal database and log headroom. Monitor FPM worker RSS, queue depth, temporary files, request duration and 413/429/5xx responses.
4. In approved staging test authenticated and unauthorized requests, both hosts, both owner types, preview and apply. Include two concurrent high-resolution batches, a third rejected request, ZIP header overhead and requests above the limits. Require stable memory and successful verification of each stored variant. Test the dashboard and unrelated endpoints. If real batches exceed runtime, reduce batch size or use background processing before rollout.
5. On failure pause uploads, restore the saved virtual hosts and includes, validate and reload. Check recovery queues before retrying anything. Do not replay timed-out imports blindly.
