import {
    BAKER_NPC_ID,
    CENTER_LOCATION_ID,
    FINAL_DEATH_SKELETON_DELAY_MS,
    GRAVE_SPAWN_INTERVAL_MS,
    HERO_REVIVAL_WINDOW_MS,
    isEdibleItem,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { resolveCharacterDamage } from '../src/game/abilityDamage'
import { onCharacterDeath } from '../src/game/characterDeathObservers'
import {
    retireCharacter,
    shouldRetireCharacter,
} from '../src/game/characterLife'
import {
    restoreCharacter,
    tickCharacterTimedState,
} from '../src/game/characterRecovery'
import { starveCharacter } from '../src/game/damageEvents'
import { currentDeathIsPermanent } from '../src/game/deathCause'
import { createItemInstance } from '../src/game/inventory'
import { createSkeleton } from '../src/game/spawns'
import { cityActor } from './cityBellFixture'
import { createCityTestRoom } from './cityRoomFixture'
import { required } from './containerTestHelpers'
import { graveFixture, graveNavigation } from './graveTestHelpers'
import { joinScenarioRoom } from './scenarioRoomHelpers'

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it('allows a missed city meal, then records starvation once and removes the baker after the rescue window', () => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    vi.setSystemTime(10_000)
    let wallNow = 10_000
    const room = createCityTestRoom(undefined, {
        worldClock: () => wallNow,
        initialBellState: 'active',
    })
    room.start()
    try {
        const player = joinScenarioRoom(room, 'Witness')
        const baker = required(room.getCharacter(BAKER_NPC_ID))
        const { economy, cities } = room.adventureForWorkers()
        const stock = required(economy.questInventory(CENTER_LOCATION_ID))
        stock.splice(
            0,
            stock.length,
            ...stock.filter(({ itemId }) => !isEdibleItem(itemId))
        )
        stock.push(createItemInstance('food'))
        baker.inventory.splice(0, baker.inventory.length)
        baker.satietyReserveMs = 1000
        baker.lockAction(room.gameplayNow(), 4000)
        const tick = (elapsed: number) => {
            wallNow += elapsed
            vi.advanceTimersByTime(50)
            return room.gameplayNow()
        }
        tick(2000)
        expect(baker.alive).toBe(true)
        expect(baker.satietyReserveMs).toBeGreaterThan(0)
        expect(baker.isActionLocked(room.gameplayNow())).toBe(true)
        expect(stock.some(({ itemId }) => isEdibleItem(itemId))).toBe(false)

        baker.satietyReserveMs = 1
        const observeDeath = vi.fn(() => [
            currentDeathIsPermanent(baker),
            baker.reviveUntil,
        ])
        onCharacterDeath(baker, observeDeath)
        const diedAt = tick(50)
        const deadline = diedAt + HERO_REVIVAL_WINDOW_MS
        expect(observeDeath).toHaveBeenCalledOnce()
        expect(observeDeath.mock.results[0]?.value).toEqual([true, deadline])
        expect(baker.respawnAt).toBe(deadline)
        expect(
            cities.recentResidentStarvations(CENTER_LOCATION_ID, diedAt)
        ).toHaveLength(1)
        const graves = () =>
            room
                .snapshot(
                    room.gameplayNow(),
                    CENTER_LOCATION_ID,
                    player.actor.id
                )
                .graves?.filter(
                    ({ buriedName }) => buriedName === baker.nickname
                ) ?? []
        expect(graves()).toHaveLength(0)
        tick(HERO_REVIVAL_WINDOW_MS - 1)
        expect(room.getCharacter(BAKER_NPC_ID)).toBe(baker)
        expect(baker.alive).toBe(false)
        const placedAt = tick(1)
        expect(room.getCharacter(BAKER_NPC_ID)).toBeUndefined()
        expect(graves()).toHaveLength(1)
        expect(
            cities.recentResidentStarvations(CENTER_LOCATION_ID, placedAt)
        ).toHaveLength(1)
        expect(
            cities.recentResidentStarvations(
                CENTER_LOCATION_ID,
                diedAt + 20 * 60_000 - 1
            )
        ).toHaveLength(1)
        expect(
            cities.recentResidentStarvations(
                CENTER_LOCATION_ID,
                diedAt + 20 * 60_000
            )
        ).toEqual([])
    } finally {
        room.stop()
    }
})

it('retries a crowded grave, then spawns once at each deadline up to the living cap', () => {
    const f = graveFixture()
    const navigation = graveNavigation(CENTER_LOCATION_ID)
    const baker = cityActor(BAKER_NPC_ID, 'scripted', 'Елисей')
    starveCharacter(baker, 1000)
    const retiredAt = baker.reviveUntil
    retireCharacter(baker)
    f.service.schedule(baker, retiredAt, navigation)
    f.service.schedule(baker, retiredAt, navigation)
    const context = { ...f.context, navigation: () => navigation }
    f.service.update(retiredAt, {
        ...context,
        occupants: () => [{ x: 0, y: 0, width: 320, height: 320 }],
    })
    f.service.update(retiredAt + 999, context)
    expect(f.service.snapshot(CENTER_LOCATION_ID)).toEqual([])
    const placedAt = retiredAt + 1000
    f.service.update(placedAt, context)
    expect(f.service.snapshot(CENTER_LOCATION_ID)).toMatchObject([
        { buriedName: baker.nickname },
    ])
    const first = placedAt + FINAL_DEATH_SKELETON_DELAY_MS
    f.service.update(first - 1, context)
    expect(f.created).toHaveLength(0)
    for (let birth = 0; birth <= 3; birth++) {
        f.service.update(first + birth * GRAVE_SPAWN_INTERVAL_MS, context)
    }
    expect(f.created).toHaveLength(3)
    expect(
        f.created.every(
            ({ character }) => character.locationId === CENTER_LOCATION_ID
        )
    ).toBe(true)
})

it('keeps famine-skeleton provenance through cleansing and revival and clears a rescued resident’s death', () => {
    const f = graveFixture()
    const navigation = graveNavigation(CENTER_LOCATION_ID)
    const baker = cityActor(BAKER_NPC_ID, 'scripted')
    starveCharacter(baker, 1000)
    const retiredAt = baker.reviveUntil
    retireCharacter(baker)
    f.service.schedule(baker, retiredAt, navigation)
    const context = { ...f.context, navigation: () => navigation }
    f.service.update(retiredAt, context)
    const source = required(f.service.snapshot(CENTER_LOCATION_ID)[0])
    const bornAt = retiredAt + FINAL_DEATH_SKELETON_DELAY_MS
    f.service.update(bornAt, context)
    const skeleton = required(f.created[0]).character
    f.service.purify(source.id, bornAt + 1)
    skeleton.applyDamage(skeleton.hp, bornAt + 1)
    restoreCharacter(skeleton, bornAt + 2, false)

    const guard = cityActor('guard', 'scripted')
    const strike = (attacker: typeof skeleton, at: number) =>
        resolveCharacterDamage({
            actor: attacker,
            target: guard,
            amount: 10_000,
            now: at,
            damageKind: 'physical',
            respawnDelayMs: 15_000,
        })
    expect(strike(skeleton, bornAt + 3).events).toContainEqual(
        expect.objectContaining({ kind: 'death' })
    )
    expect(currentDeathIsPermanent(guard)).toBe(true)
    tickCharacterTimedState(guard, bornAt + 15_003)
    expect(guard.alive).toBe(false)
    restoreCharacter(guard, bornAt + 16_000, false)
    expect(currentDeathIsPermanent(guard)).toBe(false)
    const ordinary = createSkeleton(navigation).character
    strike(ordinary, bornAt + 17_000)
    expect(
        shouldRetireCharacter(guard, bornAt + 17_000 + HERO_REVIVAL_WINDOW_MS)
    ).toBe(false)
    tickCharacterTimedState(guard, bornAt + 32_000)
    expect(guard.alive).toBe(true)
})
