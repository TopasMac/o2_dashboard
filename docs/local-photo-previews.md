# Local property photo previews

The release team completed AWS IAM and CORS setup, configured a dedicated identity and successfully verified live read-only previews using temporary authentication. The [dashboard startup workflow](../LOCAL_DEVELOPMENT.md#dashboard-photo-previews) enables this exception on trusted linked dashboard feature worktrees. The application itself defaults off. Database imports and cleanup never start a session.

## Access and verification

- The approved operator uses the dedicated identity to assume `HausInPropertyMedia-preview` with a short-lived session. Do not grant role assumption to dashboard users, existing application roles or the legacy development S3 bridge.
- The [role policy reference](operations/property-media-iam/preview-only.json) describes signed GET access to thumbnails and previews. The [CORS rule reference](operations/property-media-iam/preview-cors.json) covers GET from `http://localhost:3000`. CORS does not grant storage permissions. Routine local setup requires no IAM or bucket changes.
- After a policy or authentication change, arrange a separately authorized synthetic test. Check admin and non-admin access, expiration, revocation, wrong owners, checksums and cross-origin GET. Verify denials for listing, originals, writes, deletes, other prefixes and other buckets. Do not record signed links, response bodies, browser network exports or session credentials.

## Local session

The reviewed [Mac helper](../scripts/hausin_preview.py) runs outside Symfony. On the configured operator Mac only, install from a reviewed revision, never from an arbitrary feature branch. Verify that `~/.local/bin` is operator-controlled. With the backend stopped, run from the repository root.

```bash
/usr/bin/python3 -B tests/scripts/test_hausin_preview.py
install -m 700 scripts/hausin_preview.py "$HOME/.local/bin/hausin-preview"
cmp scripts/hausin_preview.py "$HOME/.local/bin/hausin-preview"
```

The helper is pinned to the primary checkout under `~/VSCODE/owners2_dashboard_dev/owners2_dashboard` and the isolated AWS CLI installation under `~/.local/hausin-previews/` with its own config and login cache. Do not copy these to worktrees. It verifies the dedicated user before assuming the preview role. Only the temporary role response is atomically written to the ignored, operator-owned `var/private/property-photos/preview-session.json` (0600). Never commit, copy or display it. The Symfony signer reads this file per request. Stopping the supervisor clears the worktree session without signing out the operator. No permanent credentials or machine-wide background job are required.

The normal admin API checks the local owner against the restored MySQL database. Gallery reads use session-local temporary tables. Other configuration screens retain their existing local sources and may differ from the snapshot. Private image requests verify the dedicated STS identity before signing one thumbnail or preview for 60 seconds. Anyone holding a URL can use it until it expires. The browser requests the image without dashboard credentials, verifies SHA-256 and uses the existing short-lived in-memory display cache. No photo library is mirrored. A missing object, changed checksum, expired role or blocked CORS request leaves the preview unavailable.

The preview mode blocks photo mutations, originals, ZIP operations and photo-dependent guide exports. Local listing drafts, guide progress and unrelated edits retain their usual behavior. Never use this mode for real photo management.
