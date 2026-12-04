# PGPM – Create a user from a Microsoft person (plan)

> Status: built (2026-12-04), released in 1.1.9 · who may: §3.1
> Builds on Microsoft SSO (docs/03 §5.3: the sign-in finds a user by tenant and object id) and the directory sync
> (docs/03 §8: the tenant's accounts as Microsoft persons)
> Changes: [01](01-functional-overview.md) §15.2, §16 · [03](03-implementation-reference.md) §5.3 · admin guide §3, §6,
> release notes

## 1. Goal

One can share only with users (the share dialogs search persons that have a user). A colleague the directory sync brought
in is a Microsoft person, but has no user until their first sign-in, so one can't share with them before that.

One opens the colleague's person in the directory and clicks **Create user** (who may: §3.1). The user exists from then on:
- One can share with it at once.
- The colleague signs in with Microsoft as that user, also while `Entra:AutoProvision` is off.

## 2. Today

- **The share dialogs** (`ShareDialog.vue`, `ShareAudience.vue`, `AppShareDialog.vue`) search with
  `personsApi.search(text, { users: true })`, which finds persons of active users only.
- **A Microsoft user** is created at the first sign-in (`MicrosoftSignInService.Provision`). The sign-in finds an
  existing user by (tenant, object id) first, and links the user to the directory person with the same ids
  (`UserPersons.LinkMicrosoftAsync`).
- **A Microsoft person** (`persons`, `source = microsoft`) carries `entra_tenant_id` and `entra_object_id`.
  `persons.user_id` is empty until the colleague signs in.
- **The person page** (`PersonView.vue`) shows *User account: None* for such a person.

## 3. Behaviour

On a person's page, **Create user** appears next to *User account: None* for those who may (§3.1) when:
- the person is a Microsoft person
- it is active
- it has no user
- one is online

The confirmation reads: *"Create a user for Anna Keller? They sign in with Microsoft (anna.keller@contoso.com). Without a
group they see only what is shared with them."*

What *Create user* makes:

- **A user:**
  - The username is what the first sign-in would pick: the person's UPN, else its e-mail, else the object id
    (`UserNameFor`).
  - The display name and e-mail are the person's.
  - The Microsoft tenant and object id are the person's.
  - It has no password, isn't an admin, and has no groups.
- **The link:** the person becomes this user's person.
- **Afterwards:** *User account* shows the username, linking to *Administration → Users* where groups can be added. The
  share dialogs find the colleague right away.
- **At the first sign-in:** the sign-in finds the user by (tenant, object id) and creates nothing new. The Entra
  app-role groups, and `Entra:DefaultGroupId` for a user without a group, apply then, as for every Microsoft user.

**No duplicates:** the user is keyed by the person's (tenant, object id). Those are unique for users and for persons,
and they are what the sign-in looks for. The sign-in therefore finds this user and this person, and creates no second
one.

**Refused, with the reason:**

| Case | Message |
|---|---|
| the person is manual, inactive or deleted | *"Only an active Microsoft person can get a user."* |
| the person already has a user, or a user has its Microsoft account | *"Anna Keller already has a user."* |
| the username it would get belongs to another user | *"The username anna.keller@contoso.com belongs to the user …; link the Microsoft account to that user instead (Administration → Users)."* |

### 3.1 Who may

| Who | When |
|---|---|
| admins | always |
| users with *Persons: View* (those who open persons' pages) | while `Entra:Enabled` and `Entra:AutoProvision` are on |

While both are on, any colleague in the tenant becomes a user anyway the moment they sign in. Creating the user
earlier gives them nothing they couldn't get themselves, and without a group they see only what is shared with them.
While `Entra:AutoProvision` is off, admins have decided who gets in, so then only admins may. Others get 403.

## 4. Server

- **`UserAccounts.CreateFromPersonAsync(personId, who, ct)`:**
  - It checks the cases of §3.
  - It builds the user as `MicrosoftSignInService.Provision` does. The username rule moves into a shared
    `UserAccounts.MicrosoftUserName(upn, email, objectId)`, which `UserNameFor` keeps using.
  - It links the person with `UserPersons.LinkMicrosoftAsync`, which finds this directory person by its ids.
  - It writes `user.created` to the audit log: *"anna.keller@contoso.com: from the Microsoft person Anna Keller
    (<tenant>/<object id>), signs in with Microsoft"*.
  - It runs in one transaction.
- **`UserAccounts.MayCreateFromPerson(rights, entra)`**: the rule of §3.1, used by the endpoint and by `GET /auth/me`
  (`user.canCreateUsersFromPersons`, so the UI shows the button only to those who may).
- **`POST /api/v1/persons/{id}/user`** in `PersonsController` (`[Audit(UserCreated)]`). It answers 201 with the person
  as the pull delivers it (its `userId` set), 403 for those who may not, 404, or 409 `not_microsoft` or
  `duplicate_key` with the messages of §3.
- **No migration.** The person row changes (`user_id`) and reaches devices with the next pull.

## 5. Client

- **`views/persons/PersonView.vue`:**
  - The button and its conditions (`session.user.canCreateUsersFromPersons`, online, `source === 'microsoft'`, active,
    no `userId`), with a confirmation.
  - After success, the returned person row is stored on the device (or in the page's query for a person from the
    directory), so the page doesn't wait for the pull. *User account* then reads *Linked to a user account*.
- **`api/persons.ts`:** `personsApi.createUser(id)`. The OpenAPI document and `schema.d.ts` follow.
- **Offline:** the button isn't shown. The page is unchanged otherwise.

## 6. Tests

- **Server:**
  - The user is created without a password, with the person's ids, name and e-mail.
  - The username follows the rule: UPN, then e-mail, then the object id for a guest's `#EXT#` UPN.
  - The person is linked.
  - Each refusal of §3.
  - §3.1: *Persons: View* may while `AutoProvision` is on, not while it is off nor without the right, nor with
    Microsoft sign-in off; admins always; `canCreateUsersFromPersons` in `/auth/me` says the same.
  - A following Microsoft sign-in with `AutoProvision` off signs in as that user, and the counts of users and persons are
    unchanged.
  - `GET /persons/search?users=true` finds the person afterwards.
- **WebUI:** `PersonView` shows the button only under the conditions of §3 (not offline, not without the session's
  flag, not for a manual, inactive or linked person), asks, and shows *Linked to a user account* after success.

## 7. Docs

- **01:** §15.2 (users can be created from a Microsoft person) and §16 (the person page's button).
- **03:** §5.3 (a pre-created user at the first sign-in).
- **Admin guide:**
  - §3: admitting single colleagues while `AutoProvision` is off.
  - §6: *Create user* on a person.
- **Release notes.**

## 8. Not in this plan

- Creating the user from the share dialog directly. It would be possible later, as an admin-only *Create user and share*
  on a found Microsoft person without a user.
- Merging duplicate manual and Microsoft persons.

## Deviations

- The endpoint is `POST /api/v1/persons/{id}/user` in `PersonsController`, not `POST /users/from-person/{id}` in the
  admin-only `UsersController`, because non-admins may call it (§3.1). It answers with the person row, not the
  `UserItem`, which is admin information.
- *User account* says *Linked to a user account* as for every linked person; it doesn't show the username.
- `useActions().ask` got an option `{ danger: false }` for a confirmation that isn't destructive.
