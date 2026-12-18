# My Tasks — desktop and mobile contract

Backend implemented in migration Version20261218000100 and MyTaskController.
Desktop is available at /my-tasks under Management. Mobile is pending. Employee Tasks retirement is tracked
separately in FEATURE_INVENTORY.md.

## Access and storage

Use one new Doctrine entity mapped to my_task. Require ROLE_ADMIN and a current
User. On creation set both user IDs to that user's ID. Every list, count,
detail and update must constrain assigned_to_id to the signed-in user. Never
use a configured admin ID, employee identity or a caller-supplied owner.
Return 404 for another admin's task. Test with two synthetic admins and one
non-admin even though only one admin is expected.

| Column | MySQL definition |
|---|---|
| id | INT AUTO_INCREMENT PRIMARY KEY |
| created_by_id, assigned_to_id | INT NOT NULL, each references user.id |
| title | VARCHAR(255) NOT NULL |
| description | VARCHAR(500) NULL |
| notes | LONGTEXT NULL |
| association_type | VARCHAR(16) NULL |
| unit_id | INT NULL references unit.id |
| due_date | DATE NULL |
| priority | VARCHAR(8) NOT NULL DEFAULT 'normal' |
| status | VARCHAR(16) NOT NULL DEFAULT 'pending' |
| created_at, updated_at | DATETIME NOT NULL, UTC |
| completed_at | DATETIME NULL, UTC |

Index (assigned_to_id, status, due_date, id) and the remaining foreign keys.
Use restrictive foreign keys. Enforce unit_id present only and always for
association_type = 'unit' with an explicit null-safe check. Verify selectable
units on assignment. Preserve historical links when editing unrelated fields.
No financial writes, Employee Task dependencies, uploads or reminder fields.

## Routes under /api/admin/my-tasks

- POST creates a pending task. Minimal JSON is `{"title":"Review invoice"}`.
  Return 201 with the saved task.
- GET lists the user's tasks. Return items, total, page, limit, business_date
  and counts for overdue, today, upcoming, no_due_date and all open tasks. Counts cover
  the owner's full open list. Default to open, page 1, limit 25.
- GET /{id} returns one task.
- PATCH /{id} updates supplied fields only. Return the saved task. Accept
  `{"status":"completed"}` for quick completion. Set completed_at once on entry
  to completed, preserve it on further edits and clear it when leaving completed.
  Reopen to pending. Cancel instead of permanently deleting.

Writable fields are title, description, notes, association, due_date, priority and on edit
status. Association is null, `{"type":"hausin"}`, `{"type":"housekeepers"}` or
`{"type":"unit","unit_id":42}`. Replace association as a whole. Null clears
description, notes, association or due_date. Reject malformed JSON with 400 and invalid
fields with 422. Return code derived from id (MT00001, minimum five digits),
unit label where applicable, ISO timestamps and calculated overdue flag.

Use America/Cancun for today. Compare YYYY-MM-DD dates without timezone
conversion. Only pending and in_progress are open. Order open tasks by due
date ascending, nulls last, then newest ID first for ties. The all view appends completed tasks followed by cancelled tasks before pagination. Search title,
description, notes or code. Support association, priority, status and date filters.
Display DD-MM-YYYY. Desktop entry is Management → My Tasks. Mobile and
scheduled notifications follow separately.


## List parameters

| Parameter | Values |
|---|---|
| view | open (default), all, overdue, today, upcoming, no_due_date, completed, cancelled |
| status | pending, in_progress, completed, cancelled |
| priority | normal, high |
| association | none, hausin, housekeepers, unit:42 (example) |
| q | Literal substring in title, description or notes, or exact MT code |
| page, limit | Positive integers up to 999999 and 100 respectively |

Filters intersect. Use view=all for a status search across open and closed tasks.
Omit unused options. Invalid queries return 400. Dates use YYYY-MM-DD in JSON.
Title and description are single-line fields. Notes allow newlines.
Responses include association and a separate nullable unit_name. No owner IDs
are returned. All responses from the controller are private and uncached.

## Rollback

Revert the application code and retain the additive table and migration record.
The down migration aborts to protect task history. Production rollout requires
the usual backup, release review and explicit authorization.
