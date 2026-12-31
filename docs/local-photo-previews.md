# Local property photo previews

The release team completed AWS IAM and CORS setup, configured a dedicated identity and successfully verified live read-only previews using temporary authentication. This development feature remains off by default. Normal startup, database refresh and cleanup never activate it. Live use requires separate owner approval under the property photo safeguards.

## Access and verification

- The approved operator uses the dedicated identity to assume `HausInPropertyMedia-preview` with a short-lived session. Do not grant role assumption to dashboard users, existing application roles or the legacy development S3 bridge.
- The [role policy reference](operations/property-media-iam/preview-only.json) describes signed GET access to thumbnails and previews. The [CORS rule reference](operations/property-media-iam/preview-cors.json) covers GET from `http://localhost:3000`. CORS does not grant storage permissions. Routine local setup requires no IAM or bucket changes.
- After a policy or authentication change, arrange a separately authorized synthetic test. Check admin and non-admin access, expiration, revocation, wrong owners, checksums and cross-origin GET. Verify denials for listing, originals, writes, deletes, other prefixes and other buckets. Do not record signed links, response bodies, browser network exports or session credentials.

## Local session

Authentication is manual. The application does not renew credentials. When the session expires, previews become unavailable until the operator obtains fresh temporary credentials through the approved process.

After approval only, use the normal loopback Symfony command with the process-only environment variable `HAUSIN_LOCAL_PHOTO_PREVIEWS=1`. Never persist this flag in shared configuration. Use the normal React dev server at http://localhost:3000 without a LAN proxy. Leave `development-s3.enabled` absent. No configuration bridge or media generation marker is required.

The signer expects a private current-user regular file at `var/private/property-photos/preview-session.json` with mode 0600 containing the temporary STS AssumeRole JSON response for the dedicated role. Provision it outside the web application in an approved session. Do not use static keys, an existing write-capable profile, a production application session or the old pilot login. Replace expired sessions atomically. Stop the opt-in process, remove only that session file and restart normally to return to local galleries.

The normal admin API checks the local owner against the restored MySQL database. Gallery reads use session-local temporary tables. Other configuration screens retain their existing local sources and may differ from the snapshot. Private image requests verify the dedicated STS identity before signing one thumbnail or preview for 60 seconds. Anyone holding a URL can use it until it expires. The browser requests the image without dashboard credentials, verifies SHA-256 and uses the existing short-lived in-memory display cache. No photo library is mirrored. A missing object, changed checksum, expired role or blocked CORS request leaves the preview unavailable.

The preview mode blocks photo mutations, originals, ZIP operations and photo-dependent guide exports. Local listing drafts, guide progress and unrelated edits retain their usual behavior. Never use this mode for real photo management.
