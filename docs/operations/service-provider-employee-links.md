# Service Provider employee links

## Scope

`feature/tulumHK` adds optional unique `service_providers.employee_id`, referencing Employee. External providers remain unlinked. Existing provider IDs and Service Job assignments are retained. No account, password, platform-access flag, contact/banking field or employment record is created or changed.

Linked providers show an Employee badge linking to their focused Employees row. The directory exposes only the linked employee ID. An employee “Include in Service Providers” toggle and shared-field inheritance are future work; neither is part of this release.

## Included release configuration

`Version20261202000300` carries exactly the requested configuration, independently of the local database:

- Link Rosario's existing active Playa/Both provider to her Housekeepers/Cleaner employee in Playa del Carmen.
- Link Jovita's existing active Tulum/Both provider to her Housekeepers/Cleaner employee in Tulum.
- Exclude unit 51, verified as Mayakoba_102C in Playa del Carmen, from Rosario's cleaning activity and cleaning actions. Explicitly assigned Service Jobs at that unit remain accessible.

Employee and provider IDs are resolved in the target database using verified unique names/short names, division, area, city and provider coverage. No local employee/provider IDs are assumed. Missing, ambiguous, inactive or conflicting matches abort before any configuration SQL is queued. Already-correct links and exclusions are safe to reapply.

This migration performs only two guarded provider-link updates and one conditional cleaning-exclusion insert. It does not insert/update/delete Service Jobs, cleaning records, financial transactions, User accounts or credentials. Local dummy jobs and test records are not exported or included. Synthetic fixture code in automated tests does not run during deployment.

## Local state — December 2, 2026 (America/Cancun)

| Person | Existing provider ID | Employee ID |
| --- | --- | --- |
| Rosario | 3 | 8 |
| Jovita | 4 | 4 |

Rosario employee 8 has the unit-51 cleaning exclusion. These IDs are local verification evidence only. Four migrations are applied to `127.0.0.1:3308/owners2_dev`: 249 executed, zero pending/unavailable. The fourth migration revalidated the already-created local links/exclusion without replacing them.

The original local configuration snapshots remain outside Git in temporary storage: `/tmp/tulumHK-provider-links-before-20261203-031422.json` and `/tmp/tulumHK-cleaning-exclusions-before-20261203-043117.json`. They contain IDs/links only, are mode 0600, and may be removed by the OS. They are not production backups.

## Production rollout — verified 2026-12-03 (America/Cancun)

The owner verified release #127 at `5b84dca`, all four migrations applied, provider 3 → employee 8, provider 4 → employee 4, and employee 8 → excluded cleaning unit 51. Desktop and mobile smoke tests passed. See [the full release record](mobile-service-job-agenda.md).

For subsequent rollouts, follow [DEPLOYMENT.md](../../DEPLOYMENT.md) for explicit production authorization, current backup, exact target revision, reviewed SQL, rollback and mobile publishing. Inspect the target identities before deployment; never bypass migration guards to force a match. The normal migration run applies the schema and the three requested configuration changes. No separate copying of local database records is needed. Merging into main does not deploy.

If any identity differs or a link conflicts, stop and reconcile it through an explicitly authorized, reviewed change. Do not automatically unlink/reassign another employee/provider, create duplicates, reactivate accounts or change credentials.

## Rollback

All four migrations retain their schema/configuration on application rollback and refuse destructive down operations. Removing links or the exclusion requires a separately reviewed operation against the exact target with the previous values retained. Keep the registered UTC type available for schema-introspection tools while its column remains.
