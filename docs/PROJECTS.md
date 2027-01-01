# Projects

Open **Projects** in the sidebar or **More → Projects** on a phone. A Keeper creates a board and gives it a permanent key, for example `WKS`. Choose the project name to switch boards or add another one.

## Work an issue

1. Use **＋ Issue** or add directly to a column. Give it a summary, an assignee and an optional due date. To start with a date, open a day in Calendar and choose **Issue due this day**.
2. Drag a card onto another card to put it before that card, or onto a column to put it last. On a phone, swipe across the board, tap a card, and use **Status** and **Place before**.
3. In the editor, link a parent or blockers, add a checklist, record estimates, and attach web links. **Save changes** saves these fields. A separate **Post** sends a comment or logs work in minutes. **Copy link** gives a direct address such as `/projects/WKS-1`.
4. Use **Mine** or search by key, title, description, release or label. **Filters** includes saved household filters, archived issues and bulk changes to assignee, status or sprint. Bulk changes affect up to 100 matching issues on the current tab. The entire edit fails if a work limit would be exceeded.

A Keeper can rename columns, add or reorder intermediate steps, set limits, and archive or restore the project in **Settings**. A zero limit is unlimited. The first and last columns keep their To do and Done meanings when renamed. Move all cards, including archived cards, out of a column before removing it. Blockers flag a card for attention. They do not prevent a move.

## How it fits into Hearth

| Action | Result |
|---|---|
| Assign a board issue | It appears in the person's Tasks and the Keeper's family list on its start date, or immediately without one. It stays there until finished. Backlog items stay out of Tasks. |
| Add or change a due date | The open issue appears as an all-day deadline in the signed-in Calendar, including backlog issues. Open the day and select the title to edit the issue. |
| Tick the item in Tasks or move the card to Done | The deadline disappears. The completed task remains visible for the rest of that household day. Unticking returns it to its prior status. |
| Archive an issue or a project | Its tasks and deadlines disappear. Restore it to bring them back. |

Dates follow the household time zone. The board refreshes every 30 seconds while visible, except during edits. If another person saved first, close and reopen the editor to review the latest version before reapplying changes.

Deadlines and tasks are views of one local issue. No Google or Nextcloud event is written. Project work does not create recurring chores, streaks, chore marks or wall announcements. The login-free kitchen wall stays unchanged.

## Plan and review a sprint

Plan dates and a goal under **Sprints**, then assign issues to the sprint from their editor or with a bulk edit. Starting a sprint moves its backlog items to the first column. Only one sprint can be active on a board. Closing a sprint snapshots delivered points and scope at close, keeping finished issues and returning unfinished work to the backlog. **Reports** shows workload, release progress, velocity and recent changes.

## Access, storage and API

All signed-in family members can see all projects and collaborate on issues, shared filters and sprints. Only Keepers can create or configure boards. Guests have no project access. A person's bound token needs `projects:read` for visibility, `projects:write` as well for changes, and `projects:keeper` with a live Keeper for administration. Reading or marking through Tasks also requires the corresponding Tasks permission. Existing calendar-only and task-only keys gain no project visibility.

The SQLite migration runs when the updated server starts. Each board is a versioned document in `projects_boards`. Its array order is the card order. The API returns all boards including activity and is sized for a household. The existing backup includes `projects/boards.json`. Older exports without this file open with no projects.

| Route under `/api/m/projects` | Purpose |
|---|---|
| `GET /state` | Read boards, people, viewer ID and household date. |
| `POST /boards` | Create with `name` and `key`. |
| `PATCH /boards/:key` | Submit the current `revision` and one `action`. Stale revisions return HTTP 409. |

See [the server schemas](../server/modules/projects/model.ts) for request types and [integration tests](../test/projects.test.ts) for examples. The module has no Jira account dependency, migration importer, JQL interpreter, automation builder, file uploads or per-project access lists.
