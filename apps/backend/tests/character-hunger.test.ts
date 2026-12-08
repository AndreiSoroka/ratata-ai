import {
    ASTRAL_SATIETY_STAR,
    CENTER_LOCATION_ID,
    MAX_SATIETY,
    SATIETY_DURATION_MS,
} from '@my-game-ratata/contracts'
import { afterEach, expect, it, vi } from 'vitest'

import { GameCharacter } from '../src/game/character'
import {
    advanceCharacterSatiety,
    refreshAstralSatiety,
    satietyPoints,
} from '../src/game/characterHunger'
import { restoreCharacter } from '../src/game/characterRecovery'
import { canAwardDefeatTrophy } from '../src/game/damageEvents'
import { createItemInstance } from '../src/game/inventory'
import { npcLootIntention } from '../src/game/npcLootPolicy'
import { abilityContext } from './abilityTestHelpers'
import { createCityTestRoom } from './cityRoomFixture'
import { joinScenarioRoom } from './scenarioRoomHelpers'

const pointMs = SATIETY_DURATION_MS / MAX_SATIETY
const navigation = abilityContext([]).navigation

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it('freezes the gameplay clock while empty and preserves the same reserve on rejoin', () => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    let wallNow = 1000
    const room = createCityTestRoom(undefined, {
        worldClock: () => wallNow,
        emptyWorldMode: 'paused_when_empty',
    })
    room.start()
    try {
        const owner = joinScenarioRoom(room, 'Hungry Traveler')
        wallNow += pointMs * 50
        vi.advanceTimersByTime(50)
        const snapshot = () =>
            room.snapshot(
                room.gameplayNow(),
                CENTER_LOCATION_ID,
                owner.actor.id
            )
        expect(
            snapshot().characters.find(({ id }) => id === owner.actor.id)
                ?.resources.satiety
        ).toBe(50)
        expect(
            room
                .snapshot(room.gameplayNow(), CENTER_LOCATION_ID)
                .characters.find(({ id }) => id === owner.actor.id)?.resources
        ).not.toHaveProperty('satiety')

        room.handleClose(owner.socket)
        wallNow += SATIETY_DURATION_MS * 2
        vi.advanceTimersByTime(50)
        expect(owner.actor.alive).toBe(true)
        const resumed = joinScenarioRoom(room, 'Hungry Traveler')
        expect(resumed.actor).toBe(owner.actor)
        expect(satietyPoints(resumed.actor)).toBe(50)

        wallNow += pointMs * 50 - 1
        vi.advanceTimersByTime(50)
        expect(satietyPoints(resumed.actor)).toBe(1)
        expect(resumed.actor.alive).toBe(true)
        wallNow++
        vi.advanceTimersByTime(50)
        expect(satietyPoints(resumed.actor)).toBe(0)
        expect(resumed.actor.alive).toBe(false)
        expect(canAwardDefeatTrophy(resumed.actor)).toBe(false)

        wallNow += 50
        vi.advanceTimersByTime(50)
        const deaths = resumed.sent.filter(
            (message) =>
                message.type === 'event' &&
                message.event.kind === 'death' &&
                message.event.targetId === resumed.actor.id
        )
        expect(deaths).toHaveLength(1)
        expect(resumed.actor.deathSequence).toBe(1)
    } finally {
        room.stop()
    }
})

it('keeps an Echo vulnerable to starvation while the empty world is running', () => {
    vi.stubGlobal('Bun', { env: {} })
    vi.useFakeTimers()
    let wallNow = 1000
    const room = createCityTestRoom(undefined, {
        worldClock: () => wallNow,
        emptyWorldMode: 'online_ai',
    })
    room.start()
    try {
        const owner = joinScenarioRoom(room, 'Hungry Echo')
        room.handleClose(owner.socket)
        const echo = owner.actor
        expect(echo.connected).toBe(false)
        expect(echo.soul.kind).toBe('echo')

        wallNow += SATIETY_DURATION_MS - pointMs
        vi.advanceTimersByTime(50)
        expect(satietyPoints(echo)).toBe(1)
        expect(echo.alive).toBe(true)

        wallNow += pointMs
        vi.advanceTimersByTime(50)
        expect(satietyPoints(echo)).toBe(0)
        expect(echo.alive).toBe(false)
        expect(echo.deathSequence).toBe(1)
    } finally {
        room.stop()
    }
})

it('restores a positive reserve on revival and fills it on a spawn reset', () => {
    const actor = character('hungry-slime', 'slime')
    const world = hungerWorld(actor)
    advanceCharacterSatiety(actor, SATIETY_DURATION_MS, world)
    expect(actor.alive).toBe(false)
    const now = SATIETY_DURATION_MS + 1000
    restoreCharacter(actor, now, false)
    expect(satietyPoints(actor)).toBe(30)
    advanceCharacterSatiety(actor, now + pointMs, world)
    expect(satietyPoints(actor)).toBe(29)
    restoreCharacter(actor, now + pointMs, true)
    expect(satietyPoints(actor)).toBe(100)
})

it('pauses Astral Satiety at the inclusive range boundary and resumes across travel and skeleton death', () => {
    const actor = character('astral-holder')
    const skeleton = character('unbound-skeleton', 'skeleton')
    const world = hungerWorld(actor, skeleton)
    actor.progression.constellations.opened.add(ASTRAL_SATIETY_STAR)
    skeleton.position.x += navigation.grid.tileWidth * 5 + 1
    advanceCharacterSatiety(actor, pointMs, world)
    expect(satietyPoints(actor)).toBe(99)

    skeleton.position.x--
    refreshAstralSatiety(actor, world)
    advanceCharacterSatiety(actor, pointMs * 2, world)
    expect(satietyPoints(actor)).toBe(99)
    skeleton.locationId = 'map-2-3'
    refreshAstralSatiety(actor, world)
    advanceCharacterSatiety(actor, pointMs * 3, world)
    expect(satietyPoints(actor)).toBe(98)

    actor.locationId = skeleton.locationId
    refreshAstralSatiety(actor, world)
    advanceCharacterSatiety(actor, pointMs * 4, world)
    expect(satietyPoints(actor)).toBe(98)
    skeleton.applyDamage(skeleton.hp, pointMs * 4)
    refreshAstralSatiety(actor, world)
    advanceCharacterSatiety(actor, pointMs * 5, world)
    expect(satietyPoints(actor)).toBe(97)
    expect(skeleton.snapshot(pointMs * 5).resources).not.toHaveProperty(
        'satiety'
    )
})

it('lets an autonomous actor conserve food until hunger alone justifies eating', () => {
    const actor = character('scripted-resident')
    actor.inventory.push(createItemInstance('food'))
    const world = hungerWorld(actor)
    advanceCharacterSatiety(actor, pointMs * 75 - 1, world)
    expect(npcLootIntention(actor)).toBeUndefined()
    advanceCharacterSatiety(actor, pointMs * 75, world)
    expect(npcLootIntention(actor)).toMatchObject({ action: 'eat' })
})

function character(
    id: string,
    archetype: GameCharacter['archetype'] = 'human'
): GameCharacter {
    return new GameCharacter({
        id,
        nickname: id,
        archetype,
        controllerKind: 'scripted',
        spawnPosition: { x: 100, y: 100 },
        spawnedAt: 0,
    })
}

function hungerWorld(...actors: GameCharacter[]) {
    return {
        charactersFor: () => actors,
        navigationFor: () => navigation,
    }
}
