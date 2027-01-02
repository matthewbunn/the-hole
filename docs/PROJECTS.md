# Projects

Open **Projects** in the sidebar or **More → Projects** on a phone. A Keeper creates a board and gives it a permanent key, for example `WKS`. Choose the project name to switch boards or add another one.

## Work an issue

1. Use **＋ Issue** or add directly to a column. Give it a summary, an assignee and an optional due date. To start with a date, open a day in Calendar and choose **Issue due this day**.
2. Drag a card onto another card to put it before that card, or onto a column to put it last. On a phone, swipe across the board, tap a card, and use **Status** and **Place before**.
3. In the editor, link a parent or blockers, add a checklist, record estimates, and attach web links. **Save changes** saves these fields. A separate **Post** sends a comment or logs work in minutes. **Copy link** gives a direct address such as `/projects/WKS-1`.
4. Use **Mine** or search by key, title, description, release or label. **Filters** includes saved project filters, archived issues and bulk changes to assignee, status or sprint. Bulk changes affect up to 100 matching issues on the current tab. The entire edit fails if a work limit would be exceeded.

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

### Timeline and sprint burndown

**Reports → Timeline** shows four weeks at a time. Choose a starting day, step through the weeks, or jump to today. Each bar spans the issue's start and due dates. A lone date occupies one day. Select a row to reschedule it in the editor. Unresolved blockers are listed by issue key. Expand **Outside these weeks** to jump to another date, or **Unscheduled** to give a card its first date.

**Reports → Sprint burndown** compares remaining work with a steady pace to the planned end. Choose points or issue count. The change log records the starting scope and remaining work, then tracks changes to those totals. Use the issue count when the team does not estimate points. Changes made on the same day share one horizontal position. Checking and reopening a task updates the chart. Closing freezes it before incomplete cards return to the backlog. An older active sprint starts recording at the next edit. Past activity has no reconstructed estimates.

## Custom fields and repeating work

In **Settings → Custom fields**, a Keeper can add up to 24 optional fields per board. Choose text, number, date or dropdown. For a dropdown, enter one option per line. A field keeps its values when renamed. Update saved queries that refer to the previous name. Clear existing values, including on archived issues, before changing a field type or removing it.

For recurring work choose **Repeat on completion** and a due date in the issue editor.

- Completing the card on the board or in Tasks creates one successor. Daily, weekly and monthly schedules skip missed dates. Monthly work due on January 31 moves to the last day of February and then March 31.
- The new card keeps its duration and the assignee if they still have access. Without a start date the next card starts on its due date. Checklist boxes reset. Sprint membership, blockers, comments, attachments and logged time stay with the old issue. Creation rules apply.
- The successor enters To do if there is room. Otherwise it goes to Backlog, where it still has a Calendar deadline but stays off Tasks. Reopening the original preserves its successor and completing it again does not create another copy. Follow **Next occurrence** to change or stop the repeat.

## In-app notifications

Choose **Watch issue** in Activity. Reporters and assignees automatically receive changes from other people. The project picker shows unread counts. Open **Notifications** to read or follow an update and mark the issue or project read. Each person has a separate list of the latest 100 unread changes. Removing project access clears their list and watches. These notifications appear in Projects only, with no external delivery.

## Limit access and attach files

For a sensitive project, check **Keepers only for now** during creation. In **Settings → Project access**, add the household members who should have access. Every Keeper retains access. Removing someone hides the project from their next read, including on Home, Tasks and Calendar. Their existing assignments stay on the board until reassigned. Already downloaded files cannot be revoked.

Open an existing issue and expand **Attachments** to upload or download a PDF, PNG, JPEG, GIF, WebP or supported audio file. Each file can be up to 5 MiB. Uploads and removals take effect immediately. Members with write access can remove attachments. Each download checks current board access.

## Automate work

In **Settings → Automation**, choose **＋ Rule**. For example, when an issue is created, match type **Bug**, assign a member, set **High** priority, add the label `triage` and set a deadline in two days. Save settings. A new matching bug will appear in Tasks and Calendar.

- Up to 30 rules run in order on creation, status change or comment. A rule can restrict the issue type and current status. Only changed values are recorded in Activity. Rules do not trigger other rules.
- Status changes include bulk edits, sprint transitions and checking or unchecking in Tasks. A work log is separate from a comment. Imported and archived issues skip automation during import or while archived.
- Later matching rules can replace priority and assignee. An unavailable assignee is skipped. Labels are added once, up to 24. A due date fills only if missing, counted from today or the start date, whichever is later.

## Search the current board

Use plain text or start with `jql:` for a local subset of Jira-style search. Filters combine with the expression. The Board and Backlog tabs show their own matching cards. Save a search under **Filters** to share it with project members.

| Find | Query |
|---|---|
| My unfinished work by priority | `jql: assignee = currentUser() AND resolved IS EMPTY ORDER BY priority DESC` |
| Unassigned bugs and stories | `jql: type IN (Bug, Story) AND assignee IS EMPTY` |
| Deadlines in the next week | `jql: due >= today() AND due <= 7d ORDER BY due` |
| Numeric custom field | `jql: "Unit cost" > 15 ORDER BY "Unit cost" DESC` |
| Weekly repeats | `jql: repeat = weekly AND resolved IS EMPTY` |
| Imported issues in progress | `jql: external IS NOT EMPTY AND status = "In progress"` |

Fields include `project`, `key`, `external`, `summary`, `description`, `text`, `labels`, `type`, `priority`, `status`, `assignee`, `reporter`, `points`, `parent`, `sprint`, `fixVersion`, `created`, `start`, `due`, `resolved` and `repeat`. Use double quotes around custom field names. Match people by display name. Use ISO dates or relative days such as `-7d`. The search accepts parentheses, AND, OR, NOT, comparisons, substring matches with `~` and `!~`, IN, NOT IN and IS [NOT] EMPTY. Use one ORDER BY field per search. Sorting is within each column. Clear sorting to drag cards.

## Bring in Jira issues

1. Export a UTF-8 comma-separated CSV. Include **Issue key** and **Summary**. Use at most 500 issues and 2 MiB per batch. Create the target project, save its access settings and match its workflow columns first.
2. As a Keeper, open **Settings → Import Jira CSV**. Select the file and review the issues and mapping warnings locally. Check the target board and who can see it before pressing **Import**.
3. Hearth assigns new numbers and keeps the original keys in `external`. Duplicate keys, missing required parents and workflow limit violations reject the entire batch. Parent keys can reference earlier batches. Numeric Parent values require the parent’s Issue id in the same file.
4. The importer reads issue type, description, status, priority, whole story points, labels, first fix version, assignee by unique member name, parent and due date (`YYYY-MM-DD` or `25/Oct/26`). Unmatched names stay unassigned. Review fallback values for unknown types, priorities and statuses. It skips other fields, files, comments, reporter identity, work logs and past history. The importer becomes the reporter. Imported dates and assignments immediately affect Calendar and Tasks.

This is a one-time copy. There is no ongoing Jira synchronization, full JQL engine, scheduled automation, per-issue security scheme or marketplace integration.

## Access, storage and API

Projects default to all signed-in household members, including older boards. Members of a project can collaborate on issues, shared filters and sprints. Only Keepers can create or configure boards or import issues. Guests have no project access. A person's bound token needs `projects:read` for visibility, `projects:write` as well for changes, and `projects:keeper` with a live Keeper for administration. Reading or marking through Tasks also requires the corresponding Tasks permission. Existing calendar-only and task-only keys gain no project visibility.

The SQLite migration runs when the updated server starts. Each board is a versioned document in `projects_boards`. Its array order is the card order. Sprint snapshots, field definitions, recurring links and per-person notification state travel with the project in backups. Watch and read actions use the current revision without advancing it. The API returns visible boards including activity and is sized for a household. Attachment bytes are stored separately in `projects_files`. Protect household backups because they contain every board in `projects/boards.json` and all attachment bytes in `projects/attachments.json` when files exist. Older exports without `projects/boards.json` open with no projects. Existing boards without tracking data start with empty custom fields, no repeat rules and no unread notifications.

| Route under `/api/m/projects` | Purpose |
|---|---|
| `GET /state` | Read visible boards, attachment metadata, people, viewer ID and household date. |
| `POST /boards` | Create with `name`, `key` and optional `private` boolean. |
| `GET /files/:id` | Download an attachment as a project member. |
| `PATCH /boards/:key` | Submit the current `revision` and one `action`. Stale revisions return HTTP 409. |

See [the server schemas](../server/modules/projects/model.ts) for request types and [integration tests](../test/projects.test.ts) for examples. No Jira account is required.
