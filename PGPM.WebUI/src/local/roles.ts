import type { PgpmDb } from './db'
import { allowsAccess, type Access, type AssignmentRoleRow, type AssignmentRow, type RoleGrants } from './rows'

/**
 * Roles that grant access (doc 15 §2.2), as the device knows them: what a configured role gives, what it takes to
 * assign it – the server's rule (`AssignmentsTable.NeededToAssign`), checked here before a role is offered and again at
 * the push – and how the persons panel, the Share dialog and the *Dashboard* name it. Pure but for {@link loadRoles}.
 */

/** What a role gives (none for no role, an unknown one and rows synced before grants existed). */
export function grantsOf(role: Pick<AssignmentRoleRow, 'grants' | 'deleted'> | null | undefined): RoleGrants {
  return !role || role.deleted ? 'none' : (role.grants ?? 'none')
}

/** What an assignment's role gives its person: only on an item, never on a milestone (decision #8). */
export function assignmentGrants(
  assignment: Pick<AssignmentRow, 'itemId' | 'roleId'>,
  roles: ReadonlyMap<string, AssignmentRoleRow>,
): RoleGrants {
  return assignment.itemId && assignment.roleId ? grantsOf(roles.get(assignment.roleId)) : 'none'
}

/** The assign rule (decision #2): edit on the item for a role granting nothing, read or report; manage for edit or manage. */
export function neededToAssign(grants: RoleGrants): Access {
  return grants === 'edit' || grants === 'manage' ? 'manage' : 'edit'
}

/** Whether `held` (the user's access to the item) may assign, change or remove a role granting `grants`. */
export function mayAssign(held: Access | null | undefined, grants: RoleGrants): boolean {
  return allowsAccess(held, neededToAssign(grants))
}

/** "report access", or null for a role that grants nothing. */
export function grantsLabel(grants: RoleGrants): string | null {
  return grants === 'none' ? null : `${grants} access`
}

/** The choices of *Grants access* (Administration → Assignment roles). */
export const grantsOptions: readonly { value: RoleGrants; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'read', label: 'Read' },
  { value: 'report', label: 'Report' },
  { value: 'edit', label: 'Edit' },
  { value: 'manage', label: 'Manage' },
]

/** The live configured roles by id (deleted ones are gone; archived ones still name what assignments have). */
export async function loadRoles(db: PgpmDb): Promise<Map<string, AssignmentRoleRow>> {
  const rows = (await db.synced('assignment_roles').toArray()) as unknown as AssignmentRoleRow[]
  return new Map(rows.filter((r) => !r.deleted).map((r) => [r.id, r]))
}

/** The live, not archived role of this name (ignoring case and spaces around it): what a typed role refers to. */
export function roleNamed(
  roles: Iterable<AssignmentRoleRow>,
  name: string | null | undefined,
): AssignmentRoleRow | null {
  const wanted = name?.trim().toLowerCase()
  if (!wanted) return null
  for (const role of roles)
    if (!role.deleted && !role.isArchived && role.name.trim().toLowerCase() === wanted) return role
  return null
}
