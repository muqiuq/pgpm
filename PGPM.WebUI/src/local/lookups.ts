import { getActivePinia } from 'pinia'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { itemTypeList } from '@/domain/itemTypes'
import { noPresence, type NavPresence } from '@/layouts/navigation'
import { createRights } from '@/router/guard'
import { useSession } from '@/stores/session'
import { useSyncStore } from '@/stores/sync'
import { localDb, type StoredRow } from './db'
import type { UnknownPersons } from './persons'
import type { AssignmentRoleRow, AssignmentRow, GroupRow, ItemType, PersonRow, StatusRow, Stored } from './rows'
import { useLive } from './useLive'

/**
 * Small synced lookups the views share: the groups (share picker), the persons by user (owner, who changed what),
 * whether the server can be reached (the online-only actions).
 */

/** The groups, by name. */
export function useGroups() {
  const live = useLive(
    async () =>
      ((await localDb().synced('groups').toArray()) as unknown as GroupRow[])
        .filter((g) => !g.deleted)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [] as GroupRow[],
  )
  return live.value
}

/** The persons that are users (names of users: owners, who created, changed, decided). */
export function useUserPersons() {
  const live = useLive(
    async () =>
      ((await localDb().synced('persons').toArray()) as unknown as PersonRow[]).filter((p) => !p.deleted && !!p.userId),
    [] as PersonRow[],
  )
  // Users the server has no person for on this device (local/persons.ts): their names fall back.
  const unknown = useLive(
    async () => new Set((await localDb().getMeta<UnknownPersons>('personsUnknown', { persons: [], users: [] })).users),
    new Set<string>(),
  )
  // Without the app's stores (a component tested alone) as offline: the fallbacks.
  const online = getActivePinia() ? useOnline() : computed(() => false)
  const byUser = computed(() => new Map(live.value.value.map((p) => [p.userId!, p])))
  return {
    persons: live.value,
    byUser,
    /**
     * A user's display name, or the fallback. Online, a user whose person isn't on the device yet is "…" until the
     * reconcile brings it (docs/18 §6) – never the fallback (*Someone*), unless the server has none to give.
     */
    nameOf: (userId: string | null | undefined, fallback = 'Someone') => {
      const name = userId ? byUser.value.get(userId)?.displayName : undefined
      if (name) return name
      return userId && online.value && !unknown.value.value.has(userId) ? '…' : fallback
    },
  }
}

/** Every status (archived ones too: still displayed), by id and in order per type. */
export function useStatuses() {
  const live = useLive(
    async () =>
      ((await localDb().synced('statuses').toArray()) as unknown as StatusRow[])
        .filter((s) => !s.deleted)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [] as StatusRow[],
  )
  const byId = computed(() => new Map(live.value.value.map((s) => [s.id, s])))
  return { all: live.value, byId, loaded: live.loaded }
}

/** Every person (inactive ones too: still shown where assigned), by id. */
export function usePersons() {
  const live = useLive(
    async () =>
      ((await localDb().synced('persons').toArray()) as unknown as PersonRow[])
        .filter((p) => !p.deleted)
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [] as PersonRow[],
  )
  const byId = computed(() => new Map(live.value.value.map((p) => [p.id, p])))
  return { all: live.value, byId }
}

/**
 * The configured roles (`assignment_roles`, doc 15 §2.2) in their order, with what each grants; archived ones too (they
 * still name what assignments have), by id.
 */
export function useRoles() {
  const live = useLive(
    async () =>
      ((await localDb().synced('assignment_roles').toArray()) as unknown as AssignmentRoleRow[])
        .filter((r) => !r.deleted)
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [] as AssignmentRoleRow[],
  )
  const byId = computed(() => new Map(live.value.value.map((r) => [r.id, r])))
  return { all: live.value, byId, loaded: live.loaded }
}

/** The signed-in user's person (`/auth/me`'s personId), from the local directory; null until it is there. */
export function useMyPerson() {
  const session = useSession()
  const live = useLive(
    async () => {
      const id = session.personId
      const row = id ? ((await localDb().synced('persons').get(id)) as PersonRow | undefined) : undefined
      return row && !row.deleted ? row : null
    },
    null as PersonRow | null,
    () => session.personId,
  )
  return live.value
}

/**
 * The live item assignments of the signed-in user's person (doc 15 §2.4, the *Dashboard*): on the items the device has – a
 * role that grants access brings its item with it. Milestone assignments are left out.
 */
export function useMyAssignments() {
  const session = useSession()
  const live = useLive(
    async () => {
      const id = session.personId
      if (!id) return []
      return (
        (await localDb().synced('assignments').where('personId').equals(id).toArray()) as unknown as Stored<
          AssignmentRow[]
        >
      ).filter((a) => !a.deleted && !!a.itemId)
    },
    [] as Stored<AssignmentRow>[],
    () => session.personId,
  )
  return { assignments: live.value, loaded: live.loaded }
}

/**
 * What the drawer's entries shown by data ask (doc 20 §5.1, layouts/navigation.ts), live from the device, offline too:
 * the item types with an item (through `items`' `type` index; deleted ones don't count), a map that is not a template,
 * and *manage* on an item or a map – only looked for without a *Create* right, which shows the Trash anyway. Each
 * question ends at the first row that answers it. Nothing until the first answer, and during the very first sync until
 * the rows arrive: then the rights decide alone, and the entries fill in as the rows come.
 */
export function useNavPresence() {
  const session = useSession()
  const creates = computed(() => createRights.some((r) => session.allows(r)))
  const live = useLive(
    async (): Promise<NavPresence> => {
      const db = localDb()
      const alive = (row: StoredRow) => row.deleted !== true
      const items = new Set<ItemType>()
      for (const type of itemTypeList) {
        if (await db.synced('items').where('type').equals(type).filter(alive).first()) items.add(type)
      }
      const maps = !!(await db
        .synced('maps')
        .filter((m) => alive(m) && m.isTemplate !== true)
        .first())
      const apps = !!(await db.synced('apps').filter(alive).first())
      const managed = (row: StoredRow) => row.access === 'manage'
      const manages =
        !creates.value &&
        (!!(await db.synced('items').filter(managed).first()) || !!(await db.synced('maps').filter(managed).first()))
      return { items, maps, manages, apps }
    },
    noPresence,
    () => creates.value,
  )
  return { presence: live.value, loaded: live.loaded }
}

/** Whether the server is reachable as far as this tab knows: the browser is online and the sync isn't offline. */
export function useOnline() {
  const sync = useSyncStore()
  const browser = ref(typeof navigator === 'undefined' ? true : navigator.onLine)
  const update = () => (browser.value = navigator.onLine)
  onMounted(() => {
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('online', update)
    window.removeEventListener('offline', update)
  })
  return computed(() => browser.value && sync.state !== 'offline')
}

/** What a field is called in the conflict dialog and the history. */
export function fieldLabel(table: string, key: string, type?: string): string {
  const labels: Record<string, string> = {
    title: 'Title',
    description: type === 'note' ? 'Content' : 'Description',
    pinned: 'Pinned',
    color: 'Color',
    statusId: 'Status',
    imageFileId: 'Image',
    value: 'Value',
    notes: 'Notes',
    displayName: 'Name',
    leadOrganisation: 'Organisation',
    leadValue: 'Estimated value',
    leadCurrency: 'Currency',
    leadProbability: 'Probability',
    leadDecisionDate: 'Expected decision date',
    leadNextAction: 'Next action',
    leadNextActionDue: 'Next action due',
    leadSource: 'Source',
    projectStartDate: 'Start date',
    projectEndDate: 'End date',
    statusLine: 'Status line',
    fileName: 'File name',
    role: 'Role',
    roleId: 'Role',
  }
  if (labels[key]) return labels[key]
  const words = key
    .replace(/\./g, ' ')
    .replace(/([A-Z])/g, ' $1')
    .toLowerCase()
  return table === 'user_settings' ? key : words.charAt(0).toUpperCase() + words.slice(1)
}
