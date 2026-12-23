# My Tasks — desktop and mobile contract

Backend implemented in migration Version20261218000100 and MyTaskController.
Desktop is available at /my-tasks under Management. Mobile V2 Admin Inicio uses the same API locally. Employee Tasks retirement is tracked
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
  and counts for overdue, today, upcoming, ongoing, backlog, no_due_date and all open tasks. Counts cover
  the owner's full open list. Default to open, page 1, limit 25. List items include latest_note_at, the original UTC timestamp of the latest remaining note or null when unavailable.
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
conversion. Open statuses are pending (Not started), in_progress and waiting. Order open tasks by due
date ascending, nulls last, then newest ID first for ties. The all view appends completed tasks followed by cancelled tasks before pagination. Search title,
description, notes or code. Support association, priority, status and date filters.
Display DD-MM-YYYY. Desktop entry is Management → My Tasks. Mobile Inicio and the task page load all open pages and derive dated lists and counts using business_date and task status independently of activity filters. Scheduled notifications follow separately.


## List parameters

| Parameter | Values |
|---|---|
| view | open (default), all, overdue, today, upcoming, ongoing, backlog, no_due_date, completed, cancelled |
| status | pending, in_progress, waiting, completed, cancelled |
| priority | normal, high |
| association | none, hausin, housekeepers, unit:42 (example) |
| q | Literal substring in title, description or notes, or exact MT code |
| page, limit | Positive integers up to 999999 and 100 respectively |

The optional action date is stored as due_date. Ongoing includes in_progress and waiting regardless of date.
Backlog includes only pending tasks without a date. The legacy no_due_date view includes all undated open tasks.
The dashboard groups view=open into Overdue, selected day, Ongoing and Backlog filters. Use the task editor to start work.
Undo restores the prior status.

Filters intersect. Use view=all for a status search across open and closed tasks.
Omit unused options. Invalid queries return 400. Dates use YYYY-MM-DD in JSON.
Title and description are single-line fields. Notes allow newlines.
Responses include association and a separate nullable unit_name. No owner IDs
are returned. All responses from the controller are private and uncached.

## Activity history

Version20261219000200 adds my_task_activity with a restrictive task foreign key. No historical task rows are rewritten.
GET /{id}, POST and PATCH include newest-first activity and status_seconds. Lists omit both.
Each entry contains kind (created, updated or legacy), at (UTC ISO timestamp or null), note and changes.
Only status changes use [before, after] pairs. Creation starts pending without a timeline event unless an initial note is provided. Existing creation and date metadata are filtered from the timeline. Each save writes at most
one new update entry for notes and real transitions, in the same transaction as the task.
The task owner controls read and write access. Automatic activity cannot be edited or deleted.

A supplied notes string appends an entry and becomes the current preview, even when the text repeats.
Omit notes to leave the preview unchanged. Explicit null clears only the preview. Search includes historical notes.
Older tasks show any original untimestamped note with unknown date.
That note is copied into history at the first tracked edit. Historical status transitions are never inferred.
status_seconds adds elapsed seconds across known intervals per status, including the current interval through read time.
It measures elapsed time, not hours worked. Unknown intervals are omitted.

## Note revisions

Version20261219000300 adds the private my_task_note_revision table. PATCH /{id}/notes/{entry}
accepts exactly note (nonblank text or null to remove) and revision (integer from the activity entry).
Entry 0 identifies an undated legacy note until first persisted. Reopen after a stale revision (409)
or missing note (404). The task owner lock serializes edits with normal updates. The previous text
and UTC change time stay internal. Only the current text is returned and searched.
Deleting a note hides an otherwise empty entry and preserves status transitions.
The latest remaining note supplies the list preview. The original activity time and position stay fixed.

## Completion-driven recurrence

Version20261219000400 adds nullable recurrence columns and a unique self-reference from successor to predecessor.
No scheduler, historical backfill or external caller is involved. Existing tasks have null repeat_rule.
POST or PATCH an open task with repeat_rule daily, weekly, monthly or yearly and a non-null due_date.
An existing action date may be used. PATCH repeat_rule never to stop. A changed frequency restarts the
schedule from the current action date. Save frequency changes before completion. Omit repeat_rule to
reschedule only this occurrence. Read-only repeat_anchor and scheduled_date retain the original calendar
anchor and this occurrence's scheduled position. next_date previews the next position, including past dates.
Monthly and yearly dates clamp to month end then recover the anchor day.

An open-to-completed transition creates one pending successor at the next scheduled date. Copy title,
description, association and priority with a new MT code and empty notes/history. Cancelling a recurring task
requires cancel_repeat skip (advance one) or stop (end the series). Waiting has no special generation logic.
An ordinary status or date update never advances the series. Never skip missed intervals automatically.

The service locks the owner-scoped row, records the transition and advances atomically. A unique previous_task_id
prevents duplicate successors. Only an untouched generated task has generation_state fresh. Reopening reserves that
successor as held and cancelled, invisible to reads, counts and writes. Closing again reuses its ID.
A changed successor blocks reopening with 409. Stopping after undo leaves the reserved row hidden.
No occurrence or user work is deleted. Activity remains limited to notes and status changes.

## Rollback

Retain Version20261219000400 and the occurrence links. Before reverting to code without recurrence support,
pause task changes and review active series, reserved rows and pending completions. Older code cannot advance schedules
or enforce reopening safeguards.


Retain the activity and revision tables and versions on rollback. Older code cannot log changes or display the history.


Revert the application code and retain the additive table and migration record.
The original table migration refuses rollback to protect history. Version20261219000100 expands the MySQL status check.
Resolve any waiting tasks before rolling back that constraint or reverting to code that excludes them from open views. Production rollout requires
the usual backup, release review and explicit authorization.
