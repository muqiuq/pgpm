import { itemTypeFacts } from '@/domain/itemTypeFacts'
import type { HealthMilestone } from '@/domain/health'
import type { PgpmDb } from './db'
import type { Repo } from './repo'
import type { AppSettingsRow, DodItemRow, Health, ItemRow, ItemType, MilestoneRow } from './rows'

/**
 * The traffic light on the device (doc 32 §5): where it shows, the milestones it is evaluated from, and its changes – a patch
 * of the item, offline too.
 */

/** Whether items of a type have one: a type that may (§5.1), on in the settings (none: every such type). */
export function healthOnFor(type: ItemType, settings: Pick<AppSettingsRow, 'healthTypes'> | null | undefined): boolean {
  if (!itemTypeFacts[type].health) return false
  const types = settings?.healthTypes
  return !types || types.includes(type)
}

/** Whether an item shows one: its type has it and the item didn't switch it off. */
export function showsHealth(
  item: Pick<ItemRow, 'type' | 'healthOff'>,
  settings: Pick<AppSettingsRow, 'healthTypes'> | null | undefined,
): boolean {
  return healthOnFor(item.type, settings) && !item.healthOff
}

/** A project's live milestones as the evaluation reads them, each with its Definition of Done counted (by the indexes). */
export async function healthMilestones(db: PgpmDb, itemId: string): Promise<HealthMilestone[]> {
  const milestones = (
    (await db.synced('milestones').where('itemId').equals(itemId).toArray()) as unknown as MilestoneRow[]
  ).filter((m) => !m.deleted)
  const criteria = await Promise.all(
    milestones.map(
      async (m) =>
        (await db.synced('dod_items').where('milestoneId').equals(m.id).toArray()) as unknown as DodItemRow[],
    ),
  )
  return milestones.map((m, i) => {
    const live = criteria[i]!.filter((d) => !d.deleted)
    return {
      title: m.title,
      kind: m.kind,
      status: m.status,
      dueDate: m.dueDate ?? null,
      decision: m.decision ?? null,
      decidedAt: m.decidedAt ?? null,
      dodDone: live.filter((d) => d.state === 'done').length,
      dodCounted: live.filter((d) => d.state !== 'na').length,
    }
  })
}

export function setHealth(
  repo: Repo,
  item: Pick<ItemRow, 'id' | 'health' | 'healthSource'>,
  health: Health | null,
  source: 'manual' | 'milestones' = 'manual',
): Promise<void> {
  const values: Record<string, unknown> = { health }
  if (health && source === 'milestones') values.healthSource = 'milestones'
  return repo.patch('items', item.id, values)
}

export function setHealthOff(repo: Repo, item: Pick<ItemRow, 'id'>, off: boolean): Promise<void> {
  return repo.patch('items', item.id, { healthOff: off })
}
