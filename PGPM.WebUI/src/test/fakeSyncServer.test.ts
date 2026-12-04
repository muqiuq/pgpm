import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ItemRow } from '@/local/rows'
import type { MapRow } from '@/maps/types'
import { FakeSyncServer } from './fakeSyncServer'
import { testClient, type TestClient } from './syncClient'

const ANA = '01970000-0000-7000-8000-00000000a001'
const BEN = '01970000-0000-7000-8000-00000000b001'
const G1 = '01970000-0000-7000-8000-000000000001'

/**
 * The fake's access as the server's `AccessService.EffectiveAsync` computes it (doc 26 §1, docs/28 M13): Manage All on the
 * type, Default Shares on the groups' rows and direct shares to a user, beside the owner and group shares – pulled to a
 * device as each row's `access`.
 */
describe('the fake server’s access sources (doc 26)', () => {
  let server: FakeSyncServer
  let ben: TestClient

  beforeEach(() => {
    server = new FakeSyncServer()
    server.addUser({ id: ANA, name: 'Ana Muster' })
    server.addUser({ id: BEN, name: 'Ben Beispiel', groupIds: [G1] })
    server.addGroup(G1, 'Finance')
    server.seed('items', { id: 'project', type: 'project', number: 1, title: 'Invoice capture', ownerUserId: ANA })
    server.seed('items', { id: 'note', type: 'note', number: 1, title: 'Minutes', ownerUserId: ANA })
    server.seed('maps', { id: 'map', name: 'Landscape', kind: 'canvas', ownerUserId: ANA, isTemplate: false })
    ben = testClient(server, BEN, { live: false })
  })

  afterEach(async () => {
    await ben.engine.stop()
    await ben.db.delete()
  })

  /** A pull, and the one after a reset. */
  async function pull() {
    await ben.engine.sync({ pull: true })
    await ben.engine.sync({ pull: true })
  }
  const access = async (id: string) => ((await ben.db.synced('items').get(id)) as ItemRow | undefined)?.access
  const mapAccess = async (id: string) => ((await ben.db.synced('maps').get(id)) as MapRow | undefined)?.access

  it('gives a group’s Default Share on every object of the type, an explicit share raising it; one reset per save', async () => {
    await pull()
    expect(await access('project')).toBeUndefined()
    const epoch = server.users.get(BEN)!.accessEpoch
    server.setDefaultShares(G1, { Projects: 'read', Maps: 'edit' })
    expect(server.users.get(BEN)!.accessEpoch).toBe(epoch + 1)
    await pull()
    expect(await access('project')).toBe('read')
    expect(await access('note')).toBeUndefined()
    expect(await mapAccess('map')).toBe('edit')
    const group = await ben.db.synced('groups').get(G1)
    expect(group).toMatchObject({ defaultShares: { Projects: 'read', Maps: 'edit' } })

    server.putShares(ANA, 'project', [{ groupId: G1, access: 'edit' }])
    await pull()
    expect(await access('project')).toBe('edit')

    // The same levels again: nothing changes, no reset; off again: the access goes with the reset.
    server.setDefaultShares(G1, { Projects: 'read' })
    expect(server.users.get(BEN)!.accessEpoch).toBe(epoch + 1)
    server.putShares(ANA, 'project', [])
    server.setDefaultShares(G1, { Projects: 'none', Maps: 'none' })
    expect(server.users.get(BEN)!.accessEpoch).toBe(epoch + 2)
    await pull()
    expect(await access('project')).toBeUndefined()
    expect(await mapAccess('map')).toBeUndefined()
  })

  it('gives Manage on every object of the type with Manage All, and a direct share to the user alone', async () => {
    server.setManageAll(BEN, ['Notes'])
    await pull()
    expect(await access('note')).toBe('manage')
    expect(await access('project')).toBeUndefined()

    server.putDirectShare(ANA, 'items', 'project', BEN, 'report')
    server.putDirectShare(ANA, 'maps', 'map', BEN, 'manage')
    await pull()
    expect(await access('project')).toBe('report')
    expect(await mapAccess('map')).toBe('manage')
    expect(() => server.putDirectShare(BEN, 'items', 'project', BEN, 'manage')).toThrow()

    server.putDirectShare(ANA, 'items', 'project', BEN, 'none')
    await pull()
    expect(await access('project')).toBeUndefined()

    server.setManageAll(BEN, [])
    await pull()
    expect(await access('note')).toBeUndefined()
  })
})
