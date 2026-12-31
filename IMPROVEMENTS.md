# Limitations found and fixed

This document lists the limitations found in the original ProductionFlow code and what changed.
After changing the Prisma schema, run `npm run prisma:setup` in `server/` (it re-creates the demo data).

## 1. Roles: Admin and Production Manager were identical

The original code gave both roles the same permissions everywhere. Now:

* **Admin** = everything a manager can do **plus** system administration: user accounts and roles,
  password resets, the full audit log, and permanent deletion of products / orders / backlog items / machines.
* **Production Manager** = plans and runs production: products, orders (create, edit, reschedule, *cancel*),
  assignments, dependencies, employees, machines, sprints, retrospectives. Cannot manage users or delete data permanently.
* **Team Member** = executes work (see section 2).

The new admin pages are *User Accounts & Roles* and *Audit Log*. See the permission matrix in the README.

## 2. Team members had too much power (and could impersonate others)

| Problem | Fix |
|---|---|
| Any operator could reassign, re-prioritise or complete *anyone's* work order | Operators can only change the status of work orders assigned to them; assignment / machine / priority are manager-only |
| Quality inspections and stand-ups let you pick **any** employee as the author | Inspector / author is the logged-in person; only managers may act on behalf of someone else |
| Any operator could log MAINTENANCE or REPAIR_COMPLETE | Operators can *report* a breakdown; maintenance and repair sign-off are manager-only |
| Retro action -> backlog conversion open to everyone | Manager-only |

## 3. Security / account handling

* Login response and `register` leaked the **password hash** (register returned the whole user row) - removed.
* JWT secret was committed in `.env`, and `.env` was not git-ignored. Replaced with a freshly generated secret, added `.env.example`, `.env` is ignored, and the server **refuses to start** without a strong `JWT_SECRET`. **Rotate the old secret anywhere it was used.**
* Deactivated / deleted users and role changes were ignored until the 24 h token expired. The API now re-reads the user on every request (instant effect). Invalid tokens return **401** (was 403) and the client signs out automatically.
* No brute-force protection: login is now rate-limited (5 failures / 15 min per IP + email). Failed logins are audit-logged.
* No way to change a password, and new accounts got a hard-coded `password123`. Added *My Account -> change password*, generated one-time temporary passwords, and forced change on first login. Min length 8.
* The login page pre-filled admin credentials in all builds - now development only.
* CORS was open to every origin - now limited to `CORS_ORIGIN`.
* `/auth/me` dropped `employeeId`, so after a page refresh operators lost the link to their employee record. Fixed.
* Internal error messages (Prisma/SQL details) were returned to clients; replaced by a central error handler with proper 400 / 404 / 409 responses.
* No input validation (enums, dates, numbers, e-mail, required fields). Added validation on every write endpoint.
* The last Admin cannot be demoted/deactivated; admins cannot demote or deactivate themselves.

## 4. Production-flow logic gaps

| Problem | Fix |
|---|---|
| Any status jump was allowed (TO_DO -> COMPLETED, COMPLETED -> TO_DO, ...) | Explicit transition table; reopening completed work is manager-only and blocked if downstream stages already started |
| TO_DO -> READY ignored unfinished prerequisites | Prerequisites are enforced for READY, IN_PROGRESS and COMPLETED |
| A machine could run several work orders at once; `IN_USE` was never set | One IN_PROGRESS work order per machine; machine status follows the work |
| `REPAIR_COMPLETE` force-set **every** blocked work order on the machine to READY (including QA failures and manual blockers) | Blocks now record *why* (`MACHINE` / `QA` / `MANUAL`); repairs release only machine-blocked work |
| Machine downtime was typed in by hand and outages were never closed | Repair closes the outage and computes real downtime from timestamps |
| A work order could be started with **no operator** | Operator required to start |
| `requiredSkill` on stages was never used | Operators are auto-assigned by skill + lowest load; manual assignments are checked for skill and capacity (manager can override, audit-logged) |
| Auto machine match picked the first machine, even a broken one | Prefers healthy, idle, least-queued machines of the right type |
| Failed QA could simply be dragged to COMPLETED | A work order cannot complete while its latest inspection is FAIL; rework -> re-inspect PASS -> complete |
| Inspections could be logged on work that never started | Only IN_PROGRESS / COMPLETED work can be inspected |
| Completed order stayed "COMPLETED" after a stage failed QA | Order status is re-derived after every change |
| Orders were created as IN_PROGRESS; `DELAYED` was never set; no cancel | Status is derived (PLANNED -> IN_PROGRESS -> COMPLETED / DELAYED); managers can CANCEL (work leaves the board, history kept) |
| Order + work-order generation was not atomic; a product with no stages created an empty "in progress" order | Single transaction; products need >= 1 stage |
| Deleting a product **cascaded** and wiped its orders, work orders and QA history | Blocked while orders exist; production-order delete limited to PLANNED / CANCELLED and Admin-only |
| Dependencies: no cycle check, could cross orders, no way to remove | Cycle + same-order checks, removable; UI to add/remove prerequisites |
| No start/finish timestamps, so no cycle-time data | `startedAt` / `completedAt` stored; actual minutes prompted on completion |
| Product edit replaced stages non-atomically | Transaction; stage numbering always 1..n |

## 5. Agile-module gaps

* Multiple ACTIVE sprints were possible; sprints could be created only as ACTIVE. Now PLANNED -> ACTIVE -> COMPLETED with exactly one active sprint, and Start / Complete buttons.
* Sprints could be silently over-committed; now needs an explicit manager confirmation. Items could sit in two sprints; now one at a time, and can be returned to the backlog.
* Completing a sprint now returns unfinished items to the backlog (they used to stay stuck "IN_SPRINT").
* Retrospectives had **no UI to create one** and the API allowed them for any sprint. Added the form; only COMPLETED sprints, one per sprint.
* Backlog was labelled "prioritised" but sorted newest-first; now sorted by priority, editable by managers.
* Stand-ups: one per person per day, default to the active sprint, finished sprints excluded.
* Seed data previously had a retrospective on an *active* sprint; fixed.

## 6. Reporting

* Operator utilisation was capped at 100%, hiding overload; now uncapped with an over-capacity alert.
* "Quality yield" showed 100% with zero inspections; now shows a dash.
* Added overdue orders (KPI + bottleneck), on-time delivery %, actual-vs-planned time, and unassigned work orders.
* Cancelled orders no longer distort WIP, workloads or the board.
* The activity feed is manager/admin only; the complete audit trail is Admin-only. Missing audit entries added (teams, machines, skills, sprints, standups, dependencies, deletes, failed logins, overrides).
* List endpoints for inspections / stand-ups / audit are capped (no unbounded queries).

## 7. UI

* Pages now reflect the role (read-only controls for operators, only valid status targets offered, "My work orders" filter, own cards highlighted on the Kanban).
* Added a Users page, Audit Log, My Account, machine registration form, skill removal, order reschedule / cancel.
* Dropping a Kanban card on its own column no longer re-prompts for a blocker reason.
* Fixed in-place state mutation in the product stage editor.

## Verification

* `server/tests/workOrderRules.test.js` - 6 unit tests for the pure rules.
* `server/tests/api.integration.js` - 187 end-to-end checks (role matrix, auth, workflow, QA, machines, dependencies, lifecycle, agile, audit). All pass against the real seed data.
* The client builds with `vite build` and lints clean for undefined variables / hook order.
* Caveat: the sandbox used for development could not download Prisma's native engine, so the integration run used Prisma's engine-less client with a SQLite adapter and a DDL script generated from the same schema. Run `npm run prisma:setup && npm run test:api` on your machine to confirm with the standard setup.

## Known limitations that remain (not changed)

* WIP limits are plant-wide, not per team/operator. (Configurable via `WIP_LIMIT_READY` / `WIP_LIMIT_IN_PROGRESS`.)
* Order `quantity` is informational: stage minutes are not scaled by batch size.
* Login rate limiting and stored sessions are in-memory / stateless; use a shared store (e.g. Redis) when running several server instances.
* Employees created without an account cannot sign in; use *Admin -> User Accounts* to create a login (it also creates the employee profile).
* A machine breakdown returns blocked work to READY (not back to IN_PROGRESS) after repair; the operator restarts it.
