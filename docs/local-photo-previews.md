# Local property photo previews

This is an inactive development integration. Normal startup, database refresh and cleanup never activate it. Live use requires separate owner approval under the property photo safeguards. No infrastructure has been changed by adding the code or policy examples.

## Before activation

- Review the current bucket policy, encryption, trust policy and CORS rules separately. Use a new dedicated role named `HausInPropertyMedia-preview` in the existing media account. Trust only an explicitly approved operator with a short-lived authenticated session. Do not grant role assumption to dashboard users, existing application roles or the legacy development S3 bridge.
- The [proposed role policy](operations/property-media-iam/preview-only.json) is the only intended grant. Use a matching permissions boundary and verify effective denials for listing, originals, writes, deletes, other prefixes and other buckets. The [proposed additional CORS rule](operations/property-media-iam/preview-cors.json) is a single rule to review alongside existing rules. Do not replace existing configuration. CORS does not grant storage permissions.
- Verify in a separately authorized synthetic live test before using real images. Verify admin and non-admin requests, expiration, session revocation, wrong owners, checksums, cross-origin GET and denied operations. Do not record signed links, response bodies, browser network exports or session credentials.

## Local session

After approval only, use the normal loopback Symfony command with the process-only environment variable `HAUSIN_LOCAL_PHOTO_PREVIEWS=1`. Never persist this flag in shared configuration. Use the normal React dev server at http://localhost:3000 without a LAN proxy. Leave `development-s3.enabled` absent. No configuration bridge or media generation marker is required.

The signer expects a private current-user regular file at `var/private/property-photos/preview-session.json` with mode 0600 containing the temporary STS AssumeRole JSON response for the dedicated role. Provision it outside the web application in an approved session. Do not use static keys, an existing write-capable profile, a production application session or the old pilot login. Replace expired sessions atomically. Stop the opt-in process, remove only that session file and restart normally to return to local galleries.

The normal admin API checks the local owner against the restored MySQL database. Gallery reads use session-local temporary tables. Other configuration screens retain their existing local sources and may differ from the snapshot. Private image requests verify the dedicated STS identity before signing one thumbnail or preview for 60 seconds. Anyone holding a URL can use it until it expires. The browser requests the image without dashboard credentials, verifies SHA-256 and uses the existing short-lived in-memory display cache. No photo library is mirrored. A missing object, changed checksum, expired role or blocked CORS request leaves the preview unavailable.

The preview mode blocks photo mutations, originals, ZIP operations and photo-dependent guide exports. Local listing drafts, guide progress and unrelated edits retain their usual behavior. Never use this mode for real photo management.
