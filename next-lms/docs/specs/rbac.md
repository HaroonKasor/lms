# Group permissions (RBAC) — design spec, v2

Status: **design only**. Owner decisions are recorded in section 0; the group-permission UI goes to Figma before any code. No code and no migration yet.
Date: 2026-11-14. v2 replaces v1 (permissions on separate roles) after the owner's decision.

## 0. Owner decisions (v2)

1. **Permissions attach to groups**, as in the product (the permission matrix is on the group form).
   - A user's permissions = the **built-in role baseline** (admin / instructor / learner, locked, zero behaviour change) **∪ the union of the grants of every group they belong to**.
   - Each module has one of four levels: **off / view / manage own / manage all**.
2. **Only the main ADMIN** (a holder of the built-in ADMIN role) may edit a group's permissions.
3. Preview's "own" scope is the admin's own uid.
4. Where the nav and the server disagree, the built-in mapping follows the server.
5. `/api/groups/options` stays open to instructors (round authoring needs group ids and names).

Research behind the design (sources in section 13):

- **OWASP Authorization Cheat Sheet:** deny by default, validate on every request, check the specific object, enforce server-side, exit safely, log, test.
- **NIST RBAC (INCITS 359):** Core RBAC is user↔role and role↔permission assignment, many-to-many. A group carrying permissions plays the "role" part here, so group membership is the user–role assignment.
- **Moodle:** when two roles in the same context disagree, ALLOW wins, which means union. Moodle also has "Check permissions", "Switch role to", and "Allow role assignments" (which controls who may hand out what).
- **Canvas:** base roles cannot be edited or deleted; Student View.
- **Product parity** (`docs/product-parity/flows/groups-roles-permissions.md`; the product's `RolePermissionMatrix.jsx` and `GroupFormScreen.jsx`, behaviour only):
  - the matrix is on the group form;
  - capabilities are grouped in category cards, each with an on / some (dash) / off header control;
  - users, groups and roles rows use a View/Create/Edit/Delete grid;
  - **codes the group holds but the screen does not show are carried through unchanged**;
  - roles load separately with retry;
  - save submits the full group state.

## 1. How access works today (inventory)

- **Session.** The JWT carries `uid`, `role` (`admin` | `instructor` | `learner`), `tv` (tokenVersion) and `mcp`. `role` comes from `mapRoleCodesToSessionRole(user_roles)`: ADMIN > INSTRUCTOR > LEARNER.
- **Proxy** (`src/proxy.js`, edge, token only, no DB):
  - `/api/admin/**`: admin, or instructor when the path is in `INSTRUCTOR_ADMIN_ALLOW_API_PATHS` / `_PREFIXES`;
  - `/admin-dashboard/**`: admin, or instructor in `INSTRUCTOR_ADMIN_ALLOW_PREFIXES`;
  - admin bypasses maintenance mode.
- **Handlers.** `buildSessionFromToken` re-reads the user and role codes from the DB on **every** request. Gates are `requireSession(request, { requireAdmin, allowInstructor })`, `authoringRequest` (admin + instructor), and about 90 `session.isAdmin` branches for "all vs own".
- **Pages.** `requireStaff`, `requireAdminPage`, `requireAdminOnlyAccess`. These are UX only; the APIs re-check.
- **Nav.** `src/components/shells/adminNav.js` uses `roles: STAFF | ADMIN_ONLY`, only to hide items.
- **Groups.** They live in `departments` (code, name, status, `parent_id`), with membership in `department_users (department_id, user_id, organization_id, joined_at)`. Group metadata is in `department_group_metadata` (`legacy_group_id`, `role_code`, `roles` JSON of labels, `is_system_default`). **Groups grant nothing today**: auth reads only `user_roles`.
- **System default groups.** `GROUP_ROLE_OPTIONS` defines ADMINISTRATOR, INSTRUCTOR and LEARNER (`is_system_default`). `getDefaultGroupCodeByRoleFromDb` puts new users into the default group for their role.

### 1.1 Where nav and server disagree (mapping follows the server, decision 4)

| Area | Nav | Proxy / API (effective today) |
|---|---|---|
| E-publication | ADMIN_ONLY | proxy allows instructor; the layout redirects; API `/api/admin/books` own-scoped |
| Builder (lesson packages) | ADMIN_ONLY | proxy and API allow instructor (own) |
| Questionnaires | ADMIN_ONLY | API: instructor reads created or assigned-course questionnaires and writes only created ones (QA round 5) |
| Chat KB `reports/chat-kb` | ADMIN_ONLY | API `allowInstructor` |
| Course categories | STAFF | page allowed; API writes admin-only (instructor = view) |
| `/api/groups/options` | n/a | admin + instructor (ids and names only; decision 5) |

## 2. Model

### 2.1 Levels as two dimensions

| Level (stored) | read | write |
|---|---|---|
| `off` | none | none |
| `view` | all | none |
| `manage_own` | own | own |
| `manage_all` | all | all |

- Several sources (the baseline plus each group) combine as the per-dimension maximum (none < own < all). So `view` + `manage_own` = read all, write own. This is Moodle's "ALLOW wins" and NIST's union.
- **No source can take away** what another grants. There is no "prohibit", so there is nothing to order between groups.
- A module declares which levels it supports; the others show as "—" in the matrix.

### 2.2 Data model (additive, on the existing group tables)

Unchanged: `departments`, `department_users`, `department_group_metadata`, `roles`, `user_roles` (the built-in baseline stays here). New:

```
group_permissions
  department_id      FK departments(id) ON DELETE CASCADE
  organization_id
  module             VARCHAR(64)   -- catalogue key (section 3); unknown keys are kept
  level              ENUM('off','view','manage_own','manage_all')
  updated_by_id, updated_at
  PK (department_id, module)
  INDEX (organization_id, module)

group_permission_versions          -- optimistic concurrency for the matrix editor
  department_id      PK, FK departments(id) ON DELETE CASCADE
  version            INT
  updated_by_id, updated_at

rbac_versions
  organization_id    PK
  version            BIGINT        -- +1 on any grant or membership change (cache key)
```

- A module absent from `group_permissions` is `off` (deny by default).
- Rows for modules the catalogue no longer knows are kept. They are returned as `unknownGrants`, never evaluated, and never dropped by a save. This is the server side of the product's "preserve unknown grants".
- `department_group_metadata.roles` (labels JSON) is left as it is. It is display data from the old screen and grants nothing.
- **Nesting.** `departments.parent_id` exists, but grants do **not** inherit through parents. Only direct membership counts, so a grant is always visible on the group that gives it.

### 2.3 Effective permissions

```
effective(user) = max per dimension over
    baseline(builtInRole(user))                       -- section 4, code constants
  ∪ { group_permissions(g) : g ∈ groups(user), g.status = 'active' }
```

- **Many groups:** the union, per module, per dimension. The user page shows each module's effective level and **which source grants it** (baseline or group name), like Moodle's "Check permissions".
- **Inactive groups** (`departments.status != active`) grant nothing; their members keep only their other sources.
- **Trashed, closed or suspended users** have no session, so nothing is evaluated for them.
- **Built-in ADMIN** is `manage_all` everywhere through the baseline. Group grants cannot add to or remove from it.

## 3. Module catalogue

"Own" rules:

- **C** = created by: `created_by_id = uid`;
- **A** = assigned instructor: `course_instructors.user_id = uid`;
- **C|A** = either one.

| Module key | Check locations today | Admin | Instructor | Levels offered / own rule |
|---|---|---|---|---|
| `dashboard` | page `/admin-dashboard`; `/api/admin/dashboard`, `/api/admin/stats`; non-admin scoped to assigned courses | all | own | off, own, all (read-only); own = **A** |
| `users` | pages `manage-user/**`; `/api/users`, `/api/users/[id]`, `/api/admin/users/**`; `/api/users/profile` (admin reads others) | all | off | off, view, all |
| `groups` | page `group/**`; `/api/groups`, `/api/groups/roles` | all | off | off, view, all. **Editing a group's permissions is not grantable** (decision 2), and see 6 for membership |
| `course_categories` | page `learn/category`; `/api/categories`, `/categories/reorder` | all | view | off, view, all |
| `courses` | `/api/admin/courses/**` (`authoringRequest` + `managedCourse`), `/api/courses`, `/api/courses/sections`, `/api/quizzes`, `/api/admin/courses/cover`, `instructor-options`, `/api/groups/options` | all | own | off, view, own, all; own = **C** |
| `enrolments` | `/api/enrollments` admin branches, `/api/enrollments/batch`, `qr-enroll.js`, `/api/enrollments/qr-token`, `/api/admin/enrollments/status` (instructor: approve/reject pending, course **C**); pages `learn/enrollment`, `batch-enrollment` | all | own | off, view, own, all; own = course **C**, and own write is limited to pending → approve/reject |
| `certificates` | page `learn/certificate-request`; `/api/admin/courses/certificates` (request queue); `/api/certificates`; `lib/certificates/access.js` | all | own (read) | off, view, own, all; own = **C\|A** |
| `certificate_templates` | page `learn/certificate-template`; `/api/admin/certificate-templates/**`; course binding | all | view | off, view, all |
| `questionnaires` | `/api/admin/questionnaires/**` (`questionnaireAccess`, QA round 5) | all | own | off, view, own, all; read own = **C** or assigned course **A**; write own = **C**; results limited to **A** courses |
| `question_bank` | `/api/admin/question-bank/**` | all | own | off, view, own, all; own = **C** |
| `media` | `/api/admin/media/items/**`, `courses/**`, `picker`, `transcripts/**` (`lib/media/access.js`) | all | own | off, view, own, all; own = **C** |
| `media_categories` | `/api/admin/media/categories` GET (staff), `[id]`, `reorder` (admin) | all | view | off, view, all |
| `books` | `/api/admin/books/**`; page `e-publication` | all | own | off, view, own, all; own = **C** |
| `lesson_packages` | `/api/admin/lesson-packages/**`; page `builder` | all | own | off, view, own, all; own = **C** |
| `reports` | `/api/admin/reports/**` + export, `/api/reports/{learner-status,examination-score,attempt-report,certificate-report}` (`lib/reports/core.js`) | all | own | off, own, all (read-only); own = **A** |
| `lrs` | `/api/admin/lrs/statements`; `/api/xapi/statements` (admin: any actor) | all | off | off, view |
| `audit_log` | `/api/admin/audit`, `/api/admin/audit/access` | all | off | off, view |
| `ai_insights` | `/api/reports/{ai-feedback,ai-insight-weekly,chat-analytics}`, `reports/chat-kb` (staff) | all | chat-kb view | off, view, all |
| `contact_messages` | `/api/admin/contact-messages/**` | all | off | off, view, all |
| `system` | maintenance bypass, `/api/admin/health`, cookie-consent logs, `connection` page | all | off | off, view, all |
| `uploads` *(derived)* | `/api/content/upload`, `/api/uploads/image` | — | — | allowed when the user writes (own or all) in any authoring module |

- Not modules: `/api/me/**`, own enrolments, learning, notes, reviews and own certificates. These are the learner baseline.
- **Deny-by-default guard:** a test walks every `src/app/api/**/route.js` and fails when a handler has no catalogue entry and no "public" or "self" tag (section 11).
- **Product View/Create/Edit/Delete mapping.** The product's per-action grid for users, groups and roles maps onto our levels: View → `view`; any of Create, Edit or Delete → `manage_all`. Our row is a single level control instead of four boxes, so "create but not delete" cannot be expressed. That is deliberate (fewer combinations to test); the Figma pass shows the single control.

## 4. Built-in baseline (zero behaviour change)

Code constants, read-only and locked in the UI:

- **ADMIN:** every module `manage_all`, plus the rights reserved to the main admin:
  - editing group permissions;
  - membership of permission-carrying groups (6);
  - maintenance bypass, health, purge-now;
  - preview.
- **INSTRUCTOR:**
  - `dashboard`, `courses`, `enrolments`, `certificates` (read), `questionnaires`, `question_bank`, `media`, `books`, `lesson_packages`, `reports` = own;
  - `course_categories`, `certificate_templates`, `media_categories` = view;
  - chat-kb = view;
  - everything else off.
- **LEARNER:** all modules off.
- **The legacy `role` claim and `isAdmin`** keep working until each call site is migrated (section 9). After migration, a user with **no group grants** gets exactly the same answers as today; the golden matrix (section 11) proves it.
- **System default groups** (ADMINISTRATOR, INSTRUCTOR, LEARNER, `is_system_default`) start with **no grants**; the baseline comes from the role, not the group. Their matrices behave as follows:
  - **ADMINISTRATOR:** locked, read-only. Its members are admins and already have everything.
  - **INSTRUCTOR and LEARNER:** editable by the main admin, but saving shows a **wide-impact confirmation**: "สิทธิ์นี้จะมีผลกับผู้ใช้ทั้งหมดในกลุ่ม (N คน) รวมถึงผู้ใช้ใหม่ที่ถูกเพิ่มอัตโนมัติ". The audit marks it.
  - **System default groups cannot be deleted**: 400 `SYSTEM_GROUP_IMMUTABLE` (existing behaviour kept).

## 5. Evaluating access

### 5.1 Session claims

The token adds `pm`, a compact module → level map (0..3) for the edge proxy's coarse gate (`/admin-dashboard`, `/api/admin/<module>` prefixes), and `rv`, the `rbac_versions.version` at issue. `role`, `tv` and `mcp` are unchanged. `pm` holds levels only, never group names or secrets.

### 5.2 Handlers (authoritative)

`buildSessionFromToken` already loads the user and role codes per request. It adds `permissions`:

- the baseline,
- plus `group_permissions` joined through `department_users` (active groups only),
- cached in-process by `(organizationId, sorted active groupIds, builtInRole, rbacVersion)`.

```js
can(session, module, need /* 'view' | 'manage' */, resource /* optional */)
  scope = need === 'view' ? read : write
  'all' → true ; 'own' → resource ? owns[module](session, resource) : 'own' ; 'none' → false
scopeWhere(session, module, need)        // Prisma where fragment for lists (C, A or C|A filter)
requirePermission(request, module, need) // replaces requireSession({ requireAdmin, allowInstructor })
```

- **Object checks:** writes load the record and call `can(..., resource)`; lists always use `scopeWhere`.
- **Failure:** 401 when there is no session. 403 `FORBIDDEN` (Thai message) when the record is visible but not writable. **404 when the record is not visible**, the same as a missing id, so ids cannot be probed. QA round 5 applied this to questionnaires; other modules are unified in rollout step 4. Built-ins keep their current answers until the golden matrix is updated on purpose.
- **Nav and page guards** read `session.permissions`; `adminNav` `roles` become module keys.

## 6. Guards and lifecycle

- **Only the main admin edits group permissions** (decision 2). `PUT /api/admin/groups/:id/permissions` requires the built-in ADMIN role; anyone else gets `403 ADMIN_ONLY`. This right cannot be granted through the matrix, because there is no module for it.
- **Membership escalation.** A group "carries permissions" when any of its rows is above `off`. Adding or removing members of such a group is also **main-admin only**: `403 ADMIN_ONLY`.
  - This covers `POST`/`PUT`/`DELETE /api/groups` member operations, `selectedGroups` on `PUT /api/users`, bulk assignment, and CSV import.
  - Otherwise a user with `users` or `groups: manage_all` could add themselves to a powerful group (Moodle "Allow role assignments"; OWASP least privilege).
  - Plain groups (no grants) keep today's membership rules.
- **Last admin.** At least one active user must hold built-in ADMIN. This is enforced on role removal, suspend, close, trash and purge, under `SELECT … FOR UPDATE`; error `400 LAST_ADMIN` (existing). Group grants never count as admin.
- **Self-protection.** An admin cannot remove their own ADMIN role. Group grants cannot lock anyone out, because the baseline always remains.
- **Demo protection.** `isDemoProtectedUser` targets cannot have membership of permission-carrying groups changed: `403 DEMO_PROTECTED`. The ADMINISTRATOR default group's matrix is locked: `409 GROUP_PERMISSIONS_LOCKED`.
- **Deleting a group:**
  - A group with members is refused (existing `GROUP_HAS_MEMBERS`).
  - Deleting an empty permission group also deletes its `group_permissions` rows (cascade) and bumps `rbac_versions`.
  - Deactivating a group (`status = inactive`) drops its grants for every member: treated as a **lowering** (revocation below).
- **Concurrency.** The matrix save carries `version` (`group_permission_versions`); a mismatch returns `409 STALE_VERSION` with the current matrix.
- **Revocation and cache invalidation:**

| Change | Effect |
|---|---|
| A grant on a group is **lowered** (any module down, including to off), or a group is deactivated | bump `tokenVersion` for **every member of that group** in one `UPDATE users … WHERE id IN (SELECT user_id FROM department_users WHERE department_id = ?)`, plus `rbac_versions`. Their sessions end and they sign in again with the new rights. The confirm dialog says "ผู้ใช้ N คนจะต้องเข้าสู่ระบบใหม่" |
| A user is **removed** from a permission-carrying group | bump that user's `tokenVersion` and `rbac_versions` |
| A grant is **raised**, or a user is **added** to a group | bump `rbac_versions` only. Handlers use the new rights on the next request. The proxy `pm` refreshes when `/api/auth/touch` sees `rv` < current and reissues the token with recomputed `pm` and `role` (today touch copies `role` from the old token; that changes) |
| Plain group (no grants) membership change | nothing beyond today |

  A stale `pm` can therefore only be **lower** than the truth (the proxy denies until touch), never higher: every lowering kills the session.
- **Audit** (`writeAdminAudit`, existing store; OWASP: logging as a detective control):
  - `GROUP_PERMISSIONS_UPDATE`: the group, a before → after **diff per module**, the member count affected, and whether sessions were revoked;
  - `GROUP_MEMBER_ADD` / `GROUP_MEMBER_REMOVE` (existing `ADD_MEMBER` / `REMOVE_MEMBER`), now with `carriesPermissions`;
  - bulk changes as one entry with a capped id list;
  - `RBAC_PREVIEW_START` / `END`;
  - `PERMISSION_DENIED` for 403s from `can()`, rate-limited per user and module.

## 7. UI flows (for Figma)

All screens follow `~/.claude/ui-design-rules.md`: shared components, the four list states, confirmation dialogs, TH/EN, a 390px layout and no shortcut-only actions.

1. **Group list** (People → กลุ่ม). Today's list, plus:
   - a "มีสิทธิ์" badge with a count of modules above off;
   - a lock badge on system default groups;
   - a "ระบบ" badge on ADMINISTRATOR, INSTRUCTOR and LEARNER.
   - Row actions as today. Delete is blocked while the group has members (existing state, with a "ดูสมาชิก" link).
2. **Group form** (create, edit). Metadata and members as today, plus the **permission matrix card**, which behaves like the product:
   - modules grouped into category cards (ผู้ใช้และกลุ่ม, คอร์สและการเรียน, เนื้อหา, คลังข้อสอบ, รายงาน, ระบบ), each showing `picked/total` and a fold control;
   - each module row is a 4-option segmented control: ปิด / ดู / จัดการของตัวเอง / จัดการทั้งหมด. Unsupported options show "—"; read-only modules label the options "ดูเฉพาะของตัวเอง" / "ดูทั้งหมด";
   - the **category header is tri-state**: on = every row at its highest supported level, dash = mixed, off = all off. Clicking it sets all rows to max or to off;
   - **grants the screen does not know** (`unknownGrants`) appear in an "อื่น ๆ" card, read-only, and are sent back unchanged. The server keeps them anyway;
   - the module catalogue loads **separately**, with its own error and retry; metadata and member edits are kept on failure;
   - the matrix card is **visible to the main admin only**. Others see the group without it, and a permission-carrying group shows "สมาชิกของกลุ่มนี้แก้ได้เฉพาะผู้ดูแลระบบหลัก";
   - save submits the full group state plus `version`. 409 `STALE_VERSION` offers "โหลดล่าสุด" and keeps the edits visible;
   - **lowering** a grant (or deactivating a group) asks for confirmation with the member count and "ต้องเข้าสู่ระบบใหม่". Saving a system default group shows the wide-impact confirmation (4);
   - the ADMINISTRATOR default group shows the matrix read-only with a lock.
3. **User detail → สิทธิ์.** The group chips (as today) and an **effective permissions** panel: per module, the effective level and the source (baseline or group names), like Moodle's "Check permissions".
4. **Bulk membership.** The existing bulk group assignment. Rows touching a permission-carrying group are skipped for non-admins with the reason, and the result dialog lists skips (demo, last admin, escalation).
5. **Preview as group** (Moodle "Switch role to", Canvas Student View):
   - main admin only, from the group form ("ดูตัวอย่างสิทธิ์ของกลุ่มนี้");
   - effective permissions = learner baseline ∪ that group's grants, **intersected** with the admin's own. "Own" resolves to the admin's uid (decision 3);
   - **every non-GET/HEAD request returns `403 PREVIEW_READ_ONLY`**, in the proxy and in `requirePermission`;
   - a persistent banner with an exit button; a 30-minute separate cookie; start and end are audited.

## 8. API (new or changed)

| Method + path | Body / result | Errors |
|---|---|---|
| `GET /api/admin/rbac/modules` | catalogue: `key, category, labelTh, labelEn, levels[], ownRule` | 401, 403 |
| `GET /api/admin/groups/:id/permissions` | `{ version, permissions: {module: level}, unknownGrants: {…}, memberCount, carriesPermissions }` | 404 `GROUP_NOT_FOUND` |
| `PUT /api/admin/groups/:id/permissions` | `{ version, permissions: {module: level} }`: the full matrix of known modules; unknown stored rows untouched; unknown keys in the body are accepted only when equal to the stored value | 400 `UNKNOWN_MODULE` / `INVALID_LEVEL` / `LEVEL_NOT_SUPPORTED`, 403 `ADMIN_ONLY`, 409 `STALE_VERSION` / `GROUP_PERMISSIONS_LOCKED` |
| `GET /api/admin/users/:id/permissions` | effective map plus sources | 404 |
| `POST /api/admin/groups/:id/preview`, `DELETE /api/admin/groups/preview` | set or clear the preview cookie | 403 `ADMIN_ONLY` |
| existing group member and user-group routes | add the permission-group membership guard | 403 `ADMIN_ONLY`, `DEMO_PROTECTED` |

Strict JSON types, Prisma `select` allowlists and Thai coded errors, as elsewhere. `PUT /api/users` keeps its single `role` field for the built-in baseline.

## 9. Migration and rollout

1. **Sign-off:** the owner approves the Figma group form, matrix, effective-permissions panel and preview.
2. **Schema (additive):** create `group_permissions`, `group_permission_versions` and `rbac_versions`. No rows, so no behaviour change. Ship the `can()` library, the catalogue, the owner resolvers and the effective-permission resolver, with unit tests.
3. **Shadow mode** (one release):
   - every existing check site also calls `can()` and logs mismatches (route, actor, old decision, new decision) without enforcing;
   - with no grants stored, every mismatch is a catalogue or resolver bug; fix until **zero** mismatches for the built-ins;
   - the main admin may already create grants in a staging copy, and the shadow log shows what they **would** allow.
4. **Switch module by module** to `requirePermission` / `scopeWhere`. Also switch:
   - the proxy to `pm`;
   - the nav and page guards to `permissions`;
   - `/api/auth/touch` to recomputed claims.

   Each module ships with its golden-matrix tests green.
5. **Enable group permissions** behind `RBAC_GROUP_PERMISSIONS=1`: matrix card, membership guard, preview.
6. **Clean-up** (next release): remove the leftover `isAdmin` and `allowInstructor` branches. Keep the `role` claim.
7. **Rollback:** turning the flag off ignores `group_permissions` (everyone falls back to the baseline). Rows stay and nothing is dropped. Turning it off bumps `rbac_versions` and the `tokenVersion` of every user who had grants.

## 10. Rules carried from the repo

Additive migrations only, and the `prisma/**` owner is told first. Coded Thai errors; `route.js` exports only handlers; audits in the existing store; levels only in claims; the 10-point security checklist in each implementation brief.

## 11. Test strategy

1. **Golden matrix (baseline):** before any switch, capture the current decision for every `route × method × actor`. Actors: anonymous, learner, instructor-owner, instructor-non-owner, instructor-assigned-only, admin, demo admin. After each switch, with no grants, the table must match exactly. These are generated jest tables plus a live e2e sample.
2. **Route inventory:** every `route.js` handler has a catalogue, "public" or "self" tag (deny by default).
3. **Group grants:** for each module × level × {own record, other record, list}, the expected status, the `scopeWhere` scope, and the 404 vs 403 behaviour.
4. **Many groups:** two groups with disagreeing levels give per-dimension max (`view` + `manage_own`). An inactive group grants nothing. Nested parents do not inherit. The baseline plus a group never goes below the baseline.
5. **Admin-only rules:**
   - a non-admin PUT to permissions → 403;
   - a non-admin adding themselves (or anyone) to a permission group, through every path (group route, `PUT /api/users` `selectedGroups`, bulk, CSV import) → 403;
   - the ADMINISTRATOR matrix is locked;
   - the default-group confirmation;
   - stale `version`;
   - unknown grants preserved across save.
6. **Revocation:**
   - a lowered grant: every member's old cookie gets 401 on the next request;
   - removal from a group: that user's cookie is dead;
   - an added grant: the next handler request allows, and `/api/auth/touch` reissues `pm` so the proxy admits;
   - a deactivated group = a lowering;
   - concurrent lowering and adding stays consistent (the version check).
7. **Bypass probes:** HEAD, trailing slash, method override, `/api/admin` prefix tricks, preview writes (403 `PREVIEW_READ_ONLY`), IDOR on own-scoped modules, missing vs foreign id (same 404).
8. **UI:**
   - tri-state category header, "—" cells, the "อื่น ๆ" card;
   - catalogue error and retry with form state kept;
   - the four list states, 390px, TH/EN;
   - the matrix card hidden for non-admins.

   QA is opus, plus separate code and security reviewers.

## 12. Decided (v1 open items)

| v1 open item | Decision |
|---|---|
| Permissions on roles or groups | **Groups** (owner, v2) |
| Who edits permissions | **Main ADMIN only**, and the same for membership of permission-carrying groups (owner + this spec, 6) |
| Preview "own" scope | admin's uid (accepted) |
| Nav vs server conflicts | server truth (accepted) |
| `/api/groups/options` for instructors | kept (accepted); after the switch it is gated by `courses ≥ own` |

## 13. Sources

- OWASP Authorization Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html
- NIST RBAC project FAQ (ANSI/INCITS 359-2004): https://csrc.nist.gov/projects/role-based-access-control/faqs. Core RBAC is user–role and permission–role assignment, many-to-many. The 2012 revision is noted from general knowledge; the FAQ page shows only the 2004 adoption.
- Moodle Docs:
  - Roles and permissions: https://docs.moodle.org/405/en/Roles_and_permissions
  - Override permissions: https://docs.moodle.org/405/en/Override_permissions ("ALLOW will win" for two roles in the same context; PROHIBIT cannot be overridden)
  - Managing roles: https://docs.moodle.org/405/en/Managing_roles (Allow role assignments)
  - Permissions: https://docs.moodle.org/405/en/Permissions (Check permissions)
- Canvas:
  - https://community.canvaslms.com/docs/DOC-3064
  - https://community.canvaslms.com/docs/DOC-3066
  - https://community.canvaslms.com/t5/Video-Guide/Permissions-Admins/ta-p/383750

  (custom roles from a base type; base roles not editable or deletable)
- Product parity: `docs/product-parity/flows/groups-roles-permissions.md`; the product's `RolePermissionMatrix.jsx` and `GroupFormScreen.jsx` (behaviour only, clean room).

## 14. Implementation status (phases 1a and 1b, 2026-11-14)

Zero behaviour change: nothing below decides a request.

### Code

- **`src/lib/rbac/catalogue.js`** holds the module catalogue and the built-in baseline. Three modules were added from the route inventory:
  - `assessments`: skills-assessment admin, admin only;
  - `chat_kb`: instructors read and add; only admins delete;
  - `uploads`: content and image uploads for authoring.

  The baseline is stored as exact read/write pairs, because one of today's rules fits no single level: instructor `certificates` = read own, write none. Groups use only the four levels.
- **`src/lib/rbac/can.js`** is the pure evaluator:
  - `effectivePermissions({ role, groups })` = baseline ∪ active group grants (per-dimension max). Unknown modules, and levels a module does not offer, grant nothing.
  - `can`, `scopeFor` and `scopeWhere` (owner filters for the C, A and CA rules).
  - Needs are `view`, `manage`, `viewAll`, `manageAll` and `any`.
- **`src/lib/rbac/routes.js`** is the route catalogue: every API route and method → a module, or a tag (`public`, `session`, `learner`, `secret`, `flag`). First match wins. Today's layer quirks are recorded explicitly, so the switch keeps them on purpose:
  - `proxyPublic`: `/api/auth/touch`;
  - `handlerPublic`: `/api/chat`, course covers;
  - `proxyDeny`: instructors on `POST`/`PATCH /api/enrollments`;
  - `proxyNeed`: certificate-template items;
  - `external`: same-origin gates.
- **`src/lib/rbac/shadow.js`**: `RBAC_SHADOW=1` compares can() with the existing decision and logs mismatches (`[rbac-shadow] mismatch`, at most once per 10 minutes each). The log carries the route pattern, method, built-in role and the two decisions; never a raw path, id, user, IP or token.
  - Hooks: `src/proxy.js` (the API gate, both directions) and `requireSession` (only "can() would allow what today denies", because a legacy allow there is not final).
  - Not hooked yet: admin pages (the proxy page gate, `requireStaff`, `requireAdminPage`). They need a page catalogue with its own golden baseline.
- **`src/lib/rbac/load.js`** (phase 1b) loads a user's groups and grants and feeds can(). It caches per (organisation, user, built-in role, `rbac_versions.version`); `bumpRbacVersion()` must run in the same transaction as any grant or membership change.

### Schema (phase 1b)

Migration `20261114220000_rbac_group_permissions` adds three tables:

- `group_permissions (department_id, organization_id, module, level ENUM, updated_by_id, updated_at)`, PK `(department_id, module)`;
- `group_permission_versions`;
- `rbac_versions`.

Foreign keys cascade from `departments` and `organizations`. No existing table changes.

### Tests

- **Golden matrix:** `src/lib/rbac/golden.test.js` writes `src/lib/rbac/__fixtures__/golden.json`.
  - It covers 219 routes, about 316 route-methods, 6 actors and 2 layers. The actors are anonymous, learner, pending learner, instructor owner, other instructor and admin; the layers are the proxy and the handler.
  - It runs the real proxy and the real handlers with the real session loader against a database stub. It records the status answered before the first database access, or `pass`.
  - The test fails on any drift. To regenerate it on purpose: `UPDATE_RBAC_GOLDEN=1 npx jest src/lib/rbac/golden`.
  - Limits:
    - a pending learner equals a learner at both gate layers (enrolment state is checked in-handler, after data access);
    - instructor owner and other instructor are equal at the gate (ownership is object-level).
- **Inventory and golden reproduction:** `src/lib/rbac/routes.test.js` checks that every route method has a catalogue entry (deny by default; a route missing from the catalogue fails), and that can() + the catalogue reproduce the golden matrix for the built-in roles with no groups at both layers. It compares 300 of the route-methods; the rest are flag, secret or same-origin gates.
- **Evaluator, shadow mode and loader:** `src/lib/rbac/can.test.js`, `shadow.test.js` and `load.test.js`. The shadow test replays every golden proxy decision and expects zero mismatch logs.

Sources: OWASP Authorization Cheat Sheet (deny by default; unit and integration tests for authorization logic; logging); NIST INCITS 359 Core RBAC (union of assigned permissions). See §13.

### Phase 1c (2026-11-14): admin API, membership guard, page baseline

Still zero behaviour change for users without grants: no group carries permissions until the main admin saves some, and every guard is a no-op for plain groups. All new code lives in `src/lib/rbac/group-permissions.js`; the routes below are thin wrappers.

**Admin API.** All of these are main-admin only: the built-in ADMIN, else `403 ADMIN_ONLY`. The route catalogue tags them `mainAdmin`, so they are not grantable.

- `GET /api/admin/rbac/modules` returns `{ levels, modules: [{ key, category, levels[], ownRule }] }`.
- `GET /api/admin/groups/:id/permissions` returns `{ group: { id, code, name, active, system, locked, wideImpact }, version, permissions: { module: level } (every module, off by default), unknownGrants, memberCount, carriesPermissions }`. `:id` is the public group id (`legacy_group_id`).
- `PUT /api/admin/groups/:id/permissions` takes `{ version, permissions }`:
  - It is a full-state save of the known modules; an absent module means `off`. Grants the screen does not know may be sent back only unchanged, else `400 UNKNOWN_MODULE`.
  - Other errors: `400 INVALID_LEVEL` / `LEVEL_NOT_SUPPORTED` / `INVALID_VERSION` / `INVALID_PERMISSIONS` / `UNKNOWN_FIELD`.
  - `409 STALE_VERSION` carries `version` and `permissions` (current); a compare-and-swap on `group_permission_versions` closes the race. `409 GROUP_PERMISSIONS_LOCKED` covers the ADMINISTRATOR system group.
  - **Lowering** any grant on an active group (either scope going down, e.g. `view` → `manage_own`) bumps `tokenVersion` for every member. **Any change** bumps `rbac_versions`.
  - The response is the GET view plus `changes: [{ module, from, to }]`, `sessionsRevoked` and `wideImpact` (true for the INSTRUCTOR and LEARNER system groups), for the UI confirm.
  - Audit: `GROUP_PERMISSIONS_UPDATE`, `details: { diff, memberCount, sessionsRevoked, wideImpact }`.
- **Deactivating** a permission-carrying group through `PUT /api/groups` ends its members' sessions; re-activating it bumps the version.

**Membership guard.** `setUserGroups` and `deleteUserGroups` (`src/lib/server/user-group-membership-db.js`) now require the acting session (`actor`); a write without one throws.

- **Callers:** the group member routes (add, move, remove), `POST`/`PUT /api/users` `selectedGroups`, user delete (trash), and CSV import confirm (`confirmImport(..., actor)`).
- **When the change touches a permission-carrying group:**
  - main admin only (`403 ADMIN_ONLY`);
  - demo accounts are refused (`403 DEMO_PROTECTED`);
  - removing someone ends that user's sessions;
  - the version is bumped.
- **Plain groups** behave as before.

**Effective permissions.** `GET /api/users/:id/permissions` (admin, like the user list) returns `{ userId, role, version, modules: [{ key, category, read, write, sources: [{ type:'baseline', role, read, write } | { type:'group', groupId, name, level }] }], inactiveGroups }`.

**Admin pages.**

- `src/lib/rbac/pages.js` maps every `/admin-dashboard` page to a module. Quirks are recorded: the questionnaire and chat-kb pages are admin-only although the API admits instructors (§1.1); `media/categories` is let in by the proxy but refused by the page guard.
- `pages-golden.test.js` writes `__fixtures__/pages-golden.json` for 40 pages × 6 actors. It uses the real proxy page gate, plus the page guards read from source (`requireStaff`, `requireAdminPage`, `requireAdminOnlyAccess` in the page and its layouts).
- `pages.test.js`: can() reproduces it at both layers.

**Shadow mode.**

- New layers: `page-proxy` (in `src/proxy.js`) and `page-guard` (the three page guards).
- `requireSession` and the page guards now compare with the user's **real permission set** (baseline + group grants, `loadPermissions`). This happens only with `RBAC_SHADOW=1`, after the guard has answered (fire-and-forget), through `src/lib/rbac/shadow-server.js`.
- The proxy stays on the baseline: no database at the edge. Logs carry `groups: true|false`.
