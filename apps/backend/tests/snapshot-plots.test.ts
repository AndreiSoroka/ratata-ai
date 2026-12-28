import { FARM_LOCATION_ID } from '@my-game-ratata/contracts'
import { expect, it } from 'vitest'

import type { SnapshotBroadcast } from '../src/game/roomSnapshot'
import { projectViewport } from '../src/game/viewportProjection'
import { constructionFixture } from './constructionFixture'
import { required } from './containerTestHelpers'

function broadcast(): SnapshotBroadcast {
    return { characters: new Map(), locations: new Map() }
}

it.each([true, false])(
    'keeps deed rights and feedback personal with owner first = %s',
    (ownerFirst) => {
        const f = constructionFixture()
        const { game, owner, planner } = f
        f.send(owner, f.order())
        const cache = broadcast()
        const { locationId } = owner
        const observers = ownerFirst ? [owner, planner] : [planner, owner]
        for (const actor of observers) {
            const view = game.snapshot(f.now(), locationId, actor.id, cache)
            const expected = f.view(actor)
            expect(view.construction).toEqual(expected.construction)
            expect(view.plots).toEqual(expected.plots)
            expect(view.plots?.[0]?.canEdit).toBe(actor === owner)
        }
        const publicPlots = required(cache.locations.get(locationId)?.plots)
        expect(publicPlots[0]?.canEdit).toBe(false)
        f.send(owner, { ...f.site(), type: 'plot_cancel', requestId: 'cancel' })
        expect(
            game.snapshot(f.now(), locationId, owner.id, broadcast()).plots
        ).toEqual([])
        expect(publicPlots).toHaveLength(1)
    }
)

it('shares detached farm data only within the location and broadcast, before viewport filtering', () => {
    const { game, owner, planner, now } = constructionFixture()
    const { locationId, position } = owner
    const farms = game.adventureForWorkers().plotEnvironment.farms
    farms.registerBed({
        id: 'bed',
        name: 'Bed',
        crop: 'wheat',
        locationId,
        position,
    })
    const cache = broadcast()
    const local = game.snapshot(now(), locationId, owner.id, cache)
    const plots = required(local.adventure?.farmPlots)
    expect(plots).toEqual(farms.snapshot(locationId, now()))
    expect(required(plots[0]).position).not.toBe(position)
    const nearby = game.snapshot(now(), locationId, planner.id, cache)
    expect(nearby.adventure?.farmPlots).toBe(plots)
    const away = projectViewport(
        nearby,
        {
            type: 'set_viewport',
            locationId,
            bounds: { left: 2000, top: 2000, right: 2100, bottom: 2100 },
        },
        planner.id
    )
    expect(away.adventure?.farmPlots).toEqual([])
    expect(plots).toHaveLength(1)
    const farm = game.snapshot(now(), FARM_LOCATION_ID, owner.id, cache)
    expect(farm.adventure?.farmPlots).toEqual(
        farms.snapshot(FARM_LOCATION_ID, now())
    )
    farms.removeBed('bed')
    const fresh = game.snapshot(now(), locationId, owner.id, broadcast())
    expect(fresh.adventure?.farmPlots).toEqual([])
    expect(plots).toHaveLength(1)
})
