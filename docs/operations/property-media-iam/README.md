# Production property media role change

Applied and verified on 2026-12-27 UTC under explicit authorization. Do not reapply during deployment or migration. Retain the private before-state separately. Future changes require a fresh comparison and approval.

## Phase 8E results

- Access Analyzer returned no findings for the three documents. The existing profile was associated only with the intended instance across the 17 enabled regions checked. The production media role had no instance profile. All three saved IAM documents matched these JSON files after application.
- All 64 S3 policy decisions matched expectations across the two roles. Coverage included current and historical objects, direct bucket access, separate production and development paths, and unrelated backup, mobile and CDN object paths. Unrelated workloads were not exercised live.
- The STS simulator returned implicit denial even with the intended conditions. This discrepancy remains unresolved. Live regional STS from the IMDSv2 instance succeeded with the exact expected session and rejected a different session name. Both roles were denied bucket listing.
- The approved single synthetic object passed conditional create, SHA-256 readback, AES256 and version checks, and conditional delete. The source role could not read it. The restricted role could not read a specified version. The production prefix had zero current objects afterwards. One noncurrent test version remains subject to the existing 30-day lifecycle and a delete marker may persist.
- Verification used the deployed PHP SDK via a transient CLI session. No application deployment, migration, feature activation or real photo transfer occurred. Recheck the deployed adapter during release.

## Exact changes

Account `147997122630`, regional STS and S3 in `us-east-2`. Preserve the instance profile. Use each JSON file as the complete policy document for the named operation.

| Order | AWS IAM operation | Role and policy | File |
| --- | --- | --- | --- |
| 1 | PutRolePolicy, replace existing inline policy | `HausInPropertyMedia-production` / `MediaObjects-production` | [production-objects.json](production-objects.json) |
| 2 | PutRolePolicy, add new inline policy | `owners2-ec2-s3-role` / `HausInPropertyMediaGuard` | [ec2-boundary-inline.json](ec2-boundary-inline.json) |
| 3 | UpdateAssumeRolePolicy, replace existing EC2 service trust | `HausInPropertyMedia-production` | [production-trust.json](production-trust.json) |

1. Narrow the dedicated role from production/* to production/media/* for GetObject, PutObject and DeleteObject. No list, historical version, ACL or bucket management grants.
2. Explicitly deny direct S3 use of the property bucket and its objects to the existing EC2 role, including both environments and version deletion. This is an inline identity policy, not a replacement IAM permissions boundary. Keep existing managed policies and all other buckets unchanged. Allow the single AssumeRole call with the named session and IMDSv2 credential condition.
3. Trust the named source role under the same conditions. Do not attach the target to an instance profile. Do not change development trust, AWS account settings, bucket policies, lifecycle, backups, CloudFront or existing EC2 service trust.

## Preconditions and impact

- Keep property writes and recovery stopped. Leave release switches off. Use an independently authorized administrator for IAM work. Confirm the account, role ARNs and IDs, source trust, attached and inline policies, boundaries, profiles, other instances and workloads sharing the source role, S3 access points and any other access paths. Verify the source role ARN has no additional path. All callers using that role lose direct access to this bucket. All workloads with qualifying source credentials could assume the restricted role. This is role-level separation, not process isolation. Stop for review if the role is shared beyond the intended workload or other jobs need this bucket directly.
- Recheck the Phase 8C baseline. The target was unattached, trusted only ec2.amazonaws.com and had one inline policy for current production objects. The source had AmazonS3FullAccess. Stop on drift, a preexisting guard name or additional target permissions. Capture the actual before-state privately for rollback, including decoded trust and policy documents. Never save credentials.
- Validate the proposed policies with AWS tooling before application. Check each applied document against the reviewed JSON before proceeding. No resource creation, live media test or release is implied.

## Verification after approval

- Simulate direct source access to both prefixes and the bucket. Require explicit denies including DeleteObjectVersion. Verify unrelated application, backup and mobile permissions are unchanged. Verify the target can manage only current objects under production/media/ and cannot list the bucket, access development or manage versions. Test both missing and incorrect session conditions. An IAM simulation alone cannot prove live trust or role assumption.
- Under separate authorization, verify the IMDSv2 instance identity, regional STS AssumeRole and the resulting caller identity from EC2. Never log STS response credentials. For a permitted read-only check on an empty prefix, a missing-key 403 cannot prove GetObject. A real write/read/delete probe requires its own approval, a unique synthetic key and an agreed plan for retained versions. Never test on a real asset.
- The adapter asks for a one-hour session named hausin-property-media and verifies the exact account, role and session before opening S3. Credentials stay in memory for that client. Long-running commands do not refresh a session. On expiry, stop and reconcile the journal before any retry. No fallback to the EC2 role or local profiles.

## Rollback

Keep the feature disabled. Restore the saved target trust first to stop new assumptions. Previously issued credentials can remain usable until expiry. Preserve the direct denial while investigating. Restoring the earlier target inline policy broadens its scope, so wait for sessions to expire and obtain approval before restoring the saved document. Removing the new source guard restores broad direct access through AmazonS3FullAccess. Do that only under explicit rollback authorization after checking the exact guard and prior state. Verify IAM documents, role isolation and other workloads after any rollback. Do not delete media or change the instance profile.
