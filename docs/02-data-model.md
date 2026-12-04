# PGPM – Data Model

> Status: v0.5 (2026-11-29) – object sharing, generic statuses, sections for
> ideas, rating/score fields, gates, item links, matrix maps, map templates,
> saved views, trash, evictions, user-resolved conflicts; phases 3–5 as built
> (assignment roles, import hashes, the file pipeline's columns); the 1.x roadmap
> as built ([09](09-roadmap-1.x.md): field comments, status line, History batches
> and *History: View*, group preselection, person cards and videos,
> confidentiality levels, `person_refs`, the *report* level and roles that grant
> access, `form_requests`, `report_types` and `status_reports`; IndexedDB versions
> 3–5); its second round as built ([20](20-initiatives-reporting-roles.md):
> `status_reports.completes_milestones` / `meets_criteria`, `report_types.for_milestones`,
> initiatives – `items.initiative_form_id`, the four initiative form tables (§7.13),
> the area `initiatives` –, `statuses.on_convert`; IndexedDB version 6; the migrations
> `ReportOnMilestones`, `Initiatives`, `OnConvert`); apps and the AI as built ([25](25-apps.md): §3 `ai_*`, §15
> `apps`, `app_shares`, `app_versions`, `change_log.app_id`; IndexedDB version 9; the migrations `AiFoundation`, `Apps`, `AppVersionsFromMcp`); live apps ([30](30-live-apps.md) §4: `apps.mode`,
> `app_versions.mode`, `settings.background`; the migration `LiveApps`); an app's storage ([29](29-app-storage.md) §4.1:
> `app_records`; IndexedDB version 10; the migration `AppRecords`)
> Related: [01-functional-overview.md](01-functional-overview.md) · [03-implementation-reference.md](03-implementation-reference.md) · [04-innovation-methodology.md](04-innovation-methodology.md) · [05-build-plan.md](05-build-plan.md)

## 1. Conventions

| Topic | Rule |
|---|---|
| Database | PostgreSQL 18, EF Core 10 (Npgsql), `EFCore.NamingConventions` → **snake_case** tables and columns. |
| Primary keys | `uuid`, **UUID v7**. For synced tables the id is **generated on the client** (offline creation), validated by the server (must be v7, must not exist). |
| Timestamps | `timestamptz`, UTC, written by the server. Client times (`client_changed_at`) are informational. |
| Text | Markdown for rich text (`description`). |
| Colors | `text`, `#rrggbb`. |
| Deletes | Synced rows are **soft-deleted** (`deleted = true`, tombstone). Rows deleted together share a `delete_batch_id`; batches of items and maps are restorable from the Trash until an admin purges them (§11.3). Other tombstones are pruned after 90 days. Config tables use `is_archived`. |
| JSON | `jsonb` only for schemaless parts (field values, element style, matrix and score configs, view definitions). Everything filtered or joined server-side is a column. |
| Enum-like values | lower-case `text` with a `CHECK` constraint. |

### 1.1 Synced-row columns

Every table marked **[S]** (synced to the PWA) carries:

| Column | Type | Meaning |
|---|---|---|
| `seq` | `bigint` not null, unique | Global change sequence number from `sync_counter` (§11.1), assigned on every insert/update/delete/re-stamp. Pull cursor. |
| `rev` | `int` not null | Row revision, starts at 1, +1 on every accepted change (not on re-stamp). |
| `deleted` | `bool` not null default false | Tombstone flag. |
| `delete_batch_id` | `uuid` null → `delete_batches` | Set on delete; rows deleted in one operation share it (restore unit). |
| `created_at`, `created_by` | `timestamptz`, `uuid` → users | |
| `updated_at`, `updated_by` | `timestamptz`, `uuid` → users | |

Implemented once as `ISyncedEntity` plus an EF Core `SaveChangesInterceptor`
(`SyncStampInterceptor`) that assigns `seq`/`rev`/`updated_*` for **every**
write – sync pushes, MCP tools, admin endpoints, restore, directory job – so no
code path can change a synced row without clients seeing it.

**[S, ro]** = synced, but read-only for clients (written via online admin/REST
endpoints only). Tables without a mark are server-only.

### 1.2 Per-user computed columns

Some rows are delivered with a value computed for the receiving user. They are
not stored:

| Table | Computed column | Values |
|---|---|---|
| `items` | `access` | `read` \| `report` \| `edit` \| `manage` (shares and roles, §4.1) |
| `maps` | `access` | `read` \| `edit` \| `manage` |
| `apps` | `access` | `read` (shown as *Use*) \| `edit` \| `manage` (doc 25, §15) |
| `sections` | `can_edit` | bool (the section's own rule; an open form request is the item's, §7.12) |
| `groups` | `managed_by_entra` | bool: an Entra app role manages the members (the picker's *Microsoft* tag); the app role itself is not delivered |

When the underlying shares or roles change, the affected rows are **re-stamped**
(new `seq`, same `rev`) so every client receives them again (§11.5).

## 2. Overview (ER)

```mermaid
erDiagram
    users ||--o{ user_groups : ""
    groups ||--o{ user_groups : ""
    groups ||--o{ group_rights : ""
    users ||--o{ mcp_tokens : ""
    users ||--|| persons : "linked"

    items ||--o{ item_shares : ""
    groups ||--o{ item_shares : ""
    items ||--o{ field_values : "idea, project, initiative"
    items ||--o{ item_sections : "idea, project, initiative"
    items ||--o{ milestones : "project"
    items ||--o{ assignments : ""
    items ||--o{ files : ""
    items ||--o{ item_links : "from / to"
    items ||--o{ status_reports : "idea, lead, project"
    items ||--o{ form_requests : "idea, project, initiative"
    items }o--|| statuses : "idea, lead, project, initiative"
    items }o--o| project_templates : "project"
    items }o--o| initiative_forms : "initiative"
    items }o--o| items : "origin"

    milestones ||--o{ dod_items : ""
    milestones ||--o{ assignments : ""
    persons ||--o{ assignments : ""
    assignments }o--o| assignment_roles : "role, may grant access"
    persons ||--o{ person_refs : "why on a device"
    persons ||--o{ form_requests : "requested"

    report_types ||--o{ status_reports : ""
    status_reports ||--o{ files : "attachments, images"
    status_reports }o--o{ milestones : "completes (ids)"

    sections ||--o{ field_definitions : ""
    sections ||--o{ section_groups : ""
    groups ||--o{ section_groups : ""
    sections ||--o{ item_sections : ""
    sections ||--o{ form_requests : ""
    sections ||--o{ files : "embedded images"
    field_definitions ||--o{ field_values : ""
    project_templates ||--o{ template_statuses : ""
    statuses ||--o{ template_statuses : ""
    project_templates ||--o{ template_sections : ""
    project_templates ||--o{ template_milestones : ""
    project_templates ||--o{ template_field_defaults : ""
    initiative_forms }o--|| statuses : "default status"
    initiative_forms ||--o{ initiative_form_fields : ""
    field_definitions ||--o{ initiative_form_fields : ""
    initiative_forms ||--o{ initiative_form_shares : "goes to"
    groups ||--o{ initiative_form_shares : ""
    initiative_forms ||--o{ initiative_form_groups : "available to"
    groups ||--o{ initiative_form_groups : ""

    maps ||--o{ map_shares : ""
    groups ||--o{ map_shares : ""
    maps ||--o{ map_layers : ""
    maps ||--o{ map_elements : ""
    map_layers ||--o{ map_elements : ""
    map_elements }o--o| items : "item card (n per map)"
    map_elements }o--o| milestones : "milestone / gate"
    map_elements }o--o| persons : "person card"
    map_elements }o--o| files : "image, video"
    map_elements }o--o| map_elements : "connector ends"

    apps ||--o{ app_shares : ""
    groups ||--o{ app_shares : "or"
    users ||--o{ app_shares : "or"
    apps ||--o{ app_versions : ""
    users ||--o{ ai_chats : ""
    ai_chats ||--o{ ai_chat_messages : ""
    ai_models }o--o| ai_models : "stronger model"
```

## 3. Identity

Identity tables are server-only except `groups` (names, for the share picker)
and the user ↔ person link (via `persons.user_id`). The client receives the
current user from `GET /api/v1/auth/me`. Phase 1 creates `users`, `groups`, `user_groups`, `group_rights`,
`persons` and `audit_log` without the synced-row columns; phase 2 adds them to `groups` and `persons`
(`ISyncedEntity`).

### `users` (PNMTD `UserEntity` + GGITSV Microsoft link)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `username` | text | login name; for SSO-provisioned users `preferred_username` |
| `normalized_username` | text | lower-case, **unique** |
| `display_name` | text | |
| `email` | text null | |
| `password_hash` | text null | `pbkdf2-sha256$210000$<salt>$<key>`; null = SSO-only account |
| `is_admin` | bool | sees and manages everything |
| `is_active` | bool | inactive → sessions, live connections and MCP tokens end |
| `must_change_password` | bool | |
| `temporary_password_expires_at` | timestamptz null | 7 days for new users / resets |
| `security_stamp` | text | rotated on password, 2FA, admin flag, active flag change → ends all sessions and MCP tokens |
| `totp_secret_protected` | text null | Data-Protection encrypted (`PGPM.Totp.v1`) |
| `is_totp_enabled` | bool | |
| `totp_last_used_step` | bigint null | replay protection |
| `pending_totp_secret_protected`, `pending_totp_created_at` | | setup in progress |
| `failed_login_count`, `lockout_count` | int | |
| `lockout_end` | timestamptz null | |
| `created_at`, `last_login_at`, `last_seen_at`, `password_changed_at` | timestamptz | `last_seen_at` = last UI/sync request, written at most every 5 min |
| `microsoft_tenant_id` | uuid null | Entra `tid` |
| `microsoft_object_id` | uuid null | Entra `oid`; **unique (`microsoft_tenant_id`, `microsoft_object_id`)** – the only key SSO logins are matched by |
| `microsoft_user_name` | text null | UPN from Graph `/me` |
| `directory_read_at` | timestamptz null | last Graph `/me` read at sign-in |
| `access_epoch` | int not null default 1 | incremented on structural access changes → the user's clients reset (§11.5) |

Every user has exactly one person (`persons.user_id`): linked to the directory
person for Microsoft users, otherwise a manual person created with the user.

### `groups` (PNMTD + GGITSV) [S, ro]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `name` | text | delivered to clients |
| `normalized_name` | text | unique |
| `description` | text null | max 500; delivered to clients |
| `entra_app_role` | text null | membership managed by this Entra app role (set at every SSO sign-in); unique where set, upper-cased; **not delivered** (only the computed `managed_by_entra`, §1.2) |
| `preselect_for_new_items` | bool not null default false | delivered: the creator's groups with the flag are preselected at *edit* for a new item without a template or personal default (docs/01 §4.2) |
| `clearance` | smallint not null default 1 | CHECK 1–3 (*Normal*, *Confidential*, *Strictly confidential*, §7.2); **not delivered** – a user's own clearance (the highest of their groups', 3 for admins) comes with `/auth/me`. A change resets the members whose clearance changes (§11.5); audited `group.clearance_changed` |
| + synced-row columns | | `normalized_name` unique where not deleted |

Deleting a group (admin) leaves a tombstone (hidden from everything but the sync by a query filter): its memberships and
rights are removed, its `entra_app_role` cleared, its shares tombstoned in the same `other` batch, and its members'
`access_epoch` bumped.

### `user_groups` (PNMTD)

PK (`user_id`, `group_id`), cascade on delete. Rows of groups with
`entra_app_role` cannot be edited manually (409 `membership_managed_by_entra`).
The current user's group ids are part of `/auth/me`.

### `group_rights` (PNMTD)

| Column | Type | Notes |
|---|---|---|
| `group_id` | uuid → groups | PK part, cascade |
| `area` | text | PK part; catalogue in doc 03 §6.2; lower-case with a CHECK (`notes`, `ideas`, `leads`, `projects`, `initiatives`, `maps`, `history`, `recentchanges`, `persons`, `configuration`, `directory`, `mcp`, `auditlog`, `system`, `ai`, `apps`, `appwrites`) |
| `level` | text | ordered per area; higher includes lower; `create` \| `edit` \| `use` \| `view` \| `manage` (CHECK) |

Rights are capabilities (create, configure, administer). **Visibility is decided
by shares and roles** (§4). The area `history` (level `view`, *History: View*,
docs/01 §4.8) only lets a user see the History of what they can read; the
migration that added it granted it to every group with a `create` row (deleted
groups included). The area `recentchanges` (level `view`, *Recent changes: View*,
doc 31) shows on the Dashboard which readable items and maps others changed
lately; the migration `RecentChanges` added it and grants it to nobody. The area `initiatives` (levels `create` < `manage`,
docs/01 §19.4): `create` submits initiatives, `manage` also changes their status
and converts them. The migration `Initiatives` granted `create` to every live group
and raised it to `manage` for *Members* (its fixed id or `core`'s key) and the
*Innovation team* (`innovation-ai`'s key only); `SeedGroups` gives a new
database's *Members* `manage` and *Viewers* `create`. The areas `ai` (`use` <
`view` < `manage`), `apps` (`create`) and `appwrites` (*Apps that write*, `use` <
`create`) came with doc 25 (migration `AiFoundation`); nothing grants them.

### `mcp_tokens` (PNMTD)

At most two rows per user – one `read`, one `write` token.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid → users | cascade; unique (`user_id`, `kind`) |
| `kind` | text | `read` \| `write` |
| `hash` | text | SHA-256 lower-hex of the token value, **unique**; the value is never stored |
| `hint` | text | last 4 characters |
| `issued_at` | timestamptz | |
| `on_since`, `on_until` | timestamptz null | |
| `on_stamp` | text | user's `security_stamp` when switched on; mismatch → off |
| `delete_until`, `delete_count` | | delete window (reserved, no delete tools in v1) |
| `last_used_at`, `last_used_from`, `last_client` | | |
| `strikes` | timestamptz[] | refused calls; 3 within 24 h → blocked |
| `blocked_at`, `ended_at` | timestamptz null | |
| `ended_why` | text null | `off` \| `expired` \| `regenerated` \| `stamp` \| `strikes` \| `admin` \| `user_inactive` \| `totp_off` |
| `ended_note` | text null | |

### `mcp_log` (PNMTD)

One row per MCP call: `id`, `at`, `token_id`, `user_id`, `tool`, `arguments`
(jsonb, redacted), `result` (bytea, gzipped), `outcome` (`ok` \| `error` \|
`denied` \| `rate_limited`), `correlation_id`, `duration_ms`. Newest 10,000
kept. Phase 6 adds PNMTD's `kind`, `username`, `ip`, `user_agent`, `client`,
`method` (`tools/call`, `tools/list`, `auth`), `tool_kind`, `error_code`, `error`,
`summary`, `truncated`, `strike`, `targets` (jsonb), and the outcome
`unauthenticated` for a refused token (doc 03 §15 #52). `mcp_tokens.hash` is
null until a value is made (and after *Revoke all*); unique where set. The
confidentiality levels add `clearance` smallint not null default 1 (CHECK 1–3):
the caller's clearance for a `tools/call`; the log shows another user's call with
a higher clearance than the viewer's without arguments, result and error
(`withheld`, doc 03 §7.4).

### The AI (doc 25 §4, §9.9; PNMTD's AI tables; migration `AiFoundation`)

Server-only, nothing synced. Providers and their keys are in `.env` (`Ai__*`, doc 03 §14), never in the database.

**`ai_models`** – the models administrators offer (*Administration → AI → Models*), audited (`ai.model_*`):

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `label` | text | 1–100, unique: *Claude (OpenRouter)* |
| `provider_id` | text | an id of `.env`'s providers (`default`: `Ai__BaseUrl`/`Ai__ApiKey`); one `.env` no longer has makes the model unavailable, not an error |
| `model` | text | the provider's name of the model (`anthropic/claude-sonnet-4.5`) |
| `family` | text | `anthropic` \| `openai` \| `google` \| `deepseek` \| `qwen` \| `other`: the prompt's profile |
| `efforts` | text[] | the thinking levels offered, from `none, minimal, low, medium, high, xhigh`; empty: no `reasoning` sent |
| `default_effort` | text null | one of `efforts` |
| `max_tokens` | int | per answer, thinking included (256–1,000,000; default 16,000) |
| `context_tokens` | int null | |
| `temperature` | numeric null | null: not sent |
| `stream`, `tools`, `vision`, `cache_control`, `zdr` | bool | opt-in per model |
| `api` | text | `chat` (Chat Completions) \| `responses` (OpenRouter's Responses API) |
| `edit_format` | text | `replace` \| `patch`; `patch` only with `api = responses` (CHECK `ck_ai_models_patch`) |
| `stronger_model_id` | uuid null → ai_models | *Try a stronger model*; set null when that model is deleted |
| `uses` | text[] | what it may be picked for: `app.chat`, `app.ai` |
| `default_for` | text[] | the uses it is the default for; saving a model takes them from any other (one default per use) |
| `enabled`, `sort_order` | bool, int | |
| `created_at`, `updated_at` | timestamptz | |

**`ai_requests`** – every call to a model (PNMTD's, `[NotAudited]`): `id` bigint identity PK, `at`, `work_id` uuid null,
`purpose` (≤ 64: `app.chat`, `app.title`, `app.ai`, `ai.test`), `role` (`main` \| `verify` \| `guard`; every call is
`main`), `attempt`, `model_asked`, `model_served`, `provider`, `generation_id`, `prompt_version`, `request` and `response`
(bytea, gzipped, each cut at 1 MiB; never the key), `truncated`, `http_status`, `outcome` (`ok` \| `http_error` \|
`timeout` \| `connect_error` \| `invalid_output` \| `blocked_by_guard` \| `stopped` \| `length`), `error` (≤ 1,000, the
provider's words without the key), `duration_ms`, `prompt_tokens`, `completion_tokens`, `reasoning_tokens`,
`cached_tokens`, `cache_write_tokens`, `cost` numeric(12,6); PGPM adds `user_id`, `chat_id`, `run_id`, `subject_type`
(≤ 32: `app`) and `subject_id` (no foreign keys), and `clearance` smallint not null default 1 (CHECK 1–3): the bodies are
withheld from another user's view below it. A streamed answer is stored as the completion it added up to. Indexes
(`at`), (`user_id`), (`run_id`). The newest `Ai:LogEntries` (10,000) are kept, trimmed every 25 writes and by the log
pruner.

**`ai_spending`** – PK (`day` date, `purpose`, `model`, `user_id`), `requests`, `cost` numeric(12,6): per local day (`TZ`);
a call without a user counts under the empty uuid. The budget and the users' day limits read it.

**`ai_budget_state`** – `period` text PK (`2026-11` or a day), `notified80`, `notified90`, `notified100`: each mark of the
instance's budget is logged once per period.

**`ai_chats`** – a user's chat about an app (`[NotAudited]`): `id`, `user_id` → users (cascade), `subject_type` (CHECK
`app`), `subject_id`, `title` (written by `app.title`), `model_id`, `effort`, `notes` (the build notes the next turn
starts from), `created_at`, `updated_at`, `deleted_at` (a chat the user deleted). Indexes (`user_id`, `subject_type`,
`subject_id`), (`updated_at`). The log pruner deletes chats untouched for `Ai:ChatDays` (180).

**`ai_chat_messages`** – `id`, `chat_id` → ai_chats (cascade), `seq` (unique per chat), `turn`, `role` (CHECK `user` \|
`assistant` \| `tool`), `content`, `reasoning` (≤ 12,000 characters, shown, never sent back), `native` jsonb and
`native_api` (`chat` \| `responses`: the model's message in its transport's form, replayed within its turn), `tool_calls`
jsonb, `tool_call_id`, `tool_name`, `version` (the app version a change made), `checks` jsonb, `stopped`, `error`,
`request_ids` bigint[], `tokens_in`, `tokens_out`, `cost`, `created_at`.

### `key_values` (PNMTD)

`key text PK`, `value text`, `updated_at` – task health and small system
settings.

## 4. Access (sharing)

### 4.1 Rules

Effective access of a user to an **item** or **map**:

```
access = manage                       if user.is_admin
       = manage                       if owner_user_id = user.id
       = max( max(share.access)       over shares whose group_id ∈ user's groups,
              max(role.grants) )      over the item's assignments of the user's person
                                      (assignments.item_id = item, a live role with grants ≠ none)
       = none                         otherwise
```

Order: `read` < `report` < `edit` < `manage`. Everything below an item (field
values, item sections, milestones, DoD items, assignments, files, outgoing links,
shares, status reports, form requests) inherits the item's access; everything on
a map inherits the map's access. Section restrictions (§7.3) and levels (§7.2)
narrow field visibility/editability further. Maps know no `report` and no roles.

- **Roles** (docs/01 §4.6): only assignments on the item count, not on its
  milestones; the person is the user's through `persons.user_id`. A deleted item
  keeps the assignments deleted with it (same delete batch) as access rules, as
  it keeps its shares.
- **`report`** writes only `status_reports` (§6), the values and comments of a
  section an open form request names the user's person for (§7.12), and a
  project's progress (doc 20 §4.8): a patch of only `status` on a plain milestone,
  of only `state` and `note` on a criterion (`dod_items`); every other table and
  write needs `edit`. A report's insert may complete the project's milestones and
  criteria, which the server writes then (`status_reports.completes_milestones`).
- **Initiatives** (docs/01 §19.4): the submitter owns theirs (*manage*); their
  shares are the form's, set by the server (§6 `items`); a patch of an
  initiative's `status_id` needs `initiatives` `manage` besides *edit*, and so
  does a new item whose origin is an initiative.
- MCP tokens cap the result (read token *read*, write token *edit*); write tokens
  never add, change or remove an assignment whose role grants access.
- **Apps** (doc 25, §15) follow the map rule with one addition: a share names a
  group **or a single user** (`app_shares.user_id`), and the user's own shares
  count beside their groups'. No *report*, no roles. An app with no share is
  its owner's (and the admins') alone.

### `item_shares` [S, ro after creation]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `item_id` | uuid → items | |
| `group_id` | uuid → groups | |
| `access` | text | `read` \| `report` \| `edit` \| `manage` |
| + synced-row columns | | |

Unique (`item_id`, `group_id`) where not deleted. Index (`group_id`, `item_id`).
Clients may **insert** shares together with a new item (offline-capable create
dialog, same outbox batch). Later changes go through the online endpoint
`PUT /api/v1/items/{id}/shares` (needs *manage*). Deleting an item keeps its
shares (they decide who sees the tombstone and may restore it); a purge removes
them; deleting a group tombstones its shares.

### `map_shares` [S, ro after creation]

Same columns with `map_id` instead of `item_id`; `access` is `read` \| `edit` \|
`manage` (maps have nothing to report).

## 5. Persons directory

### `persons` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `source` | text | `microsoft` \| `manual` |
| `entra_tenant_id`, `entra_object_id` | uuid null | set for `microsoft`; **unique pair** where not null |
| `display_name` | text not null | "fullname" |
| `given_name`, `surname` | text null | |
| `email` | text null | lower-cased; index (not unique) |
| `user_principal_name` | text null | |
| `user_type` | text null | `Member` \| `Guest` |
| `job_title`, `department`, `company_name` | text null | |
| `phone`, `mobile_phone` | text null | |
| `is_active` | bool | `false` when disabled or removed from the directory |
| `directory_synced_at` | timestamptz null | |
| `notes` | text null | editable by *Persons: Edit* |
| `user_id` | uuid null → users | unique where not null; set null when the user is deleted |
| + synced-row columns | | (phase 2) |

A user's devices receive only the persons a `person_refs` row makes visible to
them (below; docs/01 §16); the whole directory is browsed online through
`GET /api/v1/persons` (*Persons: View*, doc 22) and searched by the pickers through
`GET /api/v1/persons/search` (every user; doc 03 §8.4). Directory fields of `microsoft` persons are
written only by the directory job; patches on them are rejected. Person writes
(*Persons: Edit*) reach the whole directory, also persons not on the writer's
device.

### `person_refs` (server-only)

Why a person is visible to whom, kept up to date on every write, so that the
persons' visibility is a few indexed `EXISTS`.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `person_id` | uuid → persons | cascade |
| `kind` | text | `assigned` \| `field` \| `map` \| `owner` \| `author` \| `self` (CHECK) |
| `item_id` | uuid null → items | cascade; for `assigned`, `field`, `owner`, `author` |
| `map_id` | uuid null → maps | cascade; for `map`, `owner`, `author` |
| `section_id` | uuid null → sections | cascade; a `field` ref, or an `author` ref from a section's rows (a field value, an item section): visible only with the section |
| `user_id` | uuid null → users | cascade; for `self`: the user's own person, and a manual person without a user for the user who created it |

Unique (`person_id`, `kind`, `item_id`, `map_id`, `section_id`, `user_id`) `NULLS
NOT DISTINCT`; indexes on `item_id`, `map_id`, `section_id` and `user_id`.

| Kind | Source |
|---|---|
| `assigned` | an assignment on the item or one of its milestones |
| `field` | a value of a `person` field (in that field's section) |
| `map` | a person card on the map |
| `owner` | the owner of the item or map |
| `author` | the changing user's person, per item or map (and section); also from `created_by`, `updated_by`, `decided_by`, `state_changed_by`, `status_line_changed_by` |
| `self` | see `user_id` |

- **Maintained** by an EF Core save interceptor (`PersonRefsInterceptor`) for
  every writer – the sync push, the sharing and owner endpoints, restore, MCP,
  the directory job, a Microsoft sign-in, the package import: before a save it
  notes the items and maps whose assignments, person fields, person cards and
  owners changed, and after it, in the same transaction, recomputes their refs.
- `assigned`, `field`, `map` and `owner` refs go with their last source;
  `author` refs stay (the person stays in the History).
- A person that becomes a user's (a Microsoft link) takes over the owner refs of
  the user's items and maps and the author refs of the user's earlier persons.
- **Visible** to a user: a `self` ref of the user, or a ref of a **live** item
  the user can read (one with `section_id` only with the section visible, §7.3,
  §7.2), or of a live map the user can read. Admins by the same rule. Items and
  maps in the Trash count for nothing; their refs stay for a restore.
- Backfilled by the migration from assignments, person field values, owners, the
  persons of users and the columns above.

### `directory_sync_state`

One row per tenant: `tenant_id` PK, `delta_link`, `last_started_at`,
`last_finished_at`, `last_status` (`ok` \| `failed` \| `running`), `last_error`,
`created_count`, `updated_count`, `deactivated_count`. Phase 6 adds `last_mode`
(`full` \| `delta`), `seen_count`, `linked_count`, `last_full_at` (the weekly full
run is due `Directory:FullSyncDays` after it) and `last_succeeded_at`.

## 6. Items

### `items` [S] – notes, ideas, leads, projects, initiatives (EF Core TPH, discriminator `type`)

| Column | Type | Types | Notes |
|---|---|---|---|
| `id` | uuid PK | all | |
| `type` | text | all | `note` \| `idea` \| `lead` \| `project` \| `initiative`; immutable |
| `number` | int null | all | per-type running number assigned by the server on first insert |
| `title` | text not null | all | 1–300 chars |
| `description` | text null | all | Markdown |
| `color` | text null | all | null → type default color |
| `image_file_id` | uuid null → files | all | cover image |
| `owner_user_id` | uuid → users | all | creator; transferable (online, *manage*) |
| `status_id` | uuid null → statuses | idea, lead, project, initiative | required for these types (`CHECK`); `statuses.item_type` must match |
| `status_changed_at` | timestamptz null | idea, lead, project, initiative | set by the server on status change → aging (§7.1) |
| `tags` | text[] default `{}` | all | later |
| `origin_item_id` | uuid null → items | project, idea, note | converted from (`ItemsTable.ConvertsTo`): a project's an idea, a lead or an initiative; an idea's or a note's an initiative |
| `converted_to_item_id` | uuid null → items | idea, lead, initiative | set by the server on the conversion's insert |
| `pinned` | bool default false | note | |
| `lead_organisation` | text null | lead | |
| `lead_value` | numeric(14,2) null | lead | |
| `lead_currency` | text null | lead | ISO 4217, default CHF |
| `lead_probability` | smallint null | lead | 0–100 |
| `lead_decision_date` | date null | lead | |
| `lead_next_action` | text null | lead | |
| `lead_next_action_due` | date null | lead | |
| `lead_source` | text null | lead | |
| `project_template_id` | uuid null → project_templates | project | on insert a live template, enabled or not (doc 23 decision #4: a disabled one isn't offered, but a project made offline before, or a copy, keeps it); a deleted one is `validation_failed` |
| `project_start_date`, `project_end_date` | date null | project | |
| `status_line` | text null | project | one line, 1–200 characters, no control characters (docs/01 §10.1); `CHECK (status_line IS NULL OR (type = 'project' AND char_length(status_line) BETWEEN 1 AND 200))` |
| `status_line_changed_at` | timestamptz null | project | set by the server when `status_line` changes (push, conflict resolution, MCP, a status report); null exactly when `status_line` is |
| `status_line_changed_by` | uuid null | project | 〃, the user (no foreign key, as `owner_user_id`) |
| `initiative_form_id` | uuid null → initiative_forms | initiative | restrict; the form it was submitted with (§7.13): set exactly for initiatives (`ck_items_initiative_form`), at the insert, never changed; not in the History; index |
| + synced-row columns | | | |
| *`access`* | computed | all | §1.2 |

Display key `<prefix>-<number>` with `N`, `I`, `L`, `P`, `IN` (a prefix of one or two letters); numbers from
`number_counters (type text PK, next_value int)`, incremented in the push
transaction. Indexes: (`type`, `deleted`), `status_id`, `owner_user_id`,
`GIN(tags)`, trigram on `title` (phase 3).

Phase 2: one entity class (`ItemEntity`) with every column (doc 03 §15 #30); no
foreign keys to `statuses`, `files`, `project_templates` or other items, none
to `users` (an item outlives its owner's account); CHECKs `type`, `type = 'note'
OR status_id IS NOT NULL`, title 1–300 characters, `lead_probability` 0–100.
Phase 3: every type is created by clients; `origin_item_id` is set by the client on
a project's insert (conversion), the server then sets the origin's
`converted_to_item_id`; the trigram index on `title` exists (`pg_trgm`). The
children's tables have foreign keys to their parents (cascade) and to the
configuration they use (restrict), none for references a row may outlive.
`statusLine` is insertable and patchable (its own conflict key);
`statusLineChangedAt` and `statusLineChangedBy` are read-only and not recorded in
the History (the entry's user and time say who and when).

**Initiatives** (doc 20 §6, migration `Initiatives`; docs/01 §19). An insert of type
`initiative` needs `initiatives` `create` and a live form (not archived) available to
the user – one without `initiative_form_groups` rows or with one of the user's groups;
admins every live form (an unknown or archived form is `validation_failed` on
`initiativeFormId`, one not available `missing_access`) – and room under `Initiatives:MaxPerUserPerDay` (20 within a rolling
24 hours, counted by `created_by`, deleted ones too; else `daily_limit`). Whatever the
client sends, the server sets `status_id` to the form's `default_status_id` (the
initiatives' default status while that one is archived) and inserts the form's
`initiative_form_shares` as `item_shares` in the item's operation; a share the batch
carries must be one of them, group and access, and merges into it, any other is
`missing_access`. A patch of `statusId` on an initiative needs `initiatives`
`manage` (`missing_right`). The owner is the submitter.

**Conversions** (docs/01 §8, §9, §19.6): `origin_item_id` must be an item the user
can read whose type converts into the new item's (ideas and leads → projects;
initiatives → ideas, projects, notes); else `validation_failed` on `originItemId`. A
new item whose origin is an initiative the user can read needs `initiatives`
`manage` (`missing_right`). The server sets the origin's `converted_to_item_id` when
the user may edit it, and completes every target with sections (`ItemCompletion`). It
doesn't refuse a second conversion pushed by another device that converted offline at
the same time: `converted_to_item_id` then names the later one.

### `assignments` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `item_id` | uuid null → items | exactly one of `item_id`/`milestone_id` (`CHECK`) |
| `milestone_id` | uuid null → milestones | |
| `person_id` | uuid → persons | |
| `role` | text null | the role's name as shown: a configured role's, or free text |
| `role_id` | uuid null → assignment_roles | the configured role (§7.10), `ON DELETE SET NULL`; only a configured role can grant access (§4.1). Typed text that is a role's name gets that role; the migration matched existing assignments by name (ignoring case) |
| `sort_order` | text | fractional index (§10) |
| + synced-row columns | | |

Unique (`item_id`, `person_id`) and (`milestone_id`, `person_id`) where not
deleted – a duplicate insert is merged automatically (doc 03 §11.5). Index
`role_id`. A write that adds, changes or removes an item assignment whose role
grants *read* or *report* needs *edit* on the item, one whose role grants *edit*
or *manage* needs *manage*; such a change re-stamps the item's subtree (and
evicts users who lost access, §11.5).

### `item_links` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `from_item_id` | uuid → items | the link belongs to the source item (access, delete cascade) |
| `to_item_id` | uuid → items | target; shown *restricted* if not readable |
| `relation` | text | `contributes_to` \| `learning_of` \| `depends_on` \| `related` |
| + synced-row columns | | |

Unique (`from_item_id`, `to_item_id`, `relation`) where not deleted (duplicates
merged). Delivered to a user when the source item is readable; the client
resolves the target locally. Deleting the target item tombstones incoming links
in the same delete batch.

### `files` [S] (attachments, cover images, map images and videos)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | client-generated |
| `item_id` | uuid null → items | owner item |
| `map_id` | uuid null → maps | owner map |
| `section_id` | uuid null → sections | restrict; an `embedded` image of an item's Markdown field: visible (and downloadable) only with that section (§7.3, §7.2). `CHECK (section_id IS NULL OR (purpose = 'embedded' AND item_id IS NOT NULL))`. The migration gave existing images the section of the Markdown fields that show them, when those are of one section and neither the description nor a milestone shows them |
| `report_id` | uuid null → status_reports | cascade; an attachment or embedded image of a status report (§6 `status_reports`): visible with the report, changed by whoever may change the report, not listed among the item's attachments. `item_id` stays set. `CHECK (report_id IS NULL OR (item_id IS NOT NULL AND section_id IS NULL AND purpose IN ('attachment', 'embedded')))` |
| `purpose` | text | `attachment` \| `cover` \| `map_image` \| `embedded` (image inserted into Markdown text; not listed among attachments) \| `map_video` (a map's uploaded video, MP4 or WebM, up to `Files:MaxVideoBytes`; its poster is a `map_image`) \| `map_file` (doc 21 §5: a map's file of any type, the attachments' limit and blocked types, served as a download; a PDF's page picture is a `map_image`) |
| `file_name` | text | editable (rename) |
| `content_type` | text | validated server-side |
| `size_bytes` | bigint | |
| `sha256` | text | hex, computed by the client, verified by the server |
| `width`, `height` | int null | images |
| `thumbnail` | bytea null | ≤ 32 KB WebP, generated client-side |
| `status` | text | `pending` \| `available` |
| `storage_path` | text null | server-only, `yyyy/MM/{id}-{slug}.{ext}`; never sent |
| + synced-row columns | | |

| `unreferenced_since` | timestamptz null | server-only, never sent: an `embedded` file no text of its item names, since (counted from its creation) |

`CHECK (num_nonnulls(item_id, map_id) = 1)`; index on `sha256`, `section_id`,
`report_id`. Files with the same bytes may share `storage_path` (an insert of
bytes the user can read already is `available` at once; doc 03 §10.3); stored
files no row names are removed by the cleanup.

Markdown text (descriptions, note content, milestone descriptions, `markdown`
fields, report bodies) references files as `/api/v1/files/{id}/{name}` – images
as `![alt](…)`, other files as links. `embedded` files no longer referenced by
any text of their item (or report) for 30 days are deleted by `FileCleanupTask`
(the delay keeps History restores working).

### `status_reports` [S]

A status report on an idea, lead or project (docs/01 §4.11); notes and initiatives have none.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | client-generated |
| `item_id` | uuid → items | cascade; not a note or an initiative (the server's rule) |
| `type_id` | uuid → report_types | restrict; a live, not archived type that applies to the item's type |
| `title` | text | 1–200 characters, one line (CHECK on the length) |
| `summary` | text | the short description: 1–500 characters, plain text, line breaks allowed |
| `body` | text null | the long description, Markdown |
| `occurred_on` | date | when it happened |
| `level` | smallint default 1 | CHECK 1–3 (§7.2); at most the author's clearance when set or changed |
| `status_line` | text null | 1–200 characters; projects only. On insert the server copies it to the item's `status_line` (with the author and now) in the same transaction; not patchable |
| `completes_milestones` | uuid[] not null default `{}` | projects only, at most 50 (CHECK): the plain milestones the author **reports** completed – their claim, insert-only (not patchable), applied by the review (doc 21 §4.5) |
| `meets_criteria` | uuid[] not null default `{}` | projects only, at most 200 (CHECK): DoD criteria of the project's milestones the author reports met; insert-only |
| `review_state` | text not null default `pending` | `pending` \| `reviewed` (CHECK, doc 21 §4.7); patched by a reviewer (*edit* on the item); `reviewed → pending` (reopening) by a manager only |
| `review_note` | text null | 1–2,000 characters of plain text (CHECK): the reviewer's note to the author |
| `reviewed_at`, `reviewed_by` | timestamptz null, uuid null | server-owned: set when the state becomes `reviewed`, cleared on reopening |
| `accepted_milestones` | uuid[] not null default `{}` | at most 50 (CHECK): the plain milestones the review accepted. With the review the server sets each one still `planned` or `in_progress` to `done`, `completed_at` = noon of `occurred_on` in the server's zone (`TZ`), never after now; then it keeps only those it changed |
| `accepted_criteria` | uuid[] not null default `{}` | at most 200 (CHECK): the criteria the review accepted; each one still `open`, of a milestone still open, becomes `done` with `state_changed_by/at` = the reviewer, now; trimmed likewise |
| + synced-row columns | | `created_by` is the author |

Index (`item_id`, `occurred_on` desc), `type_id`, `item_id` where `review_state =
'pending'` and not deleted (`ix_status_reports_to_review`). The milestones and
criteria (doc 20 §4.4, doc 21 §4.5): an id that is no milestone of the report's
project, or no criterion of one, is refused (`validation_failed`) – in the claims
and in what a review accepts; one deleted, done or cancelled meanwhile, a gate, a
criterion already done or `na` is skipped, not refused, so a review made offline
doesn't bounce. The changes are in the review's operation (in the insert's when a
reviewer submits the report already `reviewed`); the History hides the four arrays
and the stamps and marks the milestone's and criteria's lines *by report* (for
viewers who see the report). Migration `ReportReviews`: every existing report
became `reviewed` (`reviewed_at` = its last change, `reviewed_by` null) with
`accepted_*` = its `completes_*` / `meets_*`, which had been applied. **Written**
with *report* access: an insert by anyone with *report* on the item (already
`reviewed` only with *edit*); a patch (`type_id`, `title`, `summary`, `body`,
`occurred_on`, `level`) by the author while they have *report* and it is
`pending`, or with *manage*; a review patch – only `review_state`, `review_note`,
`accepted_*` – with *edit*; a delete by the author within 24 hours and while
`pending`, or with *manage*. **Visible** with the item (readable) and `level` ≤ the user's clearance;
a patch that raises the level evicts the report (and its files) from the readers
no longer cleared (`sync_evictions.root_kind = 'report'`, §11.4). In the History;
part of the item's delete batch. Its History entries are shown while its row
exists: once a deleted report's tombstone is pruned (`Sync:TombstoneDays`),
nothing tells their level any more, and they are no longer shown.

### `file_uploads` (server-only)

Chunked upload in progress: `file_id` PK, `user_id`, `received_bytes`,
`next_chunk` (chunks come in order), `started_at`, `temp_path`. Removed on commit;
stale after 24 h.

## 7. Configuration

All configuration tables are **[S, ro]**: edited online through admin endpoints
(*Configuration: Manage*), synced read-only to clients (needed offline for forms,
scores, filters, templates).

Seed content comes with the configuration packages (doc 03 §17). The migrations of
the second round (doc 20) seed only what an existing installation needs without an
import; each seeded or changed row takes its seq from `sync_counter`, so every device
receives it:

| Migration | Generated | Hand-written |
|---|---|---|
| `ReportOnMilestones` | `status_reports.completes_milestones`, `meets_criteria` (CHECKs ≤ 50, ≤ 200), `report_types.for_milestones` (unique partial index) | none: `core` 1.4.0 sets the flag on *Milestone reached* |
| `Initiatives` | `items.initiative_form_id` (FK restrict, CHECK, index), the four tables of §7.13, the CHECKs that gain `initiative` (`items.type`, `statuses.item_type`, `sections.applies_to`, `saved_views.item_type`) and `initiatives` (`group_rights.area`) | `GrantRights`: `create` for every live group, `manage` for *Members* and the *Innovation team* (§3); `SeedStatuses`: the five initiative statuses of `core` 1.4.0 with fixed ids, when there are none; `SeedRole`: *Submitter* (§7.10); `SeedForm`: *General initiative* (§7.13). They run on a new database too, where the first start's `core` import adopts them by name. Its `Down` deletes what the old CHECKs don't allow: initiatives, their forms and statuses, the right, initiative views, `initiative` in sections (a section left with nothing applies to ideas) |
| `OnConvert` | `statuses.on_convert`, the partial unique index per type | `FlagStatuses`: sets it on the idea status *Selected*, the lead status *Won* and the initiative status *Accepted* (§7.1) |

### 7.1 `statuses` [S, ro]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `item_type` | text | `idea` \| `lead` \| `project` \| `initiative` |
| `name` | text | unique per `item_type` among non-archived |
| `color` | text | |
| `icon` | text null | PrimeIcons name |
| `category` | text | `open` \| `active` \| `closed` |
| `sort_order` | int | |
| `is_default` | bool | one per `item_type` (partial unique index) |
| `max_days` | int null | aging: *overdue* when `now − status_changed_at > max_days` |
| `on_convert` | bool not null default false | *Set on conversion* (docs/01 §5): a converted idea, lead or initiative moves to it. At most one per type (partial unique index `ix_statuses_on_convert` on `item_type` where `on_convert AND NOT deleted`); never on project statuses (400); an archived status can't get it (409 `status_archived`), and one that has it isn't moved to. Setting it takes it from the type's other status |
| `is_archived` | bool | |
| + synced-row columns | | |

It replaces the lookup of *Selected* and *Won* by name. The migration `OnConvert`
(hand-written `FlagStatuses`) set it on the live status with `core`'s key
(`status:idea.selected`, `status:lead.won`, `status:initiative.accepted`, renamed or
not), else on the first live, not archived one of that name, ignoring case and
spaces around it. The initiative statuses of `core` 1.4.0 (*Submitted* – the default,
14 days –, *In review*, *Accepted*, *Declined*, *Duplicate*) were seeded by the
migration `Initiatives` (`SeedStatuses`) where there were none.

### 7.2 `sections` [S, ro]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `name` | text | |
| `description` | text null | |
| `applies_to` | text[] | ⊆ {`idea`, `project`, `initiative`} (the types with sections), not empty |
| `default_for` | text[] | ⊆ `applies_to`; added automatically to new items of that type (projects: only without template; initiatives: besides the sections of their form's fields) |
| `sort_order` | int | |
| `collapsed_by_default` | bool | |
| `level` | smallint not null default 1 | the confidentiality level, CHECK 1–3: 1 *Normal*, 2 *Confidential*, 3 *Strictly confidential* (docs/01 §6.3) |
| `is_archived` | bool | |
| + synced-row columns | | |
| *`can_edit`* | computed | §1.2 |

Sections the user may not view are not delivered: those restricted by their
groups (§7.3), and those whose `level` is above the user's clearance (the highest
`groups.clearance` of their groups, 1 without groups, 3 for admins; an MCP token
has its user's). The same rule covers their field definitions, field values and
comments, item sections, embedded files (`files.section_id`), template field
defaults, person refs, form requests, History entries and *… is editing*. A
level change resets the users whose view changes (§11.5); it is refused (409
`score_inputs_above_level`, `used_by_matrix`) while a score of a lower section
uses its fields or a matrix map uses one of its fields above level 1 (scores may
take inputs of their own level or lower only; matrix axes and size only fields
of level 1). Audited `section.level_changed`.

A section whose fields an initiative form asks for (§7.13) must keep applying to
`initiative`, at level 1, without `section_groups` rows: a raised level, any group
row (view or edit) or `initiative` left out of `applies_to` is refused – through the
endpoints and the package import alike – with 409 `used_by_initiative_form` and the
forms' names in `forms` (archived forms count); so is moving such a field into a
section that doesn't fit.

### 7.3 `section_groups` (server-only)

| Column | Type | Notes |
|---|---|---|
| `section_id` | uuid → sections | PK part |
| `group_id` | uuid → groups | PK part |
| `access` | text | `view` \| `edit` |

No `view` rows → visible to everyone with access to the item (with `view` rows:
to the groups with any row – `edit` implies `view`); no `edit` rows → editable by
everyone who sees it and has *edit* on the item. Effective field access = min(item
access, section access); admins see and edit every section. Delivered as the
computed `sections.can_edit` (the section's part; doc 03 §15 #47). The section's
`level` (§7.2) applies on top of the `view` rows; an open form request lets its
person's user edit the section without an `edit` row, with *report* access
(§7.12), never see it without visibility.

### 7.4 `field_definitions` [S, ro]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `section_id` | uuid → sections | |
| `key` | text | unique, `^[a-z][a-z0-9_]{1,62}$`, **immutable** |
| `label` | text | |
| `help_text` | text null | |
| `type` | text | `text` \| `textarea` \| `markdown` \| `number` \| `date` \| `datetime` \| `bool` \| `select` \| `multiselect` \| `person` \| `url` \| `email` \| `rating` \| `score` |
| `config` | jsonb | by type, see below |
| `required` | bool | UI-enforced; server validates on push |
| `default_value` | jsonb null | |
| `sort_order` | int | |
| `is_archived` | bool | |
| + synced-row columns | | |

`config` by type:

```jsonc
// text
{ "maxLength": 200, "placeholder": "…" }
// number
{ "decimals": 2, "min": 0, "max": null, "unit": "CHF" }
// date / datetime
{ "timebox": true }                       // overdue marker when passed and item not closed
// select / multiselect – option ids are stable, labels may change
{ "options": [ { "id": "lt3", "label": "< 3 months", "color": "#16a34a", "points": 5, "archived": false } ],
  "multiPoints": "count" }                // multiselect in scores: count | sum
// person
{ "multiple": true }
// rating
{ "min": 0, "max": 5, "allowNa": true, "labels": { "0": "not at all", "5": "fully" } }
// score – read-only, computed
{ "op": "sum",                            // sum | avg | product | count | min | max
  "inputs": ["feas_data_access", "feas_infra", "…", "time_to_proof_of_value"],
  "na": "rescale",                        // rescale | ignore | zero
  "max": 65,                              // display "58 / 65"; rescale target
  "cap": { "strategic_advantages": 5 },   // optional per-input cap
  "scale": 1,                             // multiply result (e.g. 0.01 for % × %)
  "normalize": false,                     // true → 0–100 using max
  "decimals": 0 }
// every type except score (like `subheading`): field comments, docs/01 §6.4
{ "allowComment": true,                   // absent or false: off
  "commentPlaceholder": "Why this rating?" }  // 1–100 characters, only with allowComment
```

Switching `allowComment` off keeps the stored comments (no longer shown, nor
returned through MCP, nor accepted when new). A score's inputs must come from
sections of the same or a lower level than the score's own (§7.2).

Score evaluation is specified once and implemented identically in TypeScript
(client) and C# (MCP/server), with shared test vectors (doc 03 §16). Score
inputs must not form cycles (validated when saving configuration). Score values
are **never stored**.

### 7.5 `field_values` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `item_id` | uuid → items | idea, project or initiative |
| `field_id` | uuid → field_definitions | not of type `score` |
| `value` | jsonb | see below; may be null (a cleared value, or a comment without a value) |
| `comment` | text null | the field comment (docs/01 §6.4): one line, 1–500 characters after trimming, no control characters (U+2028/U+2029 included); only where the field's `config.allowComment` is set (else `comment_not_allowed`), clearing to null always accepted |
| + synced-row columns | | |

Unique (`item_id`, `field_id`) where not deleted. Concurrent offline inserts of
the same pair are turned into a patch by the server (doc 03 §11.5) that carries
only the keys the insert set. `value` and `comment` are patchable separately, so
they conflict separately; a comment alone doesn't re-check the stored value. With
*report* access a user writes the values and comments of a section only while an
open form request names their person for it (§7.12).

| Field type | `value` |
|---|---|
| text, textarea, markdown, url, email | `"string"` (markdown: GFM, stored exactly as written) |
| number | `12.5` |
| date / datetime | `"2026-11-26"` / `"2026-11-26T14:00:00Z"` |
| bool | `true` |
| select | `"lt3"` (option id) |
| multiselect | `["o1","o3"]` |
| person | `["<person uuid>", …]` |
| rating | `4` or `"na"` |

### 7.6 `item_sections` [S]

Which catalogue sections an idea, project or initiative shows.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `item_id` | uuid → items | |
| `section_id` | uuid → sections | must apply to the item's type |
| `sort_order` | int | |
| + synced-row columns | | |

Unique (`item_id`, `section_id`) where not deleted (duplicates merged).
Removing a section tombstones the row; `field_values` stay.

### 7.7 Project templates

### `project_templates` [S, ro]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `name` | text | |
| `description` | text null | |
| `color`, `icon` | text null | |
| `default_status_id` | uuid null → statuses | must be allowed |
| `default_shares` | jsonb | `[{"groupId": "…", "access": "edit"}]` (`read` \| `report` \| `edit` \| `manage`) – preselected in the create dialog |
| `sort_order` | int | |
| `is_archived` | bool | *disabled* in the UI (doc 23 §4.1): not offered for new projects; set by the switch, the request's `enabled`, a duplicate (always disabled); a package update leaves it |
| + synced-row columns | | |

Templates aren't deleted. `POST /api/v1/config/templates/{id}/duplicate` copies one
with its statuses, sections, field defaults (all of them) and milestones, new
ids, *Copy of …*, disabled, without a `config_keys` row.

### `template_statuses` [S, ro]

`id`, `template_id`, `status_id` (project statuses), synced-row columns. None →
all project statuses allowed.

### `template_sections` [S, ro]

`id`, `template_id`, `section_id` (must apply to projects), `sort_order`,
synced-row columns.

### `template_field_defaults` [S, ro]

`id`, `template_id`, `field_id`, `value` jsonb, synced-row columns.

### `template_milestones` [S, ro]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `template_id` | uuid → project_templates | |
| `kind` | text | `milestone` \| `gate` |
| `title` | text | |
| `description` | text null | |
| `offset_days` | int null | due = project start + offset |
| `dod` | jsonb | `["criterion 1", "criterion 2"]` |
| `on_go_status_id` | uuid null → statuses | gate: status suggested on *go* |
| `on_no_go_status_id` | uuid null → statuses | gate: status suggested on *no-go* |
| `sort_order` | int | |
| + synced-row columns | | |

Applying a template happens **on the client** (offline-capable): it inserts the
project, `item_shares`, `item_sections`, `field_values` (defaults), `milestones`
and `dod_items` in one outbox batch. The device knows only the sections its user
may see; after the item's insert the server adds the template's (or the type's
default) sections and default values the creator couldn't see, in an operation
of its own as the system (`change_log.source = 'system'`). A conversion's values
of sections the converting user can't see are copied the same way, with their
embedded images.

### 7.8 `saved_views` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `owner_user_id` | uuid → users | |
| `item_type` | text | `note` \| `idea` \| `lead` \| `project` \| `initiative` \| `gate` (gate-decision list) |
| `name` | text | |
| `definition` | jsonb | `{search, filters, sort, columns}` (same shape as `user_settings` list state) |
| `description` | text null | max 500, for the view picker (packages have it) |
| `is_shared` | bool | visible to all users; only *Configuration: Manage* may set/edit shared views |
| `sort_order` | int | |
| + synced-row columns | | |

Delivered: own views + shared views.

### 7.9 `config_keys` (server-only)

Stable keys of configuration entities for configuration packages (doc 03 §17):
`entity` text (the table's wire name: `statuses`, `field_definitions`,
`template_milestones`, `maps`, `map_layers`, `map_elements`, …), `key` text (e.g.
`field:feasibility_index`, `template:ai_use_case/g1`), `id` uuid, `package` text
null, `hash` text null (SHA-256 of the entity's package form as imported last – a
dry run tells local edits apart); PK (`entity`, `key`), index `id`. Re-importing a
package updates the entities with known keys instead of duplicating them.

### 7.10 `assignment_roles` [S, ro]

The configured roles of `assignments` (configuration packages' `roles`, doc 03 §17):
`id`, `name` (unique among live ones, ignoring case), `description` null (max 500),
`sort_order` int, `is_archived`, synced-row columns, and:

| Column | Type | Notes |
|---|---|---|
| `grants` | text not null default `none` | `none` \| `read` \| `report` \| `edit` \| `manage` (CHECK): the access an item assignment with this role gives its person's user (§4.1) |
| `receives_requests` | bool not null default false | a section's ⋯ menu offers *Request from project owner…* when a person with such a role is assigned, and preselects them (§7.12) |

Written by `/api/v1/config/roles` (*Configuration: Manage*). A change of
`grants`, or deleting a role that grants access, resets the users holding it on
an item (§11.5); deleting a role sets `assignments.role_id` null when its
tombstone is pruned and changes no assignment's text. `core` seeds *Project
owner* and *Submitter* (both `grants = report`, `receives_requests`); every other
seeded role grants nothing. *Submitter* (docs/01 §19.4) was also seeded by the
migration `Initiatives` (`SeedRole`, a fixed id) unless a live role had that name,
ignoring case and spaces around it; free-text assignments of that name stay text,
so nobody's access changed. The importer adopts a role by its name.

### 7.11 `report_types` [S, ro]

The types of status reports (docs/01 §4.11), configuration packages'
`reportTypes`.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `name` | text | 1–100 characters; unique among live, not archived types, ignoring case |
| `description` | text null | max 500; help in the picker |
| `icon` | text null | PrimeIcons name |
| `color` | text | `#rrggbb` |
| `applies_to` | text[] | ⊆ {`idea`, `lead`, `project`}, not empty (CHECK) |
| `needs_attention` | bool | highlighted, counted, filterable |
| `body_template` | text null | Markdown for an empty long description, max 10,000 |
| `sort_order` | int | |
| `is_archived` | bool | |
| `for_milestones` | bool not null default false | *Suggested for milestone reports* (docs/01 §4.11): a new report on a project gets this type when a milestone is ticked. At most one live type (unique partial index `ix_report_types_for_milestones`), only one that applies to projects; setting it takes it from the other. `core` 1.4.0 sets it on *Milestone reached* |
| + synced-row columns | | |

Written by `/api/v1/config/report-types`; a type with reports (deleted ones
included) can only be archived (409 `report_type_in_use`). Seeded by `core` (15
types) and `innovation-ai` (*Experiment result*).

### 7.12 `form_requests` [S]

A request to a person on an idea, project or initiative to fill out one section
(docs/01 §6.5).

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | client-generated |
| `item_id` | uuid → items | cascade; an idea, project or initiative |
| `section_id` | uuid → sections | restrict; the section must be on the item |
| `person_id` | uuid → persons | cascade; the requested person, assigned to the item, whose user has at least *report* and sees the section |
| `message` | text null | 1–1,000 characters, plain text |
| `due_on` | date null | |
| `state` | text | `open` \| `submitted` \| `cancelled` (CHECK); last writer wins, changed only from `open` |
| `submitted_at`, `submitted_by` | timestamptz null, uuid null | set by the server at submit |
| `ended_why` | text null | `cancelled` \| `access_lost` \| `section_removed` \| `section_hidden` (CHECK) |
| `revision` | int null | set by the server at submit: 1, 2, … per item and section (CHECK > 0) |
| `submitted_values` | jsonb null | set by the server at submit: `{ "<field id>": value }` of the section (values, not comments); **never delivered**, read through `GET /api/v1/history/revisions/{id}` |
| + synced-row columns | | `created_by` is the requester |

Unique (`item_id`, `section_id`, `person_id`) where `state = 'open'` and not
deleted (asking again edits the open one); indexes `person_id`, `section_id`.
**Visible** like the section's values: the item readable and the section visible
(§7.2, §7.3). **Written**: an insert by a user with *edit* on the item for whom
the section is editable; the message and due date by the requester (or with
*manage*) while open; `state` → `submitted` by the requested person's user only,
with the section's required fields filled; → `cancelled` by the requester or
with *manage*. Clients never delete a request. The system cancels it (with
`ended_why`) when the person no longer qualifies – checked at once by the changes
that can cause it, and by a sweep every ten minutes. While it is open, the
requested person's user may write the section's `field_values` (values and
comments) with *report* access, even where `section_groups` restricts editing.
In the History; part of the item's delete batch.

### 7.13 Initiative forms

What a submitter fills in (docs/01 §19.3, doc 20 §6.4, migration `Initiatives`): written
by `/api/v1/config/initiative-forms` (*Configuration: Manage*) and the package import
(`initiativeForms`, doc 03 §17), every write a `SyncWrite` (source `admin`), audited
`config.*`. Every user receives every form; the device offers those available to its
user.

### `initiative_forms` [S, ro]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `name` | text | 1–100 characters (CHECK); unique among live, not archived forms, ignoring case |
| `intro` | text null | Markdown shown at the top of the form, at most 2,000 characters (CHECK) |
| `title_label` | text null | 1–100 characters; null: *Title* |
| `description_label` | text null | 1–100 characters; null: *Description* |
| `description_required` | bool | |
| `allow_files` | bool | attachments may come with a submission |
| `default_status_id` | uuid → statuses | restrict; an initiative status, not archived when set: every initiative of the form starts with it |
| `sort_order` | int | |
| `is_archived` | bool | *disabled* in the UI (doc 23 §5): not offered any more; its initiatives keep it. Set by the switch or the request's `enabled`; a duplicate (`POST …/{id}/duplicate`) starts disabled |
| + synced-row columns | | |

A form an initiative was submitted with (deleted ones included) can't be deleted,
only archived (409 `initiative_form_in_use`). Unarchiving checks it again: its
fields must still fit and its default status be live (409 `initiative_form_unfit`).
Seeded by the migration (`SeedForm`) where *Members* exists (its fixed id, `core`'s
key or its name) and there is no form yet: *General initiative* (fixed id; intro,
attachments, order 10, the default initiative status), going to *Members* at *edit*;
`core` 1.4.0 adopts it by name.

### `initiative_form_fields` [S, ro]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `form_id` | uuid → initiative_forms | cascade |
| `field_id` | uuid → field_definitions | cascade |
| `mode` | text | `ask` \| `require` \| `preset` (CHECK) |
| `preset_value` | jsonb null | set exactly for `preset` (CHECK), in the shape of `field_values.value` (§7.5), checked against the field; never for a `person` field |
| `sort_order` | int | the form's order |
| + synced-row columns | | |

Unique (`form_id`, `field_id`) where not deleted; at most 100 per form. Only fields any
submitter may fill in (`InitiativeForms.Fits`): not a score, not archived, of a section
that is live, not archived, applies to `initiative`, at level 1 and without
`section_groups` rows (§7.2 keeps it so). Delivered only where the field is visible to
the user, as `template_field_defaults` – by these rules every user.

### `initiative_form_shares` [S, ro]

`id`, `form_id` → initiative_forms (cascade), `group_id` → groups (cascade), `access`
`read` \| `report` \| `edit` \| `manage` (CHECK), synced-row columns; unique (`form_id`,
`group_id`) where not deleted. *Goes to*: every initiative of the form gets exactly
these shares (§6 `items`); at least one with `edit` or `manage`.

### `initiative_form_groups` [S, ro]

`id`, `form_id` → initiative_forms (cascade), `group_id` → groups (cascade), synced-row
columns; unique (`form_id`, `group_id`) where not deleted. *Available to*: only these
groups' members may submit with the form; none: everyone with `initiatives` `create`.

Deleting a group tombstones its form shares and *available to* rows in its delete
batch; a form whose last *available to* group goes is archived rather than opened to
everyone.

## 8. Milestones and gates

### `milestones` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `item_id` | uuid → items | project |
| `kind` | text | `milestone` \| `gate` |
| `title` | text | |
| `description` | text null | |
| `due_date` | date null | |
| `status` | text | `planned` \| `in_progress` \| `done` \| `cancelled` |
| `completed_at` | timestamptz null | set by the server when the status becomes `done`; by a status report, noon of its `occurred_on` (§6 `status_reports`) |
| `decision` | text null | gates: `pending` \| `go` \| `no_go` \| `iterate` \| `pivot` \| `park` |
| `decision_note` | text null | |
| `decided_at` | timestamptz null | set by the server with a decision other than `pending` |
| `decided_by` | uuid null → users | 〃 (no foreign key) |
| `on_go_status_id`, `on_no_go_status_id` | uuid null → statuses | copied from the template |
| `color` | text null | null → project color |
| `sort_order` | text | fractional index |
| + synced-row columns | | |

### `dod_items` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `milestone_id` | uuid → milestones | |
| `text` | text | |
| `state` | text | `open` \| `done` \| `na` |
| `note` | text null | evidence (link or text); required when `na` |
| `state_changed_by` | uuid null → users | set by the server on every state change |
| `state_changed_at` | timestamptz null | 〃 |
| `sort_order` | text | fractional index |
| + synced-row columns | | |

## 9. Maps

### `maps` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `kind` | text | `canvas` \| `matrix` |
| `name` | text | |
| `description` | text null | |
| `owner_user_id` | uuid → users | |
| `settings` | jsonb | `{ "background": "#f8fafc", "grid": true, "snap": false, "gridSize": 20, "cardBadges": ["feasibility_index", "report:last"], "cardStatusLine": true }` – `cardBadges`: field keys and `report:last` (the *Last report* badge); `cardStatusLine`: projects' status lines on cards, absent = true |
| `matrix` | jsonb null | `kind = matrix`, see below |
| `default_view` | jsonb null | default visibility filter |
| `is_template` | bool | canvas templates (*Configuration: Manage*) |
| `template_source_id` | uuid null → maps | created from this template (informational) |
| `preview` | bytea null | small WebP thumbnail, rendered by the client |
| + synced-row columns | | |
| *`access`* | computed | §1.2 |

Map templates are delivered to every user (read access implied for *New map
from template*, manage with *Configuration: Manage*); their elements are copied on
the client. Matrix presets of packages are matrix map templates with one layer.

`matrix`:

```jsonc
{ "x": { "field": "feasibility_index", "label": "Ease of implementation", "min": 0, "max": 65,  "split": 32.5 },
  "y": { "field": "impact_score",      "label": "Business impact",        "min": 0, "max": 100, "split": 50 },
  "size": { "field": "business_value_chf" },
  "quadrants": { "tr": "Star initiatives", "br": "Quick wins", "tl": "Difficult but impactful", "bl": "Limited interest" },
  "filter": { "types": ["idea", "project"], "statusIds": [], "templateIds": [], "groupIds": [] } }
```

`x`, `y` and `size` may only name fields of level-1 sections (§7.2), checked on
every insert or change of `matrix`; a key no field has is still accepted.

### `map_layers` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `map_id` | uuid → maps | |
| `name` | text | |
| `sort_order` | text | fractional; higher = on top |
| `is_visible` | bool | shared default |
| `is_locked` | bool | its elements can't be changed (the client leaves them out of every change; the server doesn't refuse: a lock guards against accidents, doc 24 decision #10) |
| `locked_selectable` | bool not null default false | doc 24 §4 (migration `LockedSelectableLayers`): with `is_locked`, a click still selects its elements (*Locked, selectable*); without, clicks go through them. Meaningless while unlocked; unlocking sets it back to false. Patchable with *edit*, shared like the lock; in packages a map template layer's optional `lockedSelectable` |
| + synced-row columns | | |

Every map has at least one layer. A row a device got before the migration has no
`locked_selectable`: the client reads it as false (and names false as its old value
in a patch).

### `map_elements` [S]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `map_id` | uuid → maps | |
| `layer_id` | uuid → map_layers | |
| `kind` | text | `item` \| `milestone` \| `timeline` \| `rect` \| `ellipse` \| `line` \| `text` \| `image` \| `person` \| `video` \| `icon` (doc 21 §7) \| `file` (doc 21 §5) |
| `z` | text | fractional index within the layer |
| `x`, `y` | double precision | finite, within ±1,000,000, rounded to 2 decimals |
| `width`, `height` | double precision | > 0 |
| `item_id` | uuid null → items | `kind = item`; **not unique** – any number of cards per item and map |
| `milestone_id` | uuid null → milestones | `kind = milestone` (milestone or gate) |
| `project_id` | uuid null → items | `kind = timeline` |
| `person_id` | uuid null → persons | `kind = person` (cascade); a live person; any number of cards per person and map |
| `file_id` | uuid null → files | `kind = image` (a `map_image` of this map); `kind = video` with an upload (a `map_video` of this map); `kind = file` (a `map_file` of this map, doc 21 §5) |
| `text` | text null | text elements, labels |
| `points` | jsonb null | `line`: `[[x1,y1],[x2,y2]]` relative to `x`,`y` |
| `start_element_id`, `end_element_id` | uuid null → map_elements | connected line ends |
| `style` | jsonb | see below |
| `config` | jsonb null | kind-specific |
| + synced-row columns | | |

On matrix maps, item cards are **computed** from `maps.matrix` and have no rows;
only free elements (text, shapes, lines, images, person cards, videos) are stored.

CHECKs: each reference column is set exactly for its kind (`item_id` for `item`,
`milestone_id` for `milestone`, `project_id` for `timeline`, `person_id` for
`person`), `image` needs `file_id`, only `image` and `video` may have one; a
`video` has either `file_id` or `config.url` (`num_nonnulls(file_id, config ->>
'url') = 1`). Index `person_id`.

`style` (all keys optional):

```jsonc
{ "fill": "#fde68a", "stroke": "#334155", "strokeWidth": 2, "strokeStyle": "solid",
  "opacity": 1, "radius": 8, "fontSize": 16, "bold": false, "italic": false,
  "textColor": "#0f172a", "align": "left", "arrowStart": "none", "arrowEnd": "arrow",
  "lineType": "straight" }
```

`config`:

```jsonc
// item
{ "size": "compact" }
// timeline
{ "orientation": "horizontal", "spacing": "even", "milestoneIds": null, "showDates": true, "showLabels": true }
// person – expanded unless compact
{ "size": "compact" }
// file (doc 21 §5) – a map_file; a PDF's page picture is a map_image of the map; fileName and sizeBytes for its tile
{ "title": "Business case v3", "fileName": "Business case v3.pdf", "sizeBytes": 1400000,
  "previewFileId": "…" | null, "page": 1, "pageCount": 12 }
// icon (doc 21 §7) – one of good, bad, to_review, accepted, declined, check, pending, happy, funny, heart, laughter;
// `text` is its caption (≤ 60), `style` fill and opacity
{ "icon": "accepted" }
// video – an upload (file_id) or a link; the poster is a map_image of the map
{ "source": "file" | "link", "url": "https://…",   // link: https, a site of Maps:VideoSites, ≤ 2,000 characters
  "posterFileId": "…" | null, "durationS": 222, "title": "Customer pitch – v2" }
```

Deleting a person (manual persons only) removes their cards; directory persons
are never deleted, inactive ones stay on maps. Map templates copy videos, not
person cards.

Item color, image and status come from the item – identical on every card.

## 10. Fractional ordering

`z` (elements), `sort_order` of layers, milestones, DoD items and assignments use
**fractional index strings** (`fractional-indexing`: `a0`, `a0V`, `a1` …).
Reordering writes one row (front/back/forward/backward: the selected rows that
pass another one; `PGPM.WebUI/src/domain/fractional.ts`); ties are broken by
`id`. Keys and ids compare by code unit – never `localeCompare` (`"Zz" < "a0"`);
PostgreSQL orders them with `COLLATE "C"`. The server accepts the package's
default format only, at most 255 characters (`PGPM.Lib/Helper/FractionalKey.cs`).

## 11. Synchronization

### 11.1 `sync_counter` (server-only)

Single row `id = 1`, `value bigint`. Locked `FOR UPDATE` by every write
transaction that touches a synced table; incremented once per changed row.
Global (not per user) because data is shared.

### 11.2 `sync_mutations` (server-only)

Idempotency log: `mutation_id` PK, `user_id`, `client_id`, `batch_id`,
`table_name`, `row_id`, `op`, `status`, `result` jsonb (stored answer and its field
conflicts, replayed on retry), `processed_at` (pruned after 30 days). The batch
columns let a share insert find its item's insert in an earlier request.

### 11.3 `delete_batches` (server-only)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | = `delete_batch_id` on the rows |
| `root_kind` | text | `item` \| `map` \| `other` \| `app` (doc 25) |
| `root_table` | text | the root row's table (wire name): a restore needs the right to delete that row |
| `root_id` | uuid | the deleted item or map (for `other`: the row the delete started with) |
| `deleted_at`, `deleted_by` | | |
| `restored_at`, `restored_by` | null | set on restore |
| `purged_at`, `purged_by` | null | set on permanent delete |

- **Trash** = batches with `root_kind` `item`/`map`/`app`, not restored, not purged
  (an app's for its owner and those who manage it).
- **Restore** un-deletes all rows of the batch (new `seq`, `rev + 1`), skipping
  rows whose parent no longer exists (e.g. cards on a map that is itself deleted)
  and duplicates of unique pairs.
- **Purge** physically deletes the rows and files of the batch and raises
  `sync_state.tombstone_horizon_seq`.
- Tombstones of `other` batches (map element removals, unassignments, …) are
  pruned after `Sync:TombstoneDays` (90).

### 11.4 `sync_clients`, `sync_state`, `sync_evictions` (server-only)

- `sync_clients`: `id` (client-generated), `user_id`, `user_agent`,
  `app_version`, `last_seen_at`, `last_seq`, `pending_count`, `conflict_count`,
  `live_connected` (bool), `horizon_seq` (the tombstone horizon when the device
  last pulled from 0). Deleting a row makes that client reset.
- `sync_state`: single row, `tombstone_horizon_seq bigint` – the highest seq ever
  physically removed. A cursor below it resets only if the horizon rose after the
  device's last pull from 0.
- `sync_evictions`: `id` bigint PK, `user_id`, `seq` (from `sync_counter`),
  `root_kind` (`item` \| `map` \| `report` \| `app`), `root_id`, `at`. Written when a user
  **loses** access to an item, map or app, or when a status report's level is raised
  above their clearance (`report`: the report and its files); delivered with the
  pull/live feed to that user only; the client deletes the root and everything
  below it. Pruned after 90 days (older cursors reset anyway).
  `delete_batches.root_kind` has no `report`: reports and requests are deleted
  with their item.

### 11.5 Visibility in the pull and access changes

| Table | Delivered to a user when |
|---|---|
| `items` | access ≠ none (§4.1: shares, roles) |
| `item_shares`, `milestones`, `dod_items`, `assignments` (item/milestone), `item_links` (from) | parent item readable |
| `item_sections`, `field_values`, `form_requests` | item readable **and** section visible (§7.3, level §7.2) |
| `files` (item) | item readable, and the section visible (`section_id`), and the report's level within the clearance (`report_id`) |
| `status_reports` | item readable **and** `level` ≤ the user's clearance |
| `maps`, `map_shares`, `map_layers`, `map_elements`, `files` (map) | map readable, or map is a template |
| `apps`, `app_shares` | app usable: admin, owner, or shared with a group of the user's or with the user (§15) |
| `app_records` | app usable, and the entry shared (`user_id` null) or the user's own – never another user's, admins included (§15) |
| `persons` | a `person_refs` row makes the person visible (§5): own, of a live readable item (section visible), of a live readable map |
| `groups`, configuration tables | always (`sections`, `field_definitions`, `template_field_defaults`, `initiative_form_fields`: only if visible) |
| `saved_views` | own or shared |
| `user_settings` | own |

| Change | Handling |
|---|---|
| Share **added or raised** (item/map/app) | **re-stamp** the root and all rows below it → normal pull/live feed delivers them (with the new computed `access`) |
| Share **removed or lowered** | re-stamp (users keeping access get the new `access`); for users who **lost** access entirely: insert `sync_evictions` rows |
| An item assignment with a granting role added, its role raised, lowered or removed | as a share: re-stamp the item's subtree; evictions for users who lost access entirely |
| Owner transferred | re-stamp; eviction for the old owner if no access remains |
| Group membership changed, admin flag changed, `section_groups` changed, a section's `level` changed, a group's `clearance` changed (members whose clearance changes), a role's `grants` changed or a granting role deleted (the users holding it on an item), a person linked to or unlinked from a user | `users.access_epoch += 1` for affected users → `reset` |
| A status report's `level` raised | `sync_evictions` (`report`) for the item's readers no longer cleared; lowered: the patch's new seq delivers it |
| A person becomes visible or stops being visible | no re-stamp: the device asks `POST /api/v1/persons/reconcile` for the persons it misses (`rows`) and those it holds (`gone`), after pulls that name unknown persons, after removals and evictions, and once a day |
| A form request's person no longer qualifies (access, assignment, section, visibility) | the system cancels it (`ended_why`) |
| Client cursor < `tombstone_horizon_seq` | `reset` |

Reset = the client pushes its outbox, wipes the synced stores and pulls from 0.

## 12. History and audit

### `change_log` (server-only, read through the API)

| Column | Type | Notes |
|---|---|---|
| `id` | bigint identity PK | |
| `at` | timestamptz | |
| `user_id` | uuid null | null for system jobs |
| `source` | text | `ui` \| `mcp` \| `admin` \| `directory` \| `restore` \| `system` \| `ai` (the apps' chat changing an app's code, doc 25 §9.3) \| `app` (a change an app proposed and its user applied, doc 25 §8.3) |
| `entity`, `entity_id` | text, uuid | |
| `item_id` | uuid null | root item for the History tab |
| `map_id` | uuid null | |
| `action` | text | `create` \| `update` \| `delete` \| `restore` \| `share` \| `conflict` \| `conflict_resolved` |
| `changes` | jsonb | `[{"field":"title","old":"A","new":"B"}]`; `conflict`: `{"field","yours","theirs","by"}`; `conflict_resolved`: `{"field","resolution":"mine"|"theirs"|"edited"}` |
| `client_changed_at` | timestamptz null | |
| `correlation_id` | text | |
| `batch_id` | uuid null | the outbox batch (§14.1) of a browser's push; null for MCP, admin and system writes (grouped by `correlation_id`) |
| `app_id` | uuid null | `source = app`: the app whose proposal this was (no foreign key); the History says *via the app …* (migration `Apps`) |

Indexes (`item_id`, `at desc`), (`map_id`, `at desc`), (`entity`, `entity_id`),
(`item_id`, `batch_id`), (`at desc`) (doc 31: Recent changes' 14 days across every
object, migration `RecentChanges`). Map element moves are logged compactly and pruned after
90 days.

The History (docs/01 §4.8) is built from these rows when it is read, on the
server (doc 03 §11.15): one entry per operation (`batch_id`, else
`correlation_id`), names resolved with the viewer's visibility (current names,
*archived* / *deleted* marked), the columns each table hides left out (ids,
`sort_order`, hashes, sizes, upload states). Nothing of the names is stored. Field comments are `field_values` rows' `comment` key; a
status report's rows are shown only within the viewer's clearance; the values a
requested person entered while a form request was open are marked as the
request's when read (no column). Reading needs *History: View*
(`group_rights.area = 'history'`).

### `audit_log` (server-only, PNMTD)

Security and administration events: sign-in, SSO provisioning, Microsoft
account linked/unlinked, membership (source `entra`/`ui`), rights, users,
MCP tokens, configuration changes (a role's `grants` among them), sharing
changes, confidentiality levels and clearances (`section.level_changed`,
`group.clearance_changed`), restore/purge, denied requests. Columns: `id` (uuid v7), `at`, `event` (dotted lower case: `auth.login_failed`, `user.provisioned`),
`actor` (`user` \| `mcp` \| `system` \| `entra`; the CLI and the seeds are `system` with `actor_ref` `cli` /
`seed`), `actor_user_id`, `actor_ref`, `subject_type` (`user` \| `group` \| `person`, …), `subject_id`, `detail`
jsonb, `ip`, `correlation_id`. No foreign keys: an entry outlives its user. `detail` holds what PNMTD has columns
for: `{username, subjectName, summary, outcome: succeeded|failed|denied, error ("409 last_admin"), request
("PUT /api/v1/users/{id:guid}"), userAgent, changes: [{object, field, old, new, kind, summary}], changesLeftOut}` –
secrets only as `kind: "secret"`, never a value. Indexes (`at`), (`subject_id`, `at`), (`actor_user_id`, `at`),
(`event`).

## 13. User settings

### `user_settings` [S] (own rows only)

`id`, `user_id`, `key`, `value` jsonb, synced-row columns; unique (`user_id`,
`key`) where not deleted. A second insert of the same key (another device,
offline) becomes a patch of `value` – the later one wins, no conflict.

```jsonc
// list:<type> – last used list state
{ "viewId": null, "search": "", "filters": { "statusIds": ["…"] }, "sort": ["-updated_at"],
  "columns": ["key","title","status","field:feasibility_index"] }
// map:<id> – personal map view
{ "types": ["note","idea","lead","project","milestone","person","drawing"], "statusIds": null,
  "personIds": null, "quadrants": null, "hiddenLayerIds": [], "showLinks": false,
  "showAssignments": false, "viewport": { "x": 0, "y": 0, "k": 1 } }
// share:default – Account → Default sharing (docs/01 §4.2); no shares: no personal default
{ "shares": [ { "groupId": "…", "access": "edit" } ] }
// share:recent – the last 10 groups picked to share with, most recent first (the group picker)
{ "groupIds": ["…"] }
// app:<id> – an app's input values and what its runs kept (pgpm.keep), the user's own (doc 25 §5.2)
{ "values": { "phase": "PoC" }, "kept": { "lastExport": "2026-11-30" } }
// apps:pinned – the apps shown as tabs on the user's Dashboard, in order (doc 25 §6.5)
{ "ids": ["…"] }
```

Device-local UI state (theme, sidebar, column widths, Markdown editor modes
`{page, field}`) stays in `localStorage` (PNMTD `stores/preferences.ts`).

### `app_settings` [S, ro] (doc 21 §2.8)

The instance's settings, **one row** (`id` `019ac000-0000-7000-8000-000000000001`,
made by the first save), synced to every signed-in user without an access
filter; written by `/api/v1/config/settings` (*Configuration: Manage*), audited.
No row: the defaults.

| Column | Type | Notes |
|---|---|---|
| `welcome_shown` | boolean | the Dashboard's welcome box shows (with a title or content) |
| `welcome_title` | text null | one line, ≤ 120 |
| `welcome_body` | text null | Markdown, ≤ 20,000 |
| `initiative_title`, `initiative_text` | text null | the initiative box's heading (≤ 80) and text (≤ 300); null: the defaults |
| `logo` | bytea null | the own logo: PNG, JPEG or WebP by its bytes, ≤ 64 KB, ≤ 464 × 96 px; base64 on the wire; null: the PGPM mark |
| `logo_sha256`, `logo_content_type`, `logo_width`, `logo_height` | | its hash (the address `/api/v1/info/logo/{sha256}`), type and size |
| `logo_text` | text null | the drawer's second line, one line, ≤ 40 |
| + synced-row columns | | |

## 14. Client database (IndexedDB, Dexie)

Database `pgpm`, additive versioned migrations (the registry `local/tables.ts`,
`dbVersion` 10).

| Store | Key | Indexes | Content |
|---|---|---|---|
| one store per synced table | `id` | parent ids (`item_id`, `map_id`, `milestone_id`, `from_item_id`, `to_item_id`, `section_id`, `person_id`, `report_id`), `type`, `status_id` | server row **with pending outbox changes applied** |
| `outbox` | `seq` autoIncrement | `table+id`, `batch` | pending mutations (§14.1) |
| `conflicts` | `id` | `table+id`, `map_id` | held-back changes awaiting a decision (§14.2) |
| `blobs` | file `id` | `cached_at`, `held` | file bytes (cover/map images eager, attachments on demand; 200 MB budget); `held`: the files of a status report or an initiative not submitted yet, by the draft that holds them (no `files` row yet) |
| `uploads` | file `id` | `error` | a map video's upload bookkeeping (next chunk, refusal, waiting) beside its bytes, so progress never rewrites the video |
| `drafts` | key | | unsaved description/create-dialog state, report drafts, an initiative's submission per form (`new:initiatives:<form>:<id>`, swept after 30 days) |
| `app_screens` | `appId` | | an app's last screen on this device (doc 25 §5.2), shown at once while it runs again; never synced, it shows the viewer's data |
| `meta` | key | | `cursor`, `accessEpoch`, `clientId`, `lastSyncAt`, `userId` (whose data it is), `resolved` (decisions not reported yet), `personsReconciledAt` and `personsUnknown` (the persons' reconcile, §11.5); the cached `/auth/me` stays in localStorage (read synchronously at start) |

| Version | Adds |
|---|---|
| 1 | the local stores, `items`, `item_shares`, `groups`, `persons`, `user_settings` |
| 2 | every other synced table of release 1.0; the index `items.originItemId` |
| 3 | the index `map_elements.personId` (person cards); the store `uploads` |
| 4 | `form_requests` (indexes `itemId`, `personId`) |
| 5 | `report_types`; `status_reports` (indexes `itemId`, `typeId`); the index `files.reportId`; `blobs` by `held` |
| 6 | `initiative_forms`; `initiative_form_fields`, `initiative_form_shares`, `initiative_form_groups` (index `formId`, below their form) |
| 7 | `app_settings` (doc 21 §2.8) |
| 8 | the index `status_reports.reviewState` (doc 21 §4.7: the reports to review) |
| 9 | `apps` (index `ownerUserId`), `app_shares` (indexes `appId`, `groupId`, `userId`, below their app); the local store `app_screens` (doc 25) |
| 10 | `app_records` (index `appId`, below its app; a shared entry's null `userId` is no key, so no compound index – doc 29) |

Rows are stored whole, so new columns without an index need no version:
`field_values.comment`, `items.statusLine…`, `sections.level`,
`files.sectionId`, `assignments.roleId`, `groups.preselectForNewItems` and
`managedByEntra`, and with doc 20 `status_reports.completesMilestones` /
`meetsCriteria`, `report_types.forMilestones`, `items.initiativeFormId`,
`statuses.onConvert`. Persons the server no longer gives (`gone`) are deleted
locally, never pushed.

### 14.1 Outbox entry

```jsonc
{
  "mutationId": "0193…",          // uuid v7
  "batch": "0193…",               // entries that belong together (create dialog, template)
  "table": "items",
  "id": "0193…",
  "op": "patch",                  // insert | patch | delete
  "baseRev": 4,
  "changes": {                    // patch: changed fields with the value the user saw
    "title":      { "old": "Website", "new": "Website relaunch" },
    "style.fill": { "old": "#fff",    "new": "#fde68a" }
  },
  "row": null,                    // insert: complete row
  "clientChangedAt": "2026-11-26T09:12:00Z",
  "via": { "app": "0193…", "version": 12 }  // only on a change an app proposed (doc 25 §8.3)
}
```

`via` (`SyncMutationIn.Via`) marks a change an app proposed and its user applied. The server accepts it only when the app
exists and the user may use it, the user has *Apps that write: Use*, the app has *Write* (and *Delete* for a delete), and
the table is one of an item's (`items`, `item_shares`, `field_values`, `item_sections`, `milestones`, `dod_items`,
`status_reports`, `item_links`, `assignments`); the change is then written with `change_log.source = 'app'` and
`app_id`. An entry with `via` is never coalesced with one without, or with another app's.

Locally the entry also carries `seq` (the store key) and `sentAt` (set when a push takes it; a sent
entry is never coalesced again); neither is pushed. A stored row keeps its bookkeeping in
`_local: {serverRev, pending, base}` (docs/03 §11.7).

Consecutive patches of the same row are coalesced (first `old`, last `new`);
insert + delete of a never-synced row cancel out. In detail
(`PGPM.WebUI/src/local/outbox.ts`, `coalesce`, for entries not sent yet – a
merged entry keeps the first one's `mutationId`, `seq`, `batch` and `baseRev`):

- patch + patch → one patch; a key changed back to its original value (JSON
  equality) disappears, a patch without keys too. A key and a member of it
  (`style` and `style.fill`) are not merged.
- insert + patches → the insert with the patches applied to its row.
- patch(es) + delete → the delete with the first patch's `baseRev`.
- insert + delete → both dropped (with the patches between), unless another
  pending entry refers to the row (e.g. a field value's `item_id`).
- A later patch is not merged into an earlier entry when an insert between them
  is a row it refers to (a reference never arrives before its row).
- `baseRev` is `null` for inserts. Patch keys are columns or dotted members of
  jsonb columns; `applyPatch` creates missing objects, `undefined` removes a
  member; `rebase` re-applies pending patches on a fresh server row (a pending
  delete marks it `deleted`, a tombstone stays a tombstone).

### 14.2 Conflict entry

```jsonc
{
  "id": "0193…",
  "table": "items", "rowId": "0193…", "mapId": null,
  "kind": "field",                // field | deleted_by_other | changed_since_delete
  "fields": {
    "title": { "mine": "Website relaunch", "theirs": "Website 2027",
               "by": "Anna Muster", "at": "2026-11-26T09:10:12Z" }
  },
  "baseRev": 5,                   // server rev when the conflict was reported
  "createdAt": "2026-11-26T09:12:03Z"
}
```

*Keep mine* creates a new patch with `old = theirs`, `new = mine`; *Keep theirs*
drops the entry; *Edit* creates a patch with the edited value.

## 15. Apps (doc 25 §7; migration `Apps`; the mode: doc 30 §4, migration `LiveApps`; storage: doc 29, migration `AppRecords`)

### `apps` [S]

Small programs in JavaScript that run in the viewer's browser on the viewer's data (docs/01 §20). Synced, so that apps
open, run and are edited offline.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | v7, from the client |
| `name` | text | 1–120 (CHECK) |
| `description` | text null | ≤ 2,000 |
| `icon` | text null | one of a fixed list (`chart-bar`, `table`, `gauge`, … – `AppsTable.Icons`) |
| `code` | text | ≤ 256 KB (CHECK `char_length(code) <= 262144`); not in the History (its versions are) |
| `datasets` | text[] | what it reads, each once: `items`, `milestones`, `reports`, `requests`, `assignments`, `links`, `maps`, `persons`, and the server's `history`, `audit`, `mcpLog`, `aiUsage`, `directory`, `system` |
| `contexts` | text[] | item types it opens with (*Open with*): `note`, `idea`, `lead`, `project`, `initiative` |
| `mode` | text | `run` (default: one run per event) \| `live` (a session while shown, doc 30 §4) (CHECK `ck_apps_mode`); versioned, set with *edit*, by the AI too |
| `settings` | jsonb | `{ "timeLimit": 10, "background": false }` – an object, `timeLimit` 3–60 s (per run, or per step of a live app), `background` a bool (a live app's timers run on while it isn't shown) |
| `write`, `save_new`, `delete`, `ai` | bool | the flags; `save_new` and `delete` need `write` (CHECK `ck_apps_flags`) |
| `owner_user_id` | uuid | server-owned: the creator; no foreign key (an app outlives its owner's account, as a map) |
| `version` | int | server-owned: the current version's number (`app_versions.n`), 1 for a new app |
| `code_changed_at`, `code_changed_by`, `code_changed_via` | timestamptz, uuid, text null | server-owned, set when the code changes; `via` `ui` \| `ai` \| `restore` \| `package` \| `mcp` |
| + synced-row columns; *`access`* computed (§1.2) | | |

- **Insert**: *Apps: Create*; the flags `write`, `save_new`, `delete` need *Apps that write: Create* too.
- **Patch**: *edit* access; a flag needs *manage*, and `write`, `save_new` or `delete` also *Apps that write: Create*;
  `code` or `datasets` of an app with `write` need *Apps that write: Create*; a flag changed with `source = ai` is
  refused (`missing_right`: the AI never sets a flag). **Delete**: *manage*, to the Trash (`root_kind` `app`).
- **Every change of `code`, `datasets`, `mode` or a flag** – by the sync, the chat, MCP or a restore – adds an
  `app_versions` row in the same unit and raises `version`.

### `app_shares` [S, ro after creation]

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `app_id` | uuid → apps | cascade |
| `group_id` | uuid null → groups | restrict |
| `user_id` | uuid null → users | cascade; exactly one of `group_id` and `user_id` (CHECK `ck_app_shares_target`) – a share with one user exists for apps only |
| `access` | text | `read` (shown as *Use*) \| `edit` \| `manage` |
| + synced-row columns | | |

Unique (`app_id`, `group_id`) and (`app_id`, `user_id`) where not deleted and set; indexes (`group_id`, `app_id`),
(`user_id`, `app_id`). As `map_shares`: inserted by a client only with a new app in the same batch, later through
`PUT /api/v1/apps/{id}/shares` (*manage*, audited `app.shares_changed`), which re-stamps the app and evicts it from users
who lost it; kept when the app is deleted; no History.

### `app_versions` (server-only)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | |
| `app_id` | uuid → apps | cascade |
| `n` | int | unique per app (`app_id`, `n`) |
| `code`, `datasets` | text, text[] | as they were |
| `flags` | jsonb | `{ "write", "saveNew", "delete", "ai" }` |
| `mode` | text | `run` \| `live`, as it was (CHECK `ck_app_versions_mode`; migration `LiveApps`) |
| `source` | text | `ui` (the sync) \| `ai` \| `restore` \| `package` (unused until apps come in packages) \| `mcp` |
| `user_id` | uuid null | who |
| `chat_message_id` | uuid null | the chat message whose tool call made it |
| `summary` | text null | one line: the AI's, MCP's, *Saved*, *Restored v12* |
| `created_at` | timestamptz | |

The newest 200 per app are kept. Read through `GET /api/v1/apps/{id}/versions` (*Use*); a restore (*edit*) writes a
version's code, datasets and mode back as a new version, the flags and settings as they are.

### `app_records` [S] (an app's storage, doc 29)

What an app keeps between runs (`pgpm.shared`, `pgpm.mine`): one row per entry, a collection, a key and a JSON value,
shared by the app's users or one user's own.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid PK | v7, from the client |
| `app_id` | uuid → apps | cascade; the parent: deleted, restored and evicted with the app |
| `user_id` | uuid null → users | cascade; **null: shared** by every user of the app; else the entry is this user's, and only theirs |
| `collection` | text | 1–64 of `[a-z0-9_-]` (CHECK `ck_app_records_collection`) |
| `key` | text | 1–200 (CHECK `ck_app_records_key`) |
| `value` | jsonb | any JSON value, ≤ 64 KiB as compact JSON (65,536 characters) |
| `app_version` | int | server-owned: the app's `version` at the write (insert and patch) |
| `value_size` | int | hidden (never delivered): the value's length as compact JSON, summed for the limits |
| + synced-row columns (`created_by`, `updated_by`: who wrote it) | | |

Unique (`app_id`, `user_id`, `collection`, `key`) where not deleted, `NULLS NOT DISTINCT` (`ix_app_records_entry`: one
shared entry per key); index (`app_id`, `user_id`, `collection`). No History. Not versioned: a restored version of the
code leaves the storage alone; a *Duplicate* of the app starts empty.

- **Delivered**: the shared entries of the apps the user may use, and the user's own entries there (§11.5).
- **Insert, patch**: *Use* of the app, not deleted (`parent_missing` otherwise); `user_id` null or the writer's own
  (another user's: `missing_access`); patchable: `value` only. **Shared entries** of an app that reads any dataset (beyond
  `catalogue` and `me`, which every app gets) need the app's `write` flag and the writer's *Apps that write: Use*
  (`missing_right`: "Saving to this app's shared storage needs Apps that write: Use: the app reads PGPM data.", doc 29 §6),
  checked against the app as it is at the write.
- **Delete**: an own entry by its user; a shared one with *Use* under the same guard (the code), or with *manage* of the
  app regardless (the storage drawer's *Clear*).
- **Never** from the AI (`source = ai`: `missing_right`) or MCP (`not_supported`), nor with a `via` (`not_supported`: the
  entries are the app's already).
- **Limits** (`AppStorageLimits`, doc 29 §4.4): shared, per app, 10,000 entries and 8 MiB (the sum of `value_size`); own,
  per user and app, 2,000 entries and 2 MiB; 50 collections per app and scope. Checked on an insert of a new key and on a
  value that grows, counting live rows: `storage_full` ("The app's shared storage is full (10,000 entries): delete entries
  first.", "… (8 MB) …", "Your storage in this app is full (2,000 entries) …", "At most 50 collections in the app's shared
  storage: delete one first."). The sync counter's lock, taken before a write unit reads, keeps two batches from both
  passing.
- **Merges** (per row, docs/03 §11.5): a second insert of a shared key is `PatchFromNull` (another value: a conflict on
  `value`, theirs kept), of an own key `PatchOverwrite` (the later wins). A patch of a shared entry is compare-and-set (its
  `old` must be the current value, else a conflict); of an own entry last-writer-wins.
