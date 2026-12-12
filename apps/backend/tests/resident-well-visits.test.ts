import assert from 'node:assert/strict'

import {
    CENTER_LOCATION_ID,
    interactionApproachPoints,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
    WATER_SATIETY,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { distance } from '../src/game/math'
import type { GameRoom } from '../src/game/room'
import { wellVisitsFor } from '../src/game/roomWellVisits'
import { createSkeleton } from '../src/game/spawns'
import { WorldMaps } from '../src/game/worldMaps'
import { withinWorldObjectReach } from '../src/game/worldObjectReach'
import { createCityTestRoom } from './cityRoomFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

const cityMinimumDelay = 120_000
const stepMs = 50
const waterReserveMs = (SATIETY_DURATION_MS / MAX_SATIETY) * WATER_SATIETY
let room: GameRoom | undefined

afterEach(() => {
    room?.stop()
    room = undefined
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

function fixture(...visitorIds: string[]) {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.spyOn(Math, 'random').mockReturnValue(0)
    let now = 1_000
    const worldMaps = new WorldMaps({
        seed: 'resident-well-visits',
        epoch: 'well-visit-epoch',
    })
    const navigation = worldMaps.navigation(CENTER_LOCATION_ID)
    const world = createCityTestRoom(navigation, {
        worldMaps,
        worldClock: () => now,
        initialBellState: 'silent',
    })
    room = world
    const well = world
        .adventureForWorkers()
        .plotEnvironment.objects.well(CENTER_LOCATION_ID)
    assert(well !== undefined)
    const visitors = visitorIds.map((id) => {
        const visitor = world.getCharacter(id)
        assert(visitor !== undefined)
        visitor.satietyReserveMs = SATIETY_DURATION_MS / 2
        return visitor
    })
    const observer = visitors[0]
    assert(observer !== undefined)
    for (const actor of world.charactersFor(observer)) {
        if (!visitors.includes(actor)) {
            actor.tags.add('offline')
        }
    }
    const published = vi.spyOn(world, 'publishEvents')
    const tick = (elapsed = stepMs) => {
        now += elapsed
        vi.advanceTimersByTime(stepMs)
    }
    const drinks = () =>
        published.mock.calls
            .flatMap(([events]) => events)
            .filter(({ kind }) => kind === 'water_drink')
    world.start()
    return { world, well, visitors, navigation, tick, drinks }
}

function tickUntil(tick: () => void, done: () => boolean): void {
    for (let step = 0; step < 900 && !done(); step++) {
        tick()
    }
    expect(done()).toBe(true)
}

it('staggers a guard and a merchant at a generated well, with one ordinary drink each', () => {
    const { world, visitors, tick, drinks } = fixture(
        'npc_guard_1',
        'npc_merchant_1'
    )
    const [guard, merchant] = visitors
    assert(guard !== undefined && merchant !== undefined)
    const visit = wellVisitsFor(world)
    tick()
    tick(cityMinimumDelay - 1)
    expect(visit.controls(guard)).toBe(false)
    tick(1)
    expect(visit.controls(guard)).toBe(true)
    expect(visit.controls(merchant)).toBe(false)
    expect(guard.hasPath()).toBe(true)
    expect(drinks()).toHaveLength(0)
    let beforeDrink = guard.satietyReserveMs
    tickUntil(
        () => {
            beforeDrink = guard.satietyReserveMs
            tick()
            expect(visit.controls(merchant)).toBe(false)
        },
        () => drinks().length === 1
    )
    expect(drinks()[0]?.actorId).toBe(guard.id)
    expect(guard.satietyReserveMs).toBe(beforeDrink - stepMs + waterReserveMs)
    tickUntil(tick, () => distance(guard.position, guard.spawnPosition) <= 8)
    expect(drinks()).toHaveLength(1)
    tick(cityMinimumDelay)
    expect(visit.controls(merchant)).toBe(true)
    expect(visit.controls(guard)).toBe(false)
    tickUntil(tick, () => drinks().length === 2)
    expect(drinks().map(({ actorId }) => actorId)).toEqual([
        guard.id,
        merchant.id,
    ])
})

it('leaves an occupied well to the player and starts a visit after the player leaves', () => {
    const { world, well, navigation, visitors, tick, drinks } =
        fixture('npc_merchant_1')
    const [merchant] = visitors
    assert(merchant !== undefined)
    const witness = joinScenarioRoom(world, 'Well witness')
    const original = witness.actor.position
    const shore = interactionApproachPoints(original, [well.bounds], 12).find(
        (point) =>
            !navigation.isSolidTile(navigation.worldToTile(point)) &&
            withinWorldObjectReach(point, well, navigation)
    )
    assert(shore !== undefined)
    witness.actor.position = shore
    tick()
    tick(cityMinimumDelay)
    expect(wellVisitsFor(world).controls(merchant)).toBe(false)
    witness.send({ type: 'world_interact', objectId: well.id })
    expect(drinks().map(({ actorId }) => actorId)).toContain(witness.actor.id)
    witness.actor.position = original
    tick(2_000)
    expect(wellVisitsFor(world).controls(merchant)).toBe(true)
    tick(3_000)
    expect(wellVisitsFor(world).controls(merchant)).toBe(true)
    witness.actor.position = shore
    witness.send({ type: 'world_interact', objectId: well.id })
    expect(
        drinks().filter(({ actorId }) => actorId === witness.actor.id)
    ).toHaveLength(2)
    witness.actor.position = original
    tickUntil(tick, () =>
        drinks().some(({ actorId }) => actorId === merchant.id)
    )
})

it('cancels a changed controller without giving water and returns a merchant to their post later', () => {
    const { world, visitors, tick, drinks } = fixture('npc_merchant_1')
    const [merchant] = visitors
    assert(merchant !== undefined)
    tick()
    tick(cityMinimumDelay)
    expect(wellVisitsFor(world).controls(merchant)).toBe(true)
    tickUntil(
        tick,
        () => distance(merchant.position, merchant.spawnPosition) > 24
    )
    merchant.soul.controlSource = 'model'
    tick()
    expect(wellVisitsFor(world).controls(merchant)).toBe(false)
    expect(merchant.hasPath()).toBe(false)
    tick(46_000)
    expect(distance(merchant.position, merchant.spawnPosition)).toBeGreaterThan(
        24
    )
    expect(drinks()).toHaveLength(0)
    merchant.soul.controlSource = 'script'
    tickUntil(
        tick,
        () => distance(merchant.position, merchant.spawnPosition) <= 8
    )
    expect(drinks()).toHaveLength(0)
})

it('gives a visible threat priority and admits a different resident after the city pause', () => {
    const { world, navigation, visitors, tick, drinks } = fixture(
        'npc_merchant_1',
        'npc_scholar_1'
    )
    const [merchant, scholar] = visitors
    assert(merchant !== undefined && scholar !== undefined)
    const visit = wellVisitsFor(world)
    tick()
    tick(cityMinimumDelay)
    expect(visit.controls(merchant)).toBe(true)
    const findVisibleTarget = world.findVisibleTarget
    const { character: skeleton } = createSkeleton(
        navigation,
        'well-visit-threat',
        navigation.worldToTile(merchant.position)
    )
    const perception = vi
        .spyOn(world, 'findVisibleTarget')
        .mockImplementation((actor, radius, now) =>
            actor === merchant
                ? skeleton
                : findVisibleTarget(actor, radius, now)
        )
    tick()
    const releasedAt = world.gameplayNow()
    expect(visit.controls(merchant)).toBe(false)
    expect(merchant.hasPath()).toBe(false)
    expect(drinks()).toHaveLength(0)
    perception.mockRestore()
    tickUntil(
        tick,
        () => distance(merchant.position, merchant.spawnPosition) <= 8
    )
    tick(releasedAt + cityMinimumDelay - 1 - world.gameplayNow())
    expect(visit.controls(scholar)).toBe(false)
    tick(1)
    expect(visit.controls(scholar)).toBe(true)
    tickUntil(tick, () => drinks().length === 1)
    expect(drinks()[0]?.actorId).toBe(scholar.id)
})

it('lets a built-in stroll resume after a well visit during its own rest', () => {
    const { world, visitors, tick, drinks } = fixture('npc_wanderer_1')
    const [walker] = visitors
    assert(walker !== undefined)
    const visit = wellVisitsFor(world)
    const pausing = () =>
        world.scenarios.busy(walker.id) &&
        !world.scenarios.busy(walker.id, true)
    tickUntil(tick, pausing)
    tick()
    tick(cityMinimumDelay)
    tickUntil(tick, () => visit.controls(walker))
    expect(pausing()).toBe(true)
    const scenario = structuredClone(world.scenarios.ownRunForReview(walker.id))
    tickUntil(tick, () => drinks().length === 1)
    expect(drinks()[0]?.actorId).toBe(walker.id)
    expect(world.scenarios.ownRunForReview(walker.id)).toEqual(scenario)
    tickUntil(tick, () => !pausing())
    expect(world.scenarios.busy(walker.id)).toBe(true)
})
