# Who can do what in PGPM?

Review of the implementation at commit `82f1452`, 2 December 2026. The group and role examples below use the shipped configuration. Administrators can change both on an installation.

The findings below describe that baseline. The six decisions in the [implementation plan](#implementation-plan) are now implemented. The administrator guide explains how to set type rights and inherited group shares. The user guide explains how to see and change individual access. [Administrator guide](admin-guide.md#6-users-groups-and-rights) · [User guide](user-guide.md#9-sharing)

The hardest question in PGPM is “Why can this person do this on this project?” The answer can span the account, several groups, the project's Share dialog, a person assignment, and the section or report being edited. The clearest symptom is the word **Private**. The Share dialog can say “only the owner and admins see it” while listing another person under **Access through roles**. Both displays use real data. Only the latter takes assignments into account. [Share dialog](../PGPM.WebUI/src/components/share/ShareDialog.vue) · [Access calculation](../PGPM/Sharing/AccessService.cs)

## How to work out effective access

| Question | Rule at the reviewed commit |
| --- | --- |
| Can the account use this feature? | Groups grant a level in each feature area. Take the highest level across all memberships **separately for each area**. An empty group adds nothing. A lower grant cannot cancel a higher one. The account's admin flag satisfies every area check and is required for managing users and groups. |
| How much access does the person have to this item? | The item levels are **None → Read → Report → Edit → Manage**. The owning account and admins get Manage. For everyone else, take the highest of all shares to the user's groups and all granting roles assigned to the user's linked person **on this item**. With no such path, access is **None**. A milestone assignment gives no access to its parent project. |
| Which content inside the item can they see? | Their clearance is the highest of all their groups, with **Normal** as the baseline and **Strictly confidential** for admins. Section visibility also checks the section's group rules. Reports carry their own confidentiality level. Even the account that owns the item can have sections hidden from it. |
| Can they perform this action now? | Apply the action's own conditions. Examples include an open request addressed to this person, a pending report, the author's identity, or a token's access ceiling. Start with these conditions when two people with the same displayed item level get different outcomes. |

The group that grants a feature, the group that shares the item, and the group that supplies sufficient clearance can all be different. Removing one membership can remove several permissions or leave the effective result unchanged because another grant still applies. Entra-mapped group membership follows the app roles on Microsoft sign-in. Manually managed memberships and the account's admin flag have their own controls. [Rights catalogue](../PGPM/Auth/Rights/Rights.cs) · [Session and group calculation](../PGPM/Auth/SessionCache.cs) · [Object and section checks](../PGPM/Sharing/AccessService.cs) · [Microsoft sign-in](../PGPM/Auth/Microsoft/MicrosoftSignInService.cs)

### What the group rights actually buy

The catalogue has 16 areas. Levels accumulate in the order defined **within each area**. For example, **AI View** includes **AI Use**, and **Apps that write Create** includes **Use**. There is no single View → Edit → Manage ladder for the application. [Server catalogue](../PGPM/Auth/Rights/Rights.cs) · [Client level ordering](../PGPM.WebUI/src/api/rights.ts)

| Area | Levels, lowest first | Practical effect |
| --- | --- | --- |
| Notes, Ideas, Leads, Projects, Maps, Apps | Create, independently for each | Create an object of that kind and become its owner. Someone with zero Projects rights can still edit a project shared with them at Edit. |
| Initiatives | Create → Manage | Submit through an available form. Manage adds triage. Changing status also needs Edit on that initiative. A submitter who owns the initiative still needs that group right to change its status. |
| History | View | See history for readable items, subject to content visibility. |
| Persons | View → Edit | Browse the directory and person pages, then maintain manual persons and person notes. Every signed-in user can already search active persons in a picker, from two characters and up to 30 results. |
| Configuration, Directory | Manage, independently | Configuration maintains templates, sections, assignment roles and other shared settings. Directory shows the Microsoft integration settings and permits running a directory sync. Applying a configuration package that creates or updates groups also requires an admin. |
| Audit log, System | View, independently | Inspect audit events or system information respectively. |
| MCP, AI | Use → View → Manage, independently | Personal use first. View adds cross-user oversight, including logs. Manage adds controls such as switching off another user's MCP token or stopping another user's AI run. |
| Apps that write | Use → Create | Run a shared writing app, then author writing functionality. Enabling writing on an existing app also requires Manage on the app. Editing its writing code requires at least Edit on the app. Proposed changes use the acting user's access to the underlying data. |

The shipped **Viewers** group can submit initiatives. A newly created group starts with empty rights unless rights are explicitly supplied or copied. A group called “Viewers” also places no Read ceiling on its members. Its name alone tells an administrator little about an individual's final access. [Core package](../PGPM/Packages/BuiltIn/core.pgpm.json) · [Group creation](../PGPM/Auth/GroupService.cs) · [Person search](../PGPM/Api/V1/PersonsController.cs) · [Package import](../PGPM/Packages/PackageImporter.cs) · [App writes](../PGPM/Apps/AppTables.cs)

## Where the rules are hardest to predict

### 1. Removing the last group share can leave the same person working on the project

Suppose Alex owns a project. Jo has **Edit** through a group and **Report** through the built-in **Project owner** assignment. Remove that group share and Jo drops to Report. Jo can still open the project, file a report and fill out milestones. If Alex transfers ownership to Jo, Jo gains Manage. The assignment and the owner field describe two different relationships. The role is attached to a *person* and becomes effective for their linked account. The Share dialog transfers ownership to a *user*. [Core role definitions](../PGPM/Packages/BuiltIn/core.pgpm.json) · [Owner transfer](../PGPM/Sharing/SharingService.cs) · [Project owner tests](../PGPM.Tests/Sync/ProjectOwnerTests.cs)

This also explains who can give someone access. Manage is required to change group shares. An editor can assign an item role granting Read or Report. Assigning a role granting Edit or Manage takes Manage. Changing the *definition* of that role under Configuration affects existing assignments across items. An administrator reviewing a single Share dialog sees only part of that chain. [Assignment rules](../PGPM/Items/ItemChildTables.cs) · [Role configuration](../PGPM/Config/ConfigService.cs)

### 2. “Report” includes direct edits, and “Edit” has limits

| Action on a project | What permits it in the web app |
| --- | --- |
| File a status report | Report or higher, with an applicable report type and a confidentiality level within the author's clearance. A status line supplied with it becomes visible to every project reader, even when the report itself is confidential. |
| Update milestone progress directly | Report or higher can change a plain milestone's status and a criterion's state or note, including criteria on gates. Editing the milestone's title or making a gate decision takes Edit. Claims submitted *inside a report* take effect when accepted in review. |
| Review a pending report | Edit or Manage. An editor can review a colleague's report, but editing its body is reserved to its author while pending or to a manager. Reopening a reviewed report requires Manage. |
| Change group shares, transfer ownership or move the project to Trash | Manage on the project. A manager can also restore it. Permanent deletion from Trash requires the account's admin flag. |
| Fill in a requested section | An editor who may edit that section can request it from an eligible assignee. An open request lets that person write its values with Report or higher, even outside the section's edit groups. The recipient must still see the section. |

The original project-owner design lists milestones as read-only. The current tests explicitly expect Report users to update progress. Someone consulting that design or relying on the name of the level would grant more authority than they intended. [Sharing and Trash controls](../PGPM/Api/V1/ItemsController.cs) · [Earlier project-owner design](15-project-owners.md) · [Milestone tests](../PGPM.Tests/Sync/ProjectOwnerTests.cs) · [Report and review rules](../PGPM/Reports/ReportTables.cs) · [Request tests](../PGPM.Tests/Sync/FormRequestTests.cs)

### 3. Restricting who edits a section can leave it visible to every cleared reader

Consider a confidential section with a single **Edit** entry for Compliance. All readers of the item with sufficient clearance can see the section. Compliance members with item Edit can change it. Adding a **View** entry for Review board changes the audience to cleared members of Review board or Compliance. The *first View entry* activates restricted viewing. Likewise, the first Edit entry restricts ordinary editing. The section editor explains clearance next to the level picker. Its separate group summary can still say “Everyone with access to the item sees it.” An administrator has to combine the two statements to get the actual audience. [Section editor](../PGPM.WebUI/src/views/admin/sections/SectionDialog.vue) · [Section predicates](../PGPM/Sharing/AccessService.cs) · [Confidentiality tests](../PGPM.Tests/Sync/ConfidentialityTests.cs)

### 4. “Share” and an empty sharing list mean different things in different places

| Object or setting | How its audience is determined |
| --- | --- |
| New ordinary item | The create dialog selects the first nonempty source of group shares in this order — template defaults, personal defaults, then the creator's groups flagged for preselection at Edit. The creator can change the selection. Clearing personal defaults can therefore bring back a group at Edit on the next creation. |
| New initiative | **Available to** decides who may use the form. **Goes to** determines the initial group shares the server applies to the submission. A submitter can route work to a team they do not belong to. |
| Map | Ordinary maps have group shares at Read, Edit or Manage. Map templates give every signed-in user at least Read, and Configuration Manage gives Manage on templates. |
| App | A new app is personal. It can be shared directly with individual users as well as groups. Its lowest share is displayed as **Use** and stored as Read. Sharing the app lets each recipient work with their own accessible data. |

[Sharing defaults](../PGPM.WebUI/src/local/sharing.ts) · [Initiative form rules](../PGPM/Initiatives/InitiativeRules.cs) · [Map and app access](../PGPM/Sharing/AccessService.cs) · [App sharing](../PGPM/Apps/AppService.cs)

### 5. The available explanations answer different questions

**Your access** shows group memberships and the groups supplying the highest feature level. The group's **Shared with** list shows direct shares of live items. The item's **Share** dialog shows group shares, assignment roles, the owner and, for an online manager, an audience count. None of those views explains why Jo can change a milestone yet cannot see a particular section. [Account view](../PGPM.WebUI/src/views/account/SecurityView.vue) · [Group details and effective rights](../PGPM/Auth/GroupService.cs) · [Share dialog](../PGPM.WebUI/src/components/share/ShareDialog.vue)

The answer also depends on where and when Jo acts. The browser caches rights for offline work. The server checks queued changes on sync, and a device processes access losses when it reconnects. An MCP token uses the holder's clearance and accessible objects, with a ceiling of Read for read tokens and Edit for write tokens, a restricted set of area rights, and no admin privilege. Even an item owner using a write token cannot transfer ownership or change sharing through it. [Session cache](../PGPM/Auth/SessionCache.cs) · [Sharing changes and eviction](../PGPM/Sharing/SharingService.cs) · [Offline behavior](user-guide.md) · [MCP ceilings](../PGPM/Mcp/McpRights.cs)

## What to simplify first

1. **Correct the audience statements.** An empty group list can safely say “No group shares.” Show ownership, role grants and template visibility alongside it. Give section administrators a combined summary such as “All project readers cleared for Confidential can view. Compliance editors can change values.” These changes address incorrect audience predictions with the existing rules.
2. **Use action names where a level is ambiguous.** Label the transferable account field “Item owner” and show “Project owner · grants Report” on the assignment. At the point of granting Report, list the three consequential actions — submit reports, update milestone progress, and fill requested sections. Make the direct milestone change and the reviewed report claim distinguishable before submission.
3. **Make the explanation specific to a person, object and action.** Start on the item with “Why do I have access?” Show each contributing grant, the effective level and any extra condition for the selected action. For Jo, “Report via Project owner. Reviewing a report requires Edit on this project” is enough. Use the same server rules that authorize the action and identify cached results when offline.

## Verification of current behavior

I compared the server rules, Vue components, built-in package definitions and guides, and ran 57 existing tests covering group rights, project owners, requests, report review, confidentiality, person lookup, group shares and apps. In the combined run, 56 passed. The group-share listing test failed its numeric search assertion and passed when run alone. The query matches either an item number or text in the title, and the test includes a random string in each title. A coincidental title match could explain the varying result. Its direct-share count and access-level assertions passed before it reached the search assertion. [Group-share test](../PGPM.Tests/Auth/GroupSharesTests.cs) · [Group search implementation](../PGPM/Auth/GroupService.cs)

## Implementation plan

Consider a team member who needs to update progress on every project. Give their group **Projects · Default Share · Report**. If they also need to create projects, give the group **Projects · Create**. Reserve **Projects · Manage All** for the people responsible for sharing, ownership and management of every project. These are separate decisions an administrator can make and a user should be able to see in the Share dialog.

### 1. Set type rights and preserve initiative triage

For **Notes, Ideas, Leads, Projects and Maps**, offer **None → Create → Manage All** independently for each type. For **Initiatives**, offer **None → Create → Triage → Manage All**. Apps participate in default sharing and the matrices below. Their existing creation and writing rights serve separate purposes.

| Type right | Effect for a member of the group |
| --- | --- |
| None | The group contributes no type-wide capability. A member can still work on individual objects through ownership, sharing or an assignment, or receive a higher type right from another group. |
| Create | Create objects of this type and own them. For an initiative, choose an available form. Access to other people's objects comes from other grants. |
| Triage (Initiatives only) | Includes Create. A triager can change status and convert initiatives they can edit. Conversion also requires Create on the target type. Triage grants no additional access to individual initiatives. |
| Manage All | Includes the lower levels for the type, including Triage for initiatives. Gives Manage access to every object of this type, including existing objects with an empty share list. The user can edit, share, transfer ownership, trash and restore them. Clearance, section restrictions, target-type creation rights on conversion, configuration-only actions and admin-only permanent deletion still apply. |

Add a distinct catalogue value `ManageAll`, displayed as **Manage All**. Implement it in both the queries that select readable objects and the checks that authorize actions on a single object. Use the same result for Share, audience counts, Trash and sync. Apply the MCP token's existing operation and access ceilings after evaluating the holder's access. [Rights catalogue](../PGPM/Auth/Rights/Rights.cs) · [Access service](../PGPM/Sharing/AccessService.cs) · [MCP ceilings](../PGPM/Mcp/McpRights.cs)

**Migrate existing Initiatives Manage grants to Triage.** This preserves triage for Members, Innovation team and custom groups on the initiatives they can already edit. Granting Manage All is a separate admin action. Update the status and conversion checks, seed data, built-in packages and package schema. Translate legacy Manage to Triage when importing older packages. Set the MCP write token's initiative capability ceiling to Triage, subject to the holder's own rights and the token's object-access ceiling. [Initiative rules](../PGPM/Initiatives/InitiativeRules.cs) · [Core package](../PGPM/Packages/BuiltIn/core.pgpm.json) · [Package schema](../spec/config-package.schema.json) · [MCP ceilings](../PGPM/Mcp/McpRights.cs)

### 2. Define Default Share on each group, per type

In **Groups & Rights → group → Default Share**, give each type its own setting. **Off** means the group receives no access through this setting. The selected level is the access inherited by the group's members.

| Type | Available settings |
| --- | --- |
| Note, Idea, Lead, Project, Initiative | Off, Read, Report, Edit, Manage |
| Map | Off, Read, Edit, Manage |
| App | Off, Use, Edit, Manage |

Default Share covers **every existing and future object** of the selected type, regardless of the creator's memberships. For example, setting Finance to Read on Projects makes existing projects readable by Finance, including previously private ones. Show the affected object count before an administrator saves a change. Switching the default off removes that source of access. An independent manual share, ownership, assignment or Manage All right can still supply access.

Store one policy per group and type. Display the inherited grant as a locked row such as **Finance · Read · Default Share**. A project manager can grant Finance **Edit** on one project through a separate explicit share. Show both sources and the effective level. Removing that Edit grant returns Finance to Read on the project when the default is its only remaining grant. Only the group's Default Share setting can change the inherited level. Apply the same highest-grant rule to initiative form routing, template defaults and optional personal preselection. For example, a form's **Goes to** groups receive their configured access in addition to the inherited initiative defaults. [Current creation defaults](../PGPM.WebUI/src/local/sharing.ts) · [Share replacement](../PGPM/Sharing/SharingService.cs) · [Initiative routing](../PGPM/Initiatives/InitiativeRules.cs)

Start the new policies at Off on upgrade. Existing explicit shares remain recorded. The old **Preselect for new items** flag is an editable suggestion for the creator's groups. Relabel it as such during transition and let admins opt groups into the stronger locked policy. Audit policy and membership changes, invalidate affected sessions and refresh affected devices. On reconnect, sync should remove an object when the user's last access path disappears and downgrade it when a weaker path survives.

### 3. Show the full audience to managers and support direct user sharing

Only someone with effective **Manage** access to the object can open the full **Users with access** list. Enforce that check on the server for both the list and its count. In Share, show each active account once, its effective object level and every source. Include direct user shares, group grants, role assignments on the item, the owner, admins and type-wide managers. Account for the signed-in audience of map templates. Section clearance still determines which content each person can see.

In the online Share dialog, a manager can **add, change or remove a direct share for an individual user**. Offer Read, Report, Edit or Manage for items, Read, Edit or Manage for maps, and the existing Use, Edit or Manage for apps. Key the direct grant by object and user account. Store it independently of group shares and person assignments. Extend the item and map share APIs and access queries to include it, following the app sharing model. A group-only save from an older client must preserve direct user grants. Include direct-share changes in the audit trail and sync the resulting access changes to affected devices. [Item sharing](../PGPM/Sharing/SharingService.cs) · [Map sharing](../PGPM/Sharing/MapSharingService.cs) · [Existing app sharing](../PGPM/Apps/AppService.cs)

For example, Jo can appear once at **Edit** with two sources, **Direct share · Edit** and **Project owner role · Report**. Removing the direct share leaves Jo at Report through the assignment. Show that role in Share and under **Persons**, with a link to Persons to edit it. For an assigned person without an active account or whose role grants no access, show that status alongside the assignments and exclude them from the access count unless an active account qualifies another way.

Extend the existing reach query into a paged audience query that returns names, levels, sources and a distinct active-account count. Keep group and user list searches server-side. Offline, show managers the locally known sources and label the full list as available online. An empty group list can be labelled **No group shares**. [Item and map Share dialog](../PGPM.WebUI/src/components/share/ShareDialog.vue) · [App Share dialog](../PGPM.WebUI/src/views/apps/AppShareDialog.vue) · [Existing reach calculation](../PGPM/Sharing/AccessService.cs)

### 4. Add a Rights matrices tab to Groups & Rights

Make the tab admin-only and read-only. Use groups as rows throughout and a selector for the columns. Clicking a cell should explain the result and link to the existing place to change it.

| Matrix | What a cell answers |
| --- | --- |
| Groups × Users | Does this user belong to this group? Show membership and whether it is maintained locally or through Entra. |
| Groups × Projects, Notes, Ideas, Leads, Initiatives, Maps or Apps | What access does this group contribute to this particular object? Show the highest group-derived level and label its sources, such as **Report · Default Share**, **Edit · explicit group share** or **Manage · Manage All**. An empty cell means this group contributes no grant. Direct user shares, ownership and assignments appear in the object's Users list. |

Add search and paging on both axes, with object keys and titles in the headers where available. Fetch the visible rectangle in one server request. Reuse the group and access queries so a matrix cell, the Share dialog and the authoritative checks agree. [Groups API](../PGPM/Api/V1/GroupsController.cs) · [Current group-share queries](../PGPM/Auth/GroupService.cs) · [Groups & Rights view](../PGPM.WebUI/src/views/admin/GroupsView.vue)

### Delivery order and acceptance checks

1. **Catalogue and migration.** Test the five three-level types and the four initiative levels. Upgrade a group with legacy Initiatives Manage and import an older package. Verify Triage allows status changes on an editable initiative, requires target Create for conversion, and grants no visibility of an unshared initiative. Verify Manage All reaches that initiative. Exercise MCP read and write token ceilings.
2. **Default sharing and sync.** Set Finance to Read for Projects. Check one existing project and a new project created offline by a nonmember after sync. Grant Finance Edit on just one project, then remove it and verify Read returns. Disable the default and verify each user's remaining grants determine access.
3. **Direct sharing and audience.** Add, update and remove an individual share on an item, map and app. Check the recipient's actual access, the manager's list and count, and the recipient's device after sync. A user with overlapping role, group and direct grants appears once and keeps the strongest surviving grant. Readers and editors cannot retrieve the full audience or count. Check older group-only saves, an unlinked person and a map template.
4. **Matrices.** Compare a membership cell with the group's member list and each object cell with the corresponding group source in Share. Verify that a direct user grant alone leaves the group cell empty. Exercise search, paging and admin-only access. Confirm that a cell links to the appropriate editing screen and the matrix itself is read-only.

## Verification

The API and sync tests exercise inherited access on existing and new objects, explicit overrides, individual grants, overlapping roles, revocation, and manager-only audience inspection. They also compare matrix cells with the access a device actually receives. [Object access tests](../PGPM.Tests/Sync/ObjectAccessTests.cs)

The browser test changes a group default, inspects a user's sources, adds and removes an individual share, then follows the matrix cell back to the setting. The load benchmark compares first sync for two users with access to the same 10,000 notes, one through overlapping role assignments. [Browser test](../PGPM.WebUI/e2e/rights-matrix.spec.ts) · [First-sync benchmark](../PGPM.Tests/Sync/ProjectOwnerLoadTests.cs)
