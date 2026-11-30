# PGPM – Duplicating, and enabling and disabling project templates (plan)

> Status: built (2026-11-30), packages **P20–P24**, with the *Deviations* at the end; decisions all as recommended ·
> wishes W27–W28 (§1) · decisions: §12
> Builds on project templates (docs/01 §10.2, docs/02 §7.7), initiative forms (doc 20 §6.4), conversions (docs/01 §8,
> `local/items.ts`), map duplicates (docs/01 §12.1), configuration packages (docs/03 §17) and confidentiality (doc 14)
> Changes: [01](01-functional-overview.md) §4 (new §4.13), §4.11, §6.1, §10.2, §11, §12.1, §12.9, §19.3 · [02](02-data-model.md) §6 `items`
> (template rule), §7.7 · [03](03-implementation-reference.md) §3.3 (endpoints), §12.9, §17 · admin guide (templates,
> initiative forms, packages) · user guide §6, §10

## 1. The wishes

As written on 2026-11-30, numbered on from doc 21:

| # | Wish | Package |
|---|---|---|
| W27 | "Currently it's not possible to duplicate stuff like for example project templates": where would a duplicate function make sense? | §3 answers; **P20**–**P24** build it |
| W28 | Project templates can be **disabled and enabled**. | **P20** |

| Package | Size | Depends on |
|---|---|---|
| P20 Project templates: switch and duplicate | M | – |
| P21 Initiative forms: duplicate (and the same switch, decision #2) | S | P20's pattern |
| P22 Duplicating an item | L | P20's template rule (§4.3 step 3) |
| P23 Duplicating a milestone or gate | S | – |
| P24 Small copies: a field, a report type, a map template | S | – |

---

## 2. Today

### 2.1 What can be copied

| What | Copy today |
|---|---|
| Maps (canvas, matrix) | ⋯ → *Duplicate…*: layers, elements, the files of images and videos, the original's shares (`local/maps.ts` `duplicateMap`). Not offered on a template. |
| Map templates | *New map from this template* (a plain map, without item and person cards). No copy of a template as a template. |
| Map elements | Copy, paste, *Duplicate* (Ctrl+D) (`maps/editor.ts`). |
| Saved views | *Save as new view…* (`SavedViewMenu.vue`). |
| Ideas, leads, initiatives | Only a **conversion**: it copies sections, values and comments, files, shares, persons and links into another type. The source changes status, and it converts once. |
| Configuration | Packages export and import it **between** installations. Within one, a re-import updates in place by key and never copies. |
| Everything else | **No copy:** project templates, initiative forms, sections, fields, report types, statuses, roles, groups, items of the same type, milestones, status reports. |

### 2.2 Disabling a template today

Templates can already be switched off, but under the name *Archive*:

- **The list** (`views/admin/templates/TemplatesView.vue`). The row's ⋯ menu has *Archive* and *Unarchive* (online,
  `POST /api/v1/config/templates/{id}/archive|unarchive`). Archived rows are hidden. The *Show archived (n)* switch
  appears only once one exists, so the action is easy to miss.
- **What archived means.** The template is not offered in *New project* or the convert dialog (`selectableTemplates`
  in `local/templates.ts`). MCP doesn't offer it either (`ItemSetup.TemplateAsync`, `LookupTools`). Projects made from
  it keep it (`items.project_template_id`).
- **A new template is offered at once.** It goes to every user's *New project* while it is still being built.
- **Templates can't be deleted**, only archived.

Three gaps matter once disabling becomes an everyday switch:

1. **The server refuses a project insert whose template is archived** (`ItemTables`: "No such template (or
   archived)"). A project created offline from a template that someone disables meanwhile bounces. So would a copy of
   a project made from a disabled template (P22).
2. **A package update re-enables the template.** `PackageImporter.WriteTemplateAsync` sets `IsArchived = false` on
   every write. The package form doesn't contain `archived`, so an admin's disabled template comes back as soon as a
   package update changes it.
3. **The export leaves archived templates out** (`ExportAsync`: "every live, non-archived configuration entity").

---

## 3. Where duplicating makes sense

| Candidate | Verdict | Why | Package |
|---|---|---|---|
| **Project templates** | **Yes** | The richest configuration object: statuses, sections, defaults, shares, milestones and gates with DoD criteria and status suggestions. A variant ("AI use case – light") is the common case, and rebuilding it means many dozens of entries. | P20 |
| **Initiative forms** | **Yes** | Intro, labels, fields with modes and presets, *Goes to* and *Available to*. A second form for another audience is a variant of the first. | P21 |
| **Projects** (and ideas, leads, notes) | **Yes** | A project that ran well is the best starting point for the next one: its sections and values, milestones and DoD, files. A template covers the generic case, a copy the concrete one. | P22 |
| **Milestones and gates** | **Yes, small** | Recurring checkpoints ("Sprint review 1, 2, 3"; gates with the same DoD), on a project and in the template editor. | P23 |
| **Fields** | **Yes, small** | A select with many options and colours, or a rating with its labels, is tedious to rebuild. Only the key is new. | P24 |
| **Report types** | **Yes, small** | The body template is most of the work. The create dialog exists, so this is just a prefill. | P24 |
| **Map templates** | **Yes, small** | Today: *New map from this template*, then *Mark as template*, two steps that lose the name. | P24 |
| Sections | Not now | Every field needs a new key (unique, immutable), and score inputs, caps and matrix axes name keys, so a copy must rewrite them. A field copy covers most of the need. | – |
| Groups | Not now | Rights are one page of switches. A copy would have to choose between section access, form groups and shares. Reconsider when many similar groups appear (doc 12). | – |
| Statuses, assignment roles | No | A few fields each; creating anew is as fast. | – |
| Status reports (*New report from this one*) | Not now | The report type's body template already gives the structure (doc 16), and a copy carries last period's text into the new report. Decision #12. | – |
| A template **from** a project (*Save as template*) | Later, own plan | The inverse of applying a template: values become defaults, due dates become offsets from the start. Valuable, but it is its own feature. Decision #12. | – |
| Initiatives | No | A submission belongs to its submitter (owner, *Submitter* role, daily limit). | – |
| Form requests, comments, History, users, persons, MCP tokens | No | Personal, or a record of what happened. | – |
| Maps, map elements, saved views, packages | Exists | §2.1. | – |

**Common rules for every copy:**
- **Name.** The copy's name is *Copy of …* (`copyName` in `views/maps/mapList.ts`), cut to the field's limit.
- **Package keys.** A copy of configuration gets no `config_keys` row. It is a local entity: a re-import never
  touches it, and the export makes up a key from its name.
- **Online or offline.** Configuration copies are online (as all configuration writes); content copies work offline.

---

## 4. P20 – Project templates: switch and duplicate (W27, W28)

### 4.1 Enabled and disabled

- **One state, two names** (decision #1). For templates the UI says **Enabled** and **Disabled**, and that is stored
  in `project_templates.is_archived`. There is no migration, and the endpoints stay as they are.
- **The list.**
  - Every row has a switch **Enabled** (`aria-label` "Enabled: <name>"). It works online only and calls
    *archive*/*unarchive*.
  - A disabled row is dimmed and tagged *Disabled*.
  - All templates are shown; the *Show archived* switch goes away (decision #3).
  - The order arrows move disabled templates too.
- **No confirmation.** Switching is reversible. The toast says "<name> is no longer offered for new projects" or
  "<name> is offered again".
- **The editor.** A switch *Offered for new projects* sits in the first block and is saved with *Save* or *Create
  template*.
  - A new template starts **enabled**, as today.
  - A duplicate starts **disabled** (decision #6).
- **What disabled means.** It is not offered in *New project*, the convert dialog, or MCP (`create_project`, the
  conversion tools, the lookups), exactly as archived is today.
  - Projects made from it keep it: their overview, the list column and the *Template* filter still name it.
  - **New:** the server accepts a project insert that names a disabled template (decision #4). An offline create or a
    project copy (P22) doesn't bounce, and the server completes it with the template's hidden sections as usual. The
    dialogs and MCP still only offer enabled templates.
- **Packages** (decision #5).
  - An update keeps an admin's choice: `WriteTemplateAsync` sets `IsArchived = false` on **create** only.
  - The export leaves disabled templates out, as today.

### 4.2 Duplicate

- **Where.** *Duplicate* in a row's ⋯ menu, and in the editor's header for an existing template. If the editor has
  unsaved changes, it asks to save first, because the server copies the saved template.
- **Who.** *Configuration: Manage*, online.
- **What happens.** The server makes the copy (decision #7), and the client opens the copy's editor. The toast says
  "Copy of <name> created – disabled until you enable it".
- **What is copied.**
  - The name becomes *Copy of <name>* (at most 100 characters).
  - Description, colour, icon and default status.
  - The allowed statuses, the sections in order, **every** field default (also those of sections the admin can't
    see), and the default shares.
  - Every milestone and gate with kind, title, description, offset, DoD criteria, the *go*/*no-go* suggestions and
    order.
- **What the copy gets new.** New ids, `is_archived = true`, a `sort_order` after the last template, and no package
  key.
- **Why the server copies.** A configuration manager below a section's level doesn't have its definition or its
  defaults on the device (doc 14 deviation 1). A copy assembled in the browser would silently drop them.

### 4.3 Server

1. **The duplicate endpoint.** `POST /api/v1/config/templates/{id}/duplicate` (`ConfigTemplatesController`,
   `[Audit(AuditEvents.ConfigCreated)]`) calls `ConfigService.DuplicateTemplateAsync`.
   - It runs in one `SyncWrite` (source `admin`), so every device gets the copy live.
   - A deleted or unknown id gives 404.
   - The audit summary is "Template <copy> duplicated from <original>".
   - It returns the copy's `TemplateDetail`.
2. **The request.** `TemplateRequest` gets `bool? Enabled`. On create, null means enabled. On update, null leaves it
   unchanged. `ApplyTemplateAsync` sets `IsArchived = !Enabled`.
3. **The insert rule.** `ItemTables` checks only that the template exists (`!p.Deleted`); the message becomes "No such
   template." `ItemSetup.TemplateAsync` (MCP) keeps refusing disabled templates.
4. **The importer.** `WriteTemplateAsync` sets `template.IsArchived = false` only when `create`.
5. **OpenAPI.** Regenerate `openapi.json` and commit it with the change.

### 4.4 Client

1. `api/config.ts`: add `templatesApi.duplicate(id)`.
2. `views/admin/templates/TemplatesView.vue`:
   - the row switch replaces the ⋯ *Archive*/*Unarchive*;
   - the *Disabled* tag replaces *Archived*;
   - *Show archived* goes away;
   - the ⋯ menu gets *Duplicate* (`pi pi-copy`), which calls the endpoint, runs `engine.syncNow()` and routes to
     `template` with the copy's id.
3. `TemplateEditView.vue`: add the switch, and *Duplicate* in the header actions.
   - **To check:** the editor must wait for the copy to arrive by sync. It already waits for `parts`; make sure it
     shows a loading state rather than *Not found*.
4. `templateForm.ts`: add `enabled` to `TemplateForm`, `emptyTemplateForm` (true), `formFromParts` and
   `templateInput`.
5. Texts: "archived" becomes "disabled" in the template comments and messages (`TemplatePicker.vue`,
   `local/templates.ts`).

---

## 5. P21 – Initiative forms: duplicate

- **The endpoint.** `POST /api/v1/config/initiative-forms/{id}/duplicate` (`InitiativeFormService.DuplicateAsync`),
  with *Duplicate* in the list's ⋯ menu and in the form editor's header. The client opens the copy's editor.
- **What is copied.**
  - The name becomes *Copy of <name>* (at most 100 characters).
  - Intro, the title and description labels, *description required*, *allow files* and the default status.
  - The fields with mode, preset value and order.
  - *Goes to* (`initiative_form_shares`) and *Available to* (`initiative_form_groups`).
  - The copy has no initiatives, so it can still be deleted.
- **The copy starts disabled.** Form names must be unique only among enabled forms, so *Copy of X* never collides. If
  it would collide, enabling it refuses with 409 `duplicate_name`; that check already exists in `ArchiveAsync`.
- **The switch** (decision #2). The list and the editor get the same *Enabled* switch as templates. Enabling still
  runs today's checks (`initiative_form_unfit`, `duplicate_name`); on a refusal the switch flips back and shows the
  server's message.
- **The importer** already leaves a form's `is_archived` alone on an update; keep it so.

---

## 6. P22 – Duplicating an item

### 6.1 Behaviour

- **Where.** The item page's ⋯ menu gets *Duplicate…* for projects, ideas, leads and notes. Initiatives don't get it
  (§3).
- **Who.** The type's *Create* right, plus **edit** on the original (decision #8). Maps need only read, but items hold
  more confidential content.
- **The dialog**, shaped like `NewMapDialog`'s duplicate mode:
  - *Title*: *Copy of <title>*, 1–300 characters.
  - *Share with*: preselected with the original's shares, and editable.
  - For projects, *Start date*: the original's. Changing it moves every due date and the end date by the same number
    of days. Without an original start date the due dates stay as they are.
  - *Take along* checkboxes (decision #9):

    | Option | Default | Note |
    |---|---|---|
    | Milestones and gates | on (projects) | DoD criteria come along; everything starts over (below) |
    | Persons and their roles | **off** | Roles can grant access (doc 15), so people should be added on purpose |
    | Links to other items | on | Outgoing links only, e.g. *contributes to* the same ambition |
- **Always copied.**
  - Description, colour, the type's own columns (lead organisation, value, probability, dates, next action, source;
    a note's *pinned*), and a project's template reference and end date.
  - The sections, with the values and comments the user sees and may edit, as a conversion carries them.
  - The cover image, the attachments, and the images embedded in texts. These are copies that share the stored bytes
    (`copyFiles`), and texts are re-pointed at them (`rewriteFileLinks`).
- **Starts over.**
  - Status: the type's default, or the template's default status.
  - Status line: none. Owner: the user. Number: new.
  - Milestones: `planned`, decision `pending` (no note, no decided at or by).
  - DoD criteria: `open`, without notes.
- **Never copied.** Status reports, form requests, the History, the conversion origin, map cards, and the persons of
  milestones when *Persons* is off.
- **Offline.** One outbox batch on the device, like a conversion or a map duplicate. The toast offers *Open*.
- **Hidden sections** (decision #10).
  - The device has only what its user sees, so the copy has only that.
  - For a project with a template, the server's completion adds the template's hidden sections with their
    **defaults**, as for every new project from that template.
  - The values of sections the user sees but may not edit are left out, as in a conversion.

### 6.2 Build

1. **`local/items.ts`.**
   - Factor the copy steps out of `convertItem`: shares, persons, links, `filesToCopy`/`copyFiles`, and the carried
     sections, values and comments for `setUpItem`.
   - Add `duplicateItem(repo, sourceId, statuses, options)` on top of them. `convertItem` uses the same helpers, so
     behaviour stays the same.
2. **Milestones.** A new `copyMilestones(tx, sourceItemId, newItemId, { shiftDays, persons })` copies the milestones
   and `dod_items` with new ids and fractional keys, and resets their state.
3. **`views/items/DuplicateItemDialog.vue`** (new) and the ⋯ entry in `ItemView.vue`. Hide it where `allowsAccess(…,
   'edit')` or the *Create* right is missing.
4. **Server:** nothing new beyond P20's insert rule (§4.3 step 3). The item insert, its children and the completion
   exist already.

---

## 7. P23 – Duplicating a milestone or gate

- **On a project.** `MilestoneCard.vue`'s ⋯ menu gets *Duplicate* (edit access, offline).
  - The copy goes right after the original (a fractional key between it and the next) and opens in the milestone
    dialog, so the title and due date can be changed.
  - What is copied: *Copy of <title>*, kind, description, due date, colour, the *go*/*no-go* suggestions, the DoD
    criteria (`open`, no notes) and the persons.
  - It starts `planned`, with decision `pending`.
- **In the template editor.** `MilestonesEditor.vue` gets *Duplicate* per row.
  - It inserts a copy of the form row after it, without an id, so the copy gets one when saved.
  - The title becomes *Copy of <title>*. Nothing is written before *Save*.

---

## 8. P24 – Small copies

| What | Where | How |
|---|---|---|
| **A field** | *Sections & Fields*, the field's ⋯ → *Duplicate…* | Opens `FieldDialog` in create mode in the same section, prefilled from the field: *Copy of <label>*, type, help text, `config` (options with their ids, rating labels, score inputs and caps), *required* and the default value. **The key** is new: it is unique and immutable, so the dialog suggests the first free `<key>_2`, `<key>_3`, … Uses the existing create endpoint. |
| **A report type** | *Report types* ⋯ → *Duplicate…* | Opens the type dialog prefilled: *Copy of <name>*, description, icon, colour, *applies to*, *needs attention* and the body template. Not *Suggested for milestone reports* (only one type has it). Uses the existing create endpoint. |
| **A map template** | *Maps → Templates* ⋯ → *Duplicate…* (*Configuration: Manage* and *Maps: Create*) | `duplicateMap` with `isTemplate: true`; the server allows a template insert with *Configuration: Manage* (`MapTables.RequireTemplateRight`). The dialog hides *Share with*, because templates are for everybody. Today `MapsView.vue` offers *Duplicate…* only where `!map.isTemplate`. |

---

## 9. Data model and upgrade

- **No migration.** *Disabled* is `is_archived`, and copies are ordinary rows.
- **Behaviour that changes on upgrade:**
  - A project insert naming a disabled template is accepted (§4.3 step 3).
  - A package update no longer re-enables a template.
  - Templates and initiative forms say *Enabled*/*Disabled* instead of *Archived*.
  
  The release notes say so.
- **The package schema** is unchanged (decision #5).

---

## 10. Tests

- **Server (`PGPM.Tests`)**
  - **Template duplicate:**
    - every part is copied with new ids, including the defaults of a level-3 section duplicated by a level-1
      configuration manager;
    - the copy is disabled, has no `config_keys` row, and is audited;
    - 403 without *Configuration: Manage*; 404 for a deleted id.
  - **Templates:**
    - `Enabled` on create and update;
    - a project insert with a disabled template succeeds, and its hidden sections are completed;
    - MCP `create_project` refuses a disabled template.
  - **Importer:** an update of a disabled template keeps it disabled; a create is enabled.
  - **Form duplicate:**
    - fields, presets, *Goes to* and *Available to* are copied;
    - the copy is disabled;
    - enabling a copy whose name is taken gives 409 `duplicate_name`.
  - **`Hosting/EndpointAuditTests`:** both duplicate endpoints are in the matrix under *Configuration: Manage*.
- **Client unit tests**
  - **`TemplatesView`:** the switch calls archive or unarchive; disabled rows are shown and tagged; *Duplicate* routes
    to the copy.
  - **`TemplateEditView`, `templateForm`:** the `enabled` round trip; a new template is enabled.
  - **`InitiativeFormsView`:** the same for forms, including the switch flipping back on a refusal.
  - **`local/items` `duplicateItem`:**
    - each option on and off;
    - due dates shift with the start date;
    - states reset;
    - files are copied and texts re-pointed;
    - no status reports;
    - `convertItem`'s existing tests stay green after the refactoring.
  - **Milestone duplicate** (card and template editor), the **field copy's** key suggestion, and the **report type
    copy** without the milestone flag.
- **End-to-end (`e2e/`)**
  - Duplicate *AI use case*: the copy is disabled and not offered in *New project*. Enable it, and it is offered.
    Disable the original, and it is gone from the dialog while its projects keep it.
  - Duplicate a project offline, then sync: the copy has the sections, milestones and files, and no reports.
  - `no-dead-controls.spec.ts` and `a11y.spec.ts` cover the new switches and dialogs.

---

## 11. Steps

1. **P20 server:** the duplicate endpoint, `Enabled`, the insert rule, the importer fix, OpenAPI and tests.
2. **P20 client:** the list switch, *Duplicate*, the editor switch and tests.
3. **P23** template-editor part (it touches the same editor), then the project part.
4. **P21:** the form endpoint, the switch and *Duplicate*.
5. **P22:** factor the copy helpers out of `convertItem`, then `duplicateItem`, the dialog and tests.
6. **P24:** field, report type and map template copies.
7. **End-to-end specs**, then the documentation listed under *Changes*: docs/01 §10.2 (switch, duplicate), §19.3,
   §11, §12.1, §12.9, §6.1 (field copy), §4.11 (report type copy) and a new §4.13 *Duplicating an item*; docs/02 §6
   (template rule) and §7.7; docs/03 §3.3
   and §17 (importer and export); the admin guide (templates, initiative forms, packages: "an update keeps a disabled
   template disabled"); the user guide §6 and §10; the release notes.

**Done when:**
- `dotnet test`, the client checks (`check:api`, lint, unit tests) and the Playwright suite pass.
- By hand:
  - a duplicated template appears disabled, keeps the defaults of a confidential section, and is offered once
    enabled;
  - a disabled template survives a package update;
  - a project created offline from a template disabled meanwhile syncs without a refusal;
  - a duplicated project starts with fresh milestones and no reports.

---

## 12. Decisions

| # | Question | Recommendation |
|---|---|---|
| 1 | Is *disabled* a new state next to *archived*, or the same one? | **The same**, stored in `is_archived`, named *Enabled*/*Disabled* in the UI. Two states with the same effect ("not offered") would only confuse. No migration. |
| 2 | Which lists get the *Enabled* switch? | **Templates and initiative forms**: both are blueprints offered in a create dialog. Statuses, sections, fields, roles and report types keep *Archive*, where it means "retired". |
| 3 | Are disabled templates hidden in the list? | **No.** They are shown dimmed with a *Disabled* tag. There are few templates, and a hidden disabled template is how W28 came about. |
| 4 | May a project be created with a disabled template? | **Yes, on the server.** Disabled means "not offered". An insert that already applied the template (offline, or a project copy) is accepted. The dialogs and MCP offer only enabled templates. |
| 5 | Packages and disabled templates | **An update keeps the admin's choice.** The export leaves disabled templates out, as today. The alternative, `"enabled": false` in the package schema, needs the schema, `check-packages.py` and the importer, so not now. |
| 6 | How does a template start? | **New: enabled** (as today; the editor's switch can turn it off). **Duplicate: disabled**, so *Copy of …* isn't offered to everyone while it is reworked. |
| 7 | Where is a template copied? | **On the server.** Only the server has every field default, including those of sections the manager can't see. A client prefill would drop them silently. |
| 8 | Who may duplicate an item? | **Create right plus *edit* on the original.** The alternative is *read* (as maps). Items carry confidential values, and a reader can ask for a template. |
| 9 | What does an item copy take along by default? | Sections, values, files, milestones and links **on**; **persons off** (roles grant access). Never reports, requests, History or the status line. |
| 10 | Values of sections the user can't see | **Not copied:** the copy has what the user sees. A project's hidden template sections come with their defaults. Copying hidden values would need a server-side origin like a conversion's (`origin_item_id`), and that is out of scope. |
| 11 | MCP tools for duplicating | **Not now.** No `duplicate_*` tools; MCP has no configuration writes at all. |
| 12 | Sections, groups, *New report from this one*, *Save as template* | **Not in this plan** (§3). *Save as template* (a template from a project) is the most valuable follow-up: worth a plan of its own if wanted. |

## Deviations

As built: everything of §4–§10, and the documentation of §11 step 7. Where the build differs from the plan, or adds to it:

| # | Plan | As built |
|---|---|---|
| 1 | §7: a duplicated milestone opens in the milestone dialog. | Milestones are edited on their card (title, due date inline), so the list scrolls to the copy and highlights it, as after *New milestone*. |
| 2 | §6.1: the toast offers *Open*. | The copy's page opens, as after a conversion; the toast says *<Type> duplicated*. |
| 3 | §6.2 step 1: factor the copy steps out of `convertItem`. | `duplicateItem` reuses the helpers that were separate already (`filesToCopy`, `copyFiles`, `rewriteFileLinks`, `setUpItem`, `assignPerson`, `addLink`) and carries the values itself; `convertItem` is unchanged. `setUpItem` got `onlyCarried` (exactly the original's sections, none of the type's default sections), and the fields the original left empty are carried as empty, so no field default fills them. Milestones are copied by the new `copyMilestoneTo` (`local/milestones.ts`), which *Duplicate* on a card uses too. |
| 4 | §5: the form's switch in the list and the editor. | The form request got `enabled` as the template's. A disabled form's name needn't be free: the check runs when the form is or becomes enabled. The disabled state is set before the values are written, because a unique index on the enabled forms' names checks the first save. |
| 5 | §4.4: the switch calls *archive*/*unarchive*. | A PrimeVue switch keeps its own state: when the server refuses (a form's name taken, say), the list draws the switches again with the stored state. |
| 6 | §4.4 step 3: the editor waits for the copy. | The list and the editor wait for the sync before they open the copy, and the editor loads afresh when it goes from one template (or form) to another on the same page. *Duplicate* with unsaved changes asks *Save your changes first?* (*Save and duplicate*). |
| 7 | §8: the map template's dialog hides *Share with*. | It says *A template is for everybody who may make maps.* instead. |
| 8 | §10: an end-to-end test duplicates a project offline. | `e2e/duplicating.spec.ts` duplicates a template (renamed before it is switched on: other specs pick *AI use case* by name; switched off again at the end) and a project, online; the copy made offline is `local/duplicate.test.ts`'s (the device alone). `TemplatesView` had no unit test: it has one now. `initiative-forms.spec.ts` disables its form with the switch. |

